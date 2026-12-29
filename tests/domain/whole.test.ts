import { describe, it, expect } from "vitest";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";
import { kanbanColumns } from "../../src/domain/kanban";
import { isRow } from "../../src/domain/profile";
import { appendActivity, applyStatusChange, findStatus } from "../../src/domain/status";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { COLLECTIONS, type CollectionName, type Interview, type PickEntry, type PickListName, type Settings } from "../../src/domain/types";
import { whole, wholeProfile, wholeSettings } from "../../src/domain/whole";
import { FULL, frozen, ODD, shown, withField } from "./full";
import { app, atTime, onDay, person, records, round, settings, step } from "./made";

const NOW = "2026-12-01T12:00:00.000Z";

/** What the tests ask of each field, written down apart from the table of `whole`. */
type Kind = "text" | "maybe" | "choice" | "texts" | "rows" | "items" | "log" | "answer" | "stored";
const KINDS: { [L in CollectionName]: Partial<Record<Kind, string>> } = {
  applications: {
    text: "companyId title countryId channelId statusId notes",
    maybe: "reqId url team city workModeId employmentTypeId hiringTrackId levelId roleFamilyId sourceNote closedReasonId resumeAssetId coverLetterAssetId referrerContactId recruiterContactId nextAction jobDescription",
    choice: "tier", texts: "answerIds tags", log: "activity",
    answer: "appliedDayUnknown needsSponsorship sponsorshipOffered nextActionWaiting", stored: "createdAt updatedAt deadline appliedAt closedAt desire fit likelihood comp nextActionDue maxStageRank",
  },
  companies: { text: "name interviewProcess notes", maybe: "website industry size hq", texts: "cities techStack", rows: "sources", stored: "createdAt updatedAt sponsorship" },
  contacts: { text: "name relationshipId notes", maybe: "companyId title email phone linkedin", stored: "createdAt updatedAt lastContactedAt followUpEveryDays referral reference" },
  assets: { text: "kindId name version changelog notes", texts: "targetCountryIds targetRoleFamilyIds", stored: "createdAt updatedAt file" },
  answers: { text: "kindId title body language", maybe: "question", texts: "themeIds tags", stored: "createdAt updatedAt" },
  interviews: {
    text: "applicationId roundTypeId format questionsAsked outcome notes", maybe: "location meetingUrl interviewerNames", texts: "interviewerContactIds", items: "prepChecklist",
    stored: "createdAt updatedAt scheduledAt durationMin selfRating thankYouSentAt",
  },
  prep: { text: "kindId title notes", maybe: "sourceUrl", choice: "difficulty", texts: "patterns companyTags", stored: "createdAt updatedAt lastAttemptedAt attempts confidence" },
};
const FIELDS: [list: CollectionName, field: string, kind: Kind][] = COLLECTIONS.flatMap((list) =>
  Object.entries(KINDS[list]).flatMap(([kind, names]) => names.split(" ").map((field): [CollectionName, string, Kind] => [list, field, kind as Kind])));

const isText = (value: unknown): value is string => typeof value === "string";
const PROMISE: Record<Kind, (value: unknown) => boolean> = {
  text: isText,
  maybe: (value) => value === undefined || isText(value),
  choice: (value) => value === null || isText(value),
  texts: (value) => Array.isArray(value) && value.every(isText),
  rows: (value) => Array.isArray(value) && value.every(isRow),
  // Ticking and removing one go by its id.
  items: (value) => Array.isArray(value) && value.every((entry) => isRow(entry) && isText((entry as { id?: unknown }).id)) && new Set(value.map(({ id }) => id as string)).size === value.length,
  // Its readers allow for an odd entry, and none for an empty one.
  log: (value) => Array.isArray(value) && value.every((entry) => entry != null && entry !== ""),
  // A text that is neither yes nor no stays, for the box to show it.
  answer: (value) => typeof value !== "string" || !/^\s*(yes|no|true|false)\s*$/i.test(value),
  stored: () => true,
};
const read = (list: CollectionName, body: unknown, id = FULL[list].id) => whole(list, id, body) as unknown as Record<string, unknown>;

describe("a record that is whole", () => {
  it("names every field of every list in these tests", () => {
    for (const list of COLLECTIONS) expect(FIELDS.filter(([of]) => of === list).map(([, field]) => field).concat("id").sort()).toEqual(Object.keys(FULL[list]).sort());
  });

  it("is given back itself, whichever factory built it", () => {
    const [id, now] = ["x_1", NOW];
    const built: [CollectionName, { id: string }][] = [
      ["applications", buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "saved" }, id, now)],
      ["companies", buildCompany({ name: "Fernway" }, id, now)],
      ["contacts", buildContact({ name: "Noor Haddad", relationshipId: "recruiter" }, id, now)],
      ["assets", buildAsset({ kindId: "resume", name: "Baker resume" }, id, now)],
      ["answers", buildAnswer({ kindId: "answer", title: "Why bread" }, id, now)],
      ["interviews", buildInterview({ applicationId: "app_1", roundTypeId: "final" }, id, now)],
      ["prep", buildPrep({ kindId: "coding", title: "Two loaves" }, id, now)],
    ];
    expect(built.map(([list]) => list).sort()).toEqual([...COLLECTIONS].sort());
    for (const [list, record] of [...built, ...COLLECTIONS.map((of): [CollectionName, { id: string }] => [of, FULL[of]])]) expect(whole(list, record.id, frozen(record))).toBe(record);
  });

  it("is given back itself when it is made up for the other tests, went through the stages, or was given an undefined field", () => {
    const applied = findStatus(settings, "applied")!, rejected = findStatus(settings, "rejected")!;
    const moved = applyStatusChange(applyStatusChange(app("Fernway"), applied, NOW), rejected, NOW, "They called");
    const sets = records(
      [app("Fernway"), app("Oakline", "screening", { ...step("Call", "2026-12-28", true), ...onDay("2026-12-31") }), app("Clover Legal", "offer", atTime("2026-12-31T10:00")), { ...moved, id: "moved" }, { ...appendActivity(app("Tidewater"), { type: "note", text: " " }, NOW), id: "noted", nextAction: undefined }],
      [round("Fernway"), round("Oakline", "2026-12-28T10:00", { prepChecklist: [{ id: "ck_1", text: "", done: false }] })],
      [person("Noor Haddad"), person("Ada Sable", "2026-12-02", { companyId: "Fernway" })],
    );
    for (const list of COLLECTIONS) for (const [id, record] of Object.entries(sets[list])) expect(whole(list, id, frozen(record))).toBe(record);
  });

  it("keeps a list of texts with its doubles, its blanks and the spaces around them", () => {
    const tags = ["bread", "bread", " ", " rye "], body = withField("applications", "tags", tags);
    expect(read("applications", body)).toBe(body);
    expect(read("applications", withField("applications", "title", " Baker ")).title).toBe(" Baker ");
  });
});

describe("a record from outside", () => {
  it.each(FIELDS)("%s: %s holds what its type promises, whatever was stored there", (list, field, kind) => {
    for (const [value, words] of ODD) {
      const body = withField(list, field, value), before = structuredClone(body);
      const made = read(list, body), is = made[field];
      expect([shown(value), PROMISE[kind](is)]).toEqual([shown(value), true]);
      expect([shown(value), words.filter((word) => !(JSON.stringify(is) ?? "").includes(word))]).toEqual([shown(value), []]);
      if (kind === "stored" || kind === "answer" || value === undefined && kind === "maybe") expect(made).toBe(body);
      // Nothing else of it changes, a second look changes nothing, and the storage can hold the answer.
      expect({ ...made, [field]: 0 }).toEqual({ ...body, [field]: 0 });
      expect(read(list, made)).toBe(made);
      expect(JSON.parse(JSON.stringify(made))).toEqual(made);
      expect(Object.values(made)).not.toContain(undefined);
      expect(body).toEqual(before);
    }
  });

  it.each<[CollectionName, string, unknown, unknown]>([
    ["applications", "title", 2026, "2026"], ["applications", "title", null, ""], ["contacts", "name", ["Fern", "Haddad"], '["Fern","Haddad"]'],
    ["companies", "hq", { city: "Oakline" }, '{"city":"Oakline"}'], ["applications", "tier", undefined, null], ["prep", "difficulty", 3, "3"],
    ["applications", "tags", "baker", ["baker"]], ["applications", "tags", 5, ["5"]], ["answers", "themeIds", ["a", null, 5, "a", " "], ["a", "5"]], ["companies", "cities", { city: "Oakline" }, ['{"city":"Oakline"}']],
    ["interviews", "prepChecklist", [null, { id: "a", text: "Loaf", done: true }], [{ id: "a", text: "Loaf", done: true }]], ["interviews", "prepChecklist", { id: "a", text: "Loaf", done: true }, [{ id: "a", text: "Loaf", done: true }]],
    ["companies", "sources", [{ a: 1 }, [], " "], [{ a: 1 }, { label: "", url: "[]" }]], ["companies", "sources", "https://example.com/a", [{ label: "", url: "https://example.com/a" }]],
    ["companies", "sources", [null, 5, { label: "Fair", url: 6 }], [{ label: "", url: "5" }, { label: "Fair", url: 6 }]],
    ["applications", "activity", [null, "Wrote back", { type: "note", text: "Called" }, " ", {}], ["Wrote back", { type: "note", text: "Called" }, {}]],
    ["applications", "activity", { at: NOW, type: "note", text: "Called" }, [{ at: NOW, type: "note", text: "Called" }]],
    ["applications", "activity", "Called Noor Haddad", [{ at: NOW, type: "note", text: "Called Noor Haddad" }]],
    ["applications", "deadline", "2026-12-31", "2026-12-31"], ["applications", "maxStageRank", "3", "3"], ["applications", "comp", "a lot", "a lot"], ["contacts", "reference", null, null],
  ])("%s: %s that holds %j is %j", (list, field, value, is) => {
    expect(read(list, withField(list, field, value))[field]).toEqual(is);
  });

  it.each(FIELDS.filter(([, , kind]) => kind === "answer"))("%s: %s is the yes or the no that a word there means", (list, field) => {
    const is = (value: unknown) => read(list, withField(list, field, value))[field];
    expect(["yes", " Yes", "TRUE", "true"].map(is)).toEqual([true, true, true, true]);
    expect(["no", "No ", "false", "FALSE"].map(is)).toEqual([false, false, false, false]);
    expect(["later", "yes, in May", "y", "", 1, 0, null, ["yes"]].map(is)).toEqual(["later", "yes, in May", "y", "", 1, 0, null, ["yes"]]);
  });

  it("lacks a text that may be missing where null stands, and does not hold it as undefined", () => {
    const made = read("applications", withField("applications", "city", null));
    expect(Object.hasOwn(made, "city")).toBe(false);
  });

  it("can tick and remove one item of a checklist that was only texts, also after an import added more", () => {
    const list = (stored: unknown) => read("interviews", withField("interviews", "prepChecklist", stored)).prepChecklist as Interview["prepChecklist"];
    const first = list(["Loaf", "Loaf", "Rye"]);
    expect(first.map(({ text, done }) => [text, done])).toEqual([["Loaf", false], ["Loaf", false], ["Rye", false]]);
    expect(list(["Loaf", "Loaf", "Rye"])).toEqual(first); // the same each time, or it would count as changed
    const later = list([...first.slice(1), "Loaf", "Oats"]);
    expect([new Set(later.map(({ id }) => id)).size, later.slice(0, 2)]).toEqual([4, first.slice(1)]);
  });

  it.each<[string, unknown[], string[]]>([
    ["has none", [{ text: "Loaf" }, { id: null, text: "Rye" }, { id: "", text: "Oats" }], ["row-1", "row-2", "row-3"]],
    ["has the one of an item before it", [{ id: "a", text: "Loaf" }, { id: "a", text: "Rye" }, { id: "b", text: "Oats" }, { id: "a", text: "Spelt" }], ["a", "row-1", "b", "row-2"]],
    ["has a number", [{ id: 1, text: "Loaf" }, { id: 1, text: "Rye" }, { id: 2, text: "Oats" }], ["1", "row-1", "2"]],
    ["has none while a later one bears what would be free", [{ text: "Loaf" }, "Rye", { id: "row-1", text: "Oats" }, { id: "row-3", text: "Spelt" }], ["row-2", "row-4", "row-1", "row-3"]],
  ])("gives each item of a checklist an id of its own where one %s", (_, stored, ids) => {
    const list = (value: unknown) => read("interviews", withField("interviews", "prepChecklist", value)).prepChecklist as Interview["prepChecklist"];
    const items = list(stored);
    expect(items.map(({ id }) => id)).toEqual(ids);
    expect(items.map(({ text }) => text)).toEqual(stored.map((entry) => (typeof entry === "string" ? entry : (entry as { text: string }).text)));
    expect([list(stored), list(items)]).toEqual([items, items]); // the same each time, or it would count as changed
  });

  it("gives the rows of another list no id", () => {
    const sources = [{ label: "Fair", url: "https://example.com/a" }, { label: "Fair", url: "https://example.com/a" }], body = withField("companies", "sources", sources);
    expect(read("companies", body)).toBe(body);
  });

  it("dates a note that stood in place of the activity only where the record says when it was added", () => {
    const { createdAt: _none, ...body } = withField("applications", "activity", "Called");
    expect(read("applications", body).activity).toEqual([{ at: "", type: "note", text: "Called" }]);
  });

  it.each([undefined, null, 5, "Fernway", [], [{ name: "Fernway" }], {}])("has its id and empty parts where the storage holds %j", (body) => {
    expect(COLLECTIONS.map((list) => read(list, body, "x_1"))).toEqual([
      { id: "x_1", companyId: "", title: "", countryId: "", channelId: "", statusId: "", notes: "", tier: null, answerIds: [], tags: [], activity: [] },
      { id: "x_1", name: "", interviewProcess: "", notes: "", cities: [], techStack: [], sources: [] },
      { id: "x_1", name: "", relationshipId: "", notes: "" },
      { id: "x_1", kindId: "", name: "", version: "", changelog: "", notes: "", targetCountryIds: [], targetRoleFamilyIds: [] },
      { id: "x_1", kindId: "", title: "", body: "", language: "", themeIds: [], tags: [] },
      { id: "x_1", applicationId: "", roundTypeId: "", format: "", questionsAsked: "", outcome: "", notes: "", interviewerContactIds: [], prepChecklist: [] },
      { id: "x_1", kindId: "", title: "", notes: "", difficulty: null, patterns: [], companyTags: [] },
    ]);
  });

  it("bears the name of its document, and keeps the fields that the table does not know", () => {
    const body = frozen({ ...buildCompany({ name: "Fernway" }, "somewhere", NOW), rating: { stars: 4 }, seen: null });
    expect(whole("companies", "co_9", body)).toEqual({ ...body, id: "co_9" });
    const same = frozen({ ...body, id: "co_9" });
    expect(whole("companies", "co_9", same)).toBe(same);
  });
});

/** The settings can come from an import or an older version too, and every page reads them. */
describe("settings", () => {
  const usual = () => defaultSettings("America/Toronto", NOW);
  const LISTS = Object.keys(usual().pickLists) as PickListName[];
  /** Settings as the storage gives them, with something else in some places. What is undefined is left out. */
  const stored = (fields: Record<string, unknown>): Settings => frozen(JSON.parse(JSON.stringify({ ...defaultSettings("Asia/Seoul", "2026-09-11T00:00:00.000Z"), displayCurrency: "KRW", ...fields })) as Settings);
  const withList = (name: PickListName, list: unknown) => stored({ pickLists: { ...usual().pickLists, [name]: list } });
  /** The settings as `made` has them, which every reading gives again, and which leave alone what they were made from. */
  const read = (of: Settings) => {
    const before = structuredClone(of), made = wholeSettings(of, frozen(usual()));
    expect(of).toEqual(before);
    expect(wholeSettings(made, { ...usual(), pickLists: {} as never })).toBe(made);
    expect(JSON.parse(JSON.stringify(made))).toEqual(made);
    return made;
  };
  const NOTHING = [undefined, null, 5, {}, " "] as const;
  const SOME = [null, 5, { label: "x" }, { id: "saved" }];

  it("that are whole are given back themselves, whatever the person made of them", () => {
    const call: PickEntry = { id: "call", label: " Call ", color: "blue", archived: true };
    for (const own of [
      stored({}), frozen(usual()), withList("levels", []), withList("channels", [call, { ...call, id: "Call" }]), withList("statuses", [{ ...call, group: "open", stageRank: 0, through: "some" }, { id: "gone", label: "Gone", group: "lost", stageRank: 3.5, through: "every" }]),
      stored({ homeTz: "KST" }), stored({ displayCurrency: "USDT" }), stored({ fxRates: { USD: 1.36, "C$": 0 } }), stored({ followUpCadenceDays: 0 }),
      stored({ priorityWeights: { desire: 0, fit: -1, likelihood: 90 } }), stored({ updatedAt: undefined }), stored({ theme: { dark: null }, pickLists: { ...usual().pickLists, moods: "warm" } }),
    ]) expect(wholeSettings(own, frozen(usual()))).toBe(own);
  });

  it.each(LISTS)("have the usual entries of %s where nothing is stored that could be one, and else those that can be named", (name) => {
    for (const list of NOTHING) {
      const made = read(withList(name, list));
      expect([shown(list), made.pickLists[name]]).toEqual([shown(list), usual().pickLists[name]]);
      expect({ ...made, pickLists: { ...made.pickLists, [name]: 0 } }).toEqual({ ...stored({}), pickLists: { ...usual().pickLists, [name]: 0 } });
    }
    /** What an entry gets besides its id and its label. Only a stage gets more. */
    const and = (parts: object) => (name === "statuses" ? parts : {});
    expect(read(withList(name, SOME)).pickLists[name]).toEqual([{ id: "x", label: "x", ...and({ group: "open", stageRank: 0.5 }) }, { id: "saved", label: "saved", ...and({ group: "open", stageRank: 1, color: "gray" }) }]);
    expect(read(withList(name, "On foot")).pickLists[name]).toEqual([...usual().pickLists[name], { id: "on-foot", label: "On foot", ...and({ group: "open", stageRank: 3.5 }) }]);
    expect(read(withList(name, [])).pickLists[name]).toEqual([]);
  });

  it("keep each other list as it is, that same one", () => {
    const own = withList("levels", undefined), made = read(own);
    for (const name of LISTS.filter((list) => list !== "levels")) expect(made.pickLists[name]).toBe(own.pickLists[name]);
    expect([made.fxRates === own.fxRates, made.priorityWeights === own.priorityWeights]).toEqual([true, true]);
  });

  it("have all the usual lists where none is stored", () => {
    for (const lists of [undefined, null, 5, "a", [], SOME, {}]) expect(read(stored({ pickLists: lists })).pickLists).toEqual(usual().pickLists);
  });

  it.each<[unknown, unknown]>([
    [{ id: 5, label: "Five" }, { id: "5", label: "Five" }], [{ id: "a", label: 5 }, { id: "a", label: "5" }], [{ id: "a", label: "  " }, { id: "a", label: "a" }], [{ id: "a", label: null, color: "red" }, { id: "a", label: "a", color: "red" }],
    [{ id: "a", label: "A", archived: "no" }, { id: "a", label: "A", archived: false }], [{ id: "a", label: "A", archived: "Yes" }, { id: "a", label: "A", archived: true }], [{ id: "a", label: "A", group: "paused", mood: null }, { id: "a", label: "A", group: "paused", mood: null }],
    [{ id: " ", label: "A" }, { id: "a", label: "A" }], [{ id: null, label: "A", color: "red" }, { id: "a", label: "A", color: "red" }], [{ label: 5 }, { id: "5", label: "5" }], [" Night shift ", { id: "night-shift", label: "Night shift" }], ["5", { id: "5", label: "5" }],
    [null, undefined], [5, undefined], [true, undefined], ["", undefined], [" ", undefined], [{}, undefined], [{ id: "", label: " " }, undefined], [{ color: "red" }, undefined], [["a"], undefined],
  ])("read an entry %j as %j", (entry, is) => {
    expect(read(withList("levels", [entry])).pickLists.levels).toEqual(is ? [is] : []);
  });

  it.each<[string, unknown[], string[]]>([
    ["are texts", ["LinkedIn", "Referral", "LinkedIn"], ["linkedin", "referral", "linkedin-2"]],
    ["have only a label", [{ label: "Fair" }, { id: null, label: "Fair" }, { id: " ", label: "Fair" }, { label: "링커리어" }], ["fair", "fair-2", "fair-3", "링커리어"]],
    ["stand before the ones that bear what would be free", ["Fair", "Fair", { id: "fair", label: "Autumn" }, { id: "fair-3", label: "Spring" }], ["fair-2", "fair-4", "fair", "fair-3"]],
    ["stand before one whose id is a number", ["5", { id: 5, label: "Five" }], ["5-2", "5"]],
    ["hold neither a letter nor a digit", ["!!!", "?"], ["item", "item-2"]],
  ])("give an id of their own to entries that %s", (_, list, ids) => {
    const entries = (stored: unknown) => read(withList("channels", stored)).pickLists.channels, made = entries(list);
    expect(made.map(({ id }) => id)).toEqual(ids);
    expect(made.map(({ label }) => label)).toEqual(list.map((entry) => (typeof entry === "string" ? entry : (entry as { label: string }).label)));
    // The same each time, or a record that names one by it would lose it.
    expect([entries(list), entries(made)]).toEqual([made, made]);
  });

  it("keep the first entry of an id and leave out a later one, so that no page shows its jobs twice", () => {
    const { statuses, channels } = usual().pickLists, again = { id: "saved", label: "Saved again", group: "open", stageRank: 2.5 };
    const { pickLists } = read(stored({ pickLists: { ...usual().pickLists, statuses: [...statuses, again], channels: [{ id: 5, label: "Fair" }, ...channels, { id: "5", label: "Fair 2" }, channels[0], "Fair"] } }));
    expect(pickLists.statuses).toEqual(statuses);
    expect(pickLists.channels).toEqual([{ id: "5", label: "Fair" }, ...channels, { id: "fair", label: "Fair" }]);
    const columns = kanbanColumns([app("Fernway")], { ...settings, pickLists }, true);
    expect(columns.flatMap(({ status, apps }) => (apps.length ? [status.label] : []))).toEqual(["Saved"]);
  });

  it("never give an entry with an id another one, wherever it stands in the list", () => {
    const rows = [{ id: "fair", label: "Autumn" }, { id: "fair-2", label: "Spring" }] as const, texts = ["Fair", "Fair"];
    const orders = <T,>(list: T[]): T[][] => (list.length < 2 ? [list] : list.flatMap((one, i) => orders(list.filter((_, at) => at !== i)).map((rest) => [one, ...rest])));
    for (const list of orders<unknown>([...rows, ...texts])) {
      const own = withList("channels", list), stored = own.pickLists.channels, made = read(own).pickLists.channels;
      stored.forEach((entry, i) => { if (typeof entry !== "string") expect(made[i]).toBe(entry); });
      expect([made.length, new Set(made.map(({ id }) => id)).size]).toEqual([4, 4]);
    }
  });

  it.each<[unknown, unknown]>([
    [" Night shift ", { id: "night-shift", label: "Night shift" }], [{ label: "Night shift", color: "red" }, { id: "night-shift", label: "Night shift", color: "red" }], [{ id: 5, label: "Five" }, { id: "5", label: "Five" }], [{ id: "night" }, { id: "night", label: "night" }],
    // This id would be a usual one, but nothing says that this entry is meant.
    ["LinkedIn!", { id: "linkedin-2", label: "LinkedIn!" }],
  ])("have %j in place of a list beside the usual entries, which nobody took out", (entry, is) => {
    expect(read(withList("channels", entry)).pickLists.channels).toEqual([...usual().pickLists.channels, is]);
  });

  it.each(["LinkedIn", " linkedin ", { label: "LINKEDIN" }, { id: "li", label: "LinkedIn" }, { id: "linkedin", label: "Fair" }, { id: "linkedin" }])("have the usual entries alone where %j stands in place of a list, which is one of them", (entry) => {
    const made = read(withList("channels", entry)).pickLists.channels;
    expect(made).toEqual(usual().pickLists.channels);
  });

  it.each<[PickListName, string]>([["countries", "CA"], ["countries", " KR "], ["channels", "company-site"], ["statuses", "final"]])("have the usual entries of %s alone where the bare text %j stands in place of the list, which is the id of one", (name, id) => {
    expect(read(withList(name, id)).pickLists[name]).toEqual(usual().pickLists[name]);
  });

  describe("make a stage that is only a name one that jobs can be at", () => {
    const stages = (list: unknown) => read(withList("statuses", list)).pickLists.statuses;
    const usually = (...ids: string[]) => usual().pickLists.statuses.filter(({ id }) => ids.includes(id));
    const FOUR = ["Saved", "Applied", "Interviewing", "Rejected"];

    it.each<[string, unknown[]]>([
      ["texts", FOUR], ["rows with a label", FOUR.map((label) => ({ label }))], ["rows with a label and nothing in the other places", FOUR.map((label) => ({ id: null, label, group: "", stageRank: null }))],
    ])("the usual one of that name, where they are %s", (_, list) => {
      expect(stages(list)).toEqual(usually("saved", "applied", "interviewing", "rejected"));
      // Their order in the list says nothing against that.
      expect(stages([...list].reverse())).toEqual(usually("saved", "applied", "interviewing", "rejected").reverse());
    });

    it("also where its id is another one", () => {
      const is = (list: unknown[]) => stages(list).map(({ id, group, stageRank, color }) => [id, group, stageRank, color]);
      expect(is(["online assessment", "Final round", "Rejected", "Rejected"])).toEqual([["online-assessment", "open", 5, "blue"], ["final-round", "open", 7, "purple"], ["rejected", "lost", 0, "red"], ["rejected-2", "lost", 0, "red"]]);
      expect(is([{ id: 7, label: "Rejected" }, { id: "rejected", label: "Saved", color: "amber" }])).toEqual([["7", "lost", 0, "red"], ["rejected", "lost", 0, "amber"]]);
    });

    it.each<[string, unknown[], [id: string, group: unknown, rank: unknown][]]>([
      // The end of a list says nothing about how far a job has come.
      ["at the end, then right behind Applied and one behind the other", [...usually("applied", "negotiating", "accepted", "rejected"), "Trial day", "Trial week"], [["applied", "open", 3], ["negotiating", "open", 9], ["accepted", "won", 10], ["rejected", "lost", 0], ["trial-day", "open", 6], ["trial-week", "open", 7.5]]],
      ["at the end, also behind one that comes before Applied", ["Applied", "Interviewing", "Saved", "Trial day"], [["applied", "open", 3], ["interviewing", "open", 6], ["saved", "open", 1], ["trial-day", "open", 4.5]]],
      ["at the end, where Applied is no open one", [{ id: "applied", label: "Applied", group: "lost" }, "Interviewing", "Trial day"], [["applied", "lost", 0], ["interviewing", "open", 6], ["trial-day", "open", 7]]],
      ["between two open ones", ["Applied", "Trial day", "Rejected", "Interviewing", "Trial week", "Accepted", "Saved"], [["applied", "open", 3], ["trial-day", "open", 4.5], ["rejected", "lost", 0], ["interviewing", "open", 6], ["trial-week", "open", 8], ["accepted", "won", 10], ["saved", "open", 1]]],
      ["before Applied, so that its jobs do not count as applied to", ["Wishlist", "Saved", "Asked around", "Applied", "Call"], [["wishlist", "open", 0.5], ["saved", "open", 1], ["asked-around", "open", 2], ["applied", "open", 3], ["call", "open", 4]]],
      ["among others that nobody knows", ["Sent", "Talk", "Yes"], [["sent", "open", 1], ["talk", "open", 2], ["yes", "open", 3]]],
    ])("an open one of any other name, where the list has it: %s", (_, list, is) => {
      expect(stages(list).map(({ id, group, stageRank }) => [id, group, stageRank])).toEqual(is);
    });

    it("one behind a won one without a rank has its place among the open ones", () => {
      const made = stages([...usual().pickLists.statuses, { id: "signed", label: "Signed", group: "won" }, { id: "blitz", label: "Blitz" }]).slice(-2);
      expect(made).toEqual([{ id: "signed", label: "Signed", group: "won", stageRank: 10 }, { id: "blitz", label: "Blitz", group: "open", stageRank: 3.5 }]);
    });

    it.each<[object, object]>([
      [{ label: "Hired", group: "won" }, { group: "won", stageRank: 10 }], [{ label: "Turned down", group: " Lost" }, { group: "lost", stageRank: 0 }], [{ label: "Call", group: "open", stageRank: "3.5" }, { group: "open", stageRank: 3.5 }],
      [{ label: "Rejected", group: "open" }, { group: "open", stageRank: 6, color: "red" }], [{ label: "Saved", stageRank: 1.5 }, { group: "open", stageRank: 1.5, color: "gray" }],
      [{ label: "On hold", group: "active", stageRank: "3rd" }, { group: "open", stageRank: 6 }],
      [{ id: "on-hold", label: "On hold", stageRank: 3.5 }, { group: "open", stageRank: 3.5 }], [{ id: "on-hold", label: "On hold", color: "red" }, { group: "open", stageRank: 6, color: "red" }],
    ])("with what else %j says", (row, parts) => {
      const [made] = stages([...usually("applied", "negotiating", "accepted"), row]).slice(-1);
      expect({ ...made, id: 0, label: 0 }).toEqual({ ...parts, id: 0, label: 0 });
    });

    it.each<[string, object]>([["is whole", { group: "open", stageRank: 3.5 }], ["lacks its group and its rank", {}], ["is closed", { group: "lost", stageRank: 0 }]])(
      "and keep what one says of the jobs that get further, but no other word there, where it %s", (_, parts) => {
        const said = (through: unknown) => { const [made] = stages([...usually("applied"), { id: "call", label: "Call", ...parts, through }]).slice(-1); return "through" in made ? made.through : "none"; };
        expect(["every", "some"].map(said)).toEqual(["every", "some"]);
        expect([undefined, null, "", "Every", " some", "always", true, 1, ["every"], { every: true }].map(said)).toEqual(Array(10).fill("none"));
      });

    describe("and give one that jobs are at already one of the three groups and a rank", () => {
      const is = (parts: object) => stages([...usually("applied", "negotiating"), { id: "on-hold", label: "On hold", ...parts }]).at(-1);
      const RANKS: [unknown, number][] = [[4, 4], [" 4 ", 4], ["+4.", 4], ["1e1", 10], [0, 0], ["0", 0], [-2, -2]], NO_RANKS = [undefined, null, "", "3rd", {}, "4,5"];

      it.each<[unknown, string]>([
        ["open", "open"], ["won", "won"], ["lost", "lost"], [" Lost ", "lost"], ["WON", "won"], ["paused", "open"], ["closed", "open"], [5, "open"], [undefined, "open"], [null, "open"], ["", "open"], [["won"], "open"],
      ])("the group %j is %s", (group, word) => {
        for (const [stageRank, rank] of RANKS) expect([stageRank, is({ group, stageRank })]).toEqual([stageRank, { id: "on-hold", label: "On hold", group: word, stageRank: rank }]);
        const made = { open: 6, won: 10, lost: 0 }[word];
        for (const stageRank of NO_RANKS) expect([stageRank, is({ group, stageRank })]).toEqual([stageRank, { id: "on-hold", label: "On hold", group: word, stageRank: made }]);
      });

      it("that of the usual stage of its id or its label, where a word in their place is none", () => {
        const usually = (parts: object) => { const { group, stageRank } = is(parts) as { group: string; stageRank: number }; return [group, stageRank]; };
        for (const group of ["closed", "", undefined]) {
          for (const parts of [{ id: "ghosted", label: "Silence" }, { id: "quiet", label: " ghosted " }]) {
            expect(usually({ ...parts, group, stageRank: "last" })).toEqual(["lost", 0]);
            expect(usually({ ...parts, group, stageRank: 7 })).toEqual(["lost", 7]);
          }
          expect(usually({ id: "saved", label: "Later", group, stageRank: "0th" })).toEqual(["open", 1]);
          expect(usually({ id: "yes", label: "Accepted", group })).toEqual(["won", 10]);
        }
        // What stands there goes before that.
        expect(usually({ id: "saved", label: "Saved", group: "Lost", stageRank: "first" })).toEqual(["lost", 0]);
      });
    });
  });

  it.each<[keyof Settings, unknown[]]>([
    ["homeTz", [undefined, null, 5, {}, SOME, "", " ", "\n"]], ["displayCurrency", [...NOTHING, "a", SOME]], ["fxRates", [...NOTHING, "a", SOME]], ["priorityWeights", [...NOTHING, "a", SOME]], ["followUpCadenceDays", [undefined, null, "", "a", {}, SOME, "7 days", "1,36", true]],
  ])("have the usual %s in place of what is none", (field, values) => {
    for (const value of values) {
      const made = read(stored({ [field]: value }));
      expect([shown(value), made[field]]).toEqual([shown(value), usual()[field]]);
      expect({ ...made, [field]: 0 }).toEqual({ ...stored({}), [field]: 0 });
    }
  });

  it.each<[unknown, number]>([[undefined, 1], [null, 1], ["", 1], ["first", 1], [{}, 1], ["1", 1], ["5", 5], [5, 5], [0, 0], ["0", 0]])("read a version of %j as %i, so that settings of a newer page are not taken for older ones", (schemaVersion, is) => {
    expect(read(stored({ schemaVersion }))).toEqual({ ...stored({}), schemaVersion: is });
  });

  it("keep a time zone that is a text", () => {
    expect(["a", "KST", "gone"].map((homeTz) => read(stored({ homeTz })).homeTz)).toEqual(["a", "KST", "gone"]);
  });

  it("read a number that is written as text as that number, and leave out a rate that is none", () => {
    const { fxRates, priorityWeights, followUpCadenceDays } = read(stored({
      fxRates: { USD: "1.36", KRW: " 0.001 ", EUR: 1.5, GBP: "1,36", CHF: "high", SEK: "", JPY: null, INR: { rate: 1 } }, priorityWeights: { desire: "0.8", fit: "0.2 ", likelihood: 1, mood: "warm" }, followUpCadenceDays: "10",
    }));
    expect([fxRates, priorityWeights, followUpCadenceDays]).toEqual([{ USD: 1.36, KRW: 0.001, EUR: 1.5 }, { desire: 0.8, fit: 0.2, likelihood: 1, mood: "warm" }, 10]);
  });

  it.each(["7 days", "high", "", null, NaN, "1,36"])("have the usual weights, cadence and no rate where %j stands", (value) => {
    const { fxRates, priorityWeights, followUpCadenceDays } = wholeSettings(frozen({ ...usual(), fxRates: { USD: value }, priorityWeights: { desire: value, fit: value, likelihood: value }, followUpCadenceDays: value }) as unknown as Settings, usual());
    expect([fxRates, priorityWeights, followUpCadenceDays]).toEqual([{}, usual().priorityWeights, 7]);
  });

  it("are the usual ones where nothing is stored that could be settings", () => {
    const { updatedAt: _none, ...rest } = usual();
    for (const value of [undefined, null, 5, "a", [], {}]) expect(wholeSettings(value as never, usual())).toEqual(rest);
  });
});

describe("the profile", () => {
  const usual = () => defaultProfile(NOW);

  it("has the usual part in place of one that is missing, and keeps every other as it is stored", () => {
    const own = frozen({
      name: "Noor Haddad", phones: [{ label: "KR", value: "2" }], salaryExpectations: { KR: { min: 5, currency: "KRW", bonus: 1 }, note: "Open to less" }, noticePeriod: "2 weeks",
      workAuth: { CA: { status: "PR", needsSponsorship: false, formSentence: "", expiresAt: "2030-01-01", asked: 2 } }, selfId: { pronouns: "they", other: 5 }, theme: "dark",
    });
    const made = wholeProfile(own, frozen(usual()));
    expect(made).toEqual({ ...usual(), ...own });
    expect([made.salaryExpectations, made.workAuth, made.selfId].map((part, i) => part === [own.salaryExpectations, own.workAuth, own.selfId][i])).toEqual([true, true, true]);
    for (const nothing of [undefined, {}]) expect(wholeProfile(nothing, usual())).toEqual(usual());
  });

  const none = { status: "", needsSponsorship: null, formSentence: "" };
  it.each<[unknown, note: string | undefined]>([[undefined, undefined], [null, undefined], ["", undefined], [[], undefined], ["90k to 110k", "90k to 110k"], [5, "5"], [["Citizen", "PR"], "Citizen, PR"]])(
    "holds a row for each country and a note beside them, where %j stands in place of one of them or of all", (held, note) => {
      const { salaryExpectations, workAuth, selfId } = usual();
      const inPlace = frozen({ salaryExpectations: held, workAuth: held, selfId: held }), made = wholeProfile(inPlace, usual());
      const beside = note === undefined ? {} : { note };
      expect([made.salaryExpectations, made.workAuth, made.selfId]).toEqual([{ ...salaryExpectations, ...beside }, { ...workAuth, ...beside }, note === undefined ? selfId : beside]);
      const kept = { min: 1, currency: "KRW" };
      const ofOne = wholeProfile(frozen({ salaryExpectations: { CA: held, KR: kept }, workAuth: { CA: held, US: none } }), usual());
      expect([ofOne.salaryExpectations, ofOne.workAuth]).toEqual([
        { KR: kept, ...(note !== undefined && { CA: { currency: "", note } }) }, { US: none, ...(note !== undefined && { CA: { ...none, notes: note } }) },
      ]);
      for (const whole of [made, ofOne]) expect(wholeProfile(frozen(whole), usual())).toEqual(whole);
    });

  it("holds a text wherever its type promises one, and a yes or a no where the word for it stands", () => {
    for (const [value, words] of ODD.filter(([value]) => value !== undefined)) {
      const made = wholeProfile(frozen({
        name: value, email: value, sensitiveNote: value, noticePeriod: value, selfId: { gender: value, pronouns: "they" }, salaryExpectations: { CA: { currency: value, note: value, min: 5 } },
        workAuth: { CA: { status: value, formSentence: value, permitType: value, notes: value, needsSponsorship: "no" }, US: { needsSponsorship: "later" }, KR: {} },
      }), usual());
      const { CA } = made.workAuth, texts = [made.name, made.email, made.sensitiveNote, made.salaryExpectations.CA.currency, CA.status, CA.formSentence];
      const maybe = [made.noticePeriod, made.selfId?.gender, made.salaryExpectations.CA.note, CA.permitType, CA.notes];
      expect(texts.every((text) => typeof text === "string" && words.every((word) => text.includes(word)))).toBe(true);
      expect(maybe.every((text) => (value === null ? text === undefined : typeof text === "string" && words.every((word) => text.includes(word))))).toBe(true);
      expect([made.selfId?.pronouns, made.salaryExpectations.CA.min, CA.needsSponsorship, made.workAuth.US, made.workAuth.KR]).toEqual(["they", 5, false, { ...none, needsSponsorship: "later" }, none]);
    }
  });

  it.each<[unknown, unknown[]]>([[undefined, []], [null, []], ["647 555 0100", ["647 555 0100"]], [{ label: "KR" }, [{ label: "KR" }]], [[null, 5, []], [null, 5, []]]])("has what stands in place of a list as its one entry: %j", (value, list) => {
    for (const name of ["phones", "addresses", "links", "education", "employment"] as const) {
      const stored = frozen({ [name]: value }), made = wholeProfile(stored, usual());
      expect(made).toEqual({ ...usual(), [name]: list });
      expect(wholeProfile(made, usual())).toEqual(made);
    }
  });
});
