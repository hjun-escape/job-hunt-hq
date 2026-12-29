import { describe, it, expect } from "vitest";
import { changeOf, FIELD_GROUPS, readChange, STAGE_FIELDS, STEP_FIELDS, storeChange, takeBack, type FieldChange } from "../../src/domain/changes";
import { dayAsInstant } from "../../src/domain/dates";
import { sameJson } from "../../src/domain/json";
import { ACTIVITY_CAP, appendActivity, applyStatusChange, findStatus } from "../../src/domain/status";
import type { ActivityEntry, Application, StatusEntry } from "../../src/domain/types";
import { app, byDay, onDay, settings, step } from "./made";

const NOW = "2026-12-25T14:00:00.000Z";
const LATER = "2026-12-25T15:00:00.000Z";
const STAGE = STAGE_FIELDS;
const STEP = STEP_FIELDS;
const find = (id: string) => findStatus(settings, id) as StatusEntry;
const freeze = <T,>(value: T): T => {
  if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};
const to = (job: Application, id: string, at = NOW): Application => freeze(applyStatusChange(job, find(id), at));
/** The job with its log in the order of the times. An import and a mail order it by day, see `byDay`. */
const inOrder = (job: Application): Application => freeze({ ...job, activity: [...job.activity].sort((a, b) => a.at.localeCompare(b.at)) });
/** A change as it comes back out of a record. */
const fromStorage = (change: FieldChange) => freeze(readChange(JSON.parse(JSON.stringify(storeChange(change))))) as FieldChange;

const sable = freeze(app("Sable Media", "preparing", step("Tailor resume", "2026-12-17")));
const applied = freeze({ ...to(sable, "applied"), appliedAt: "2026-12-25" });
const change = freeze(changeOf(sable, applied, [...STAGE]));

/** One entry a minute: a change of stage for each "m" and a note for each "n". */
const log = (kinds: string): ActivityEntry[] =>
  [...kinds].map((kind, n) => ({ at: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString(), type: kind === "m" ? "status" : "note", text: `${kind}${n}` }));
const withLog = (activity: unknown): Application => freeze({ ...sable, activity: activity as ActivityEntry[] });

describe("what an action changed", () => {
  it("names only the fields that differ, and the entry that came", () => {
    expect(change).toEqual({
      fields: { statusId: { from: "preparing", to: "applied" }, maxStageRank: { from: 2, to: 3 }, appliedAt: { from: undefined, to: "2026-12-25" } },
      beside: { appliedDayUnknown: undefined, closedAt: undefined, closedReasonId: undefined },
      activity: { entry: { at: NOW, type: "status", from: "preparing", to: "applied" } },
    });
    expect([changeOf(sable, sable, [...STAGE]), changeOf(sable, { ...sable, tags: [...sable.tags] }, ["tags"])]).toEqual([{ fields: {} }, { fields: {} }]);
  });

  it("takes the whole group, whichever of its fields it is asked for", () => {
    const rejected = to(applied, "rejected", LATER), whole = changeOf(applied, rejected, [...STAGE]);
    expect([Object.keys(whole.fields), Object.keys(whole.beside ?? {})]).toEqual([["statusId", "closedAt"], ["maxStageRank", "appliedAt", "appliedDayUnknown", "closedReasonId"]]);
    for (const name of STAGE) expect(changeOf(applied, rejected, [name])).toStrictEqual(whole);
    expect(takeBack(rejected, changeOf(applied, rejected, ["statusId"]))).toEqual({ next: { ...applied, updatedAt: LATER }, kept: [] });
    const task = freeze({ ...sable, nextAction: "Send the portfolio", nextActionDue: "2027-01-15" }), steps = changeOf(sable, task, [...STEP]);
    expect([Object.keys(steps.fields), Object.keys(steps.beside ?? {})]).toEqual([["nextAction", "nextActionDue"], ["nextActionWaiting"]]);
    for (const name of STEP) expect(changeOf(sable, task, [name])).toStrictEqual(steps);
    // Only the groups that are asked for.
    expect(changeOf(sable, { ...task, statusId: "applied", team: "Data" }, ["nextActionDue"])).toEqual(steps);
  });

  it("takes the fields of the stage also when nobody asks for them, where the action wrote a status line", () => {
    const saved = freeze(app("Sable Media")), sent = freeze({ ...to(saved, "applied"), team: "Data" });
    const came = fromStorage(changeOf(saved, sent, ["team"]));
    expect(came).toStrictEqual(changeOf(saved, sent, ["team", ...STAGE]));
    expect(Object.keys(came.fields)).toEqual(["team", "statusId", "maxStageRank"]);
    expect(takeBack(sent, came)).toEqual({ next: { ...saved, updatedAt: NOW }, kept: [] });
    // Any other entry says nothing about the stage.
    const noted = appendActivity({ ...saved, team: "Data", appliedDayUnknown: true }, { type: "note", text: "Called" }, NOW);
    expect(Object.keys(changeOf(saved, noted, ["team"]).fields)).toEqual(["team"]);
  });

  it("notes what it left in the other fields of a group", () => {
    const task = { ...sable, nextAction: "Send the portfolio", team: "Data" };
    expect(Object.keys(changeOf(sable, task, ["nextAction", "team"]).beside ?? {})).toEqual(["nextActionDue", "nextActionWaiting"]);
    const both = Object.keys(changeOf(sable, { ...applied, nextAction: "Ask why" }, [...STAGE, ...STEP]).beside ?? {});
    expect(both).toEqual(["appliedDayUnknown", "closedAt", "closedReasonId", "nextActionDue", "nextActionWaiting"]);
    expect("beside" in changeOf(sable, task, ["team"])).toBe(false);
  });

  it("names neither the log as a field nor the time of the write, also when it is asked to", () => {
    expect(changeOf(sable, applied, Object.keys(applied) as (keyof Application)[])).toEqual(change);
  });

  it("throws when an action added more than one entry", () => {
    const two = appendActivity(applied, { type: "note", text: "They called" }, LATER);
    expect(() => changeOf(sable, two, [...STAGE])).toThrow("at most one entry");
  });

  it("names the fields that belong together", () => {
    expect(FIELD_GROUPS).toEqual([["statusId", "maxStageRank", "appliedAt", "appliedDayUnknown", "closedAt", "closedReasonId"], ["nextAction", "nextActionDue", "nextActionWaiting"]]);
  });
});

describe("taking a change back", () => {
  it("takes all of it back, and a field that was not there is gone again", () => {
    const { next, kept } = takeBack(applied, change);
    expect([next, kept, "appliedAt" in next]).toEqual([{ ...sable, updatedAt: NOW }, [], false]);
  });

  it("keeps what was written since", () => {
    const note = { at: LATER, type: "note" as const, text: "They called" };
    expect(takeBack({ ...applied, notes: "New", activity: [...applied.activity, note] }, change)).toEqual({ next: { ...sable, notes: "New", activity: [note], updatedAt: NOW }, kept: [] });
  });

  it("moves stage, dates and closing back together or not at all", () => {
    const moved = to(applied, "screening", LATER);
    expect(takeBack(moved, change)).toEqual({ next: moved, kept: ["statusId", "maxStageRank", "appliedAt"] });
    const dated = { ...applied, appliedAt: "2026-12-24" };
    expect(takeBack(dated, change)).toEqual({ next: dated, kept: ["statusId", "maxStageRank", "appliedAt"] });
    const closed = to({ ...sable, closedReasonId: "no-reply" }, "rejected");
    const reopened = to(closed, "preparing", LATER);
    expect(takeBack(closed, changeOf(sable, closed, [...STAGE])).next).toEqual({ ...sable, updatedAt: NOW });
    expect(takeBack(reopened, changeOf(sable, closed, [...STAGE])).next).toEqual(reopened);
  });

  it("moves a step, its date and its waiting mark back together or not at all, apart from the stage", () => {
    const both = { ...applied, nextAction: "Wait for a reply", nextActionDue: "2027-01-08", nextActionWaiting: true };
    const all = changeOf(sable, both, [...STEP, ...STAGE]);
    expect(takeBack(both, all)).toEqual({ next: { ...sable, updatedAt: NOW }, kept: [] });
    expect(takeBack({ ...both, nextActionDue: "2027-01-15" }, all)).toEqual({
      next: { ...sable, nextAction: "Wait for a reply", nextActionDue: "2027-01-15", nextActionWaiting: true, updatedAt: NOW }, kept: [...STEP],
    });
    expect(takeBack({ ...both, statusId: "screening" }, all)).toEqual({
      next: { ...both, statusId: "screening", nextAction: "Tailor resume", nextActionDue: "2026-12-17", nextActionWaiting: undefined }, kept: ["statusId", "maxStageRank", "appliedAt"],
    });
  });

  it("moves every other field back on its own, and an entry that is no stage only when all fields went back", () => {
    const entry = { at: NOW, type: "note" as const, text: "Sent: Noor Haddad" };
    const sent = { ...sable, referrerContactId: "noor", team: "Data", activity: [entry] };
    const came = changeOf(sable, sent, ["referrerContactId", "team"]);
    expect(takeBack(sent, came)).toEqual({ next: sable, kept: [] });
    expect(takeBack({ ...sent, team: "Platform" }, came)).toEqual({ next: { ...sable, team: "Platform", activity: [entry] }, kept: ["team"] });
    expect(takeBack({ ...sent, team: undefined }, came)).toEqual({ next: sable, kept: [] });
    expect(takeBack(sent, changeOf(sable, { ...sable, activity: [entry] }, []))).toEqual({ next: { ...sent, activity: [] }, kept: [] });
  });

  it("works on any record, by content and not by the order of names", () => {
    const before = { id: "noor", lastContactedAt: "2026-11-22", comp: { min: 1, max: 2 } };
    const after = { ...before, lastContactedAt: "2026-12-25", comp: { min: 3, max: 4 } };
    expect(takeBack({ ...after, comp: { max: 4, min: 3 } }, changeOf(before, after, ["lastContactedAt", "comp"]))).toEqual({ next: before, kept: [] });
  });

  it("puts back values of the wrong kind as they were", () => {
    const odd = freeze({ ...sable, maxStageRank: "3rd" as never, activity: undefined as never });
    const next = to(odd, "applied");
    expect(takeBack(next, changeOf(odd, next, [...STAGE])).next).toEqual({ ...odd, activity: [], updatedAt: NOW });
    expect(takeBack({ ...applied, activity: "Called" as never }, change).next).toEqual({ ...sable, activity: "Called", updatedAt: NOW });
  });

  it("names only the entry of the action on a record whose activity is a text, and the text stays as a note", () => {
    const old = withLog("Called");
    const next = to(old, "applied");
    const came = changeOf(old, next, [...STAGE]);
    expect(came.activity).toEqual({ entry: { at: NOW, type: "status", from: "preparing", to: "applied" } });
    expect(takeBack(next, came)).toEqual({ next: { ...sable, activity: [{ at: sable.createdAt, type: "note", text: "Called" }], updatedAt: NOW }, kept: [] });
  });

  it("takes out the last of several entries that are alike", () => {
    const again = (job: Application) => appendActivity(job, { type: "note", text: "They called" }, NOW);
    const other: ActivityEntry = { at: NOW, type: "note", text: "Sent the slides" };
    const once = freeze({ ...again(sable), activity: [...again(sable).activity, other] });
    const twice = again(once);
    expect(takeBack(twice, changeOf(once, twice, [])).next).toEqual(once);
  });
});

const all = [...STAGE, ...STEP] as (keyof Application)[];
const undone = (now: Application, from: Application, to: Application) => takeBack(now, fromStorage(changeOf(from, to, all)));

describe("a group goes back whole or not at all", () => {
  const rejected = to(applied, "rejected", "2026-12-26T12:00:00.000Z");
  const reopened = to(rejected, "applied", "2026-12-27T12:00:00.000Z");
  const tailor = freeze({ ...sable, nextActionDue: "2026-12-28" });
  const send = freeze({ ...tailor, nextAction: "Send the portfolio" });

  it.each<[string, Application, Application, Application, string[]]>([
    ["a reason was picked after the rejection", { ...rejected, closedReasonId: "no-reply" }, applied, rejected, ["statusId", "closedAt"]],
    ["the applied date was typed after the move", { ...rejected, appliedAt: "2026-12-24" }, applied, rejected, ["statusId", "closedAt"]],
    ["the new step got a date", { ...send, nextActionDue: "2027-01-15" }, tailor, send, ["nextAction"]],
    ["the new step was marked as waiting", { ...send, nextActionWaiting: true }, tailor, send, ["nextAction"]],
    ["the job went on and came back", reopened, sable, applied, ["statusId", "maxStageRank", "appliedAt"]],
    ["the job went on, came back, and one of its fields is back", { ...reopened, appliedAt: undefined }, sable, applied, ["statusId", "maxStageRank"]],
  ])("stays when %s", (_, now, from, to, kept) => {
    const back = undone(freeze(now), from, to);
    expect(back.next).toEqual(now);
    expect([...back.kept].sort()).toEqual([...kept].sort());
  });

  it("goes back when only the other group or a note changed since", () => {
    const now = appendActivity({ ...rejected, nextAction: "Ask why" }, { type: "note", text: "Called" }, "2026-12-26T13:00:00.000Z");
    const { next, kept } = undone(now, applied, rejected);
    expect([next.statusId, next.closedAt, next.nextAction, next.activity.map((e) => e.type), kept]).toEqual(["applied", undefined, "Ask why", ["status", "note"], []]);
    // One press gave the job a stage and a step. Then the job went on, which says nothing about the step.
    const both = freeze({ ...applied, nextAction: "Ask why", nextActionDue: undefined });
    const later = to(both, "screening", LATER);
    expect(undone(later, sable, both)).toEqual({ next: { ...later, nextAction: "Tailor resume", nextActionDue: "2026-12-17" }, kept: ["statusId", "maxStageRank", "appliedAt"] });
  });

  it("takes a field that is back already as back", () => {
    const { next, kept } = undone({ ...applied, appliedAt: undefined }, sable, applied);
    expect([next.statusId, next.appliedAt, next.activity, kept]).toEqual(["preparing", undefined, [], []]);
  });

  it("leaves the log alone when the person moved the job back by hand", () => {
    const byHand = to(rejected, "applied", "2026-12-26T14:00:00.000Z");
    expect(undone(byHand, applied, rejected)).toEqual({ next: byHand, kept: [] });
  });

  it("gives back the record itself when nothing went back, also when nothing was kept", () => {
    const byHand = to(rejected, "applied", "2026-12-26T14:00:00.000Z"), noted = appendActivity(sable, { type: "note", text: "Called" }, NOW);
    const nothing: [Application, FieldChange, number][] = [
      [byHand, changeOf(applied, rejected, all), 0], // every field is back by hand
      [reopened, changeOf(sable, applied, all), 3], [sable, changeOf(sable, noted, all), 0],
      [freeze({ ...rejected, team: "Data" }), changeOf(sable, sable, all), 0], [withLog("Called"), changeOf(sable, noted, all), 0],
    ];
    for (const [now, change, count] of nothing) {
      const { next, kept } = takeBack(now, fromStorage(change));
      expect(next).toBe(now);
      expect(kept).toHaveLength(count);
    }
    // One of two groups went back, or only the line did.
    expect(undone(freeze({ ...rejected, nextAction: "Ask why" }), freeze({ ...rejected, nextAction: "Wait" }), freeze({ ...rejected, nextAction: "Ask why" })).next.nextAction).toBe("Wait");
    expect(takeBack(noted, changeOf(sable, noted, all)).next.activity).toEqual([]);
  });

  it("goes by the time of a move when the log does not hold the line of the action any more", () => {
    const move = (at: string): ActivityEntry => ({ at, type: "status", from: "rejected", to: "applied" });
    const since = (activity: ActivityEntry[]) => undone(freeze({ ...applied, activity }), sable, applied);
    const older = [null, move("2026-12-24T11:59:59.999Z"), move("soon"), "Called", { at: LATER, type: "note", text: "Called" }] as ActivityEntry[];
    expect([since(older).next.statusId, since(older).next.activity, since(older).kept]).toEqual(["preparing", older, []]);
    // Up to 26 hours older, it can still be a later one.
    for (const at of ["2026-12-24T12:00:00.000Z", NOW, LATER]) expect([since([move(at)]).next.statusId, since([move(at)]).kept.length]).toEqual(["applied", 3]);
  });

  it("sees a move behind an entry that is none itself", () => {
    const sent = freeze(appendActivity({ ...sable, appliedDayUnknown: true }, { type: "note", text: "Read from a mail" }, NOW));
    const now = to(to(sent, "saved", LATER), "preparing", LATER);
    expect(undone(sent, sable, sent)).toEqual({ next: { ...sable, updatedAt: NOW }, kept: [] });
    expect(undone(now, sable, sent)).toEqual({ next: now, kept: ["appliedDayUnknown"] });
  });

  it("goes by the fields and the log when a change does not say what stood beside them", () => {
    const { beside: _, ...bare } = change;
    expect(takeBack({ ...applied, closedReasonId: "no-reply" }, bare)).toEqual({ next: { ...sable, closedReasonId: "no-reply", updatedAt: NOW }, kept: [] });
    expect(takeBack(reopened, bare).next).toEqual(reopened);
  });

  it("puts back an empty text, 0, false and null as they were", () => {
    const from = { ...sable, team: "", maxStageRank: 0, nextActionWaiting: false, desire: null } as unknown as Application;
    const to = { ...from, team: "Data", maxStageRank: 3, nextActionWaiting: true, desire: 4 } as Application;
    const came = changeOf(from, to, [...all, "team", "desire"]);
    for (const taken of [came, fromStorage(came)]) expect(takeBack(to, taken).next).toStrictEqual(from);
  });

  it("does not name tags and a deadline that somebody put back by hand", () => {
    const from = freeze({ ...sable, tags: ["data", "remote"], ...onDay("2027-01-08") });
    const to = freeze({ ...from, tags: ["data"], ...onDay("2027-01-15"), reqId: "R-7" });
    const { deadline } = from as { deadline: { at: string; tz: string; dateOnly: boolean } };
    const byHand = freeze({ ...to, tags: ["data", "remote"], deadline: { dateOnly: deadline.dateOnly, tz: deadline.tz, at: deadline.at } });
    expect(takeBack(byHand, fromStorage(changeOf(from, to, ["tags", "deadline", "reqId"])))).toEqual({ next: from, kept: [] });
    // One that was not there before.
    const came = fromStorage(changeOf({ ...to, deadline: undefined }, to, ["tags", "deadline"]));
    const { deadline: _, ...without } = to;
    expect(takeBack(freeze(without), came)).toEqual({ next: without, kept: [] });
  });

  it("holds in any order of actions, and backwards all of it goes back", () => {
    for (let seed = 1; seed <= 400; seed++) play(seed * 7919);
  });

  it("holds also when some of the actions put their lines between others", () => {
    for (let seed = 1; seed <= 400; seed++) play(seed * 7919, true);
  });
});

describe("an action whose line stands between others", () => {
  // Both by hand. On the 25th somebody reads the mail of the 21st.
  const screening = to(to(sable, "applied", "2026-12-20T15:00:00.000Z"), "screening", "2026-12-22T15:00:00.000Z");
  const rejected = inOrder(to(screening, "rejected", "2026-12-21T15:00:00.000Z"));
  const came = changeOf(screening, rejected, all);
  const { later: _, ...line } = came.activity as NonNullable<FieldChange["activity"]>;
  const move = (at: string): ActivityEntry => ({ at, type: "status", from: "applied", to: "rejected" });
  /** The rejected job with one more move, which left every field as it was. */
  const wentOn = (at: string, activity = rejected.activity) => freeze({ ...rejected, activity: [...activity, move(at)] });
  const taken = [came, fromStorage(came)];

  it("goes back at once, and the log is as it was", () => {
    expect(rejected.activity.map((entry) => entry.to)).toEqual(["applied", "rejected", "screening"]);
    expect(came.activity).toStrictEqual({ entry: rejected.activity[1], later: 2 });
    expect(taken[1]).toStrictEqual(came);
    for (const change of taken) expect(takeBack(rejected, change)).toEqual({ next: { ...screening, updatedAt: rejected.updatedAt }, kept: [] });
  });

  it("stays when the job went on, also by a clock that is behind", () => {
    // Opened again, it has no day of closing any more, which is what it had before.
    for (const [now, kept] of [[wentOn(LATER), ["statusId", "closedAt"]], [wentOn("2026-12-20T13:00:00.000Z"), ["statusId", "closedAt"]], [to(rejected, "applied", LATER), ["statusId"]]] as const) {
      for (const change of taken) expect(takeBack(now, change)).toEqual({ next: now, kept });
    }
    // Also a move that has an earlier time than a line at the end.
    const last = to(applied, "rejected", LATER), behind = freeze({ ...last, activity: [...last.activity, move(NOW)] });
    expect(undone(behind, applied, last)).toEqual({ next: behind, kept: ["statusId", "closedAt"] });
  });

  it("goes by the same number when the log does not hold the line any more", () => {
    const [first, , last] = rejected.activity;
    for (const change of taken) {
      expect(takeBack(freeze({ ...rejected, activity: [first, last] }), change)).toEqual({ next: { ...screening, updatedAt: rejected.updatedAt }, kept: [] });
      expect(takeBack(wentOn(LATER, [first, last]), change).kept).toEqual(["statusId", "closedAt"]);
    }
  });

  it("notes the number only where it is not 0, and a change without it reads as none", () => {
    const called = changeOf(rejected, appendActivity(rejected, { type: "note", text: "Called" }, LATER), []);
    expect([change, called].map((made) => Object.keys(made.activity ?? {}))).toEqual([["entry"], ["entry"]]);
    expect(takeBack(rejected, { ...came, activity: line })).toEqual({ next: rejected, kept: ["statusId", "closedAt"] });
    expect(takeBack(applied, { ...change, activity: { ...change.activity!, later: 0 } })).toEqual(takeBack(applied, change));
  });

  it("counts only the changes of stage, also for an entry that is none itself", () => {
    const busy = appendActivity(screening, { type: "note", text: "Called" }, "2026-12-23T15:00:00.000Z");
    const marked = inOrder(appendActivity({ ...busy, appliedDayUnknown: true }, { type: "note", text: "Read from a mail" }, "2026-12-19T15:00:00.000Z"));
    const read = fromStorage(changeOf(busy, marked, all));
    expect(read.activity).toStrictEqual({ entry: marked.activity[0], later: 2 });
    expect(takeBack(marked, read)).toEqual({ next: { ...busy, updatedAt: marked.updatedAt }, kept: [] });
    expect(takeBack(freeze({ ...marked, activity: [...marked.activity, move(LATER)] }), read).kept).toEqual(["appliedDayUnknown"]);
  });
});

describe("whether the job went on after an action", () => {
  const saved = freeze(app("Sable Media"));
  /** What an import writes when only the day is known. By hand it is still earlier than that. */
  const noon = dayAsInstant("2026-12-25"), early = "2026-12-25T08:10:00.000Z", soonAfter = "2026-12-25T08:20:00.000Z";
  const line = (at: string, from = "rejected", to = "applied"): ActivityEntry => ({ at, type: "status", from, to });
  const plus = (job: Application, ...entries: ActivityEntry[]) => freeze({ ...job, activity: [...job.activity, ...entries] });
  /** The same job as it is, with its activity by the time, and with that turned around. */
  const anyOrder = (job: Application) => [job, inOrder(job), freeze({ ...job, activity: [...inOrder(job).activity].reverse() })];
  const both = (from: Application, to: Application) => { const came = changeOf(from, to, all); return [came, fromStorage(came)]; };

  it("sees a move by hand that is earlier than the noon of an import, before and after the activity is sorted", () => {
    const imported = to(saved, "screening", noon);
    const back = to(to(imported, "rejected", early), "screening", soonAfter);
    expect(inOrder(back).activity.map((entry) => entry.at)).toEqual([early, soonAfter, noon]);
    for (const now of anyOrder(back)) for (const change of both(saved, imported)) {
      const { next, kept } = takeBack(now, change);
      expect(next).toBe(now);
      expect(kept).toEqual(["statusId", "maxStageRank"]);
    }
  });

  it("does not take the noon of an import from before the action for a later move, once a mail has sorted the activity", () => {
    const imported = to(saved, "applied", noon), rejected = to(imported, "rejected", early);
    const mailed = appendActivity(rejected, { type: "note", text: "By an email of Dec 24" }, "2026-12-24T15:00:00.000Z");
    for (const now of anyOrder(mailed)) for (const change of both(imported, rejected)) {
      const { next, kept } = takeBack(now, change);
      expect([next.statusId, next.closedAt, kept]).toEqual(["applied", undefined, []]);
      expect(next.activity).toEqual(now.activity.filter((entry) => entry.at !== early));
    }
  });

  it.each([["between the lines", "2026-12-18T15:00:00.000Z"], ["before them", "2026-12-03T15:00:00.000Z"]])("does not count a line of last week that a mail adds %s, without a change of the stage", (_, at) => {
    const preparing = to(saved, "preparing", "2026-12-10T15:00:00.000Z"), sent = to(preparing, "applied");
    for (const now of anyOrder(plus(sent, line(at, "saved", "preparing")))) for (const change of both(preparing, sent)) {
      const { next, kept } = takeBack(now, change);
      expect([next.statusId, kept, next.activity]).toEqual(["preparing", [], now.activity.filter((entry) => entry.at !== NOW)]);
      // And once more on top of it, the job went on.
      const more = plus(now, line(LATER));
      expect(takeBack(more, change).next).toBe(more);
    }
  });

  it("sees one more move that left the stage as it was, on a device whose clock is five minutes behind", () => {
    for (const now of anyOrder(plus(applied, line("2026-12-25T13:55:00.000Z")))) for (const change of both(sable, applied)) {
      const { next, kept } = takeBack(now, change);
      expect(next).toBe(now);
      expect(kept).toEqual(["statusId", "maxStageRank", "appliedAt"]);
    }
  });

  it("goes back when a line that came after it was taken back before", () => {
    const mailed = plus(applied, line(LATER, "preparing", "applied"));
    expect(takeBack(mailed, change).next).toBe(mailed);
    for (const mail of both(applied, mailed)) {
      const without = freeze(takeBack(mailed, mail).next);
      expect(without).toEqual(applied);
      expect(takeBack(without, change)).toEqual({ next: { ...sable, updatedAt: NOW }, kept: [] });
    }
    // And one whose line was there already when the action noted its own.
    const rejected = to(mailed, "rejected", soonAfter);
    for (const [now, ...left] of [[rejected, mailed.activity], [{ ...rejected, activity: rejected.activity.filter((entry) => entry.at !== LATER) }, applied.activity]] as const) {
      for (const change of both(mailed, rejected)) {
        const { next, kept } = takeBack(freeze(now), change);
        expect([next.statusId, [next.activity], kept]).toEqual(["applied", left, []]);
      }
    }
  });

  it("takes the right one of several lines that are alike, and counts the others the same way when it is asked", () => {
    const twin = line(noon), note: ActivityEntry = { at: noon, type: "note", text: "Called" };
    for (const activity of [[twin], [twin, note], [note, twin, twin], [twin, note, line(LATER), twin]]) {
      const before = plus(sable, ...activity), after = plus(before, twin);
      for (const change of both(before, after)) {
        expect(change).toStrictEqual({ fields: {}, activity: { entry: twin, later: before.activity.filter(({ type }) => type === "status").length } });
        expect(takeBack(after, change)).toEqual({ next: before, kept: [] });
        for (const more of anyOrder(plus(after, twin))) expect(takeBack(more, change).next).toBe(more);
      }
    }
    // The same for an action that changed the stage.
    const imported = to(plus(saved, line(noon, "saved", "applied")), "applied", noon), change = changeOf({ ...saved, activity: [imported.activity[0]] }, imported, all);
    expect(change.activity).toStrictEqual({ entry: imported.activity[1], later: 1 });
    expect(takeBack(imported, change).next.activity).toEqual([imported.activity[0]]);
    const more = plus(imported, imported.activity[0]);
    expect(takeBack(more, change).next).toBe(more);
  });

  it("copes with times that cannot be read, in the line of the action and in others", () => {
    const odd = plus(saved, line("soon"), { ...line(NOW), at: 5 as never }, null as never, "Called" as never);
    for (const at of ["soon", "2026-12", noon]) {
      const after = to(odd, "applied", at);
      for (const now of [after, appendActivity(after, { type: "note", text: "Called" }, LATER)]) for (const change of both(odd, after)) expect([takeBack(now, change).next.statusId, takeBack(now, change).kept]).toEqual(["saved", []]);
      const more = plus(after, line(LATER));
      expect(takeBack(more, changeOf(odd, after, all)).next).toBe(more);
    }
  });

  it("loses no stage of a later action in 5,000 made-up histories, and always goes back straight after the action", () => {
    expect(Array.from({ length: 5000 }, (_, n) => live(n * 7919 + 1)).flat()).toEqual([]);
  });
});

/** The history of a job, of up to eight actions. By hand, any stage at the time of the device, whose clock may be some
 * minutes behind. By an import, any stage at noon in UTC of the day at home. By a mail, with the time of that mail: the
 * stage only moves forward and a closed job stays closed, or it is a line or a note alone. An import and a mail may put
 * the activity in order by day, and so may somebody else after any action, or by time. At a random moment one of them is taken
 * back, and then the job goes on. The answer names what went wrong. */
function live(seed: number): string[] {
  const dice = random(seed), pick = <T,>(list: readonly T[]): T => list[Math.floor(dice() * list.length)];
  const iso = (time: number) => new Date(time).toISOString();
  const HOUR = 3_600_000, zone = pick([-11, -5, 9, 14]);
  let clock = Date.parse(NOW) + dice() * 24 * HOUR;
  const anywhere = ["saved", "applied", "rejected"]; // few, so that a job often comes back to where it was
  const onward = ({ statusId }: Application) => (statusId === "rejected" ? statusId : pick(anywhere.slice(anywhere.indexOf(statusId) + 1)));
  const byHand = () => iso(clock - pick([0, 0, 5]) * 60_000);
  const today = () => dayAsInstant(iso(clock + zone * HOUR).slice(0, 10));
  const mailOf = () => { const at = clock - pick([0.1, 5, 30, 170]) * HOUR; return dice() < 0.3 ? dayAsInstant(iso(at + zone * HOUR).slice(0, 10)) : iso(at); };
  const inDays = (job: Application) => freeze({ ...job, activity: byDay(job.activity, `UTC${zone < 0 ? "" : "+"}${zone}`) });
  const perhaps = (job: Application) => (dice() < 0.5 ? inDays(job) : job);
  const actions: ((job: Application) => Application)[] = [
    ...Array(4).fill((job: Application) => to(job, pick(anywhere), byHand())),
    (job) => ({ ...job, closedReasonId: pick([undefined, "no-reply"]), appliedAt: pick([undefined, "2026-12-24"]) }),
    (job) => appendActivity({ ...job, team: pick(["", "Data"]) }, { type: "note", text: "Called" }, byHand()),
    ...Array(2).fill((job: Application) => perhaps(to(job, pick(anywhere), today()))),
    (job) => perhaps(to(job, onward(job), mailOf())),
    (job) => perhaps(appendActivity(job, { type: "status", from: "saved", to: job.statusId }, mailOf())),
    (job) => perhaps(appendActivity(job, { type: "note", text: "By an email" }, mailOf())),
  ];
  const wrong: string[] = [];
  const isBack = (next: Application, before: Application) => {
    const same = (job: Application) => ({ ...job, updatedAt: "", activity: inOrder(job).activity });
    return sameJson(same(next), same(before));
  };
  /** What was done, with the job before it, whether only notes and the like came since, and whether a later one moved it. */
  const done: { change: FieldChange; before: Application; quiet: boolean; moved: boolean }[] = [];
  let job = to(freeze(app("Oakline")), pick(anywhere), iso(clock - 240 * HOUR));
  const count = 1 + Math.floor(dice() * 8), moment = Math.floor(dice() * count);
  for (let n = 0; n < count; n++) {
    clock += pick([0.02, 0.5, 5]) * HOUR;
    const before = job;
    job = freeze(pick(actions)(before));
    const change = fromStorage(changeOf(before, job, [...all, "team"]));
    if (dice() < 0.3) job = pick([inDays, inOrder])(job);
    const { next, kept } = takeBack(job, change);
    if (kept.length > 0 || !isBack(next, before)) wrong.push(`seed ${seed}: action ${n} did not go back at once`);
    const line = change.activity?.entry.type === "status", staged = STAGE.some((name) => name in change.fields);
    for (const one of done) {
      one.moved ||= "statusId" in change.fields;
      one.quiet &&= !line && !staged;
    }
    done.push({ change, before, quiet: true, moved: false });
    if (n !== moment) continue;
    // Any of them could be the one.
    const backs = done.map(({ change, before, quiet, moved }) => {
      const back = takeBack(job, change).next;
      // A later action can have put it where it was before this one. Then the rest of the group may still go back.
      if (moved && back.statusId !== job.statusId) wrong.push(`seed ${seed}: a later stage is lost`);
      if (quiet && STAGE.some((name) => !sameJson(back[name], before[name]))) wrong.push(`seed ${seed}: the stage did not go back after notes alone`);
      return back;
    });
    job = freeze(pick(backs));
    done.length = 0; // what is noted of the others no longer fits
  }
  return wrong;
}

describe("when the entry of an action goes", () => {
  const line: ActivityEntry = { at: "2026-12-21T15:00:00.000Z", type: "status", from: "applied", to: "screening" };
  const note: ActivityEntry = { at: NOW, type: "note", text: "Called" };
  const moved = to(to(sable, "applied", "2026-12-20T15:00:00.000Z"), "rejected", "2026-12-22T15:00:00.000Z");
  const more = to(to(moved, "applied", NOW), "rejected", LATER).activity;

  it("goes without a change of the stage unless the job went on, when it is a status line", () => {
    for (const [before, after] of [[sable, { ...sable, activity: [line] }], [moved, inOrder({ ...moved, activity: [...moved.activity, line] })]]) {
      const came = fromStorage(changeOf(before, freeze(after), all));
      expect(came.fields).toEqual({});
      expect(takeBack(after, came)).toEqual({ next: before, kept: [] });
      const since = freeze({ ...after, activity: [...after.activity, ...more] }), { next, kept } = takeBack(since, came);
      expect([next === since, kept]).toEqual([true, []]);
    }
    // Another field says nothing about the stage, also when it stays.
    const filled = freeze({ ...moved, team: "Data", activity: [...moved.activity, line] }), came = fromStorage(changeOf(moved, filled, ["team"]));
    expect(takeBack({ ...filled, team: "Platform" }, came)).toEqual({ next: { ...moved, team: "Platform" }, kept: ["team"] });
  });

  it("goes only with a field that this call puts back, so that a second Undo leaves one that is alike", () => {
    const before = freeze({ ...sable, activity: [note] }), after = freeze({ ...before, team: "Data", activity: [note, note] });
    const came = fromStorage(changeOf(before, after, ["team"]));
    const once = freeze(takeBack(after, came));
    expect([once, takeBack(once.next, came)]).toEqual([{ next: before, kept: [] }, { next: before, kept: [] }]);
    // The same for a change of stage.
    const twice = to(freeze({ ...sable, activity: [{ at: NOW, type: "status", from: "preparing", to: "applied" }] as ActivityEntry[] }), "applied");
    const change = fromStorage(changeOf({ ...sable, activity: [twice.activity[0]] }, twice, all));
    const back = freeze(takeBack(twice, change));
    expect([back.next.activity.length, takeBack(back.next, change)]).toEqual([1, back]);
  });
});

function random(seed: number) {
  let n = seed;
  return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32; };
}

/** One to five actions on one job, of few values, so that many a field comes back to what it was. Each is kept in storage.
 * They are taken back in any order, and once more from the last to the first. `mails`: some of them have the time of a
 * mail that is read then, and put their line where it belongs. */
function play(seed: number, mails = false) {
  const dice = random(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(dice() * list.length)];
  const actions: ((job: Application, at: string) => Application)[] = [
    (job, at) => to(job, pick(["preparing", "applied", "rejected"]), at),
    (job, at) => to(job, pick(["applied", "screening", "rejected"]), at),
    (job, at) => ({ ...to(job, "applied", at), appliedAt: at.slice(0, 10) }),
    (job) => ({ ...job, appliedAt: pick([undefined, "2026-12-24", "2026-12-25"]), appliedDayUnknown: pick([undefined, true]) }),
    (job) => ({ ...job, closedReasonId: pick([undefined, "no-reply", "salary"]) }),
    (job) => ({ ...job, nextAction: pick([undefined, "Tailor resume", "Ask why"]), nextActionWaiting: pick([undefined, true]) }),
    (job) => ({ ...job, nextActionDue: pick([undefined, "2026-12-17", "2027-01-15"]) }),
    (job, at) => appendActivity({ ...job, team: pick(["", "Data"]) }, { type: "note", text: "Called" }, at),
  ];
  const sent = (read: string) => pick(["2026-12-23T12:00:00.000Z", "2026-12-24T18:00:00.000Z", new Date(Date.parse(read) - 90_000).toISOString()]);
  if (mails) actions.push(
    (job, at) => inOrder(to(job, pick(["applied", "screening", "rejected"]), sent(at))),
    (job, at) => inOrder(to(job, pick(["screening", "rejected"]), sent(at))),
    (job, at) => inOrder(appendActivity({ ...job, appliedDayUnknown: pick([undefined, true]) }, { type: "note", text: "Read from a mail" }, sent(at))),
  );
  const first = to(sable, pick(["preparing", "applied", "rejected"]), "2026-12-24T12:00:00.000Z");
  const done: { before: Application; change: FieldChange }[] = [];
  let last = first;
  for (let n = 1 + Math.floor(dice() * 5); n > 0; n--) {
    const before = last;
    last = freeze(pick(actions)(before, `2026-12-25T12:0${done.length}:00.000Z`));
    done.push({ before, change: fromStorage(changeOf(before, last, [...all, "team"])) });
  }
  const why = `seed ${seed}`;
  const held = (job: Application, group: readonly string[]) => group.map((name) => job[name as keyof Application]);
  let now = last;
  for (const { before, change } of [...done].sort(() => dice() - 0.5)) {
    const { next, kept } = takeBack(now, change);
    for (const group of FIELD_GROUPS) {
      const wentBack = !sameJson(held(next, group), held(now, group));
      if (wentBack) expect(held(next, group), why).toEqual(held(before, group));
    }
    expect([...kept].sort(), why).toEqual(Object.keys(change.fields).filter((name) => !sameJson(held(next, [name]), [change.fields[name].from])).sort());
    const moves = next.activity.filter(({ type }) => type === "status");
    // Lines that stand by their time do not follow one another.
    if (!mails) expect([...moves.slice(1).map(({ from }) => from), next.statusId], why).toEqual(moves.length ? moves.map(({ to }) => to) : [first.statusId]);
    now = freeze(next);
  }
  const { updatedAt } = first;
  expect({ ...done.reduceRight((job, { change }) => takeBack(job, change).next, last), updatedAt }, why).toEqual(first);
}

describe("a log at its limit", () => {
  it("brings back what the limit of 200 pushed out, each entry in its place", () => {
    const long = withLog(log("n".repeat(ACTIVITY_CAP + 5)));
    const cut = to(long, "applied");
    expect([cut.activity.length, takeBack(cut, changeOf(long, cut, [...STAGE])).next.activity]).toEqual([200, long.activity]);
    const start = withLog(log("n".repeat(ACTIVITY_CAP)));
    const one = to(start, "applied");
    const two = appendActivity(one, { type: "note", text: "They called" }, LATER);
    const first = takeBack(two, changeOf(start, one, [...STAGE])).next;
    expect([first.activity.length, takeBack(first, changeOf(one, two, [])).next.activity]).toEqual([200, start.activity]);
  });

  it("finds a dropped entry between changes of stage, and puts it back there", () => {
    const start = withLog(log(`mm${"mmn".repeat(70)}`.slice(0, ACTIVITY_CAP + 2)));
    const next = to(start, "applied");
    const came = changeOf(start, next, [...STAGE]);
    expect(came.activity).toEqual({ entry: next.activity.at(-1), dropped: [4, 7, 10].map((place) => start.activity[place]) });
    for (const taken of [came, fromStorage(came)]) expect(takeBack(next, taken)).toEqual({ next: { ...start, updatedAt: NOW }, kept: [] });
  });

  // The log goes by the order in which things were written down, which is not always the order of their times.
  const notes = log("n".repeat(ACTIVITY_CAP));
  const [oldest, ...others] = notes;
  it.each<[string, unknown[]]>([
    ["newest first, as an import may have written it", [...notes].reverse()],
    ["with an old mail that was read late", [...others.slice(0, 150), oldest, ...others.slice(150)]],
    ["with a note and a change of stage of the same time", [{ at: oldest.at, type: "status", from: "saved", to: "preparing" }, ...notes]],
    ["with entries that are none", [...others.slice(0, 3), null, "Called", { at: 5, type: "note" }, "Called", ...others.slice(3)]],
    ["with entries that are alike", [oldest, others[0], oldest, ...others]],
  ])("gives back exactly the log that was there: %s", (_, entries) => {
    const start = withLog(entries);
    const next = to(start, "applied");
    const came = changeOf(start, next, [...STAGE]);
    expect([next.activity.length, came.activity?.dropped?.length]).toEqual([ACTIVITY_CAP, entries.length + 1 - ACTIVITY_CAP]);
    for (const taken of [came, fromStorage(came)]) expect(takeBack(next, taken).next.activity).toEqual(entries);
    // What was written since stays the last, although it pushed out others.
    const since = ["They called", "I called back"].reduce((job, text) => appendActivity(job, { type: "note", text }, LATER), next);
    const { activity } = takeBack(since, came).next;
    expect([activity.length, activity.slice(-2)]).toEqual([entries.length, since.activity.slice(-2)]);
  });

  it("notes the changes of stage from its time on also when the limit took an entry out for it", () => {
    const start = withLog(log("nm".repeat(ACTIVITY_CAP / 2))), next = inOrder(to(start, "applied", start.activity[150].at));
    const came = fromStorage(changeOf(start, next, all));
    expect(came.activity).toStrictEqual({ entry: next.activity[150], dropped: [start.activity[0]], later: ACTIVITY_CAP / 2 });
    expect(takeBack(next, came)).toEqual({ next: { ...start, updatedAt: next.updatedAt }, kept: [] });
  });

  it("gives back exactly the log that was there also when the line of the action stands between others", () => {
    // A change of stage and a note with one time, again and again, so that the times alone do not tell the places.
    const entries = log("mn".repeat(ACTIVITY_CAP / 2)), start = withLog(entries.map((entry, n) => ({ ...entry, at: entries[n - (n % 2)].at })));
    for (const at of ["2026-10-01T00:00:00.000Z", start.activity[0].at, start.activity[61].at, start.activity[198].at, NOW]) {
      const next = inOrder(to(start, "applied", at)), came = fromStorage(changeOf(start, next, all));
      expect([at, came.activity?.dropped, came.activity?.behind?.length]).toEqual([at, [start.activity[1]], 1]);
      expect([at, takeBack(next, came)]).toEqual([at, { next: { ...start, updatedAt: at }, kept: [] }]);
      const since = appendActivity(next, { type: "note", text: "They called" }, LATER), { activity } = takeBack(since, came).next;
      expect([at, activity.length, activity.at(-1)]).toEqual([at, ACTIVITY_CAP, since.activity.at(-1)]);
    }
  });

  it.each<[string, ActivityEntry[]]>([
    ["all notes have the same time", notes.map((entry) => ({ ...entry, at: oldest.at }))],
    ["the only note is the newest entry", log(`${"m".repeat(ACTIVITY_CAP - 1)}n`)],
  ])("needs only the entries of a log in the order of its times: %s", (_, entries) => {
    const start = withLog(entries);
    const next = to(start, "applied");
    const came = changeOf(start, next, [...STAGE]);
    expect(came.activity).toEqual({ entry: next.activity.at(-1), dropped: [entries.find(({ type }) => type === "note")] });
    expect(takeBack(next, came).next.activity).toEqual(entries);
  });

  it("finds the entry of an action that puts the log in order", () => {
    const [first, second] = notes;
    const added: ActivityEntry = { at: NOW, type: "note", text: "They called" };
    const start = withLog([second, first]);
    const came = changeOf(start, withLog([first, second, added]), []);
    expect(fromStorage(came)).toStrictEqual({ fields: {}, activity: { entry: added } });
    expect(takeBack(withLog([first, second, added]), came).next.activity).toEqual([first, second]);
  });

  it("brings nothing back into a log that does not hold the entry any more", () => {
    const start = withLog(log("n".repeat(ACTIVITY_CAP)));
    const next = appendActivity(start, { type: "note", text: "They called" }, NOW);
    const came = changeOf(start, next, []);
    const back = takeBack(next, came).next;
    expect([back.activity, takeBack(back, came).next.activity]).toEqual([start.activity, start.activity]);
  });
});

describe("a change that is kept in a record", () => {
  it("survives storage together with the number of moves from its time on, and is null where that is no number", () => {
    const stored = JSON.parse(JSON.stringify(storeChange({ fields: {}, activity: { entry: { at: NOW, type: "note" }, later: 2 } })));
    expect(readChange(stored)).toStrictEqual({ fields: {}, activity: { entry: { at: NOW, type: "note" }, later: 2 } });
    for (const later of ["2", null, [2], { none: true }, true]) expect(readChange({ ...stored, activity: { ...stored.activity, later } })).toBeNull();
  });

  it("survives storage, and is null for what is no change", () => {
    const stored = JSON.parse(JSON.stringify(storeChange(change)));
    expect([stored.fields.appliedAt, readChange(stored), takeBack(applied, readChange(stored) as FieldChange)]).toEqual([{ from: { none: true }, to: "2026-12-25" }, change, takeBack(applied, change)]);
    expect(Object.keys(readChange(stored)?.fields.appliedAt ?? {})).toEqual(["from", "to"]);
    const entry = { at: NOW, type: "note" };
    for (const raw of [
      null, undefined, "x", [], {}, { fields: [] }, { fields: { team: { from: "a" } } }, { fields: { team: { to: "a" } } }, { fields: { team: null } },
      { fields: {}, activity: {} }, { fields: {}, activity: null }, { fields: {}, activity: { entry: { at: 5, type: "note" } } }, { fields: {}, activity: { entry: { at: NOW } } },
      { fields: {}, activity: { entry, dropped: "x" } }, { activity: { entry } }, { fields: {}, activity: { entry, behind: [1] } },
      { fields: {}, beside: null }, { fields: {}, beside: "x" }, { fields: {}, beside: [] },
      { fields: {}, activity: { entry, dropped: [entry], behind: [] } }, { fields: {}, activity: { entry, dropped: [entry], behind: ["1"] } }, { fields: {}, activity: { entry, dropped: [entry], behind: 1 } },
    ]) expect(readChange(raw)).toBeNull();
  });

  it("turns a stored change down that would reach into the record itself", () => {
    expect(readChange(JSON.parse('{"fields":{"__proto__":{"from":{"evil":true},"to":{}}}}'))).toBeNull();
    expect(readChange(JSON.parse('{"fields":{},"beside":{"__proto__":{"evil":true}}}'))).toBeNull();
  });

  it("keeps what stood beside its fields apart from nothing at all", () => {
    const odd = { ...sable, nextActionDue: null, nextAction: "Ask why" } as unknown as Application;
    const stored = JSON.parse(JSON.stringify(storeChange(changeOf({ ...odd, nextAction: "" }, odd, all))));
    expect(stored).toStrictEqual({ fields: { nextAction: { from: "", to: "Ask why" } }, beside: { nextActionDue: null, nextActionWaiting: { none: true } } });
    expect(readChange(stored)?.beside).toStrictEqual({ nextActionDue: null, nextActionWaiting: undefined });
  });

  it("holds nothing that storage has no word for", () => {
    type Part = { comp?: { min: number; max?: number }; team?: string };
    const before: Part = { comp: { min: 1, max: undefined }, team: undefined };
    const after: Part = { comp: undefined, team: "Data" };
    const stored = storeChange(changeOf(before, after, ["comp", "team"]));
    expect(stored).toStrictEqual({ fields: { comp: { from: { min: 1 }, to: { none: true } }, team: { from: { none: true }, to: "Data" } } });
    expect(takeBack(after, readChange(stored) as FieldChange)).toStrictEqual({ next: { comp: { min: 1 } }, kept: [] });
  });
});

describe("sameJson", () => {
  it("goes by content, where a missing name equals undefined", () => {
    expect([sameJson({ a: 1, b: undefined }, { a: 1 }), sameJson([1, 2], [2, 1]), sameJson(null, undefined), sameJson([], {}), sameJson("3", 3)]).toEqual([true, false, false, false, false]);
    expect(sameJson({ a: [{ b: 1, c: null }] }, { a: [{ c: null, b: 1 }] })).toBe(true);
    const others: [unknown, unknown][] = [[{ a: 1 }, { b: 1 }], [{ a: 1 }, { a: 1, b: 1 }], [[1], [1, undefined]], [{}, null], [{ length: 0 }, []], [JSON.parse('{"__proto__":{}}'), { a: 1 }]];
    expect(others.filter(([a, b]) => sameJson(a, b) || sameJson(b, a))).toEqual([]);
  });
});
