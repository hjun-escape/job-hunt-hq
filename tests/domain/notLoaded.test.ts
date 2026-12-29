import { describe, expect, it } from "vitest";
import { appLabel, appLabelOf, appSortKey, companyLabel, isOnItsWay, latestMissing, missingList, missingRecord, noMatchesYet, notAllHere, soFar, stillBrings, withNotLoaded, withOnItsWay } from "../../src/domain/notLoaded";
import { COLLECTIONS, type CollectionName, type RecordSets } from "../../src/domain/types";
import { emptyState } from "../../src/store/store";
import { app, records } from "./made";

const { companies } = records([app("Fernway"), app("Oakline")]);
const NAME = "Company not loaded";

describe("withNotLoaded", () => {
  it("gives the very same records when none is missing", () => {
    expect(withNotLoaded(companies, ["Fernway", "Oakline", "Fernway"], NAME)).toBe(companies);
    expect(withNotLoaded(companies, [], NAME)).toBe(companies);
  });
  it("gives each missing one a stand-in with that name, and leaves the records as they were", () => {
    const before = structuredClone(companies);
    const all = withNotLoaded(companies, new Set(["Clover-Legal", "Fernway", "Noru-Bank"]), NAME);
    expect(Object.keys(all).sort()).toEqual(["Clover-Legal", "Fernway", "Noru-Bank", "Oakline"]);
    expect([all.Fernway, all["Clover-Legal"], all["Noru-Bank"]]).toEqual([companies.Fernway, { id: "Clover-Legal", name: NAME }, { id: "Noru-Bank", name: NAME }]);
    expect(all.Fernway).toBe(companies.Fernway);
    expect(companies).toEqual(before);
  });
  it("takes an id for missing that every object has something under", () => {
    expect(withNotLoaded(companies, ["constructor"], NAME).constructor).toEqual({ id: "constructor", name: NAME });
  });
});

/** The lists as the page has them while the storage has answered for all but `late`. Fernway's records are there, and an id that
 * every object has something under is none. */
const page = (...late: CollectionName[]) => ({
  ...(records([app("Fernway"), app("Oakline")]) as RecordSets), gone: emptyState().gone, restoring: false,
  fromServer: Object.fromEntries(COLLECTIONS.map((list) => [list, !late.includes(list)])) as Record<CollectionName, boolean>,
});
/** The same on a page that saw Clover Legal go, and Fernway, which has come back since. */
const sawGo = (...late: CollectionName[]) => {
  const ids = new Set(["Clover-Legal", "Fernway"]);
  return { ...page(...late), gone: { ...emptyState().gone, companies: ids, applications: ids } };
};

describe("isOnItsWay", () => {
  it.each<[string, string | undefined, boolean, boolean]>([["one that is there", "Fernway", false, false], ["one that is missing", "Tidewater", true, false], ["no id", "", false, false], ["none at all", undefined, false, false], ["an id that every object has something under", "constructor", true, false]])("says it of %s only as long as the storage has not answered", (_, id, before, after) => {
    expect([isOnItsWay(page("companies"), "companies", id), isOnItsWay(page(), "companies", id)]).toEqual([before, after]);
    // Another list that is late says nothing about this one.
    expect(isOnItsWay(page("contacts"), "companies", id)).toBe(after);
  });
  it("does not say it of one that the page saw go, but of every other that is missing", () => {
    const state = sawGo("companies", "applications", "contacts");
    expect(["Clover-Legal", "Fernway", "Tidewater"].map((id) => isOnItsWay(state, "companies", id))).toEqual([false, false, true]);
    // It went from two lists and not from this one.
    expect(isOnItsWay(state, "contacts", "Clover-Legal")).toBe(true);
  });
  it("says it while a restore runs of every one that is missing, whoever has answered, but for those that the page saw go", () => {
    const state = { ...sawGo(), restoring: true };
    expect(["Clover-Legal", "Fernway", "Oakline", "Tidewater", "", undefined].map((id) => isOnItsWay(state, "companies", id))).toEqual([false, false, false, true, false, false]);
    expect([companyLabel(state, "Tidewater"), appLabelOf(state, "Tidewater"), appLabelOf(state, "Clover-Legal"), appSortKey(state, "Tidewater")]).toEqual([NAME, "Application not loaded", "(deleted application)", ""]);
    expect(withOnItsWay([], state, "companies", "Tidewater", NAME)).toEqual([{ id: "Tidewater", label: NAME }]);
  });
});

describe("the names on a page", () => {
  it("are those of the records, and \"?\" for a company that is gone or has no name", () => {
    const { companies: known, ...rest } = page("companies"), blank = { ...rest, companies: { ...known, Oakline: { ...known.Oakline, name: " " } } };
    expect([companyLabel(blank, "Fernway"), companyLabel(blank, "Oakline"), companyLabel(blank, "Tidewater"), companyLabel(blank, ""), companyLabel(page(), "Tidewater")]).toEqual(["Fernway", "?", NAME, "?", "?"]);
  });
  it("name a job by its company and its role, and one that is missing by what is known of it", () => {
    const { applications } = page(), lost = { ...applications.Fernway, companyId: "Tidewater" };
    expect([appLabel(page("companies"), applications.Fernway), appLabel(page("companies"), lost), appLabel(page(), lost)]).toEqual(["Fernway · Data Engineer", `${NAME} · Data Engineer`, "? · Data Engineer"]);
    expect([appLabelOf(page("applications"), "Fernway"), appLabelOf(page("applications"), "Tidewater"), appLabelOf(page("companies"), "Tidewater"), appLabelOf(page("applications"), "")]).toEqual(["Fernway · Data Engineer", "Application not loaded", "(deleted application)", "(deleted application)"]);
    for (const title of ["", "  ", undefined, null]) expect(appLabel(page("companies"), { ...applications.Fernway, title: title as string })).toBe("Fernway · ?");
  });
  it("call one that the page saw go what they call it once the storage has answered", () => {
    const state = sawGo("companies", "applications"), lost = { ...state.applications.Oakline, companyId: "Clover-Legal" };
    expect([companyLabel(state, "Clover-Legal"), companyLabel(state, "Fernway"), appLabel(state, lost), appLabelOf(state, "Clover-Legal"), appLabelOf(state, "Tidewater")])
      .toEqual(["?", "Fernway", "? · Data Engineer", "(deleted application)", "Application not loaded"]);
    expect(["Clover-Legal", "Tidewater"].map((id) => appSortKey(state, id))).toEqual(["(deleted application)", ""]);
    expect(withOnItsWay([], state, "companies", "Clover-Legal", NAME)).toEqual([]);
  });
  it("sort by nothing while one of them has not come in yet, so that it stands last", () => {
    const { applications } = page(), some = (...late: CollectionName[]) => ({ ...page(...late), applications: { ...applications, Lost: { ...applications.Fernway, companyId: "Tidewater" } } });
    expect(["Fernway", "Lost", "Gone"].map((id) => appSortKey(some("companies"), id))).toEqual(["Fernway · Data Engineer", "", "(deleted application)"]);
    expect(["Fernway", "Lost", "Gone"].map((id) => appSortKey(some("applications"), id))).toEqual(["Fernway · Data Engineer", "? · Data Engineer", ""]);
  });
});

describe("withOnItsWay", () => {
  const options = [{ id: "Fernway", label: "Fernway" }];
  it("adds the one that is chosen and on its way, and nothing else", () => {
    expect(withOnItsWay(options, page("companies"), "companies", "Tidewater", NAME)).toEqual([...options, { id: "Tidewater", label: NAME }]);
    for (const [state, id] of [[page(), "Tidewater"], [page("companies"), "Oakline"], [page("companies"), undefined], [page("companies"), "Fernway"]] as const) expect(withOnItsWay(options, state, "companies", id, NAME)).toBe(options);
  });
  it("adds none that is among the choices already, under other words", () => {
    const hidden = [{ id: "cv", label: "Hidden from you" }];
    expect(withOnItsWay(hidden, page("assets"), "assets", "cv", "Resume not loaded")).toBe(hidden);
  });
});

describe("missingRecord", () => {
  it("says that a record is gone only when the storage has answered for its list", () => {
    expect(missingRecord({ ...page(), readOnly: false }, "interviews", "Tidewater")).toEqual({ title: "Round not found", why: "This interview round no longer exists." });
    expect(missingRecord({ ...page(), readOnly: true }, "interviews", "Tidewater")).toEqual({ title: "Round not found", why: "This interview round no longer exists." });
    expect(missingRecord({ ...page("interviews"), readOnly: false }, "interviews", "Tidewater")).toEqual({ title: "Round not loaded", why: "This interview round has not arrived yet. It shows here as soon as it does." });
    expect(missingRecord({ ...page("interviews"), readOnly: true }, "interviews", "Tidewater")).toEqual({ title: "Round not loaded", why: "This interview round could not be loaded. Reload the page to try again." });
  });
  it.each([[false], [true]])("says so at once of one that the page saw go, and of no other, while the storage is read-only: %s", (readOnly) => {
    const state = { ...sawGo("companies", "contacts"), readOnly };
    expect(missingRecord(state, "companies", "Clover-Legal")).toEqual({ title: "Company not found", why: "This company no longer exists." });
    expect([missingRecord(state, "companies", "Tidewater"), missingRecord(state, "contacts", "Clover-Legal")].map(({ title }) => title)).toEqual(["Company not loaded", "Contact not loaded"]);
  });
  it("says while a restore runs that it may bring the record, whatever else holds, but not of one that the page saw go", () => {
    for (const readOnly of [false, true]) for (const late of [[], ["companies"]] as CollectionName[][]) {
      const state = { ...sawGo(...late), restoring: true, readOnly };
      expect(missingRecord(state, "companies", "Tidewater")).toEqual({ title: "Company not loaded", why: "A restore is running. If this company comes back, it shows here." });
      expect(missingRecord(state, "companies", "Clover-Legal")).toEqual({ title: "Company not found", why: "This company no longer exists." });
    }
  });
  it("cannot be asked without the id: the type check refuses it", () => {
    // @ts-expect-error Without it nobody can tell whether the page saw the record go, and the drawer would say that it comes.
    expect(missingRecord({ ...sawGo("companies"), readOnly: false }, "companies").title).toBe("Company not loaded");
  });
});

describe("missingList", () => {
  const CALLED: Record<CollectionName, string> = { applications: "applications", companies: "companies", contacts: "contacts", assets: "assets", answers: "answers", interviews: "interviews", prep: "prep items" };
  it("says of each list by its name that it has not arrived, or that it could not be loaded", () => {
    expect(COLLECTIONS.map((list) => missingList({ readOnly: false, restoring: false }, list))).toEqual(COLLECTIONS.map((list) => `The ${CALLED[list]} have not arrived yet.`));
    expect(COLLECTIONS.map((list) => missingList({ readOnly: true, restoring: false }, list))).toEqual(COLLECTIONS.map((list) => `The ${CALLED[list]} could not be loaded.`));
  });
  it("says while a restore runs that it brings them, whatever else holds", () => {
    for (const readOnly of [false, true]) expect(COLLECTIONS.map((list) => missingList({ readOnly, restoring: true }, list))).toEqual(COLLECTIONS.map((list) => `A restore is running. The ${CALLED[list]} show here as they come back.`));
  });
  it("takes another word for them", () => {
    expect([[false, false], [true, false], [false, true]].map(([readOnly, restoring]) => missingList({ readOnly, restoring }, "contacts", "people")))
      .toEqual(["The people have not arrived yet.", "The people could not be loaded.", "A restore is running. The people show here as they come back."]);
  });
  it("is said in a few words where one line has to be enough", () => {
    expect([...COLLECTIONS.map((list) => stillBrings(list)), stillBrings("contacts", "people")]).toEqual([...COLLECTIONS.map((list) => CALLED[list]), "people"].map((called) => `A restore still brings the ${called}.`));
  });
});

describe("noMatchesYet", () => {
  it("says why more can still be found", () => {
    expect([false, true].map((readOnly) => noMatchesYet({ readOnly }))).toEqual(["No matches so far. Not all records have arrived yet.", "No matches so far. Some records could not be loaded."]);
  });
});

/** Before the storage has answered, once it has failed, and while a restore runs, with a storage that failed besides. */
const TIMES = [{ readOnly: false, restoring: false }, { readOnly: true, restoring: false }, { readOnly: false, restoring: true }, { readOnly: true, restoring: true }];

describe("notAllHere", () => {
  it("says why something can still name a record", () => {
    const RUNS = "A restore is running. Not all records are back yet.";
    expect(TIMES.map((state) => notAllHere(state))).toEqual(["Not all records have arrived yet.", "Some records could not be loaded.", RUNS, RUNS]);
  });
  it("says it of one list by its name", () => {
    const RUNS = "A restore is running. Not all prep items are back yet.";
    expect(TIMES.map((state) => notAllHere(state, "prep"))).toEqual(["Not all prep items have arrived yet.", "Some prep items could not be loaded.", RUNS, RUNS]);
    expect(notAllHere(TIMES[0], "applications")).toBe("Not all applications have arrived yet.");
  });
});

describe("soFar", () => {
  it("ends a sentence with how far it holds: until the answer, or only for what the page has", () => {
    expect(TIMES.map((state) => soFar(state, "Nothing is due today."))).toEqual(["Nothing is due today so far.", "Nothing is due today in what could be loaded.", "Nothing is due today so far.", "Nothing is due today so far."]);
  });
});

describe("latestMissing", () => {
  it("says of a list that has records that it can lack newer ones", () => {
    expect([latestMissing("interviews"), latestMissing("contacts")]).toEqual(["The latest interviews could not be loaded.", "The latest contacts could not be loaded."]);
  });
});
