import { describe, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { NAV } from "../../src/app/routes";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { createFakeAssets } from "../../src/capabilities/fakeAssets";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeSample } from "../../src/capabilities/fakeSample";
import { absentCapabilities, type Capabilities } from "../../src/capabilities/types";
import { validateBackup } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";
import { COLLECTIONS, type CollectionName, type PickListName } from "../../src/domain/types";
import { FULL, ODD, shown } from "../domain/full";

const NOW = "2026-09-11T00:00:00.000Z";
const RECORDS: Record<string, object> = {
  "companies/co_1": buildCompany({ name: "Fernway" }, "co_1", NOW),
  "companies/co_2": buildCompany({ name: "Fern Bakery" }, "co_2", NOW),
  "applications/app_1": buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW),
  "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "recruiter", companyId: "co_1" }, "ct_1", NOW),
  "answers/an_1": buildAnswer({ kindId: "answer", title: "Why bread" }, "an_1", NOW),
  "interviews/iv_1": buildInterview({ applicationId: "app_1", roundTypeId: "recruiter-screen" }, "iv_1", NOW),
  "assets/as_1": buildAsset({ kindId: "resume", name: "Baker resume" }, "as_1", NOW),
  "prep/pr_1": buildPrep({ kindId: "coding", title: "Two loaves" }, "pr_1", NOW),
};

/** The app at this address, with some fields of one record as an import can write them, and with some of others where a
 * test needs them. A field that is undefined is left out. */
async function open(hash: string, path: string, fields: Record<string, unknown>, others: Record<string, Record<string, unknown>> = {}, caps: Partial<Capabilities> = {}) {
  const db = createFakeDb();
  const put = (at: string, doc: object) => db.doc(at).set(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
  await put("settings/main", defaultSettings("America/Toronto", NOW));
  for (const [at, doc] of Object.entries(RECORDS)) await put(at, { ...doc, ...others[at], ...(at === path ? fields : {}) });
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db), ...caps }} />);
  await waitFor(() => expect(document.querySelector("main")?.textContent).toMatch(/./));
  await act(() => new Promise((done) => { setTimeout(done, 0); }));
  return db;
}
const failed = () => screen.queryByText(/could not be shown/);
/** What React says when a page breaks fills the output of a test that fails, and says nothing that it does not. */
const quietly = async (test: () => Promise<void>) => {
  const complaints = vi.spyOn(console, "error").mockImplementation(() => {});
  try { await test(); } finally { complaints.mockRestore(); }
};

describe("one incomplete record", () => {
  const LISTS = { prepChecklist: undefined, interviewerContactIds: undefined };
  it.each<[string, string, string?]>([
    ["#/interviews", "Interviews"], ["#/interviews/iv_1", "Recruiter screen"], ["#/contacts/ct_1", "Noor Haddad"], ["#/applications/app_1", "Open round", "Interviews"],
  ])("a round without its lists takes nothing down at %s", async (hash, there, tab) => quietly(async () => {
    await open(hash, "interviews/iv_1", LISTS);
    if (tab) fireEvent.click(screen.getByRole("tab", { name: tab }));
    expect(failed()).toBeNull();
    expect(screen.getAllByText(new RegExp(there)).length).toBeGreaterThan(0);
  }));

  it("gives a round without its lists an interviewer and an item to prepare", async () => quietly(async () => {
    const db = await open("#/interviews/iv_1", "interviews/iv_1", LISTS);
    const drawer = within(screen.getByRole("dialog")), stored = async () => (await db.doc("interviews/iv_1").get()).data();
    fireEvent.click(drawer.getByRole("button", { name: "Noor Haddad" }));
    await waitFor(async () => expect((await stored())?.interviewerContactIds).toEqual(["ct_1"]));
    fireEvent.change(drawer.getByLabelText("New checklist item"), { target: { value: "Bring the loaf" } });
    fireEvent.click(drawer.getByRole("button", { name: "Add item" }));
    await waitFor(async () => expect((await stored())?.prepChecklist).toMatchObject([{ text: "Bring the loaf", done: false }]));
    expect(drawer.getByRole("button", { name: "Noor Haddad" }).getAttribute("aria-pressed")).toBe("true");
    expect((await drawer.findByRole("checkbox", { name: "Bring the loaf" }) as HTMLInputElement).checked).toBe(false);
  }));

  it.each([
    ["companies/co_1", { name: undefined }, ["Fern Bakery"]],
    ["companies/co_1", { hq: { city: "Oakline" } }, ["Fernway · {\"city\":\"Oakline\"}", "Fern Bakery", "Baker · Fernway"]],
    ["applications/app_1", { title: 2026 }, ["Fernway", "Fern Bakery", "2026 · Fernway"]],
    ["answers/an_1", { title: 2026 }, ["Fernway", "Fern Bakery", "Baker · Fernway"]],
    ["contacts/ct_1", { name: ["Fern", "Haddad"] }, ["Fernway", "Fern Bakery", "Baker · Fernway", "[\"Fern\",\"Haddad\"] · Fernway"]],
  ])("a search finds the others where %s holds %o", async (path, fields, found) => quietly(async () => {
    await open("#/search?q=fern", path, fields);
    expect(failed()).toBeNull();
    expect([...document.querySelectorAll(".search-results li")].map((li) => li.textContent).sort()).toEqual([...found].sort());
  }));

  it.each([
    ["applications/app_1", "applications"], ["answers/an_1", "answers"],
  ])("%s with a number for its title opens, and can be given another one", async (path, list) => quietly(async () => {
    const db = await open(`#/${path}`, path, { title: 2026 });
    expect(failed()).toBeNull();
    const drawer = within(screen.getByRole("dialog")), box = drawer.getByLabelText<HTMLInputElement>("Title");
    expect([box.value, drawer.getAllByText(/2026/).length > 0]).toEqual(["2026", true]);
    fireEvent.blur(box);
    expect((await db.doc(path).get()).data()?.title).toBe(2026);
    fireEvent.change(box, { target: { value: "Baker 2026" } });
    fireEvent.blur(box);
    await waitFor(async () => expect((await db.doc(`${list}/${path.split("/")[1]}`).get()).data()?.title).toBe("Baker 2026"));
  }));
});

/** A backup with such a record can be restored, so every page has to show it: the record, the fields that name an entry,
 * and what its page shows for the record and for the entry. */
describe("a record that names entries which are gone from Settings", () => {
  const GONE = "trial-day";
  it.each([
    ["applications/app_1", ["statusId", "channelId", "countryId"], "Baker", GONE], ["contacts/ct_1", ["relationshipId"], "Noor Haddad", GONE], ["assets/as_1", ["kindId"], "Baker resume", "Other"],
    ["answers/an_1", ["kindId"], "Why bread", GONE], ["interviews/iv_1", ["roundTypeId"], "Fernway · Baker", GONE], ["prep/pr_1", ["kindId"], "Two loaves", GONE],
  ])("%s is shown on its page and opens", async (path, fields, name, entry) => quietly(async () => {
    const [list] = path.split("/"), gone = Object.fromEntries(fields.map((field) => [field, GONE]));
    await open(`#/${list}`, path, gone);
    expect([failed(), screen.getAllByText(name).length > 0, screen.getAllByText(entry).length > 0]).toEqual([null, true, true]);
    act(() => { window.location.hash = `#/${path}`; });
    expect((await screen.findByRole("dialog")).textContent).toContain(name);
    for (const page of ["#/", "#/applications?view=board", "#/settings"]) {
      await act(async () => { window.location.hash = page; await new Promise((done) => { setTimeout(done, 0); }); });
      expect([page, failed()]).toEqual([page, null]);
    }
  }));
});

/** A name that is missing arrives as "", which `??` does not find, and one of blanks shows just as little. */
describe.each([[undefined], ["  "]])("a name that holds %j", (name) => {
  const JOB = "applications/app_1", CO = "companies/co_1", CV = "assets/as_1";
  const all = (css: string) => [...document.querySelectorAll(css)].map((el) => el.textContent);
  /** The entries of a select, without the empty one. */
  const choices = (label: string) => [...screen.getByLabelText<HTMLSelectElement>(label).options].filter((option) => option.value).map((option) => option.textContent);

  it.each<[string, string, () => unknown, unknown, Record<string, Record<string, unknown>>?]>([
    ["the table of Applications", "#/applications", () => all("tbody td:first-child"), ["?"]],
    ["its board", "#/applications?view=board", () => [all(".kanban-card strong"), all(".kanban-card select").length, !!screen.getByLabelText("Move ? · Baker to")], [["?"], 1, true]],
    ["Interviews", "#/interviews", () => [all(".slot > span:nth-child(2)"), all("tbody td:nth-child(2)"), choices("New round application")], [["? · Baker"], ["? · Baker"], ["? · Baker"]]],
    ["the drawer of a round", "#/interviews/iv_1", () => [all(".drawer-title a"), !!screen.getByRole("button", { name: "Noor Haddad (?)" })], [["? · Baker"], true], { [JOB]: { companyId: "co_2" }, "companies/co_2": { name } }],
    ["Contacts", "#/contacts", () => all("tbody td:nth-child(3)"), ["?"]],
    ["the drawer of a contact", "#/contacts/ct_1", () => [all(".drawer-body li a"), choices("Company").sort()], [["? · Baker"], ["?", "Fern Bakery"]], { [JOB]: { recruiterContactId: "ct_1" } }],
    ["the drawer of a resume", "#/assets/as_1", () => all(".drawer-body li a"), ["? · Baker"], { [JOB]: { resumeAssetId: "as_1" } }],
    ["the drawer of an answer", "#/answers/an_1", () => all(".drawer-body li a"), ["? · Baker"], { [JOB]: { answerIds: ["an_1"] } }],
    ["the drawer of an application", "#/applications/app_1", () => [all(".drawer-title"), choices("Company").sort(), choices("Referrer")], [["Fern Bakery · Baker"], ["?", "Fern Bakery"], ["Noor Haddad (?)"]], { [JOB]: { companyId: "co_2" } }],
    ["the search", "#/search?q=baker", () => all(".search-results li"), ["Fern Bakery", "Baker · ?"]],
    ["the dashboard", "#/", () => all(".d-row .d-org"), ["? Baker", "? Baker"], { [JOB]: { nextAction: "Call", nextActionDue: "2026-01-05" }, "interviews/iv_1": { scheduledAt: { at: "2126-01-05T10:00:00.000Z", tz: "America/Toronto", dateOnly: false } } }],
  ])("reads ? for a company on %s", async (_, hash, look, is, others) => quietly(async () => {
    await open(hash, CO, { name }, others);
    expect(look()).toEqual(is);
  }));

  /** The record without a name is the first one that is stored, and "?" stands before every letter. */
  it.each<[string, string, string, Record<string, object>]>([
    ["Applications", "Company", "td:first-child", { "applications/app_2": { ...RECORDS[JOB], companyId: "co_2" } }],
    ["Contacts", "Company", "td:nth-child(3)", { "contacts/ct_2": { ...RECORDS["contacts/ct_1"], companyId: "co_2" } }],
    ["Assets", "Name", "td:first-child", { "assets/as_2": { ...RECORDS[CV], name: "Fern Bakery" } }],
  ])("stands last in the table of %s, sorted either way", async (page, column, cell, second) => quietly(async () => {
    const [path, record] = page === "Assets" ? [CV, second] : [CO, second], db = await open(`#/${page.toLowerCase()}`, path, { name });
    for (const [at, doc] of Object.entries(record)) await act(() => db.doc(at).set(doc as Record<string, unknown>));
    const sort = () => fireEvent.click(within(screen.getByRole("columnheader", { name: new RegExp(`^${column}`) })).getByRole("button"));
    for (const direction of ["ascending", "descending"]) {
      sort();
      expect([screen.getByRole("columnheader", { name: new RegExp(`^${column}`) }).getAttribute("aria-sort"), all(`tbody ${cell}`)]).toEqual([direction, ["Fern Bakery", "?"]]);
    }
  }));

  it("reads ? for a cover letter in its choice", async () => quietly(async () => {
    await open("#/applications/app_1", CV, { name, kindId: "cover-letter", version: "v2" }, { [JOB]: { coverLetterAssetId: "as_1" } });
    expect([choices("Cover letter"), choices("Resume version")]).toEqual([["? (v2)"], []]);
  }));

  it("puts no empty brackets behind a resume and a cover letter that have no version", async () => quietly(async () => {
    const letter = buildAsset({ kindId: "cover-letter", name: "Letter" }, "as_2", NOW);
    const db = await open("#/applications/app_1", CV, { name, version: undefined }, { [JOB]: { resumeAssetId: "as_1", coverLetterAssetId: "as_2" } });
    await act(() => db.doc("assets/as_2").set({ ...letter, version: "" }));
    expect([choices("Resume version"), choices("Cover letter")]).toEqual([["?"], ["Letter"]]);
  }));

  it("reads ? for a company in its own row and drawer, where it can be given one", async () => quietly(async () => {
    const db = await open("#/companies", CO, { name });
    expect(all("tbody td:first-child")).toEqual(["Fern Bakery", "?"]);
    fireEvent.click(screen.getByText("?", { selector: "td *" }));
    const drawer = within(await screen.findByRole("dialog"));
    expect([all(".drawer-title"), drawer.getByLabelText<HTMLInputElement>("Name").value.trim()]).toEqual([["?"], ""]);
    fireEvent.change(drawer.getByLabelText("Name"), { target: { value: "Fernway" } });
    fireEvent.blur(drawer.getByLabelText("Name"));
    await waitFor(async () => expect((await db.doc(CO).get()).data()?.name).toBe("Fernway"));
    await waitFor(() => expect([all(".drawer-title"), all("tbody td:first-child")]).toEqual([["Fernway"], ["Fern Bakery", "Fernway"]]));
  }));

  it("reads ? in the question before a company or a resume is deleted", async () => quietly(async () => {
    await open("#/companies/co_2", "companies/co_2", { name });
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    expect(await screen.findByText("Delete ??")).toBeTruthy();
    cleanup();
    await open("#/assets/as_1", CV, { name });
    fireEvent.click(screen.getByRole("button", { name: "Delete asset" }));
    expect(await screen.findByText("Delete ??")).toBeTruthy();
  }));

  it("reads ? for a resume in lists, in choices and under the stages", async () => quietly(async () => {
    await open("#/assets/as_1", CV, { name, version: "v2" }, { [JOB]: { resumeAssetId: "as_1" } });
    expect([all("tbody td:first-child"), all(".drawer-title")]).toEqual([["?"], ["?"]]);
    await act(async () => { window.location.hash = "#/applications/app_1"; await new Promise((done) => { setTimeout(done, 0); }); });
    expect(choices("Resume version")).toEqual(["? (v2)"]);
    await act(async () => { window.location.hash = "#/"; await new Promise((done) => { setTimeout(done, 0); }); });
    fireEvent.click(screen.getByRole("radio", { name: "By resume" }));
    expect(all(".d-split tbody th")).toEqual(["? (v2)"]);
  }));
});

describe.each([[undefined], ["  "]])("a contact, a job and a round without a name, which hold %j there,", (none) => {
  const JOB = "applications/app_1", NOOR = "contacts/ct_1", ROUND = "interviews/iv_1", ALONE = { [NOOR]: { companyId: undefined } };
  /** The field that says what each is called. */
  const NAMED: Record<string, string> = { [JOB]: "title", [NOOR]: "name", [ROUND]: "roundTypeId" };
  const all = (css: string) => [...document.querySelectorAll(css)].map((el) => el.textContent);
  const referrers = () => [...screen.getByLabelText<HTMLSelectElement>("Referrer").options].filter((option) => option.value).map((option) => option.textContent);
  const OVERDUE = { [JOB]: { statusId: "interviewing", recruiterContactId: "ct_1" }, [NOOR]: { lastContactedAt: "2026-01-05", followUpEveryDays: 1 } };

  it.each<[string, string, string, () => unknown, unknown, Record<string, Record<string, unknown>>?]>([
    ["a contact in Contacts", NOOR, "#/contacts", () => all("tbody td:first-child"), ["?"]],
    ["a contact in its drawer", NOOR, "#/contacts/ct_1", () => all(".drawer-title"), ["?"]],
    ["a contact in the drawer of its company", NOOR, "#/companies/co_1", () => all(".drawer-body li a"), ["Baker", "?"]],
    ["a contact in the choices of a job", NOOR, "#/applications/app_1", referrers, ["?"]],
    ["one of another company there", NOOR, "#/applications/app_1", referrers, ["? (Fern Bakery)"], { [NOOR]: { companyId: "co_2" } }],
    ["a contact among the interviewers", NOOR, "#/interviews/iv_1", () => !!screen.getByRole("button", { name: "?" }), true],
    ["one without a company there", NOOR, "#/interviews/iv_1", () => !!screen.getByRole("button", { name: "?" }), true, ALONE],
    ["a contact on the dashboard", NOOR, "#/", () => all('[data-list="people"] a'), ["?"], OVERDUE],
    ["a job in Applications", JOB, "#/applications", () => all("tbody td:nth-child(2)"), ["?"]],
    ["a job on the board", JOB, "#/applications?view=board", () => all(".kanban-card > div:nth-child(2)"), ["?"]],
    ["a job in the drawer of its company", JOB, "#/companies/co_1", () => all(".drawer-body li a"), ["?", "Noor Haddad"]],
    ["a job in the drawer of its round", JOB, "#/interviews/iv_1", () => all(".drawer-title"), ["Recruiter screen · Fernway · ?"]],
    ["a round in its drawer", ROUND, "#/interviews/iv_1", () => all(".drawer-title"), ["? · Fernway · Baker"]],
  ])("read ?: %s", async (_, path, hash, look, is, others) => quietly(async () => {
    await open(hash, path, { [NAMED[path]]: none, ...others?.[path] }, others);
    expect(look()).toEqual(is);
  }));

  it("read ? on each tab of the drawer of the job", async () => quietly(async () => {
    await open("#/applications/app_1", JOB, { title: none });
    const seen = () => [screen.getByRole("tab", { selected: true }).textContent, all(".drawer-title")], tabs = all("[role=tab]");
    const looks = [seen()];
    for (const name of tabs.slice(1)) { fireEvent.click(screen.getByRole("tab", { name: name! })); looks.push(seen()); }
    expect([tabs.length, looks]).toEqual([5, tabs.map((name) => [name, ["Fernway · ?"]])]);
  }));

  it.each([[NOOR, "Delete contact", "Delete ??"], [JOB, "Delete application", "Delete ? at Fernway?"], [ROUND, "Delete round", "Delete this ? round?"]])("read ? in the question before %s is deleted", async (path, button, question) => quietly(async () => {
    await open(`#/${path}`, path, { [NAMED[path]]: none });
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(await screen.findByText(question)).toBeTruthy();
  }));

  it.each([[NOOR, "Name", { name: "Fern Haddad" }], [JOB, "Role", { title: "Cook" }]])("stand last in the table of %s, sorted either way", async (path, column, other) => quietly(async () => {
    const [list, id] = path.split("/"), field = Object.keys(other)[0], db = await open(`#/${list}`, path, { [field]: none });
    await act(() => db.doc(`${list}/${id}x`).set({ ...RECORDS[path], ...other } as Record<string, unknown>));
    const header = () => screen.getByRole("columnheader", { name: new RegExp(`^${column}`) }), seen: unknown[] = [];
    for (let press = 0; press < 2; press++) {
      fireEvent.click(within(header()).getByRole("button"));
      seen.push([header().getAttribute("aria-sort"), all(`tbody td:nth-child(${path === NOOR ? 1 : 2})`)]);
    }
    expect(seen.sort()).toEqual(["ascending", "descending"].map((direction) => [direction, [Object.values(other)[0], "?"]]));
  }));
});

describe("a select shows what is stored", () => {
  const shownIn = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0]?.textContent;
  /** Picks an entry as in a browser, which says nothing when that is the one the select shows already. */
  const pick = (label: string, value: string) => {
    const select = screen.getByLabelText<HTMLSelectElement>(label);
    if (select.value !== value) fireEvent.change(select, { target: { value } });
  };
  const JOB = "applications/app_1", stored = async (db: Awaited<ReturnType<typeof open>>, path: string) => (await db.doc(path).get()).data();

  it("names the stage, the country and the channel that no list has, and changes nothing by that", async () => {
    const db = await open("#/applications/app_1", JOB, { statusId: "trial-day", countryId: "ZZ", channelId: "trial", tier: "S", needsSponsorship: undefined });
    expect(["Application status", "Country", "Channel", "Application tier", "Sponsorship needed"].map(shownIn)).toEqual(["trial-day", "ZZ", "trial", "S", "Unknown"]);
    const before = await stored(db, JOB);
    for (const box of within(screen.getByRole("dialog")).getAllByRole("combobox")) { fireEvent.focus(box); fireEvent.blur(box); }
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(() => new Promise((done) => { setTimeout(done, 0); }));
    expect(await stored(db, JOB)).toBe(before);
  });

  it("shows the empty entry where no channel and no stage are stored", async () => {
    await open("#/applications/app_1", JOB, { statusId: undefined, channelId: undefined, countryId: null });
    expect(["Application status", "Channel", "Country"].map(shownIn)).toEqual(["—", "—", "—"]);
  });

  it.each([["trial-day"], [undefined]])("stores Saved, the first of the list, when that is chosen for a job at the stage %s", async (statusId) => {
    const db = await open("#/applications/app_1", JOB, { statusId });
    pick("Application status", "saved");
    await waitFor(async () => expect((await stored(db, JOB))?.statusId).toBe("saved"));
    await waitFor(() => expect(shownIn("Application status")).toBe("Saved"));
    expect([...screen.getByLabelText<HTMLSelectElement>("Application status").options].map((option) => option.textContent)).not.toContain(statusId ?? "—");
  });

  it.each([["trial-day", "trial-day"], [undefined, "—"]])("does so on the board for a job at the stage %s", async (statusId, shown) => {
    const db = await open("#/applications?view=board", JOB, { statusId });
    expect(shownIn("Move Fernway · Baker to")).toBe(shown);
    pick("Move Fernway · Baker to", "saved");
    await waitFor(async () => expect((await stored(db, JOB))?.statusId).toBe("saved"));
  });

  it.each<[string, string, Record<string, unknown>, Record<string, string>]>([
    ["round", "interviews/iv_1", { roundTypeId: "trial-round", format: "letter", outcome: null }, { "Round type": "trial-round", Format: "letter", Outcome: "—" }],
    ["contact", "contacts/ct_1", { relationshipId: "referrer", companyId: "co_gone", referral: { status: "maybe" } }, { Relationship: "Referrer", Company: "co_gone", "Referral status": "maybe" }],
    ["answer", "answers/an_1", { kindId: "poem", language: "fr" }, { Kind: "poem", Language: "fr" }],
    ["resume", "assets/as_1", { kindId: 5 }, { Kind: "5" }],
    ["prep item", "prep/pr_1", { kindId: undefined, difficulty: "fair" }, { Kind: "—", Difficulty: "fair" }],
    ["company", "companies/co_1", { sponsorship: { CA: { policy: "maybe" } } }, { "Canada sponsorship": "maybe", "Korea sponsorship": "Unknown" }],
  ])("does so in the drawer of a %s", async (_, path, fields, shown) => {
    await open(`#/${path}`, path, fields);
    const drawer = within(screen.getByRole("dialog"));
    expect(Object.fromEntries(Object.keys(shown).map((label) => [label, drawer.getByLabelText<HTMLSelectElement>(label).selectedOptions[0]?.textContent]))).toEqual(shown);
  });

  const YES_NO = ["needsSponsorship", "sponsorshipOffered"] as const, WORDS = { needsSponsorship: ["Sponsorship needed", "needs", "no_need"], sponsorshipOffered: ["Sponsorship offered", "offered", "not_offered"] };
  it.each(YES_NO.flatMap((field) => ([["yes", "Yes"], [" Yes", "Yes"], ["true", "Yes"], ["no", "No"], ["false", "No"], ["later", "later"]] as const).map(([word, answer]) => [field, word, answer] as const)))(
    "reads a %s of %j as %s in the box, in the filters and in the exports, and stores the next choice as a real answer", async (field, word, answer) => {
      const [label, yes, no] = WORDS[field], downloads = createFakeDownloads();
      const db = await open("#/applications/app_1", JOB, { [field]: word }, {}, { downloads: Promise.resolve(downloads) });
      const box = () => screen.getByLabelText<HTMLSelectElement>(label);
      expect([shownIn(label), [...box().options].map((option) => option.textContent)]).toEqual([answer, [...(answer === "later" ? ["later"] : []), "Unknown", "Yes", "No"]]);
      const counted = (by: string) => { fireEvent.change(screen.getByLabelText("Filter by sponsorship"), { target: { value: by } }); return document.querySelectorAll("tbody tr td:nth-child(2)").length; };
      expect([counted(yes), counted(no), counted("")]).toEqual([Number(answer === "Yes"), Number(answer === "No"), 1]);
      const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });
      await go("#/settings");
      for (const name of ["Download backup (JSON)", "Export CSV"]) fireEvent.click(screen.getByText(name, { selector: "button" }));
      await waitFor(() => expect(downloads.saved).toHaveLength(2));
      const is = { Yes: true, No: false, later: "later" }[answer], [head, row] = downloads.saved[1].data.replace("\uFEFF", "").split("\r\n").map((line) => line.split(","));
      expect([(JSON.parse(downloads.saved[0].data) as { applications: Record<string, unknown>[] }).applications[0][field], row[head.indexOf(field)]]).toEqual([is, String(is)]);
      expect((await stored(db, JOB))?.[field]).toBe(word); // looking and exporting changed nothing
      await go("#/applications/app_1");
      pick(label, answer === "Yes" ? "no" : "yes");
      await waitFor(async () => expect((await stored(db, JOB))?.[field]).toBe(answer !== "Yes"));
    }, 20_000);

  it("shows a note on sponsorship that is no text as one, and keeps it when the policy is changed", async () => {
    const COMPANY = "companies/co_1", db = await open(`#/${COMPANY}`, COMPANY, { sponsorship: { CA: { policy: null, note: ["Asked", 5] } } });
    expect([shownIn("Canada sponsorship"), screen.getByLabelText<HTMLInputElement>("Canada note").value]).toEqual(["Unknown", '["Asked",5]']);
    pick("Canada sponsorship", "yes");
    await waitFor(async () => expect((await stored(db, COMPANY))?.sponsorship).toEqual({ CA: { policy: "yes", note: ["Asked", 5] } }));
  });

  it("shows pay that an import wrote as a text as its note, and keeps it when an amount is typed", async () => {
    const db = await open("#/applications/app_1", JOB, { comp: "90k and bread" });
    expect([screen.getByLabelText<HTMLInputElement>("Comp note").value, shownIn("Period")]).toEqual(["90k and bread", "per year"]);
    fireEvent.change(screen.getByLabelText("Min"), { target: { value: "90000" } });
    fireEvent.blur(screen.getByLabelText("Min"));
    await waitFor(async () => expect((await stored(db, JOB))?.comp).toEqual({ min: 90000, currency: "CAD", period: "year", note: "90k and bread" }));
  });

  it.each<[unknown, string]>([[90, "90"], ["90k", "90k"], [["90k", null, "bread", 5], "90k, bread, 5"]])("shows pay stored as %j as the note %j, and keeps that with an amount", async (comp, note) => {
    const db = await open("#/applications/app_1", JOB, { comp });
    const box = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
    expect(["Min", "Max", "Currency", "Comp note"].map((label) => box(label).value)).toEqual(["", "", "CAD", note]);
    expect((await stored(db, JOB))?.comp).toEqual(comp);
    fireEvent.change(box("Max"), { target: { value: "95000" } });
    fireEvent.blur(box("Max"));
    await waitFor(async () => expect((await stored(db, JOB))?.comp).toEqual({ max: 95000, currency: "CAD", period: "year", note }));
  });

  it("shows no period as chosen for pay that holds none", async () => {
    await open("#/applications/app_1", JOB, { comp: { min: 5 } });
    expect([shownIn("Period"), screen.getByLabelText<HTMLInputElement>("Currency").value]).toEqual(["—", ""]);
  });

  it.each([true, false])("says that pay has no currency yet, also to somebody who may only look, and then asks for a rate: %s", async (canEdit) => {
    const user = Promise.resolve({ canEdit: async () => canEdit }) as Capabilities["user"], line = () => screen.getByText("In CAD").parentElement?.textContent;
    const db = await open("#/applications/app_1", JOB, { comp: { min: 5, currency: undefined } }, {}, { user });
    expect([line(), document.body.textContent?.includes("undefined")]).toEqual(["In CADNo currency yet", false]);
    for (const [comp, words] of [
      [{ max: 5, currency: null }, "No currency yet"], [{ max: 5, currency: " " }, "No currency yet"], [{ max: 5, currency: "USD" }, canEdit ? "Set a rate for USD in Settings" : "No rate for USD"],
      [{ max: 5, currency: "CAD" }, "up to $5"], [{ max: "90k", currency: "CAD" }, "—"], [{}, "—"], ["90k", "—"],
    ] as const) {
      await act(() => db.doc(JOB).set({ ...RECORDS[JOB], comp }));
      expect([comp, line()?.replace("CA$", "$")]).toEqual([comp, `In CAD${words}`]);
    }
  });
});

describe("pay whose amount is no number", () => {
  it.each([["an editor", true], ["somebody who may only look", false]])("reads like pay without amounts for %s, and asks for a rate only where there is none", async (_who, canEdit) => {
    const JOB = "applications/app_1", usual = defaultSettings("America/Toronto", NOW), asks = canEdit ? "Set a rate for USD in Settings" : "No rate for USD";
    const db = await open(`#/${JOB}`, JOB, {}, {}, { user: Promise.resolve({ canEdit: async () => canEdit }) as Capabilities["user"] });
    for (const [fxRates, comp, words] of [
      [{}, { max: "90k", currency: "USD" }, asks], [{ USD: 0 }, { max: "90k", currency: "USD" }, asks], [{ USD: -1 }, { max: 100, currency: "USD" }, asks], [{ USD: "high" }, { max: 100, currency: "USD" }, asks], [{ EUR: 1.5 }, { max: 100, currency: "USD" }, asks],
      [{ USD: 1.36 }, { max: "90k", currency: "USD" }, "—"], [{ USD: 1.36 }, { min: 100, max: "90k", currency: "USD" }, "—"], [{ USD: 1.36 }, { currency: "USD" }, "—"], [{ USD: 1.36 }, { max: "90k" }, "No currency yet"],
      [{ USD: 1.36 }, { max: 100, currency: "USD" }, "up to $136"], [{ USD: "1.36" }, { max: 100, currency: "USD" }, "up to $136"],
      // An import writes a currency in small letters or with blanks around it, too.
      [{ USD: 1.36 }, { max: 100, currency: " usd " }, "up to $136"], [{ USD: 1.36 }, { max: "90k", currency: "usd" }, "—"], [{}, { max: 100, currency: "cad" }, "up to $100"], [{}, { max: "90k", currency: " CAD" }, "—"],
    ] as const) {
      await act(async () => { await db.doc("settings/main").set({ ...usual, fxRates }); await db.doc(JOB).set({ ...RECORDS[JOB], comp }); });
      expect([fxRates, comp, screen.getByText("In CAD").parentElement?.textContent?.replace("CA$", "$")]).toEqual([fxRates, comp, `In CAD${words}`]);
    }
  });
});

/** A box of one line can hold no line break, and a browser joins the words around one. */
describe("a text of several lines in the boxes of one line", () => {
  const TEXT = "Fern\nBakery\r\nOakline", LINE = "Fern Bakery Oakline";
  const boxes = () => [...screen.getByRole("dialog").querySelectorAll<HTMLInputElement>('input:not([type]), input[type="text"], input[type="url"], input[type="email"]')].filter((box) => box.value !== "");
  const lines = (...fields: string[]) => Object.fromEntries(fields.map((field) => [field, TEXT]));

  it.each<[string, Record<string, unknown>, string[]]>([
    ["applications/app_1", { ...lines("title", "reqId", "url", "team", "city", "sourceNote", "nextAction"), comp: { currency: "CAD", period: "year", note: TEXT } }, ["Title", "Req ID", "Posting URL", "Team", "City", "Source note", "Next action", "Comp note"]],
    ["companies/co_1", { ...lines("name", "website", "industry", "size", "hq"), sponsorship: { CA: { policy: "yes", note: TEXT } } }, ["Name", "Website", "Industry", "Size", "HQ", "Canada note"]],
    ["contacts/ct_1", { ...lines("name", "title", "email", "phone", "linkedin"), relationshipId: "reference", reference: TEXT }, ["Name", "Title", "Email", "Phone", "LinkedIn", "Reference note"]],
    ["answers/an_1", lines("title", "question"), ["Title", "Question it answers"]], ["interviews/iv_1", lines("location", "meetingUrl", "interviewerNames"), ["Location", "Meeting link", "Other interviewer names"]],
    ["assets/as_1", lines("name", "version"), ["Name", "Version"]], ["prep/pr_1", lines("title", "sourceUrl"), ["Title", "Source URL"]],
  ])("shows a blank for each line break in the drawer of %s, and stores nothing when they are left", async (path, fields, labels) => {
    const db = await open(`#/${path}`, path, fields), before = db._dump();
    expect(boxes().filter((box) => box.value === LINE).map((box) => box.labels?.[0]?.textContent)).toEqual(labels);
    for (const box of boxes().filter(({ readOnly }) => !readOnly)) {
      const { value } = box;
      for (const now of [`${value}x`, value]) fireEvent.change(box, { target: { value: now } });
      fireEvent.blur(box);
    }
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(() => new Promise((done) => { setTimeout(done, 0); }));
    expect(db._dump()).toEqual(before);
  });
});

/** A person or an import can write a list as the names alone. The records and the page name an entry by its id. */
describe("a pick list whose entries have no id", () => {
  const JOB = "applications/app_1", SETTINGS = "settings/main", CHANNELS = ["LinkedIn", { label: "Job fair" }, "LinkedIn"];
  const usual = defaultSettings("America/Toronto", NOW), own = { ...usual, pickLists: { ...usual.pickLists, channels: CHANNELS } } as unknown as Record<string, unknown>;
  const channels = () => [...screen.getByLabelText<HTMLSelectElement>("Channel").options].map((option) => [option.value, option.textContent]);
  const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });

  it("offers each of them to a job by an id that stays, and stores the ids with the next change of the list", async () => {
    const db = await open("#/applications/app_1", JOB, {});
    await act(() => db.doc(SETTINGS).set(own));
    const offered = [["linkedin", "LinkedIn"], ["job-fair", "Job fair"], ["linkedin-2", "LinkedIn"]];
    expect([channels(), screen.getByLabelText<HTMLSelectElement>("Channel").value]).toEqual([offered, "linkedin"]);
    fireEvent.change(screen.getByLabelText("Channel"), { target: { value: "linkedin-2" } });
    await waitFor(() => expect(db._dump()[JOB].channelId).toBe("linkedin-2"));
    await act(() => db.doc(SETTINGS).set({ ...own, updatedAt: "2026-09-12T00:00:00.000Z" }));
    expect([channels(), screen.getByLabelText<HTMLSelectElement>("Channel").value, (db._dump()[SETTINGS].pickLists as Record<string, unknown>).channels]).toEqual([offered, "linkedin-2", CHANNELS]);
    await go("#/settings");
    fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete linkedin" }));
    await waitFor(() => expect((db._dump()[SETTINGS].pickLists as Record<string, unknown>).channels).toEqual([{ id: "job-fair", label: "Job fair" }, { id: "linkedin-2", label: "LinkedIn" }]));
    await go("#/applications/app_1");
    expect([channels(), screen.getByLabelText<HTMLSelectElement>("Channel").value]).toEqual([offered.slice(1), "linkedin-2"]);
  });
});

/** The page writes a part as a whole, so what an import left in its place would be gone with the first change of it. It
 * is the note of that part, and stays there. */
describe("what an import wrote in place of a reference or a referral", () => {
  const CONTACT = "contacts/ct_1", TEXT = "Agreed in May, call after 5";
  const notes = () => screen.getByLabelText<HTMLTextAreaElement>("Notes").value;
  const type = (label: string, value: string) => { const box = screen.getByLabelText(label); fireEvent.change(box, { target: { value } }); fireEvent.blur(box); };
  const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const stored = async (db: Awaited<ReturnType<typeof open>>) => (await db.doc(CONTACT).get()).data();
  const PARTS = { reference: ["reference", "Reference note"], referrer: ["referral", "Referral note"] } as const;
  const note = (of: keyof typeof PARTS) => screen.queryByLabelText<HTMLInputElement>(PARTS[of][1])?.value;
  const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });

  it.each<[keyof typeof PARTS, string, () => void, object]>([
    ["reference", "Consent given on", () => type("Consent given on", "2026-05-01"), { usedInApplicationIds: [], consentAt: "2026-05-01" }],
    ["reference", "Last told to expect a call", () => type("Last told to expect a call", "2026-05-02"), { usedInApplicationIds: [], lastNotifiedAt: "2026-05-02" }],
    ["reference", "Record use", () => { choose("Used for application", "app_1"); fireEvent.click(screen.getByRole("button", { name: "Record use" })); }, { usedInApplicationIds: ["app_1"] }],
    ["referrer", "Referral status", () => choose("Referral status", "asked"), { status: "asked" }],
    ["referrer", "Asked on", () => type("Asked on", "2026-05-01"), { status: "not_asked", askedAt: "2026-05-01" }],
    ["referrer", "Submitted on", () => type("Submitted on", "2026-05-02"), { status: "not_asked", submittedAt: "2026-05-02" }],
  ])("a text on a %s stands in the box for its note, and stays there with a change of %s", async (relationshipId, _, change, is) => {
    const [part, label] = PARTS[relationshipId];
    const db = await open(`#/${CONTACT}`, CONTACT, { relationshipId, notes: "Met at the fair.", [part]: TEXT });
    expect([note(relationshipId), screen.getByLabelText(label).closest(".section")?.querySelector("h3")?.textContent, notes(), (await stored(db))?.[part]]).toEqual([TEXT, label.replace(" note", ""), "Met at the fair.", TEXT]);
    change();
    await waitFor(async () => expect((await stored(db))?.[part]).toEqual({ ...is, note: TEXT }));
    await act(async () => {});
    expect([note(relationshipId), notes(), (await stored(db))?.notes]).toEqual([TEXT, "Met at the fair.", "Met at the fair."]);
  });

  it.each(["reference", "referrer"] as const)("the note on a %s can be changed and emptied, and its box is there until the drawer closes", async (relationshipId) => {
    const [part, label] = PARTS[relationshipId], rest = part === "reference" ? { usedInApplicationIds: [] } : { status: "not_asked" };
    const db = await open(`#/${CONTACT}`, CONTACT, { relationshipId, [part]: TEXT });
    type(label, " Said yes ");
    await waitFor(async () => expect((await stored(db))?.[part]).toEqual({ ...rest, note: "Said yes" }));
    type(label, "");
    await waitFor(async () => expect((await stored(db))?.[part]).toEqual(rest));
    await act(async () => {});
    expect(note(relationshipId)).toBe("");
    type(label, "Said no");
    await waitFor(async () => expect((await stored(db))?.[part]).toEqual({ ...rest, note: "Said no" }));
    await go("#/contacts");
    await go(`#/${CONTACT}`);
    expect(note(relationshipId)).toBe("Said no");
    type(label, "");
    await waitFor(async () => expect((await stored(db))?.[part]).toEqual(rest));
    await go("#/contacts");
    await go(`#/${CONTACT}`);
    expect([screen.getByLabelText<HTMLSelectElement>("Relationship").value, note(relationshipId), (await stored(db))?.notes]).toEqual([relationshipId, undefined, ""]);
  });

  it("keeps the text through changes that follow each other at once", async () => {
    const db = await open(`#/${CONTACT}`, CONTACT, { relationshipId: "reference", notes: undefined, reference: TEXT });
    type("Notes", "Met at the fair.");
    type("Consent given on", "2026-05-01");
    type("Last told to expect a call", "2026-05-02");
    await waitFor(async () => expect(await stored(db)).toMatchObject({ notes: "Met at the fair.", reference: { usedInApplicationIds: [], consentAt: "2026-05-01", lastNotifiedAt: "2026-05-02", note: TEXT } }));
  });

  it.each<[unknown, string | undefined]>([
    [["Asked in May", null, " ", "Said yes"], "Asked in May, Said yes"], [2026, "2026"], [[{ status: "asked" }], '{"status":"asked"}'], [{ status: "asked", note: "By phone" }, "By phone"], [{ status: "asked", note: 5 }, "5"],
    [undefined, undefined], [null, undefined], [[], undefined], [[null], undefined], ["  ", undefined], [{}, undefined], [{ status: "asked" }, undefined], [{ status: "asked", note: " " }, undefined],
  ])("%j reads %j", async (referral, words) => {
    const db = await open(`#/${CONTACT}`, CONTACT, { relationshipId: "referrer", referral });
    expect(note("referrer")).toBe(words);
    type("Asked on", "2026-05-01");
    await waitFor(async () => expect((await stored(db))?.referral).toMatchObject({ askedAt: "2026-05-01" }));
    expect([String(((await stored(db))?.referral as { note?: unknown }).note ?? "").trim(), (await stored(db))?.notes]).toEqual([words ?? "", ""]);
  });

  it("keeps what a reference holds in place of its list of uses, and what the page does not know", async () => {
    const db = await open(`#/${CONTACT}`, CONTACT, { relationshipId: "reference", reference: { usedInApplicationIds: "app_1", mood: "warm" } });
    expect(screen.getByRole("button", { name: "Remove use for Fernway · Baker" })).toBeTruthy();
    type("Consent given on", "2026-05-01");
    await waitFor(async () => expect((await stored(db))?.reference).toEqual({ usedInApplicationIds: ["app_1"], mood: "warm", consentAt: "2026-05-01" }));
    expect((await stored(db))?.notes).toBe("");
  });
});

/** The same for the sponsorship of a company, where the text stands in place of all the countries. */
describe("what an import wrote in place of the sponsorship of a company", () => {
  const COMPANY = "companies/co_1", TEXT = "Sponsors after a year.\nAsk in May.", COUNTRIES = ["Canada", "United States", "Korea"];
  const box = () => screen.queryByLabelText<HTMLTextAreaElement>("Sponsorship note");
  const type = (label: string, value: string) => { const field = screen.getByLabelText(label); fireEvent.change(field, { target: { value } }); fireEvent.blur(field); };
  const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const countries = () => COUNTRIES.map((country) => [screen.getByLabelText<HTMLSelectElement>(`${country} sponsorship`).value, screen.getByLabelText<HTMLInputElement>(`${country} note`).value]);
  const stored = async (db: Awaited<ReturnType<typeof open>>) => (await db.doc(COMPANY).get()).data()?.sponsorship;
  const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });

  it("is one note above the countries, and stays there when they change", async () => {
    const db = await open("#/companies", COMPANY, { sponsorship: TEXT, notes: "Met at the fair." });
    const chips = () => [...document.querySelectorAll("tbody tr")].find((row) => row.textContent?.startsWith("Fernway"))?.querySelector(".chip")?.parentElement;
    expect([chips()?.title, chips()?.textContent]).toEqual([TEXT, "CA: unknownUS: unknownKR: unknown"]);
    await go(`#/${COMPANY}`);
    expect([box()?.value, countries()]).toEqual([TEXT, COUNTRIES.map(() => ["unknown", ""])]);
    expect((box() as Node).compareDocumentPosition(screen.getByLabelText("Canada sponsorship"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.blur(box() as Element);
    await act(async () => {});
    expect(await stored(db)).toBe(TEXT); // looking changes nothing
    choose("Canada sponsorship", "yes");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: TEXT, CA: { policy: "yes" } }));
    type("Korea note", "Only for seniors");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: TEXT, CA: { policy: "yes" }, KR: { policy: "unknown", note: "Only for seniors" } }));
    await act(async () => {});
    expect([box()?.value, countries(), chips()?.title, (await db.doc(COMPANY).get()).data()?.notes]).toEqual([TEXT, [["yes", ""], ["unknown", ""], ["unknown", "Only for seniors"]], TEXT, "Met at the fair."]);
  });

  it("loses nothing where changes follow each other at once", async () => {
    const db = await open(`#/${COMPANY}`, COMPANY, { sponsorship: TEXT });
    choose("Canada sponsorship", "yes");
    choose("Korea sponsorship", "no");
    type("Canada note", "Asked in May");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: TEXT, CA: { policy: "yes", note: "Asked in May" }, KR: { policy: "no" } }));
    choose("Korea sponsorship", "yes");
    type("Sponsorship note", "After two years");
    choose("United States sponsorship", "no");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: "After two years", CA: { policy: "yes", note: "Asked in May" }, KR: { policy: "yes" }, US: { policy: "no" } }));
  });

  it("can be changed and emptied, and its box is there until the drawer closes", async () => {
    const db = await open(`#/${COMPANY}`, COMPANY, { sponsorship: TEXT });
    type("Sponsorship note", " After two years ");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: "After two years" }));
    choose("Canada sponsorship", "yes");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: "After two years", CA: { policy: "yes" } }));
    type("Sponsorship note", " ");
    await waitFor(async () => expect(await stored(db)).toEqual({ CA: { policy: "yes" } }));
    await act(async () => {});
    expect(box()?.value).toBe("");
    type("Sponsorship note", "Not any more");
    await waitFor(async () => expect(await stored(db)).toEqual({ note: "Not any more", CA: { policy: "yes" } }));
    type("Sponsorship note", "");
    await waitFor(async () => expect(await stored(db)).toEqual({ CA: { policy: "yes" } }));
    await go("#/companies");
    await go(`#/${COMPANY}`);
    expect([box(), countries()[0]]).toEqual([null, ["yes", ""]]);
  });

  it("shows to somebody who may only look, and takes no change from them", async () => {
    const user = Promise.resolve({ canEdit: async () => false }) as Capabilities["user"], db = await open(`#/${COMPANY}`, COMPANY, { sponsorship: TEXT }, {}, { user });
    expect([box()?.value, box()?.readOnly]).toEqual([TEXT, true]);
    type("Sponsorship note", "Another");
    await act(async () => {});
    expect([box()?.value, await stored(db)]).toEqual([TEXT, TEXT]);
  });

  it.each<[unknown, string | undefined]>([
    [["CA yes"], "CA yes"], [["CA yes", null, " ", "US no"], "CA yes, US no"], [2026, "2026"], [false, "false"], [[{ country: "CA", policy: "yes" }], '{"country":"CA","policy":"yes"}'], [{ note: "By phone" }, "By phone"], [{ note: ["By phone", 5] }, "By phone, 5"],
    [undefined, undefined], [null, undefined], [[], undefined], [[null], undefined], ["  ", undefined], [{}, undefined], [{ CA: "yes", US: { policy: "no" } }, undefined], [{ note: " " }, undefined], [{ note: { policy: "yes" } }, undefined],
  ])("%j reads %j", async (sponsorship, words) => {
    const db = await open(`#/${COMPANY}`, COMPANY, { sponsorship });
    expect([box()?.value, await stored(db)]).toEqual([words, sponsorship]);
    type("Korea note", "Asked in May");
    const rest = typeof sponsorship === "object" && !Array.isArray(sponsorship) ? sponsorship : words && { note: words };
    await waitFor(async () => expect(await stored(db)).toEqual({ ...rest, KR: { policy: "unknown", note: "Asked in May" } }));
    await act(async () => {});
    expect(box()?.value).toBe(words);
  });
});

/** Ticking and removing go by the id of an item, and an import can leave it out or write one twice. */
describe("a checklist whose items have no id of their own", () => {
  const ROUND = "interviews/iv_1";
  const items = async (db: Awaited<ReturnType<typeof open>>) => ((await db.doc(ROUND).get()).data()?.prepChecklist as { id: unknown; text: string; done?: boolean }[]);
  const LISTS: [string, object[]][] = [
    ["no id", [{ text: "Bring the loaf" }, { text: "Read the posting" }, { text: "Call Noor", done: true }]],
    ["the same id", [{ id: 1, text: "Bring the loaf" }, { id: 1, text: "Read the posting" }, { id: 1, text: "Call Noor", done: true }]],
  ];

  it.each(LISTS)("ticks one item of those with %s", async (_, prepChecklist) => {
    const db = await open(`#/${ROUND}`, ROUND, { prepChecklist });
    expect(await items(db)).toEqual(prepChecklist);
    fireEvent.click(screen.getByRole("checkbox", { name: "Bring the loaf" }));
    await waitFor(async () => expect((await items(db)).map(({ text, done }) => [text, !!done])).toEqual([["Bring the loaf", true], ["Read the posting", false], ["Call Noor", true]]));
    fireEvent.click(screen.getByRole("checkbox", { name: "Call Noor" }));
    await waitFor(async () => expect((await items(db)).map(({ done }) => !!done)).toEqual([true, false, false]));
  });

  it.each(LISTS)("removes one item of those with %s", async (_, prepChecklist) => {
    const db = await open(`#/${ROUND}`, ROUND, { prepChecklist });
    fireEvent.click(screen.getByRole("button", { name: "Remove Bring the loaf (item 1)" }));
    await waitFor(async () => expect((await items(db)).map(({ text }) => text)).toEqual(["Read the posting", "Call Noor"]));
    fireEvent.click(await screen.findByRole("button", { name: "Remove Call Noor (item 2)" }));
    await waitFor(async () => expect((await items(db)).map(({ text }) => text)).toEqual(["Read the posting"]));
  });
});

/** An import or Claude can write a list of stages as their names alone. */
describe("jobs at stages that are only names in the settings", () => {
  const NAMES = ["Saved", "Applied", "Interviewing", "Rejected", "Trial day"], TITLES: Record<string, string> = { saved: "Baker", applied: "Miller", interviewing: "Pastry cook", rejected: "Clerk", "trial-day": "Driver" };
  it.each<[string, unknown[]]>([["texts", NAMES], ["rows with a label", NAMES.map((label) => ({ label }))]])("stand in the table and on the board, move without being closed, and go into a backup that can be restored: %s", async (_, statuses) => quietly(async () => {
    const usual = defaultSettings("America/Toronto", NOW), db = createFakeDb(), downloads = createFakeDownloads();
    db._load(JSON.parse(JSON.stringify({
      "settings/main": { ...usual, pickLists: { ...usual.pickLists, statuses } }, "companies/co_1": RECORDS["companies/co_1"],
      ...Object.fromEntries(Object.entries(TITLES).map(([statusId, title]) => [`applications/${statusId}`, buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId }, statusId, NOW)])),
    })) as Record<string, Record<string, unknown>>);
    const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });
    window.location.hash = "#/applications";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db), downloads: Promise.resolve(downloads) }} />);
    await screen.findByText("Miller", { selector: "td" });
    const inTable = () => Object.values(TITLES).filter((title) => screen.queryByText(title, { selector: "td" }));
    expect(inTable()).toEqual(["Baker", "Miller", "Pastry cook", "Driver"]);
    fireEvent.click(screen.getByLabelText("Include closed"));
    expect(inTable()).toEqual(Object.values(TITLES));
    fireEvent.click(screen.getByLabelText("Include closed"));
    fireEvent.click(screen.getByRole("button", { name: "Board view" }));
    const board = () => screen.getAllByRole("region").flatMap((column) => Object.values(TITLES).filter((title) => within(column).queryByText(title)).map((title) => [column.getAttribute("aria-label"), title]));
    await screen.findByRole("region", { name: "Applied" });
    // The list ends with Trial day, which says nothing about how far a job there has come.
    expect(board()).toEqual([["Saved", "Baker"], ["Applied", "Miller"], ["Trial day", "Driver"], ["Interviewing", "Pastry cook"]]);

    const job = () => db._dump()["applications/saved"], move = (to: string) => fireEvent.change(screen.getByLabelText("Move Fernway · Baker to"), { target: { value: to } });
    for (const to of ["applied", "trial-day"]) {
      move(to);
      await waitFor(() => expect(job()).toMatchObject({ statusId: to }));
      expect(Object.hasOwn(job(), "closedAt")).toBe(false);
    }
    await go("#/applications/saved");
    expect([screen.getByRole("dialog").textContent?.includes("Baker"), screen.queryByText(/Closed on/)]).toEqual([true, null]);
    // A closed one is still closed.
    await go("#/applications?view=board");
    move("rejected");
    await waitFor(() => expect(job()).toMatchObject({ statusId: "rejected", closedAt: expect.any(String) }));

    await go("#/settings");
    expect(["saved", "rejected", "trial-day"].map((id) => screen.getByLabelText<HTMLSelectElement>(`Group ${id}`).value)).toEqual(["open", "lost", "open"]);
    fireEvent.click(screen.getByText("Download backup (JSON)", { selector: "button" }));
    await waitFor(() => expect(downloads.saved).toHaveLength(1));
    expect(validateBackup(JSON.parse(downloads.saved[0].data))).toMatchObject({ ok: true });
    expect((db._dump()["settings/main"].pickLists as Record<string, unknown>).statuses).toEqual(statuses); // looking wrote nothing
  }));
});

/** An import can write anything into any field. No page has to ask: a record is whole where it comes in, and only the
 * parts that stay as they are stored are read with care. */
describe("two records of every kind or more, the first as a person made it and the others odd", () => {
  type Fields = Record<string, unknown>;
  /** The first record of each list, as its page names it. */
  const FIRST: Record<CollectionName, string> = {
    applications: "Baker", companies: "Fernway", contacts: "Noor Haddad", assets: "Baker resume", answers: "Why bread", interviews: "Fernway · Baker", prep: "Two loaves",
  };
  const whole = (list: CollectionName) => ({ ...FULL[list], ...(list === "applications" ? { statusId: "applied" } : {}) }) as unknown as Fields;
  /** A record of a list with this value in every field. */
  const filled = (list: CollectionName, value: unknown): Fields => (value === undefined ? {} : Object.fromEntries(Object.keys(FULL[list]).map((field) => [field, value])));

  /** Goes to every page and tab and into the drawer of every record. Names what went down, what does not show the first
   * record of its list, and what was written, since looking changes nothing. */
  async function walk(others: (list: CollectionName) => Fields[], { settings, canEdit = true }: { settings?: Fields; canEdit?: boolean } = {}): Promise<string[]> {
    const docs: Record<string, Fields> = { "settings/main": { ...defaultSettings("America/Toronto", NOW), ...settings }, "profile/main": { ...defaultProfile(NOW) } };
    const drawers = COLLECTIONS.flatMap((list) => [whole(list), ...others(list)].map((fields, n) => {
      const id = `${list}-${n + 1}`;
      docs[`${list}/${id}`] = { ...fields, id };
      return { list, at: `#/${list}/${id}` };
    }));
    // The first record of each list names the first ones of the others.
    const names = Object.fromEntries(COLLECTIONS.map((list) => [FULL[list].id, `${list}-1`]));
    const storage = createFakeDb();
    storage._load(JSON.parse(JSON.stringify(docs), (_, value: unknown) => names[value as string] ?? value) as Record<string, Fields>);
    const before = storage._dump();
    const caps = { ...absentCapabilities(), user: Promise.resolve({ canEdit: async () => canEdit }), db: Promise.resolve(storage), sample: Promise.resolve(createFakeSample()), assets: Promise.resolve(createFakeAssets()), downloads: Promise.resolve(createFakeDownloads()) };
    const wrong = new Set<string>();
    let up = false;
    const look = (where: string, word = "") => {
      const down = !!failed() || !document.querySelector("main");
      if (down || !document.body.textContent?.includes(word)) wrong.add(down ? where : `${where} without ${word}`);
      if (down) { cleanup(); up = false; }
      return !down;
    };
    const go = async (hash: string, word?: string) => {
      await act(async () => {
        const arrived = window.location.hash === hash ? null : new Promise((resolve) => { window.addEventListener("hashchange", resolve, { once: true }); });
        window.location.hash = hash;
        await arrived;
        if (!up) render(<App capabilities={caps} />);
        up = true;
        await new Promise((done) => { setTimeout(done, 0); });
      });
      return look(hash, word);
    };
    const press = (name: string, button = screen.queryByRole("button", { name })) => {
      if (button) fireEvent.click(button);
      return look(`${window.location.hash} ${name}`);
    };
    /** Somebody who may only look sees neither the pages of these lists nor their records. */
    const mine = (list: CollectionName) => !canEdit && NAV.some(({ key, private: hidden }) => key === list && hidden);
    for (const { to } of NAV) await go(`#${to}`);
    for (const list of COLLECTIONS.filter((of) => !mine(of))) for (const page of list === "applications" ? ["#/applications", "#/applications?view=board"] : [`#/${list}`]) {
      if (!await go(page, FIRST[list])) continue;
      const [closed, box] = [screen.queryByLabelText("Include closed"), screen.queryByLabelText("Search")];
      if (closed) fireEvent.click(closed);
      if (box) fireEvent.change(box, { target: { value: "a" } });
      if (!look(`${page} searched for a`, FIRST[list])) continue;
      for (let n = 0; up && n < screen.queryAllByRole("columnheader").length; n++) {
        const head = within(screen.getAllByRole("columnheader")[n]).queryByRole("button");
        if (head) press(`by ${head.textContent}`, head);
      }
    }
    for (const { list, at } of drawers.filter((of) => !mine(of.list))) {
      if (!await go(at) || !screen.queryByRole("dialog")) { wrong.add(at); continue; }
      if (list === "applications") for (const tab of ["Interviews", "Answers", "Activity", "Notes"]) {
        if ((up || await go(at)) && press(tab, screen.getByRole("tab", { name: tab })) && tab === "Answers") press("Draft with Claude");
      } else if (press("Preview")) press("Tailor with Claude");
    }
    await go("#/search?q=a", FIRST.answers);
    const found = [...document.querySelectorAll(".search-results li")].map((line) => line.textContent);
    for (const name of ["Fernway", "Baker · Fernway", "Noor Haddad", "Why bread"]) if (!found.some((line) => line?.startsWith(name))) wrong.add(`the search without ${name}`);
    const after = storage._dump();
    for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) if (JSON.stringify(before[path]) !== JSON.stringify(after[path])) wrong.add(`${path} was written`);
    return [...wrong];
  }

  it.each(ODD.map(([value]) => [shown(value), value]))("takes nothing down where every field of the second one holds %s", async (_, value) => quietly(async () => {
    expect(await walk((list) => [filled(list, value)])).toEqual([]);
  }), 30_000);

  it.each(COLLECTIONS)("takes nothing down where only the %s are odd", async (odd) => quietly(async () => {
    expect(await walk((list) => (list === odd ? ODD.map(([value]) => filled(list, value)) : [whole(list)]))).toEqual([]);
  }), 30_000);

  /** The same part with this value in each of its own fields, down to the last one. */
  const hollow = (part: unknown, value: unknown): unknown => {
    if (Array.isArray(part)) return part.map((entry) => hollow(entry, value));
    if (typeof part !== "object" || part === null) return value;
    return Object.fromEntries(Object.entries(part).map(([field, held]) => [field, hollow(held, value)]));
  };
  const isPart = (held: unknown) => typeof held === "object" && held !== null && !(Array.isArray(held) && held.every((entry) => typeof entry === "string"));

  /** The same part with this value in place of each of its own fields, also of a list or a part in it. */
  const filledPart = (part: unknown, value: unknown): unknown =>
    (Array.isArray(part) ? part.map((entry) => filledPart(entry, value)) : Object.fromEntries(Object.keys(part as object).map((field) => [field, value])));

  it.each([["down to their last field", hollow], ["in each of their own fields", filledPart]])("takes nothing down where the parts that are records themselves are odd %s", async (_, inside) => quietly(async () => {
    expect(await walk((list) => ODD.flatMap(([value]) => {
      const odd = Object.fromEntries(Object.entries(whole(list)).map(([field, held]) => [field, isPart(held) ? inside(held, value) : held]));
      // What a contact holds on a reference or a referral shows only for a contact of that kind.
      return list === "contacts" ? ["reference", "referrer"].map((relationshipId) => ({ ...odd, relationshipId })) : [odd];
    }))).toEqual([]);
  }), 60_000);

  it("takes nothing down where a reference or a referrer holds anything on that", async () => quietly(async () => {
    expect(await walk((list) => (list !== "contacts" ? [] : ODD.flatMap(([value]) => [{ ...whole(list), relationshipId: "reference", reference: value }, { ...whole(list), relationshipId: "referrer", referral: value }])))).toEqual([]);
  }), 30_000);

  const LISTS = Object.keys(defaultSettings("America/Toronto", NOW).pickLists) as PickListName[];
  const usual = defaultSettings("America/Toronto", NOW), SOME = [null, 5, { label: "x" }, { id: "saved" }];
  const SETTINGS: [string, Fields][] = [undefined, null, 5, "a", {}, SOME, []].map((value) => [shown(value), { pickLists: Object.fromEntries(LISTS.map((name) => [name, value])), schemaVersion: value, homeTz: value, displayCurrency: value, fxRates: value, priorityWeights: value, followUpCadenceDays: value }]);

  describe.each([["an editor", true], ["a viewer", false]])("for %s", (_who, canEdit) => {
    it.each(SETTINGS)("takes nothing down and writes nothing where every part of the settings holds %s", async (_, settings) => quietly(async () => {
      expect(await walk(() => [], { settings, canEdit })).toEqual([]);
    }), 30_000);

    it.each(SETTINGS)("shows in Settings every list that holds %s", async (_, settings) => quietly(async () => {
      const db = createFakeDb();
      db._load(JSON.parse(JSON.stringify({ "settings/main": { ...usual, ...settings } })) as Record<string, Fields>);
      window.location.hash = "#/settings";
      render(<App capabilities={{ ...absentCapabilities(), user: Promise.resolve({ canEdit: async () => canEdit }), db: Promise.resolve(db) }} />);
      const list = await screen.findByLabelText("List"), held = (settings.pickLists as Fields).levels;
      for (const name of LISTS) {
        fireEvent.change(list, { target: { value: name } });
        const labels = screen.queryAllByLabelText<HTMLInputElement>(/^Label /).map((box) => box.value);
        const usually = usual.pickLists[name].map(({ label }) => label);
        expect([name, labels]).toEqual([name, held === "a" ? [...usually, "a"] : !Array.isArray(held) ? usually : held.length ? ["x", "saved"] : []]);
      }
    }));
  });
});
