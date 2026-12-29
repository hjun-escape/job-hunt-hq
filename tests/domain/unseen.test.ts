import { describe, it, expect } from "vitest";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { applyStatusChange, findStatus } from "../../src/domain/status";
import type { CollectionName } from "../../src/domain/types";
import { changedFields, replacesUnseen, seenDuring, withChange, type Ticks } from "../../src/domain/unseen";
import { whole } from "../../src/domain/whole";
import { frozen, FULL, ODD, shown } from "./full";

/** What the page showed, what the storage holds by now, what is to be stored, and what this window stored last, if anything. */
type Case = [says: string, seen: object, held: object, next: object, mine?: object];

const cases = (title: string, is: boolean, rows: Case[]) =>
  it.each(rows)(`${title}: %s`, (_, seen, held, next, mine) => {
    expect(replacesUnseen(frozen(seen), frozen(held), frozen(next), mine && frozen(mine))).toBe(is);
  });

describe("a field", () => {
  cases("goes over what the person has not seen", true, [
    ["another stage", { statusId: "applied" }, { statusId: "rejected" }, { statusId: "interviewing" }],
    ["a text where there was none", {}, { city: "Oslo" }, { city: "Lima" }],
    ["a text that was removed", { city: "Oslo" }, {}, { city: "Lima" }],
    ["and back to what the page still shows", { city: "Oslo" }, { city: "Lima" }, { city: "Oslo" }],
    ["to be emptied", { notes: "Warm" }, { notes: "Warm, and loud" }, { notes: "" }],
    ["to go", { city: "Oslo" }, { city: "Lima" }, {}],
    ["neither here nor in what this window stored last", { title: "Baker" }, { title: "Miller" }, { title: "Cook" }, { title: "Head baker" }],
    ["a yes that was a no", { needsSponsorship: false }, { needsSponsorship: true }, { needsSponsorship: null }],
    ["a no where nobody knew", { needsSponsorship: null }, { needsSponsorship: false }, { needsSponsorship: true }],
    ["and one where nobody knew what is offered", {}, { sponsorshipOffered: false }, { sponsorshipOffered: true }],
    ["a yes that was nothing", { nextActionWaiting: false }, { nextActionWaiting: true }, { nextActionWaiting: false }],
    ["one of two", { title: "Baker", city: "Oslo" }, { title: "Baker", city: "Lima" }, { title: "Cook", city: "Oslo" }],
    ["the version of a file, which is a text of the person's own", { version: "v1" }, { version: "v2" }, { version: "v3" }],
    ["the word unknown, which is a text like any other", { notes: "" }, { notes: "unknown" }, { notes: "Ask Noor" }],
    ["a no in a field that nobody knows", {}, { remote: false }, { remote: true }],
    ["a no under a name that every object has", {}, { constructor: false }, { constructor: true }],
    ["a no in place of a text", { city: "" }, { city: false }, { city: "Lima" }],
    // Names that every object has.
    ["one with a strange name", {}, { constructor: "a" }, { constructor: "b" }],
  ]);
  cases("goes over nothing else", false, [
    ["the storage holds what the page shows", { statusId: "applied" }, { statusId: "applied" }, { statusId: "interviewing" }],
    ["the same is chosen there", { statusId: "applied" }, { statusId: "rejected" }, { statusId: "rejected" }],
    ["it was changed there, and here another one is", { title: "Baker", city: "Oslo" }, { title: "Baker", city: "Lima" }, { title: "Cook", city: "Lima" }],
    ["this window stored it itself, and the page shows late news", { title: "Baker" }, { title: "Head baker" }, { title: "Cook" }, { title: "Head baker" }],
    ["one field as the page shows it, and one as this window stored it", { title: "Baker", city: "Oslo" }, { title: "Cook", city: "Oslo" }, { title: "Chef", city: "Lima" }, { title: "Cook", city: "Rome" }],
    ["nothing is there in two ways", { city: "", tags: [], comp: null }, {}, { city: "Oslo", tags: ["bread"], comp: { min: 5 } }],
    ["nor the other way round", {}, { city: "", tags: [], comp: { note: "" } }, { city: "Oslo", tags: ["bread"], comp: { min: 5 } }],
    ["one that only the page has", { city: "Oslo" }, {}, {}],
    ["a no is written there where nothing was, which is the same for a tick", {}, { nextActionWaiting: false }, { nextActionWaiting: true }],
    ["and the other way round", { nextActionWaiting: false }, {}, { nextActionWaiting: true }],
    ["the same for the mark that nobody knows the day of applying", {}, { appliedDayUnknown: false }, { appliedDayUnknown: true }],
    ["and for a deadline of a whole day", { deadline: { at: "1" } }, { deadline: { at: "1", dateOnly: false } }, { deadline: { at: "2", dateOnly: true } }],
    ["this window has written a no on sponsorship itself", { needsSponsorship: null }, { needsSponsorship: false }, { needsSponsorship: true }, { needsSponsorship: false }],
  ]);
  cases("counts for nothing when the app works it out", false, [
    ["the time of the change", { updatedAt: "1" }, { updatedAt: "2" }, { updatedAt: "3" }],
    ["the time of closing", { closedAt: "1" }, { closedAt: "2" }, { closedAt: "3" }],
    ["the furthest stage", { maxStageRank: 1 }, { maxStageRank: 5 }, { maxStageRank: 3 }],
    ["the version of the settings", { schemaVersion: 1 }, { schemaVersion: 2 }, { schemaVersion: 3 }],
  ]);
});

describe("a part that is a record itself", () => {
  cases("is compared field by field", false, [
    ["two amounts of the pay", { comp: { min: 1, currency: "CAD" } }, { comp: { min: 2, currency: "CAD" } }, { comp: { min: 2, max: 9, currency: "CAD" } }],
    ["the first amount there, and another one here", {}, { comp: { min: 2 } }, { comp: { min: 2, max: 9 } }],
    ["the weights", { priorityWeights: { fit: 1, desire: 1 } }, { priorityWeights: { fit: 2, desire: 1 } }, { priorityWeights: { fit: 2, desire: 3 } }],
    ["two countries, and two answers on one", { sponsorship: { CA: { policy: "yes" } } }, { sponsorship: { CA: { policy: "yes", note: "Asked" }, KR: { policy: "no" } } }, { sponsorship: { CA: { policy: "no", note: "Asked" }, KR: { policy: "no" } } }],
    ["a policy that nobody knows, which was missing", { sponsorship: {} }, { sponsorship: { CA: { policy: "unknown" } } }, { sponsorship: { CA: { policy: "yes" } } }],
    ["and one that is missing now, beside a note", { sponsorship: { CA: { policy: "unknown", note: "Asked" } } }, { sponsorship: { CA: { note: "Asked" } } }, { sponsorship: { CA: { policy: "no", note: "Asked" } } }],
    ["a text that an import left in its place and that is its note now", { comp: "90k" }, { comp: { note: "90k", min: 5 } }, { comp: { note: "90k", min: 5, max: 9 } }],
  ]);
  cases("goes over what the person has not seen in it", true, [
    ["the same amount", { comp: { min: 1, max: 9 } }, { comp: { min: 2, max: 9 } }, { comp: { min: 3, max: 9 } }],
    ["one field deep down", { sponsorship: { CA: { policy: "yes" } } }, { sponsorship: { CA: { policy: "no" } } }, { sponsorship: { CA: { policy: "unknown" } } }],
    ["a policy that was unknown", { sponsorship: { CA: { policy: "unknown" } } }, { sponsorship: { CA: { policy: "no" } } }, { sponsorship: { CA: { policy: "yes" } } }],
    ["and one that is to be unknown", { sponsorship: {} }, { sponsorship: { CA: { policy: "no" } } }, { sponsorship: { CA: { policy: "unknown" } } }],
    ["a policy that is a bare no", { sponsorship: {} }, { sponsorship: { CA: { policy: false } } }, { sponsorship: { CA: { policy: "yes" } } }],
    ["the same beside a note", { sponsorship: { CA: { policy: "unknown" } } }, { sponsorship: { CA: { policy: false, note: "Told by the recruiter" } } }, { sponsorship: { CA: { policy: "yes", note: "Told by the recruiter" } } }],
    ["a bare no in place of a policy", { sponsorship: {} }, { sponsorship: { CA: false } }, { sponsorship: { CA: { policy: "yes" } } }],
    ["a bare no in place of an answer about oneself", { selfId: {} }, { selfId: { veteran: false } }, { selfId: { veteran: "Yes" } }],
    ["the word unknown in the note on a policy", { sponsorship: { CA: { policy: "yes" } } }, { sponsorship: { CA: { policy: "yes", note: "unknown" } } }, { sponsorship: { CA: { policy: "yes", note: "Ask Noor" } } }],
    ["a no on sponsorship where nobody knew", { workAuth: { CA: { needsSponsorship: null } } }, { workAuth: { CA: { needsSponsorship: false } } }, { workAuth: { CA: { needsSponsorship: true } } }],
    ["a rate that goes", { fxRates: { USD: 1.3 } }, { fxRates: { USD: 1.4 } }, { fxRates: {} }],
    ["all of it goes", { deadline: { at: "1", tz: "Asia/Seoul" } }, { deadline: { at: "2", tz: "Asia/Seoul" } }, {}],
    ["it was removed there", { deadline: { at: "1", tz: "Asia/Seoul" } }, {}, { deadline: { at: "2", tz: "Asia/Seoul" } }],
    ["a text in place of it", { comp: { min: 1 } }, { comp: { min: 2 } }, { comp: "90k" }],
    ["it in place of a text", { comp: "80k" }, { comp: "90k" }, { comp: { min: 1 } }],
  ]);
  cases("may hold a name that is worked out in the record around it", true, [["", { file: { updatedAt: "1" } }, { file: { updatedAt: "2" } }, { file: { updatedAt: "3" } }]]);
});

describe("a list", () => {
  const [CA, KR, US] = ["CA", "KR", "US"].map((label, i) => ({ label, value: `${i}` }));
  cases("goes over what the person has not seen", true, [
    ["without an entry that is new there", { tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["a"] }],
    ["without that, and with one more", { tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["a", "c"] }],
    ["with one again that is gone there", { tags: ["a", "b"] }, { tags: ["a"] }, { tags: ["a", "b", "c"] }],
    ["with one again that was the only one", { tags: ["a"] }, { tags: [] }, { tags: ["a", "c"] }],
    ["none at all", { tags: ["a"] }, { tags: ["b"] }, {}],
    ["a number that was changed there", { phones: [CA] }, { phones: [{ ...CA, value: "5" }] }, { phones: [{ ...CA, value: "6" }] }],
    ["without the second of two that are alike", { phones: [CA] }, { phones: [CA, CA] }, { phones: [KR] }],
    ["also beside what this window has stored", { tags: ["a"] }, { tags: ["a", "b", "c"] }, { tags: ["a", "b"] }, { tags: ["a", "b"] }],
    ["also when this window had the one that is gone", { tags: ["a", "b"] }, { tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["b", "a"] }],
    ["a text in place of the list", { tags: ["a"] }, { tags: ["b"] }, { tags: "c" }],
  ]);
  cases("goes over nothing else", false, [
    ["one more than there", { tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["a", "b", "c"] }],
    ["the first one of all", {}, {}, { tags: ["a"] }],
    ["the first one here, beside the first one there", { tags: [] }, { tags: ["b"] }, { tags: ["b", "a"] }],
    ["without one that the page shows", { tags: ["a", "b"] }, { tags: ["a", "b", "c"] }, { tags: ["b", "c"] }],
    ["in another order", { tags: ["a", "b"] }, { tags: ["b", "a", "c"] }, { tags: ["c", "a", "b"] }],
    ["a row that the page shows, changed here", { phones: [CA, KR] }, { phones: [CA, KR, US] }, { phones: [CA, { ...KR, value: "7" }, US] }],
    ["one of two that are alike, of which the page shows one", { phones: [CA] }, { phones: [CA, CA] }, { phones: [CA, KR] }],
    ["one that this window has added, where the page shows late news", { tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["a"] }, { tags: ["a", "b"] }],
    ["one that this window has taken out, and adds again", { tags: ["a", "b"] }, { tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["a"] }],
    ["one again that this window has taken out itself, beside one that is new there", { t: ["a"] }, { t: ["b"] }, { t: ["a", "b"] }, { t: [] }],
    ["one row whose parts stand in another order there", { t: [{ a: 1, b: 2 }] }, { t: [{ b: 2, a: 1 }, "x"] }, { t: ["x"] }],
    ["a row whose note became nothing there", { phones: [{ ...CA, note: "" }] }, { phones: [{ ...CA, note: null }] }, { phones: [KR] }],
    ["and the other way round", { phones: [{ ...CA, note: null }] }, { phones: [CA] }, { phones: [{ ...CA, value: "7" }] }],
    ["a row that is new there, and that says of its ticks that they are not set", { t: [CA] }, { t: [CA, { ...KR, archived: false, done: false }] }, { t: [CA, { ...KR, archived: false, done: false }, US] }],
    ["one that says so there and not on the page", { t: [KR] }, { t: [{ ...KR, archived: false, done: false }] }, { t: [CA] }],
    ["and one that says so only on the page", { t: [{ ...KR, archived: false, done: false }] }, { t: [KR] }, { t: [CA] }],
    ["a row with nothing in it, more or less", { phones: [{ label: "", value: "" }] }, { phones: [CA] }, { phones: [CA, { label: "", value: "" }] }],
  ]);

  const [JR, SR] = [{ id: "junior", label: "Junior" }, { id: "senior", label: "Senior" }];
  const levels = (...list: object[]) => ({ pickLists: { levels: list } });
  cases("with ids goes over what the person has not seen", true, [
    ["the same name of the same entry", levels(JR, SR), levels({ ...JR, label: "Starter" }, SR), levels({ ...JR, label: "Beginner" }, SR)],
    ["an entry that was changed there and goes here", levels(JR, SR), levels({ ...JR, label: "Starter" }, SR), levels(SR)],
    ["an entry that is new there", levels(JR), levels(JR, SR), levels(JR)],
    ["one that is gone there, as it was", levels(JR, SR), levels(JR), levels(JR, SR)],
    ["one that is gone there, changed here", levels(JR, SR), levels(JR), levels(JR, { ...SR, label: "Lead" })],
    ["a tick that is taken away here and was just set there", { list: [{ id: "a", text: "Loaf", done: false }] }, { list: [{ id: "a", text: "Loaf", done: true }] }, { list: [{ id: "a", text: "Loaf", done: false }] }],
    ["the same where nothing is written for no", levels(JR, SR), levels({ ...JR, archived: true }, SR), levels(JR, SR)],
    ["two with one id, of which the page shows one", levels(JR), levels(JR, { ...JR, label: "Starter" }), levels(JR)],
  ]);
  cases("with ids goes over nothing else", false, [
    ["the name there, and the color here", levels(JR, SR), levels({ ...JR, label: "Starter" }, SR), levels({ ...JR, label: "Starter", color: "red" }, SR)],
    ["another entry", levels(JR, SR), levels({ ...JR, label: "Starter" }, SR), levels({ ...JR, label: "Starter" })],
    ["one more than there", levels(JR), levels(JR, SR), levels(JR, SR, { id: "lead", label: "Lead" })],
    ["the other way round", levels(JR, SR), levels(JR, SR, { id: "lead" }), levels({ id: "lead" }, SR, JR)],
    ["a tick on an item whose text was changed there", { list: [{ id: "a", text: "Loaf", done: false }] }, { list: [{ id: "a", text: "Bun", done: false }] }, { list: [{ id: "a", text: "Bun", done: true }] }],
    ["a tick where a no is written now", { list: [{ id: "a", text: "Loaf" }] }, { list: [{ id: "a", text: "Loaf", done: false }] }, { list: [{ id: "a", text: "Loaf", done: true }] }],
    ["an entry that was archived there and brought back", levels(JR, SR), levels({ ...JR, archived: false }, SR), levels({ ...JR, archived: true }, SR)],
    ["and one without that no by now", levels({ ...JR, archived: false }), levels(JR), levels({ ...JR, archived: true })],
    ["what this window has renamed itself", levels(JR), levels({ ...JR, label: "Starter" }), levels({ ...JR, label: "Beginner" }), levels({ ...JR, label: "Starter" })],
  ]);
});

describe("odd values", () => {
  const values = ODD.map(([value]) => value).concat([[{ id: null }, { id: 5 }, { id: { a: 1 } }, "x", null, [1]]]);

  it("never throw, whatever stands in a field", () => {
    for (const seen of values) for (const held of values) for (const next of values) for (const mine of values) {
      const field = (tags: unknown) => frozen({ tags });
      expect(typeof replacesUnseen(field(seen), field(held), field(next), field(mine))).toBe("boolean");
    }
  });

  it("nor in place of all of it", () => {
    const [full] = [frozen({ ...FULL.applications })], odd = values as object[];
    for (const one of odd) for (const args of [[one, full, full], [full, one, full], [full, full, one], [full, full, full, one], [one, one, one, one]] as Parameters<typeof replacesUnseen>[]) {
      expect([shown(one), typeof replacesUnseen(...args)]).toEqual([shown(one), "boolean"]);
    }
    expect(replacesUnseen({ city: "Oslo" }, { city: "Lima" }, { city: "Rome" }, null as unknown as undefined)).toBe(true);
  });

  it("are no change by somebody once they are whole", () => {
    for (const list of Object.keys(FULL) as CollectionName[]) {
      const odd = { title: 5, name: 5, tags: "bread", prepChecklist: ["Loaf"], sources: "https://example.com", activity: "Sent it" };
      const [seen, held] = [whole(list, "x", odd), whole(list, "x", structuredClone(odd))];
      expect([list, replacesUnseen(seen, held, { ...held, notes: "New", title: "Cook", name: "Oakline", tags: [], sources: [] })]).toEqual([list, false]);
    }
  });
});

describe("a whole document", () => {
  it("of each kind may be changed in every field that the page shows as it is stored", () => {
    for (const [list, record] of Object.entries(FULL)) for (const field of Object.keys(record)) {
      expect([list, field, replacesUnseen(record, structuredClone(record), { ...record, [field]: "other" })]).toEqual([list, field, false]);
    }
    const settings = defaultSettings("UTC", "1"), profile = defaultProfile("1");
    expect(replacesUnseen(settings, settings, { ...settings, homeTz: "Asia/Seoul", pickLists: { ...settings.pickLists, levels: [] } })).toBe(false);
    expect(replacesUnseen(profile, profile, { ...profile, name: "Noor Haddad", phones: [{ label: "CA", value: "1" }] })).toBe(false);
  });

  it("says so for a stage that was changed there, and not for the times that go with it", () => {
    const settings = defaultSettings("UTC", "1"), stage = (id: string) => findStatus(settings, id)!;
    const seen = { ...FULL.applications, statusId: "applied", activity: [] }, elsewhere = applyStatusChange(seen, stage("rejected"), "2", "Mail");
    expect(replacesUnseen(seen, elsewhere, applyStatusChange(elsewhere, stage("final"), "3"))).toBe(true);
    const note = { ...elsewhere, statusId: "applied" };
    expect(replacesUnseen(seen, note, { ...applyStatusChange(note, stage("final"), "3"), closedReasonId: note.closedReasonId })).toBe(false);
  });
});

const row = (id: string, label: string) => ({ id, label });

describe("what somebody sees while a change of theirs is on its way", () => {
  it.each<[says: string, then: unknown, now: unknown, held: unknown, next: unknown, sees: unknown]>([
    ["what they saw then, where it is, and the news beside it", { min: 1, max: 5 }, { min: 2, max: 9 }, { min: 1, max: 5 }, { min: 6, max: 5 }, { min: 1, max: 9 }],
    ["nothing new where there was nothing", {}, { city: "Oslo", team: "Mills" }, {}, { city: "Lima" }, { team: "Mills" }],
    ["the news about another entry", [row("a", "A"), row("b", "B")], [row("a", "A2"), row("b", "B2"), row("c", "C")], [row("a", "A"), row("b", "B")], [row("a", "A1"), row("b", "B")], [row("a", "A"), row("b", "B2"), row("c", "C")]],
    ["a row that has come since, and not that the changed one is gone", ["a", "b"], ["b", "c"], ["a", "b"], ["x", "b"], ["b", "c", "a"]],
    ["that a row has gone since", ["a", "b"], ["a"], ["a", "b"], ["x", "b"], ["a"]],
    ["all the news, when it changes nothing", { city: "Oslo" }, { city: "Lima" }, { city: "Oslo" }, { city: "Oslo" }, { city: "Lima" }],
  ])("is %s", (_, then, now, held, next, sees) => {
    const is = seenDuring(frozen(then) as object, frozen(now) as object, frozen(held) as object, frozen(next) as object);
    expect(Array.isArray(is) ? new Set(is) : is).toEqual(Array.isArray(sees) ? new Set(sees) : sees);
  });

  it("never throws, whatever stands there", () => {
    const values = ODD.map(([value]) => value) as object[];
    for (const then of values) for (const now of values) for (const next of values) expect(() => seenDuring(frozen(then), frozen(now), frozen(now), frozen(next))).not.toThrow();
  });
});

describe("what somebody knows after a change of their own", () => {
  it.each<[says: string, seen: unknown, held: unknown, next: unknown, knows: unknown, mine?: unknown]>([
    ["the new words, and not what was changed beside them", { min: 1 }, { min: 1, max: 9 }, { min: 6, max: 9 }, { min: 6 }],
    ["what they still see, where the change did nothing", { min: 1, max: 5 }, { min: 1, max: 9 }, { min: 6, max: 9 }, { min: 6, max: 5 }],
    ["a text in place of a record", { min: 1 }, { min: 1 }, "90k", "90k"],
    ["a record in place of a text", "90k", "90k", { min: 1 }, { min: 1 }],
    ["the first of all", undefined, undefined, { CA: { policy: "yes" } }, { CA: { policy: "yes" } }],
    ["one more, and not another one", ["a"], ["a", "b"], ["a", "b", "c"], ["a", "c"]],
    ["one less, and not another one", ["a", "b"], ["a", "b", "c"], ["b", "c"], ["b"]],
    ["one of two that are alike", ["a", "a"], ["a", "a"], ["a"], ["a"]],
    ["one that was changed", [{ label: "CA" }], [{ label: "CA" }, { label: "KR" }], [{ label: "US" }, { label: "KR" }], [{ label: "US" }]],
    ["the name of an entry, and not its new color", [row("a", "A"), row("b", "B")], [{ ...row("a", "A"), color: "red" }, row("b", "B2")], [{ ...row("a", "A1"), color: "red" }, row("b", "B2")], [row("a", "A1"), row("b", "B")]],
    ["an entry that is new, and one that is gone", [row("a", "A")], [row("a", "A"), row("b", "B")], [row("b", "B"), row("c", "C")], [row("c", "C")]],
    ["nothing where there is nothing", ["a"], ["a"], [], undefined],
    ["what they still see, also where it is gone by now", { min: 1, note: "Net" }, { min: 1 }, { min: 6 }, { min: 6, note: "Net" }],
    ["their earlier change too, which the page does not show again yet", { min: 1 }, { min: 6, max: 9 }, { min: 6, max: 8 }, { min: 6, max: 8 }, { min: 6 }],
    ["and that they took something away", { min: 1, note: "Net" }, { min: 1 }, { min: 2 }, { min: 2 }, { min: 1 }],
    ["an earlier entry of theirs too", ["a"], ["a", "b", "x"], ["a", "b", "x", "c"], ["a", "b", "c"], ["a", "b"]],
    ["and that they took one out", ["a", "b"], ["a", "x"], ["a", "x", "c"], ["a", "c"], ["a"]],
    // One field by itself does not say what a no means in it.
    ["their own no", null, null, false, false],
  ])("is %s", (_, seen, held, next, knows, ...mine) => {
    expect(withChange(frozen([seen, ...mine]), frozen(held), frozen(next))).toEqual(knows);
  });

  it("never throws, whatever stands there", () => {
    const values = ODD.map(([value]) => value).concat([[{ id: null }, { id: 5 }, { id: 5 }, "x", null, [1]]]);
    for (const seen of values) for (const held of values) for (const next of values) expect(() => withChange(frozen([seen, held]), frozen(held), frozen(next))).not.toThrow();
  });

  it("is about the fields that it has changed", () => {
    expect(changedFields(frozen({ a: 1, b: [1], c: 5 }), frozen({ a: 1, b: [2], d: 6 }))).toEqual(["b", "c", "d"]);
  });
});

// The typecheck reads these. When they run, there is nothing left to see of the types.
describe("the list of the ticks", () => {
  interface Job { title: string; warm?: boolean; items: { done: boolean }[]; needs: boolean | null }

  it("has each field that is yes or no and nothing else, and no other", () => {
    const all: Ticks<Job> = { warm: true, done: true };
    // @ts-expect-error: "done" is missing.
    const less: Ticks<Job> = { warm: true };
    // @ts-expect-error: "needs" has three answers.
    const more: Ticks<Job> = { warm: true, done: true, needs: true };
    expect([all, less, more].map((ticks) => Object.keys(ticks).length)).toEqual([2, 1, 3]);
  });

  it("has them also beside a list of yes and no under any name, which is not in it", () => {
    type WithAny = Job | { consents: Record<string, boolean>; rounds: Record<string, { late: boolean }> };
    const all: Ticks<WithAny> = { warm: true, done: true, late: true };
    // @ts-expect-error: "done" is missing.
    const less: Ticks<WithAny> = { warm: true, late: true };
    // @ts-expect-error: "consents" is no tick, and neither is a name in it.
    const more: Ticks<WithAny> = { warm: true, done: true, late: true, mail: true };
    expect([all, less, more].map((ticks) => Object.keys(ticks).length)).toEqual([3, 2, 4]);
  });

  it("has the ones that a record names itself beside any other name, as a company does with what it says of the countries", () => {
    type Both = { rounds: Record<string, { late: boolean }> & { agreed?: boolean; last?: { online: boolean } } };
    const all: Ticks<Both> = { late: true, agreed: true, online: true };
    // @ts-expect-error: "agreed" is missing.
    const less: Ticks<Both> = { late: true, online: true };
    // @ts-expect-error: "online" is missing, further down.
    const above: Ticks<Both> = { late: true, agreed: true };
    // @ts-expect-error: "late" is missing, which stands under any name.
    const named: Ticks<Both> = { agreed: true, online: true };
    // @ts-expect-error: "mail" is one of those any names.
    const more: Ticks<Both> = { late: true, agreed: true, online: true, mail: true };
    expect([all, less, above, named, more].map((ticks) => Object.keys(ticks).length)).toEqual([3, 2, 2, 2, 4]);
  });

  it("cannot be written where one of them is a question in another record", () => {
    // @ts-expect-error: a No in `done` of the profile would count as nothing.
    const asked: Ticks<Job | { done?: boolean | null }> = { warm: true, done: true };
    // @ts-expect-error: here too, also deeper down.
    const inside: Ticks<Job | { forms: Record<string, { warm: boolean | "later" }> }> = { warm: true, done: true };
    // @ts-expect-error: and beside any other name.
    const beside: Ticks<Job | { rounds: Record<string, { late: boolean }> & { done?: boolean | null } }> = { warm: true, done: true, late: true };
    expect([asked, inside, beside].map((ticks) => Object.keys(ticks).length)).toEqual([2, 2, 3]);
  });
});
