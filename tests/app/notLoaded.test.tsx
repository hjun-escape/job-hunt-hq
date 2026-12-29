import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { App } from "../../src/app/App";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeSample } from "../../src/capabilities/fakeSample";
import { absentCapabilities, type Capabilities } from "../../src/capabilities/types";
import { buildBackup } from "../../src/domain/backup";
import { defaultProfile } from "../../src/domain/defaults";
import { buildAnswer, buildAsset, buildPrep } from "../../src/domain/factories";
import type { Application, CollectionName, RecordSets } from "../../src/domain/types";
import { app, person, records, round, settings } from "../domain/made";
import { deafDb } from "../store/deafDb";
import { failingDb } from "../store/gatedDb";
import { canvas } from "./canvas";

/** The browser opens the page with its own old copy, and the storage answers later. What the copy lacks has only not come in yet;
 * what is still missing after the answer is gone. The copy has the records of Fernway, those of Oakline come with the answer, and
 * those of Tidewater are gone. Of the people the copy has none, and all of them come. */

const DAY = "2127-01-05T10:00";
const links: Partial<Application> = { resumeAssetId: "cv-Oakline", coverLetterAssetId: "letter-Oakline", referrerContactId: "Noor-Haddad", recruiterContactId: "Ada-Moss", answerIds: ["why-Oakline"] };
const all: RecordSets = {
  ...records(
    [app("Fernway", "saved", { answerIds: ["why-Fernway", "why-Oakline", "why-Tidewater"] }), app("Oakline", "saved", links), app("Tidewater", "saved", { ...links, resumeAssetId: "cv-Tidewater", referrerContactId: "Ben-Cole" })],
    [round("Fernway", DAY), round("Oakline", DAY), round("Tidewater", DAY)],
    [
      person("Noor Haddad", undefined, { companyId: "Oakline", relationshipId: "reference", reference: { usedInApplicationIds: ["Oakline", "Tidewater"] } }),
      person("Ada Moss", undefined, { companyId: "Tidewater", title: "Recruiter" }), person("Ben Cole", undefined, { companyId: "Fernway", relationshipId: "reference" }),
    ],
  ),
  assets: Object.fromEntries(["Fernway", "Oakline"].flatMap((name) => [
    [`cv-${name}`, buildAsset({ kindId: "resume", name: `${name} resume` }, `cv-${name}`, settings.updatedAt)],
    [`letter-${name}`, buildAsset({ kindId: "cover-letter", name: `${name} letter` }, `letter-${name}`, settings.updatedAt)],
  ])),
  answers: Object.fromEntries(["Fernway", "Oakline"].map((name) => [`why-${name}`, buildAnswer({ kindId: "answer", title: `Why ${name}`, body: `${name} bakes.` }, `why-${name}`, settings.updatedAt)])),
  prep: Object.fromEntries(["Fernway", "Oakline"].map((name) => [`prep-${name}`, buildPrep({ kindId: "coding", title: `${name} loaves` }, `prep-${name}`, settings.updatedAt)])),
};
const tidy = () => new Promise((done) => { setTimeout(done, 0); });

/** The app at `hash` with a copy that lacks what is not Fernway's in the list `late`, but for the ids in `has`, while the storage has answered for all else.
 * `late` can also be the settings or the profile, which the copy has whole. With `empty` the copy has nothing of it. `change`: other fields for the records
 * at these paths. `meanwhile` happens before the page has all that it needs to show something. */
async function open(hash: string, late: CollectionName | "settings/main" | "profile/main", { caps = {}, around = (db) => db, canEdit = true, has = [], empty = false, change = {}, meanwhile = async () => {} }: { caps?: Partial<Capabilities>; around?: (db: DB) => DB; canEdit?: boolean; has?: string[]; empty?: boolean; change?: Record<string, object>; meanwhile?: () => Promise<void> } = {}) {
  const real = createFakeDb(), held = structuredClone(all) as unknown as Record<string, Record<string, Record<string, unknown>>>;
  delete held[late]?.Tidewater;
  for (const [path, fields] of Object.entries(change)) { const [list, id] = path.split("/"); Object.assign(held[list][id], fields); }
  const docs: Record<string, object> = { "settings/main": settings, "profile/main": defaultProfile(settings.updatedAt) };
  for (const [list, ones] of Object.entries(held)) for (const [id, body] of Object.entries(ones)) docs[`${list}/${id}`] = body;
  real._load(docs as Record<string, Record<string, unknown>>);
  const page = deafDb(real, [late]);
  const copy = late in docs ? (empty ? [] : [docs[late] as Record<string, unknown>]) : Object.values(held[late]).filter(({ id }) => (String(id).includes("Fernway") && !empty) || has.includes(String(id)));
  page.copy(late, ...copy);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), ...caps, db: Promise.resolve(around(page.db)), user: Promise.resolve({ canEdit: async () => canEdit }) }} />);
  await act(tidy);
  await meanwhile();
  await waitFor(() => expect(screen.queryByText(/^(Loading…|Connecting to storage…)$/)).toBeNull());
  await act(tidy);
  return {
    real, answer: () => act(() => page.hear(late)),
    /** The browser's own copy says once more what it has, by now without these. */
    without: (...ids: string[]) => act(async () => { page.copy(late, ...copy.filter(({ id }) => !ids.includes(String(id)))); }),
    /** Another window deletes these, or all that the storage has of this list, and the page does not hear of it. */
    clear: async (...ids: string[]) => { for (const id of ids.length ? ids : Object.keys(held[late])) await real.doc(`${late}/${id}`).delete(); },
  };
}
const go = (hash: string) => act(async () => { window.location.hash = hash; await tidy(); });

const words = (css: string) => Array.from(document.querySelectorAll(css), (el) => el.textContent);
const options = (label: string) => [...screen.getByLabelText<HTMLSelectElement>(label).options].filter(({ value }) => value).map((option) => option.textContent);
const chosen = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0]?.textContent;
/** The names of the buttons and boxes whose name begins so. */
const named = (start: string) => Array.from(document.querySelectorAll(`[aria-label^="${start}"]`), (el) => el.getAttribute("aria-label"));
const chips = () => within(screen.getByRole("group", { name: "Interviewers" })).getAllByRole("button").map((chip) => chip.textContent);
const drawer = () => [words(".drawer-title"), words(".drawer-body > p.muted")].flat();
/** Goes to a tab of the job that is open. */
const toTab = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole("tab", { name })); await tidy(); }); };
/** Types into a field and leaves it. */
const fill = async (label: string, value: string) => { await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); fireEvent.blur(screen.getByLabelText(label)); await tidy(); }); };
/** Whether each of these stands on the page. */
const isThere = (...sentences: string[]) => sentences.map((sentence) => !!screen.queryByText(sentence));
/** A storage that is there until `fail()`. The app logs why it failed. */
const failing = () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => { vi.restoreAllMocks(); });
  let ending!: ReturnType<typeof failingDb>;
  return { around: (db: DB) => (ending = failingDb(db)).db, fail: () => act(async () => { ending.fail(); await tidy(); }) };
};
/** What a search or a filter says that finds nothing, as long as the storage has not said that there is nothing. */
const SO_FAR = "No matches so far. Not all records have arrived yet.";
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); await tidy(); }); };

type Place = [place: string, hash: string, look: () => unknown, is: (oakline: string, tidewater: string) => unknown];
const job = (name: string) => `${name} · Data Engineer`;

describe("a company that the browser's own copy lacks", () => {
  const PLACES: Place[] = [
    ["the table of Applications", "#/applications", () => words("tbody td:first-child"), (o, t) => ["Fernway", o, t]],
    ["its board", "#/applications?view=board", () => [words(".kanban-card strong"), named("Move ")], (o, t) => [["Fernway", o, t], ["Fernway", o, t].map((name) => `Move ${job(name)} to`)]],
    ["the list below its flow", "#/applications?view=flow", () => words(".flow-jobs strong"), (o, t) => ["Fernway", o, t]],
    ["Interviews", "#/interviews", () => [words(".slot > span:nth-child(2)"), words("tbody td:nth-child(2)"), options("New round application")], (o, t) => [0, 1, 2].map(() => ["Fernway", o, t].map(job))],
    ["the drawer of a round", `#/interviews/Oakline-${DAY.replace(":", "-")}`, () => [words(".drawer-title a"), chips()], (o, t) => [[job(o)], ["Noor Haddad", `Ada Moss (${t})`, "Ben Cole (Fernway)"]]],
    ["Contacts", "#/contacts", () => words("tbody td:nth-child(3)"), (o, t) => expect.arrayContaining(["Fernway", o, t])],
    ["the drawer of a reference", "#/contacts/Noor-Haddad", () => [words(".drawer-body li a"), named("Remove use for ")], (o, t) => [[o, t, o].map(job), [o, t].map((name) => `Remove use for ${job(name)}`)]],
    ["the drawer of a recruiter", "#/contacts/Ada-Moss", () => words(".drawer-body li"), (o, t) => [o, t].map((name) => `${job(name)} · recruiter`)],
    ["the choices of what a reference was used for", "#/contacts/Ben-Cole", () => options("Used for application"), (o, t) => ["Fernway", o, t].map(job)],
    ["the drawer of a resume", "#/assets/cv-Oakline", () => words(".drawer-body li"), (o) => [`${job(o)} · resume`]],
    ["the drawer of a cover letter", "#/assets/letter-Oakline", () => words(".drawer-body li a"), (o, t) => [o, t].map(job)],
    ["the drawer of an answer", "#/answers/why-Oakline", () => words(".drawer-body li a"), (o, t) => ["Fernway", o, t].map(job)],
    ["the drawer of a job", "#/applications/Oakline", () => [words(".drawer-title"), options("Recruiter")], (o, t) => [[job(o)], ["Noor Haddad", `Ada Moss (${t})`, "Ben Cole (Fernway)"]]],
    ["the search for a job", "#/search?q=engineer", () => words(".search-results li"), (o, t) => ["Fernway", o, t].map((name) => `Data Engineer · ${name}`)],
  ];
  it.each(PLACES)("reads so in %s, and ? only for one that is still missing once the storage has answered", async (_, hash, look, is) => {
    const { answer } = await open(hash, "companies");
    expect(look()).toEqual(is("Company not loaded", "Company not loaded"));
    await answer();
    expect(look()).toEqual(is("Oakline", "?"));
  });

  it("reads so in the search for a person there, whose title stands in place of a company that is gone", async () => {
    const { answer } = await open("#/search?q=a", "companies");
    const people = () => words("[aria-labelledby=search-contact] li").sort();
    expect(people()).toEqual(["Ada Moss · Company not loaded", "Noor Haddad · Company not loaded"]);
    await answer();
    expect(people()).toEqual(["Ada Moss · Recruiter", "Noor Haddad · Oakline"]);
  });

  it.each([["a job", "applications", "Oakline", "Tidewater"], ["a person", "contacts", "Noor-Haddad", "Ada-Moss"]])("reads so in the choice of %s, where another one can be chosen", async (_, list, coming, gone) => {
    const { real, answer } = await open(`#/${list}/${coming}`, "companies");
    expect([chosen("Company"), options("Company")]).toEqual(["Company not loaded", ["Fernway", "Company not loaded"]]);
    await go(`#/${list}/${gone}`);
    expect(chosen("Company")).toBe("Company not loaded");
    await answer();
    // As with every choice: an entry that no list has any more stands there as its id.
    expect([chosen("Company"), options("Company").sort()]).toEqual(["Tidewater", ["Fernway", "Oakline", "Tidewater"]]);
    await go(`#/${list}/${coming}`);
    expect([chosen("Company"), options("Company").sort()]).toEqual(["Oakline", ["Fernway", "Oakline"]]);
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Fernway" } });
    await waitFor(() => expect(real._dump()[`${list}/${coming}`].companyId).toBe("Fernway"));
  });

  it("reads so in the question before its job is deleted, and in the message about a move that was not saved", async () => {
    let refuse = false;
    const { answer } = await open("#/applications/Oakline", "companies", { around: (db) => ({ ...db, doc: (path: string) => {
      const ref = db.doc(path);
      return { ...ref, set: (body: Record<string, unknown>) => (refuse ? Promise.reject({ code: "invalid_argument", message: "" }) : ref.set(body)) };
    } }) as DB });
    await press("Delete application");
    expect(screen.getByText("Delete Data Engineer at Company not loaded?")).toBeTruthy();
    await press("Cancel");
    await go("#/applications?view=board");
    refuse = true;
    fireEvent.change(screen.getAllByLabelText("Move Company not loaded · Data Engineer to")[0], { target: { value: "applied" } });
    expect(await screen.findByText(/^Data Engineer was not moved\./)).toBeTruthy();
    await answer();
    fireEvent.change(screen.getByLabelText("Move ? · Data Engineer to"), { target: { value: "applied" } });
    await waitFor(() => expect(screen.getAllByText(/^Data Engineer was not moved\./)).toHaveLength(2));
  });

  it("is not said of a job or a person that names no company: none is coming", async () => {
    const { real } = await open("#/applications", "companies");
    await act(async () => { await real.doc("applications/Oakline").set({ ...all.applications.Oakline, companyId: "" }); });
    expect(words("tbody td:first-child").sort()).toEqual(["?", "Company not loaded", "Fernway"]);
    await go("#/applications/Oakline");
    expect([words(".drawer-title"), options("Company")]).toEqual([[job("?")], ["Fernway"]]);
  });

  it("is still said once the storage has failed for good", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => { vi.restoreAllMocks(); });
    let ending!: ReturnType<typeof failingDb>;
    await open("#/applications", "companies", { around: (db) => (ending = failingDb(db)).db });
    await act(async () => { ending.fail(); await tidy(); });
    expect(words("tbody td:first-child")).toEqual(["Fernway", "Company not loaded", "Company not loaded"]);
  });
});

describe("a job that the browser's own copy lacks", () => {
  const LATE = "Application not loaded", GONE = "(deleted application)";
  const PLACES: Place[] = [
    ["Interviews", "#/interviews", () => [words(".slot > span:nth-child(2)"), words("tbody td:nth-child(2)")], (o, t) => [0, 1].map(() => [job("Fernway"), o, t])],
    // A use can be taken out only once everybody sees which job it is.
    ["the drawer of a reference", "#/contacts/Noor-Haddad", () => [words(".drawer-body li:has(button) a"), named("Remove use for "), Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label^="Remove use for "]'), (el) => el.disabled)],
      (o, t) => [[o, t], [o, t].map((name) => `Remove use for ${name}`), [o, t].map((name) => name === LATE)]],
  ];
  it.each(PLACES)("reads so in %s, and as deleted only once the storage has answered", async (_, hash, look, is) => {
    const { answer } = await open(hash, "applications");
    expect(look()).toEqual(is(LATE, LATE));
    await answer();
    expect(look()).toEqual(is(job("Oakline"), GONE));
  });

  it.each([["is on its way", "Oakline", job("Oakline")], ["is gone", "Tidewater", null]])("leads to its page from the drawer of a round, also one that %s", async (_, name, then) => {
    const { answer } = await open(`#/interviews/${name}-${DAY.replace(":", "-")}`, "applications");
    const link = () => document.querySelector(".drawer-title a"), title = () => [link()?.textContent ?? null, link()?.getAttribute("href") ?? null];
    expect(title()).toEqual([LATE, `#/applications/${name}`]);
    await answer();
    expect(title()).toEqual(then ? [then, `#/applications/${name}`] : [null, null]);
    expect(words(".drawer-title")[0]?.includes(GONE)).toBe(!then);
  });
});

describe("what a job points to and the browser's own copy lacks", () => {
  it("reads so in the choices for its resume and its cover letter", async () => {
    const { answer } = await open("#/applications/Oakline", "assets");
    const both = () => ["Resume version", "Cover letter"].map(chosen);
    expect(both()).toEqual(["Resume not loaded", "Cover letter not loaded"]);
    expect([options("Resume version"), options("Cover letter")]).toEqual([["Fernway resume (v1)", "Resume not loaded"], ["Fernway letter (v1)", "Cover letter not loaded"]]);
    await go("#/applications/Tidewater");
    expect(both()).toEqual(["Resume not loaded", "Cover letter not loaded"]);
    await answer();
    expect(both()).toEqual(["cv-Tidewater", "Oakline letter (v1)"]);
    await go("#/applications/Oakline");
    expect(both()).toEqual(["Oakline resume (v1)", "Oakline letter (v1)"]);
  });

  it("is not said of a resume that is there as something else", async () => {
    const { real } = await open("#/applications/Oakline", "assets");
    await act(async () => { await real.doc("applications/Oakline").set({ ...all.applications.Oakline, resumeAssetId: "letter-Fernway" }); });
    expect(chosen("Resume version")).toBe("letter-Fernway");
  });

  it("reads so in the choices for its referrer and its recruiter", async () => {
    const { answer } = await open("#/applications/Tidewater", "contacts");
    const both = () => ["Referrer", "Recruiter"].map(chosen);
    expect(both()).toEqual(["Contact not loaded", "Contact not loaded"]);
    await answer();
    expect(both()).toEqual(["Ben Cole (Fernway)", "Ada Moss"]);
  });

  it.each<[CollectionName]>([["assets"], ["answers"]])("leaves the words for a viewer, from whom the %s are kept, as they are", async (late) => {
    await open("#/applications/Oakline", late, { canEdit: false });
    if (late === "assets") return expect(["Resume version", "Cover letter"].map(chosen)).toEqual(["Hidden from you", "Hidden from you"]);
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "Answers" })); await tidy(); });
    expect([words("[role=tabpanel] p"), words("[role=tabpanel] li")]).toEqual([["Hidden from you: 1 answer."], []]);
  });

  it("stands among its answers with a link and without a button, and one that is gone does not", async () => {
    const { answer } = await open("#/applications/Fernway", "answers");
    const tab = () => fireEvent.click(screen.getByRole("tab", { name: "Answers" }));
    const answers = () => Array.from(document.querySelectorAll("[role=tabpanel] li"), (li) => [li.querySelector("a")?.textContent, li.querySelector("a")?.getAttribute("href"), li.querySelectorAll("button").length]);
    const none = () => screen.queryByText(/^No answers attached\./);
    tab();
    expect(answers()).toEqual([["Why Fernway", "#/answers/why-Fernway", 2], ["Answer not loaded", "#/answers/why-Oakline", 0], ["Answer not loaded", "#/answers/why-Tidewater", 0]]);
    await go("#/applications/Oakline");
    expect([answers(), none()]).toEqual([[["Answer not loaded", "#/answers/why-Oakline", 0]], null]);
    await answer();
    expect(answers()).toEqual([["Why Oakline", "#/answers/why-Oakline", 2]]);
    await go("#/applications/Fernway");
    expect(answers()).toEqual([["Why Fernway", "#/answers/why-Fernway", 2], ["Why Oakline", "#/answers/why-Oakline", 2]]);
  });
});

describe("an answer of a job that comes while its tab is open", () => {
  const entries = () => words("[role=tabpanel] li a");
  it("takes the place in which it is attached, and stays the same entry with the focus on it", async () => {
    const { real, answer } = await open("#/applications/Fernway", "answers");
    await act(async () => { await real.doc("applications/Fernway").set({ ...all.applications.Fernway, answerIds: ["why-Oakline", "why-Fernway", "why-Tidewater"] }); });
    await toTab("Answers");
    expect(entries()).toEqual(["Answer not loaded", "Why Fernway", "Answer not loaded"]);
    const [coming, here] = document.querySelectorAll<HTMLElement>("[role=tabpanel] li a");
    act(() => coming.focus());
    await answer();
    expect(entries()).toEqual(["Why Oakline", "Why Fernway"]);
    expect([coming.textContent, here.textContent, document.activeElement === coming]).toEqual(["Why Oakline", "Why Fernway", true]);
  });
});

describe("the interviewers of a round that the browser's own copy lacks", () => {
  const id = `Oakline-${DAY.replace(":", "-")}`, LATE = ["Contact not loaded", "true", true];
  /** The drawer of a round with these people, before the storage has answered for the contacts. */
  const openRound = async (interviewerContactIds: string[], options?: Parameters<typeof open>[2]) => {
    const page = await open(`#/interviews/${id}`, "contacts", options);
    await act(async () => { await page.real.doc(`interviews/${id}`).set({ ...all.interviews[id], interviewerContactIds }); });
    return { ...page, stored: () => page.real._dump()[`interviews/${id}`].interviewerContactIds };
  };
  const group = () => screen.getByRole("group", { name: "Interviewers" });
  /** What stands there: its text, whether it is chosen, and whether it cannot be pressed. */
  const people = () => Array.from(group().children, (el) => [el.textContent, el.getAttribute("aria-pressed"), (el as HTMLButtonElement).disabled]);

  it("stand there as chosen, with nothing to press, and by their names as soon as they come", async () => {
    const { answer, stored } = await openRound(["Noor-Haddad", "Ada-Moss", "nobody"]);
    expect(people()).toEqual([LATE, LATE, LATE]);
    await act(async () => { for (const chip of group().children) fireEvent.click(chip); await tidy(); });
    expect([people(), stored()]).toEqual([[LATE, LATE, LATE], ["Noor-Haddad", "Ada-Moss", "nobody"]]);
    await answer();
    // One that is gone is left out, as before.
    expect(people()).toEqual([["Noor Haddad", "true", false], ["Ada Moss (Tidewater)", "true", false], ["Ben Cole (Fernway)", "false", false]]);
    await press("Noor Haddad");
    await waitFor(() => expect(stored()).toEqual(["Ada-Moss", "nobody"]));
  });

  it("stand behind the people who are there, and stay in the round when one of these is added or taken out", async () => {
    const { stored } = await openRound(["Noor-Haddad", "Ada-Moss"], { has: ["Ben-Cole"] });
    const ben = (on: string) => [["Ben Cole (Fernway)", on, false], LATE, LATE];
    expect(people()).toEqual(ben("false"));
    await press("Ben Cole (Fernway)");
    await waitFor(() => expect([people(), stored()]).toEqual([ben("true"), ["Noor-Haddad", "Ada-Moss", "Ben-Cole"]]));
    await press("Ben Cole (Fernway)");
    await waitFor(() => expect([people(), stored()]).toEqual([ben("false"), ["Noor-Haddad", "Ada-Moss"]]));
  });

  it("read as hidden for a viewer, from whom contacts are kept", async () => {
    await openRound(["Noor-Haddad"], { canEdit: false });
    expect(people()).toEqual([["Hidden from you", "true", true]]);
  });

  it("can be chosen from nobody only once the storage has said so, and a viewer waits for nothing", async () => {
    const page = await openRound([], { empty: true });
    expect(group().textContent).toBe("The contacts have not arrived yet.");
    await page.clear();
    await page.answer();
    expect(group().textContent).toBe("No options");
    cleanup();
    const { around, fail } = failing();
    await openRound([], { empty: true, around });
    await fail();
    expect(group().textContent).toBe("The contacts could not be loaded.");
    cleanup();
    await openRound([], { empty: true, canEdit: false });
    expect(group().textContent).toBe("No options");
  });
});

describe("the drawer of a record that the browser's own copy lacks", () => {
  const slot = `Oakline-${DAY.replace(":", "-")}`;
  const DRAWERS: [list: CollectionName, id: string, called: string, inWords: string, then: string][] = [
    ["applications", "Oakline", "Application", "application", job("Oakline")], ["companies", "Oakline", "Company", "company", "Oakline"], ["contacts", "Noor-Haddad", "Contact", "contact", "Noor Haddad"],
    ["assets", "cv-Oakline", "Asset", "asset", "Oakline resume"], ["answers", "why-Oakline", "Answer", "answer", "Why Oakline"], ["interviews", slot, "Round", "interview round", `System design · ${job("Oakline")}`],
    ["prep", "prep-Oakline", "Prep item", "item", "Oakline loaves"],
  ];
  it.each(DRAWERS)("does not say in %s that it no longer exists, and shows it as soon as it comes", async (list, id, called, inWords, then) => {
    const { answer } = await open(`#/${list}/${id}`, list);
    const box = screen.getByRole("dialog");
    expect(drawer()).toEqual([`${called} not loaded`, `This ${inWords} has not arrived yet. It shows here as soon as it does.`]);
    await go(`#/${list}/nobody`);
    expect(drawer()[0]).toBe(`${called} not loaded`);
    await answer();
    expect(drawer()).toEqual([`${called} not found`, `This ${inWords} no longer exists.`]);
    await go(`#/${list}/${id}`);
    expect([words(".drawer-title"), box.isConnected]).toEqual([[then], false]);
  });

  it("stays the same drawer when the record comes, with the focus in it", async () => {
    const { answer } = await open("#/companies/Oakline", "companies");
    const box = screen.getByRole("dialog");
    expect(document.activeElement).toBe(box);
    await answer();
    expect([words(".drawer-title"), screen.getByRole("dialog") === box, document.activeElement === box]).toEqual([["Oakline"], true, true]);
  });

  it.each(DRAWERS)("says in %s that it could not be loaded once the storage has failed for good", async (list, id, called, inWords) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => { vi.restoreAllMocks(); });
    let ending!: ReturnType<typeof failingDb>;
    await open(`#/${list}/${id}`, list, { around: (db) => (ending = failingDb(db)).db });
    await act(async () => { ending.fail(); await tidy(); });
    expect(drawer()).toEqual([`${called} not loaded`, `This ${inWords} could not be loaded. Reload the page to try again.`]);
  });
});

describe("what has not been loaded, in a sorted table and in a search", () => {
  /** Sorts by a column, twice, and gives the cells of that column each time. */
  const sorted = (header: string, place: number) => ["ascending", "descending"].map((direction) => {
    const head = () => screen.getByRole("columnheader", { name: new RegExp(`^${header}`) });
    fireEvent.click(within(head()).getByRole("button"));
    if (head().getAttribute("aria-sort") !== direction) fireEvent.click(within(head()).getByRole("button"));
    return words(`tbody td:nth-child(${place})`);
  });
  const [GONE_LAST, GONE_FIRST] = [["Fernway", "Oakline", "?"], [job("?"), job("Fernway"), job("Oakline")]];
  it.each<[string, CollectionName, string, number, string, string, string[], string[]]>([
    ["#/applications", "companies", "Company", 1, "Fernway", "Company not loaded", GONE_LAST, ["Oakline", "Fernway", "?"]],
    ["#/contacts", "companies", "Company", 3, "Fernway", "Company not loaded", GONE_LAST, ["Oakline", "Fernway", "?"]],
    ["#/interviews", "companies", "Application", 2, job("Fernway"), job("Company not loaded"), GONE_FIRST, [...GONE_FIRST].reverse()],
    ["#/interviews", "applications", "Application", 2, job("Fernway"), "Application not loaded", ["(deleted application)", job("Fernway"), job("Oakline")], [job("Oakline"), job("Fernway"), "(deleted application)"]],
  ])("stands behind the others in %s without its %s, sorted either way", async (hash, late, header, place, known, unknown, up, down) => {
    const { answer } = await open(hash, late);
    expect(sorted(header, place)).toEqual([[known, unknown, unknown], [known, unknown, unknown]]);
    await answer();
    expect(sorted(header, place)).toEqual([up, down]);
  });

  it.each([["not loaded"], ["Company not"], ["loaded"]])("is not found by %j", async (query) => {
    const { answer } = await open(`#/search?q=${encodeURIComponent(query)}`, "companies");
    const none = () => [words(".search-results li"), !!screen.queryByText(`No matches for “${query}”.`)];
    expect(none()).toEqual([[], false]);
    await answer();
    expect(none()).toEqual([[], true]);
    for (const page of ["applications", "contacts"]) {
      await go(`#/${page}`);
      fireEvent.change(screen.getByLabelText("Search"), { target: { value: query } });
      expect([page, words(".toolbar .shown")[0]]).toEqual([page, "0 shown"]);
    }
  });
  it.each([["applications"], ["contacts"]])("is not found by its words in the search box of %s", async (page) => {
    await open(`#/${page}`, "companies");
    const type = (text: string) => { fireEvent.change(screen.getByLabelText("Search"), { target: { value: text } }); return words(".toolbar .shown")[0]; };
    // Nothing is found so far, and a company that comes can bring some: "0 shown" would say that there is none.
    expect([type("not loaded"), type("Fernway"), type("")]).toEqual(["", "1 shown", "3 shown"]);
  });
});

describe("the flow of the jobs", () => {
  const button = () => screen.getByRole("button", { name: "Save as picture" });
  const state = () => [words(".flow-late"), button().getAttribute("aria-disabled")];
  beforeEach(() => { canvas(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it("says that it lacks some, and is no picture before it has all", async () => {
    const downloads = createFakeDownloads();
    const { answer } = await open("#/applications?view=flow", "applications", { caps: { downloads: Promise.resolve(downloads) } });
    expect(state()).toEqual([["Not all applications have arrived yet."], "true"]);
    await press("Save as picture");
    expect(downloads.saved).toEqual([]);
    await answer();
    expect(state()).toEqual([[], null]);
  });
  it("says so too where a company that comes can bring some to a search, and not without one", async () => {
    const { answer } = await open("#/applications?view=flow", "companies", { caps: { downloads: Promise.resolve(createFakeDownloads()) } });
    expect(state()).toEqual([[], null]);
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "Fernway" } });
    expect(state()).toEqual([["Not all records have arrived yet."], "true"]);
    await answer();
    expect(state()).toEqual([[], null]);
  });
  it.each(["Applied", "How it started"])("does not say with the start %s that none was applied to without a word on those that lack", async (start) => {
    const { answer } = await open("#/applications?view=flow", "applications", { change: { "applications/Fernway": { statusId: "saved", appliedAt: null, activity: [] }, "applications/Oakline": { statusId: "applied" } } });
    await press(start);
    expect(words("main .empty")).toEqual(["None of these jobs was applied to. Not all applications have arrived yet."]);
    await answer();
    expect([words("main .empty"), document.querySelectorAll(".flow-box").length > 0]).toEqual([[], true]);
  });
  it("says so for good when the storage has failed before", async () => {
    const { around, fail } = failing();
    await open("#/applications?view=flow", "applications", { around, caps: { downloads: Promise.resolve(createFakeDownloads()) } });
    await fail();
    expect(state()).toEqual([["Some applications could not be loaded."], "true"]);
  });
});

describe("the words in place of a name", () => {
  it("are never stored, whatever is changed around them", async () => {
    const { real } = await open("#/applications?view=board", "companies");
    const before = JSON.stringify(real._dump()["companies/Oakline"]);
    fireEvent.change(screen.getAllByLabelText("Move Company not loaded · Data Engineer to")[0], { target: { value: "applied" } });
    await waitFor(() => expect(real._dump()["applications/Oakline"].statusId).toBe("applied"));
    await go("#/applications/Oakline");
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Toronto" } });
    fireEvent.blur(screen.getByLabelText("City"));
    await waitFor(() => expect(real._dump()["applications/Oakline"].city).toBe("Toronto"));
    await go("#/contacts/Noor-Haddad");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Baker" } });
    fireEvent.blur(screen.getByLabelText("Title"));
    await waitFor(() => expect(real._dump()["contacts/Noor-Haddad"].title).toBe("Baker"));
    await go("#/interviews");
    fireEvent.change(screen.getByLabelText("New round application"), { target: { value: "Oakline" } });
    await press("Add round");
    const stored = real._dump();
    expect([Object.keys(stored).filter((path) => path.startsWith("companies/")), JSON.stringify(stored["companies/Oakline"])]).toEqual([["companies/Fernway", "companies/Oakline"], before]);
    expect(stored["applications/Oakline"].companyId).toBe("Oakline");
    expect(JSON.stringify(stored)).not.toMatch(/not loaded/i);
  });

  it("are in no file that is saved and in nothing that is copied", async () => {
    const downloads = createFakeDownloads(), copied: string[] = [];
    vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    await open("#/settings", "companies", { caps: { downloads: Promise.resolve(downloads) } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Download backup (JSON)" }).disabled).toBe(true);
    for (const list of ["applications", "contacts", "interviews"]) {
      fireEvent.change(screen.getByLabelText("Collection to export"), { target: { value: list } });
      await press("Export CSV");
    }
    await go("#/applications/Oakline");
    fireEvent.click(screen.getByRole("tab", { name: "Answers" }));
    await press("Copy Why Oakline");
    expect([downloads.saved.length, copied]).toEqual([3, ["Oakline bakes."]]);
    expect(downloads.saved.map(({ data }) => data).join()).not.toMatch(/not loaded/i);
  });
});

/** Holds each deletion back until the test lets it end. */
function slowDeletes() {
  const ends: ((ok: boolean) => void)[] = [];
  const around = (db: DB) => ({ ...db, doc: (path: string) => {
    const ref = db.doc(path);
    return { ...ref, delete: async () => { if (!(await new Promise<boolean>((end) => { ends.push(end); }))) throw { code: "invalid_argument", message: "" }; await ref.delete(); } };
  } }) as DB;
  return { around, end: (ok = true) => act(async () => { ends.shift()!(ok); await tidy(); }) };
}

describe("a record that this page saw go, before the storage has answered for its list", () => {
  const DELETED = /^This is no longer in the storage, or you may no longer see it, so the change was not saved\./;
  const slot = `Fernway-${DAY.replace(":", "-")}`;

  it("is gone when a change finds it deleted elsewhere, while what has not come yet still is on its way", async () => {
    const { clear, answer } = await open("#/companies/Fernway", "companies");
    await clear("Fernway");
    await fill("HQ", "Toronto");
    expect([screen.getByText(DELETED).isConnected, drawer()]).toEqual([true, ["Company not found", "This company no longer exists."]]);
    await go("#/companies/Oakline");
    expect(drawer()).toEqual(["Company not loaded", "This company has not arrived yet. It shows here as soon as it does."]);
    await go("#/applications");
    const names = () => words("tbody td:first-child").sort();
    expect(names()).toEqual(["?", "Company not loaded", "Company not loaded"]);
    await go("#/applications/Fernway");
    expect([words(".drawer-title"), options("Company")]).toEqual([[job("?")], ["Fernway"]]);
    await answer();
    await go("#/applications");
    expect(names()).toEqual(["?", "?", "Oakline"]);
  });

  it.each<[list: CollectionName, id: string, box: string, called: string, inWords: string]>([
    ["applications", "Fernway", "City", "Application", "application"], ["companies", "Fernway", "HQ", "Company", "company"], ["contacts", "Ben-Cole", "Title", "Contact", "contact"], ["assets", "cv-Fernway", "Name", "Asset", "asset"],
    ["answers", "why-Fernway", "Title", "Answer", "answer"], ["interviews", slot, "Location", "Round", "interview round"], ["prep", "prep-Fernway", "Title", "Prep item", "item"],
  ])("is gone from its drawer in %s when a change finds it deleted elsewhere, while any other that is missing still is on its way", async (list, id, box, called, inWords) => {
    const { clear } = await open(`#/${list}/${id}`, list, { has: [id] });
    const LATE = [`${called} not loaded`, `This ${inWords} has not arrived yet. It shows here as soon as it does.`], GONE = [`${called} not found`, `This ${inWords} no longer exists.`];
    await clear(id);
    await fill(box, "Toronto");
    expect([screen.getByText(DELETED).isConnected, drawer()]).toEqual([true, GONE]);
    await go(`#/${list}/nobody`);
    expect(drawer()).toEqual(LATE);
    await go(`#/${list}/${id}`);
    expect(drawer()).toEqual(GONE);
  });

  it.each<[CollectionName, string, string, string, string]>([
    ["applications", "Fernway", "Delete application", "Application", "application"], ["interviews", slot, "Delete round", "Round", "interview round"], ["prep", "prep-Fernway", "Delete prep item", "Prep item", "item"],
  ])("is gone from %s as soon as its deletion has begun, and there again when that is refused", async (list, id, button, called, inWords) => {
    const { around, end } = slowDeletes();
    const { real, without } = await open(`#/${list}/${id}`, list, { around });
    const title = words(".drawer-title"), GONE = [`${called} not found`, `This ${inWords} no longer exists.`];
    const remove = async () => { await press(button); await press("Delete"); await without(id); };
    await remove();
    expect(drawer()).toEqual(GONE);
    await end(false);
    expect([words(".drawer-title"), !!real._dump()[`${list}/${id}`]]).toEqual([title, true]);
    await go(`#/${list}`);
    expect(document.body.textContent).not.toMatch(/no longer exists|not found|\(deleted/);
    await go(`#/${list}/${id}`);
    await remove();
    expect(drawer()).toEqual(GONE);
    await end();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(real._dump()[`${list}/${id}`]).toBeUndefined();
    await go(`#/${list}/${id}`);
    expect(drawer()).toEqual(GONE);
    await go(`#/${list}/nobody`);
    expect(drawer()[0]).toBe(`${called} not loaded`);
  });

  it("is called deleted by the rounds and the people that name it", async () => {
    const { around, end } = slowDeletes();
    const { without, answer } = await open("#/applications/Oakline", "applications", { around, has: ["Oakline"] });
    await press("Delete application");
    await press("Delete");
    await without("Oakline");
    const LATE = "Application not loaded", GONE = "(deleted application)";
    const look = async () => {
      await go("#/interviews");
      const rounds = words("tbody td:nth-child(2)");
      await go("#/contacts/Noor-Haddad");
      const uses = [words(".drawer-body li:has(button) a"), named("Remove use for ")];
      await go(`#/interviews/Oakline-${DAY.replace(":", "-")}`);
      return [rounds, ...uses, words(".drawer-title a"), words(".drawer-title .muted").slice(1)];
    };
    const before = [[job("Fernway"), GONE, LATE], [GONE, LATE], [`Remove use for ${GONE}`, `Remove use for ${LATE}`], [], [GONE]];
    expect(await look()).toEqual(before);
    await end();
    expect(await look()).toEqual(before);
    await answer();
    expect(await look()).toEqual([[job("Fernway"), GONE, GONE], [GONE, GONE], [`Remove use for ${GONE}`, `Remove use for ${GONE}`], [], [GONE]]);
  });

  it("is there again when the storage sends it after all", async () => {
    const { clear, real, answer } = await open("#/companies/Fernway", "companies");
    await clear("Fernway");
    await fill("HQ", "Toronto");
    expect(drawer()[0]).toBe("Company not found");
    await real.doc("companies/Fernway").set({ ...all.companies.Fernway, hq: "Seoul" });
    await answer();
    expect([words(".drawer-title"), screen.getByLabelText<HTMLInputElement>("HQ").value]).toEqual([["Fernway"], "Seoul"]);
  });
});

describe("a list that has nothing to show", () => {
  /** `soFar`: what stands before the sentence about the list. */
  type Empty = [place: string, hash: string, list: CollectionName, called: string, none: string, tab?: string, soFar?: string];
  const EMPTY: Empty[] = [
    ["Companies", "#/companies", "companies", "companies", "No companies yet. Add one above, or create an application and its company is created for you."],
    ["Applications", "#/applications", "applications", "applications", 'No applications match. Add one with "Add job".'],
    ["Contacts", "#/contacts", "contacts", "contacts", "No contacts yet. Add recruiters, referrers, interviewers and references here."],
    ["Assets", "#/assets", "assets", "assets", "No assets yet. Add a resume version to get started; upload its PDF from the editor."],
    ["Answers", "#/answers", "answers", "answers", "No answers yet. Store the answers, STAR stories and email templates you reuse."],
    ["Interviews", "#/interviews", "interviews", "interviews", "No interview rounds yet. Add one for an open application."],
    ["Prep", "#/prep", "prep", "prep items", "No prep items yet. Track coding problems, system design topics and behavioral stories here."],
    ["the rounds of a job", "#/applications/Oakline", "interviews", "interviews", "No rounds yet. Add the recruiter screen as soon as it's booked.", "Interviews", "No rounds so far. "],
  ];

  it.each(EMPTY)("is not called empty in %s before the storage has said so", async (_, hash, list, called, none, name, soFar = "") => {
    const { clear, answer } = await open(hash, list, { empty: true });
    if (name) await toTab(name);
    const says = () => isThere(`${soFar}The ${called} have not arrived yet.`, none);
    expect(says()).toEqual([true, false]);
    await clear();
    await answer();
    expect(says()).toEqual([false, true]);
  });

  it.each(EMPTY)("reads in %s that it could not be loaded once the storage has failed for good", async (_, hash, list, called, none, name, soFar = "") => {
    const { around, fail } = failing();
    await open(hash, list, { empty: true, around });
    if (name) await toTab(name);
    await fail();
    expect(isThere(`${soFar}The ${called} could not be loaded.`, `${soFar}The ${called} have not arrived yet.`, none, none.split(". ")[0] + ".")).toEqual([true, false, false, false]);
  });

  const COUNTED: [CollectionName][] = [["applications"], ["contacts"], ["answers"], ["prep"]], count = () => words(".toolbar .shown");
  it.each(COUNTED)("is not counted in #/%s before the storage has said how many there are, and a part of it is", async (list) => {
    const { clear, answer } = await open(`#/${list}`, list, { empty: true });
    expect(count()).toEqual([""]);
    await clear();
    await answer();
    expect(count()).toEqual(["0 shown"]);
    cleanup();
    await open(`#/${list}`, list, { has: ["Ben-Cole"] });
    expect(count()).toEqual(["1 shown"]);
    await fill("Search", "zzz");
    expect(count()).toEqual([""]);
  });

  it.each(COUNTED)("is not counted in #/%s after a failure either", async (list) => {
    const { around, fail } = failing();
    await open(`#/${list}`, list, { empty: true, around });
    await fail();
    expect(count()).toEqual([""]);
  });

  it("has columns on the board that say neither zero nor that they are free, until the storage has answered", async () => {
    const { answer } = await open("#/applications?view=board", "applications", { empty: true });
    const heads = () => words(".kanban-head").slice(0, 3), free = () => document.querySelectorAll(".kanban-empty").length;
    expect([heads(), free()]).toEqual([["Saved ", "Preparing ", "Applied "], 0]);
    await answer();
    expect(heads()).toEqual(["Saved 2", "Preparing 0", "Applied 0"]);
    expect(free()).toBe(document.querySelectorAll(".kanban-col").length - 1);
  });

  it("does not make a dash under Follow-up say that nobody is due", async () => {
    const { answer } = await open("#/contacts", "applications", { empty: true });
    const cells = () => Array.from(document.querySelectorAll("tbody td:nth-child(6) > *"), (cell) => [cell.textContent, cell.getAttribute("title")]);
    expect(cells()).toEqual([0, 1, 2].map(() => ["—", "Not all applications have arrived yet."]));
    await answer();
    expect(cells()).toEqual([["Follow up", "Never contacted"], ["—", null], ["Follow up", "Never contacted"]]);
  });

  it("makes the screen-rate of a resume a number so far", async () => {
    const resumeAssetId = "cv-Oakline", change = { "applications/Fernway": { statusId: "screening", appliedAt: "2026-12-01", resumeAssetId }, "applications/Oakline": { statusId: "applied", appliedAt: "2026-12-01" } };
    const { answer } = await open("#/assets/cv-Oakline", "applications", { change });
    const rate = () => words(".drawer-body > p.muted").at(-1);
    expect(rate()).toBe("Screen-rate 100%: 1 of 1 applications using this resume reached Screening so far.");
    await answer();
    expect(rate()).toBe("Screen-rate 50%: 1 of 2 applications using this resume reached Screening.");
  });

  it("says so above the columns of the board, too", async () => {
    const { clear, answer } = await open("#/applications?view=board", "applications", { empty: true });
    const LATE = "The applications have not arrived yet.";
    expect(isThere(LATE)).toEqual([true]);
    await go("#/applications");
    expect(screen.getAllByText(LATE)).toHaveLength(1);
    await go("#/applications?view=board");
    await clear();
    await answer();
    expect([...isThere(LATE), document.querySelectorAll(".kanban-col").length > 0]).toEqual([false, true]);
  });

  it("says so in place of the flow, too, also once the storage has failed for good", async () => {
    const { clear, answer } = await open("#/applications?view=flow", "applications", { empty: true });
    const flow = () => words("main .empty");
    expect(flow()).toEqual(["The applications have not arrived yet."]);
    await clear();
    await answer();
    expect(flow()).toEqual(['No applications match. Add one with "Add job".']);
    cleanup();
    const { around, fail } = failing();
    await open("#/applications?view=flow", "applications", { empty: true, around });
    await fail();
    expect(flow()).toEqual(["The applications could not be loaded."]);
  });

  it("says it above the board only while there is no job at all, and there is another sentence when a filter leaves none", async () => {
    const { clear } = await open("#/applications?view=board", "applications");
    const board = () => [words(".kanban-card strong"), ...isThere("The applications have not arrived yet.", SO_FAR)];
    expect(board()).toEqual([["Fernway"], false, false]);
    await fill("Search", "zzz");
    expect(board()).toEqual([[], false, true]);
    await fill("Search", "");
    // The only one of the copy was deleted elsewhere, and the storage can still have others.
    await clear("Fernway");
    await act(async () => { fireEvent.change(screen.getByLabelText(`Move ${job("Fernway")} to`), { target: { value: "applied" } }); await tidy(); });
    expect(board()).toEqual([[], true, false]);
  });

  it("does not say it above the card of a job that was added here, though the copy had none", async () => {
    await open("#/applications?view=board", "applications", { empty: true });
    await press("Add job");
    for (const [label, value] of [["Role title", "Baker"], ["Company", "Oakline"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await press("Create");
    await go("#/applications?view=board");
    expect([words(".kanban-card strong"), ...isThere("The applications have not arrived yet.")]).toEqual([["Oakline"], false]);
  });

  it("is not called one that has not arrived while its copy has records, also when a filter leaves none of them", async () => {
    await open("#/applications", "applications");
    expect(words("tbody td:nth-child(2)")).toEqual(["Data Engineer"]);
    await fill("Search", "zzz");
    expect(isThere(SO_FAR, "The applications have not arrived yet.")).toEqual([true, false]);
    await go("#/applications/Fernway");
    expect(isThere("The applications have not arrived yet.")).toEqual([false]);
  });

  it("has not arrived when the only one of the copy was deleted elsewhere", async () => {
    const { clear, answer } = await open("#/companies/Fernway", "companies");
    await clear("Fernway");
    await fill("HQ", "Toronto");
    expect([drawer()[0], ...isThere("The companies have not arrived yet.")]).toEqual(["Company not found", true]);
    await answer();
    expect([words("tbody td:first-child"), ...isThere("The companies have not arrived yet.")]).toEqual([["Oakline"], false]);
  });

  describe("in a search", () => {
    const NONE = "No matches for “zzz”.";
    it.each<[CollectionName, string]>([["companies", "Oakline"], ["applications", "Data Engineer"], ["contacts", "Noor Haddad"], ["answers", "Why Oakline"]])("says that there is nothing only when the %s have arrived", async (list, query) => {
      const { answer } = await open("#/search?q=zzz", list, { empty: true });
      expect(isThere(NONE, SO_FAR)).toEqual([false, true]);
      await answer();
      expect(isThere(NONE, SO_FAR)).toEqual([true, false]);
      await go(`#/search?q=${encodeURIComponent(query)}`);
      expect([words(".search-results li a"), ...isThere(SO_FAR)]).toEqual([expect.arrayContaining([query]), false]);
    });
    it.each<[CollectionName, string, string[], string[]]>([
      ["companies", "oakline", ["Oakline", "Data Engineer · Oakline"], []], ["contacts", "noor", ["Noor Haddad · Oakline"], ["Ben-Cole"]], ["answers", "why oak", ["Why Oakline"], []],
    ])("does not say that there is nothing while the copy of the %s has only another one", async (list, query, found, has) => {
      const { real, answer } = await open(`#/search?q=${encodeURIComponent(query)}`, list, { has });
      // Its title has the name of the company, too.
      if (list !== "answers") await act(() => real.doc("answers/why-Oakline").delete());
      const says = () => [words(".search-results li"), ...isThere(`No matches for “${query}”.`, SO_FAR)];
      expect(says()).toEqual([[], false, true]);
      await answer();
      expect(says()).toEqual([found, false, false]);
    });
    it("says so when the only record of a copy was deleted elsewhere", async () => {
      const { clear, answer } = await open("#/companies/Fernway", "companies");
      await clear("Fernway");
      await fill("HQ", "Toronto");
      await go("#/search?q=zzz");
      expect(isThere(NONE, SO_FAR)).toEqual([false, true]);
      await answer();
      expect(isThere(NONE, SO_FAR)).toEqual([true, false]);
    });
    it("does not wait for a list in which it does not look", async () => {
      await open("#/search?q=zzz", "assets", { empty: true });
      expect(isThere(NONE, SO_FAR)).toEqual([true, false]);
    });
    it("waits for a viewer only for what they get", async () => {
      const VIEWER = "No matches for “zzz” in companies and applications.";
      await open("#/search?q=zzz", "contacts", { empty: true, canEdit: false });
      expect(isThere(VIEWER, SO_FAR)).toEqual([true, false]);
      cleanup();
      const { answer } = await open("#/search?q=zzz", "applications", { empty: true, canEdit: false });
      expect(isThere(VIEWER, SO_FAR)).toEqual([false, true]);
      await answer();
      expect(isThere(VIEWER, SO_FAR)).toEqual([true, false]);
    });
    it("says that some records could not be loaded once the storage has failed for good", async () => {
      const { around, fail } = failing();
      await open("#/search?q=zzz", "contacts", { empty: true, around });
      await fail();
      expect(isThere("No matches so far. Some records could not be loaded.", NONE, SO_FAR)).toEqual([true, false, false]);
    });
  });
});

describe("a page or a tab that shows nothing while the browser's own copy holds other records of the list", () => {
  const JOBS = 'No applications match. Add one with "Add job".';
  const rows = () => words("tbody tr[data-row] td:first-child");
  type Looking = [what: string, hash: string, late: CollectionName, has: string[], here: string[], text: string, found: string[], none: string];
  const LOOKING: Looking[] = [
    ["Companies", "#/companies", "companies", [], ["Fernway"], "oakline", ["Oakline"], "No companies match."],
    ["Applications", "#/applications", "applications", [], ["Fernway"], "oakline", ["Oakline"], JOBS],
    ["Contacts", "#/contacts", "contacts", ["Ben-Cole"], ["Ben Cole"], "noor", ["Noor Haddad"], "No contacts match."],
    ["Answers", "#/answers", "answers", [], ["Why Fernway"], "why oak", ["Why Oakline"], "No answers match."],
    ["Prep", "#/prep", "prep", [], ["Fernway loaves"], "oakline", ["Oakline loaves"], "No prep items match."],
    ["Applications, which looks in the names of the companies too,", "#/applications", "companies", [], ["Fernway", "Company not loaded", "Company not loaded"], "oakline", ["Oakline"], JOBS],
    ["Contacts, which looks in the names of the companies too,", "#/contacts", "companies", [], ["Ada Moss", "Ben Cole", "Noor Haddad"], "oakline", ["Noor Haddad"], "No contacts match."],
  ];
  it.each(LOOKING)("does not say in %s that nothing matches before the storage has answered", async (_, hash, late, has, here, text, found, none) => {
    const { answer } = await open(hash, late, { has });
    expect(rows()).toEqual(here);
    await fill("Search", text);
    expect([rows(), ...isThere(SO_FAR, none)]).toEqual([[], true, false]);
    await answer();
    expect([rows(), ...isThere(SO_FAR, none)]).toEqual([found, false, false]);
    await fill("Search", "zzz");
    // Never that there are none: there are, and none of them matches.
    expect([rows(), ...isThere(SO_FAR, none), !!screen.queryByText(/^No .* yet\./)]).toEqual([[], false, true, false]);
  });
  it.each(LOOKING)("says in %s that some could not be loaded once the storage has failed for good", async (_, hash, late, has, _here, text, _found, none) => {
    const { around, fail } = failing();
    await open(hash, late, { has, around });
    await fill("Search", text);
    await fail();
    expect([rows(), ...isThere("No matches so far. Some records could not be loaded.", SO_FAR, none, none.split(". ")[0] + ".")]).toEqual([[], true, false, false, false]);
  });

  it("says the same above the board, and nothing there once the storage has answered", async () => {
    const { answer } = await open("#/applications?view=board", "companies");
    const board = () => [words(".kanban-card strong"), ...isThere(SO_FAR)];
    await fill("Search", "oakline");
    expect(board()).toEqual([[], true]);
    await answer();
    expect(board()).toEqual([["Oakline"], false]);
    await fill("Search", "zzz");
    expect(board()).toEqual([[], false]);
  });

  it("says the same in place of the flow", async () => {
    const { answer } = await open("#/applications?view=flow", "companies");
    const flow = () => [words(".flow-jobs strong"), words("main .empty")];
    await fill("Search", "oakline");
    expect(flow()).toEqual([[], [SO_FAR]]);
    await answer();
    expect(flow()).toEqual([["Oakline"], []]);
    await fill("Search", "zzz");
    expect(flow()).toEqual([[], [JOBS]]);
  });

  it("says it of a filter as well, which waits only for the lists that it looks in", async () => {
    const choose = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
    const due = () => fireEvent.click(screen.getByLabelText("Follow-up due only"));
    const { answer } = await open("#/applications", "applications");
    choose("Filter by status", "applied");
    expect(isThere(SO_FAR, JOBS)).toEqual([true, false]);
    await answer();
    expect(isThere(SO_FAR, JOBS)).toEqual([false, true]);
    cleanup();
    await open("#/applications", "companies");
    choose("Filter by status", "applied");
    expect(isThere(SO_FAR, JOBS)).toEqual([false, true]);
    await go("#/contacts");
    choose("Filter by relationship", "peer");
    expect(isThere(SO_FAR, "No contacts match.")).toEqual([false, true]);
    cleanup();
    // Who is due goes by the jobs that name them.
    const jobs = await open("#/contacts", "applications");
    await fill("Search", "zzz");
    expect(isThere(SO_FAR, "No contacts match.")).toEqual([false, true]);
    await fill("Search", "");
    due();
    expect([rows(), ...isThere(SO_FAR)]).toEqual([[], true]);
    await jobs.answer();
    expect([rows(), ...isThere(SO_FAR)]).toEqual([["Ada Moss", "Noor Haddad"], false]);
  });

  it("does not say of a job that it has no rounds, and shows them as soon as they come", async () => {
    const { clear, answer } = await open("#/applications/Oakline", "interviews");
    const NONE = "No rounds yet. Add the recruiter screen as soon as it's booked.", LATE = "No rounds so far. The interviews have not arrived yet.";
    const rounds = () => [words("[role=tabpanel] li a"), ...isThere(LATE, NONE)];
    await toTab("Interviews");
    expect(rounds()).toEqual([[], true, false]);
    await go("#/applications/Fernway");
    await toTab("Interviews");
    expect(rounds()).toEqual([["Open round"], false, false]);
    await clear(`Tidewater-${DAY.replace(":", "-")}`);
    await answer();
    await go("#/applications/Oakline");
    await toTab("Interviews");
    expect(rounds()).toEqual([["Open round"], false, false]);
    await go("#/applications/Tidewater");
    await toTab("Interviews");
    expect(rounds()).toEqual([[], false, true]);
  });
});

describe("a count of applications before the storage has answered for them", () => {
  /** Sorts the first table by a column, one way and then the other, and gives its names with the cells of that column. */
  const sorted = (header: string) => ["ascending", "descending"].map((direction) => {
    const table = document.querySelector("table")!, head = () => within(table).getByRole("columnheader", { name: new RegExp(`^${header}`) });
    for (let n = 0; n < 2 && head().getAttribute("aria-sort") !== direction; n++) fireEvent.click(within(head()).getByRole("button"));
    const place = [...head().parentElement!.children].indexOf(head()) + 1;
    return Array.from(table.querySelectorAll("tbody tr"), (tr) => [tr.children[0].textContent, tr.children[place - 1].textContent]);
  });
  // The copy has two of three jobs, so a count of its own would put these in another order.
  it.each([
    ["#/companies", "Applications", [["Tidewater", "0"], ["Fernway", "1"], ["Oakline", "1"]], [["Fernway", "1"], ["Oakline", "1"], ["Tidewater", "0"]]],
    ["#/assets", "Used by", [["Fernway resume", "0"], ["Oakline resume", "1"]], [["Oakline resume", "1"], ["Fernway resume", "0"]]],
    ["#/answers", "Used by", [["Why Fernway", "1"], ["Why Oakline", "2"]], [["Why Oakline", "2"], ["Why Fernway", "1"]]],
  ])("is a dash in %s, and sorts as nothing either way", async (hash, header, up, down) => {
    const { answer } = await open(hash, "applications", { has: ["Oakline"] });
    const unknown = up.map(([name]) => [name, "—"]).sort();
    expect(sorted(header)).toEqual([unknown, unknown]);
    await answer();
    expect(sorted(header)).toEqual([up, down]);
  });

  it.each([["#/companies", 3], ["#/assets", 4], ["#/answers", 2]])("says in %s why it is a dash, which else stands for nothing", async (hash, rows) => {
    const { around, fail } = failing(), why = () => words("tbody td [title]:not(.chip)").map((dash, n) => [dash, document.querySelectorAll("tbody td [title]:not(.chip)")[n].getAttribute("title")]);
    const { answer } = await open(hash, "applications", { around });
    expect(why()).toEqual(Array(rows).fill(["—", "Not all applications have arrived yet."]));
    await answer();
    expect(why()).toEqual([]);
    cleanup();
    await open(hash, "applications", { around });
    await fail();
    expect(why()).toEqual(Array(rows).fill(["—", "Some applications could not be loaded."]));
  });
});

describe("the line about a storage that has failed", () => {
  const BROWSE = "Storage is unavailable in this view. You can browse, but changes will not be saved.";
  const OLD = "Storage is unavailable in this view. What you see may be out of date, and changes will not be saved.";
  /** The lines on the page and in the open record, and what is read out of them. */
  const lines = () => [words(".banner"), screen.queryAllByRole("alert").map((el) => el.textContent)];

  it.each<[CollectionName]>([["applications"], ["companies"], ["prep"]])("says on every page and in a record that all may be out of date where the browser kept %s", async (late) => {
    const { around, fail } = failing();
    const { answer } = await open("#/prep", late, { around });
    expect(lines()).toEqual([[], []]);
    await fail();
    expect(lines()).toEqual([[OLD], [OLD]]);
    await go("#/companies/Fernway");
    expect(lines()).toEqual([[OLD, OLD], [OLD]]);
    // The page also gives up a storage that takes too long, and an answer that comes later still counts.
    await answer();
    expect(lines()).toEqual([[BROWSE, BROWSE], [BROWSE]]);
  });
  it("says so to somebody who may only look, too", async () => {
    const { around, fail } = failing();
    await open("#/", "applications", { around, canEdit: false });
    await fail();
    expect(lines()).toEqual([[OLD], [OLD]]);
  });
  it.each([["nothing of the list that did not come was kept", true, false], ["the storage had answered for all before", false, true]])("says only that nothing is saved where %s", async (_when, empty, hears) => {
    const { around, fail } = failing();
    const { answer } = await open("#/companies", "companies", { around, empty });
    if (hears) await answer();
    await fail();
    expect(lines()).toEqual([[BROWSE], [BROWSE]]);
  });
  it.each([["profile/main"], ["settings/main"]] as const)("counts %s where nothing else is old, until the storage answers for it", async (late) => {
    const { around, fail } = failing();
    const { answer } = await open("#/prep", late, { around });
    await fail();
    expect(lines()).toEqual([[OLD], [OLD]]);
    await answer();
    expect(lines()).toEqual([[BROWSE], [BROWSE]]);
  });
  it.each([["profile/main"], ["settings/main"]] as const)("does not count %s where the page shows only the defaults, since nobody had one", async (late) => {
    const { around, fail } = failing();
    await open("#/prep", late, { around, empty: true, meanwhile: fail });
    expect([lines(), words("h1")]).toEqual([[[BROWSE], [BROWSE]], ["Prep"]]);
  });
  // The browser can have kept these from a time when the same person could see them.
  it.each([["contacts"], ["assets"], ["answers"], ["profile/main"]] as const)("does not count %s for somebody who may only look, and does not see that", async (late) => {
    const { around, fail } = failing();
    await open("#/", late, { around, canEdit: false, has: ["Noor-Haddad"] });
    await fail();
    expect(lines()).toEqual([[BROWSE], [BROWSE]]);
  });
  it("counts old settings for somebody who may only look", async () => {
    const { around, fail } = failing();
    await open("#/", "settings/main", { around, canEdit: false });
    await fail();
    expect(lines()).toEqual([[OLD], [OLD]]);
  });
});

describe("a drawer, of which each part asks for its own list", () => {
  const WAITS = "Not all records have arrived yet.", LOST = "Some records could not be loaded.", SLOT = DAY.replace(":", "-");
  /** The headings of what names the open record, each with what stands below it, and the last lines of the drawer besides. */
  const parts = () => Array.from(document.querySelectorAll(".drawer-body h3"), (h3) => [h3.textContent, h3.nextElementSibling?.textContent]).filter(([title]) => /^(Applications|Contacts|Linked applications|Used )/.test(String(title)));
  const last = () => document.querySelector(".drawer-body")?.lastElementChild?.textContent;
  const remove = (name: string) => { const button = screen.getByRole<HTMLButtonElement>("button", { name }); return [button.disabled, button.getAttribute("title")]; };

  it("counts the applications of a company while its contacts are late, and its contacts while the applications are", async () => {
    const contacts = await open("#/companies/Fernway", "contacts");
    expect([parts(), remove("Delete company")]).toEqual([[["Applications (1)", "Data Engineer"], ["Contacts", WAITS]], [true, WAITS]]);
    await contacts.answer();
    expect(parts()).toEqual([["Applications (1)", "Data Engineer"], ["Contacts (1)", "Ben Cole · Reference"]]);
    cleanup();
    const applications = await open("#/companies/Tidewater", "applications");
    expect([parts(), remove("Delete company")]).toEqual([[["Applications", WAITS], ["Contacts (1)", "Ada Moss · Recruiter"]], [true, WAITS]]);
    await applications.answer();
    expect([parts(), remove("Delete company")]).toEqual([[["Applications (0)", "None yet."], ["Contacts (1)", "Ada Moss · Recruiter"]], [true, "Reassign or delete its contacts first"]]);
  });

  // The copy has the round of Fernway, and that of Oakline comes with the answer.
  const SITS = { [`interviews/Fernway-${SLOT}`]: { interviewerContactIds: ["Ada-Moss"] }, [`interviews/Oakline-${SLOT}`]: { interviewerContactIds: ["Ada-Moss", "Noor-Haddad"] } };
  it("says of a contact what the applications know while the interviews are late, and waits for them in its last line", async () => {
    const alone = { "applications/Tidewater": { referrerContactId: undefined } };
    const ben = await open("#/contacts/Ben-Cole", "interviews", { change: { ...SITS, ...alone } });
    const NOT_LINKED = "Not linked to any application yet. Pick this contact as referrer or recruiter on an application.";
    expect([parts(), last(), remove("Delete contact")]).toEqual([[["Linked applications", NOT_LINKED]], "Not all interviews have arrived yet.", [true, WAITS]]);
    await ben.answer();
    expect([parts(), last(), remove("Delete contact")]).toEqual([[["Linked applications", NOT_LINKED]], NOT_LINKED, [false, null]]);
    cleanup();
    const ada = await open("#/contacts/Ada-Moss", "interviews", { change: SITS });
    expect([parts()[0][1], last()]).toEqual([expect.stringContaining(job("Oakline")), "Interviewer on 1 round(s) so far."]);
    await ada.answer();
    expect(last()).toBe("Interviewer on 2 round(s).");
    cleanup();
    const applications = await open("#/contacts/Ben-Cole", "applications", { change: SITS });
    expect([parts(), last()]).toEqual([[["Linked applications", WAITS]], WAITS]);
    await applications.answer();
    expect(last()).toBe(NOT_LINKED);
  });

  it.each<[hash: string, late: CollectionName, title: string, says: string]>([
    ["#/companies/Tidewater", "applications", "Applications", LOST], ["#/companies/Fernway", "contacts", "Contacts", LOST], ["#/contacts/Ben-Cole", "applications", "Linked applications", LOST],
    ["#/assets/cv-Oakline", "applications", "Used by", LOST], ["#/answers/why-Oakline", "applications", "Used in", "Fernway · Data Engineer"],
  ])("says in %s that some records could not be loaded once the storage has failed for good without the %s", async (hash, late, title, says) => {
    const { around, fail } = failing();
    await open(hash, late, { around });
    await fail();
    const others = parts().filter(([name]) => name !== title).map(([, text]) => text);
    expect([Object.fromEntries(parts())[title], others.includes(LOST), document.body.textContent?.includes(WAITS)]).toEqual([says, false, false]);
  });
  it("says of the rounds of a contact that they could not be loaded, or how far their number goes", async () => {
    const { around, fail } = failing();
    await open("#/contacts/Noor-Haddad", "interviews", { change: SITS, around });
    await fail();
    expect(last()).toBe("Some interviews could not be loaded.");
    await go("#/contacts/Ada-Moss");
    expect(last()).toBe("Interviewer on 1 round(s) in what could be loaded.");
  });
});

describe("a contact or an asset that is open while another window deletes it", () => {
  const OPEN: [list: CollectionName, id: string, title: string, box: string, says: string[]][] = [
    ["contacts", "Ben-Cole", "Ben Cole", "Title", ["Contact not found", "This contact no longer exists."]],
    ["assets", "cv-Fernway", "Fernway resume", "Notes", ["Asset not found", "This asset no longer exists."]],
  ];
  it.each(OPEN)("is gone from its drawer in %s as soon as the page hears of it", async (list, id, title, _box, says) => {
    const { real } = await open(`#/${list}/${id}`, "prep");
    expect(words(".drawer-title")).toEqual([title]);
    await act(async () => { await real.doc(`${list}/${id}`).delete(); await tidy(); });
    expect(drawer()).toEqual(says);
  });
  it.each(OPEN)("is gone from its drawer in %s when a change finds that, before the storage has answered and after", async (list, id, title, box, says) => {
    const { clear, answer } = await open(`#/${list}/${id}`, list, { has: [id] });
    await clear(id);
    // Nothing has told the page yet.
    expect(words(".drawer-title")).toEqual([title]);
    await fill(box, "Toronto");
    expect(drawer()).toEqual(says);
    await answer();
    expect(drawer()).toEqual(says);
  });
});

describe("a draft that needs what the browser's own copy lacks", () => {
  const ANSWERS = "Waiting for the ticked answers.", COMPANY = "Waiting for the company.", BANK = "The bank is empty; Claude will only use the job description and your background.";
  const draft = () => screen.getByRole<HTMLButtonElement>("button", { name: "Draft" });
  /** Whether Draft can be pressed, and what stands beside it. */
  const stands = () => [draft().disabled, draft().parentElement?.querySelector("[aria-live]")?.textContent];
  /** The panel in the Answers tab of the job at `hash`, with a question in it. */
  async function openPanel(hash: string, late: CollectionName, options: Parameters<typeof open>[2] = {}) {
    const sample = createFakeSample({ reply: () => "A draft." });
    const page = await open(hash, late, { ...options, caps: { sample: Promise.resolve(sample) } });
    const panel = async () => { await toTab("Answers"); await press("Draft with Claude"); fireEvent.change(screen.getByLabelText("Question to answer"), { target: { value: "Why us?" } }); };
    if (hash.startsWith("#/applications/")) await panel();
    return { ...page, sample, panel };
  }
  const written = () => waitFor(() => expect([screen.getByLabelText<HTMLTextAreaElement>("Draft").value, screen.getByRole<HTMLButtonElement>("button", { name: "Save as new answer" }).disabled]).toEqual(["A draft.", false]));

  it("waits for the ticked answers, without a word that the bank is empty, and works as soon as they are there", async () => {
    const { answer, sample } = await openPanel("#/applications/Oakline", "answers", { empty: true });
    expect([stands(), !!screen.queryByText(BANK), !!screen.queryByText("The answers have not arrived yet.")]).toEqual([[true, ANSWERS], false, true]);
    await press("Draft");
    expect(sample.calls).toEqual([]);
    await answer();
    expect([stands(), !!screen.queryByText("The answers have not arrived yet.")]).toEqual([[false, ""], false]);
    await press("Draft");
    await written();
    expect([sample.calls.length, String(sample.calls[0].input)]).toEqual([1, expect.stringContaining("Oakline bakes.")]);
  });

  it("leaves out a ticked answer that is really gone, as soon as the storage has answered", async () => {
    const { answer, sample } = await openPanel("#/applications/Fernway", "answers");
    expect(stands()).toEqual([true, ANSWERS]);
    await answer();
    expect(stands()).toEqual([false, ""]);
    await press("Draft");
    await written();
    const input = String(sample.calls[0].input);
    expect([input.includes("Fernway bakes."), input.includes("Oakline bakes."), input.match(/--- Source/g)?.length]).toEqual([true, true, 2]);
  });

  it("does not wait for an answer that this page saw go, nor for one that nobody has ticked", async () => {
    const { clear, sample, panel } = await openPanel("#/answers/why-Oakline", "answers", { empty: true, has: ["why-Oakline"] });
    await clear("why-Oakline");
    await fill("Title", "Why bread");
    expect(drawer()[0]).toBe("Answer not found");
    await go("#/applications/Oakline");
    await panel();
    expect([words("[role=tabpanel] li"), stands()]).toEqual([[], [false, ""]]);
    await press("Draft");
    await written();
    expect(sample.calls).toHaveLength(1);
  });

  it("waits for the company, and is then written and stored with its name", async () => {
    const { real, answer, sample } = await openPanel("#/applications/Oakline", "companies");
    expect(stands()).toEqual([true, COMPANY]);
    await press("Draft");
    expect(sample.calls).toEqual([]);
    await answer();
    expect(stands()).toEqual([false, ""]);
    await press("Draft");
    await written();
    expect(String(sample.calls[0].input)).toContain("Data Engineer at Oakline.");
    fireEvent.change(screen.getByLabelText("Question to answer"), { target: { value: "" } });
    await press("Save as new answer");
    const titles = () => Object.values(real._dump()).map(({ title }) => title);
    await waitFor(() => expect(titles()).toContain("Draft for Oakline"));
    expect([titles().includes("Draft for the company"), JSON.stringify([real._dump(), sample.calls]).match(/not loaded/i)]).toEqual([false, null]);
  });

  it("is written for the company once that is really gone", async () => {
    const { answer, sample } = await openPanel("#/applications/Tidewater", "companies");
    expect(stands()).toEqual([true, COMPANY]);
    await answer();
    await press("Draft");
    await written();
    expect(String(sample.calls[0].input)).toContain("Data Engineer at the company.");
  });

  it("is not stored under a name that nobody knows yet when the job has got another company meanwhile", async () => {
    const { real, answer } = await openPanel("#/applications/Fernway", "companies");
    await press("Draft");
    await written();
    await act(async () => { await real.doc("applications/Fernway").set({ ...all.applications.Fernway, companyId: "Oakline" }); });
    const save = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save as new answer" });
    expect([stands(), save().disabled]).toEqual([[true, COMPANY], false]); // its question is the title
    fireEvent.change(screen.getByLabelText("Question to answer"), { target: { value: "" } });
    expect(save().disabled).toBe(true);
    await answer();
    await press("Save as new answer");
    await waitFor(() => expect(Object.values(real._dump()).map(({ title }) => title)).toContain("Draft for Oakline"));
  });

  it.each<[CollectionName, string, string]>([["answers", "The ticked answers could not be loaded.", "The answers could not be loaded."], ["companies", "The company could not be loaded.", ""]])("does not wait for ever: without the %s it says so once the storage has failed for good", async (late, says, inBank) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => { vi.restoreAllMocks(); });
    let ending!: ReturnType<typeof failingDb>;
    await openPanel("#/applications/Oakline", late, { empty: true, around: (db) => (ending = failingDb(db)).db });
    await act(async () => { ending.fail(); await tidy(); });
    expect([stands(), !inBank || !!screen.queryByText(inBank)]).toEqual([[true, says], true]);
  });
});

describe("what a restore has not brought back yet", () => {
  const RUNS = "A restore is running. Not all records are back yet.", LATE = "Application not loaded", GONE = "(deleted application)";
  const COMING = [LATE, "A restore is running. If this application comes back, it shows here."], LOST = ["Application not found", "This application no longer exists."];
  const isJob = (path: string) => path.startsWith("applications/");
  /** Every record of a tracker, as the storage has it. */
  const docsOf = (lists: RecordSets) => Object.fromEntries(Object.entries(lists).flatMap(([list, ones]) => Object.entries(ones).map(([id, body]) => [`${list}/${id}`, body as Record<string, unknown>])));

  /** The app at `hash` with these records. `restore` begins to put a file with all of `all` back, and waits at the first record that
   * `isHeld` until `end` lets it through, with all after it, or has it refused. */
  async function tracker(hash: string, held: object, isHeld = isJob) {
    const real = createFakeDb(), ends: ((ok: boolean) => void)[] = [];
    let isOver = false;
    real._load({ "settings/main": settings, "profile/main": defaultProfile(settings.updatedAt), ...held } as unknown as Record<string, Record<string, unknown>>);
    const db = { ...real, doc: (path: string) => {
      const ref = real.doc(path);
      return { ...ref, set: async (body: Record<string, unknown>) => {
        if (isHeld(path) && !isOver && !(await new Promise<boolean>((end) => { ends.push(end); }))) throw { code: "invalid_argument", message: "" };
        await ref.set(body);
      } };
    } } as unknown as DB;
    window.location.hash = hash;
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    await waitFor(() => expect(screen.queryByText(/^(Loading…|Connecting to storage…)$/)).toBeNull());
    await act(tidy);
    return {
      real,
      restore: async (mode = "Merge into current data") => {
        await go("#/settings");
        const file = new File([JSON.stringify(buildBackup({ settings, profile: defaultProfile(settings.updatedAt), ...all }, settings.updatedAt))], "all.json", { type: "application/json" });
        fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [file] } });
        fireEvent.click(await screen.findByLabelText(mode));
        await press("Restore");
        if (mode === "Replace everything") { fireEvent.change(screen.getByRole("textbox", { name: /REPLACE/ }), { target: { value: "REPLACE" } }); await press("Replace"); }
        await waitFor(() => expect(ends).toHaveLength(1));
      },
      /** Lets only the first one through that waits. */
      next: () => act(async () => { ends.shift()!(true); await tidy(); }),
      end: async (ok = true) => {
        await act(async () => { isOver = true; ends.shift()!(ok); await tidy(); });
        await screen.findByText(ok ? /^Restored \d+ documents/ : /^Restore stopped after/);
      },
    };
  }
  const inDrawer = () => within(screen.getByRole("dialog"));
  /** Whether that button of the open record is held back, and why. */
  const said = (name: string) => { const button = inDrawer().getByRole<HTMLButtonElement>("button", { name }); return [button.disabled, button.getAttribute("title")]; };

  const DRAWERS: [hash: string, button: string, isBack: string, named: string][] = [
    ["#/companies/Fernway", "Delete company", "Applications (1)", "Reassign or delete its applications and contacts first"],
    ["#/contacts/Ada-Moss", "Delete contact", `${job("Oakline")} · recruiter`, "Unlink this contact from applications and interviews first"],
    ["#/assets/cv-Oakline", "Delete asset", `${job("Oakline")} · resume`, "Unlink it from applications first"],
    ["#/answers/why-Oakline", "Delete answer", "Used in 3 applications", "Detach it from applications first"],
  ];
  it.each(DRAWERS)("is not called missing in %s, and %s waits for it", async (hash, button, isBack, named) => {
    const { restore, end } = await tracker("#/", {});
    await restore();
    await go(hash);
    const text = () => screen.getByRole("dialog").textContent;
    expect([said(button), text()?.includes(RUNS), text()?.includes(isBack)]).toEqual([[true, RUNS], true, false]);
    expect(text()).not.toMatch(/None yet|yet\. (Add|Pick)|\(\d\)|Used in \d|Attach it|Not all records have arrived/);
    await end();
    expect([said(button), text()?.includes(RUNS), text()?.includes(isBack)]).toEqual([[true, named], false, true]);
  });

  // Two of the three jobs are back already, so the page could count some for most of these.
  it.each([
    ["#/companies", [["Fernway", "1"], ["Oakline", "1"], ["Tidewater", "1"]]],
    ["#/assets", [["Fernway letter", "0"], ["Fernway resume", "0"], ["Oakline letter", "2"], ["Oakline resume", "1"]]],
    ["#/answers", [["Why Fernway", "1"], ["Why Oakline", "3"]]],
  ])("is counted for no record in %s, over an empty tracker and over one that has them all", async (hash, counts) => {
    const WHY = "A restore is running. Not all applications are back yet.";
    /** The name of each record with its count and why that is a dash. */
    const counted = () => Array.from(document.querySelectorAll("tbody tr"), (tr) => {
      const cell = tr.querySelector('td[style*="right"]')!;
      return [tr.children[0].textContent, cell.textContent, ...Array.from(cell.querySelectorAll("[title]"), (el) => el.getAttribute("title"))];
    }).sort();
    for (const before of [{}, docsOf(all)]) {
      const { restore, end } = await tracker("#/", before, (path) => path === "applications/Tidewater");
      await restore();
      await go(hash);
      expect(counted()).toEqual(counts.map(([name]) => [name, "—", WHY]));
      await end();
      expect(counted()).toEqual(counts);
      cleanup();
    }
  });

  it("is not lost when somebody presses Delete on the company that it is about to name", async () => {
    const { real, restore, end } = await tracker("#/", {}, (path) => path === "applications/Oakline");
    await restore();
    // Another window deletes the one contact there. Only the job names the company then.
    await act(async () => { await real.doc("contacts/Noor-Haddad").delete(); });
    await go("#/companies/Oakline");
    const sentences = words(".drawer-body > p.muted");
    await press("Delete company");
    const isAsked = !!screen.queryByRole("alertdialog");
    if (isAsked) await press("Delete");
    await end();
    await go("#/applications");
    expect([words("tbody td:first-child").sort(), !!real._dump()["companies/Oakline"], isAsked, sentences]).toEqual([["Fernway", "Oakline", "Tidewater"], true, false, [RUNS, RUNS]]);
  });

  it("holds Create back until the companies are there, so that none is saved twice", async () => {
    const { real, restore, end } = await tracker("#/", {}, (path) => path === "companies/Oakline");
    await restore();
    await press("Add job");
    for (const [label, value] of [["Role title", "Baker"], ["Company", "Oakline"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const foot = () => words(".drawer-foot > span");
    expect([said("Create")[0], foot()]).toEqual([true, ["A restore is running. Not all companies are back yet."]]);
    fireEvent.keyDown(screen.getByLabelText("Role title"), { key: "Enter" });
    await end();
    expect([said("Create")[0], foot(), screen.getByLabelText<HTMLInputElement>("Role title").value]).toEqual([false, [""], "Baker"]);
    await press("Create");
    const companies = () => Object.entries(real._dump()).filter(([path]) => path.startsWith("companies/")).map(([, { name }]) => name);
    expect(companies().sort()).toEqual(["Fernway", "Oakline", "Tidewater"]);
  });

  it("holds back what takes an entry out of a list in Settings, since a job of the file can be at that stage", async () => {
    const { real, restore, end } = await tracker("#/", {});
    await restore();
    const button = (name: string) => { const el = screen.getByRole<HTMLButtonElement>("button", { name }); return [el.disabled, el.title]; };
    const stands = () => [button("Delete saved"), button("Delete screening"), button("Reset settings to defaults"), screen.getByLabelText("Group screening").title];
    expect(stands()).toEqual([[true, RUNS], [true, RUNS], [true, RUNS], RUNS]);
    await press("Delete saved");
    await end();
    expect(stands()).toEqual([[true, "In use by existing records or their history; archive it instead"], [false, "Delete"], [false, ""], ""]);
    const { pickLists } = real._dump()["settings/main"] as unknown as typeof settings;
    expect([pickLists.statuses.some(({ id }) => id === "saved"), real._dump()["applications/Fernway"].statusId]).toEqual([true, "saved"]);
  });

  it("holds back an entry also where Delete was pressed before the restore, and its turn comes only then", async () => {
    const { real, restore, next, end } = await tracker("#/settings", {}, (path) => path === "settings/main" || isJob(path));
    fireEvent.change(screen.getByLabelText("Color screening"), { target: { value: "red" } });
    await act(tidy);
    await press("Delete saved");
    await restore();
    await next();
    expect(words(".toast p")).toEqual(['"Saved" was not deleted: a restore is running. Not all records are back yet.']);
    await end();
    expect((real._dump()["settings/main"] as unknown as typeof settings).pickLists.statuses.some(({ id }) => id === "saved")).toBe(true);
  });

  it("is what its own drawer waits for, as the page behind it does", async () => {
    const { restore, end } = await tracker("#/", {});
    await restore();
    await go("#/applications/Oakline");
    expect([drawer(), ...isThere("A restore is running. The applications show here as they come back.")]).toEqual([COMING, true]);
    await go("#/applications/nobody");
    expect(drawer()).toEqual(COMING);
    await end();
    expect(drawer()).toEqual(LOST);
    await go("#/applications/Oakline");
    expect(words(".drawer-title")).toEqual([job("Oakline")]);
  });

  it("stays among the uses of a reference, with nothing to press", async () => {
    const { real, restore, end } = await tracker("#/", {});
    const uses = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label^="Remove use for "]'), (el) => [el.getAttribute("aria-label")!.slice("Remove use for ".length), el.disabled]);
    await restore();
    await go("#/contacts/Noor-Haddad");
    expect(uses()).toEqual([[LATE, true], [LATE, true]]);
    await act(async () => { for (const x of document.querySelectorAll('[aria-label^="Remove use for "]')) fireEvent.click(x); await tidy(); });
    await end();
    expect([uses(), real._dump()["contacts/Noor-Haddad"].reference]).toEqual([[[job("Oakline"), false], [job("Tidewater"), false]], { usedInApplicationIds: ["Oakline", "Tidewater"] }]);
    await press(`Remove use for ${job("Oakline")}`);
    await waitFor(() => expect(real._dump()["contacts/Noor-Haddad"].reference).toEqual({ usedInApplicationIds: ["Tidewater"] }));
  });

  it("is on its way also when this page deleted it before, by mistake", async () => {
    const { restore, end } = await tracker("#/applications/Oakline", docsOf(all));
    await press("Delete application");
    await press("Delete");
    const uses = async () => { await go("#/contacts/Noor-Haddad"); return words(".drawer-body li:has(button) a"); };
    await go("#/applications/Oakline");
    expect([drawer(), await uses()]).toEqual([LOST, [GONE, job("Tidewater")]]);
    await restore();
    await go("#/applications/Oakline");
    expect([drawer(), await uses()]).toEqual([COMING, [LATE, job("Tidewater")]]);
    await end();
    expect(await uses()).toEqual([job("Oakline"), job("Tidewater")]);
  });

  it("is not said of one that this page deletes meanwhile, nor of one that goes because the file lacks it", async () => {
    const more = { ...all.applications.Fernway, id: "Sable-Media" };
    const { restore, end } = await tracker("#/", { ...docsOf(all), "applications/Sable-Media": more }, (path) => path.startsWith("interviews/"));
    await restore("Replace everything");
    await go("#/applications/Oakline");
    await press("Delete application");
    await press("Delete");
    const says = async () => { const both = []; for (const id of ["Oakline", "Sable-Media"]) { await go(`#/applications/${id}`); both.push(drawer()); } await go("#/contacts/Noor-Haddad"); return [...both, words(".drawer-body li:has(button) a")]; };
    const gone = [LOST, LOST, [GONE, job("Tidewater")]];
    expect(await says()).toEqual(gone);
    await end();
    expect(await says()).toEqual(gone);
  });

  it("does not come any more once the restore has stopped", async () => {
    const { restore, end } = await tracker("#/", {});
    await restore();
    await go("#/companies/Tidewater");
    expect(said("Delete company")).toEqual([true, RUNS]);
    await end(false);
    expect([said("Delete company"), inDrawer().getByRole("heading", { name: "Applications (0)" }).nextElementSibling?.textContent]).toEqual([[true, "Reassign or delete its contacts first"], "None yet."]);
    await go("#/applications/Oakline");
    expect(drawer()).toEqual(LOST);
    await go("#/contacts/Noor-Haddad");
    expect(words(".drawer-body li:has(button) a")).toEqual([GONE, GONE]);
    await go("#/assets/cv-Oakline");
    expect(said("Delete asset")).toEqual([false, null]);
  });
});
