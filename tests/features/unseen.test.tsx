import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeSample } from "../../src/capabilities/fakeSample";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildInterview, buildPrep } from "../../src/domain/factories";
import type { Application, Company, Interview, Profile, Settings } from "../../src/domain/types";
import { deafDb } from "../store/deafDb";

// The whole app, on a page that has not heard of what another window has saved.

const NOW = "2026-09-11T00:00:00.000Z";
const REFUSED = "This was changed elsewhere in the meantime. Nothing was saved, and you now see what is stored.";
/** The same after it has been said that something was not saved. */
const WHY = "This was changed elsewhere in the meantime, and you now see what is stored.";
const notSaved = (what: string) => `${what} was not saved. ${WHY}`, notMoved = (what: string) => `${what} was not moved. ${WHY}`;
const overtaken = (label: string, text: string) => `"${label}" changed elsewhere while you were typing. Not saved: "${text}".`;
const LISTS = ["companies", "applications", "contacts", "assets", "answers", "interviews", "prep"];
const [JOB, COMPANY, SETTINGS, PROFILE, PREP, ROUND] = ["applications/app_1", "companies/co_1", "settings/main", "profile/main", "prep/pr_1", "interviews/iv_1"];
const settings = defaultSettings("America/Toronto", NOW);
const RECORDS: Record<string, object> = {
  [SETTINGS]: settings,
  [PROFILE]: { ...defaultProfile(NOW), name: "Noor", phones: [{ label: "CA", value: "10" }], workAuth: { CA: { status: "Citizen", needsSponsorship: null, formSentence: "" } } },
  [COMPANY]: buildCompany({ name: "Fernway" }, "co_1", NOW),
  [JOB]: { ...buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied", appliedAt: "2026-09-10", jobDescription: "Knead." }, "app_1", NOW), notes: "Warm" },
  [PREP]: buildPrep({ kindId: "coding", title: "Two loaves" }, "pr_1", NOW),
  // An import can leave out what is not done.
  [ROUND]: { ...buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW), prepChecklist: [{ id: "ck_1", text: "Read the posting" }] },
};

/** Opens a page that hears nothing more, and has another window save `theirs`, each on top of what is there. */
async function open(hash: string, theirs: Record<string, object>, reply: object = {}) {
  const db = createFakeDb(), paths = [SETTINGS, PROFILE, ...LISTS], page = deafDb(db, paths);
  db._load(structuredClone(RECORDS) as Record<string, Record<string, unknown>>);
  for (const path of paths) await page.hear(path);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(page.db), user: Promise.resolve({ canEdit: async () => true }), sample: Promise.resolve(createFakeSample({ json: () => reply })) }} />);
  // A drawer first says that it does not find the record, until its list has arrived.
  const isOpen = () => !!document.querySelector(/^#\/[a-z]+\/[a-z]/.test(hash) ? "[role=dialog] select, [role=dialog] textarea" : "main h1");
  await waitFor(() => expect(isOpen()).toBe(true), { timeout: 10_000 });
  await settle();
  const stored = <T,>(path: string) => structuredClone(db._dump()[path]) as T;
  const elsewhere = async (path: string, change: object) => { await db.doc(path).set({ ...stored<object>(path), ...change }); };
  for (const [path, change] of Object.entries(theirs)) await elsewhere(path, change);
  return { page, stored, elsewhere };
}
/** Lets every save end. */
const settle = () => act(() => new Promise<void>((done) => { setTimeout(done, 20); }));
const inFront = () => document.querySelector<HTMLElement>("[role=dialog]") ?? document.body;
type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
function box(name: string): Box {
  const nameOf = (one: Box) => one.getAttribute("aria-label") ?? (one.labels?.[0]?.querySelector(".field-label") ?? one.labels?.[0])?.textContent;
  const found = [...inFront().querySelectorAll<Box>("input, select, textarea")].find((one) => nameOf(one) === name);
  if (!found) throw new Error(`"${name}" is not on the page.`);
  return found;
}
const button = (name: string) => [...inFront().querySelectorAll("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name) as HTMLButtonElement;
const press = async (name: string) => { fireEvent.click(button(name)); await settle(); };
const type = (name: string, value: string) => { fireEvent.change(box(name), { target: { value } }); };
const leave = (name: string) => { fireEvent.blur(box(name)); };
const choose = async (name: string, value: string) => { type(name, value); await settle(); };
const enter = async (name: string, value: string) => { type(name, value); leave(name); await settle(); };
const messages = () => [...document.querySelectorAll(".toast p")].map((message) => message.textContent);
const other = (id: string, change: object) => ({ pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => (s.id === id ? { ...s, ...change } : s)) } });

describe("what another window has changed, and this page has not heard of", () => {
  it.each<[string, string, string, string, string, object, (doc: never) => unknown]>([
    ["#/applications/app_1", "Application status", "interviewing", "rejected", JOB, { statusId: "rejected" }, (doc: Application) => doc.statusId],
    ["#/applications/app_1", "Application tier", "A", "B", JOB, { tier: "B" }, (doc: Application) => doc.tier],
    ["#/applications/app_1", "Period", "month", "hour", JOB, { comp: { currency: "CAD", period: "hour" } }, (doc: Application) => doc.comp?.period],
    ["#/companies/co_1", "Canada sponsorship", "yes", "no", COMPANY, { sponsorship: { CA: { policy: "no" } } }, (doc: { sponsorship: { CA: object } }) => (doc.sponsorship.CA as { policy: string }).policy],
    ["#/settings", "Home timezone", "Asia/Seoul", "Europe/London", SETTINGS, { homeTz: "Europe/London" }, (doc: Settings) => doc.homeTz],
    ["#/settings", "Color offer", "amber", "red", SETTINGS, other("offer", { color: "red" }), (doc: Settings) => doc.pickLists.statuses.find(({ id }) => id === "offer")?.color],
  ])("is not replaced by a choice: on %s, %s", async (hash, name, mine, theirs, path, change, is) => {
    const { stored } = await open(hash, { [path]: change }), before = stored(path);
    await choose(name, mine);
    expect([box(name).value, messages(), stored(path)]).toEqual([theirs, [notSaved(name)], before]);
    await choose(name, mine);
    expect([box(name).value, messages(), is(stored(path) as never)]).toEqual([mine, [notSaved(name)], mine]);
  });

  it.each<[string, string, string, string, string, object, (doc: never) => unknown]>([
    ["#/applications/app_1", "City", "Lima", "Oslo", JOB, { city: "Oslo" }, (doc: Application) => doc.city],
    ["#/applications/app_1", "Min", "6", "5", JOB, { comp: { min: 5, currency: "CAD", period: "year" } }, (doc: Application) => `${doc.comp?.min}`],
    ["#/applications/app_1", "Applied on", "2026-09-02", "2026-09-05", JOB, { appliedAt: "2026-09-05" }, (doc: Application) => doc.appliedAt],
    ["#/companies/co_1", "Interview process", "Two calls", "One call", COMPANY, { interviewProcess: "One call" }, (doc: { interviewProcess: string }) => doc.interviewProcess],
    ["#/settings", "Follow-up cadence (days)", "3", "21", SETTINGS, { followUpCadenceDays: 21 }, (doc: Settings) => `${doc.followUpCadenceDays}`],
    ["#/settings", "Label offer", "An offer", "The offer", SETTINGS, other("offer", { label: "The offer" }), (doc: Settings) => doc.pickLists.statuses.find(({ id }) => id === "offer")?.label],
    ["#/profile", "Full name", "Noor H.", "Noor Haddad", PROFILE, { name: "Noor Haddad" }, (doc: { name: string }) => doc.name],
    ["#/profile", "Canada work status", "PGWP", "PR", PROFILE, { workAuth: { CA: { status: "PR", needsSponsorship: null, formSentence: "" } } }, (doc: Profile) => doc.workAuth.CA.status],
  ])("is not replaced by a text, which the message gives back: on %s, %s", async (hash, name, mine, theirs, path, change, is) => {
    const copied: string[] = [];
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
    try {
      const { stored } = await open(hash, { [path]: change }), before = stored(path);
      await enter(name, mine);
      expect([box(name).value, messages(), stored(path)]).toEqual([theirs, [overtaken(name, mine)], before]);
      expect(document.body.textContent).not.toContain("Not saved yet.");
      fireEvent.click([...document.querySelectorAll<HTMLButtonElement>(".toast button")].find((one) => one.textContent === "Copy")!);
      await settle();
      expect(copied).toEqual([mine]);
      await enter(name, mine);
      expect([box(name).value, messages(), is(stored(path) as never)]).toEqual([mine, [overtaken(name, mine), "Copied."], mine]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([["#/applications/app_1", JOB, "deadline", "Deadline"], ["#/interviews/iv_1", ROUND, "scheduledAt", "Scheduled"]])("is not replaced by a zone either, which is named and not the date beside it: on %s", async (hash, path, field, label) => {
    const at = (day: string) => ({ [field]: { at: `2027-02-${day}T15:00:00.000Z`, tz: "America/Toronto", ...(field === "deadline" ? { dateOnly: false } : {}) } }), name = `${label} timezone`;
    const { page, stored, elsewhere } = await open(hash, { [path]: at("04") });
    await act(() => page.hear(path.split("/")[0]));
    await elsewhere(path, at("05"));
    await choose(name, "Asia/Seoul");
    expect([box(`${label} date and time`).value, box(name).value, messages(), stored(path)]).toMatchObject(["2027-02-05T10:00", "America/Toronto", [notSaved(name)], at("05")]);
  });

  it.each<[string, object, note: string]>([
    ["a policy of false", { CA: { policy: false } }, ""], ["false in place of a policy", { CA: false }, ""], ["one with a note", { CA: { policy: false, note: "Told by the recruiter" } }, "Told by the recruiter"],
  ])("is not replaced where it is a No that is written as false: %s", async (_, sponsorship, note) => {
    const { stored } = await open("#/companies/co_1", { [COMPANY]: { sponsorship } }), before = stored(COMPANY);
    expect(box("Canada sponsorship").value).toBe("unknown");
    await choose("Canada sponsorship", "yes");
    expect([box("Canada sponsorship").value, box("Canada note").value, messages(), stored(COMPANY)]).toEqual(["no", note, [notSaved("Canada sponsorship")], before]);
    await choose("Canada sponsorship", "yes");
    expect([box("Canada sponsorship").value, messages().length, stored<Company>(COMPANY).sponsorship.CA]).toMatchObject(["yes", 1, { policy: "yes", ...(note ? { note } : {}) }]);
  });

  it("is not replaced by a text either where it is a No that is written as false", async () => {
    const { stored } = await open("#/profile", { [PROFILE]: { selfId: { veteran: false } } }), before = stored(PROFILE);
    expect(box("Veteran status").value).toBe("");
    await enter("Veteran status", "Yes");
    expect([messages(), stored(PROFILE)]).toEqual([[overtaken("Veteran status", "Yes")], before]);
    await enter("Veteran status", "Yes");
    expect([messages().length, stored<Profile>(PROFILE).selfId]).toEqual([1, { veteran: "Yes" }]);
  });

  it("is not replaced by a move on the board, where the card then stands in the column it was moved to", async () => {
    const { stored } = await open("#/applications?view=board", { [JOB]: { statusId: "final" } });
    const move = box("Move Fernway · Baker to"), column = () => document.querySelector("#kanban-card-app_1")?.closest("section")?.getAttribute("aria-label");
    expect(move.value).toBe("applied");
    await choose("Move Fernway · Baker to", "interviewing");
    expect([column(), messages(), stored<Application>(JOB).statusId]).toEqual([expect.stringContaining("Final round"), [notMoved("Baker, Fernway")], "final"]);
    await choose("Move Fernway · Baker to", "interviewing");
    expect([column(), messages(), stored<Application>(JOB).statusId]).toEqual([expect.stringContaining("Interviewing"), [notMoved("Baker, Fernway")], "interviewing"]);
  });

  it("does not keep the person from anything else", async () => {
    const { stored } = await open("#/applications/app_1", { [JOB]: { city: "Oslo", tags: ["bread"] } });
    await enter("Team", "Ovens");
    await choose("Level", "senior");
    expect([messages(), box("City").value, stored(JOB)]).toMatchObject([[], "Oslo", { city: "Oslo", team: "Ovens", levelId: "senior", tags: ["bread"] }]);
  });

  it("takes the place of what someone fills in to add something, which stays in its boxes", async () => {
    const { stored } = await open("#/settings", { [SETTINGS]: { fxRates: { USD: 1.4 } } });
    type("Currency code", "USD");
    type("Rate", "1.5");
    await press("Add rate");
    expect([messages(), box("Currency code").value, box("Rate").value, stored<Settings>(SETTINGS).fxRates]).toEqual([[REFUSED], "USD", "1.5", { USD: 1.4 }]);
    await press("Add rate");
    expect([messages(), box("Rate").value, stored<Settings>(SETTINGS).fxRates]).toEqual([[REFUSED], "", { USD: 1.5 }]);
  });
});

describe("what another window has only written in another way, so that the page looks the same", () => {
  it("does not keep a policy from being chosen", async () => {
    const { stored } = await open("#/companies/co_1", { [COMPANY]: { sponsorship: { CA: { policy: "unknown" } } } });
    await choose("Canada sponsorship", "yes");
    expect([box("Canada sponsorship").value, messages(), stored<Company>(COMPANY).sponsorship.CA]).toEqual(["yes", [], { policy: "yes" }]);
  });

  const list = (...items: object[]) => ({ prepChecklist: items }), item = { id: "ck_1", text: "Read the posting" };
  const isDone = (doc: Interview) => doc.prepChecklist[0].done, isArchived = (doc: Settings) => doc.pickLists.statuses.find(({ id }) => id === "offer")?.archived;
  const tick = (name: string) => box(name) as HTMLInputElement;
  const TICKS: [hash: string, name: string, called: string, path: string, not: object, done: object, is: (doc: never) => unknown][] = [
    ["#/settings", "Archive offer", "Archive offer", SETTINGS, other("offer", { archived: false }), other("offer", { archived: true }), isArchived],
    ["#/interviews/iv_1", "Read the posting", 'The tick of "Read the posting"', ROUND, list({ ...item, done: false }), list({ ...item, done: true }), isDone],
  ];
  it.each(TICKS)("does not keep a box from being ticked: on %s, %s", async (hash, name, _, path, not, _done, is) => {
    const { stored } = await open(hash, { [path]: not });
    expect([tick(name).checked, is(stored(path) as never)]).toEqual([false, false]);
    fireEvent.click(tick(name));
    await settle();
    expect([tick(name).checked, messages(), is(stored(path) as never)]).toEqual([true, [], true]);
  });

  it.each(TICKS)("is told apart from a tick that it has set, which two quick clicks here do not take away: on %s, %s", async (hash, name, called, path, _not, done, is) => {
    const { stored } = await open(hash, { [path]: done });
    for (const now of [true, false]) { fireEvent.click(tick(name)); expect(tick(name).checked).toBe(now); }
    await settle();
    expect([tick(name).checked, messages(), is(stored(path) as never)]).toEqual([true, [notSaved(called)], true]);
  });
});

describe("a change that comes to nothing, on a page that has not heard why", () => {
  const phones = [{ label: "CA", value: "10" }, { label: "KR", value: "20" }], numbers = () => [...document.querySelectorAll("input")].filter((one) => /^Phone numbers \d+ Number$/.test(one.labels?.[0]?.textContent ?? "")).map((one) => one.value);
  const channels = [...settings.pickLists.channels, { id: "job-fair", label: "Job fair" }], withFair = { [SETTINGS]: { pickLists: { ...settings.pickLists, channels } } };
  const labels = () => [...document.querySelectorAll<HTMLInputElement>("input[aria-label^='Label ']")].map((one) => one.value);

  it("takes a row that another window has removed off the page at the first press on Remove, and says so once", async () => {
    const { page, stored, elsewhere } = await open("#/profile", { [PROFILE]: { phones } });
    await act(() => page.hear(PROFILE));
    await elsewhere(PROFILE, { phones: phones.slice(1) });
    expect(numbers()).toEqual(["10", "20"]);
    await press("Remove Phone numbers 1");
    expect([numbers(), messages(), stored<Profile>(PROFILE).phones]).toEqual([["20"], ["This row was changed or removed elsewhere, so nothing was removed."], phones.slice(1)]);
  });

  it("takes a row of its own off the page again at the first press, and says nothing, where only the news of an older save came", async () => {
    const { page, stored } = await open("#/profile", { [PROFILE]: { phones } });
    await act(() => page.hear(PROFILE));
    await press("Remove Phone numbers 1");
    const between = stored<object>(PROFILE);
    await press("Remove Phone numbers 1");
    await act(async () => { page.late(PROFILE, between); });
    expect(numbers()).toEqual(["20"]);
    await press("Remove Phone numbers 1");
    expect([numbers(), messages(), stored<Profile>(PROFILE).phones]).toEqual([[], [], []]);
  });

  it.each(["new entry", "new name of another one"])("shows the entry that another window has added, under the message that its label is taken: a %s", async (what) => {
    const { stored } = await open("#/settings", withFair), before = stored(SETTINGS);
    type("List", "channels");
    expect(labels()).not.toContain("Job fair");
    if (what === "new entry") { type("New entry", "Job fair"); await press("Add"); } else await enter("Label linkedin", "Job fair");
    expect(messages()).toEqual([expect.stringMatching(/^An entry labelled "Job fair" already exists in this list\./)]);
    // A new name that was not saved stays in its box.
    expect([labels(), stored(SETTINGS)]).toEqual([channels.map(({ id, label }) => (what !== "new entry" && id === "linkedin" ? "Job fair" : label)), before]);
  });
});

describe("an old text that is on the page again while somebody types", () => {
  type Case = [hash: string, name: string, path: string, words: [one: string, two: string, three: string], old: string, is: (doc: never) => unknown];
  const CASES: Case[] = [
    ["#/applications/app_1", "City", JOB, ["Oslo", "Lima", "Rome"], "", (doc: Application) => doc.city],
    ["#/applications/app_1", "Min", JOB, ["5", "6", "7"], "", (doc: Application) => doc.comp?.min],
    ["#/companies/co_1", "Interview process", COMPANY, ["One call", "Two calls", "Three calls"], "", (doc: { interviewProcess: string }) => doc.interviewProcess],
    ["#/settings", "Follow-up cadence (days)", SETTINGS, ["3", "4", "5"], `${settings.followUpCadenceDays}`, (doc: Settings) => doc.followUpCadenceDays],
    ["#/settings", "Label offer", SETTINGS, ["An offer", "The offer", "Our offer"], "Offer", (doc: Settings) => doc.pickLists.statuses.find(({ id }) => id === "offer")?.label],
    ["#/profile", "Full name", PROFILE, ["Noor H.", "N. Haddad", "Noor Haddad"], "Noor", (doc: Profile) => doc.name],
    ["#/profile", "Canada work status", PROFILE, ["PGWP", "PR", "Visitor"], "Citizen", (doc: Profile) => doc.workAuth.CA.status],
    ["#/profile", "Phone numbers 1 Number", PROFILE, ["11", "12", "13"], "10", (doc: Profile) => doc.phones[0].value],
  ];
  const listOf = (path: string) => (LISTS.includes(path.split("/")[0]) ? path.split("/")[0] : path);
  /** The person has saved two texts, one after the other. `bodies`: what the storage held before, between and after them. */
  async function saved([hash, name, path, [one, two]]: Case) {
    const { page, stored } = await open(hash, {}), bodies = [stored<object>(path)];
    for (const text of [one, two]) { await enter(name, text); bodies.push(stored(path)); }
    return {
      stored, bodies, fail: page.fail,
      /** Another window puts one of these back, and the page hears of it. */
      putBack: async (body: object) => { await page.db.doc(path).set(body as Record<string, unknown>); await act(() => page.hear(listOf(path))); },
      /** News of one of these comes only now, when something newer is stored. */
      late: (body: object) => act(async () => { page.late(listOf(path), body); }),
    };
  }

  describe.each(CASES)("on %s, %s", (...of) => {
    const [, name, path, [one, , three], old, is] = of;
    it.each([["what stood there first", 0, old], ["an older text of the person", 1, one]] as const)("is not replaced where another window has put it back: %s", async (_, n, theirs) => {
      const { stored, bodies, putBack } = await saved(of);
      type(name, three);
      await putBack(bodies[n]);
      expect([box(name).value, messages()]).toEqual([three, []]);
      leave(name);
      await settle();
      expect([box(name).value, messages(), stored(path)]).toEqual([theirs, [overtaken(name, three)], bodies[n]]);
      await enter(name, three);
      expect([box(name).value, messages().length, `${is(stored(path) as never)}`]).toEqual([three, 1, three]);
    });

    it.each([["what stood there first", 0], ["an older text of the person", 1]] as const)("does not keep a text from being saved where the news of it is only late: %s", async (_, n) => {
      const { stored, bodies, late } = await saved(of);
      type(name, three);
      await late(bodies[n]);
      expect([box(name).value, is(stored(path) as never)]).toEqual([three, is(bodies[2] as never)]);
      leave(name);
      await settle();
      expect([box(name).value, messages(), `${is(stored(path) as never)}`]).toEqual([three, [], three]);
    });
  });

  it("is not replaced either when the person goes to another tab, which ends their typing", async () => {
    const { stored, bodies, putBack } = await saved(CASES[0]);
    type("City", "Rome");
    await putBack(bodies[1]);
    await press("Notes");
    expect([messages(), stored(JOB)]).toEqual([[overtaken("City", "Rome")], bodies[1]]);
    await press("Overview");
    expect(box("City").value).toBe("Oslo");
  });

  it("is not replaced either when the person has gone on typing since before their own save had landed", async () => {
    const { stored, bodies, putBack } = await saved(CASES[0]);
    type("City", "Bern");
    leave("City");
    type("City", "Bern, Rome");
    await settle();
    expect(stored<Application>(JOB).city).toBe("Bern");
    await putBack(bodies[2]);
    leave("City");
    await settle();
    expect([box("City").value, messages(), stored(JOB)]).toEqual(["Lima", [overtaken("City", "Bern, Rome")], bodies[2]]);
  });

  it("is not replaced by a second try either, when the first could not reach the storage", async () => {
    const { stored, bodies, putBack, fail } = await saved(CASES[0]);
    type("City", "Rome");
    await putBack(bodies[1]);
    fail("revoked");
    leave("City");
    await settle();
    expect([box("City").value, stored(JOB)]).toEqual(["Rome", bodies[1]]);
    const before = messages();
    leave("City");
    await settle();
    expect([box("City").value, messages(), stored(JOB)]).toEqual(["Oslo", [...before, overtaken("City", "Rome")], bodies[1]]);
  });

  it("is not replaced where it is one that the person could not save, and that another window has stored since", async () => {
    const { page, stored, elsewhere } = await open("#/applications/app_1", {});
    page.fail("revoked");
    await enter("City", "Rome");
    const before = messages();
    await elsewhere(JOB, { city: "Rome" });
    await act(() => page.hear("applications"));
    await enter("City", "Rome, Italy");
    expect([box("City").value, messages(), stored<Application>(JOB).city]).toEqual(["Rome", [...before, overtaken("City", "Rome, Italy")], "Rome"]);
  });

  it("does not keep a text from being saved where another window has stored the same in a way that no box can show", async () => {
    const { page, stored, elsewhere } = await open("#/applications/app_1", {});
    await enter("City", "New York");
    await elsewhere(JOB, { city: "New\nYork" });
    await act(() => page.hear("applications"));
    expect(box("City").value).toBe("New York");
    await enter("City", "Rome");
    expect([box("City").value, messages(), stored<Application>(JOB).city]).toEqual(["Rome", [], "Rome"]);
  });
});

describe("a text that is stored in another form than it was typed, on a page whose news comes late and where nobody else is", () => {
  /** Has `then` happen after each save of this page. */
  const afterSaves = ({ page }: Awaited<ReturnType<typeof open>>, then: (path: string) => void) => {
    const { doc } = page.db;
    page.db.doc = ((path: string) => { const ref = doc(path); return { ...ref, set: async (body: Record<string, unknown>) => { await ref.set(body); then(path); } }; }) as typeof doc;
  };
  type Do = "saves" | "first news" | "second news" | "Overview" | "type";
  const DOINGS: Do[][] = [
    ["saves", "first news", "Overview", "type", "second news"], ["Overview", "saves", "first news", "type", "second news"], ["Overview", "saves", "type", "first news", "second news"], ["Overview", "saves", "type", "first news"],
    ["Overview", "type", "saves", "first news", "second news"], ["Overview", "type", "saves", "first news"], ["saves", "Overview", "type", "first news", "second news"], ["saves", "first news", "second news", "Overview", "type"], ["saves", "Overview", "type", "first news"],
  ];
  it.each(DOINGS.map((doings) => [doings.join(", "), doings] as const))("does not keep the next one from being saved: %s", async (_, doings) => {
    const at = await open("#/applications/app_1", {}), bodies: object[] = [];
    afterSaves(at, (path) => { bodies.push(at.stored(path)); });
    const news = (n: number) => act(async () => { at.page.late("applications", bodies[n]); });
    type("Application tier", "A");
    type("City", "Lima ");
    fireEvent.click(button("Notes"));
    for (const what of doings) {
      if (what === "saves") { await settle(); expect(bodies).toMatchObject([{ tier: "A" }, { tier: "A", city: "Lima" }]); }
      else if (what === "Overview") fireEvent.click(button("Overview"));
      else if (what === "type") type("City", "Rome");
      else await news(what === "first news" ? 0 : 1);
    }
    leave("City");
    await settle();
    expect([box("City").value, messages(), at.stored<Application>(JOB).city]).toEqual(["Rome", [], "Rome"]);
  });

  it.each([["Currency", "eur", "EUR"], ["City", " Lima", "Lima"]])("is stored, and nobody speaks of a change elsewhere, when the box is left again: %s", async (name, typed, kept) => {
    const at = await open("#/applications/app_1", {}), is = () => { const { comp, city } = at.stored<Application>(JOB); return name === "City" ? city : comp?.currency; };
    // The save lands, and its answer is a fault.
    let isFault = true;
    afterSaves(at, () => { if (isFault) throw { code: "invalid_argument", message: "" }; });
    await enter(name, typed);
    expect([box(name).value, is(), messages()]).toEqual([typed, kept, ["That change was rejected as invalid."]]);
    await act(() => at.page.hear("applications"));
    isFault = false;
    for (let n = 0; n < 2; n++) {
      leave(name);
      await settle();
      expect([box(name).value, is(), messages().length]).toEqual([kept, kept, 1]);
    }
    expect(document.body.textContent).not.toContain("Not saved yet.");
  });

  it("is refused all the same where somebody else has written it in other letters", async () => {
    const { page, stored, elsewhere } = await open("#/applications/app_1", {});
    await enter("City", "Lima ");
    type("City", "Rome");
    await elsewhere(JOB, { city: "LIMA" });
    await act(() => page.hear("applications"));
    leave("City");
    await settle();
    expect([box("City").value, messages(), stored<Application>(JOB).city]).toEqual(["LIMA", [overtaken("City", "Rome")], "LIMA"]);
  });
});

describe("two things at once", () => {
  const theirs = { [JOB]: { city: "Oslo", team: "Mills", tier: "B", levelId: "junior" } };

  it("get a message for each control that goes back, and only one for two choices in the same", async () => {
    const { elsewhere } = await open("#/applications/app_1", theirs);
    for (const tier of ["C", "A"]) type("Application tier", tier);
    await choose("Level", "senior");
    expect([box("Application tier").value, box("Level").value, messages()]).toEqual(["B", "junior", ["Application tier", "Level"].map(notSaved)]);
    await elsewhere(JOB, { tier: "C" });
    await choose("Application tier", "A");
    expect([box("Application tier").value, messages()]).toEqual(["C", ["Application tier", "Level", "Application tier"].map(notSaved)]);
  });

  it.each<[string, string, string]>([
    ["#/applications/app_1", "Application status", "Application status was not saved."], ["#/applications?view=board", "Move Fernway · Baker to", "Baker, Fernway was not moved."],
  ])("get one message with both reasons, where another window has changed it and the last choice cannot be read: on %s", async (hash, name, says) => {
    const { page, stored, elsewhere } = await open(hash, { [JOB]: { statusId: "saved" } });
    await act(() => page.hear("applications"));
    await elsewhere(JOB, { statusId: "offer" });
    page.fail(() => {}, "cache"); // the second reading brings no answer of the storage itself
    for (const stage of ["applied", "screening"]) type(name, stage);
    await settle();
    expect([box(name).value, messages(), stored<Application>(JOB).statusId]).toEqual(["offer", [`${says} ${WHY} The record could not be read just now. Try again.`], "offer"]);
  });

  it("get none for the first, where it cannot be read and the second is saved", async () => {
    const { page, stored } = await open("#/applications/app_1", {});
    page.fail("cache");
    for (const stage of ["interviewing", "screening"]) type("Application status", stage);
    await settle();
    expect([box("Application status").value, messages(), stored<Application>(JOB).statusId]).toEqual(["screening", [], "screening"]);
  });

  it("get a message for each rating, with its name", async () => {
    const { stored, elsewhere } = await open("#/applications/app_1", { [JOB]: { fit: 2, desire: 3 } });
    for (const name of ["Fit 4", "Fit 5", "Desire 5"]) fireEvent.click(button(name));
    await settle();
    const pressed = (name: string) => [1, 2, 3, 4, 5].filter((n) => button(`${name} ${n}`).getAttribute("aria-pressed") === "true");
    expect([messages(), pressed("Fit"), pressed("Desire"), stored(JOB)]).toMatchObject([["Fit", "Desire"].map(notSaved), [2], [3], { fit: 2, desire: 3 }]);
    await elsewhere(JOB, { fit: 1 });
    await press("Fit 5");
    expect([messages(), pressed("Fit")]).toEqual([["Fit", "Desire", "Fit"].map(notSaved), [1]]);
  });

  it("get one message where nothing was typed nor chosen, and say it again for a later one", async () => {
    const rates = (USD: number, EUR: number) => ({ fxRates: { USD, EUR } }), { page, stored, elsewhere } = await open("#/settings", { [SETTINGS]: rates(1.3, 1.5) });
    await act(() => page.hear(SETTINGS));
    await elsewhere(SETTINGS, rates(1.4, 1.6));
    for (const name of ["Remove USD", "Remove EUR"]) fireEvent.click(button(name));
    await settle();
    expect([messages(), stored(SETTINGS)]).toMatchObject([[REFUSED], rates(1.4, 1.6)]);
    await elsewhere(SETTINGS, rates(1.7, 1.6));
    await press("Remove USD");
    expect(messages()).toEqual([REFUSED, REFUSED]);
  });

  it("get a message for each text, and one for what was chosen beside them", async () => {
    await open("#/applications/app_1", theirs);
    for (const [name, text] of [["City", "Lima"], ["Team", "Ovens"]]) { type(name, text); leave(name); }
    await choose("Application tier", "A");
    expect(messages()).toEqual([overtaken("City", "Lima"), overtaken("Team", "Ovens"), notSaved("Application tier")]);
    expect(["City", "Team", "Application tier"].map((name) => box(name).value)).toEqual(["Oslo", "Mills", "B"]);
  });

  it("get one for two texts of the same box, with the last", async () => {
    await open("#/applications/app_1", theirs);
    for (const text of ["Lima", "Lima, Peru"]) { type("City", text); leave("City"); }
    await settle();
    expect([messages(), box("City").value]).toEqual([[overtaken("City", "Lima, Peru")], "Oslo"]);
  });

  it("get one when the person goes on typing during the save, once they are done", async () => {
    const { stored } = await open("#/applications/app_1", theirs);
    type("City", "Lima");
    leave("City");
    type("City", "Lima, Peru");
    await settle();
    expect([messages(), box("City").value]).toEqual([[], "Lima, Peru"]);
    leave("City");
    await settle();
    expect([messages(), box("City").value, stored<Application>(JOB).city]).toEqual([[overtaken("City", "Lima, Peru")], "Oslo", "Oslo"]);
  });

  it("get one when the box has left the screen, and the person goes on typing in it once it is back", async () => {
    const { stored } = await open("#/applications/app_1", theirs);
    type("City", "Lima");
    for (const tab of ["Notes", "Overview"]) fireEvent.click(button(tab));
    type("City", "Lima, Peru");
    await settle();
    expect([messages(), box("City").value]).toEqual([[], "Lima, Peru"]);
    leave("City");
    await settle();
    expect([messages(), box("City").value, stored<Application>(JOB).city]).toEqual([[overtaken("City", "Lima, Peru")], "Oslo", "Oslo"]);
  });

  it("get one when the box has left the screen by then", async () => {
    const { stored } = await open("#/applications/app_1", theirs);
    type("City", "Lima");
    await press("Notes");
    expect([messages(), stored<Application>(JOB).city]).toEqual([[overtaken("City", "Lima")], "Oslo"]);
  });
});

describe("a change that does more than the person looked at", () => {
  it("is saved: another day of applying, where another window has said that the day is not known", async () => {
    const { stored } = await open("#/applications/app_1", { [JOB]: { appliedDayUnknown: true } });
    await enter("Applied on", "2026-09-02");
    expect([messages(), stored(JOB)]).toMatchObject([[], { appliedAt: "2026-09-02" }]);
    expect(stored<Application>(JOB).appliedDayUnknown).toBeUndefined();
  });

  it("is saved: one more attempt, on top of what is stored", async () => {
    const { stored } = await open("#/prep/pr_1", { [PREP]: { attempts: 4, lastAttemptedAt: "2026-09-10" } });
    await press("Log attempt");
    await press("Log attempt");
    expect([messages(), stored(PREP)]).toMatchObject([[], { attempts: 6 }]);
    expect(stored<{ lastAttemptedAt: string }>(PREP).lastAttemptedAt).not.toBe("2026-09-10");
  });

  const BLOCK = "## Requirements\n- [ ] Go";
  it.each<[string, string, string]>([
    ["behind the notes of another window", "Warm, and loud", `Warm, and loud\n\n${BLOCK}`],
    ["behind a checklist of another window", "Warm\n\n## Requirements\n- [x] Rust, their own words", `Warm\n\n## Requirements\n- [x] Rust, their own words\n\n${BLOCK}`],
  ])("is saved: a checklist in the notes, %s", async (_, theirs, both) => {
    const { stored } = await open("#/applications/app_1", { [JOB]: { notes: theirs } }, { must: ["Go"], nice: [] });
    await press("Extract requirements");
    fireEvent.click(button("Append to notes"));
    fireEvent.click(button("Append to notes")); // as quick as that, it is the same one
    await settle();
    expect([messages(), stored<Application>(JOB).notes.trim()]).toEqual([[], both]);
  });

  it("is saved: Reset, which has asked before", async () => {
    const { stored } = await open("#/settings", { [SETTINGS]: { followUpCadenceDays: 21, ...other("offer", { label: "The offer" }) } });
    await press("Reset settings to defaults");
    const dialog = document.querySelector<HTMLElement>("[role=alertdialog]")!;
    fireEvent.change(dialog.querySelector("input")!, { target: { value: "RESET" } });
    fireEvent.click([...dialog.querySelectorAll("button")].find((one) => one.textContent === "Reset")!);
    await settle();
    expect([messages(), stored(SETTINGS)]).toMatchObject([[], { followUpCadenceDays: settings.followUpCadenceDays, pickLists: settings.pickLists }]);
  });
});
