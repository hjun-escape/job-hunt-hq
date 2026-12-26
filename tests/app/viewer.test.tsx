import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { NAV, PAGES } from "../../src/app/routes";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { createFakeAssets } from "../../src/capabilities/fakeAssets";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeSample } from "../../src/capabilities/fakeSample";
import { createCapabilities, DEV_PERSIST_KEY } from "../../src/capabilities/resolve";
import { absentCapabilities } from "../../src/capabilities/types";
import { makeDeadline, makeZoned } from "../../src/domain/dates";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";
import { PICK_LIST_LABELS } from "../../src/domain/pickLists";
import { failingDb } from "../store/gatedDb";
import { watchedDb } from "../store/watchedDb";

const NOW = "2026-09-11T00:00:00.000Z";
const TZ = "America/Toronto";
/** The Monday on which the tracker is looked at. What is overdue, due this week or over hangs on it. */
const TODAY = "2027-01-11T15:00:00.000Z";

const RECORDS = {
  "settings/main": { ...defaultSettings(TZ, NOW), fxRates: { USD: 1.36 } },
  "profile/main": defaultProfile(NOW),
  "companies/co_1": buildCompany({
    name: "Fernway", website: "https://example.com", cities: ["Toronto"], techStack: ["Go"], notes: "Calm place.",
    sponsorship: { CA: { policy: "yes", note: "Asked in May" } }, sources: [{ label: "Careers", url: "https://example.com/careers" }],
  }, "co_1", NOW),
  // Only a name, and no application.
  "companies/co_2": buildCompany({ name: "Oakline" }, "co_2", NOW),
  "applications/app_1": buildApplication({
    companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "applied", tier: "A", url: "https://example.com/jobs/1",
    jobDescription: "We need Go and gRPC.", deadline: makeDeadline("2027-02-01", TZ, true), notes: "Ask about the team.", tags: ["payments"],
    comp: { min: 100000, max: 120000, currency: "USD", period: "year" }, activity: [{ at: NOW, type: "note", text: "Sent" }],
    resumeAssetId: "as_1", coverLetterAssetId: "as_2", referrerContactId: "ct_1", recruiterContactId: "ct_1", answerIds: ["an_1", "an_2"],
  }, "app_1", NOW),
  // The one field that only a closed application has.
  "applications/app_2": buildApplication({ companyId: "co_1", title: "Data Engineer", countryId: "CA", channelId: "linkedin", statusId: "rejected" }, "app_2", NOW),
  // Overdue in both ways, and without a tier.
  "applications/app_3": buildApplication({
    companyId: "co_1", title: "Platform Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved",
    nextAction: "Ask about the team", nextActionDue: "2027-01-08", deadline: makeDeadline("2027-01-09", TZ, true),
  }, "app_3", NOW),
  // Due this week in both ways.
  "applications/app_4": buildApplication({
    companyId: "co_1", title: "Site Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved", tier: "B",
    nextAction: "Finish the letter", nextActionDue: "2027-01-13", deadline: makeDeadline("2027-01-14", TZ, true),
  }, "app_4", NOW),
  // Only what every application has.
  "applications/app_5": buildApplication({ companyId: "co_1", title: "Test Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved" }, "app_5", NOW),
  "interviews/iv_1": buildInterview({
    applicationId: "app_1", roundTypeId: "coding", scheduledAt: makeZoned("2027-01-12T10:00", TZ), meetingUrl: "https://example.com/meet",
    prepChecklist: [{ id: "ck_1", text: "Read the posting again", done: false }], interviewerContactIds: ["ct_1"],
  }, "iv_1", NOW),
  // One that is over and has no outcome yet, and one without a time whose application is gone.
  "interviews/iv_2": buildInterview({ applicationId: "app_1", roundTypeId: "recruiter-screen", scheduledAt: makeZoned("2027-01-06T10:00", TZ) }, "iv_2", NOW),
  "interviews/iv_3": buildInterview({ applicationId: "gone", roundTypeId: "final" }, "iv_3", NOW),
  "prep/pr_1": buildPrep({ kindId: "coding", title: "Two Sum", patterns: ["two pointers"], companyTags: ["Fernway"], sourceUrl: "https://example.com/two-sum", notes: "Use a **map**." }, "pr_1", NOW),
  // What the first application, its round and its company name, and a viewer never gets.
  "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "recruiter", companyId: "co_1" }, "ct_1", NOW),
  "assets/as_1": buildAsset({ kindId: "resume", name: "Backend resume" }, "as_1", NOW),
  "assets/as_2": buildAsset({ kindId: "cover-letter", name: "Letter" }, "as_2", NOW),
  "answers/an_1": buildAnswer({ kindId: "answer", title: "Why us", body: "Because." }, "an_1", NOW),
  "answers/an_2": buildAnswer({ kindId: "answer", title: "Why now", body: "It is time." }, "an_2", NOW),
};

/** Lets every answer that needs no real time arrive, and shows it. */
const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

/** The server shows a viewer nothing of a private page, not even that there is something. */
const isHidden = (path: string) => NAV.some((n) => n.private && n.key === path.split("/")[0]);

async function open(canEdit: boolean, records: Record<string, unknown> = RECORDS) {
  const real = createFakeDb();
  for (const [path, body] of Object.entries(records)) if (canEdit || !isHidden(path)) await real.doc(path).set(body as Record<string, unknown>);
  const { db, asked } = watchedDb(real, { refuse: !canEdit });
  const sample = createFakeSample({ json: () => ({ must: ["Go"], nice: ["gRPC"] }) });
  const caps = {
    ...absentCapabilities(), db: Promise.resolve(db), assets: Promise.resolve(createFakeAssets()), downloads: Promise.resolve(createFakeDownloads()),
    sample: Promise.resolve(sample), user: Promise.resolve({ canEdit: async () => canEdit }),
  };
  window.location.hash = "#/";
  render(<App capabilities={caps} />);
  await screen.findByText("Total");
  return { asked, sample };
}

const to = async (hash: string) => {
  await act(async () => {
    if (window.location.hash === hash) return;
    const arrived = new Promise((resolve) => { window.addEventListener("hashchange", resolve, { once: true }); });
    window.location.hash = hash;
    await arrived;
  });
  await settle();
};
/** Opens an address with nothing left over from the last visit, such as a filter, an open menu or the chosen columns. */
const visit = async (path: string) => { await to("#/nowhere"); localStorage.clear(); await to(`#${path}`); };
const press = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await settle(); };

interface Stop { name: string; open: () => Promise<void>; inDrawer?: boolean }
const page = (path: string): Stop => ({ name: path, open: () => visit(path) });
const drawer = (path: string): Stop => ({ ...page(path), inDrawer: true });
const tab = (path: string, name: string): Stop => ({
  name: `${path} ${name}`, inDrawer: true,
  open: async () => { await visit(path); fireEvent.click(screen.getByRole("tab", { name })); await settle(); },
});
/** One more list on the settings page, which is open already. */
const pickList = (list: string): Stop => ({
  name: "/settings",
  open: async () => { fireEvent.change(screen.getByLabelText("List"), { target: { value: list } }); await settle(); },
});

/** Addresses of records that are not there any more, as in an old link. */
const GONE = ["/applications/gone", "/companies/gone", "/interviews/gone", "/prep/gone"];

/** Every screen that somebody who may only look can open. A drawer is looked at without the page below it. */
const STOPS: Stop[] = [
  page("/"),
  { name: "/applications", open: async () => { await visit("/applications"); await press("Columns"); } },
  page("/applications?view=board"),
  ...["Overview", "Interviews", "Answers", "Activity", "Notes"].map((name) => tab("/applications/app_1", name)),
  drawer("/applications/app_2"),
  page("/companies"),
  drawer("/companies/co_1"),
  drawer("/companies/co_2"),
  page("/interviews"),
  drawer("/interviews/iv_1"),
  drawer("/interviews/iv_3"),
  page("/prep"),
  drawer("/prep/pr_1"),
  { name: "/prep/pr_1 Preview", inDrawer: true, open: async () => { await visit("/prep/pr_1"); await press("Preview"); } },
  ...GONE.map(drawer),
  page("/settings"),
  ...Object.keys(PICK_LIST_LABELS).map(pickList),
  page("/search?q=fernway"),
];

/** What a viewer may use on each of them: everything that only looks. */
const TOP = "input Search everything";
const FILTERS = [
  "button Table view", "button Board view", "input Search", "input Include closed",
  ...["country", "status", "tier", "channel", "sponsorship", "tag"].map((by) => `select Filter by ${by}`),
];
const DETAIL = ["Close", "Overview", "Interviews", "Answers", "Activity", "Notes"].map((name) => `button ${name}`);
const MAY: Record<string, string[]> = {
  "/": [TOP, "input All", "input By channel", "input By resume version"],
  "/applications": [
    TOP, ...FILTERS, "button Columns",
    ...["Where", "Status", "Tier / score", "Deadline", "Next action", "Channel", "Updated"].flatMap((name) => [`input Show ${name} column`, `button ${name}`]),
    "button Company", "button Role",
  ],
  "/applications?view=board": [TOP, ...FILTERS],
  "/applications/app_1 Overview": DETAIL,
  "/applications/app_1 Interviews": DETAIL,
  "/applications/app_1 Answers": DETAIL,
  "/applications/app_1 Activity": DETAIL,
  "/applications/app_1 Notes": DETAIL,
  "/applications/app_2": DETAIL,
  "/companies": [TOP, "input Search", ...["Company", "HQ", "Industry", "Applications", "Updated"].map((name) => `button ${name}`)],
  "/companies/co_1": ["button Close"],
  "/companies/co_2": ["button Close"],
  "/interviews": [
    TOP, "button 2027-01-12 (Tue) 10:00 EST Fernway · Backend Engineer Coding interview pending",
    "button Not scheduled (deleted application) Final pending", "button 2027-01-06 (Wed) 10:00 EST Fernway · Backend Engineer Recruiter screen pending",
    ...["When", "Application", "Round", "Outcome"].map((name) => `button ${name}`),
  ],
  "/interviews/iv_1": ["button Close"],
  "/interviews/iv_3": ["button Close"],
  "/prep": [
    TOP, "input Search", ...["kind", "pattern", "difficulty"].map((by) => `select Filter by ${by}`),
    ...["Title", "Kind", "Difficulty", "Confidence", "Attempts", "Last attempted", "Updated"].map((name) => `button ${name}`),
  ],
  "/prep/pr_1": ["button Close", "button Edit", "button Preview"],
  "/prep/pr_1 Preview": ["button Close", "button Edit", "button Preview"],
  ...Object.fromEntries(GONE.map((path) => [path, ["button Close"]])),
  "/settings": [TOP, "select List", "button Refresh storage usage", "button Download backup (JSON)", "select Collection to export", "button Export CSV"],
  "/search?q=fernway": [TOP],
};

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement | HTMLElement;
const CONTROLS = 'input, select, textarea, button, [draggable="true"]';
const controlsOf = ({ inDrawer }: Pick<Stop, "inDrawer">): Control[] => [...(inDrawer ? screen.getByRole("dialog") : document.body).querySelectorAll<Control>(CONTROLS)];
/** Switched off, or a text box that can be read and copied from and takes no change. */
const isOff = (el: Control) => ("disabled" in el && el.disabled) || ("readOnly" in el && el.readOnly);
/** A text that may be longer than its box and that Tab passes over: what lies below the last visible row cannot be read then. */
const isOutOfReach = (el: Control) => el.matches("textarea:disabled") || (el.matches("input:disabled") && /^(text|url|email)$/.test((el as HTMLInputElement).type) && (el as HTMLInputElement).value !== "");

/** What the person knows the control by: its `aria-label`, else its label, else its own text. */
function nameOf(el: Control): string {
  const named = el.getAttribute("aria-label");
  if (named) return named;
  const text = (("labels" in el ? el.labels?.[0] : undefined) ?? el).cloneNode(true) as Element;
  // What stands in a box is not its name, nor is a box in the label or on a card.
  text.querySelectorAll("input, select, textarea").forEach((box) => box.remove());
  const words: string[] = [];
  for (const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT); walker.nextNode();) words.push(walker.currentNode.textContent ?? "");
  return words.join(" ").replace(/[▲▼]/g, "").replace(/\s+/g, " ").trim();
}
const keyOf = (el: Control) => `${el.tagName.toLowerCase()} ${nameOf(el)}`;

/** Every control of every stop as "stop: control", those that are switched on apart from those that are not. */
async function walk(stops = STOPS) {
  const on = new Set<string>();
  const off = new Set<string>();
  const outOfReach = new Set<string>();
  for (const stop of stops) {
    await stop.open();
    for (const el of controlsOf(stop)) {
      (isOff(el) ? off : on).add(`${stop.name}: ${keyOf(el)}`);
      if (isOutOfReach(el)) outOfReach.add(`${stop.name}: ${keyOf(el)}`);
    }
  }
  return { on: [...on], off: [...off], outOfReach: [...outOfReach] };
}

const without = (all: string[], these: string[]) => all.filter((one) => !these.includes(one));
const listed = Object.entries(MAY).flatMap(([name, controls]) => controls.map((control) => `${name}: ${control}`));
const allowed = Object.values(MAY).flat();

/** Uses the control as a person would who tries it out. */
function use(el: Control) {
  if (el instanceof HTMLSelectElement) {
    const other = [...el.options].find((option) => option.value !== el.value);
    if (other) fireEvent.change(el, { target: { value: other.value } });
  } else if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(el.type))) {
    const typed: Record<string, string> = { number: "7", date: "2027-01-05", "datetime-local": "2027-01-05T10:00" };
    fireEvent.change(el, { target: { value: typed[el.type] ?? "Tidewater" } });
    fireEvent.keyDown(el, { key: "Enter" });
    if (el.form) fireEvent.submit(el.form);
    fireEvent.blur(el);
  } else {
    fireEvent.click(el);
  }
}
const errors = () => [...document.querySelectorAll('.toast-error, [role="alert"]')].map((el) => el.textContent);

describe("somebody who may only look", () => {
  // Only the date stands still. What waits for an answer goes on as always.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(TODAY) }); });
  afterEach(() => { vi.useRealTimers(); });

  it("stops at every page that is not private", () => {
    const open = Object.keys(PAGES).filter((key) => !NAV.some((n) => n.key === key && n.private));
    expect(new Set(STOPS.map((stop) => /^\/(\w*)/.exec(stop.name)?.[1]))).toEqual(new Set(open));
  });

  it("has something in every list of the dashboard that shows a viewer anything", async () => {
    await open(false);
    const kinds = (name: string) => within(screen.getByRole("region", { name })).getAllByRole("listitem").map((item) => item.querySelector(".muted")?.textContent);
    expect(kinds("Overdue")).toEqual(["Next action: Ask about the team", "Deadline passed, not applied"]);
    expect(kinds("Due this week")).toEqual(["Coding interview", "Next action: Finish the letter", "Deadline"]);
    expect(kinds("Upcoming interviews")).toEqual(["2027-01-12 (Tue) 10:00 EST"]);
  });

  it("finds every control that changes something switched off, and all others switched on", async () => {
    await open(false);
    const { on, outOfReach } = await walk();
    expect(without(on, listed), "switched on, and not in the list of what a viewer may use").toEqual([]);
    expect(without(listed, on), "a viewer may use it, and it is gone or switched off").toEqual([]);
    expect(outOfReach, "holds a text, and Tab passes over it").toEqual([]);
  }, 120_000);

  it("finds nothing else switched on in a tracker that is still empty", async () => {
    const { asked } = await open(false, {});
    const pages = STOPS.filter((stop) => !stop.inDrawer);
    const { on } = await walk(pages);
    // Without a round there is no list of them, and so nothing to open or to sort.
    const here = listed.filter((one) => pages.some(({ name }) => one.startsWith(`${name}: `)) && !one.startsWith("/interviews: button "));
    expect(without(on, here), "switched on, and not in the list of what a viewer may use").toEqual([]);
    expect(without(here, on), "a viewer may use it, and it is gone or switched off").toEqual([]);
    expect(asked).toEqual([]);
    expect(errors()).toEqual([]);
  }, 120_000);

  it("finds switched on as an editor what is switched off for a viewer", async () => {
    await open(false);
    const viewer = await walk();
    cleanup();
    await open(true);
    const editor = await walk();
    // Off for everybody: nothing is chosen yet, the record is in use, or the entry is the first or last of its list.
    const forNobody = without(viewer.off, editor.on);
    expect(forNobody.filter((one) => !/^\/settings: button (Move up|Move down|Delete) /.test(one))).toEqual([
      "/applications: input Show Company column", "/applications: input Show Role column",
      "/applications/app_1 Answers: button Attach", "/companies/co_1: button Delete company", "/interviews: button Add round",
      // An editor reads the interviewer's name there.
      "/interviews/iv_1: button Hidden from you",
    ]);
    // The rest is on for an editor, and in the same place for both. Only a card cannot be dragged at all, and what
    // belongs to a hidden record is not there.
    expect(without([...editor.on, ...editor.off], [...viewer.on, ...viewer.off])).toEqual([
      "Platform Engineer 2027-01-09 (Sat)", "Site Engineer B 2027-01-14 (Thu)", "Test Engineer", "Backend Engineer A 2027-02-01 (Mon)",
    ].map((card) => `/applications?view=board: article Fernway ${card}`).concat(
      ["Copy Why us", "Detach Why us", "Copy Why now", "Detach Why now"].map((name) => `/applications/app_1 Answers: button ${name}`),
      ["/interviews/iv_1: button Noor Haddad", "/interviews/iv_3: button Noor Haddad (Fernway)"],
    ));
    expect(editor.on).toEqual(expect.arrayContaining([
      "/applications/app_1 Overview: select Application status", "/applications/app_1 Overview: button Extract requirements", "/applications/app_1 Answers: button Draft with Claude",
      "/settings: select Home timezone", "/settings: input New entry", "/settings: button Move up applied", "/settings: button Delete ghosted",
    ]));
  }, 120_000);

  /** Collects every write that was asked for and every message about an error, by what was used last. */
  const watch = (asked: string[]) => {
    const trouble: string[] = [];
    let known = 0;
    const check = (what: string) => {
      trouble.push(...asked.splice(0).map((write) => `${what}: ${write}`));
      // A message stays for some seconds, and so over what is used next.
      const shown = errors();
      trouble.push(...shown.slice(known).map((message) => `${what}: ${message}`));
      known = shown.length;
      // What it opens or shows is a screen too, such as a table that no record matches or the closed ones on the board.
      const more = without(controlsOf({}).filter((now) => !isOff(now)).map(keyOf), allowed);
      trouble.push(...more.map((one) => `${what}: then ${one} is switched on`));
    };
    return { trouble, check };
  };

  it("changes nothing with anything that is switched on, and sees no error", async () => {
    const { asked, sample } = await open(false);
    const { trouble, check } = watch(asked);
    for (const [n, stop] of STOPS.entries()) {
      if (stop.name === STOPS[n - 1]?.name) continue; // the settings with one more pick list
      await stop.open();
      check(stop.name);
      const on = () => controlsOf(stop).filter((el) => !isOff(el));
      for (const [i, control] of on().map(keyOf).entries()) {
        const what = `${stop.name}: ${control}`;
        await stop.open();
        const el = on()[i];
        if (!el || keyOf(el) !== control) {
          trouble.push(`${what}: gone after the ones before it were used`);
          continue;
        }
        use(el);
        await settle();
        check(what);
      }
    }

    await visit("/applications?view=board");
    const column = screen.getByRole("region", { name: "Interviewing" });
    fireEvent.dragOver(column);
    if (column.className !== "kanban-col") trouble.push("a card over another column: it is offered as a place to drop it");
    fireEvent.drop(column, { dataTransfer: { getData: () => "app_1" } });
    await settle();
    check("a card dropped on another column");
    expect(screen.getByRole("region", { name: "Applied" }).textContent).toContain("Backend Engineer");

    expect(trouble).toEqual([]);
    expect(sample.calls).toEqual([]);
  }, 120_000);

  /** What an element was given in the code, such as `onClick`. React keeps it on the element, under a name of its own. */
  const propsOf = (el: Element): Record<string, unknown> | undefined => {
    const name = Object.keys(el).find((key) => key.startsWith("__reactProps$"));
    return name ? (el as unknown as Record<string, Record<string, unknown>>)[name] : undefined;
  };
  const PRESSED = ["onClick", "onDoubleClick", "onMouseDown", "onPointerDown", "onKeyDown"];
  /** Everything that does something when it is pressed or typed in, whatever it is called and however it looks. Buttons,
   * fields and forms are left to the test before. A drawer comes with the ground around it, which closes it. */
  const pressable = (stop: Stop): HTMLElement[] => {
    const root = stop.inDrawer ? screen.getByRole("dialog").parentElement! : document.body;
    const all = [root, ...root.querySelectorAll<HTMLElement>("*")];
    if (!all.some(propsOf)) throw new Error("No element has a key that starts with __reactProps$. React must call it something else now, and without it this test sees nothing.");
    return all.filter((el) => el.matches("a[href], [contenteditable]") || (!el.matches("button, input, select, textarea, form") && PRESSED.some((on) => propsOf(el)?.[on])));
  };

  it("changes nothing with a link, a row, a card or anything else that can be pressed or typed in", async () => {
    const { asked, sample } = await open(false);
    const { trouble, check } = watch(asked);
    const ways: [string, (el: HTMLElement) => void][] = [
      ["pointer down", (el) => fireEvent.pointerDown(el)],
      ["mouse down", (el) => fireEvent.mouseDown(el)],
      ["pressed", (el) => fireEvent.click(el)],
      ["pressed twice", (el) => fireEvent.doubleClick(el)],
      ["Enter", (el) => fireEvent.keyDown(el, { key: "Enter" })],
      ["Space", (el) => fireEvent.keyDown(el, { key: " " })],
      ["typed in and left", (el) => { fireEvent.input(el, { target: { textContent: "Tidewater" } }); fireEvent.blur(el); }],
    ];
    const seen = new Set<string>();
    const shown = () => window.location.hash + document.body.innerHTML;
    for (const [n, stop] of STOPS.entries()) {
      if (stop.name === STOPS[n - 1]?.name) continue; // the settings with one more pick list
      await stop.open();
      for (let i = 0; i < pressable(stop).length; i++) {
        for (const [how, go] of ways) {
          const el = pressable(stop)[i];
          // Writing in a link or a row would only spoil the test's own page.
          if (how === "typed in and left" && !el.isContentEditable && !el.hasAttribute("contenteditable")) continue;
          seen.add(el.tagName);
          const what = `${stop.name}: ${el.tagName.toLowerCase()} ${el.textContent?.slice(0, 80)}, ${how}`;
          const before = shown();
          go(el);
          await settle();
          check(what);
          if (shown() !== before) await stop.open();
        }
      }
    }
    expect(trouble).toEqual([]);
    expect(sample.calls).toEqual([]);
    // The last two are a drawer and the ground around it.
    expect([...seen].sort()).toEqual(["A", "ARTICLE", "ASIDE", "DIV", "TR"]);
  }, 120_000);
});

describe("what somebody who may only look reads", () => {
  /** The words of a drawer or of the page, without its line. */
  const words = () => (screen.queryByRole("dialog") ?? screen.getByRole("main")).textContent ?? "";
  const chosen = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0].text;
  const people = [["a viewer", false], ["an editor", true]] as const;

  const NEW = { "settings/main": RECORDS["settings/main"], "companies/co_1": RECORDS["companies/co_2"], "applications/app_1": buildApplication({ companyId: "co_1", title: "Test Engineer", countryId: "CA", channelId: "linkedin", statusId: "rejected" }, "app_1", NOW) };
  const EMPTY: [string, Stop, string, string][] = [
    ["the table of applications", page("/applications"), "No applications match.", ' Add one with "New application".'],
    ["the rounds", page("/interviews"), "No interview rounds yet.", " Add one for an open application."],
    ["the prep items", page("/prep"), "No prep items yet.", " Track coding problems, system design topics and behavioral stories here."],
    ["the rounds of an application", tab("/applications/app_1", "Interviews"), "No rounds yet.", " Add the recruiter screen as soon as it's booked."],
    ["the answers of an application", tab("/applications/app_1", "Answers"), "No answers attached.", " Attach the ones you used or plan to use for this application."],
  ];
  it.each(EMPTY)("is asked to add nothing where %s would be, and an editor is", async (_what, stop, says, asks) => {
    for (const [who, canEdit] of people) {
      await open(canEdit, NEW);
      await stop.open();
      expect(words(), who).toContain(says);
      expect(words().includes(asks), who).toBe(canEdit);
      cleanup();
    }
  });

  it("is asked to add no company, and an editor is", async () => {
    for (const [who, canEdit] of people) {
      await open(canEdit, {});
      await visit("/companies");
      expect(words(), who).toContain("No companies yet.");
      expect(words().includes(" Add one above, or create an application and its company is created for you."), who).toBe(canEdit);
      cleanup();
    }
  });

  it("is told to drop nothing in an empty column of the board, and an editor is", async () => {
    for (const [who, canEdit] of people) {
      await open(canEdit, NEW);
      await visit("/applications?view=board");
      const column = screen.getByRole("region", { name: "Interviewing" });
      expect(column.textContent, who).toBe(canEdit ? "Interviewing 0Drop here" : "Interviewing 0");
      cleanup();
    }
  });

  it("is not told to set a rate for a foreign salary, and an editor is", async () => {
    const paid = buildApplication({ companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved", comp: { min: 90000, currency: "EUR", period: "year" } }, "app_1", NOW);
    for (const [who, canEdit] of people) {
      await open(canEdit, { ...NEW, "applications/app_1": paid });
      await visit("/applications/app_1");
      expect(words().includes("Set a rate for EUR in Settings"), who).toBe(canEdit);
      expect(words().includes("No rate for EUR"), who).toBe(!canEdit);
      cleanup();
    }
  });

  it("is asked to add nothing on any other screen either, and gets no link to a page that is hidden", async () => {
    const ASKS = /\b(add|attach|choose|drop|manage|paste|pick|set|track|upload)\b/i;
    /** What stands in boxes for something new, beside a label or in place of one. */
    const NAMES = ["Label", "https://", "Name", "Two Sum, Design a rate limiter, 'Tell me about a conflict'…"];
    const closed = NAV.filter((n) => n.private).map((n) => `a[href^="#${n.to}"]`).join(", ");
    for (const [records, stops] of [[RECORDS, STOPS], [{}, STOPS.filter((stop) => !stop.inDrawer)]] as const) {
      await open(false, records);
      const found: string[] = [];
      for (const stop of stops) {
        await stop.open();
        for (const el of document.querySelectorAll(".muted, .empty, .field-hint")) if (ASKS.test(el.textContent ?? "")) found.push(`${stop.name}: ${el.textContent}`);
        // In a box that is there to be read a hint would look like its text, and "1.36" like a rate that is stored.
        for (const el of document.querySelectorAll<HTMLInputElement>("[placeholder]")) if (el.readOnly || (el.disabled && !NAMES.includes(el.placeholder))) found.push(`${stop.name}: ${el.placeholder}`);
        for (const el of document.querySelectorAll(closed)) found.push(`${stop.name}: link to ${el.getAttribute("href")}`);
      }
      expect(found).toEqual([]);
      cleanup();
    }
  }, 120_000);

  it("reads that a record is hidden where an application names one, and nothing new where it names none", async () => {
    await open(false);
    await visit("/applications/app_1");
    const FIELDS = ["Resume version", "Cover letter", "Referrer", "Recruiter"];
    expect(FIELDS.map(chosen)).toEqual(FIELDS.map(() => "Hidden from you"));
    await visit("/applications/app_5");
    expect(FIELDS.map(chosen)).toEqual(["None yet", "None yet", "No referrer", "No recruiter"]);
  });

  it("reads how many attached answers are hidden", async () => {
    const one = { ...RECORDS["applications/app_5"], answerIds: ["an_1"] };
    await open(false, { ...RECORDS, "applications/app_5": one });
    await tab("/applications/app_1", "Answers").open();
    expect(screen.getByRole("tabpanel").textContent).toContain("Hidden from you: 2 answers.");
    expect(words()).not.toContain("No answers attached");
    await tab("/applications/app_5", "Answers").open();
    expect(screen.getByRole("tabpanel").textContent).toContain("Hidden from you: 1 answer.");
  });

  it("reads that an interviewer is hidden, and nothing new for a round without one", async () => {
    await open(false);
    await visit("/interviews/iv_1");
    const interviewers = () => screen.getByRole("group", { name: "Interviewers" }).textContent;
    expect(interviewers()).toBe("Hidden from you");
    await visit("/interviews/iv_2");
    expect(interviewers()).toBe("No options");
  });

  it("reads that contacts are hidden, not that there are none", async () => {
    await open(false);
    expect(screen.getByRole("region", { name: "Follow-ups" }).textContent).toBe("Follow-upsContacts are hidden from you.");
    for (const company of ["co_1", "co_2"]) {
      await visit(`/companies/${company}`);
      expect(screen.getByRole("heading", { name: /^Contacts/ }).textContent).toBe("Contacts");
      expect(words()).toContain("Contacts are hidden from you.");
      expect(words()).not.toContain("No contacts");
    }
  });

  it("reads in the funnel that a resume is hidden, not that it was deleted", async () => {
    await open(false);
    fireEvent.click(screen.getByLabelText("By resume version"));
    expect(within(screen.getByRole("region", { name: "Funnel" })).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Hidden from you", "No resume linked"]);
  });

  it.each(["/contacts", "/contacts/ct_1", "/contacts/gone", "/assets/as_1", "/answers/an_1", "/profile"])("reads at %s that the page is hidden, whether or not there is such a record", async (path) => {
    const { asked } = await open(false);
    await visit(path);
    expect(screen.getByRole("heading", { name: "This page is hidden from you" })).toBeTruthy();
    expect(words()).toContain("Only the owner and Editors of this tracker can open it.");
    expect(words()).not.toContain("Nothing at");
    expect(screen.getByRole("link", { name: "Go to the dashboard" }).getAttribute("href")).toBe("#/");
    expect(controlsOf({}).filter((el) => !isOff(el)).map(keyOf)).toEqual([TOP]);
    expect(asked).toEqual([]);
    cleanup();
    await open(true);
    await visit(path);
    expect(document.body.textContent).not.toContain("hidden from you");
    expect(document.body.textContent).not.toContain("Only the owner and Editors");
  });

  it("reads at an address that is no page that there is nothing, and so does an editor", async () => {
    for (const [who, canEdit] of people) {
      await open(canEdit);
      for (const path of ["/nowhere", "/nowhere/ct_1"]) {
        await visit(path);
        expect(screen.getByRole("heading", { name: `Nothing at ${path}` }), who).toBeTruthy();
        expect(screen.getByRole("link", { name: "Go to the dashboard" }), who).toBeTruthy();
        expect(words(), who).not.toContain("hidden");
      }
      cleanup();
    }
  });

  const exported = () => [...screen.getByLabelText<HTMLSelectElement>("Collection to export").options].map((option) => option.text);

  it("reads what a search and an export leave out", async () => {
    await open(false);
    await visit("/search");
    expect(words()).toContain("Type in the search box above to find companies and applications.");
    await visit("/search?q=noor");
    expect(words()).toContain("No matches for “noor” in companies and applications.");
    await visit("/settings");
    expect(words()).toContain("An export holds the records you can see and the settings. Contacts, assets, answers and the profile are hidden from you.");
    expect(words()).not.toContain("every record");
    expect(exported()).toEqual(["Applications", "Companies", "Interviews", "Prep"]);
  });

  it("reads the same in the preview on the own computer, which holds every record", async () => {
    const stops = [page("/"), ...STOPS.filter((stop) => stop.inDrawer), page("/contacts"), page("/search?q=noor")];
    const read = async () => {
      const said: string[] = [];
      for (const stop of stops) {
        await stop.open();
        said.push(`${stop.name}: ${words()}`);
      }
      return said;
    };
    await open(false);
    const online = await read();
    cleanup();
    localStorage.setItem(DEV_PERSIST_KEY, JSON.stringify(RECORDS));
    window.history.replaceState(null, "", "/dev.html?viewer#/");
    try {
      render(<App capabilities={createCapabilities()} />);
      await screen.findByText("Total");
      expect(await read()).toEqual(online);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("is the only one who reads it: to an editor a missing record is missing", async () => {
    const { "contacts/ct_1": _contact, "assets/as_1": _resume, "assets/as_2": _letter, "answers/an_1": _why, "answers/an_2": _now, ...rest } = RECORDS;
    await open(true, rest);
    expect(screen.getByRole("region", { name: "Follow-ups" }).textContent).toBe("Follow-upsNo one is waiting on you.");
    fireEvent.click(screen.getByLabelText("By resume version"));
    expect(screen.getByRole("region", { name: "Funnel" }).textContent).toContain("Deleted resume");
    await visit("/applications/app_1");
    expect(["Resume version", "Cover letter", "Referrer", "Recruiter"].map(chosen)).toEqual(["None yet", "None yet", "No referrer", "No recruiter"]);
    expect(words()).toContain("Manage files under Assets and people under Contacts.");
    await tab("/applications/app_1", "Answers").open();
    expect(words()).toContain("No answers attached. Attach the ones");
    expect(screen.getByRole("link", { name: "Manage the bank" })).toBeTruthy();
    await visit("/interviews/iv_1");
    expect(screen.getByRole("group", { name: "Interviewers" }).textContent).toBe("No options");
    await visit("/companies/co_1");
    expect(words()).toContain("Contacts (0)No contacts at this company yet. Add them under Contacts.");
    await visit("/search");
    expect(words()).toContain("Type in the search box above to find companies, applications, contacts and answers.");
    await visit("/search?q=noor");
    expect(screen.getByText("No matches for “noor”.")).toBeTruthy();
    await visit("/settings");
    expect(words()).toContain("The backup holds every record, your settings and profile. Uploaded files are not included; their ids are.");
    expect(exported()).toEqual(["Applications", "Companies", "Contacts", "Assets", "Answers", "Interviews", "Prep"]);
    for (const stop of STOPS) {
      await stop.open();
      expect(document.body.textContent, stop.name).not.toMatch(/hidden from you/i);
    }
  }, 120_000);
});

describe("the line for somebody who may only look", () => {
  const LINE = "You can look at this tracker but not change it. Only its owner and Editors can.";
  const STORAGE = "Storage is unavailable in this view. You can browse, but changes will not be saved.";
  const show = async (db: DB | null, canEdit: boolean) => {
    window.location.hash = "#/";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db), user: Promise.resolve({ canEdit: async () => canEdit }) }} />);
    await screen.findByText("Total");
    await settle();
  };
  const lines = (root: ParentNode = document) => [...root.querySelectorAll(".banner")].map((el) => el.textContent);
  const RECORD = ["/applications/app_1", "/companies/co_1", "/interviews/iv_1", "/prep/pr_1"];

  it("stands above every page of a viewer", async () => {
    // What a viewer gets of a tracker nobody has opened yet: neither settings nor a profile, and every write and lease refused.
    const { db, asked } = watchedDb(createFakeDb(), { refuse: true });
    await show(db, false);
    for (const { key, to: path } of NAV.filter((n) => !n.private)) {
      await to(`#${path}`);
      expect(lines(), key).toEqual([LINE]);
      const line = screen.getByRole("note");
      expect(line.textContent).toBe(LINE);
      expect(line.compareDocumentPosition(screen.getByRole("heading", { level: 1 }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    expect(screen.queryByRole("alert")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("is not there for an editor", async () => {
    await show(createFakeDb(), true);
    expect(lines()).toEqual([]);
  });

  it("stands in every record that a viewer opens, and is read out only there", async () => {
    await open(false);
    for (const path of RECORD) {
      await visit(path);
      const dialog = screen.getByRole("dialog");
      expect(lines(dialog), path).toEqual([LINE]);
      // The page still shows its own below the drawer, and a screen reader must not come across both.
      expect(lines(), path).toEqual([LINE, LINE]);
      expect(screen.getAllByRole("note").map((el) => dialog.contains(el)), path).toEqual([true]);
      await press("Close");
      expect(screen.getAllByRole("note").map((el) => el.textContent), `${path} closed`).toEqual([LINE]);
    }
  });

  it("is the one about storage in the open record of an editor whose storage fails", async () => {
    const real = createFakeDb();
    for (const [path, body] of Object.entries(RECORDS)) await real.doc(path).set(body as Record<string, unknown>);
    const { db, fail } = failingDb(real);
    await show(db, true);
    await visit("/companies/co_1");
    expect(lines()).toEqual([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(fail);
    warn.mockRestore();
    for (const path of RECORD) {
      await visit(path);
      const dialog = screen.getByRole("dialog");
      expect(lines(dialog), path).toEqual([STORAGE]);
      expect(screen.getAllByRole("alert").map((el) => dialog.contains(el)), path).toEqual([true]);
      expect(screen.queryByRole("note"), path).toBeNull();
    }
  });

  it("is in no record of an editor", async () => {
    await open(true);
    for (const path of RECORD) {
      await visit(path);
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(lines(), path).toEqual([]);
    }
  });

  /** Storage that is there and then gives up. */
  const broken = (): DB => {
    const db = createFakeDb();
    const die = (_next: unknown, error?: (e: DbError) => void) => { error?.({ code: "revoked", message: "" }); return () => {}; };
    return { doc: db.doc, collection: (path) => ({ ...db.collection(path), onSnapshot: die }) };
  };
  it.each([
    ["an editor without storage", () => null, true], ["a viewer without storage", () => null, false],
    ["an editor whose storage fails", broken, true], ["a viewer whose storage fails", broken, false],
  ])("leaves the place to the one about storage for %s", async (_who, db, canEdit) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); // the app logs why storage failed
    await show(db(), canEdit);
    warn.mockRestore();
    expect(lines()).toEqual([STORAGE]);
    expect(screen.getByRole("alert").textContent).toBe(STORAGE);
    expect(screen.queryByRole("note")).toBeNull();
  });
});
