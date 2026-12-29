import { DateTime } from "luxon";
import { describe, it, expect, onTestFinished, vi } from "vitest";
import { appliedOn, reachedApplied } from "../../src/domain/appliedOn";
import { dayAndTime, dayAsInstant, dayIn, dayLabel, dayOf, daysFrom, formatDay, placeOf, readDate, shortDay } from "../../src/domain/dates";
import { moveToGroup } from "../../src/domain/pickLists";
import { byCompany, byStage, companyName, hasStep, highestRank, isWaiting, jobOf, movesInOrder, movesOf, progressOf, stageIdsOf, stageRules, stagesOf, stepText, tagsOf, tellsAll, versionedName, type StageRules } from "../../src/domain/stage";
import { appendActivity, applyStatusChange, listOf, rankOf } from "../../src/domain/status";
import type { ActivityEntry, Application, Settings, StatusEntry } from "../../src/domain/types";
import { app, appliedArchived, at, atTime, byDay, now, onDay, person, records, round, settings, stages, step, TZ, withoutApplied } from "./made";

/** The stages with one more of the rank of Applied. In `settings` that one is gone. */
const withPhoned = stages((l) => [...l, { id: "phoned", label: "Phoned", group: "open", stageRank: 3 }]);

const freeze = <T,>(value: T): T => {
  if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};

/** The late evening of a day of December at home, which is the next day in UTC. */
const evening = (day: string): string => at(`2026-12-${day}T22:00`).toUTC().toISO() as string;
/** The moves of a way such as "saved", "applied@01", "rejected@20": each on that day, and with the stage it came from. */
const log = (...way: string[]): ActivityEntry[] => {
  const steps = way.map((step) => step.split("@"));
  return steps.slice(1).map(([to, day], i) => ({ at: evening(day), type: "status", from: steps[i][0], to }));
};
/** The moves of a way such as "saved", "applied@27T12:00", "rejected@soon": the times are in UTC, and "soon" is stored as it is.
 * Noon stands for the day alone. In Seoul it is 21:00, so what somebody does by hand on that day has the earlier time. */
const logAt = (...way: string[]): ActivityEntry[] => {
  const steps = way.map((step) => step.split("@"));
  return steps.slice(1).map(([to, time], i) => ({ at: time.includes("T") ? `2026-12-${time}:00.000Z` : time, type: "status", from: steps[i][0], to }));
};
const withoutFrom = (list: ActivityEntry[]): ActivityEntry[] => list.map(({ from: _from, ...entry }) => entry);
/** The job after one more change of its stage. */
const to = (job: Application, id: string, day = "24"): Application =>
  freeze(applyStatusChange(job, stageRules(withPhoned).status(id) as StatusEntry, evening(day)));
const ADDED = { day: "2026-11-20", about: true };
/** A job, added on November 20, that went such a way through the changes of its stage. */
const job = (...way: string[]): Application =>
  way.slice(1).reduce((made, step) => to(made, ...(step.split("@") as [string, string])), freeze(app("a", way[0], { createdAt: "2026-11-20T15:00:00.000Z" })));
/** Every way of up to `length` stages, each on a day of its own. */
const ways = (length: number): string[][] => {
  const ids = ["saved", "preparing", "applied", "screening", "accepted", "rejected", "withdrawn"];
  const all = ids.map((id) => [id]);
  // The list grows while it is walked: each way is followed by its longer ones.
  for (const way of all) if (way.length < length) all.push(...ids.filter((id) => !way.at(-1)?.startsWith(id)).map((id) => [...way, `${id}@0${way.length}`]));
  return all;
};
/** The numbers from 0 to 1 that follow from `seed`, always the same ones. */
function random(seed: number): () => number {
  let n = seed;
  return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32; };
}
/** A made-up job of any kind, also of those that only an import writes: at any stage or at one that is gone, with up to four
 * moves, a stored rank and an applied date that can say anything or be missing. */
function anyJob(seed: number): Application {
  const dice = random(seed), pick = <T,>(...list: T[]): T => list[Math.floor(dice() * list.length)];
  const stage = () => pick("saved", "preparing", "applied", "screening", "accepted", "rejected", "withdrawn", "not-a-fit", "phoned");
  const move = () => ({ at: pick(evening("05"), evening("12"), evening("19"), "2026-12-20", "soon"), type: pick("status", "status", "status", "note"), from: pick(stage(), stage(), undefined), to: pick(stage(), stage(), "") });
  return freeze(app("a", stage(), {
    createdAt: pick(evening("01"), "yesterday"), activity: Array.from({ length: Math.floor(dice() * 5) }, move) as ActivityEntry[],
    maxStageRank: pick<unknown>(0, 1, 3, 4, 10, -1, "3", "3rd", undefined) as number,
    appliedAt: pick<unknown>("2026-12-10", evening("10"), "12/10/2026", "2026-12", "", 20261210, null, undefined, undefined) as string,
    appliedDayUnknown: pick(true, undefined, undefined),
  }));
}
/** The stages with other ranks in the same order. */
const ranked = (rank: (was: number) => number): Settings => stages((l) => l.map((s) => (s.group === "lost" ? s : { ...s, stageRank: rank(s.stageRank) })));

describe("how far a job is", () => {
  it.each<[string, Partial<Application>, string | null]>([
    ["saved", {}, "notApplied"], ["preparing", { appliedAt: "2026-12-20" }, "applied"], ["saved", { appliedAt: "12/20/2026" }, "notApplied"],
    ["applied", {}, "applied"], ["screening", {}, "inProgress"], ["rejected", { appliedAt: "2026-12-20" }, null], ["gone", {}, null],
  ])("%s with %j is %s, also when Applied is archived", (statusId, extra, expected) => {
    for (const set of [settings, appliedArchived]) expect(progressOf(app("a", statusId, extra), stageRules(set))).toBe(expected);
  });

  it("goes by the applied date alone when Applied was deleted", () => {
    const rules = stageRules(withoutApplied);
    expect([progressOf(app("a", "screening"), rules), progressOf(app("a", "saved", { appliedAt: "2026-12-20" }), rules)]).toEqual(["notApplied", "inProgress"]);
  });

  it("counts a stage with the rank of Applied as Applied, and a rank that is no number as 0", () => {
    const odd = stages((l) => l.map((s) => ({ ...s, stageRank: "3rd" as never })));
    expect([progressOf(app("a", "phoned"), stageRules(withPhoned)), progressOf(app("a"), stageRules(odd))]).toEqual(["applied", "applied"]);
  });

  it("knows the stages Applied and Offer by their ids, archived or not", () => {
    const rules = stageRules(appliedArchived);
    expect([rules.applied?.label, rules.applied?.archived, rules.offer?.label, rules.status("oa")?.label, rules.status("gone")]).toEqual(["Applied", true, "Offer", "Online assessment", undefined]);
    expect(stageRules(withoutApplied).applied).toBeUndefined();
  });

  it("is applied or further exactly when the job was applied to, for every open job", () => {
    for (const way of ways(4)) {
      const progress = progressOf(job(...way), stageRules(settings));
      if (progress) expect([way, reachedApplied(job(...way), settings)]).toEqual([way, progress !== "notApplied"]);
    }
  });
});

describe("whether the activity tells the whole way of a job", () => {
  const tells = (made: Application, set = settings) => tellsAll(freeze(made), stageRules(set));
  /** A job at Rejected, unless it is said where, with this activity. */
  const holds = (activity: unknown, statusId = "rejected") => tells(app("a", statusId, { activity: activity as never }));
  const whole = log("saved", "applied@01", "screening@05", "rejected@20");
  /** The whole way with its move to Screening changed. */
  const but = (patch: object) => whole.map((entry, i) => (i === 1 ? { ...entry, ...patch } : entry));

  it("is so when each change of stage goes on where the one before ended, from an open or a won stage to the one it is at", () => {
    expect([holds(whole), tells(job("saved", "rejected@01", "preparing@05", "applied@06", "rejected@06")), tells(job("accepted", "withdrawn@05")), tells(job("saved", "applied@01"), appliedArchived)]).toEqual(Array(4).fill(true));
    for (const way of ways(4)) expect([way, tells(job(...way))]).toEqual([way, !["rejected", "withdrawn"].includes(way[0])]);
  });

  it("is so without a change of stage for a job at an open or a won stage, and not for one at a lost stage or at one that is gone", () => {
    const note = [{ at: evening("05"), type: "note", from: "gone", text: "Called Noor Haddad" }];
    for (const activity of [[], note]) expect(["saved", "applied", "accepted", "rejected", "gone", "", undefined].map((id) => holds(activity, id as string))).toEqual([true, true, true, false, false, false, false]);
  });

  it("goes by the time of the moves and not by their place in the list, which counts only at the same time", () => {
    const [applied, screening, rejected] = whole, atOnce = whole.map((entry) => ({ ...entry, at: evening("20") }));
    expect([[rejected, applied, screening], [screening, rejected, applied], atOnce, [...atOnce].reverse()].map((list) => holds(list))).toEqual([true, true, true, false]);
    // The same three moments, where the text alone would put the first one last.
    expect(holds([{ ...applied, at: "2026-12-20T12:00:00+09:00" }, { ...screening, at: "2026-12-20T04:00:00Z" }, { ...rejected, at: "2026-12-20T00:00:00-05:00" }].reverse())).toBe(true);
  });

  it("goes by the place in the list where that tells the whole way and the times do not", () => {
    // Closed on December 25, stored as a day alone, which is noon in UTC. Opened again on the same morning at home.
    const back = [...log("saved", "applied@01", "screening@05"), { at: "2026-12-25T12:00:00.000Z", type: "status" as const, from: "screening", to: "rejected" }, { at: "2026-12-25T01:00:00.000Z", type: "status" as const, from: "rejected", to: "screening" }];
    expect([holds(back, "screening"), holds(back), holds([...back].reverse(), "screening")]).toEqual([true, false, false]);
    // It is not enough when neither order tells all of it.
    expect(holds([back[1], back[0], ...back.slice(2)], "screening")).toBe(false);
  });

  it.each<[string, unknown]>([["is missing", undefined], ["is one that nobody can read", "soon"], ["is a number", 20261205]])("goes by the place in the list when the time of a move %s", (_, time) => {
    expect([holds(but({ at: time })), holds(whole.map((entry) => ({ ...entry, at: time }))), holds([...but({ at: time })].reverse())]).toEqual([true, true, false]);
  });

  it("reads a time without a zone at home, as the day of applying does", () => {
    // The evening of December 19 in Toronto, and then a day alone, which begins there at 05:00 in UTC.
    const [applied, rejected] = log("saved", "applied@19", "rejected@20"), made = app("a", "rejected", { activity: [{ ...rejected, at: "2026-12-20" }, { ...applied, at: "2026-12-20T03:00:00.000Z" }] });
    expect([TZ, "UTC"].map((homeTz) => tells(made, { ...settings, homeTz }))).toEqual([true, false]);
    expect(tells(made, { ...settings, homeTz: "Nowhere/Town" })).toBe(tells(made, { ...settings, homeTz: DateTime.local().zoneName as string }));
  });

  it.each<[string, unknown, string?]>([
    ["the first move comes from a lost stage", log("rejected", "applied@01", "rejected@20")],
    ["a move does not say where it came from", but({ from: undefined })], ["a move holds an empty text there", but({ from: "" })], ["the first move does not say it", [...withoutFrom(whole.slice(0, 1)), ...whole.slice(1)]],
    ["a move does not say where it led", but({ to: undefined })], ["the last move does not say it", [...whole.slice(0, 2), { ...whole[2], to: undefined }]],
    ["a move is missing between two others", [whole[0], whole[2]]], ["the last move leads somewhere else", whole, "withdrawn"], ["the last move is missing", whole.slice(0, 2)],
    ["the job went through a stage that is gone", log("saved", "applied@01", "phoned@05", "rejected@20")], ["it began at one", log("phoned", "applied@01", "rejected@20")], ["it is at one", log("saved", "applied@01", "phoned@05"), "phoned"],
    ["the activity is a text", "Called Noor Haddad", "applied"], ["the activity is a number", 7, "applied"], ["the activity is missing", undefined, "applied"], ["the activity is one entry and no list", whole[0], "applied"],
    ["the activity holds null", [null], "applied"], ["the activity holds null among its moves", [...whole, null]], ["the activity holds a text among them", ["Called", ...whole]],
    ["a stage in a move is a list", but({ from: ["applied"] })], ["a stage in a move is a number", but({ to: 5 })],
  ])("is not so when %s", (_, activity, statusId) => {
    expect(holds(activity, statusId)).toBe(false);
  });
});

describe("the moves of a job in order", () => {
  const order = (activity: unknown, homeTz = TZ) => movesInOrder(freeze(app("a", "rejected", { activity: activity as never })), stageRules({ ...settings, homeTz }));

  it("stand by their times, each with its day at home, and as they are stored at the same time", () => {
    const [applied, screening, rejected] = log("saved", "applied@01", "screening@05", "rejected@20");
    const { moves, undated } = order([rejected, { at: evening("02"), type: "note", text: "Called Noor Haddad" }, applied, null, "Called", { ...screening, at: applied.at }]);
    expect([moves.map(({ from, to, day }) => [from, to, day]), undated]).toEqual([[["saved", "applied", "2026-12-01"], ["applied", "screening", "2026-12-01"], ["screening", "rejected", "2026-12-20"]], []]);
    expect(moves.map(({ time }) => time)).toEqual([applied, applied, rejected].map((entry) => Date.parse(entry.at)));
    // The evening of December 20 in Toronto is December 21 in Seoul, and a day alone begins where home is.
    expect([order([rejected], "Asia/Seoul").moves[0].day, ...[TZ, "UTC"].map((zone) => order([{ ...rejected, at: "2026-12-20" }, { ...applied, at: "2026-12-20T03:00:00.000Z" }], zone).moves[0].to)]).toEqual(["2026-12-21", "applied", "rejected"]);
  });

  it("leave out those without a time that can be read, and name them", () => {
    const [applied, screening, rejected] = log("saved", "applied@01", "screening@05", "rejected@20"), odd = [{ ...applied, at: "soon" }, { type: "status" }, { ...rejected, at: 20261220 }];
    expect(order([odd[0], screening, odd[1], odd[2]])).toMatchObject({ moves: [{ from: "applied", to: "screening", day: "2026-12-05" }], undated: odd });
    for (const none of [undefined, null, [], "Called", 7, {}]) expect(order(none)).toEqual({ moves: [], undated: [], whole: false });
  });

  describe("where the order in which they are stored tells the way", () => {
    /** Where they led, with the day of each, and whether they are the whole way. */
    const seen = (activity: unknown) => { const { moves, undated, whole } = order(activity, "Asia/Seoul"); return [...moves.map(({ to, day }) => [to, day?.slice(-2)].join(" ")), undated.length, whole]; };

    it("stand as they are stored when their times fit no way, also where one has no time that can be read", () => {
      expect(seen(logAt("saved", "applied@27T12:00", "saved@27T01:00", "rejected@27T02:00"))).toEqual(["applied 27", "saved 27", "rejected 27", 0, true]);
      expect(seen(logAt("saved", "applied@26T12:00", "saved@soon", "rejected@27T02:00"))).toEqual(["applied 26", "saved ", "rejected 27", 0, true]);
    });

    it("stand by their times when these fit a way too and say that the list is in another order", () => {
      // Newest first: from Saved to Applied, back, and to Applied again. Both orders fit.
      const [first, back, again] = logAt("saved", "applied@05T01:00", "saved@10T01:00", "applied@20T01:00"), closing = logAt("applied", "rejected@21T01:00");
      expect(seen([again, back, first, ...closing])).toEqual(["applied 05", "saved 10", "applied 20", "rejected 21", 0, true]);
      // Within one day too, where every move has a time of its own.
      const [away, home, sent, lost] = logAt("rejected", "saved@27T01:00", "rejected@27T02:00", "applied@27T03:00", "rejected@27T04:00");
      expect(seen([sent, lost, away, home])).toEqual(["saved 27", "rejected 27", "applied 27", "rejected 27", 0, false]);
    });

    it("stand as they are stored when both orders fit a way and only a day alone, which says nothing about its own day, makes the difference", () => {
      expect(seen(logAt("saved", "rejected@27T01:00", "saved@27T12:00", "rejected@27T12:00", "applied@27T04:00", "rejected@27T05:00"))).toEqual(["rejected 27", "saved 27", "rejected 27", "applied 27", "rejected 27", 0, true]);
      // It does say something about other days.
      const [away, home, sent, lost] = logAt("rejected", "saved@26T12:00", "rejected@26T12:00", "applied@27T03:00", "rejected@27T04:00");
      expect(seen([sent, lost, away, home])).toEqual(["saved 26", "rejected 26", "applied 27", "rejected 27", 0, false]);
    });

    it("stand as they are stored also when they do not tell the whole way, since they begin at a lost stage or pass through one that is gone", () => {
      const added = ["rejected", "applied@27T12:00", "saved@27T01:00", "rejected@27T02:00"], through = ["saved", "phoned@27T12:00", "saved@27T01:00", "rejected@27T02:00"];
      expect([added, through].map((way) => seen(logAt(...way)))).toEqual([["applied 27", "saved 27", "rejected 27", 0, false], ["phoned 27", "saved 27", "rejected 27", 0, false]]);
      // One without a time that can be read has no place there: nobody knows what came before.
      expect([added, through].map((way) => seen(logAt(...way.map((step) => step.replace("27T12:00", "soon")))))).toEqual([["saved 27", "rejected 27", 1, false], ["saved 27", "rejected 27", 1, false]]);
      // Nor does a list in which something is broken, for that could have been a move.
      expect(seen([null, ...logAt("saved", "applied@27T12:00", "rejected@27T01:00")])).toEqual(["applied 27", "rejected 27", 0, false]);
    });

    it("stand by their times when they fit no way in either order, and those without a time beside them", () => {
      expect(seen(logAt("saved", "applied@27T12:00", "saved@27T01:00", "withdrawn@27T02:00"))).toEqual(["saved 27", "withdrawn 27", "applied 27", 0, false]);
      expect(seen(logAt("saved", "applied@27T12:00", "saved@soon", "withdrawn@27T02:00"))).toEqual(["withdrawn 27", "applied 27", 1, false]);
      // A stage that nobody names is no place to go on from.
      expect(seen([{ ...logAt("saved", "applied@27T12:00")[0], to: undefined }, { ...logAt("saved", "rejected@27T01:00")[0], from: undefined }])).toEqual(["rejected 27", " 27", 0, false]);
    });
  });
});

describe("the rules of the stages", () => {
  it("are the same ones for the same settings, and others for changed ones", () => {
    const changed = { ...settings, homeTz: "Asia/Seoul" };
    expect([stageRules(settings) === stageRules(settings), stageRules(changed) === stageRules(settings), stageRules({ ...settings }) === stageRules(settings)]).toEqual([true, false, false]);
    expect([stageRules(settings).zone, stageRules(changed).zone]).toEqual([TZ, "Asia/Seoul"]);
    // @ts-expect-error: without the home zone nobody knows the order of the moves.
    stageRules({ pickLists: settings.pickLists });
  });
});

describe("the furthest stage a job ever got to", () => {
  const rank = (made: Application, set = settings) => highestRank(freeze(made), stageRules(set));
  /** The default stages with these ranks, as typed in Settings. */
  const typing = (ranks: Record<string, number>) => stages((l) => l.map((s) => ({ ...s, stageRank: ranks[s.id] ?? s.stageRank })));

  it("is the highest rank of the stage it is at and the ones it was at, whatever is stored where the activity tells the whole way", () => {
    expect([5, "5", 0, undefined].map((stored) => rank(app("a", "saved", { maxStageRank: stored as never })))).toEqual([1, 1, 1, 1]);
    // Online assessment and Screening have changed places since the 5 was stored.
    const far = job("saved", "applied@01", "oa@05", "rejected@20");
    expect([far.maxStageRank, rank(far), rank(far, typing({ oa: 4, screening: 5 }))]).toEqual([5, 5, 4]);
    // Applied without a move: the 3 of the day it was added is the rank of Screening now.
    expect([rank(app("a", "applied")), rank(app("a", "applied"), typing({ applied: 2, screening: 3 }))]).toEqual([3, 2]);
  });

  it("is the stored rank where that is higher and the activity does not tell the whole way", () => {
    expect([rank(app("a", "rejected", { maxStageRank: 6 })), rank(app("a", "rejected", { maxStageRank: "6" as never })), rank(app("a", "gone", { maxStageRank: 5 })), rank({ ...app("a", "applied", { maxStageRank: 6 }), activity: "Called" as never })]).toEqual([6, 6, 5, 6]);
    // Added by an import as rejected, so that its moves begin at a lost stage.
    expect(rank({ ...job("rejected", "applied@05", "rejected@20"), maxStageRank: 6 })).toBe(6);
    // One that names a stage that is gone, and one that does not say what it was before it was closed.
    expect([rank({ ...job("saved", "phoned@05", "rejected@20"), maxStageRank: 6 }), rank({ ...job("phoned", "applied@05"), maxStageRank: 6 }), rank(app("a", "rejected", { maxStageRank: 6, activity: withoutFrom(log("saved", "applied@01", "rejected@20")) }))]).toEqual([6, 6, 6]);
    expect([rank(app("a", "final", { maxStageRank: 0 })), rank({ ...job("rejected", "screening@05", "rejected@20"), maxStageRank: 3 })]).toEqual([7, 4]);
  });

  it("goes by every stage that the job names, and by no other entry of its activity", () => {
    expect([rank({ ...job("saved", "screening@05", "applied@06", "rejected@20"), maxStageRank: 0 }), rank(app("a", "rejected", { maxStageRank: 0, activity: [{ at: "soon", type: "status", to: "oa" }] }))]).toEqual([4, 5]);
    // A won stage counts like an open one: the one it is at, and one that its activity names.
    expect([rank(app("a", "accepted", { maxStageRank: 0 })), rank(app("a", "rejected", { maxStageRank: 0, activity: log("saved", "accepted@05", "rejected@20") }))]).toEqual([10, 10]);
    expect(rank(app("a", "rejected", { maxStageRank: undefined as never, activity: [null, "Called", { type: "status" }, { type: "note", to: "final" }] as never }))).toBe(-Infinity);
  });

  it("is Applied at least at a won stage, whatever rank somebody typed for that, and also while Applied itself is lost", () => {
    const low = typing({ accepted: 2 }), closed = job("saved", "accepted@05", "rejected@20");
    expect([rank(app("a", "accepted", { maxStageRank: 0 }), low), rank(closed, low), rank(app("a", "accepted"), typing({ accepted: 4 }))]).toEqual([3, 3, 4]);
    // As every other rule about what was sent has it.
    expect([app("a", "accepted"), closed].map((made) => reachedApplied(made, low))).toEqual([true, true]);
    const lost = stages((l) => l.map((s) => (s.id === "applied" ? { ...s, group: "lost" as const } : s.id === "accepted" ? { ...s, stageRank: 2 } : s)));
    const gone = stages((l) => l.filter(({ id }) => id !== "applied").map((s) => (s.id === "accepted" ? { ...s, stageRank: 2 } : s)));
    expect([lost, gone].map((set) => rank(app("a", "accepted", { maxStageRank: 0 }), set))).toEqual([3, 2]);
  });

  it("takes neither the rank of a lost stage nor a stored one that comes from it", () => {
    const set = stages((l) => [...l, { id: "not-a-fit", label: "Not a fit", group: "lost", stageRank: 10 }]);
    const been = (...way: string[]) => rank(app("a", way.at(-1)?.split("@")[0], { maxStageRank: 10, activity: log(...way) }), set);
    expect([been("not-a-fit"), been("screening", "not-a-fit@05"), been("saved", "not-a-fit@05", "rejected@06")]).toEqual([-Infinity, 4, 1]);
    // Nor where the moves do not tell the whole way, since none of them says where the job came from. Another number then counts.
    const partly = (...way: string[]) => rank(app("a", way.at(-1)?.split("@")[0], { maxStageRank: 10, activity: withoutFrom(log(...way)) }), set);
    expect([partly("saved", "screening@04", "not-a-fit@05"), partly("saved", "not-a-fit@05", "rejected@06"), partly("saved", "applied@04", "rejected@05")]).toEqual([4, -Infinity, 10]);
  });

  it("is below every rank for a job that got nowhere, since a stage can have the rank 0 or less", () => {
    // Saved -2, Preparing -1, Applied 0, and a lost stage that kept the -1 it had.
    const low = stages((l) => [...l.map((s) => (s.group === "lost" ? s : { ...s, stageRank: s.stageRank - 3 })), { id: "not-a-fit", label: "Not a fit", group: "lost", stageRank: -1 }]);
    const closed = (stored: unknown, statusId = "rejected") => app("a", statusId, { maxStageRank: stored as never });
    for (const set of [settings, low]) expect([0, "0", undefined, null, "3rd"].map((stored) => rank(closed(stored), set))).toEqual(Array(5).fill(-Infinity));
    expect([rank(closed(-1, "not-a-fit"), low), rank(closed(0, "gone"), low)]).toEqual([-Infinity, -Infinity]);
    for (const [statusId, reached] of [["gone", -Infinity], ["not-a-fit", -Infinity], ["saved", -2]] as const) {
      expect([statusId, ...[0, "0", undefined, null, "3rd"].map((stored) => rank(closed(stored, statusId), low))]).toEqual([statusId, ...Array(5).fill(reached)]);
    }
    // A stored 0 says nothing beside a stage below it either, and a stored -1 that comes from no lost stage says how far it got.
    expect([rank(closed(0, "applied"), low), rank(closed(0, "saved"), low), rank(to(closed(0, "saved"), "rejected"), low), rank(closed(-1), low)]).toEqual([0, -2, -2, -1]);
  });

  it("takes a stored rank that a lost stage has too when the job or its activity names a stage that is gone, which may have given it", () => {
    const set = stages((l) => [...l, { id: "not-a-fit", label: "Not a fit", group: "lost", stageRank: 10 }]);
    const been = (statusId: string, activity: ActivityEntry[]) => rank(app("a", statusId, { maxStageRank: 10, activity }), set);
    expect([been("not-a-fit", log("saved", "phoned@05", "not-a-fit@20")), been("phoned", log("saved", "not-a-fit@05"))]).toEqual([10, 10]);
    // A move that does not say where the job came from names no stage, and so none that is gone.
    expect([been("not-a-fit", withoutFrom(log("saved", "not-a-fit@20"))), been("not-a-fit", [{ ...log("saved", "not-a-fit@20")[0], from: "" }])]).toEqual([-Infinity, -Infinity]);
  });

  describe("with an applied date", () => {
    const dated = (made: Application, appliedAt: unknown = "2026-12-20"): Application => ({ ...made, appliedAt: appliedAt as string });
    // As somebody enters an old application: Add job, then Rejected, then "Applied on". And one that was added as rejected.
    const typed = job("saved", "rejected@20"), added = app("a", "rejected");

    it("is Applied at least, though no move and no stored rank says so", () => {
      expect([typed, added, app("a", "gone")].map((made) => [rank(made), rank(dated(made)), rank(dated(made, "2026-12-20T15:00:00.000Z"))])).toEqual([[1, 3, 3], [-Infinity, 3, 3], [-Infinity, 3, 3]]);
      expect([job("saved"), job("preparing"), job("applied"), job("screening"), job("accepted"), job("saved", "screening@05", "rejected@20")].map((made) => rank(dated(made)))).toEqual([3, 3, 3, 4, 10, 4]);
    });

    it.each(["12/20/2026", "2026-12", "", 20261220, null])("is what it is without one when %j is stored as the date", (stored) => {
      expect([typed, added, job("saved")].map((made) => rank(dated(made, stored)))).toEqual([1, -Infinity, 1]);
    });

    it("goes by the rank that Applied has now, archived or not, and also when it is a won stage", () => {
      const seven = stages((l) => l.map((s) => (s.id === "applied" ? { ...s, stageRank: 7 } : s)));
      const won = stages((l) => moveToGroup(l, "applied", "won"));
      expect([seven, appliedArchived, won].map((set) => [typed, added, job("saved"), job("screening")].map((made) => rank(dated(made), set)))).toEqual([[7, 7, 7, 7], [3, 3, 3, 4], [3, 3, 3, 4]]);
      expect(rank(dated(added), ranked((was) => was - 4))).toBe(-1);
    });

    it("says nothing without the stage Applied, or while that is a lost one", () => {
      for (const set of [withoutApplied, stages((l) => moveToGroup(l, "applied", "lost"))]) {
        expect([typed, added, job("saved"), job("screening")].map((made) => rank(dated(made), set))).toEqual([1, -Infinity, 1, 4]);
        // Applied is no stage that the job was at, so a stored 3 still is not the rank of a lost one.
        expect(rank(dated({ ...added, maxStageRank: 3 }), set)).toBe(3);
      }
    });

    it("is not there because the record says that the day is unknown", () => {
      expect([typed, added].map((made) => rank({ ...made, appliedDayUnknown: true }))).toEqual([1, -Infinity]);
    });
  });

  describe("for 500 made-up jobs of every kind", () => {
    const notAFit: StatusEntry = { id: "not-a-fit", label: "Not a fit", group: "lost", stageRank: 10 };
    const sets = {
      usual: stages((l) => [...l, notAFit]), low: stages((l) => [...l, notAFit].map((s) => ({ ...s, stageRank: s.stageRank - 3 }))), archived: appliedArchived,
      lost: stages((l) => moveToGroup(l, "applied", "lost")), deleted: withoutApplied,
    };
    const jobs = Array.from({ length: 500 }, (_, n) => anyJob(n * 7919 + 1));
    const undated = (made: Application): Application => ({ ...made, appliedAt: undefined });

    it("is at least Applied whenever the date says that the job was applied to, and else what it is without the date", () => {
      for (const [name, set] of Object.entries(sets)) {
        const rules = stageRules(set), applied = rules.applied && rules.applied.group !== "lost" ? rankOf(rules.applied.stageRank) : -Infinity;
        for (const made of jobs) {
          const byDate = readDate(made.appliedAt) !== null;
          expect([name, made, highestRank(made, rules)]).toEqual([name, made, Math.max(highestRank(undated(made), rules), byDate ? applied : -Infinity)]);
          if (byDate) expect(reachedApplied(made, set)).toBe(true);
        }
      }
    });

    it("leaves whether and when each was applied to as it was", () => {
      const kinds = (set: Settings) => {
        const tally = { never: 0, exact: 0, about: 0, unknown: 0 };
        for (const made of jobs) {
          const answer = appliedOn(made, set), byDate = readDate(made.appliedAt) !== null;
          expect([made, answer]).toEqual([made, byDate ? { day: "2026-12-10", about: false } : appliedOn(undated(made), set)]);
          expect(reachedApplied(made, set)).toBe(answer !== null);
          tally[answer === null ? "never" : "unknown" in answer ? "unknown" : answer.about ? "about" : "exact"]++;
        }
        return tally;
      };
      // Counted by the code from before the date was one of the ways to get to Applied.
      expect(Object.fromEntries(Object.entries(sets).map(([name, set]) => [name, kinds(set)]))).toEqual({
        usual: { never: 142, exact: 121, about: 139, unknown: 98 }, low: { never: 126, exact: 121, about: 147, unknown: 106 }, archived: { never: 138, exact: 120, about: 141, unknown: 101 },
        lost: { never: 166, exact: 117, about: 132, unknown: 85 }, deleted: { never: 383, exact: 117, about: 0, unknown: 0 },
      });
    });
  });

  it("goes by the ranks as they are now", () => {
    expect([rank(job("saved", "screening@05", "rejected@20"), ranked((was) => was * 10)), rank(job("saved"), ranked((was) => was + 1))]).toEqual([40, 2]);
    expect([rank(job("saved", "screening@05", "rejected@20"), ranked((was) => was / 2)), rank(job("saved", "applied@05"), ranked((was) => was - 1))]).toEqual([2, 2]);
  });

  describe("for 2,000 made-up histories", () => {
    /** The rule from before: the stored rank counted beside the moves, also where these tell the whole way. */
    const rankBefore = (made: Application, rules: StageRules): number => {
      const been = stagesOf(made, rules), stored = rankOf(made.maxStageRank);
      const fromLost = been.length === stageIdsOf(made).length && been.some((s) => s.group === "lost" && rankOf(s.stageRank) === stored);
      const byDate = rules.applied && readDate(made.appliedAt) ? [rules.applied] : [];
      return Math.max(...[...been, ...byDate].filter((s) => s.group !== "lost").map((s) => rankOf(s.stageRank)), stored === 0 || fromLost ? -Infinity : stored);
    };
    // The stages below Applied and the lost ones three times each, since there the stored rank can have a say.
    const often = settings.pickLists.statuses.flatMap((s) => Array<StatusEntry>(s.stageRank < 3 ? 3 : 1).fill(s));
    /** A job that went through up to five changes of its stage, as the tracker writes them. One in four has lost a move since,
     * one in four does not say where one came from, and one in eight has an applied date. */
    const history = (seed: number): Application => {
      const dice = random(seed), below = (n: number) => Math.floor(dice() * n), stage = () => often[below(often.length)];
      let made = app("a", stage().id, { createdAt: evening("01") });
      for (let day = 2, left = below(6); left > 0; left--, day += below(4)) made = applyStatusChange(made, stage(), evening(String(day).padStart(2, "0")));
      const kind = below(4), which = below(made.activity.length || 1);
      const activity = kind === 0 ? made.activity.filter((_, i) => i !== which) : kind === 1 ? made.activity.map((entry, i) => (i === which ? withoutFrom([entry])[0] : entry)) : made.activity;
      return freeze({ ...made, activity, ...(below(8) === 0 ? { appliedAt: "2026-12-10" } : {}) });
    };
    const made = Array.from({ length: 2000 }, (_, n) => history(n * 7919 + 1)), rules = stageRules(settings);

    it("leaves which of them were applied to as it was, and puts none of those below Applied", async () => {
      const asked = vi.fn(rankBefore), applied = rankOf(rules.applied?.stageRank);
      vi.resetModules();
      vi.doMock("../../src/domain/stage", async (original) => ({ ...(await original<object>()), highestRank: asked }));
      onTestFinished(() => { vi.doUnmock("../../src/domain/stage"); vi.resetModules(); });
      const before = await import("../../src/domain/appliedOn");
      const sent = made.filter((one) => reachedApplied(one, settings));
      expect(made.filter((one) => before.reachedApplied(one, settings))).toEqual(sent);
      expect(sent.filter((one) => highestRank(one, rules) < applied)).toEqual([]);
      // Some of each. The rule from before was asked, and has said yes and no.
      const said = asked.mock.results.map(({ value }) => value >= applied);
      expect([sent.length, made.length - sent.length, said.filter(Boolean).length, said.filter((yes) => !yes).length].map((n, i) => n > [500, 500, 20, 100][i])).toEqual(Array(4).fill(true));
    });

    it("names the same stages after they got other ranks in the same order, wherever the activity tells the whole way", () => {
      const whole = made.filter((one) => tellsAll(one, rules));
      const gotTo = (one: Application, set: Settings, by = highestRank) => {
        const far = by(one, stageRules(set));
        return set.pickLists.statuses.filter((s) => s.group !== "lost" && s.stageRank <= far).map((s) => s.id);
      };
      const others = [ranked((was) => was * 10), ranked((was) => was - 1), ranked((was) => was / 2)];
      /** How many jobs got to other stages with those ranks than with the usual ones. */
      const moved = (by = highestRank) => others.map((set) => whole.filter((one) => gotTo(one, set, by).join() !== gotTo(one, settings, by).join()).length);
      expect(moved()).toEqual([0, 0, 0]);
      // By the rule from before there were some, and most of all where the ranks got lower.
      expect(moved(rankBefore).map((n, i) => n > [10, 200, 200][i])).toEqual([true, true, true]);
      expect([whole.length, made.length - whole.length, whole.filter((one) => movesOf(one).length > 0).length].map((n) => n > 300)).toEqual([true, true, true]);
    });
  });
});

describe("the name of a company on a page", () => {
  it.each<[unknown, string]>([["Noru Bank", "Noru Bank"], [" Noru Bank ", "Noru Bank"], [5, "5"], ["", "?"], ["  ", "?"], [undefined, "?"], [null, "?"]])("is, where %j is stored, %j", (name, is) => {
    expect(companyName({ co_1: { name } as never }, "co_1")).toBe(is);
  });
  it("is ? for a company that is gone, and for a record that names none", () => {
    const { companies } = records([app("Noru Bank")]);
    expect([companyName(companies, "Noru-Bank"), companyName(companies, "gone"), companyName(companies, ""), companyName(companies, undefined), companyName({}, "gone")]).toEqual(["Noru Bank", "?", "?", "?", "?"]);
  });
});

it.each<[unknown, unknown, string]>([
  ["Backend resume", "v2", "Backend resume (v2)"], ["Backend resume", 3, "Backend resume (3)"], ["Backend resume", " ", "Backend resume"], ["Backend resume", undefined, "Backend resume"], ["", "v1", "? (v1)"], [undefined, null, "?"],
])("a resume with the name %j and the version %j is called %j", (name, version, is) => {
  expect(versionedName({ name, version })).toBe(is);
});

describe("a job as a row", () => {
  const rules = stageRules(settings);
  it("has its company, role and stage, and a question mark for a company that was deleted", () => {
    const job = app("Noru Bank", "final");
    expect(jobOf(job, records([job]).companies, rules)).toEqual({ id: "Noru-Bank", company: "Noru Bank", role: "Data Engineer", stage: "Final round", rank: 7 });
    expect(jobOf(app("Fernway", "gone"), {}, rules)).toEqual({ id: "Fernway", company: "?", role: "Data Engineer", stage: "gone", rank: 0 });
  });

  it("comes in the order of the stages, the furthest first, or in the order of the companies", () => {
    const list = [app("Oakline", "applied"), app("Clover Legal", "final"), app("Tidewater", "applied", { title: "Analyst" }), app("Fernway", "phoned")];
    const jobs = [...list, { ...list[0], id: "second", title: "Analyst" }].map((a) => jobOf(a, records(list).companies, stageRules(withPhoned)));
    expect([...jobs].reverse().sort(byStage).map((j) => j.stage)).toEqual(["Final round", "Applied", "Applied", "Applied", "Phoned"]);
    expect([...jobs].sort(byCompany).map((j) => `${j.company}, ${j.role}`)).toEqual(["Clover Legal, Data Engineer", "Fernway, Data Engineer", "Oakline, Analyst", "Oakline, Data Engineer", "Tidewater, Analyst"]);
  });

  it("comes behind every open one at a lost stage, whatever rank that one kept from the open ones", () => {
    const jobs = [app("Oakline", "oa"), app("Fernway", "saved"), app("Tidewater", "applied")].map((a) => jobOf(a, {}, stageRules(stages((l) => l.map((s) => (s.id === "oa" ? { ...s, group: "lost" } : s))))));
    expect(jobs.sort(byStage).map((j) => [j.id, j.rank])).toEqual([["Tidewater", 3], ["Fernway", 1], ["Oakline", 0]]);
  });

  it("can be made and sorted from a record whose texts are no texts", () => {
    const odd = app("Sample Bank", "saved", { title: 7 as never });
    const jobs = [jobOf(odd, { "Sample-Bank": { name: 5 } as never }, rules), jobOf({ ...odd, title: undefined as never, statusId: undefined as never }, {}, rules)];
    expect(jobs.map((j) => [j.company, j.role, j.stage])).toEqual([["5", "7", "Saved"], ["?", "", ""]]);
    expect([[...jobs].sort(byStage).length, [...jobs].sort(byCompany).length]).toEqual([2, 2]);
  });

  it.each<[string, Partial<Application>, string, boolean, boolean]>([
    ["nothing", {}, "", false, false], ["a text", step("  Tailor resume ", undefined, true), "Tailor resume", true, true], ["only spaces", step("  ", "", true), "", false, false],
    ["only a date", step(undefined, "2026-12-28", true), "", true, true], ["a date nobody can read", step("", "12/28/2026"), "", true, false],
    ["a number", { nextAction: 5 as never, nextActionWaiting: "yes" as never }, "5", true, false], ["null", { nextAction: null as never, nextActionDue: null as never, nextActionWaiting: true }, "", false, false],
  ])("reads a next step that is %s", (_name, extra, text, has, waiting) => {
    const job = app("a", "applied", extra);
    expect([stepText(job), hasStep(job), isWaiting(job)]).toEqual([text, has, waiting]);
  });
});

describe("the day of applying", () => {
  const moves = (...list: [day: string, to: string][]) => list.map(([day, to]) => ({ at: `2026-12-${day}T03:00:00.000Z`, type: "status" as const, to }));
  const on = (statusId: string, extra: Partial<Application> = {}, set = settings) => appliedOn(freeze(app("a", statusId, extra)), set);
  const activity = moves(["10", "applied"], ["12", "applied"], ["14", "screening"]);

  it("is the applied date, else the move to Applied, both exact, and a second move to Applied is no new day", () => {
    expect([on("screening", { appliedAt: "2026-12-05", activity }), on("screening", { activity }), on("screening", { activity: [...activity].reverse() })])
      .toEqual([{ day: "2026-12-05", about: false }, { day: "2026-12-09", about: false }, { day: "2026-12-09", about: false }]);
  });

  it.each([
    ["a rejection by mistake", ["saved", "applied@01", "rejected@20", "applied@21"], "2026-12-01", false],
    ["back from Screening", ["saved", "applied@01", "screening@05", "applied@20"], "2026-12-01", false],
    ["a slip to Saved", ["saved", "applied@01", "saved@20", "applied@20"], "2026-12-01", false],
    ["a slip to Applied", ["saved", "applied@01", "saved@01", "applied@20"], "2026-12-20", false],
    ["a slip to Saved and Preparing, with a lost stage between", ["saved", "applied@01", "saved@20", "rejected@20", "preparing@20", "screening@20"], "2026-12-01", false],
    ["not a fit, then applied", ["saved", "rejected@01", "applied@20"], "2026-12-20", false],
    ["straight to Screening, then back", ["saved", "screening@05", "applied@20"], "2026-12-05", true],
    ["straight to Accepted", ["saved", "accepted@05"], "2026-12-05", true],
    ["added at Screening, then back", ["screening", "applied@20"], "2026-11-20", true],
    ["added at Screening, then a slip to Saved", ["screening", "saved@20", "applied@20"], "2026-11-20", true],
    ["added as rejected, then opened", ["rejected", "applied@20"], "2026-12-20", true],
    ["added as rejected, moved to Withdrawn, then opened", ["rejected", "withdrawn@05", "applied@20"], "2026-12-20", true],
    ["added as rejected, opened, then applied", ["rejected", "saved@05", "applied@20"], "2026-12-20", true],
    ["a slip put right the next day", ["saved", "applied@01", "saved@20", "applied@21"], "2026-12-21", true],
    ["a slip after a real one", ["saved", "applied@01", "saved@05", "applied@07", "saved@07", "applied@20"], "2026-12-20", true],
    ["two slips and then the real one", ["saved", "applied@01", "saved@01", "applied@03", "saved@03", "applied@20"], "2026-12-20", false],
    ["taken back from where its moves begin", ["applied", "saved@05", "applied@20"], "2026-12-20", true],
    ["a slip to Screening", ["saved", "screening@05", "saved@05", "applied@20"], "2026-12-20", false],
    ["a slip to Saved within a longer time", ["saved", "applied@01", "saved@05", "applied@05", "saved@05", "applied@20"], "2026-12-20", true],
    ["a slip put right the next day, and one on that day", ["saved", "applied@01", "saved@20", "applied@21", "saved@21", "applied@21"], "2026-12-21", true],
    ["rejected on the day, and opened later", ["saved", "applied@01", "rejected@01", "saved@20", "applied@21"], "2026-12-21", true],
    ["added as rejected, opened at Applied and taken back that day", ["rejected", "applied@05", "saved@05", "applied@20"], "2026-12-20", true],
  ])("%s", (_, way, day, about) => {
    expect(appliedOn(job(...way), settings)).toEqual({ day, about });
  });

  it("does not lose an application at a stage that is gone", () => {
    expect(appliedOn(job("saved", "applied@01", "phoned@05"), settings)).toEqual({ day: "2026-12-01", about: true });
    expect(appliedOn(app("a", "phoned", { maxStageRank: 2 }), settings)).toBeNull();
    expect([job("saved", "applied@01", "saved@05", "phoned@07"), job("saved", "phoned@05"), app("a", "phoned", { maxStageRank: 3 })].map((made) => appliedOn(made, settings)))
      .toEqual([ADDED, ADDED, { day: "2026-12-01", about: true }]);
    // Saved, a stage that is gone, and no rank of Applied: nothing says that it was sent.
    expect(appliedOn({ ...job("saved", "phoned@05"), maxStageRank: 1 }, settings)).toBeNull();
    // Set to that stage without a move: the only one is the one to Applied.
    expect(on("phoned", { createdAt: ADDED.day, activity: log("saved", "applied@01") })).toEqual({ day: "2026-12-01", about: true });
    // Closing the job from there changes nothing.
    expect(appliedOn(to(job("saved", "applied@01", "phoned@05"), "rejected"), settings)).toEqual({ day: "2026-12-01", about: true });
  });

  it.each<[string[], string, unknown, unknown]>([
    [["saved", "applied@01", "preparing@05", "rejected@08"], "preparing", null, { day: "2026-12-01", about: true }],
    [["saved", "applied@01", "preparing@05", "applied@20"], "preparing", { day: "2026-12-20", about: true }, { day: "2026-12-01", about: true }],
    [["saved", "phoned@05", "saved@10", "applied@20"], "phoned", { day: "2026-12-20", about: true }, { day: "2026-12-20", about: true }],
    [["saved", "preparing@02", "applied@05"], "preparing", { day: "2026-12-05", about: false }, { day: "2026-12-05", about: true }],
    [["saved", "applied@01", "phoned@05", "screening@08"], "phoned", { day: "2026-12-01", about: false }, { day: "2026-12-01", about: true }],
    [["saved", "preparing@05", "rejected@08"], "preparing", null, null],
  ])("%j without %s", (way, id, there, gone) => {
    const without = stages(() => withPhoned.pickLists.statuses.filter((s) => s.id !== id));
    expect([withPhoned, without].map((set) => appliedOn(job(...way), set))).toEqual([there, gone]);
  });

  it("never calls a day exact, and never loses an application, when a stage of the activity is gone", () => {
    const without = Object.fromEntries(settings.pickLists.statuses.map(({ id }) => [id, stages((l) => l.filter((s) => s.id !== id))]));
    const wrong = ways(4).filter((way) => way.length > 1).flatMap((way) => {
      const made = job(...way), before = appliedOn(made, settings);
      const named = new Set(way.map((step) => step.split("@")[0]).filter((id) => id !== "applied"));
      return [...named].map((id) => ({ way, id, before, after: appliedOn(made, without[id]) }))
        .filter(({ after }) => (after ? !("day" in after) || !after.about : before !== null));
    });
    expect(wrong).toEqual([]);
  });

  it("is no later than the first move of a job that was added afterwards", () => {
    const late = app("a", "rejected", { createdAt: "2026-12-23T15:00:00.000Z", activity: [{ at: "2026-12-22T15:00:00.000Z", type: "status", from: "applied", to: "rejected" }] });
    expect(appliedOn(late, settings)).toEqual({ day: "2026-12-22", about: true });
    // The first by its time, not by its place, and only where it is the earlier one.
    const more = { ...late, activity: [...late.activity, ...log("screening", "applied@21")] };
    expect([more, { ...more, createdAt: "2026-12-05" }, { ...more, createdAt: "last year" }, { ...more, createdAt: new Date(Date.UTC(12026, 11, 5)).toISOString() }].map((made) => appliedOn(made, settings)))
      .toEqual(["2026-12-21", "2026-12-05", "2026-12-21", "2026-12-21"].map((day) => ({ day, about: true })));
    expect(appliedOn({ ...more, appliedDayUnknown: true }, settings)).toEqual({ unknown: true });
    // Also where the moves do not tell what it was before.
    expect(appliedOn({ ...late, maxStageRank: 3, activity: withoutFrom(late.activity) }, settings)).toEqual({ day: "2026-12-22", about: true });
  });

  it("reads every time in the home zone when it puts moves in order", () => {
    const activity = [{ at: "2026-12-20T13:00:00.000Z", type: "status" as const, from: "saved", to: "preparing" }, { at: "2026-12-20T09:00", type: "status" as const, from: "preparing", to: "applied" }];
    expect(appliedOn(app("a", "applied", { activity }), settings)).toEqual({ day: "2026-12-20", about: false });
  });

  it("puts moves in order by their time also when the home zone is one that does not exist", () => {
    // Newest first. Noon in UTC is the same day in every zone, so the browser's own zone, which stands in, changes nothing.
    const move = (day: string, from: string, to: string) => ({ at: dayAsInstant(`2026-12-${day}`), type: "status" as const, from, to });
    const activity = [move("20", "saved", "applied"), move("10", "applied", "saved"), move("05", "saved", "applied")];
    expect(on("applied", { activity }, { ...settings, homeTz: "KST" })).toEqual({ day: "2026-12-20", about: true });
  });

  it("takes the day a job was added as the day at home", () => {
    expect(appliedOn(app("a", "applied", { createdAt: "2026-11-21T03:00:00.000Z" }), settings)).toEqual(ADDED);
  });

  it("takes an applied date with a time as the day at home", () => {
    expect(appliedOn(app("a", "applied", { appliedAt: "2026-12-06T03:00:00.000Z" }), settings)).toEqual({ day: "2026-12-05", about: false });
  });

  it("keeps the day through any number of notes", () => {
    let busy = job("saved", "applied@01");
    for (let n = 0; n < 250; n++) busy = appendActivity(busy, { type: "note", text: `Note ${n}` }, "2026-12-24T15:00:00.000Z");
    expect([busy.activity.length, appliedOn(busy, settings)]).toEqual([200, { day: "2026-12-01", about: false }]);
  });

  it("is only about right when nobody knows on which day an earlier time as sent began or ended", () => {
    // It went back to Saved, or from there to Applied, or both, without a move that says so.
    const back = [...log("saved", "applied@01"), ...log("saved", "applied@20")], forth = [...log("saved", "preparing@01"), ...log("applied", "saved@05", "applied@20")];
    const both = [...log("saved", "preparing@01"), ...log("applied", "rejected@05"), ...log("saved", "applied@20")];
    expect([back, forth, both].map((activity) => on("applied", { activity }))).toEqual(Array(3).fill({ day: "2026-12-20", about: true }));
    expect([back, forth, both].map((activity) => on("applied", { activity, appliedDayUnknown: true }))).toEqual(Array(3).fill({ unknown: true }));
    // Back at Saved and at Applied again, both without a day: that is no slip, and the first day does not come back.
    const again = [...log("saved", "applied@05"), ...log("saved", "rejected@10"), ...log("applied", "screening@20")];
    expect(on("screening", { activity: again })).toEqual({ day: "2026-12-01", about: true });
  });

  it("is not changed by closing, by another lost stage, or by opening it again", () => {
    for (const way of ways(4)) {
      const open = job(...way), closed = to(open, "rejected"), moved = to(closed, "withdrawn"), again = to(moved, open.statusId);
      for (const after of [closed, moved, again]) expect([way, appliedOn(after, settings)]).toEqual([way, appliedOn(open, settings)]);
    }
  });

  it("is not changed by other ranks in the same order", () => {
    // The second one gives Applied the rank 0, which is also the one of the lost stages and of a record without a rank.
    for (const other of [ranked((was) => was * 10), ranked((was) => was - 3)]) {
      for (const way of ways(4)) expect([way, appliedOn(job(...way), other)]).toEqual([way, appliedOn(job(...way), settings)]);
    }
    const asked = stages((l) => [...l.map((s) => (s.stageRank >= 3 ? { ...s, stageRank: s.stageRank + 1 } : s)), { id: "asked", label: "Referral asked", group: "open", stageRank: 3 }]);
    expect(appliedOn(job("saved", "applied@01", "rejected@20"), asked)).toEqual({ day: "2026-12-01", about: false });
  });

  it("is not changed for any job by a stage that went from open to won and back, or by the group of Applied", () => {
    const put = (id: string, ...groups: StatusEntry["group"][]) => stages((l) => groups.reduce((list, group) => moveToGroup(list, id, group), l));
    const back = settings.pickLists.statuses.filter((s) => s.group === "open").map((s) => put(s.id, "won", "open"));
    for (const way of ways(3)) {
      const made = job(...way), was = [way, appliedOn(made, settings)];
      for (const set of [...back, put("applied", "won"), put("applied", "lost", "open")]) expect([way, appliedOn(made, set)]).toEqual(was);
      // Settings offers lost for Applied only while no job names it.
      if (!way.some((step) => step.startsWith("applied"))) expect([way, appliedOn(made, put("applied", "lost"))]).toEqual(was);
    }
  });

  it.each([0, undefined, "3rd"])("still knows that a job was applied to when its highest stage is stored as %j", (maxStageRank) => {
    const closed = to(app("a", "applied", { maxStageRank: maxStageRank as never }), "rejected");
    expect([reachedApplied(closed, settings), highestRank(closed, stageRules(settings))]).toEqual([true, 3]);
  });

  it("is dropped when the job goes back below Applied, and stays so when it is closed", () => {
    const back = job("saved", "applied@01", "saved@20");
    expect([back, to(back, "rejected"), to(to(back, "rejected"), "withdrawn")].map((made) => appliedOn(made, settings))).toEqual([null, null, null]);
  });

  it("is there for any won stage, also for one with a rank below Applied", () => {
    const set = stages((l) => l.map((s) => (s.group === "won" ? { ...s, stageRank: 1 } : s)));
    const won = job("saved", "accepted@05");
    expect([won, to(won, "withdrawn"), { ...to(won, "withdrawn"), activity: withoutFrom(to(won, "withdrawn").activity), maxStageRank: 1 }].map((made) => appliedOn(made, set)))
      .toEqual(Array(3).fill({ day: "2026-12-05", about: true }));
  });

  describe("of a closed job whose moves do not tell what it was before", () => {
    const closed = (moved: ActivityEntry[], maxStageRank = 0, set = settings) => on("rejected", { maxStageRank, activity: moved, createdAt: ADDED.day }, set);
    const phoned = stages((l) => [...l, { id: "phoned", label: "Phoned", group: "open", stageRank: 10 }]);
    const exact = { day: "2026-12-01", about: false };

    it("is there when the moves name a stage from Applied on, or the highest stage that is stored is one", () => {
      // The closing move does not say where it came from.
      expect([closed(withoutFrom(log("saved", "applied@01", "rejected@20"))), closed(withoutFrom(log("saved", "applied@01", "saved@05", "rejected@20"))), closed(withoutFrom(log("saved", "preparing@01", "rejected@20")), 2), closed(withoutFrom(log("saved", "rejected@20")), 3)])
        .toEqual([exact, ADDED, null, ADDED]);
      // Nor does the first of two moves between lost stages.
      expect(closed([...withoutFrom(log("saved", "withdrawn@20")), ...log("withdrawn", "rejected@21")], 3)).toEqual(ADDED);
      // The last move leads somewhere else, or there is none.
      expect([closed(log("saved", "applied@01")), closed(log("saved", "applied@01", "saved@05")), closed(log("saved", "preparing@01")), closed([]), closed([], 3)]).toEqual([exact, ADDED, null, null, ADDED]);
    });

    it("goes by the same rule where Applied has a rank below 0: a stored 0 says nothing, and another number does", () => {
      const low = ranked((was) => was - 4); // Preparing -2, Applied -1
      expect([closed([], 0, low), closed([], -2, low), closed([], -1, low), closed([], 0.5, low)]).toEqual([null, null, ADDED, ADDED]);
      expect([closed(withoutFrom(log("saved", "preparing@01", "rejected@20")), 0, low), closed(withoutFrom(log("saved", "applied@01", "rejected@20")), 0, low)]).toEqual([null, exact]);
    });

    it("stays the same when the job is moved on to another lost stage, though the last move then leads to the stage it is at", () => {
      // Set to Rejected without a move: how it went from Saved to there is missing before and after.
      for (const [moved, day] of [[log("saved", "applied@01", "saved@05"), ADDED], [log("saved", "preparing@01"), null]] as const) {
        const made = on("rejected", { maxStageRank: 1, activity: moved, createdAt: ADDED.day });
        expect([made, on("withdrawn", { maxStageRank: 1, activity: [...moved, ...log("rejected", "withdrawn@20")], createdAt: ADDED.day })]).toEqual([day, day]);
      }
      expect(on("withdrawn", { maxStageRank: 3, activity: [...log("saved", "preparing@01"), ...log("rejected", "withdrawn@20")], createdAt: ADDED.day })).toEqual(ADDED);
    });

    it("goes the same way when the stage before was deleted", () => {
      expect([closed(log("saved", "applied@01", "phoned@05", "rejected@20")), closed(log("saved", "phoned@05", "rejected@20"), 1), closed(log("saved", "phoned@05", "rejected@20"), 3)]).toEqual([{ ...exact, about: true }, null, ADDED]);
      expect(closed(log("saved", "phoned@05", "rejected@20"), 1, phoned)).toEqual({ day: "2026-12-05", about: true });
    });

    const rejected = (activity: ActivityEntry[]) => app("a", "rejected", { maxStageRank: 3, activity, createdAt: ADDED.day });
    it.each<[string, Application, Settings]>([
      ["the stage before was deleted", job("saved", "screening@05", "rejected@20"), stages((l) => l.filter((s) => s.id !== "screening"))],
      ["the closing move does not say where it came from", rejected([...log("saved", "preparing@02"), ...withoutFrom(log("preparing", "rejected@10"))]), settings],
      ["it was set to Rejected without a move", rejected(log("saved", "preparing@02")), settings],
    ])("is still only about right when the job is opened again at Applied: %s", (_, made, set) => {
      const moved = to(made, "withdrawn", "21"), again = [to(made, "applied"), to(moved, "applied")];
      expect([made, moved, ...again].map((one) => appliedOn(one, set))).toEqual([ADDED, ADDED, ...Array(2).fill({ day: "2026-12-24", about: true })]);
      expect(again.map((one) => appliedOn({ ...one, appliedDayUnknown: true }, set))).toEqual(Array(2).fill({ unknown: true }));
    });

    it("is about right from then on, also when the move to Applied leads there from an open stage or does not say from where", () => {
      expect(on("applied", { activity: [...log("rejected", "saved@05"), ...withoutFrom(log("saved", "applied@06"))] })).toEqual({ day: "2026-12-06", about: true });
      // The day before that too: it was sent on the 1st, but nobody knows what it was when it was closed.
      const opened = [...log("saved", "applied@01"), ...withoutFrom(log("applied", "rejected@10")), ...log("rejected", "applied@20", "screening@21")];
      expect([on("rejected", { activity: opened.slice(0, 2) }), on("screening", { activity: opened })]).toEqual([exact, { ...exact, about: true }]);
    });

    it("counts a move without a readable time as naming its stages, but not as a day", () => {
      expect(closed(log("saved", "applied@01", "rejected@20").map((entry) => ({ ...entry, at: "soon" })))).toEqual(ADDED);
    });
  });

  describe("when a move has no time that can be read", () => {
    const soon = (list: ActivityEntry[]) => list.map((entry) => ({ ...entry, at: "soon" }));
    const sent = log("saved", "applied@01"), exact = { day: "2026-12-01", about: false }, about = { ...exact, about: true };

    it("is only about right, since nobody knows when it was taken back, and a typed date stays exact", () => {
      const activity = [...sent, ...soon(log("applied", "preparing@02", "applied@03"))];
      expect([on("applied", { activity }), on("applied", { activity, appliedAt: "2026-12-02" }), on("applied", { activity, appliedDayUnknown: true })])
        .toEqual([about, { day: "2026-12-02", about: false }, { unknown: true }]);
    });

    it("is so for every such move that names a stage, and for nothing else in the activity", () => {
      const beside = (entry: object) => on("applied", { createdAt: ADDED.day, activity: [...sent, { type: "status", ...entry } as ActivityEntry] });
      expect([{ at: "soon", from: "applied" }, { at: "soon", to: "saved" }, { at: "soon", to: "phoned" }, { to: "saved" }, { at: 5, to: "saved" }, { at: "2026-12", to: "saved" }].map(beside)).toEqual(Array(6).fill(about));
      expect([{ at: "soon" }, { at: "soon", from: "", to: null }, { at: "soon", type: "note", to: "saved" }].map(beside)).toEqual(Array(3).fill(exact));
    });

    it("goes by the stages and the stored rank when the job is closed, since that move may have been the application", () => {
      const between = log("rejected", "applied@06", "rejected@07"), late = "2026-12-23T15:00:00.000Z";
      const closed = (at: unknown, extra: Partial<Application> = {}, set = settings) =>
        on("rejected", { createdAt: late, activity: [...log("saved", "rejected@05"), ...between.map((entry) => ({ ...entry, at: at as string }))], ...extra }, set);
      expect(["soon", "2026-12", undefined, 5].map((at) => closed(at))).toEqual(Array(4).fill({ day: "2026-12-05", about: true }));
      // The day it was added when that is the earlier one, as for every day that no move gives.
      expect([closed("soon", { createdAt: ADDED.day }), closed("soon", { appliedDayUnknown: true }), closed("soon", { appliedAt: "2026-12-06" })]).toEqual([ADDED, { unknown: true }, { day: "2026-12-06", about: false }]);
      expect(closed("soon", { statusId: "phoned" })).toEqual({ day: "2026-12-05", about: true });
    });

    it("is null for a closed job when neither its stages nor its stored rank say that it was sent", () => {
      const closed = (maxStageRank: number, activity: ActivityEntry[]) => on("rejected", { maxStageRank, createdAt: ADDED.day, activity });
      const way = [...log("saved", "preparing@01"), ...soon(log("preparing", "rejected@05"))];
      // As they are stored, these moves tell the whole way, so nobody asks the rank. In another order, and where the closing one
      // does not say where it came from, they do not.
      expect([2, 0, 3].map((rank) => closed(rank, way))).toEqual([null, null, null]);
      expect([2, 0, 3].map((rank) => closed(rank, [...withoutFrom(way.slice(1)), way[0]]))).toEqual([null, null, ADDED]);
    });

    it.each(["soon", "2026-12", undefined, 5])("is null for a closed job that was taken back by such a move, here at %j, since that one says where it came from", (at) => {
      const closed = (activity: ActivityEntry[], maxStageRank = 3) => on("rejected", { activity, maxStageRank, createdAt: ADDED.day });
      const taken = (...way: string[]) => log(...way).map((entry, i) => (i === 1 ? { ...entry, at: at as string } : entry));
      expect([closed(taken("saved", "applied@01", "saved@05", "rejected@08")), closed(taken("saved", "accepted@01", "preparing@05", "withdrawn@08", "rejected@09"), 10)]).toEqual([null, null]);
    });

    it.each<[string, unknown, unknown]>([
      ["comes from a lost stage", "withdrawn", "saved"], ["comes from a stage that is gone", "phoned", "saved"], ["comes from no stage at all", 5, "saved"],
      ["names only the stage it led to", undefined, "saved"], ["names nothing where it came from", "", "preparing"],
    ])("goes by the stages and the stored rank for a closed job when such a move %s", (_, from, to) => {
      const move = { at: "soon", type: "status", from, to } as ActivityEntry;
      const closed = (activity: ActivityEntry[], maxStageRank: number) => on("rejected", { activity: [move, ...activity], maxStageRank, createdAt: ADDED.day });
      const back = log("saved", "applied@01", "saved@05", "rejected@08"), never = log("saved", "preparing@01", "rejected@08");
      // Applied is named; only the stored rank says so; nothing does.
      expect([closed(back, 3), closed(back, 0), closed(never, 3), closed(never, 2)]).toEqual([ADDED, ADDED, ADDED, null]);
    });

    it("lets an open or a won stage speak for itself", () => {
      const activity = [...log("saved", "rejected@05"), ...soon(log("rejected", "applied@06", "saved@07"))];
      expect([on("saved", { activity, maxStageRank: 3, createdAt: ADDED.day }), on("accepted", { activity, createdAt: ADDED.day })]).toEqual([null, ADDED]);
    });

    it("is never exact, and never lost, whichever move it is", () => {
      const wrong = ways(4).flatMap((way) => {
        const made = job(...way), before = appliedOn(made, settings);
        return made.activity.map((_, n) => ({ way, n, before, after: appliedOn({ ...made, activity: made.activity.map((entry, i) => (i === n ? { ...entry, at: "soon" } : entry)) }, settings) }))
          .filter(({ after }) => (after ? !("day" in after) || !after.about : before !== null));
      });
      expect(wrong).toEqual([]);
    });

    it("never calls a closed job unsent that was sent when it was closed, whichever of its moves have none", () => {
      const lost = new Set(["rejected", "withdrawn"]);
      const closed = ways(4).filter((way) => way.length > 1 && lost.has(way.at(-1)!.split("@")[0])).map((way) => job(...way)).filter((made) => reachedApplied(made, settings));
      const wrong = closed.flatMap((made) => Array.from({ length: 2 ** made.activity.length }, (_, which) => made.activity.map((entry, i) => ((which >> i) & 1 ? { ...entry, at: "soon" } : entry))))
        .filter((activity) => !reachedApplied(app("a", activity.at(-1)!.to, { maxStageRank: 0, activity }), settings));
      expect([closed.length > 200, wrong]).toEqual([true, []]);
    });
  });

  it("goes by the time of the moves and not by their place in the list, which counts only at the same time", () => {
    const [applied, saved, again] = log("saved", "applied@01", "saved@20", "applied@21");
    expect([[again, applied, saved], [saved, again, applied]].map((moved) => on("applied", { activity: moved }))).toEqual(Array(2).fill({ day: "2026-12-21", about: true }));
    // The same moment with another offset, so that the text alone would put it last.
    const slip = [saved, { ...again, at: "2026-12-21T12:00:00+09:00" }];
    expect(slip.map((entry) => +new Date(entry.at))).toEqual(Array(2).fill(+new Date(evening("20"))));
    expect([[applied, ...slip], [...slip, applied]].map((moved) => on("applied", { activity: moved }))).toEqual(Array(2).fill({ day: "2026-12-01", about: false }));
    // Within one day too: Screening came first, so that day is only about right.
    const hours = log("saved", "screening@20", "preparing@20", "applied@20").map((entry, i) => ({ ...entry, at: `2026-12-20T1${i}:00:00-05:00` }));
    expect(on("applied", { activity: [...hours].reverse() })).toEqual({ day: "2026-12-20", about: true });
  });

  describe("by the order in which the moves are stored, home in Seoul", () => {
    const seoul = { ...settings, homeTz: "Asia/Seoul" }, added = "2026-12-23T03:00:00.000Z";
    /** A job, added on December 23, that went a way as in `logAt`, and is where that ended. */
    const went = (way: string[], extra: Partial<Application> = {}) => freeze(app("a", way.at(-1)?.split("@")[0], { createdAt: added, activity: logAt(...way), ...extra }));
    const day = (way: string[], extra: Partial<Application> = {}) => appliedOn(went(way, extra), seoul);

    it.each<[string, string[], unknown, unknown]>([
      ["to Applied, a day alone, back to Saved and withdrawn on that day", ["saved", "applied@27T12:00", "saved@27T01:00", "withdrawn@27T02:00"], null, null],
      ["rejected, a day alone, opened at Applied and rejected on that day", ["saved", "rejected@27T12:00", "applied@27T01:00", "rejected@27T02:00"], { day: "2026-12-27", about: false }, { day: "2026-12-27", about: false }],
      ["opened again at Saved at a time that nobody can read", ["applied", "rejected@24T01:00", "saved@soon", "withdrawn@27T02:00"], null, null],
      ["added as rejected, to Applied, a day alone, back to Saved and rejected on that day", ["rejected", "applied@27T12:00", "saved@27T01:00", "rejected@27T02:00"], null, null],
      ["through a stage that is gone, a day alone, and closed on that day", ["saved", "applied@26T01:00", "saved@27T12:00", "phoned@27T01:00", "saved@27T02:00", "rejected@27T03:00"], null, null],
    ])("is the same before and after a job is closed: %s", (_, way, open, closed) => {
      expect([day(way.slice(0, -1)), day(way)]).toEqual([open, closed]);
    });

    it("is the same once an import or a mail has put the log in order, which goes by day and keeps the order within one", () => {
      const way = ["saved", "applied@27T12:00", "saved@27T01:00", "withdrawn@27T02:00"], called: ActivityEntry = { at: "2026-12-26T03:00:00.000Z", type: "note", text: "They called" };
      for (const steps of [way, way.slice(0, -1)]) {
        const before = went(steps, { activity: [...logAt(...steps), called] }), [note, ...moved] = byDay(before.activity, seoul.homeTz);
        expect([note, moved]).toEqual([called, logAt(...steps)]);
        expect([before, { ...before, activity: [note, ...moved] }].map((job) => appliedOn(job, seoul))).toEqual([null, null]);
      }
      // By time, the day alone would come last, and the job would look as if it had been closed at Applied.
      expect(day(way, { activity: logAt(...way).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) })).not.toBeNull();
    });

    /** Every way of up to four moves between a stage before Applied, Applied and a lost one. */
    const short: string[][] = [["saved"], ["applied"], ["rejected"]];
    for (const way of short) if (way.length < 5) short.push(...["saved", "applied", "rejected"].filter((id) => id !== way.at(-1)).map((id) => [...way, id]));

    it("is not changed by closing or by opening again, whichever moves are stored as a day alone, and is the one of the way as it was made", () => {
      /** The day and the hour of a move: all of them on one day, or two on each. */
      const clocks = [(n: number) => ["27", n], (n: number) => [String(24 + (n >> 1)), n % 2]] as const;
      const wrong: unknown[] = [];
      let jobs = 0;
      for (const clock of clocks) for (const way of short) {
        const last = way.length - 1, at = (n: number, minutes = "00") => { const [on, hour] = clock(n); return `${on}T0${hour}:${minutes}`; };
        /** `alone`: a bit for each move that is stored as a day alone. */
        const made = (alone: number) => way.map((id, n) => (n === 0 ? id : `${id}@${(alone >> (n - 1)) & 1 ? `${clock(n)[0]}T12:00` : at(n)}`));
        const was = JSON.stringify(day(made(0)));
        for (let alone = 0; alone < 2 ** last; alone++) {
          const closed = [...made(alone), `withdrawn@${at(last, "20")}`], again = [...closed, `${way[last]}@${at(last, "40")}`];
          for (const one of [made(alone), closed, again]) if (JSON.stringify(day(one)) !== was) wrong.push({ one, is: day(one), was });
          jobs++;
        }
      }
      expect([jobs, wrong]).toEqual([2046, []]);
    });

    it("goes by the times where every move has one of its own, in whatever order the moves are stored", () => {
      const orders = (list: ActivityEntry[]): ActivityEntry[][] => (list.length < 2 ? [list] : list.flatMap((one, i) => orders(list.filter((_, n) => n !== i)).map((rest) => [one, ...rest])));
      const wrong = short.flatMap((way) => {
        const made = went(way.map((id, n) => (n === 0 ? id : `${id}@27T0${n}:00`))), was = JSON.stringify(appliedOn(made, seoul));
        return orders(made.activity).filter((activity) => JSON.stringify(appliedOn({ ...made, activity }, seoul)) !== was).map((activity) => ({ way, activity, was }));
      });
      expect(wrong).toEqual([]);
    });

    describe("with a move whose time nobody can read", () => {
      it("counts that move as one that led to its stage, and calls every day about right", () => {
        const sent = { day: "2026-12-05", about: true };
        // It is the move after the job was sent, the one that closed it, and one before.
        expect([day(["saved", "applied@05T01:00", "screening@soon"]), day(["saved", "applied@05T01:00", "rejected@soon"]), day(["saved", "preparing@soon", "applied@05T01:00"])]).toEqual([sent, sent, sent]);
        // It closed a job that had been taken back, which stays so whatever rank is stored.
        expect([day(["saved", "applied@05T01:00", "saved@06T01:00", "rejected@soon"]), day(["saved", "applied@05T01:00", "saved@06T01:00", "rejected@soon"], { maxStageRank: 3 })]).toEqual([null, null]);
      });

      it("does not know the day when that is the move that made it sent, and takes the day it was added or the earliest one", () => {
        expect(day(["saved", "preparing@05T01:00", "applied@soon", "screening@07T01:00"])).toEqual({ day: "2026-12-05", about: true });
        expect(day(["saved", "applied@24T01:00", "saved@25T01:00", "applied@soon"])).toEqual({ day: "2026-12-23", about: true });
        expect(day(["saved", "applied@soon"], { createdAt: "yesterday" })).toEqual({ unknown: true });
        // Back on a day that nobody knows is no slip.
        expect(day(["saved", "applied@05T01:00", "saved@soon", "applied@soon"])).toEqual({ day: "2026-12-05", about: true });
        expect(day(["saved", "applied@05T01:00", "saved@soon", "applied@20T01:00"])).toEqual({ day: "2026-12-20", about: true });
      });
    });

    it("takes the earliest day that can be read, and not the one of the first move", () => {
      expect(day(["applied", "screening@22T01:00", "rejected@20T01:00"])).toEqual({ day: "2026-12-20", about: true });
      expect(day(["applied", "screening@soon", "oa@22T01:00", "rejected@21T01:00"])).toEqual({ day: "2026-12-21", about: true });
      // A year of five digits is the later one, though its text comes first.
      const far = went(["applied", "screening@22T01:00", "rejected@21T01:00"]);
      expect(appliedOn({ ...far, activity: [{ ...far.activity[0], at: new Date(Date.UTC(12026, 11, 5)).toISOString() }, far.activity[1]] }, seoul)).toEqual({ day: "2026-12-21", about: true });
    });
  });

  it("is only about right when the move led to another stage of the rank of Applied, or came from a stage that is gone, but not when it does not say from where", () => {
    expect([on("phoned", { activity: log("saved", "phoned@05") }, withPhoned), on("applied", { activity: log("saved", "phoned@05", "applied@06") }, withPhoned), on("applied", { activity: log("phoned", "applied@06") }), on("applied", { activity: withoutFrom(log("rejected", "applied@06")) })])
      .toEqual([{ day: "2026-12-05", about: true }, { day: "2026-12-05", about: true }, { day: "2026-12-06", about: true }, { day: "2026-12-06", about: false }]);
    // Saved is known, but not whether the deleted stage after it came before or after Applied.
    expect(on("applied", { activity: log("saved", "phoned@05", "applied@06") })).toEqual({ day: "2026-12-06", about: true });
    // The move before says it: the job was at a lost stage, and nothing is known of the time before that.
    expect(on("applied", { activity: withoutFrom(log("saved", "rejected@05", "applied@06")) })).toEqual({ day: "2026-12-06", about: true });
    expect(on("applied", { activity: [...log("saved", "rejected@05"), ...withoutFrom(log("rejected", "applied@06"))] })).toEqual({ day: "2026-12-06", about: true });
    // An empty stage is one that is not said, and not one that is gone.
    for (const none of ["", null as never]) expect(on("applied", { activity: [{ ...log("saved", "preparing@05")[0], to: none }, { ...log("preparing", "applied@06")[0], from: none }] })).toEqual({ day: "2026-12-06", about: false });
  });

  it("is about right from the first move past Applied, also straight to Accepted, else from the day the job was added", () => {
    expect([on("final", { activity: moves(["14", "screening"], ["16", "final"]) }), on("accepted", { activity: moves(["14", "accepted"]) }), on("applied", { appliedAt: "12/05/2026" }), on("rejected", { maxStageRank: 3, activity: moves(["14", "rejected"]) })])
      .toEqual([{ day: "2026-12-13", about: true }, { day: "2026-12-13", about: true }, { day: "2026-12-01", about: true }, { day: "2026-12-01", about: true }]);
  });

  it("takes moves by their time, and passes over one before Applied, to a stage that is gone or without a readable time", () => {
    const list = [...moves(["16", "final"], ["14", "screening"], ["08", "preparing"], ["09", "gone"], ["10", "rejected"]), { at: "soon", type: "status" as const, to: "applied" }, { ...moves(["11", "applied"])[0], type: "note" as const }];
    expect(on("final", { activity: list })).toEqual({ day: "2026-12-13", about: true });
  });

  it("is unknown when the record says so, unless a date or a move to Applied is there, or when the day it was added cannot be read", () => {
    const appliedDayUnknown = true as const;
    expect([on("screening", { appliedDayUnknown, activity: moves(["14", "screening"]) }), on("applied", { appliedDayUnknown, appliedAt: "2026-12-05" }), on("applied", { appliedDayUnknown, activity: moves(["12", "applied"]) }), on("applied", { createdAt: "yesterday" })])
      .toEqual([{ unknown: true }, { day: "2026-12-05", about: false }, { day: "2026-12-11", about: false }, { unknown: true }]);
    const marked = (...way: string[]) => appliedOn({ ...job(...way), appliedDayUnknown }, settings);
    expect([marked("saved", "screening@05", "applied@20"), marked("saved", "applied@20"), marked("rejected", "applied@20"), marked("saved")])
      .toEqual([{ unknown: true }, { day: "2026-12-20", about: false }, { unknown: true }, null]);
    expect(on("applied", { appliedDayUnknown: "yes" as never })).toEqual({ day: "2026-12-01", about: true });
  });

  it("is null for a job that never reached Applied, and goes by the applied date alone when Applied was deleted", () => {
    expect([on("saved"), on("preparing", { appliedDayUnknown: true }), on("rejected"), on("saved", { maxStageRank: 5 }), on("gone"), on("screening", { activity }, withoutApplied)]).toEqual([null, null, null, null, null, null]);
    expect([on("saved", { appliedAt: "2026-12-20" }), on("gone", { appliedAt: "2026-12-20" }), on("screening", { appliedAt: "2026-12-20" }, withoutApplied)]).toEqual(Array(3).fill({ day: "2026-12-20", about: false }));
    // A stage that is gone does not say how far the job is, but the highest rank that is stored does.
    const nowhere = { ...app("a"), statusId: undefined as never, activity: log("saved", "applied@09", "saved@10") };
    expect([on("gone", { maxStageRank: 5 }), on("", { maxStageRank: 5 }), appliedOn(nowhere, settings)]).toEqual(Array(3).fill({ day: "2026-12-01", about: true }));
    expect([on("screening", {}, appliedArchived), reachedApplied(app("a", "applied"), settings), reachedApplied(app("a"), settings)]).toEqual([{ day: "2026-12-01", about: true }, true, false]);
  });

  describe("of a job at a lost stage that has a rank of its own", () => {
    const stage = (group: StatusEntry["group"]): StatusEntry => ({ id: "not-a-fit", label: "Not a fit", group, stageRank: 10 });
    const set = stages((l) => [...l, stage("lost")]);
    const added = { day: "2026-12-01", about: true };
    const move = (job: Application, to: StatusEntry) => appliedOn(freeze(applyStatusChange(freeze(job), to, "2026-12-14T03:00:00.000Z")), set);

    it("is null when the job was never applied to, also when the stage was still open at the time of the move", () => {
      expect([move(app("a"), stage("lost")), move(app("a"), stage("open")), move(app("a", "applied"), stage("lost")), move(app("a", "applied"), stage("open"))]).toEqual([null, null, added, added]);
    });

    it("goes by the log when the highest rank stored is the one of that stage", () => {
      const log = (...ids: string[]) => ids.slice(1).map((to, i) => ({ at: `2026-12-1${i}T03:00:00.000Z`, type: "status" as const, from: ids[i], to }));
      const been = (...ids: string[]) => on(ids.at(-1)!, { maxStageRank: 10, activity: log(...ids) }, set);
      expect([been("not-a-fit"), been("saved", "not-a-fit"), been("saved", "not-a-fit", "preparing", "rejected")]).toEqual([null, null, null]);
      expect([been("applied", "not-a-fit"), been("saved", "screening", "not-a-fit"), been("saved", "not-a-fit", "applied", "rejected"), been("accepted", "not-a-fit")])
        .toEqual([added, { day: "2026-12-09", about: true }, { day: "2026-12-10", about: false }, added]);
      // An import can leave out where a job came from.
      expect(on("not-a-fit", { maxStageRank: 10, activity: moves(["13", "screening"], ["14", "not-a-fit"]) }, set)).toEqual({ day: "2026-12-12", about: true });
    });

    it("may have been applied to at a stage that is gone and had the same rank", () => {
      const both = stages((l) => [...l, { id: "take-home", label: "Take-home", group: "open", stageRank: 10 }, stage("lost")]);
      const been = (set: Settings, ...way: string[]) => on("not-a-fit", { maxStageRank: 10, createdAt: ADDED.day, activity: log(...way) }, set);
      const way = ["saved", "take-home@05", "not-a-fit@20"];
      // `set` is without Take-home.
      expect([been(both, ...way), been(set, ...way), been(both, "saved", "not-a-fit@20"), been(set, "saved", "not-a-fit@20")]).toEqual([{ day: "2026-12-05", about: true }, ADDED, null, null]);
    });

    it("goes by the highest rank when that is not the one of the stage, whatever the log holds", () => {
      const activity = [null, "Called", { type: "status" }, { type: "note", to: "not-a-fit" }] as never;
      expect([on("not-a-fit", { maxStageRank: 3 }, set), on("not-a-fit", { maxStageRank: 2 }, set), on("rejected", { maxStageRank: 10, activity }, set)]).toEqual([added, null, added]);
    });
  });

  it("is still there when the home zone is one that does not exist", () => {
    const set = { ...settings, homeTz: "Nowhere/Town" };
    expect([on("applied", { appliedAt: "2026-12-05" }, set), reachedApplied(app("a", "saved", { appliedAt: "2026-12-05" }), set)]).toEqual([{ day: "2026-12-05", about: false }, true]);
  });
});

it("keeps a day without a time the same day in every zone", () => {
  for (const zone of ["Pacific/Kiritimati", "Pacific/Auckland", "America/Toronto", "Pacific/Pago_Pago"]) expect([dayOf(dayAsInstant("2026-12-20"), zone), dayOf("2026-12-20", zone), dayOf("2026-12-20T07:00:00-05:00", zone)]).toEqual(["2026-12-20", "2026-12-20", "2026-12-20"]);
  expect([dayAsInstant("2026-12-20"), dayOf("2026-12-20T12:00:00.001Z", "Pacific/Auckland"), dayOf("2026-12-20T03:00:00.000Z", TZ), dayOf("12/20/2026", TZ), dayOf(undefined, TZ), dayOf(20261220, TZ)])
    .toEqual(["2026-12-20T12:00:00.000Z", "2026-12-21", "2026-12-19", null, null, null]);
});

it("keeps a bare date the same day where midnight at home is noon in UTC", () => {
  // In June Auckland is twelve hours ahead: its midnight is exactly 12:00 UTC of the day before.
  expect([dayOf("2026-06-20", "Pacific/Auckland"), dayOf(dayAsInstant("2026-06-20"), "Pacific/Auckland"), dayOf("1969-06-20T12:00:00.000Z", "Pacific/Auckland")]).toEqual(["2026-06-20", "2026-06-20", "1969-06-20"]);
});

it("gives the day of a date or a time in a zone, and null for what is neither", () => {
  expect([dayIn("2026-12-20T03:00:00.000Z", TZ), dayIn("2026-12-20T12:00:00.000Z", "Pacific/Auckland"), dayIn("2026-12-20", "Pacific/Auckland"), dayIn("12/20/2026", TZ), dayIn(null, TZ), dayIn(20261220, TZ)])
    .toEqual(["2026-12-19", "2026-12-21", "2026-12-20", null, null, null]);
});

it.each<[string, unknown, string[]]>([
  ["short texts", ["remote", "go"], ["remote", "go"]], ["other things", ["remote", 5, { lang: "go" }, null, "", "  ", undefined, false], ["remote", "5", '{"lang":"go"}', "false"]],
  ["the same twice", ["5", 5, " 5 "], ["5"]], ["nothing", [], []], ["no list", undefined, []], ["null", null, []], ["a text", " remote ", ["remote"]], ["an empty text", " ", []],
  ["a number", 5, ["5"]], ["an object", { lang: "go" }, ['{"lang":"go"}']],
])("reads a list of short texts that holds %s", (_name, stored, expected) => {
  expect(tagsOf(freeze(stored))).toEqual(expected);
});

it("survives records without their lists and with a rank that is no number, and mends the rank with the next change of stage", () => {
  const bare = freeze(app("a", "saved", { activity: undefined as never, maxStageRank: "3rd" as never }));
  const next = applyStatusChange(bare, stageRules(settings).applied as StatusEntry, "2026-12-25T14:00:00.000Z");
  expect([next.maxStageRank, next.activity.length]).toEqual([3, 1]);
  const day = { day: "2026-12-01", about: true };
  expect([undefined, "Called", [null, "Called", { type: "status", to: "applied" }]].map((activity) => appliedOn({ ...bare, statusId: "applied", activity: activity as never }, settings))).toEqual([day, day, day]);
  expect([NaN, Infinity, undefined, null, "", "3rd", "Infinity", "9".repeat(400), [4]].map(rankOf)).toEqual(Array(9).fill(0));
  expect([rankOf(4), rankOf("5"), rankOf(" 10 "), rankOf("2.5"), rankOf("-1"), rankOf("1e3"), listOf([1]), listOf(undefined), listOf("Called" as never)]).toEqual([4, 5, 10, 2.5, -1, 1000, [1], [], []]);
  const odd = { ...(stageRules(settings).applied as StatusEntry), stageRank: "3rd" as never };
  expect(applyStatusChange(freeze(app("a", "saved", { maxStageRank: undefined as never })), odd, "2026-12-25T14:00:00.000Z").maxStageRank).toBe(0);
});

it("keeps an activity that is no list as a note, and makes none of one that is missing", () => {
  const time = "2026-12-25T14:00:00.000Z";
  const entry = { at: time, type: "status", from: "saved", to: "applied" };
  const stored = (activity: unknown) => freeze(app("a", "saved", { activity: activity as never }));
  const moved = (activity: unknown) => applyStatusChange(stored(activity), stageRules(settings).applied as StatusEntry, time).activity;
  const note = (text: string) => ({ at: "2026-12-01T12:00:00.000Z", type: "note", text });
  expect([moved("Called Noor Haddad"), moved({ 0: "Called" }), moved(7)]).toEqual([[note("Called Noor Haddad"), entry], [note('{"0":"Called"}'), entry], [note("7"), entry]]);
  expect([moved(undefined), moved(null), moved("")]).toEqual([[entry], [entry], [entry]]);
  expect(appendActivity(stored("Called Noor Haddad"), { type: "note", text: "Wrote back" }, time).activity).toEqual([note("Called Noor Haddad"), { at: time, type: "note", text: "Wrote back" }]);
});

it("reads only what begins with a whole date", () => {
  expect(["16:30", "2026", "202612", "2026-12", "2026-W50", "2026-W50-3", "2026-340", "2026340", "1630", "2026-13-01"].map((value) => readDate(value))).toEqual(Array(10).fill(null));
  // A time with an offset, whose digits could be those of a day.
  expect(["101530-0500", "101112-0500", "101112-05"].map((value) => readDate(value))).toEqual([null, null, null]);
  expect(["2026-12-05", "20261205", "2026-12-05T10:00:30.000Z", "2026-12-05T10:00:30-05:00", new Date(Date.UTC(12026, 11, 5)).toISOString()].map((value) => readDate(value)?.toUTC().toISO()))
    .toEqual(["2026-12-05T00:00:00.000Z", "2026-12-05T00:00:00.000Z", "2026-12-05T10:00:30.000Z", "2026-12-05T15:00:30.000Z", "+012026-12-05T00:00:00.000Z"]);
  expect([formatDay("2026-12"), formatDay("16:30"), appliedOn(app("a", "applied", { appliedAt: "2026-12" }), settings)]).toEqual(["2026-12", "16:30", { day: "2026-12-01", about: true }]);
});

it("writes days and places in English, with the year when it is far away", () => {
  expect([dayLabel("2026-12-28", "2026-12-25"), dayLabel("2099-01-05", "2026-12-25"), placeOf("America/Argentina/Buenos_Aires")]).toEqual(["Mon, Dec 28", "Mon, Jan 5, 2099", "Buenos Aires"]);
  expect([daysFrom("2026-10-31", "2026-11-02"), daysFrom("2026-12-25", "2026-12-17")]).toEqual([2, -8]);
});

it("writes the year from 300 days away on, before and after, and a day nobody can read as it is stored", () => {
  expect([dayLabel("2027-10-20", "2026-12-25"), dayLabel("2027-10-21", "2026-12-25"), dayLabel("2026-03-01", "2026-12-25"), dayLabel("2026-02-28", "2026-12-25"), dayLabel("12/20/2026", "2026-12-25")])
    .toEqual(["Wed, Oct 20", "Thu, Oct 21, 2027", "Sun, Mar 1", "Sat, Feb 28, 2026", "12/20/2026"]);
  expect([daysFrom("2026-12-25", "12/20/2026"), placeOf("UTC"), placeOf("Asia/Ho_Chi_Minh"), placeOf(undefined as never)]).toEqual([Infinity, "UTC", "Ho Chi Minh", ""]);
});

it("writes a day inside a sentence without its weekday, with the year when it is far away", () => {
  expect(["2026-12-03", "2026-03-01", "2026-01-05", "2027-12-20", "soon"].map((day) => shortDay(day, "2026-12-25"))).toEqual(["Dec 3", "Mar 1", "Jan 5, 2026", "Dec 20, 2027", "soon"]);
});

describe("the made-up records", () => {
  it("have ids that a storage path takes, and a company for each job", () => {
    const set = records([app("Noru Bank", "final"), app("Sable Media")], [round("Noru Bank", "2026-12-28T16:00", {}, "Asia/Seoul"), round("Noru Bank")], [person("Noor Haddad", "2026-11-22")]);
    expect([Object.keys(set.applications), Object.keys(set.interviews), Object.keys(set.contacts)]).toEqual([["Noru-Bank", "Sable-Media"], ["Noru-Bank-2026-12-28T16-00", "Noru-Bank"], ["Noor-Haddad"]]);
    expect([set.companies["Noru-Bank"].name, set.applications["Noru-Bank"].maxStageRank, set.interviews["Noru-Bank-2026-12-28T16-00"]])
      .toMatchObject(["Noru Bank", 7, { applicationId: "Noru-Bank", roundTypeId: "system-design", outcome: "pending", scheduledAt: { at: "2026-12-28T07:00:00.000Z", tz: "Asia/Seoul" } }]);
    expect(set.interviews["Noru-Bank"].scheduledAt).toBeUndefined();
  });

  it("have deadlines with and without a time, and a clock that stands on a Friday morning", () => {
    expect([onDay("2026-12-25"), atTime("2026-12-25T14:00", "Asia/Seoul")]).toEqual([{ deadline: { at: "2026-12-26T04:59:59.999Z", tz: TZ, dateOnly: true } }, { deadline: { at: "2026-12-25T05:00:00.000Z", tz: "Asia/Seoul", dateOnly: false } }]);
    expect([now.toUTC().toISO(), now.weekday, at("2026-12-25T09:00", "Asia/Seoul").toUTC().toISO()]).toEqual(["2026-12-25T14:00:00.000Z", 5, "2026-12-25T00:00:00.000Z"]);
  });
});

it("reads each time once for the days of a whole tracker, and works out only what is new", () => {
  const list = Array.from({ length: 20 }, () => job("saved", "applied@01", "screening@08", "rejected@20"));
  const set = { ...settings }, ask = (all = list, by: Settings = set) => all.map((a) => appliedOn(a, by));
  const read = vi.spyOn(DateTime, "fromISO");
  onTestFinished(() => read.mockRestore());
  /** How many stored times were read since the last look. */
  const reads = () => { const n = read.mock.calls.length; read.mockClear(); return n; };
  const days = ask();
  // The three moves of each job. It has no applied date, and nobody needs the day it was added.
  expect([days, reads()]).toEqual([Array(20).fill({ day: "2026-12-01", about: false }), 60]);
  expect([ask(), reads()]).toEqual([days, 0]);
  // Nor are they read again for how far each job got, for whether its moves tell the whole way, and for their order.
  const rules = stageRules(set);
  expect([list.map((a) => [tellsAll(a, rules), highestRank(a, rules), movesInOrder(a, rules) === movesInOrder(a, rules)]), reads()]).toEqual([Array(20).fill([true, 4, true]), 0]);
  const changed = list.map((a, i) => (i === 7 ? freeze({ ...a, appliedAt: "2026-12-03" }) : a));
  expect([ask(changed)[7], reads()]).toEqual([{ day: "2026-12-03", about: false }, 1]);
  // Other stages or another home zone can change every answer.
  const without = { ...withoutApplied };
  expect([ask(list, without)[0], ask(list, { ...set, homeTz: "Asia/Seoul" })[0], ask(list, without)[0], ask()[0]]).toEqual([null, { day: "2026-12-02", about: false }, null, days[0]]);
});

it("reads a day and its time at once as they are read one by one", () => {
  const times = ["2026-12-20", "2026-06-20", "2026-12-20T12:00:00.000Z", "2026-12-20T07:00:00-05:00", "2026-12-20T12:00:00", "2026-12-20T01:00:00", "2026-12-20T00:00:00", "2026-12-20T03:30:00.000Z", "2026-12-20T12:00:00.001Z", "1969-06-20T12:00:00.000Z", "1969-06-20T03:00:00Z", "20261220T120000Z", "2026-12-20T24:00:00Z", "2026-12", "16:30", "soon", "", undefined, null, 20261220, {}];
  for (const zone of [TZ, "Asia/Seoul", "Pacific/Auckland", "Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"]) for (const one of times) {
    const day = dayOf(one, zone);
    expect([zone, one, dayAndTime(one, zone)]).toEqual([zone, one, day && { day, time: Number(readDate(one, zone)) }]);
  }
});
