import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/App";
import type { FakeDb } from "../../src/capabilities/fakeDb";
import { createCapabilities, DEV_PERSIST_KEY } from "../../src/capabilities/resolve";
import { buildBackup } from "../../src/domain/backup";
import { defaultProfile } from "../../src/domain/defaults";
import { buildAsset, buildCompany } from "../../src/domain/factories";
import type { Application, RecordSets } from "../../src/domain/types";
import { NEW_TRACKER, START } from "../../src/features/dashboard/added";
import { go, media, openAt, pass, press, region, rowsOf } from "../app/openAt";
import { app, now, onDay, person, records, round, settings, step } from "../domain/made";
import { deafDb } from "../store/deafDb";
import { failingDb } from "../store/gatedDb";

const noStart = { ...START }, oneButton = { ...NEW_TRACKER };
afterEach(() => { media(); vi.useRealTimers(); vi.restoreAllMocks(); Object.assign(START, noStart); Object.assign(NEW_TRACKER, oneButton); });
/** The app logs why the storage failed. */
const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => {});

/** These lists cannot be read at all. */
const cut = (...names: string[]) => (real: FakeDb) => ({ ...real, collection: (name: string) => !names.includes(name) ? real.collection(name)
  : { ...real.collection(name), onSnapshot: (_next: unknown, fail: (e: object) => void) => { fail({ code: "permission_denied", message: "" }); return () => {}; } } });
/** These lists are empty in the cache until `answer()`. */
const waiting = (...names: string[]) => { const answers: (() => void)[] = []; return { answer: async () => { answers.splice(0).forEach((fn) => fn()); await pass(0); }, db: (real: FakeDb) => ({ ...real, collection: (name: string) => !names.includes(name) ? real.collection(name)
  : { ...real.collection(name), onSnapshot: (next: (snap: object) => void) => { let off = () => {}; next({ docs: [], docChanges: () => [], metadata: { fromCache: true, hasPendingWrites: false } }); answers.push(() => { off = real.collection(name).onSnapshot(next as never); }); return () => off(); } } }) }; };
const seed = { apps: [app("Fernway", "offer", { appliedAt: "2026-10-01" }), app("Sable Media", "applied", { appliedAt: "2026-10-01" }), app("Oakline", "applied", { appliedDayUnknown: true }), app("Ada")], contacts: [person("Noor Haddad")], assets: [] };
/** The lines of Easy to forget, none where that part is not on the page. */
const forgotten = () => (screen.queryByRole("region", { name: "Easy to forget" }) ? rowsOf("Easy to forget") : []);
const said = () => [rowsOf("Interviews"), rowsOf("People to contact"), forgotten(), !!screen.queryByText(/Nothing planned yet/), !!screen.queryByRole("radio", { name: "By resume" }), rowsOf("Due today")];

it("says so when interviews or people could not be loaded, and concludes nothing from it", async () => {
  quiet(); await openAt(now, { ...seed, db: cut("interviews", "contacts", "assets") });
  expect(said()).toEqual([["The interviews could not be loaded."], ["The people could not be loaded."], [], false, false, ["No task is due today."]]);
});
it("says that they have not arrived yet, and shows the real page as soon as they do", async () => {
  const { db, answer } = waiting("interviews", "contacts", "assets");
  await openAt(now, { ...seed, db }); await pass(60_000);
  expect(said()).toEqual([["The interviews have not arrived yet."], ["The people have not arrived yet."], [], false, false, ["No task is due today."]]);
  expect([screen.queryByRole("alert"), screen.getByRole("button", { name: "Add job" })]).toEqual([null, expect.anything()]);
  await answer();
  expect(said()).toEqual([["No interviews planned."], ["No one to contact."], ["1 not applied yet, nothing plannedAdaShow", "1 in progress, nothing plannedFernwayShow", "1 with no reply for over 30 daysSable MediaShow", "1 applied, day not knownOaklineShow"], true, true, ["Nothing is due today."]]);
});

const NEW = "No applications yet. Add the first job you want to apply to, and this page will show what to do next.";
const start = () => screen.getByText(NEW).parentElement as HTMLElement;
const waitingJobs = () => [{ id: "finds", text: "12 new jobs to look at", href: "#/new" }];

const APPLICATIONS = "The applications have not arrived yet. They show here as soon as they do.";
const COMPANIES = "The companies have not arrived yet. The applications show here as soon as they do.";
it("shows no job before its companies are there, and says so when they could not be loaded", async () => {
  const { db, answer } = waiting("companies");
  await openAt(now, { ...seed, db }); await pass(60_000);
  expect([screen.queryAllByText(COMPANIES).length, screen.queryAllByRole("region").length, screen.queryByRole("alert"), document.querySelector(".main")?.textContent?.includes("?")]).toEqual([1, 0, null, false]);
  await answer();
  expect([screen.queryByText(COMPANIES), rowsOf("Easy to forget")[0]]).toEqual([null, "1 not applied yet, nothing plannedAdaShow"]); cleanup();
  quiet(); await openAt(now, { ...seed, db: cut("companies") });
  expect([screen.queryAllByText("The companies could not be loaded. Reload the page to try again.").length, screen.queryAllByRole("region").length]).toEqual([1, 0]);
});
it("lets Create wait for the companies, so that none is saved twice", async () => {
  const { db, answer } = waiting("companies"), real = await openAt(now, { ...seed, db });
  const create = () => screen.getByRole<HTMLButtonElement>("button", { name: "Create" }), dialog = () => screen.getByRole("dialog").textContent;
  await press("Add job");
  for (const [label, value] of [["Role title", "Analyst"], ["Company", "sable media"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect([create().disabled, dialog()]).toEqual([true, expect.stringContaining("Your companies have not arrived yet.")]);
  await answer();
  expect([create().disabled, dialog()]).toEqual([false, expect.not.stringContaining("have not arrived yet")]);
  await press("Create");
  expect((await real.collection("companies").get()).size).toBe(4);
});

/** Fills in the form for a new job. */
const fill = (company: string) => { for (const [label, value] of [["Role title", "Analyst"], ["Company", company]]) fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const createButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Create" });
const foot = () => createButton().closest("footer")?.textContent;

describe("a list that is only the browser's own copy", () => {
  it("shows the real page at once, and lets only Create wait, because the copy can lack a company", async () => {
    const { companies, contacts, interviews } = records(seed.apps, [round("Ada", "2026-12-28T10:00")], seed.contacts), lists = { companies, contacts, interviews };
    const resume = buildAsset({ kindId: "resume", name: "Data resume" }, "r1", settings.updatedAt);
    let page!: ReturnType<typeof deafDb>;
    const real = await openAt(now, { ...seed, assets: [resume], db: (stored) => {
      page = deafDb(stored, ["companies", "contacts", "interviews", "assets"]);
      for (const [name, list] of Object.entries(lists)) page.copy(name, ...Object.values(list));
      page.copy("assets", resume);
      return page.db;
    } });
    expect(said()).toEqual([[expect.stringContaining("Ada")], ["No one to contact so far."], ["1 in progress, nothing plannedFernwayShow", "1 with no reply for over 30 daysSable MediaShow", "1 applied, day not knownOaklineShow"], true, true, ["Nothing is due today so far."]]);
    // Another device has added this one.
    await real.doc("companies/Clover-Legal").set({ ...buildCompany({ name: "Clover Legal" }, "Clover-Legal", settings.updatedAt) });
    const stored = async () => [(await real.collection("companies").get()).size, (await real.collection("applications").get()).size];
    await press("Add job"); fill("clover legal"); await pass(60_000);
    fireEvent.keyDown(screen.getByLabelText("Role title"), { key: "Enter" }); await pass(0);
    expect([createButton().disabled, foot(), await stored()]).toEqual([true, "Your companies have not arrived yet.Create", [5, 4]]);
    await act(() => page.hear("companies"));
    expect([createButton().disabled, foot(), screen.getByLabelText<HTMLInputElement>("Company").value]).toEqual([false, "Create", "clover legal"]);
    await press("Create");
    expect(await stored()).toEqual([5, 5]);
  });
});

describe("what was added before its list has arrived", () => {
  const apps = [...seed.apps, app("Tidewater", "applied", { appliedAt: "2026-12-20", recruiterContactId: "Noor-Haddad" })];
  /** The page with two interviews at one time and a person to contact that were added here meanwhile. */
  async function added(...days: string[]) {
    let page!: ReturnType<typeof deafDb>;
    const interviews = days.flatMap((day) => [round("Tidewater", `${day}T16:00`), round("Oakline", `${day}T16:00`)]);
    await openAt(now, { ...seed, apps, interviews, db: (real) => {
      page = deafDb(real, ["interviews", "contacts"]); page.copy("interviews"); page.copy("contacts"); return page.db;
    } });
    act(() => { page.copy("interviews", ...interviews); page.copy("contacts", ...seed.contacts); });
    return page;
  }
  const fact = (label: string) => Array.from(document.querySelectorAll(".d-fact"), (el) => [el.textContent, el.getAttribute("href")]).find(([text]) => text?.startsWith(label));

  it("does not make the list a whole one: the sentence stays, and nothing is concluded", async () => {
    const page = await added("2026-12-28");
    expect(said()).toEqual([["The interviews have not arrived yet."], ["The people have not arrived yet."], [], false, true, ["No task is due today."]]);
    expect([region("Interviews"), region("People to contact")].map((part) => part.firstElementChild?.textContent)).toEqual(["Interviews", "People to contact"]);
    expect(fact("People")).toBeUndefined();
    await act(async () => { await page.hear("interviews"); await page.hear("contacts"); });
    expect([rowsOf("Interviews").length, rowsOf("People to contact").length, rowsOf("Easy to forget").length, fact("People")]).toEqual([2, 1, 3, ["People 1 to contact, Noor Haddad first.", null]]);
  });
  it("is still shown where it stands by itself, and a clash opens the page with the interviews, not the list that does not show it", async () => {
    const page = await added("2026-12-25", "2026-12-28");
    expect([rowsOf("Due today").map((text) => text?.includes("16:00")), rowsOf("Interviews")]).toEqual([[true, true], ["The interviews have not arrived yet."]]);
    expect([fact("Interview"), fact("Same time")]).toEqual([[expect.stringContaining("Mon, Dec 28 at 16:00"), expect.stringMatching(/^#\/interviews\/./)], [expect.stringContaining("Oakline and Tidewater"), "#/interviews"]]);
    await act(() => page.hear("interviews"));
    expect(fact("Same time")).toEqual([expect.stringContaining("Oakline and Tidewater"), null]);
  });
});

it("keeps the lines and the facts as they were until no Undo shows when the interviews come meanwhile, but not that they have not, and never calls the day done before", async () => {
  const { db, answer } = waiting("interviews");
  await openAt(now, { ...seed, apps: [...seed.apps, app("Clover Legal", "saved", step("Call", "2026-12-25"))], db });
  const seen = () => { const [interviews, , lines, offer, , today] = said(); return [interviews, lines, offer, today]; };
  const before = [["The interviews have not arrived yet."], [], false, ["Done: Call, Clover LegalUndo"]];
  await press("Done: Call, Clover Legal");
  expect(seen()).toEqual(before);
  await answer();
  expect(seen()).toEqual([["No interviews planned."], ...before.slice(1)]);
  await pass(8300);
  expect(seen()).toEqual([["No interviews planned."], ["2 not applied yet, nothing plannedAda and Clover LegalShow", "1 in progress, nothing plannedFernwayShow", "1 with no reply for over 30 daysSable MediaShow", "1 applied, day not knownOaklineShow"], true, ["Today is done."]]);
});

it("has the lines of later parts below the sentence about the companies, and keeps the focus on the page when they come", async () => {
  START.newJobs = () => [{ id: "finds", text: "12 new jobs to look at", href: "#/new" }];
  const { db, answer } = waiting("companies");
  await openAt(now, { ...seed, db });
  expect([screen.getByText(COMPANIES).className, screen.getByText(COMPANIES).nextElementSibling?.textContent]).toEqual(["boot d-boot", "12 new jobs to look at"]);
  screen.getByRole("link", { name: "12 new jobs to look at" }).focus();
  await answer();
  expect([screen.getByRole("link", { name: "12 new jobs to look at" }).isConnected, document.activeElement?.id]).toEqual([true, "main"]); cleanup();
  quiet(); await openAt(now, { ...seed, db: cut("companies") });
  expect(screen.getByText(/^The companies could not be loaded/).nextElementSibling?.textContent).toBe("12 new jobs to look at");
});

it("waits for no companies where there is no job that needs one", async () => {
  await openAt(now, { db: waiting("companies").db });
  expect([screen.queryByText(COMPANIES), start().tagName]).toEqual([null, "DIV"]);
});

it("does not say that the companies are still to come once the storage has failed, and keeps what was typed", async () => {
  let ending!: ReturnType<typeof failingDb>;
  await openAt(now, { ...seed, db: (real) => waiting("companies").db((ending = failingDb(real)).db as FakeDb) });
  await press("Add job"); fill("Sable Media");
  expect(foot()).toBe("Your companies have not arrived yet.Create");
  quiet(); act(() => { ending.fail(); }); await pass(0);
  expect([createButton().disabled, foot(), screen.getByLabelText<HTMLInputElement>("Role title").value]).toEqual([true, "Create", "Analyst"]);
  expect([screen.queryByText(COMPANIES), screen.queryAllByText("The companies could not be loaded. Reload the page to try again.").length]).toEqual([null, 1]);
});

it("lets the form wait for the companies on the page Applications too", async () => {
  const { db, answer } = waiting("companies");
  await openAt(now, { ...seed, hash: "#/applications", db }); await press("Add job"); fill("Oakline");
  expect([createButton().disabled, foot()]).toEqual([true, "Your companies have not arrived yet.Create"]);
  await go("#/"); await answer(); await press("Add job");
  expect([createButton().disabled, foot()]).toEqual([false, "Create"]);
});

it("says the same of the interviews to somebody who may only look, and nothing about people", async () => {
  const { db, answer } = waiting("interviews", "contacts");
  await openAt(now, { ...seed, canEdit: false, db });
  const seen = () => [rowsOf("Interviews"), screen.queryByRole("region", { name: "People to contact" }), within(document.querySelector(".main") as HTMLElement).queryByText(/people/i)];
  expect(seen()).toEqual([["The interviews have not arrived yet."], null, null]);
  await answer();
  expect(seen()).toEqual([["No interviews planned."], null, null]);
});

it("a new tracker is a sentence and a list of buttons, and Add job opens the form", async () => {
  await openAt(now);
  expect([screen.queryAllByRole("region"), within(start()).getAllByRole("button").map((b) => b.textContent), start().nextElementSibling]).toEqual([[], ["Add job"], null]);
  fireEvent.click(within(start()).getByRole("button", { name: "Add job" }));
  expect(screen.getByRole("dialog").textContent).toMatch(/^Add job/);
});
it("a new tracker takes the buttons and the lines of later parts, in a fixed order", async () => {
  const go = vi.fn();
  NEW_TRACKER.import = () => ({ label: "Bring in my tracker", go: "#/settings" });
  NEW_TRACKER.paste = () => ({ label: "Paste links to jobs", go });
  START.newJobs = waitingJobs;
  await openAt(now);
  expect(Array.from(start().querySelectorAll("button, a")).map((b) => [b.textContent, b.classList.contains("primary")])).toEqual([["Add job", true], ["Paste links to jobs", false], ["Bring in my tracker", false]]);
  fireEvent.click(within(start()).getByRole("button", { name: "Paste links to jobs" }));
  expect([go.mock.calls.length, within(start()).getByRole("link").getAttribute("href"), start().nextElementSibling?.textContent]).toEqual([1, "#/settings", "12 new jobs to look at"]);
});
it("never calls the tracker new when its applications could not be read", async () => {
  quiet(); START.newJobs = waitingJobs;
  for (const db of [() => null, cut("applications")]) {
    await openAt(now, { db });
    expect(screen.getByText("The applications could not be loaded. Reload the page to try again.").nextElementSibling?.textContent).toBe("12 new jobs to look at");
    expect([screen.queryByText(NEW), screen.queryByRole("button", { name: "Add job" }), screen.getAllByRole("alert").length]).toEqual([null, null, 1]);
    cleanup();
  }
});
it("never calls the tracker new before the applications have arrived, nor one new job the whole tracker", async () => {
  const { db, answer } = waiting("applications"), missing = () => screen.getByText("The applications have not arrived yet. They show here as soon as they do.");
  START.newJobs = waitingJobs;
  await openAt(now, { ...seed, db }); await pass(60_000);
  expect([missing().nextElementSibling?.textContent, screen.queryByText(NEW), screen.queryByRole("alert"), screen.getAllByRole("button", { name: "Add job" }).length]).toEqual(["12 new jobs to look at", null, null, 1]);
  await press("Add job");
  for (const [label, value] of [["Role title", "Analyst"], ["Company", "Fernway"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await press("Create"); await go("#/");
  expect([missing().tagName, screen.queryAllByRole("region")]).toEqual(["P", []]);
  await answer();
  expect([rowsOf("Due today"), rowsOf("Easy to forget")[0]]).toEqual([["Nothing is due today."], expect.stringMatching(/^2 not applied yet, nothing planned/)]);
});
it("a viewer sees no buttons, no people and no resumes, and one sentence when there is nothing", async () => {
  const apps = [app("a", "saved", { ...onDay("2026-12-25"), recruiterContactId: "Noor-Haddad" }), app("b", "saved", step("x", "2026-12-20"))];
  await openAt(now, { canEdit: false, apps, contacts: [person("Noor Haddad")] });
  expect(screen.queryAllByRole("button", { name: /Mark applied|Done|Contacted|Add job/ })).toEqual([]);
  expect([screen.queryByText(/to contact/i), screen.queryByRole("radio", { name: "By resume" })]).toEqual([null, null]); cleanup();
  START.newJobs = waitingJobs;
  await openAt(now, { canEdit: false });
  expect(screen.getByText("No applications yet.").nextElementSibling?.textContent).toBe("12 new jobs to look at");
});

/** Only the sentence and what stands below it, without the rest of the shell. */
const onPage = () => [...document.querySelectorAll(".d-page p, .d-page button, .d-page a, .d-page h2")].map((el) => el.textContent);

it("names the first list that is missing, and shows no job before both are there", async () => {
  const { applications, companies } = records([app("Ada")]);
  let page!: ReturnType<typeof deafDb>;
  await openAt(now, { apps: [app("Ada")], db: (real) => {
    page = deafDb(real, ["applications", "companies"]); page.copy("applications"); page.copy("companies"); return page.db;
  } });
  expect(onPage()).toEqual([APPLICATIONS]);
  act(() => page.copy("applications", ...Object.values(applications)));
  expect(onPage()).toEqual([APPLICATIONS]);
  await act(() => page.hear("applications"));
  expect(onPage()).toEqual([COMPANIES]);
  act(() => page.copy("companies", ...Object.values(companies)));
  expect(onPage()).toEqual([COMPANIES]);
  await act(() => page.hear("companies"));
  expect([rowsOf("Easy to forget"), screen.queryByText(COMPANIES)]).toEqual([["1 not applied yet, nothing plannedAdaShow"], null]);
});

it("asks a new tracker for no job once the storage has failed, also while a text stands in the form", async () => {
  let ending!: ReturnType<typeof failingDb>;
  await openAt(now, { db: (real) => (ending = failingDb(real)).db });
  expect(onPage()).toEqual([NEW, "Add job"]);
  fireEvent.click(within(start()).getByRole("button", { name: "Add job" })); fill("Sable Media"); await press("Close");
  quiet(); act(() => { ending.fail(); }); await pass(0);
  // The one in the top bar still opens the form, so that the text can be read.
  expect([onPage(), screen.getAllByRole("button", { name: "Add job" }).length]).toEqual([["No applications yet."], 1]);
});

it("makes the first button that a part gives the main one, and leaves out a part that has none", async () => {
  NEW_TRACKER.add = () => null;
  NEW_TRACKER.import = () => ({ label: "Bring in my tracker", go: "#/settings" });
  await openAt(now);
  expect([onPage(), within(start()).getByRole("link").classList.contains("primary")]).toEqual([[NEW, "Bring in my tracker"], true]);
});

it("keeps the focus on the page when the first job of a new tracker comes from somewhere else", async () => {
  START.newJobs = waitingJobs;
  const real = await openAt(now, { contacts: [person("Noor Haddad")] });
  expect(onPage()).toEqual([NEW, "Add job", "12 new jobs to look at"]);
  const button = within(start()).getByRole("button", { name: "Add job" });
  button.focus();
  const { applications, companies } = records([app("Ada")]);
  await act(async () => {
    await real.doc("companies/Ada").set({ ...companies.Ada });
    await real.doc("applications/Ada").set({ ...applications.Ada });
  });
  expect([button.isConnected, document.activeElement?.id, rowsOf("Easy to forget")]).toEqual([false, "main", ["1 not applied yet, nothing plannedAdaShow"]]);
});

/** What stands in the main part of the window. */
const words = () => document.querySelector(".main")?.textContent ?? "";
const factsText = () => document.querySelector(".d-facts")?.textContent;

describe("a company that the browser's own copy lacks", () => {
  const NOT_LOADED = "Company not loaded";
  const apps = [
    app("Fernway", "saved", step("Call", "2026-12-25")),
    app("Clover Legal", "final", { appliedAt: "2026-12-20", ...step("Send slides", "2026-12-20"), ...onDay("2026-12-28") }),
    app("Oakline", "saved", { ...onDay("2026-12-25"), ...step("Wait for Noor", "2026-12-17", true), recruiterContactId: "Noor-Haddad" }),
  ];
  const { companies } = records(apps);
  /** The page with a copy that holds only Fernway, while the storage has answered for all else. No job is at the person's company,
   * and the storage has none of that id either. */
  async function open(around = (db: DB) => db, ...others: object[]) {
    let page!: ReturnType<typeof deafDb>;
    const real = await openAt(now, { apps, interviews: [round("Clover Legal", "2026-12-28T10:00")], contacts: [person("Noor Haddad", undefined, { companyId: "Tidewater" })], db: (stored) => {
      page = deafDb(stored, ["companies"]); page.copy("companies", companies.Fernway, ...others); return around(page.db);
    } });
    await press("Show: 1 waiting past your date");
    return { real, page };
  }
  /** Each part of the page that names a company of this copy, with what it calls it. */
  const named = () => ["Due today", "Late", "Due next", "Interviews", "People to contact", "Easy to forget"].map((part) => [part, region(part).textContent?.includes(NOT_LOADED)]);
  const everywhere = [["Due today", true], ["Late", true], ["Due next", true], ["Interviews", true], ["People to contact", true], ["Easy to forget", true]];
  /** The buttons that finish a row. */
  const finish = () => screen.queryAllByRole("button", { name: /^(Done|Mark applied|Contacted): / }).map((button) => button.getAttribute("aria-label"));
  const links = () => Array.from(document.querySelectorAll("[data-row]"), (row) => row.querySelector("a")?.getAttribute("href"));

  it("reads \"Company not loaded\" everywhere, with its link and without a button, until the storage has answered", async () => {
    const { real, page } = await open();
    expect([named(), factsText(), words().includes("?")]).toEqual([everywhere, expect.stringContaining(`Interview ${NOT_LOADED}, Mon, Dec 28 at 10:00.`), false]);
    expect(finish()).toEqual(["Done: Call, Fernway"]);
    expect(links()).toEqual(["#/applications/Oakline", "#/applications/Fernway", "#/applications/Clover-Legal", "#/interviews/Clover-Legal-2026-12-28T10-00", "#/applications/Clover-Legal", "#/contacts/Noor-Haddad", "#/applications/Oakline"]);
    // Another device has deleted this one.
    await real.doc("companies/Oakline").delete();
    await act(() => page.hear("companies"));
    expect([words().includes(NOT_LOADED), rowsOf("Late")[0], factsText()]).toEqual([false, expect.stringContaining("Clover Legal"), expect.stringContaining("Interview Clover Legal, Mon")]);
    expect(finish()).toEqual(["Mark applied: Apply before the deadline, ?", "Done: Call, Fernway", "Done: Send slides, Clover Legal", "Contacted: Noor Haddad, ?", "Done: Wait for Noor, ?"]);
  });
  it("reads \"?\" and gets its button once this page saw it go, while the others stay on their way", async () => {
    // Without another one the copy would have none left, and then the page shows no job.
    const { real } = await open((db) => db, buildCompany({ name: "Sable Media" }, "Sable-Media", settings.updatedAt));
    await real.doc("companies/Fernway").delete(); // on another device
    await go("#/companies/Fernway");
    fireEvent.change(screen.getByLabelText("HQ"), { target: { value: "Toronto" } }); fireEvent.blur(screen.getByLabelText("HQ")); await pass(0);
    await go("#/");
    await press("Show: 1 waiting past your date");
    expect([named(), finish()]).toEqual([everywhere, ["Done: Call, ?"]]);
  });
  it("stays so where the storage fails for good", async () => {
    let ending!: ReturnType<typeof failingDb>;
    await open((db) => (ending = failingDb(db)).db);
    quiet(); act(() => { ending.fail(); }); await pass(0);
    expect([named(), factsText()?.includes(NOT_LOADED), words().includes("?"), finish()]).toEqual([everywhere, true, false, []]);
  });
  it("gets its name and its button in its row at once while an Undo shows, and what stands above that waits", async () => {
    const { page } = await open();
    await press("Done: Call, Fernway");
    await act(() => page.hear("companies"));
    expect([rowsOf("Late")[0], finish()[1], factsText()?.includes(NOT_LOADED)]).toEqual([expect.stringContaining("Clover Legal"), "Done: Send slides, Clover Legal", true]);
    await pass(8300);
    expect(words().includes(NOT_LOADED)).toBe(false);
  });
  it("reads so on a job or a person that comes after the page was drawn, too", async () => {
    let page!: ReturnType<typeof deafDb>;
    const lists = ["applications", "contacts", "companies"], noor = person("Noor Haddad", undefined, { companyId: "Tidewater" });
    const real = await openAt(now, { apps, contacts: [noor], db: (stored) => {
      page = deafDb(stored, lists); page.copy("applications", apps[0]); page.copy("contacts"); page.copy("companies", companies.Fernway); return page.db;
    } });
    await act(() => real.doc("companies/Tidewater").set({ ...buildCompany({ name: "Tidewater" }, "Tidewater", settings.updatedAt) }));
    expect([screen.queryByRole("region", { name: "Late" }), rowsOf("People to contact"), words().includes("?")]).toEqual([null, ["The people have not arrived yet."], false]);
    await act(() => page.hear("applications"));
    expect([rowsOf("Late"), words().includes("?"), finish()]).toEqual([[expect.stringContaining(NOT_LOADED)], false, ["Done: Call, Fernway"]]);
    await act(() => page.hear("contacts"));
    expect([rowsOf("People to contact"), words().includes("?"), finish()]).toEqual([[expect.stringContaining(NOT_LOADED)], false, ["Done: Call, Fernway"]]);
    await act(() => page.hear("companies"));
    expect([words().includes(NOT_LOADED), words().includes("?")]).toEqual([false, false]);
    expect(finish()).toEqual(["Mark applied: Apply before the deadline, Oakline", "Done: Call, Fernway", "Done: Send slides, Clover Legal", "Contacted: Noor Haddad, Tidewater"]);
  });
  it("is not said of a job that names no company: none is coming", async () => {
    const { real } = await open();
    await act(() => real.doc("applications/Ada").set({ ...app("Ada", "saved", step("Write", "2026-12-25")), companyId: "" })); await pass(0);
    expect([rowsOf("Due today").filter((text) => text?.includes("?")), finish()]).toEqual([[expect.stringContaining("Write")], expect.arrayContaining(["Done: Write, ?"])]);
  });
});

it("concludes nothing for a job that is not applied either while its interviews are missing", async () => {
  const { db, answer } = waiting("interviews");
  await openAt(now, { apps: [app("Ada")], interviews: [round("Ada", "2026-12-25T10:00")], db });
  expect([forgotten(), rowsOf("Due today")]).toEqual([[], ["No task is due today."]]);
  await answer();
  expect([forgotten(), rowsOf("Due today")]).toEqual([[], [expect.stringContaining("10:00 System design")]]);
});

describe("lists that arrive while an Undo shows", () => {
  const waits = app("Clover Legal", "final", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true), recruiterContactId: "Noor-Haddad" });
  const WAIT = "Wait for a reply, Clover Legal", rounds = [round("Clover Legal", "2026-12-25T16:00"), round("Clover Legal", "2026-12-28T10:00")];
  const LATER = "InterviewsNew interviews are not shown yet.", PEOPLE_LATER = "People to contactNew people are not shown yet.";
  /** All that stands above the line that is pressed here, and that line. */
  const seen = () => [rowsOf("Due today"), factsText(), region("Interviews").textContent, region("People to contact").textContent, forgotten()[0]];
  const come = [[expect.stringContaining("16:00")], expect.stringContaining("Dec 28 at 10:00"), expect.stringMatching(/^Interviews2.*10:00/), expect.stringMatching(/^People to contact1.*Noor Haddad/), expect.anything()];

  it("come once the last one is gone and its 8 seconds are over, also after Undo, but for an interview of today", async () => {
    const { db, answer } = waiting("interviews", "contacts");
    await openAt(now, { apps: [waits], interviews: rounds, contacts: [person("Noor Haddad")], db });
    await press("Show: 1 waiting past your date"); await press(`Done: ${WAIT}`);
    const before = [["No task is due today."], undefined, "InterviewsThe interviews have not arrived yet.", "People to contactThe people have not arrived yet.", "0 waiting past your dateClover LegalHide"];
    expect(seen()).toEqual(before);
    await answer();
    expect(seen()).toEqual([come[0], before[1], LATER, PEOPLE_LATER, before[4]]);
    await pass(5000); await press(`Undo: ${WAIT}`); await pass(7900);
    expect(seen()).toEqual([come[0], before[1], LATER, PEOPLE_LATER, "1 waiting past your dateClover LegalHide"]);
    await pass(400);
    expect(seen()).toEqual(come);
  });
  it.each([["the large task", "Ask, Oakline"], ["a line of Easy to forget", WAIT]])("wait too where the browser's own copy held one of two in each, and the row with the Undo in %s stays where it is when that of today comes", async (_where, name) => {
    const people = [person("Noor Haddad"), person("Ada Moss")];
    let page!: ReturnType<typeof deafDb>;
    await openAt(now, { apps: [waits, app("Oakline", "saved", { ...step("Ask", "2026-12-20"), recruiterContactId: "Ada-Moss" })], interviews: rounds, contacts: people, db: (real) => {
      page = deafDb(real, ["interviews", "contacts"]); page.copy("interviews", rounds[1]); page.copy("contacts", people[0]); return page.db;
    } });
    await press("Show: 1 waiting past your date"); await press(`Done: ${name}`);
    const entries = () => Array.from(document.querySelectorAll(".d-page li"), (li) => li.textContent);
    const before = entries(); expect([rowsOf("Interviews").length, rowsOf("People to contact").length, before.includes(`Done: ${name}Undo`) || before.includes(`Final roundDone: ${name}Undo`)]).toEqual([1, 1, true]);
    await act(async () => { await page.hear("interviews"); await page.hear("contacts"); }); await pass(7000);
    const [nothingDue, ask, ...rest] = before;
    expect([nothingDue, entries()]).toEqual(["Nothing is due today so far.", ["No task is due today.", ask, expect.stringContaining("16:00"), ...rest]]);
    await pass(1300);
    expect([rowsOf("Due today")[0], rowsOf("Interviews").length, rowsOf("People to contact")]).toEqual([expect.stringContaining("16:00"), 2, [expect.stringContaining("Ada Moss"), expect.stringContaining("Noor Haddad")]]);
  });
  it.each([["that the browser's own copy held", [rounds[0]], "16:00", "11:00"], ["that was added here before the list came", [], "The interviews have not arrived yet.", LATER]])("but a round %s shows its new time in Today at once", async (_which, held, list, then) => {
    let page!: ReturnType<typeof deafDb>;
    const moved = { ...rounds[0], scheduledAt: round("Clover Legal", "2026-12-25T11:00").scheduledAt };
    await openAt(now, { apps: [waits], interviews: [moved], db: (real) => { page = deafDb(real, ["interviews"]); page.copy("interviews", ...held); return page.db; } });
    act(() => page.copy("interviews", rounds[0]));
    await press("Show: 1 waiting past your date"); await press(`Done: ${WAIT}`);
    expect([rowsOf("Due today")[0], region("Interviews").textContent]).toEqual([expect.stringContaining("16:00"), expect.stringContaining(list)]);
    await act(() => page.hear("interviews")); expect([rowsOf("Due today"), region("Interviews").textContent]).toEqual([[expect.stringContaining("11:00")], expect.stringContaining(then)]);
  });
  it("wait too where the sentence was that there is nothing in them", async () => {
    const real = await openAt(now, { apps: [waits] });
    await press("Show: 1 waiting past your date"); await press(`Done: ${WAIT}`);
    const before = [["Nothing is due today."], undefined, "InterviewsNo interviews planned.", "People to contactNo one to contact.", "0 waiting past your dateClover LegalHide"];
    expect(seen()).toEqual(before);
    await act(async () => { await real.doc("interviews/iv").set({ ...rounds[1], id: "iv" }); await real.doc("contacts/Noor-Haddad").set({ ...person("Noor Haddad") }); }); await pass(0);
    expect(seen()).toEqual([...before.slice(0, 2), LATER, PEOPLE_LATER, before[4]]);
    await pass(8300);
    expect(seen().slice(2, 4)).toEqual([expect.stringMatching(/^Interviews1.*10:00/), come[3]]);
  });
  it("leave no word that they have not arrived, also when there is nobody in them to contact", async () => {
    const { db, answer } = waiting("interviews", "contacts");
    await openAt(now, { apps: [waits], contacts: [person("Ben Cole")], db });
    await press("Show: 1 waiting past your date"); await press(`Done: ${WAIT}`);
    expect(said().slice(0, 2)).toEqual([["The interviews have not arrived yet."], ["The people have not arrived yet."]]);
    await answer();
    expect([said().slice(0, 2), screen.queryAllByRole("button", { name: `Undo: ${WAIT}` }).length]).toEqual([[["No interviews planned."], ["No one to contact."]], 1]);
  });
});

describe("while a restore runs", () => {
  const RESTORE = "A restore is running. The applications show here as they come back.";
  const file = (lists: RecordSets) => new File([JSON.stringify(buildBackup({ settings, profile: defaultProfile(settings.updatedAt), ...lists }, settings.updatedAt))], "good.json", { type: "application/json" });
  /** The writes of the companies, of the people, of the applications or of the interviews, or the deletions of the applications or of the companies, wait until `release()`.
   * A restore sends each only after the one before it, so this lets one go at a time. */
  function slowWrites(which: "companies" | "contacts" | "applications" | "interviews" | "deletions" | "deletions of companies") {
    const waits: (() => void)[] = [], held = () => new Promise<void>((go) => { waits.push(go); });
    const doc = (real: FakeDb) => (path: string) => {
      const ref = real.doc(path);
      if (which.startsWith("deletions")) return path.startsWith(which === "deletions" ? "applications/" : "companies/") ? { ...ref, delete: async () => { await held(); return ref.delete(); } } : ref;
      return path.startsWith(`${which}/`) ? { ...ref, set: async (body: never) => { await held(); return ref.set(body); } } : ref;
    };
    return { db: (real: FakeDb) => ({ ...real, doc: doc(real) }), release: async () => { waits.splice(0).forEach((go) => go()); await pass(0); } };
  }

  /** The dashboard while the restore of a file with the records `brings` into a tracker with these waits, with what lets it go on. */
  async function restoring(apps: ReturnType<typeof app>[], mode: string, { interviews = [], contacts = [], which = "companies", around = (db) => db, brings = records([app("Tidewater")]) }: { interviews?: ReturnType<typeof round>[]; contacts?: ReturnType<typeof person>[]; which?: Parameters<typeof slowWrites>[0]; around?: (db: DB) => DB; brings?: RecordSets } = {}) {
    START.newJobs = waitingJobs;
    const { db, release } = slowWrites(which);
    await openAt(now, { apps, interviews, contacts, hash: "#/settings", db: (real) => around(db(real)) });
    fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [file(brings)] } }); await pass(100);
    fireEvent.click(screen.getByLabelText(mode)); await press("Restore");
    if (mode === "Replace everything") { fireEvent.change(screen.getByRole("textbox", { name: /REPLACE/ }), { target: { value: "REPLACE" } }); await press("Replace"); }
    await go("#/");
    return release;
  }

  it.each([["with nothing in it that was here before", seed.apps, "Replace everything"], ["into an empty tracker", [], "Merge into current data"]])("%s, says so in place of a new tracker", async (_what, apps, mode) => {
    const release = await restoring(apps, mode);
    expect([onPage(), screen.getByText(RESTORE).className, screen.queryByRole("alert")]).toEqual([[RESTORE, "12 new jobs to look at"], "boot d-boot", null]);
    await release();
    expect([screen.queryByText(RESTORE), forgotten()]).toEqual([null, ["1 not applied yet, nothing plannedTidewaterShow"]]);
  });
  it("shows the applications, the interviews and the people that stay, but does not say that nothing is planned", async () => {
    const release = await restoring([app("Fernway"), app("Oakline", "saved", { recruiterContactId: "Noor-Haddad" })], "Merge into current data", { interviews: [round("Oakline", "2026-12-28T10:00")], contacts: [person("Noor Haddad")] });
    const seen = () => [screen.queryByText(RESTORE), rowsOf("Interviews"), rowsOf("People to contact"), forgotten()];
    const stay = [null, [expect.stringContaining("Oakline")], [expect.stringContaining("Noor Haddad")]];
    expect(seen()).toEqual([...stay, []]);
    await release();
    expect(seen()).toEqual([...stay, [expect.stringMatching(/^2 not applied yet, nothing planned/)]]);
  });
  const old = (company: string) => round(company, "2026-12-20T10:00", { outcome: "passed" });
  it.each([
    ["into an empty tracker", "Merge into current data", [], []],
    ["over a tracker that has an old one", "Merge into current data", [app("Fernway", "offer")], [old("Fernway")]],
    ["over the same jobs with other ones", "Replace everything", [app("Fernway", "offer"), app("Ada")], [old("Fernway"), old("Ada")]],
  ])("says of no job that nothing is planned while the interviews come back one at a time, %s", async (_where, mode, apps, interviews) => {
    const jobs = [app("Clover Legal", "final"), app("Fernway", "offer"), app("Ada"), app("Sable Media", "applied", { appliedAt: "2026-10-01" }), app("Oakline", "applied", { appliedDayUnknown: true }), app("Tidewater")];
    // One for each line that holds a job without an interview, behind one for a job that has nothing to do with them.
    const rounds = [round("Clover Legal", "2026-12-25T16:00"), round("Fernway", "2026-12-28T10:00"), round("Ada", "2026-12-29T10:00"), round("Sable Media", "2026-12-30T10:00"), round("Oakline", "2026-12-31T10:00")];
    const release = await restoring(apps, mode, { interviews, which: "interviews", brings: records(jobs, rounds) });
    /** How many interviews are back, and what the page says of jobs without one. */
    const seen = () => [rowsOf("Interviews").filter((text) => /\d\d:00/.test(text ?? "")).length, document.querySelector(".d-page")?.textContent?.match(/\d+ [a-z ]+, nothing planned|\d+ with no reply|\d+ applied, day not known|Nothing planned yet/g) ?? []];
    const steps = [seen()];
    for (const _ of rounds) { await release(); steps.push(seen()); }
    // Of Tidewater it knows that there is none, but only once the restore is over.
    expect(steps).toEqual([...rounds.map((_, n) => [n, []]), [rounds.length, ["1 not applied yet, nothing planned"]]]);
    expect(forgotten()).toEqual(["1 not applied yet, nothing plannedTidewaterShow"]);
  });
  it("says of the interviews and of the people that they come back, and concludes nothing from it", async () => {
    const release = await restoring([app("Fernway")], "Merge into current data");
    expect([screen.queryByText(RESTORE), ...said()]).toEqual([null, ["A restore still brings the interviews."], ["A restore still brings the people."], [], false, true, ["No task is due today so far."]]);
    await release();
    expect(said()).toEqual([["No interviews planned."], ["No one to contact."], [expect.stringMatching(/^2 not applied yet, nothing planned/)], false, true, ["Nothing is due today."]]);
  });
  it("does not say that none is planned or due where only those of other days or people are there", async () => {
    const release = await restoring([app("Fernway")], "Merge into current data", { interviews: [round("Fernway", "2026-12-20T10:00", { outcome: "passed" })], contacts: [person("Noor Haddad")] });
    const seen = () => ["Interviews", "People to contact", "Due today", "Due next"].map((name) => rowsOf(name)[0]);
    expect(seen()).toEqual(["A restore still brings the interviews.", "A restore still brings the people.", "Nothing is due today so far.", "Nothing is due in the next 7 days so far."]);
    await release();
    expect(seen()).toEqual(["No interviews planned.", "No one to contact.", "Nothing is due today.", "Nothing is due in the next 7 days."]);
  });
  it("says that it runs only for as long as it does, also while an Undo shows", async () => {
    const release = await restoring([app("Fernway", "saved", step("Call", "2026-12-25"))], "Merge into current data");
    const seen = () => ["Interviews", "People to contact", "Due today"].map((name) => rowsOf(name)[0]);
    await press("Done: Call, Fernway");
    expect(seen()).toEqual(["A restore still brings the interviews.", "A restore still brings the people.", "Done: Call, FernwayUndo"]);
    await release();
    expect(seen()).toEqual(["No interviews planned.", "No one to contact.", "Done: Call, FernwayUndo"]);
  });
  it("says of those that it has brought while an Undo shows that they are not shown yet", async () => {
    const rounds = ["2026-12-28T10:00", "2026-12-29T10:00"].map((time) => round("Tidewater", time));
    const release = await restoring([app("Fernway", "saved", step("Call", "2026-12-25"))], "Merge into current data", { which: "interviews", brings: records([app("Tidewater")], rounds) });
    await press("Done: Call, Fernway");
    const says = [rowsOf("Interviews")];
    for (const _ of rounds) { await release(); says.push(rowsOf("Interviews")); }
    expect(says).toEqual([["A restore still brings the interviews."], ["New interviews are not shown yet."], ["New interviews are not shown yet."]]);
    await pass(8300);
    expect(rowsOf("Interviews")).toEqual(rounds.map(() => expect.stringContaining("Tidewater")));
  });
  it("says the same of the people, of whom it brings the second only after that", async () => {
    // Their jobs are there already.
    const jobs = [app("Fernway", "saved", { ...step("Call", "2026-12-25"), recruiterContactId: "Noor-Haddad" }), app("Oakline", "saved", { recruiterContactId: "Ada-Moss" })];
    const release = await restoring(jobs, "Merge into current data", { which: "contacts", brings: records([app("Tidewater")], [], [person("Noor Haddad"), person("Ada Moss")]) });
    await press("Done: Call, Fernway");
    const says = [rowsOf("People to contact")];
    for (let n = 0; n < 2; n++) { await release(); says.push(rowsOf("People to contact")); }
    expect(says).toEqual([["A restore still brings the people."], ["New people are not shown yet."], ["New people are not shown yet."]]);
    await pass(8300);
    expect(rowsOf("People to contact")).toEqual([expect.stringContaining("Ada Moss"), expect.stringContaining("Noor Haddad")]);
  });
  it("counts the stages of the applications that are back as so many so far", async () => {
    const jobs = [app("Ada", "applied"), app("Clover Legal", "offer"), app("Oakline", "rejected"), app("Tidewater")];
    const release = await restoring([app("Fernway")], "Merge into current data", { which: "applications", brings: records(jobs) });
    const note = () => region("Applications by stage").querySelector(".d-stages-note")?.textContent, notes = [note()];
    for (const _ of jobs) { await release(); notes.push(note()); }
    expect(notes).toEqual(["1 open so far.", "2 open so far.", "3 open so far.", "3 open, 1 closed: Rejected (1) so far.", "4 open, 1 closed: Rejected (1)."]);
  });
  it("does not take what was added here for a list that never came", async () => {
    let page!: ReturnType<typeof deafDb>;
    const release = await restoring([app("Fernway")], "Merge into current data", { around: (db) => { page = deafDb(db, ["interviews"]); page.copy("interviews"); return page.db; } });
    act(() => page.copy("interviews", round("Fernway", "2026-12-28T10:00")));
    expect(rowsOf("Interviews")).toEqual(["A restore still brings the interviews."]);
    await release();
    expect(rowsOf("Interviews")).toEqual(["The interviews have not arrived yet."]);
    await act(() => page.hear("interviews"));
    expect(rowsOf("Interviews")).toEqual(["No interviews planned."]);
  });
  it("shows no job while the companies are gone and the jobs from before are not yet", async () => {
    const release = await restoring(seed.apps, "Replace everything", { which: "deletions" });
    expect([onPage(), document.querySelector(".main")?.textContent?.includes("?")]).toEqual([[RESTORE, "12 new jobs to look at"], false]);
    for (const _ of seed.apps) await release();
    expect([screen.queryByText(RESTORE), forgotten()]).toEqual([null, ["1 not applied yet, nothing plannedTidewaterShow"]]);
  });
  it("nor while only some of the companies are gone, because a press could mark the wrong one", async () => {
    const release = await restoring([app("Fernway", "saved", step("Call", "2026-12-25")), app("Oakline", "saved", step("Send slides", "2026-12-25"))], "Replace everything", { which: "deletions of companies" });
    const seen = () => [onPage(), screen.queryAllByRole("button", { name: /^Done: / }).length, document.querySelector(".main")?.textContent?.includes("?")];
    const waits = [[RESTORE, "12 new jobs to look at"], 0, false];
    // Before the first one is gone, each job still has its own.
    expect([screen.queryByText(RESTORE), rowsOf("Due today")]).toEqual([null, [expect.stringContaining("Fernway"), expect.stringContaining("Oakline")]]);
    await release();
    expect(seen()).toEqual(waits);
    await release();
    expect([screen.queryByText(RESTORE), forgotten()]).toEqual([null, ["1 not applied yet, nothing plannedTidewaterShow"]]);
  });
  it("waits for no company where a job names none, and for one that was gone before only until it is over", async () => {
    let db!: DB;
    const release = await restoring([app("Fernway", "saved", step("Call", "2026-12-25"))], "Merge into current data", { around: (own) => (db = own) });
    const add = async (name: string, companyId: string) => { await act(() => db.doc(`applications/${name}`).set({ ...app(name, "saved", step(`Write ${name}`, "2026-12-25")), companyId })); await pass(0); };
    await add("Ada", "");
    expect(rowsOf("Due today").sort()).toEqual([expect.stringMatching(/^Call.*Fernway/), expect.stringMatching(/^Write Ada.*\?/)]);
    await add("Oakline", "gone");
    expect(onPage()[0]).toBe(RESTORE);
    await release();
    expect([screen.queryByText(RESTORE), rowsOf("Due today").length]).toEqual([null, 3]);
  });

  it("no page calls its list empty, and each says so with a word of its own", async () => {
    const release = await restoring(seed.apps, "Replace everything", { interviews: [round("Fernway", "2026-12-28T10:00")], contacts: [person("Noor Haddad")] });
    const back = (what: string) => `A restore is running. The ${what} show here as they come back.`, FOUND = "No matches so far. Not all records have arrived yet.";
    const PAGES: [hash: string, during: string, after: string | null][] = [
      ["#/companies", back("companies"), null], ["#/applications", back("applications"), null], ["#/applications?view=board", back("applications"), null],
      ["#/contacts", back("contacts"), "No contacts yet. Add recruiters, referrers, interviewers and references here."],
      ["#/interviews", back("interviews"), "No interview rounds yet. Add one for an open application."],
      ["#/assets", back("assets"), "No assets yet. Add a resume version to get started; upload its PDF from the editor."],
      ["#/answers", back("answers"), "No answers yet. Store the answers, STAR stories and email templates you reuse."],
      ["#/prep", back("prep items"), "No prep items yet. Track coding problems, system design topics and behavioral stories here."],
      ["#/search?q=noor", FOUND, "No matches for “noor”."],
    ];
    const read = async () => {
      const said: [string, (string | null)[]][] = [];
      for (const [hash] of PAGES) { await go(hash); said.push([hash, [...document.querySelectorAll("#main .table-empty, #main p.empty, #main p.muted")].filter((el) => !el.closest(".kanban")).map((el) => el.textContent)]); }
      return said;
    };
    expect(await read()).toEqual(PAGES.map(([hash, during]) => [hash, [during]]));
    await release();
    expect(await read()).toEqual(PAGES.map(([hash, , after]) => [hash, after === null ? [] : [after]]));
  });
  it("neither do the rounds of a job, nor a search that leaves none of what is there", async () => {
    const release = await restoring([app("Fernway")], "Merge into current data");
    const NONE = "No rounds yet. Add the recruiter screen as soon as it's booked.", COMING = "No rounds so far. A restore is running. The interviews show here as they come back.";
    const rounds = async () => { await go("#/applications/Fernway"); fireEvent.click(screen.getByRole("tab", { name: "Interviews" })); return [COMING, NONE].map((text) => !!screen.queryByText(text)); };
    const search = async () => { await go("#/companies"); fireEvent.change(screen.getByLabelText("Search"), { target: { value: "zzz" } }); return document.querySelector(".table-empty")?.textContent; };
    expect([await rounds(), await search()]).toEqual([[true, false], "No matches so far. Not all records have arrived yet."]);
    await release();
    expect([await rounds(), await search()]).toEqual([[false, true], "No companies match."]);
  });
});

describe("a list of which the browser's own copy holds only a part", () => {
  const has = (...parts: string[]) => expect.stringMatching(new RegExp(parts.join(".*")));
  /** The page with these copies, while the storage has not answered for their lists. `fail` ends the storage for good. */
  async function part(copies: Record<string, object[]>, seeded: Parameters<typeof openAt>[1]) {
    let page!: ReturnType<typeof deafDb>, ending!: ReturnType<typeof failingDb>;
    await openAt(now, { ...seeded, db: (real) => {
      page = deafDb(real, Object.keys(copies));
      for (const [list, held] of Object.entries(copies)) page.copy(list, ...held);
      return (ending = failingDb(page.db)).db;
    } });
    return {
      hear: (...lists: string[]) => act(async () => { for (const list of lists) await page.hear(list); }),
      fail: async () => { quiet(); act(() => { ending.fail(); }); await pass(0); },
    };
  }
  const FRESH = "1 not applied yet, nothing plannedOaklineShow", PLANNED = "1 in progress, nothing plannedFernwayShow";
  const past = round("Fernway", "2026-12-20T10:00", { outcome: "passed" }), ben = person("Ben Cole");
  /** The copy has an interview that is over and a person who is not due. The storage has these besides. */
  const other = (interviews: ReturnType<typeof round>[] = [], contacts: ReturnType<typeof person>[] = []) => part({ interviews: [past], contacts: [ben] }, {
    apps: [app("Fernway", "offer", { appliedAt: "2026-12-01" }), app("Oakline", "saved", { recruiterContactId: "Noor-Haddad" }), app("Sable Media", "applied", { appliedAt: "2026-10-01" }), app("Tidewater", "applied", { appliedDayUnknown: true })],
    interviews: [past, ...interviews], contacts: [ben, ...contacts],
  });
  const LINES = [FRESH, PLANNED, "1 with no reply for over 30 daysSable MediaShow", "1 applied, day not knownTidewaterShow"];
  const soFar = [["No interviews planned so far."], ["No one to contact so far."], LINES, true, true, ["Nothing is due today so far."]];

  it("does not let the page deny an interview or a person that only the storage has", async () => {
    const { hear } = await other([round("Oakline", "2026-12-25T16:00")], [person("Noor Haddad")]);
    expect(said()).toEqual(soFar);
    await hear("interviews");
    expect(said()).toEqual([[has("Oakline", "16:00")], soFar[1], LINES.slice(1), true, true, [has("16:00 System design", "Oakline")]]);
    await hear("contacts");
    expect(rowsOf("People to contact")).toEqual([has("Noor Haddad")]);
  });
  it("changes only the end of those sentences when the storage has no more either", async () => {
    const { hear } = await other();
    expect(said()).toEqual(soFar);
    await hear("interviews", "contacts");
    expect(said()).toEqual([["No interviews planned."], ["No one to contact."], LINES, true, true, ["Nothing is due today."]]);
  });
  it("does not let it deny them either where only their job is missing, because neither shows without it", async () => {
    const fernway = app("Fernway"), seeded = { apps: [fernway, app("Oakline", "saved", { recruiterContactId: "Noor-Haddad" })], interviews: [round("Oakline", "2026-12-25T16:00")], contacts: [person("Noor Haddad")] };
    const seen = () => [rowsOf("Interviews"), rowsOf("People to contact"), rowsOf("Due today")];
    const { hear } = await part({ applications: [fernway] }, seeded);
    expect(seen()).toEqual([["No interviews planned so far."], ["No one to contact so far."], ["Nothing is due today so far."]]);
    await hear("applications");
    expect(seen()).toEqual([[has("Oakline")], [has("Noor Haddad")], [has("16:00 System design", "Oakline")]]); cleanup();
    const { fail } = await part({ applications: [fernway] }, seeded);
    await fail();
    // Their own lists are the latest ones.
    expect(seen()).toEqual([["No interviews planned in what could be loaded."], ["No one to contact in what could be loaded."], ["Nothing is due today in what could be loaded."]]);
  });
  it("is said not to be the latest once the storage has failed, and nothing is concluded from what it lacks", async () => {
    const { fail } = await other([round("Oakline", "2026-12-25T16:00")], [person("Noor Haddad")]);
    await fail(); await pass(60_000);
    expect(said()).toEqual([["The latest interviews could not be loaded."], ["The latest contacts could not be loaded."], [], false, true, ["Nothing is due today in what could be loaded."]]);
  });
  it("is the latest where the storage fails only after its answer, so that the page goes on as sure as before", async () => {
    const { hear, fail } = await other();
    await hear("applications", "interviews", "contacts");
    const before = [said(), forgotten()];
    expect(before[0]).toEqual([["No interviews planned."], ["No one to contact."], expect.arrayContaining([PLANNED]), true, true, ["Nothing is due today."]]);
    await fail();
    expect([said(), forgotten()]).toEqual(before);
  });
  it("is still shown after a failure, with a clash that leads to it, and with the lines and the people that it does have", async () => {
    const monday = ["Fernway", "Oakline"].map((company) => round(company, "2026-12-28T10:00")), noor = person("Noor Haddad");
    const waits = app("Clover Legal", "final", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true), recruiterContactId: "Noor-Haddad" });
    const { fail } = await part({ interviews: [round("Fernway", "2026-12-20T10:00"), ...monday], contacts: [noor] }, { apps: [app("Fernway", "final"), app("Oakline", "final"), app("Ada"), waits], interviews: monday, contacts: [noor] });
    const seen = () => [rowsOf("Interviews"), rowsOf("People to contact").length, factsText(), [...document.querySelectorAll(".d-fact")].map((el) => el.getAttribute("href"))];
    const before = seen();
    expect([before[0], before[3], forgotten()]).toEqual([[has("Fernway"), has("Oakline")], [has("^#/interviews/"), null, null], ["1 not applied yet, nothing plannedAdaShow", "1 past interview with no resultFernwayShow", "1 waiting past your dateClover LegalShow"]]);
    await fail();
    expect([seen(), forgotten()]).toEqual([before, ["1 past interview with no resultFernwayShow", "1 waiting past your dateClover LegalShow"]]);
  });
  it("keeps the lines after a failure for as long as an Undo shows, so that no row with one moves", async () => {
    const waits = app("Clover Legal", "final", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true) });
    const { fail } = await part({ interviews: [past] }, { apps: [app("Fernway", "offer"), app("Ada"), waits], interviews: [past] });
    await press("Show: 1 waiting past your date"); await press("Done: Wait for a reply, Clover Legal");
    const before = [forgotten(), factsText()];
    expect(before).toEqual([["1 not applied yet, nothing plannedAdaShow", PLANNED, "0 waiting past your dateClover LegalHide", has("Done: Wait for a reply")], has("Fernway", "Nothing planned yet")]);
    await fail();
    expect([forgotten().slice(0, 3), factsText()]).toEqual([before[0]?.slice(0, 3), before[1]]);
    await pass(8300);
    expect([forgotten(), factsText()]).toEqual([[], undefined]);
  });

  const ada = app("Ada"), early = app("Ben", "saved", onDay("2026-12-19")), today = app("Oakline", "saved", step("Call", "2026-12-25")), next = app("Tidewater", "saved", step("Write", "2026-12-28"));
  const TODAY = "Nothing is due today", NEXT = "Nothing is due in the next 7 days", ELSE = "Nothing else is due in the next 7 days";
  /** The jobs of the copy, the parts of the page that have nothing, and what each says there without the end of the sentence. */
  const DUE: [what: string, held: Application[], said: Record<string, string>][] = [
    ["Today and Due next", [ada], { "Due today": TODAY, "Due next": NEXT }],
    ["Due next beside a large task from there", [app("Ada", "saved", step("Prepare", "2026-12-29"))], { "Due today": TODAY, "Due next": ELSE }],
    ["Late beside a large task from there", [app("Ada", "saved", step("Prepare", "2026-12-20")), early], { "Due today": TODAY, "Late": "Nothing else is late", "Due next": NEXT }],
    ["Late beside passed deadlines", [ada, early], { "Due today": TODAY, "Late": "Nothing is late", "Due next": NEXT }],
  ];
  /** The first entry of each of these parts. */
  const firsts = (parts: Record<string, string>) => Object.fromEntries(Object.keys(parts).map((name) => [name, rowsOf(name)[0]]));
  const ending = (parts: Record<string, string>, end: string) => Object.fromEntries(Object.entries(parts).map(([name, words]) => [name, `${words}${end}`]));
  it.each(DUE)("does not say for sure that no job is due before the applications have arrived: %s", async (_what, held, words) => {
    const { hear } = await part({ applications: held }, { apps: held });
    expect(firsts(words)).toEqual(ending(words, " so far."));
    await hear("applications");
    expect(firsts(words)).toEqual(ending(words, ".")); cleanup();
    const { fail } = await part({ applications: held }, { apps: [...held, today, next] });
    expect(firsts(words)).toEqual(ending(words, " so far."));
    await fail();
    expect(firsts(words)).toEqual(ending(words, " in what could be loaded.")); cleanup();
    const late = await part({ applications: held }, { apps: [...held, today, next] });
    await late.hear("applications");
    expect([rowsOf("Due today")[0], rowsOf("Due next")[0]]).toEqual([has("Call", "Oakline"), has("Write", "Tidewater")]);
  });
  it("lets what is said of the tasks alone wait for the applications alone", async () => {
    const seeded = { apps: [ada, today], interviews: [round("Ada", "2026-12-25T16:00")] };
    const { hear } = await part({ applications: [ada], interviews: [] }, seeded);
    expect(rowsOf("Due today")).toEqual(["No task is due today so far."]);
    await hear("applications");
    expect(rowsOf("Due today")).toEqual([has("Call", "Oakline")]); cleanup();
    const { fail } = await part({ applications: [ada], interviews: [] }, seeded);
    await fail();
    expect(rowsOf("Due today")).toEqual(["No task is due today in what could be loaded."]); cleanup();
    const tasks = await part({ applications: [ada], interviews: [] }, { ...seeded, apps: [ada] });
    await tasks.hear("applications");
    expect([rowsOf("Due today"), rowsOf("Due next")]).toEqual([["No task is due today."], ["Nothing is due in the next 7 days."]]);
  });
  it("still lets the page call the day done", async () => {
    await part({ applications: [ada, today] }, { apps: [ada, today, next] });
    await press("Done: Call, Oakline"); await pass(8300);
    expect([rowsOf("Due today"), rowsOf("Due next")]).toEqual([["Today is done."], ["Nothing is due in the next 7 days so far."]]);
  });
});

describe("a tracker is new only when the storage says so", () => {
  const two = [app("Ada"), app("Fernway")], { Ada } = records(two).applications;
  /** The copy holds the first of two jobs, and the storage has not answered. */
  async function oneOfTwo(seeded: { canEdit?: boolean; hash?: string }, around = (db: DB) => db) {
    let page!: ReturnType<typeof deafDb>;
    await openAt(now, { apps: two, ...seeded, db: (real) => { page = deafDb(real, ["applications"]); page.copy("applications", Ada); return around(page.db); } });
    return page;
  }

  it("not when the last job of an old copy is deleted", async () => {
    const page = await oneOfTwo({ hash: "#/applications/Ada" });
    await press("Delete application"); await press("Delete"); await go("#/");
    expect(onPage()).toEqual([APPLICATIONS]);
    await act(() => page.hear("applications"));
    expect(forgotten()).toEqual(["1 not applied yet, nothing plannedFernwayShow"]); cleanup();
    let ending!: ReturnType<typeof failingDb>;
    await oneOfTwo({ hash: "#/applications/Ada" }, (db) => (ending = failingDb(db)).db);
    await press("Delete application"); await press("Delete"); await go("#/");
    quiet(); act(() => { ending.fail(); }); await pass(0);
    expect(onPage()).toEqual(["The applications could not be loaded. Reload the page to try again."]);
  });
  it("nor for somebody who may only look, when it goes from the copy", async () => {
    const page = await oneOfTwo({ canEdit: false });
    expect(onPage()).toContain("Easy to forget");
    act(() => page.copy("applications"));
    expect(onPage()).toEqual([APPLICATIONS]);
  });
  it("and the preview without a storage of its own still opens as one", async () => {
    localStorage.removeItem(DEV_PERSIST_KEY); window.location.hash = "#/";
    render(<App capabilities={createCapabilities()} />);
    expect((await screen.findByText(NEW)).parentElement?.textContent).toBe(`${NEW}Add job`);
    cleanup(); localStorage.removeItem(DEV_PERSIST_KEY);
  });
  it("and one that has only a company and an interview of a deleted job is one", async () => {
    const real = await openAt(now, { interviews: [round("Oakline", "2026-12-28T10:00")] });
    await act(() => real.doc("companies/Oakline").set({ ...buildCompany({ name: "Oakline" }, "Oakline", settings.updatedAt) })); await pass(0);
    expect([onPage(), document.querySelector(".d-page")?.textContent, screen.queryAllByRole("region")]).toEqual([[NEW, "Add job"], `${NEW}Add job`, []]);
  });
});

describe("a list whose own copy lost its last record here", () => {
  const apps = [app("Fernway"), app("Oakline", "saved", { recruiterContactId: "Noor-Haddad" })], { companies } = records([app("Sable Media")]);
  const iv = round("Fernway", "2026-12-20T10:00"), other = round("Oakline", "2026-12-28T10:00"), ben = person("Ben Cole");
  it.each<[string, string, string, object, string, string]>([
    ["interviews", `#/interviews/${iv.id}`, "Delete round", iv, "Interviews", "The interviews have not arrived yet."],
    ["contacts", "#/contacts/Ben-Cole", "Delete contact", ben, "People to contact", "The people have not arrived yet."],
  ])("is not called empty: %s", async (list, hash, button, held, part, sentence) => {
    let page!: ReturnType<typeof deafDb>;
    await openAt(now, { apps, interviews: [iv, other], contacts: [ben, person("Noor Haddad")], hash, db: (real) => { page = deafDb(real, [list]); page.copy(list, held); return page.db; } });
    await press(button); await press("Delete"); await go("#/");
    expect([rowsOf(part), rowsOf("Due today")]).toEqual([[sentence], [list === "interviews" ? "No task is due today." : "Nothing is due today."]]);
    await act(() => page.hear(list));
    expect(rowsOf(part)).toEqual([expect.stringContaining(list === "interviews" ? "Oakline" : "Noor Haddad")]);
  });
  it("says of the people who come while an Undo shows that they are not shown yet", async () => {
    let page!: ReturnType<typeof deafDb>;
    const people = [person("Noor Haddad"), ben];
    await openAt(now, { apps: [...apps, app("Clover Legal", "saved", step("Call", "2026-12-25"))], contacts: people, hash: "#/contacts/Ben-Cole", db: (real) => { page = deafDb(real, ["contacts"]); page.copy("contacts", ben); return page.db; } });
    await press("Delete contact"); await press("Delete"); await go("#/");
    await press("Done: Call, Clover Legal");
    expect(rowsOf("People to contact")).toEqual(["The people have not arrived yet."]);
    await act(() => page.hear("contacts"));
    expect(rowsOf("People to contact")).toEqual(["New people are not shown yet."]);
    await pass(8300);
    expect(rowsOf("People to contact")).toEqual([expect.stringContaining("Noor Haddad")]);
  });
  it("shows no job when that was the only company", async () => {
    let page!: ReturnType<typeof deafDb>;
    await openAt(now, { apps, hash: "#/companies/Sable-Media", db: (real) => {
      void real.doc("companies/Sable-Media").set({ ...companies["Sable-Media"] });
      page = deafDb(real, ["companies"]); page.copy("companies", companies["Sable-Media"]); return page.db;
    } });
    await press("Delete company"); await press("Delete"); await go("#/");
    expect([onPage(), document.querySelector(".main")?.textContent?.includes("?")]).toEqual([[COMPANIES], false]);
    await act(() => page.hear("companies"));
    expect(forgotten()).toEqual([expect.stringMatching(/^2 not applied yet, nothing planned/)]);
  });
});

it("shows the people and what waits past its date when only the interviews are missing", async () => {
  const waits = app("Clover Legal", "final", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true), recruiterContactId: "Noor-Haddad" });
  await openAt(now, { apps: [waits], contacts: [person("Noor Haddad")], db: waiting("interviews").db });
  expect([rowsOf("Interviews"), rowsOf("People to contact"), factsText(), forgotten()])
    .toEqual([["The interviews have not arrived yet."], [expect.stringMatching(/^Noor Haddad.*Contacted$/)], "People 1 to contact, Noor Haddad first.", ["1 waiting past your dateClover LegalShow"]]);
});

it("has each sentence in the frame of the list, and the buttons of a new tracker in a row of their own", async () => {
  const around = (el: Element | null) => { const names = []; for (let at = el?.parentElement; at && at.id !== "main"; at = at.parentElement) names.push(at.className); return names; };
  await openAt(now);
  expect([around(screen.getByText(NEW)), around(within(start()).getByRole("button", { name: "Add job" }))]).toEqual([["d-start", "d-list", "d-page"], ["d-start-buttons", "d-start", "d-list", "d-page"]]); cleanup();
  await openAt(now, { canEdit: false });
  expect([around(screen.getByText("No applications yet.")), screen.getByText("No applications yet.").className]).toEqual([["d-list", "d-page"], "boot d-boot"]); cleanup();
  for (const [list, sentence] of [["applications", APPLICATIONS], ["companies", COMPANIES]]) {
    await openAt(now, { ...seed, db: waiting(list).db });
    expect(around(screen.getByText(sentence))).toEqual(["d-list", "d-page"]); cleanup();
  }
});
