import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { FakeDb } from "../../src/capabilities/fakeDb";
import { navigate } from "../../src/app/router";
import { PAGES } from "../../src/app/routes";
import { useAtEntry } from "../../src/app/wayBack";
import { buildAnswer, buildAsset, buildPrep } from "../../src/domain/factories";
import type { Application, Settings } from "../../src/domain/types";
import { SETTINGS_PATH } from "../../src/store/sync";
import { Drawer } from "../../src/ui/Drawer";
import { LAST_STOP_MS } from "../../src/ui/useChosen";
import { app, now, onDay, person, round, settings, step } from "../domain/made";
import { layOut } from "../features/layout";
import { heldDb } from "../store/gatedDb";
import { enterOn, go, media, openAt, pass, press, region, rowsOf, travel } from "./openAt";

/** What is open and chosen on a page, found again at the same entry of the history, and where somebody goes on who works through a
 * list. Where the page was and what had the focus is in pageFocus.test.tsx. */

const root = document.documentElement;
/** Before the clock of a test takes its place. */
const realTurn = setImmediate;
beforeEach(() => localStorage.clear());
afterEach(() => { media(); cleanup(); vi.useRealTimers(); root.scrollTop = 0; });

const apps = [app("Fernway", "applied", { countryId: "US", channelId: "referral", tags: ["fintech"], tier: "A", needsSponsorship: false }), app("Noru Bank", "screening"), app("Oakline", "applied", { countryId: "US", channelId: "referral", tags: ["fintech"], tier: "A", needsSponsorship: false })];
const focused = () => document.activeElement;
const menu = (page: string) => screen.getByRole("link", { name: page });
const rowOf = (company: string) => screen.getByText(company, { selector: "td *" }).closest("tr")!;
const inRecord = (name: string) => within(screen.getByRole("dialog")).getByRole("link", { name });
const box = (name: string) => screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(name, { selector: ".toolbar *" });
const choose = (name: string, value: string | true) => { if (value === true) fireEvent.click(box(name)); else fireEvent.change(box(name), { target: { value } }); };
/** What stands in the first cell of each row. */
const seen = () => Array.from(document.querySelectorAll("tbody tr td:first-child"), (td) => td.textContent);
const labelOf = (el: HTMLInputElement | HTMLSelectElement) => (el.labels![0].firstChild!.textContent || el.labels![0].textContent)!.trim();
/** All that a page with a table has to choose from, as it is now, by its label, and what comes of it. */
const chosen = () => ({
  ...Object.fromEntries(Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".toolbar :is(input, select)"), (el) => [labelOf(el), el.type === "checkbox" ? (el as HTMLInputElement).checked : el.value])),
  sorting: Array.from(document.querySelectorAll("th[aria-sort]"), (th) => `${th.textContent} ${th.getAttribute("aria-sort")}`),
  rows: seen(),
});

/** Sorts by that column, the other way round. */
const sortDown = (column: string) => { while (!chosen().sorting[0]?.startsWith(`${column} ▼`)) fireEvent.click(within(screen.getByRole("columnheader", { name: new RegExp(`^${column}`) })).getByRole("button")); };

describe("the dashboard", () => {
  const some = (n: number, name: string, status: string, extra: object) => Array.from({ length: n }, (_, i) => app(`${name} ${10 + i}`, status, extra));
  const quiet = some(16, "Quiet", "applied", { appliedAt: "2026-11-01" });
  const PLACES: [what: string, part: string, jobs: typeof quiet, open: () => Promise<void>, rows: number][] = [
    ["a line that was opened", "Easy to forget", quiet, async () => { await press(/^Show: 16 with no reply/); await press("Show 6 more"); }, 17],
    ["a list that was shown whole", "Late", some(13, "Late", "saved", step("Send it", "2026-12-20")), () => press("Show all 12 late"), 12],
  ];

  it.each(PLACES)("has %s open after Back from its last job, that far down, with the focus on that job", async (_what, part, jobs, open, rows) => {
    media("(max-width: 720px)");
    layOut(() => 44);
    await openAt(now, { apps: jobs });
    const closed = rowsOf(part);
    await open();
    const entries = rowsOf(part);
    expect([entries.length, closed.length < rows]).toEqual([rows, true]);
    // One job after the other from the end of the list, each time as far down as it goes.
    for (const nth of [-1, -2]) {
      const link = () => within(region(part)).getAllByRole("link").at(nth)!;
      root.scrollTop = Infinity;
      const end = root.scrollTop;
      expect(end).toBeGreaterThan(rows * 44 - window.innerHeight);
      await enterOn(link());
      expect([window.location.hash, root.scrollTop]).toEqual([`#/applications/${jobs.at(nth)!.id}`, 0]);
      await travel(-1);
      expect([rowsOf(part), root.scrollTop, focused()]).toEqual([entries, end, link()]);
    }
    // A press in the menu opens the page anew, and that way back still leads to what was open.
    await go("#/companies");
    await enterOn(menu("Dashboard"));
    expect(rowsOf(part)).toEqual(closed);
    await travel(-2);
    expect(rowsOf(part)).toEqual(entries);
    await travel(2);
    expect(rowsOf(part)).toEqual(closed);
  });

  it("shows the stages for each channel or resume again after Back, and for all after a press in the menu", async () => {
    await openAt(now, { apps });
    const by = () => screen.getByRole("radio", { checked: true }).closest("label")!.textContent;
    for (const name of ["By channel", "By resume"]) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await enterOn(menu("Companies"));
      await travel(-1);
      expect([by(), document.querySelector(".d-split th")!.textContent]).toEqual([name, name.replace("By r", "R").replace("By c", "C")]);
      await enterOn(menu("Companies"));
      await enterOn(menu("Dashboard"));
      expect(by()).toBe("All");
    }
  });
});

const NOW = now.toISO()!;
const store = (db: FakeDb, path: string, body: object) => act(() => db.doc(path).set({ ...body }));
const PAGES_TO_FILTER: [page: string, column: string, filters: Record<string, string | true>][] = [
  ["Applications", "Company", { "Search": "a", "Filter by country": "US", "Filter by status": "applied", "Filter by tier": "A", "Filter by channel": "referral", "Filter by sponsorship": "no_need", "Filter by tag": "fintech", "Include closed": true }],
  ["Companies", "Company", { "Search": "r" }],
  ["Contacts", "Name", { "Search": "o", "Filter by relationship": "recruiter", "Follow-up due only": true }],
  ["Answers", "Title", { "Search": "why", "Filter by kind": "star", "Filter by theme": "conflict", "Filter by language": "ko" }],
  ["Prep", "Title", { "Search": "a", "Filter by kind": "coding", "Filter by pattern": "graphs", "Filter by difficulty": "hard" }],
  ["Interviews", "Application", {}],
  ["Assets", "Name", {}],
];

async function openPage(page: string) {
  const people = ["Noor Haddad", "Omar Lind"].map((name) => person(name, "2026-11-01", { companyId: "Fernway" }));
  const db = await openAt(now, {
    hash: `#/${page.toLowerCase()}`, apps: apps.map((one) => ({ ...one, recruiterContactId: "Noor-Haddad" })), contacts: [...people, person("Ada Quill", undefined, { relationshipId: "peer" })],
    interviews: apps.map(({ companyId }, n) => round(companyId, `2026-12-2${8 - n}T10:00`)), assets: ["One", "Two", "Three"].map((name) => buildAsset({ kindId: "resume", name }, name, NOW)),
  });
  for (const id of ["one", "two", "three"]) {
    await store(db, `answers/${id}`, buildAnswer({ kindId: id === "three" ? "answer" : "star", title: `Why ${id}`, ...(id === "three" ? {} : { themeIds: ["conflict"], language: "ko" }) }, id, NOW));
    await store(db, `prep/${id}`, buildPrep({ kindId: id === "three" ? "behavioral" : "coding", title: `Paths ${id}`, ...(id === "three" ? {} : { patterns: ["graphs"], difficulty: "hard" }) }, id, NOW));
  }
  await pass(0);
  return db;
}

it.each(PAGES_TO_FILTER)("%s has its filters and its sorting again after another page and Back, and none after a press in the menu", async (page, column, filters) => {
  await openPage(page);
  const before = chosen();
  sortDown(column);
  for (const [name, value] of Object.entries(filters)) choose(name, value);
  const after = chosen();
  expect(after).toMatchObject({ ...filters, sorting: [`${column} ▼ descending`] });
  for (const name of Object.keys(filters)) expect([name, after[name as "rows"]]).not.toEqual([name, before[name as "rows"]]);
  await go("#/settings");
  await travel(-1);
  expect(chosen()).toEqual(after);
  await go("#/settings");
  await enterOn(menu(page));
  expect(chosen()).toEqual(before);
  await travel(-2);
  expect(chosen()).toEqual(after);
});

it("a filter and a sorting go along to a record and back, also where the page behind it is drawn anew", async () => {
  await openAt(now, { hash: "#/applications", apps });
  choose("Filter by status", "applied");
  sortDown("Company");
  expect(seen()).toEqual(["Oakline", "Fernway"]);
  await enterOn(rowOf("Fernway"));
  await enterOn(inRecord("Assets"));
  await travel(-1);
  expect([screen.getByRole("dialog").textContent, seen()]).toEqual([expect.stringMatching(/^Fernway/), ["Oakline", "Fernway"]]);
  await press("Close");
  expect([box("Filter by status").value, seen()]).toEqual(["applied", ["Oakline", "Fernway"]]);
  await travel(-2);
  expect(seen()).toEqual(["Oakline", "Fernway"]);
});

it("each entry has its own, also where the page stays, and also of two with one address", async () => {
  await openAt(now, { hash: "#/applications", apps });
  choose("Filter by status", "applied");
  await go("#/applications?view=board");
  choose("Filter by status", "screening");
  await go("#/applications");
  expect(seen()).toEqual(["Noru Bank"]);
  choose("Filter by status", "");
  await travel(-2); // the address stays the same, and a browser says so only by the entry
  expect([box("Filter by status").value, seen()]).toEqual(["applied", ["Fernway", "Oakline"]]);
  await travel(1);
  expect(box("Filter by status").value).toBe("screening");
  await travel(1);
  expect(box("Filter by status").value).toBe("");
});

it("a new entry after Back takes along what was chosen where it begins, not what was chosen at the entry before", async () => {
  await openAt(now, { hash: "#/applications", apps });
  choose("Filter by status", "applied");
  await go("#/applications?view=board");
  choose("Filter by status", "screening");
  await travel(-1);
  const applied = ["applied", ["Fernway", "Oakline"]];
  expect([box("Filter by status").value, seen()]).toEqual(applied);
  await enterOn(rowOf("Fernway"));
  expect([box("Filter by status").value, seen()]).toEqual(applied);
  await press("Close");
  expect([box("Filter by status").value, seen()]).toEqual(applied);
});

it("the entry that the app is opened at has its own, too, also where nothing was chosen there", async () => {
  window.location.hash = "#/applications";
  window.history.replaceState(null, ""); // a new one, as in a new tab
  await openAt(now, { hash: "#/applications", apps });
  await enterOn(rowOf("Fernway"));
  await press("Close");
  choose("Filter by status", "screening");
  expect(seen()).toEqual(["Noru Bank"]);
  await travel(-2);
  expect([box("Filter by status").value, seen()]).toEqual(["", ["Fernway", "Noru Bank", "Oakline"]]);
});

describe("steps between entries of one address that come faster than React draws", () => {
  /** Goes these steps with so many turns of the browser between them. React draws in turns of its own then: `act` would do all that a
   * step brings before the next one. After one turn the browser has only told of an entry, and has scrolled to a place of its own. With
   * none at all jsdom would work out where the second step leads before it has gone the first. */
  async function hurry(turns: number, ...steps: number[]) {
    const scroll = () => { root.scrollTop = 7; };
    const wait = async (n: number) => { while (n-- > 0) { vi.advanceTimersByTime(1); await new Promise<void>((done) => { realTurn(done); }); } };
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    window.addEventListener("popstate", scroll); // which hears of it after the app
    try {
      for (const by of steps) { window.history.go(by); await wait(turns); }
      await wait(20);
    } finally {
      window.removeEventListener("popstate", scroll);
      vi.unstubAllGlobals();
    }
  }

  it.each([1, 2, 3, 4])("lead to what was chosen there, to that place and to that row, with %d turns between them", async (turns) => {
    await openAt(now, { hash: "#/applications", apps });
    root.scrollTop = 500;
    await enterOn(rowOf("Noru Bank")); await press("Close");
    choose("Filter by status", "applied");
    root.scrollTop = 300;
    await enterOn(rowOf("Oakline")); await press("Close");
    choose("Search", "fern");
    root.scrollTop = 100;
    await travel(-4);
    await hurry(turns, 2, 2, -2, -2);
    expect([window.location.hash, box("Filter by status").value, box("Search").value, seen()]).toEqual(["#/applications", "", "", ["Fernway", "Noru Bank", "Oakline"]]);
    expect([root.scrollTop, focused()]).toEqual([500, rowOf("Noru Bank")]);
    await hurry(turns, 2);
    expect([box("Filter by status").value, box("Search").value, seen(), root.scrollTop, focused()]).toEqual(["applied", "", ["Fernway", "Oakline"], 300, rowOf("Oakline")]);
  });
});

it("a stage that the address names is taken once, and Back leads to what was chosen since", async () => {
  await openAt(now, { hash: "#/applications?status=applied", apps });
  choose("Filter by status", "");
  await enterOn(rowOf("Noru Bank"));
  await enterOn(inRecord("Assets"));
  await travel(-1);
  expect(box("Filter by status").value).toBe("");
  await travel(-1); // this one names the stage
  expect([box("Filter by status").value, seen()]).toEqual(["", ["Fernway", "Noru Bank", "Oakline"]]);
  // A press on the stage takes it again.
  await go("#/"); await go("#/applications?status=applied");
  expect(box("Filter by status").value).toBe("applied");
});

it("is forgotten when the app is loaded again", async () => {
  await openAt(now, { hash: "#/companies", apps });
  choose("Search", "fern");
  await go("#/prep");
  cleanup();
  await openAt(now, { hash: "#/prep", apps });
  await travel(-1);
  expect([window.location.hash, box("Search").value, seen().length]).toEqual(["#/companies", "", 3]);
});

it("where the browser lets no entry be marked it stays with the page, and one that is drawn anew has none", async () => {
  await openAt(now, { hash: "#/", apps });
  const spy = vi.spyOn(window.history, "replaceState").mockImplementation(() => { throw new DOMException("too often", "SecurityError"); });
  onTestFinished(() => { spy.mockRestore(); });
  await go("#/companies");
  choose("Search", "fern");
  await enterOn(rowOf("Fernway"));
  await press("Close");
  expect([box("Search").value, seen()]).toEqual(["fern", ["Fernway"]]);
  await go("#/applications");
  await go("#/companies");
  expect(box("Search").value).toBe("");
});

describe("what a box does not offer any more by then filters nothing", () => {
  const without = (list: "contactRelationships" | "answerKinds" | "answerThemes" | "prepKinds", id: string): Settings =>
    ({ ...settings, pickLists: { ...settings.pickLists, [list]: settings.pickLists[list].filter((entry) => entry.id !== id) } });
  const archived = (list: Parameters<typeof without>[0], id: string): Settings =>
    ({ ...settings, pickLists: { ...settings.pickLists, [list]: settings.pickLists[list].map((entry) => (entry.id === id ? { ...entry, archived: true } : entry)) } });
  /** What a box still offers goes on filtering. */
  const STAYS = true;
  it.each<[page: string, name: string, value: string, path: string, body: object, back: object, stays?: boolean]>([
    ["Contacts", "Filter by relationship", "recruiter", SETTINGS_PATH, without("contactRelationships", "recruiter"), settings],
    ["Answers", "Filter by kind", "star", SETTINGS_PATH, without("answerKinds", "star"), settings],
    ["Answers", "Filter by theme", "conflict", SETTINGS_PATH, without("answerThemes", "conflict"), settings],
    ["Prep", "Filter by kind", "coding", SETTINGS_PATH, without("prepKinds", "coding"), settings],
    ["Prep", "Filter by pattern", "greedy", "prep/two", buildPrep({ kindId: "coding", title: "Paths two" }, "two", NOW), buildPrep({ kindId: "coding", title: "Paths two", patterns: ["greedy"] }, "two", NOW)],
    ["Contacts", "Filter by relationship", "recruiter", SETTINGS_PATH, archived("contactRelationships", "recruiter"), settings, STAYS],
    ["Answers", "Filter by kind", "star", SETTINGS_PATH, archived("answerKinds", "star"), settings, STAYS],
    ["Answers", "Filter by theme", "conflict", SETTINGS_PATH, archived("answerThemes", "conflict"), settings, STAYS],
    ["Prep", "Filter by kind", "coding", SETTINGS_PATH, archived("prepKinds", "coding"), settings, STAYS],
  ])("%s, %s (%#)", async (page, name, value, path, body, back, stays = false) => {
    const db = await openPage(page);
    await store(db, path, back); await pass(0);
    const all = seen();
    choose(name, value);
    const few = seen();
    expect([box(name).value, few.length < all.length]).toEqual([value, true]);
    await go("#/settings");
    await store(db, path, body);
    await travel(-1);
    expect([box(name).value, seen()]).toEqual(stays ? [value, few] : ["", expect.objectContaining({ length: all.length })]);
    // As on the applications page: it is chosen again once it is back, unless the person has chosen something else meanwhile.
    await store(db, path, back); await pass(0);
    expect([box(name).value, seen()]).toEqual([value, few]);
    await store(db, path, body); await pass(0);
    choose("Search", "a"); choose("Search", "");
    await store(db, path, back); await pass(0);
    expect([box(name).value, seen()]).toEqual(stays ? [value, few] : ["", all]);
  });

  it("Applications, sorted by a column that is hidden by then", async () => {
    await openAt(now, { hash: "#/applications", apps: [...apps].reverse() });
    sortDown("Tier / score");
    await go("#/applications?view=board"); await go("#/applications");
    await press("Columns");
    fireEvent.click(screen.getByLabelText("Show Tier / score column"));
    expect(chosen()).toMatchObject({ sorting: ["Company ▲ ascending"], rows: ["Fernway", "Noru Bank", "Oakline"] });
    await travel(-2);
    expect(chosen()).toMatchObject({ sorting: ["Company ▲ ascending"], rows: ["Fernway", "Noru Bank", "Oakline"] });
  });
});

describe("on a page of its own", () => {
  const first = vi.fn(() => "first");
  let set: (next: string) => void = () => {};
  let drawn: string[] = [];
  beforeEach(async () => {
    first.mockClear(); drawn = [];
    PAGES.trial = ({ parts }) => {
      const [value, setValue] = useAtEntry("trial", first);
      set = setValue; drawn.push(value);
      return <><h2>Trial</h2><p id="value">{value}</p><Drawer open={parts[0] === "one"} title="One" onClose={() => navigate("/trial")}>…</Drawer></>;
    };
    onTestFinished(() => { delete PAGES.trial; });
    await openAt(now, { hash: "#/trial", apps });
  });
  const value = () => document.getElementById("value")!.textContent;

  it("begins with what it is given, and asks for that once for each time that the page is opened", async () => {
    expect([value(), first.mock.calls.length]).toEqual(["first", 1]);
    act(() => set("second"));
    await go("#/trial/one"); await go("#/trial");
    expect([value(), first.mock.calls.length]).toEqual(["second", 1]);
    await go("#/companies"); await go("#/trial");
    expect([value(), first.mock.calls.length]).toEqual(["first", 2]);
    await travel(-2);
    expect([value(), first.mock.calls.length]).toEqual(["second", 2]);
  });

  it("shows no other value in between on the way back", async () => {
    act(() => set("second"));
    await go("#/trial/one");
    act(() => set("third"));
    drawn = [];
    await travel(-1);
    expect([value(), new Set(drawn)]).toEqual(["second", new Set(["second"])]);
  });

  it("finds an empty value again, too", async () => {
    act(() => set(""));
    await go("#/companies"); await travel(-1);
    expect(value()).toBe("");
  });
});

describe("somebody who works through a list, and whose job has left it meanwhile, goes on at the next one after Back", () => {
  const rejected = { statusId: "rejected" };
  const change = (db: FakeDb, { id }: Application, fields: object) => act(() => db.doc(`applications/${id}`).update({ ...fields }));
  const links = (part: string) => within(region(part)).getAllByRole("link");
  const linkOf = (part: string, { id }: Application) => links(part).find((link) => link.getAttribute("href") === `#/applications/${id}`)!;
  const addressOf = ({ id }: Application) => `#/applications/${id}`;
  const heading = (name: string) => screen.getByRole("heading", { name });
  const jobs = (n: number, status: string, extra: (nth: number) => object = () => ({})) => Array.from({ length: n }, (_, i) => app(`Job ${10 + i}`, status, extra(i)));

  it("in a line of the dashboard, as far down as it was, and at its end at the one before", async () => {
    layOut(() => 44);
    const quiet = jobs(30, "applied", () => ({ appliedAt: "2026-11-01" }));
    const db = await openAt(now, { apps: quiet });
    await press(/^Show: 30 with no reply/); await press("Show 20 more");
    const hrefs = () => links("Easy to forget").map((link) => link.getAttribute("href")), open = hrefs();
    root.scrollTop = 600;
    act(() => links("Easy to forget")[25].focus());
    for (let left = 29; left > 25; left--) {
      const at = focused()!.getAttribute("href")!;
      await enterOn(focused() as HTMLElement);
      expect([window.location.hash, root.scrollTop]).toEqual([at, 0]);
      await change(db, quiet.find(({ id }) => at.endsWith(`/${id}`))!, rejected);
      await travel(-1);
      open.splice(open.indexOf(at), 1);
      expect([hrefs(), root.scrollTop, focused()]).toEqual([open, 600, links("Easy to forget")[25]]);
    }
    await enterOn(focused() as HTMLElement); // the last one
    await change(db, quiet.find(({ id }) => open[25]!.endsWith(`/${id}`))!, rejected);
    await travel(-1);
    expect([links("Easy to forget").length, focused()]).toEqual([25, links("Easy to forget")[24]]);
  });

  it("in Late and not at the job, which has a new date and stands in another list", async () => {
    const late = jobs(5, "saved", (nth) => step("Send it", `2026-12-1${nth}`));
    const db = await openAt(now, { apps: late });
    const [first, second] = links("Late"), next = second.getAttribute("href");
    const job = late.find(({ id }) => first.getAttribute("href")!.endsWith(`/${id}`))!;
    await enterOn(first);
    await change(db, job, { nextActionDue: "2026-12-28" });
    await travel(-1);
    expect(linkOf("Due next", job).isConnected).toBe(true);
    expect([focused(), focused()!.getAttribute("href")]).toEqual([links("Late")[0], next]);
  });

  it("in Late and not at that job either where its button had the focus, which it has in the other list, too", async () => {
    const late = jobs(5, "saved", (nth) => step("Send it", `2026-12-1${nth}`));
    const db = await openAt(now, { apps: late });
    const button = (job: Application) => screen.getByRole("button", { name: `Done: Send it, Job ${job.id.slice(-2)}` });
    const [first, second] = links("Late").map((link) => late.find(({ id }) => link.getAttribute("href")!.endsWith(`/${id}`))!);
    expect(region("Late").contains(button(first))).toBe(true);
    act(() => button(first).focus());
    await go("#/companies");
    await change(db, first, { nextActionDue: "2026-12-28" });
    await travel(-1);
    expect(region("Due next").contains(button(first))).toBe(true);
    expect(focused()).toBe(linkOf("Late", second));
  });

  it("in Today at the task that is large by now, where its own one was the only one there", async () => {
    const [job, , next] = jobs(4, "saved", (nth) => step("Send it", `2026-12-2${nth ? 6 + nth : 0}`));
    const db = await openAt(now, { apps: [job, next] });
    expect(links("Due today")).toEqual([linkOf("Due today", job)]);
    await enterOn(linkOf("Due today", job));
    await change(db, job, { nextActionDue: "2026-12-29" });
    await travel(-1);
    expect([linkOf("Due next", job).isConnected, focused()]).toEqual([true, linkOf("Due today", next)]);
  });

  it("but at the heading of the page where nothing is left in that list, also where the job stands in another one", async () => {
    const [job, other] = jobs(2, "saved", (nth) => (nth ? step("Call them") : step("Send it", "2026-12-25")));
    const db = await openAt(now, { apps: [job, other] });
    await press(/^Show: 1 with no date/);
    root.scrollTop = 300;
    await enterOn(linkOf("Due today", job));
    await change(db, job, { nextActionDue: null });
    await travel(-1);
    expect(links("Due next")).toEqual([linkOf("Due next", job), linkOf("Due next", other)]);
    expect([region("Due today").querySelector("a"), focused(), root.scrollTop]).toEqual([null, heading("Today"), 300]);
  });

  describe("where the list shows a part, at the one that has come in place of the last one that showed", () => {
    const quiet = jobs(14, "applied", () => ({ appliedAt: "2026-11-01" }));
    const reviewed = jobs(3, "screening").map((job, n) => ({ ...job, id: `Other-${n}` }));
    it.each<[string, Application[], RegExp[]]>([
      ["and no other line is open", [], []],
      ["also with another line open above and one below", [...reviewed, ...["Noru Bank", "Oakline"].map((name) => app(name, "applied", { appliedDayUnknown: true }))], [/^Show: 3 in progress/, /^Show: 2 applied, day not known/]],
    ])("in a line of 14, %s", async (_what, others, lines) => {
      layOut(() => 44);
      const db = await openAt(now, { apps: [...quiet, ...others] });
      for (const name of [/^Show: 14 with no reply/, ...lines]) await press(name);
      const own = () => Array.from(document.querySelectorAll<HTMLElement>("[data-list=noReply] a")), all = own();
      expect([all.length, screen.getByRole("button", { name: "Show 4 more" })]).toEqual([10, expect.anything()]);
      if (lines.length > 0) expect([links("Easy to forget")[0] === all[0], links("Easy to forget").at(-1) === all[9]]).toEqual([false, false]);
      root.scrollTop = 200;
      await enterOn(all[9]);
      await change(db, quiet.find((job) => addressOf(job) === window.location.hash)!, rejected);
      await travel(-1);
      expect([own().length, screen.getByRole("button", { name: "Show 3 more" })]).toEqual([10, expect.anything()]);
      expect([own().indexOf(focused() as HTMLElement), all.map((link) => link.getAttribute("href")).includes(focused()!.getAttribute("href")), root.scrollTop]).toEqual([9, false, 200]);
    });

    it("the fifth late one on a phone", async () => {
      media("(max-width: 720px)");
      const late = jobs(8, "saved", () => step("Send it", "2026-12-20"));
      const db = await openAt(now, { apps: [app("Tidewater", "saved", step("Call", "2026-12-25")), ...late] });
      const before = links("Late");
      expect([before.length, screen.getByRole("button", { name: "Show all 8 late" })]).toEqual([5, expect.anything()]);
      await enterOn(before[4]);
      await change(db, late.find((job) => addressOf(job) === window.location.hash)!, rejected);
      await travel(-1);
      expect([links("Late").length, screen.getByRole("button", { name: "Show all 7 late" }), focused()]).toEqual([5, expect.anything(), links("Late")[4]]);
    });
  });

  describe("and where nothing is left in the list, at the heading of the part that held it, which stays where it is", () => {
    it("for the last late one, above a line of deadlines that have passed", async () => {
      layOut(() => 44);
      const [job] = jobs(1, "saved", () => step("Send it", "2026-12-20"));
      const db = await openAt(now, { apps: [app("Tidewater", "saved", step("Call", "2026-12-25")), app("Oakline", "saved", onDay("2026-12-20")), job, ...jobs(30, "applied", () => ({ appliedAt: "2026-11-01" })).slice(1)] });
      await press(/^Show: 29 with no reply/); await press("Show 19 more");
      root.scrollTop = 600; // where the heading is out of view
      await enterOn(linkOf("Late", job));
      await change(db, job, rejected);
      await travel(-1);
      expect([rowsOf("Late")[0], focused(), focused()!.getAttribute("tabindex"), root.scrollTop]).toEqual(["Nothing is late.", heading("Late"), "-1", 600]);
    });
    it("for the last asset of a kind, whose part goes with it, at the heading of the page", async () => {
      await openAt(now, { hash: "#/assets", apps, assets: [["cv", "One"], ["resume", "Two"]].map(([kindId, name]) => buildAsset({ kindId, name }, name, NOW)) });
      act(() => rowOf("One").focus());
      await enterOn(rowOf("One"));
      fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "resume" } }); await pass(0);
      await travel(-1);
      expect([screen.queryByRole("heading", { name: "CV" }), rowOf("One").isConnected, focused()]).toEqual([null, true, heading("Assets")]);
    });
  });

  it("in its line, where the job is further up in the same list by then", async () => {
    const undated = jobs(5, "preparing", () => step("Call them"));
    const db = await openAt(now, { apps: [...undated, app("Tidewater", "saved", step("Send it", "2026-12-27"))] }); // which is the large one
    await press(/^Show: 5 with no date/);
    const all = links("Due next"), next = all[2].getAttribute("href"), job = undated.find(({ id }) => all[1].getAttribute("href")!.endsWith(`/${id}`))!;
    await enterOn(all[1]);
    await change(db, job, step("Call them", "2026-12-28"));
    await travel(-1);
    expect(links("Due next")[0]).toBe(linkOf("Due next", job));
    expect([focused(), focused()!.getAttribute("href")]).toEqual([links("Due next")[2], next]);
  });

  it("at the end of its line in the next one that is open", async () => {
    const [first, ...undated] = [app("Oakline", "saved", step("Send it", "2026-12-28")), ...jobs(3, "preparing", () => step("Call them"))];
    const db = await openAt(now, { apps: [first, ...undated, app("Tidewater", "saved", step("Send it", "2026-12-27"))] });
    await press(/^Show: 3 with no date/);
    const all = links("Due next"), next = all[1].getAttribute("href");
    expect(all[0]).toBe(linkOf("Due next", first));
    await enterOn(all[0]);
    await change(db, first, rejected);
    await travel(-1);
    expect([focused(), focused()!.getAttribute("href")]).toEqual([links("Due next")[0], next]);
  });

  it("after the only one of its line, with none open below it, at the last one of the line above that is open", async () => {
    const [job] = jobs(1, "applied", () => ({ appliedAt: "2026-11-01" })), reviewed = ["Fernway", "Oakline"].map((name) => app(name, "screening"));
    const db = await openAt(now, { apps: [job, ...reviewed] });
    await press(/^Show: 2 in progress/); await press(/^Show: 1 with no reply/);
    const all = links("Easy to forget");
    expect([all.length, all[2]]).toEqual([3, linkOf("Easy to forget", job)]);
    const above = all[1].getAttribute("href");
    await enterOn(all[2]);
    await change(db, job, rejected);
    await travel(-1);
    expect([links("Easy to forget").length, focused(), focused()!.getAttribute("href")]).toEqual([2, links("Easy to forget")[1], above]);
  });

  it.each<[what: string, opened: string, change: object, then: string]>([
    ["behind its deadline, which is met", "Clover-Legal:deadline", { statusId: "applied" }, "Oakline:step"],
    ["behind its step, which is done", "Clover-Legal:step", { nextAction: "", nextActionDue: null }, "Tidewater:step"],
    ["still at its deadline, where its step stands before that by then", "Clover-Legal:deadline", { nextActionDue: "2026-12-26" }, "Clover-Legal:deadline"],
  ])("in a list where the job has two rows, %s", async (_what, opened, fields, then) => {
    const clover = app("Clover Legal", "saved", { ...onDay("2026-12-27"), ...step("Ask for the brief", "2026-12-29") });
    const others = [["Oakline", "2026-12-28"], ["Tidewater", "2026-12-30"], ["Fernway", "2026-12-25"]].map(([name, due]) => app(name, "saved", step("Send it", due))); // the last one is the large one
    const db = await openAt(now, { apps: [clover, ...others] });
    const keys = () => links("Due next").map((link) => link.closest<HTMLElement>("[data-row]")!.dataset.row), all = keys();
    expect(all).toEqual(["Clover-Legal:deadline", "Oakline:step", "Clover-Legal:step", "Tidewater:step"]);
    await enterOn(links("Due next")[all.indexOf(opened)]);
    await change(db, clover, fields);
    await travel(-1);
    expect(keys()).not.toEqual(all);
    expect(focused()!.closest<HTMLElement>("[data-row]")?.dataset.row).toBe(then);
  });

  it("in the list of interviews and not in Today, where the next one stands, too", async () => {
    const db = await openAt(now, { apps, interviews: apps.map(({ companyId }, n) => round(companyId, `2026-12-25T1${3 + n}:00`)) });
    const [first, second] = links("Interviews"), next = second.getAttribute("href")!;
    expect(links("Due today").some((link) => link.getAttribute("href") === next)).toBe(true);
    await enterOn(first);
    await act(() => db.doc(`interviews/${window.location.hash.split("/")[2]}`).update({ outcome: "cancelled" }));
    await travel(-1);
    expect([focused(), focused()!.getAttribute("href")]).toEqual([links("Interviews")[0], next]);
  });

  it.each([["wider", [], ["(min-width: 1360px)"]], ["narrower", ["(min-width: 1360px)"], []]])("and stays at one that is still in its list, also where the window is %s by then and draws other rows", async (_how, before, after) => {
    media(...before);
    await openAt(now, { apps, interviews: apps.map(({ companyId }, n) => round(companyId, `2026-12-25T1${3 + n}:00`)) });
    const second = links("Interviews")[1].getAttribute("href"), look = links("Interviews")[1].closest("li")!.className;
    await enterOn(links("Interviews")[1]);
    media(...after);
    await travel(-1);
    expect(links("Interviews")[1].closest("li")!.className).not.toBe(look);
    expect([focused(), focused()!.getAttribute("href")]).toEqual([links("Interviews")[1], second]);
  });

  /** A link in the record to another page: the assets of a job, or the job of an interview. */
  const elsewhere = () => within(screen.getByRole("dialog")).getByRole("link", { name: /^Assets$| · Data Engineer$/ });
  const backdrop = () => document.querySelector(".drawer-backdrop")!;
  const LEAVE: [how: string, leave: () => Promise<void>][] = [
    ["Back", () => travel(-1)],
    ["a look at another page and Back twice", async () => { await enterOn(elsewhere()); await travel(-1); await travel(-1); }],
    ["Escape", async () => { fireEvent.keyDown(window, { key: "Escape" }); await pass(1); }],
    ["the cross", async () => { await press("Close"); await pass(1); }],
    ["a press beside the record", async () => { fireEvent.click(backdrop()); await pass(1); }],
    ["a look at another page, Back and the cross", async () => { await enterOn(elsewhere()); await travel(-1); await press("Close"); await pass(1); }],
  ];
  const reject = async () => { fireEvent.change(screen.getByLabelText("Application status"), { target: { value: "rejected" } }); await pass(0); };
  it.each(LEAVE)("in a filtered table, after %s, then at the one before, and with none left at the heading", async (_how, leave) => {
    await openAt(now, { hash: "#/applications", apps: [...jobs(4, "applied"), ...apps] });
    choose("Filter by channel", "company-site");
    choose("Filter by status", "applied");
    expect(seen()).toEqual(["Job 10", "Job 11", "Job 12", "Job 13"]);
    root.scrollTop = 300;
    act(() => rowOf("Job 11").focus());
    for (const next of ["Job 12", "Job 13", "Job 10", null]) {
      const row = focused() as HTMLElement;
      await enterOn(row);
      await reject();
      expect(row.isConnected).toBe(false);
      await leave();
      expect([screen.queryByRole("dialog"), root.scrollTop, focused()]).toEqual([null, 300, next ? rowOf(next) : heading("Applications")]);
    }
  });

  describe("among the interviews of one week", () => {
    /** The entries under that heading, and what each of them opens. */
    const entries = (part: string) => within(heading(part).closest<HTMLElement>(".section")!).getAllByRole("button");
    const rounds = [round("Fernway", "2026-12-25T14:00"), ...["25T15:00", "26T10:00", "26T11:00", "27T10:00"].map((time) => round("Noru Bank", `2026-12-${time}`)), round("Oakline", "2027-02-01T10:00")];
    const openRounds = () => openAt(now, { hash: "#/interviews", apps, interviews: rounds });
    const namesOf = (all: HTMLElement[]) => all.map((entry) => entry.querySelector(".slot-when")!.textContent);
    const move = (db: FakeDb, scheduledAt: object | undefined) => act(() => db.doc(`interviews/${window.location.hash.split("/")[2]}`).update({ scheduledAt }));

    it.each(LEAVE)("whose time is another one by then, after %s, then at the one before, and with none left at the heading of the page", async (_how, leave) => {
      const db = await openRounds(), open = entries("This week"), left = namesOf(open);
      expect(left.length).toBe(3);
      root.scrollTop = 300;
      act(() => open[1].focus());
      for (const [nth, next] of [[1, 1], [1, 0], [0, null]] as const) {
        await enterOn(focused() as HTMLElement);
        await move(db, rounds.at(-1)!.scheduledAt);
        left.splice(nth, 1);
        await leave();
        expect([screen.queryByRole("dialog"), root.scrollTop, focused()]).toEqual([null, 300, next === null ? heading("Interviews") : entries("This week")[next]]);
        if (next !== null) expect(namesOf(entries("This week"))).toEqual(left);
      }
      // All of them stand in another list, and so does what is left of this one.
      expect([screen.queryByRole("heading", { name: "This week" }), entries("Later").length, entries("Today").length]).toEqual([null, 4, 2]);
    });
    it.each<[string, () => HTMLElement[], (one: HTMLElement) => string]>([
      ["its list", () => entries("Today"), (one) => one.querySelector(".slot-when")!.textContent!],
      ["the table of all, where it stands once more", () => [...document.querySelectorAll<HTMLElement>("tbody tr")], (one) => one.querySelector("td")!.textContent!],
    ])("and at the same one after another page where it stands in %s, also below one that has come", async (_where, all, nameOf) => {
      const db = await openRounds(), name = nameOf(all()[1]);
      act(() => all()[1].focus());
      await go("#/companies");
      await act(() => db.doc(`interviews/${rounds.at(-1)!.id}`).update({ scheduledAt: round("Oakline", "2026-12-25T13:00").scheduledAt }));
      await travel(-1);
      expect([focused(), nameOf(focused() as HTMLElement)]).toEqual([all()[2], name]);
    });
  });

  it.each(LEAVE)("on the board in the same column, after %s, then at the one before, and with none left at the heading of the column", async (_how, leave) => {
    await openAt(now, { hash: "#/applications?view=board", apps: [...jobs(5, "applied"), ...apps.map((one) => ({ ...one, statusId: "screening" }))] });
    const cards = () => within(region("Applied")).queryAllByRole("article"), names = () => cards().map((card) => card.querySelector("strong")!.textContent), all = names();
    root.scrollTop = 300;
    act(() => cards()[2].focus());
    // The last job stays on the board, but in another column.
    for (const [nth, ...to] of [[2, "rejected"], [2, "screening"], [2, "rejected"], [1, "screening"], [0, "screening"]] as const) {
      const [gone] = all.splice(nth, 1);
      await enterOn(focused() as HTMLElement);
      expect(screen.getByRole("dialog").textContent).toMatch(new RegExp(`^${gone}`));
      fireEvent.change(screen.getByLabelText("Application status"), { target: { value: to[0] } }); await pass(0);
      await leave();
      expect([names(), screen.queryByRole("dialog"), root.scrollTop]).toEqual([all, null, 300]);
      expect(focused()).toBe(cards()[Math.min(nth, all.length - 1)] ?? within(region("Applied")).getByRole("heading"));
    }
    expect(focused()!.getAttribute("tabindex")).toBe("-1");
  });

  it("on the board at a card that has come to its place, where it was the last of its column", async () => {
    const all = jobs(4, "applied").map((job, nth) => ({ ...job, statusId: nth === 3 ? "screening" : "applied" })), db = await openAt(now, { hash: "#/applications?view=board", apps: all });
    const cards = () => within(region("Applied")).queryAllByRole("article"), jobOf = (card: Element) => all.find(({ id }) => card.id.endsWith(id))!;
    const last = cards()[2], other = jobOf(within(region("Screening")).getByRole("article")), before = cards().slice(0, 2).map(({ id }) => id);
    act(() => last.focus());
    await go("#/companies");
    await change(db, jobOf(last), { statusId: "screening" });
    await change(db, other, { statusId: "applied" });
    await travel(-1);
    expect(cards().map(({ id }) => id)).toEqual([...before, `kanban-card-${other.id}`]);
    expect(focused()).toBe(cards()[2]);
  });

  it("on the board from the menu of a card, too, which leads to that menu while the card is in its column", async () => {
    const all = jobs(3, "applied"), db = await openAt(now, { hash: "#/applications?view=board", apps: all });
    const cards = () => within(region("Applied")).queryAllByRole("article"), menu = (card: Element) => card.querySelector("select")!;
    for (const [status, seenAt] of [["applied", () => menu(cards()[1])], ["screening", () => cards()[1]]] as const) {
      act(() => menu(cards()[1]).focus());
      const job = all.find(({ id }) => cards()[1].id.endsWith(id))!;
      await go("#/companies");
      await change(db, job, { statusId: status });
      await travel(-1);
      expect(focused()).toBe(seenAt());
    }
  });

  describe("also where it leaves only later, and the focus is on it by then", () => {
    const all = jobs(4, "applied"), other = app("Fernway", "screening");
    const tableRows = () => [...document.querySelectorAll<HTMLElement>("tbody tr[data-row]")];
    const cards = () => within(region("Applied")).queryAllByRole("article"), nameOf = (one: Element) => one.querySelector("strong")!.textContent;
    const focus = (el: HTMLElement) => act(() => el.focus());
    /** Runs this and gives how the focus was moved meanwhile. A browser scrolls to what gets it unless it is told not to. */
    async function moves(during: () => Promise<unknown>) {
      const spy = vi.spyOn(HTMLElement.prototype, "focus");
      await during();
      const calls = spy.mock.contexts.map((el, nth) => [el, ...spy.mock.calls[nth]]);
      spy.mockRestore();
      return calls;
    }
    const LISTS: [list: string, hash: string, stored: Application[], first: () => void, entries: () => HTMLElement[], leavesFor: string, title: () => HTMLElement][] = [
      ["in a table", "#/applications", all, () => {}, tableRows, "rejected", () => heading("Applications")],
      ["in a filtered table", "#/applications", [...all, other], () => choose("Filter by status", "applied"), tableRows, "screening", () => heading("Applications")],
      ["on the board", "#/applications?view=board", [...all, other], () => {}, cards, "screening", () => within(region("Applied")).getByRole("heading")],
    ];
    const ways = LEAVE.filter(([how]) => ["Back", "Escape", "the cross"].includes(how));
    /** Where the focus goes from each of the four, by the number of the entry and of the one that is there then. */
    const STEPS = [[1, 1], [1, 1], [1, 0], [0, null]] as const;

    it.each(LISTS.flatMap((list) => ways.map((way) => [list[0], ...way, list] as const)))("%s, once the change is saved, after %s", async (_list, _how, leave, [, hash, stored, first, entries, leavesFor, title]) => {
      let held!: ReturnType<typeof heldDb>;
      await openAt(now, { hash, apps: stored, db: (real) => (held = heldDb(real)).db });
      first();
      const left = entries().map(nameOf);
      expect(left).toEqual(["Job 10", "Job 11", "Job 12", "Job 13"]);
      root.scrollTop = 300;
      focus(entries()[1]);
      for (const [nth, next] of STEPS) {
        const own = focused() as HTMLElement;
        expect(own).toBe(entries()[nth]);
        await enterOn(own);
        fireEvent.change(screen.getByLabelText("Application status"), { target: { value: leavesFor } }); await pass(0);
        await leave();
        // The change is still on its way, so that is where it was opened.
        expect([screen.queryByRole("dialog"), entries().map(nameOf), focused()]).toEqual([null, left, own]);
        const calls = await moves(async () => { const landing = held.release(); await pass(10); await landing; await pass(0); });
        left.splice(nth, 1);
        const there = next === null ? title() : entries()[next];
        expect([own.isConnected, entries().map(nameOf), focused(), calls, root.scrollTop]).toEqual([false, left, there, [[there, { preventScroll: true }]], 300]);
      }
      expect(focused()!.getAttribute("tabindex")).toBe("-1");
    });

    it.each(LISTS)("%s, by a change in another window, without any record", async (_list, hash, stored, first, entries, leavesFor, title) => {
      const db = await openAt(now, { hash, apps: stored });
      first();
      root.scrollTop = 300;
      focus(entries()[1]);
      for (const [nth, next] of STEPS) {
        const own = focused() as HTMLElement;
        expect(own).toBe(entries()[nth]);
        const calls = await moves(() => change(db, all.find(({ id }) => own.outerHTML.includes(id))!, { statusId: leavesFor }));
        const there = next === null ? title() : entries()[next];
        expect([own.isConnected, focused(), calls, root.scrollTop]).toEqual([false, there, [[there, { preventScroll: true }]], 300]);
      }
    });

    it("in the interviews of one week, whose time changes in another window", async () => {
      const rounds = ["26T10:00", "26T11:00", "27T10:00"].map((time) => round("Fernway", `2026-12-${time}`)), db = await openAt(now, { hash: "#/interviews", apps, interviews: rounds });
      const entries = () => within(heading("This week").closest<HTMLElement>(".section")!).getAllByRole("button"), next = entries()[2];
      focus(entries()[1]);
      await act(() => db.doc(`interviews/${rounds[1].id}`).update({ scheduledAt: round("Fernway", "2027-02-01T10:00").scheduledAt }));
      expect([entries().length, focused()]).toEqual([2, next]);
    });

    it("by the order that the list has by then, which a new sorting changes under the row that has the focus", async () => {
      const db = await openAt(now, { hash: "#/applications", apps: all }), own = rowOf("Job 11");
      focus(own);
      sortDown("Company"); await pass(0);
      expect([seen(), focused()]).toEqual([["Job 13", "Job 12", "Job 11", "Job 10"], own]);
      await change(db, all[1], rejected);
      expect([seen(), focused()]).toEqual([["Job 13", "Job 12", "Job 10"], rowOf("Job 10")]);
    });

    it("on the board, by its own menu: with the card to another column, and on beside it once the card is not shown any more", async () => {
      let held!: ReturnType<typeof heldDb>;
      await openAt(now, { hash: "#/applications?view=board", apps: [...all, other], db: (real) => (held = heldDb(real)).db });
      const land = async (ok?: boolean) => { const landing = held.release(ok); await pass(10); await landing; await pass(0); };
      const byMenu = async (nth: number, status: string) => { const menu = cards()[nth].querySelector("select")!; focus(menu); fireEvent.change(menu, { target: { value: status } }); await pass(0); };
      const card = (name: string) => screen.getByText(name, { selector: ".kanban-card strong" }).closest("article");
      await byMenu(1, "screening");
      expect([region("Screening").contains(card("Job 11")), focused()]).toEqual([true, card("Job 11")]);
      await land();
      expect(focused()).toBe(card("Job 11"));
      await byMenu(1, "rejected");
      expect([cards().map(nameOf), focused()]).toEqual([["Job 10", "Job 13"], card("Job 13")]);
      // Refused, it comes back, and the person stays where they are.
      await land(false);
      expect([cards().map(nameOf), focused()]).toEqual([["Job 10", "Job 12", "Job 13"], card("Job 13")]);
    });

    describe("on the board, from the drop-down of its card, where an Enter can still come that ends the choice", () => {
      const enter = async () => { fireEvent.keyDown(focused()!, { key: "Enter" }); await pass(1); return document.querySelector(".drawer-title")?.textContent ?? "no record"; };
      /** Closes the job as a letter does in a closed drop-down, and lets the second pass after which that is saved. */
      const closeByKeys = async (nth: number) => { const menu = cards()[nth].querySelector("select")!; focus(menu); fireEvent.keyDown(menu, { key: "r" }); fireEvent.change(menu, { target: { value: "rejected" } }); await pass(LAST_STOP_MS); };
      const openBoard = () => openAt(now, { hash: "#/applications?view=board", apps: [...all, other] });

      it("and that opens no other job, also after more letters of the stage, while the next one does", async () => {
        await openBoard();
        await closeByKeys(1);
        expect([cards().map(nameOf), focused()]).toEqual([["Job 10", "Job 12", "Job 13"], cards()[1]]);
        fireEvent.keyDown(focused()!, { key: "e" });
        expect([await enter(), focused()]).toEqual(["no record", cards()[1]]);
        expect(await enter()).toMatch(/^Job 12/);
      });

      it("nor where the next one leaves, too, by a change in another window", async () => {
        const db = await openBoard();
        await closeByKeys(1);
        await change(db, all[2], rejected);
        expect([cards().map(nameOf), focused()]).toEqual([["Job 10", "Job 13"], cards()[1]]);
        expect([await enter(), focused()]).toEqual(["no record", cards()[1]]);
      });

      it("and one opens the job at once where the person has gone on to its card, or was at the card itself", async () => {
        const db = await openBoard();
        await closeByKeys(1);
        focus(cards()[0]);
        expect(await enter()).toMatch(/^Job 10/);
        fireEvent.keyDown(window, { key: "Escape" }); await pass(1);
        focus(cards()[1]);
        await change(db, all[2], rejected);
        expect([cards().map(nameOf), focused()]).toEqual([["Job 10", "Job 13"], cards()[1]]);
        expect(await enter()).toMatch(/^Job 13/);
      });
    });

    it("but only as soon as this window is in front again, while another one is", async () => {
      const db = await openAt(now, { hash: "#/applications", apps: all });
      focus(rowOf("Job 11"));
      fireEvent.blur(focused()!); // a browser tells of it, and the focus stays there
      const calls = await moves(async () => { for (const one of all.slice(1, 3)) await change(db, one, rejected); });
      expect([seen(), calls, focused()]).toEqual([["Job 10", "Job 13"], [], document.body]);
      fireEvent.focus(window);
      expect(focused()).toBe(rowOf("Job 13"));
      fireEvent.blur(focused()!);
      fireEvent.focus(window); fireEvent.focus(focused()!); // to what still has it
      await change(db, all[3], rejected);
      expect(focused()).toBe(rowOf("Job 10"));
    });

    it("and not where something else has the focus as this window comes to the front again, which a browser had told nobody", async () => {
      const db = await openAt(now, { hash: "#/applications", apps: all }), hush = (e: Event) => e.stopImmediatePropagation();
      focus(rowOf("Job 11"));
      fireEvent.blur(focused()!);
      await change(db, all[1], rejected);
      window.addEventListener("focusin", hush, true);
      focus(rowOf("Job 13"));
      window.removeEventListener("focusin", hush, true);
      fireEvent.focus(window);
      expect(focused()).toBe(rowOf("Job 13"));
    });

    const main = () => document.getElementById("main")!, on = (el: () => HTMLElement) => async () => focus(el());
    it.each<[when: string, meanwhile: () => Promise<unknown>, there: () => Element]>([
      ["the person has gone on to another row", on(() => rowOf("Job 13")), () => rowOf("Job 13")],
      ["the person has gone on to a filter", on(() => box("Filter by tier")), () => box("Filter by tier")],
      ["the person has gone on to the menu", on(() => menu("Companies")), () => menu("Companies")],
      ["the person has pressed on nothing in the page, which a browser gives the focus to", on(main), main],
      ["the person has pressed beside the page, which gives it to nothing", async () => act(() => rowOf("Job 11").blur()), () => document.body],
      ["its record lies over the page", () => enterOn(rowOf("Job 11")), () => screen.getByRole("dialog")],
      ["the form for a new job does", () => press("Add job"), () => screen.getByRole("dialog")],
      ["a question does", async () => { await enterOn(rowOf("Job 11")); await press("Delete application"); }, () => screen.getByRole("button", { name: "Cancel" })],
      ["what is typed in a filter leaves nothing in the list", async () => { focus(box("Search")); choose("Search", "Tidewater"); }, () => box("Search")],
    ])("and stays where it is when that row leaves while %s", async (_when, meanwhile, there) => {
      const db = await openAt(now, { hash: "#/applications", apps: all });
      focus(rowOf("Job 11"));
      await meanwhile();
      expect(focused()).toBe(there());
      const calls = await moves(() => change(db, all[1], rejected));
      expect([screen.queryByText("Job 11", { selector: "td *" }), calls, focused()]).toEqual([null, [], there()]);
    });

    it("and stays with nothing while the list behind More lies over the page, which would close under the hands of the person", async () => {
      media("(max-width: 720px)");
      const db = await openAt(now, { hash: "#/applications", apps: all }), more = screen.getByRole("button", { name: "More" });
      focus(rowOf("Job 11"));
      fireEvent.click(more, { detail: 1 }); // nothing here moves the focus by a press
      await change(db, all[1], rejected);
      expect([seen(), more.getAttribute("aria-expanded"), focused()]).toEqual([["Job 10", "Job 12", "Job 13"], "true", document.body]);
      // Nor does it go anywhere later, when the person has done something else since.
      fireEvent.keyDown(document.body, { key: "Escape" });
      await change(db, all[3], rejected);
      expect([seen(), more.getAttribute("aria-expanded"), focused()]).toEqual([["Job 10", "Job 12"], "false", document.body]);
    });

    it("and stays with nothing where what left stood in a record, and the page below changes, too", async () => {
      const rounds = ["26", "27"].map((day) => round("Job 11", `2026-12-${day}T10:00`)), db = await openAt(now, { hash: "#/applications/Job-11", apps: all, interviews: rounds });
      fireEvent.click(screen.getByRole("tab", { name: "Interviews" }));
      focus(screen.getAllByRole("link", { name: "Open round" })[0]);
      await act(() => db.doc(`interviews/${rounds[0].id}`).delete());
      await change(db, all[0], rejected);
      expect([seen(), screen.getAllByRole("link", { name: "Open round" }).length, focused()]).toEqual([["Job 11", "Job 12", "Job 13"], 1, document.body]);
    });

    it("and stays where it is when another row leaves, or when nothing had it", async () => {
      const db = await openAt(now, { hash: "#/applications", apps: all });
      const calls = await moves(() => change(db, all[0], rejected));
      expect([calls, focused()]).toEqual([[], document.body]);
      focus(rowOf("Job 12"));
      for (const one of [all[1], all[3]]) await change(db, one, rejected);
      expect([seen(), focused()]).toEqual([["Job 12"], rowOf("Job 12")]);
    });
  });

  it("among the assets of the same kind, after the one that has another kind by then", async () => {
    await openAt(now, { hash: "#/assets", apps, assets: ["One", "Two", "Three"].map((name) => buildAsset({ kindId: "cv", name }, name, NOW)) });
    const next = rowOf("One").nextElementSibling!;
    await enterOn(rowOf("One"));
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "resume" } }); await pass(0);
    await travel(-1);
    expect([rowOf("One").closest(".section")!.querySelector("h2")!.textContent, next.isConnected, focused()]).toEqual(["Resume", true, next]);
  });

  it("only as far as ten further on, then at what stands in its place, and else at the one just before", async () => {
    const all = jobs(16, "applied");
    const db = await openAt(now, { hash: "#/applications", apps: all });
    /** Leaves the third row while these go, and comes back. */
    const without = async (...gone: Application[]) => {
      for (const one of all) await change(db, one, { statusId: "applied" });
      act(() => rowOf("Job 12").focus());
      await go("#/companies");
      for (const one of gone) await change(db, one, rejected);
      await travel(-1);
    };
    // The first one that is further away than ten is noted only by its place.
    await without(all[0], ...all.slice(2, 12));
    expect([seen(), focused()]).toEqual([["Job 11", "Job 22", "Job 23", "Job 24", "Job 25"], rowOf("Job 22")]);
    await without(all[0], ...all.slice(2, 13));
    expect([seen(), focused()]).toEqual([["Job 11", "Job 23", "Job 24", "Job 25"], rowOf("Job 24")]);
    await without(...all.slice(2, 13));
    expect([seen(), focused()]).toEqual([["Job 10", "Job 11", "Job 23", "Job 24", "Job 25"], rowOf("Job 23")]);
    await without(all[0], ...all.slice(2, 15));
    expect([seen(), focused()]).toEqual([["Job 11", "Job 25"], rowOf("Job 11")]);
    await without(...all.slice(1, 15));
    expect([seen(), focused()]).toEqual([["Job 10", "Job 25"], heading("Applications")]);
  });
});
