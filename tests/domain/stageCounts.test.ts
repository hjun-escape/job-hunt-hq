import { describe, it, expect } from "vitest";
import { buildAsset } from "../../src/domain/factories";
import { openStages } from "../../src/domain/funnel";
import { shareOf, shareWords, shownStages, splitBy, stageCounts, stageSentence } from "../../src/domain/stageCounts";
import { applyStatusChange, findStatus } from "../../src/domain/status";
import type { Application, Settings, StatusEntry } from "../../src/domain/types";
import { app, appliedArchived, early, earlyChosen, earlyJobs, goingThrough, settings, stages, went, withoutApplied } from "./made";

const many = (n: number, status: string, extra: Partial<Application> = {}) => Array.from({ length: n }, (_, i) => app(`${status} ${i}`, status, extra));
const count = (apps: Application[], set: Settings = settings) => Object.fromEntries(stageCounts(apps, shownStages(apps, set), set).map((s) => [s.id, [s.now, s.got, s.share]]));

it("counts who is there, who got this far, and from ten up the share of those that got to Applied", () => {
  const got = count([...many(5, "saved"), ...many(6, "applied"), ...many(3, "screening"), ...many(1, "rejected", { maxStageRank: 7 })]);
  expect([got.saved, got.applied, got.screening, got.final, got.offer]).toEqual([[5, 15, null], [6, 10, null], [3, 4, 40], [0, 1, 10], [0, 0, null]]);
  expect(count([...many(6, "applied"), ...many(3, "screening")]).screening).toEqual([3, 3, null]);
  expect(count(many(1, "saved", { maxStageRank: "3rd" as never })).saved).toEqual([1, 1, null]);
});
it("goes by the stages a job was at, with their ranks of today, and by no rank of a lost stage", () => {
  const to = (job: Application, id: string, set = settings) => applyStatusChange(job, findStatus(set, id) as StatusEntry, "2026-12-20T15:00:00.000Z");
  const asked = stages((l) => [...l.map((s) => (s.stageRank >= 3 ? { ...s, stageRank: s.stageRank + 1 } : s)), { id: "asked", label: "Referral asked", group: "open", stageRank: 3 }]);
  const noShow = stages((l) => [...l, { id: "noShow", label: "No show", group: "lost", stageRank: 9 }]);
  const got = (job: Application, set = settings) => { const c = count([job], set); return [c.saved, c.applied, c.screening].map(([, n]) => n); };
  expect(got(to(app("a", "applied"), "rejected"), asked)).toEqual([1, 1, 0]);
  expect(got(to(app("a", "screening", { maxStageRank: undefined }), "rejected"))).toEqual([1, 1, 1]);
  expect(got({ ...to(app("a"), "noShow", noShow), maxStageRank: 9 }, noShow)).toEqual([1, 0, 0]);
});
it("reads a rank that is a text as its number, and one that is missing or no number as 0", () => {
  const set = stages(() => [1, "soon", "2", undefined, 10].map((stageRank, i) => ({ id: `s${i}`, label: `Stage ${i}`, group: "open" as const, stageRank: stageRank as number })));
  // Each left a stage that counts as 0 for one that is gone, so that the stored rank says how far it got.
  const activity = [{ at: "2026-12-20T15:00:00.000Z", type: "status" as const, from: "s1", to: "closed" }];
  const jobs = [0, 1, "2", 10, "soon", undefined].map((maxStageRank, i) => ({ ...app(`a${i}`, "closed", { activity }), maxStageRank: maxStageRank as number }));
  expect(stageCounts(jobs, openStages(set), set).map((s) => [s.id, s.got])).toEqual([["s1", 6], ["s3", 6], ["s0", 3], ["s2", 2], ["s4", 1]]);
});
it("shows an archived stage only while a job is in it, and shares of all when Applied was deleted", () => {
  expect(Object.keys(count(many(1, "saved"), appliedArchived))).not.toContain("applied");
  expect(count([...many(9, "applied"), ...many(1, "screening")], appliedArchived)).toMatchObject({ applied: [9, 10, null], screening: [1, 1, 10] });
  expect(count([...many(9, "saved"), ...many(1, "screening")], withoutApplied)).toMatchObject({ saved: [9, 10, 100], screening: [1, 1, 10] });
});
it("gives one row for each channel or resume, the largest first", () => {
  const assets = { r1: buildAsset({ kindId: "resume", name: "Backend resume" }, "r1", "2026-12-01T00:00:00.000Z") };
  const channelId = "linkedin", apps = [...many(2, "applied", { resumeAssetId: "r1", channelId }), app("gone", "applied", { resumeAssetId: "r9", channelId }), ...many(3, "screening", { channelId: "referral" })];
  const rows = (by: "channel" | "resume") => splitBy(apps, settings, by, assets).map((r) => [r.label, r.size, r.stages.find((s) => s.id === "screening")?.got]);
  expect([rows("resume"), rows("channel")]).toEqual([[["No resume linked", 3, 3], ["Backend resume (v1)", 2, 0], ["Deleted resume", 1, 0]], [["LinkedIn", 3, 0], ["Referral", 3, 3]]]);
});
it("ends with how many are open and how the others closed", () => {
  expect(stageSentence([...many(2, "saved"), ...many(4, "rejected"), ...many(1, "accepted"), ...many(3, "ghosted")], settings)).toBe("2 open, 8 closed: Accepted (1), Rejected (4), Ghosted (3).");
  expect(stageSentence([...many(2, "saved"), ...many(1, "gone")], settings)).toBe("2 open, 1 at a deleted stage.");
});

describe("the share", () => {
  /** The stages with these ranks. */
  const ranked = (ranks: Record<string, number>) => stages((l) => l.map((s) => ({ ...s, stageRank: ranks[s.id] ?? s.stageRank })));

  it("stands only at stages after Applied, and is of those that got there, whatever rank Applied has", () => {
    const low = ranked({ saved: -3, preparing: -1, applied: 0, screening: 1 });
    const jobs = [...many(4, "saved", { maxStageRank: -3 }), ...many(5, "rejected"), ...many(8, "applied", { maxStageRank: 0 }), ...many(2, "screening", { maxStageRank: 1 })];
    const got = count(jobs, low);
    expect([got.saved, got.preparing, got.applied, got.screening]).toEqual([[4, 14, null], [0, 10, null], [8, 10, null], [2, 2, 20]]);
    // One beside Applied, with the same rank: everyone who got to the one got to the other.
    expect(count(jobs, ranked({ saved: -3, preparing: 0, applied: 0, screening: 1 })).preparing).toEqual([0, 10, null]);
    // A rank that is no number counts as 0, also the one of Applied. Saved then stands behind it, and the rank that was stored
    // when it did not says nothing more.
    const odd = count([...many(8, "applied"), ...many(2, "screening")], ranked({ applied: "soon" as never }));
    expect([odd.applied, odd.saved, odd.screening]).toEqual([[8, 10, null], [0, 2, 20], [2, 2, 20]]);
  });
  it("is rounded to whole percent", () => {
    const got = count([...many(5, "applied"), ...many(8, "screening"), ...many(2, "oa")]);
    expect([got.screening, got.oa]).toEqual([[8, 10, 67], [2, 2, 13]]);
  });
  it("is rounded up from a half, also where the division falls short of it", () => {
    expect(count([...many(17, "applied"), ...many(23, "screening")]).screening).toEqual([23, 23, 58]);
  });
  it("is 0 only for less than half a percent, and 100 only when all got there", () => {
    expect(count([...many(200, "applied"), ...many(1, "offer")]).offer).toEqual([1, 1, 0]);
    expect(count([...many(1, "applied"), ...many(250, "screening")]).screening).toEqual([250, 250, 99]);
    expect(count(many(10, "screening")).screening).toEqual([10, 10, 100]);
  });
  it("reads as a person says it, and of whom", () => {
    expect([0, 1, 40, 100].map(shareWords)).toEqual(["under 1%", "1%", "40%", "100%"]);
    expect([settings, appliedArchived, withoutApplied].map(shareOf)).toEqual(["of those that applied", "of those that applied", "of all"]);
  });
  it("counts the closed and the won ones that got to Applied, and none that was closed before it", () => {
    const closed = (n: number, from: string) => many(n, "rejected", { activity: [{ at: "2026-12-20T15:00:00.000Z", type: "status", from, to: "rejected" }] });
    const got = count([...closed(3, "saved"), ...closed(6, "applied"), ...closed(3, "oa"), ...many(1, "accepted")]);
    expect([got.saved, got.applied, got.oa, got.offer]).toEqual([[0, 13, null], [0, 10, null], [0, 4, 40], [0, 1, 10]]);
  });
  it("counts one with an applied date as applied to, though it went from Saved straight to Rejected, unless nobody can read that date", () => {
    const got = (appliedAt: string) => {
      const { applied, screening } = count([...many(10, "applied"), ...many(3, "screening"), ...many(12, "rejected", { appliedAt, activity: [{ at: "2026-12-20T15:00:00.000Z", type: "status", from: "saved", to: "rejected" }] })]);
      return [applied, screening];
    };
    expect([got("2026-12-10"), got("12/10/2026")]).toEqual([[[10, 25, null], [3, 3, 12]], [[10, 13, null], [3, 3, 23]]]);
  });
});

describe("a stage that only some of the jobs go through", () => {
  const EARLY = ["applied", "passed", "call", "test", "interviewing"];
  /** How many got to each of these. */
  const got = (apps: Application[], set: Settings, ids = EARLY) => { const by = count(apps, set); return ids.map((id) => by[id][1]); };

  it.each<[string, number[], number[]]>([
    ["straight to the test", [1, 1, 1, 1, 0], [1, 1, 0, 1, 0]],
    ["to the call", [1, 1, 1, 0, 0], [1, 1, 1, 0, 0]],
    ["test, then call", [1, 1, 1, 1, 0], [1, 1, 1, 1, 0]],
    ["straight to an interview", [1, 1, 1, 1, 1], [1, 1, 0, 0, 1]],
    ["rejected right after Applied", [1, 0, 0, 0, 0], [1, 0, 0, 0, 0]],
    ["accepted right after Applied", [1, 1, 1, 1, 1], [1, 1, 0, 0, 1]],
    ["an import with a rank and no moves", [1, 1, 1, 1, 0], [1, 1, 0, 1, 0]],
  ])("counts the ones that were at it, and one that every job goes through as before: %s", (company, before, then) => {
    const jobs = earlyJobs.filter(({ id }) => id === app(company).id);
    expect(jobs.length).toBe(1);
    expect(got(jobs, early)).toEqual(before);
    expect(got(jobs, earlyChosen)).toEqual(then);
    expect(got(jobs, goingThrough({ passed: "every", call: "every", test: "every" }, early))).toEqual(before); // that is for the flow
  });
  it("takes its share from the same number", () => {
    const twice = [...earlyJobs, ...earlyJobs.map((job) => ({ ...job, id: `${job.id}-2` }))], of = (set: Settings) => { const by = count(twice, set); return EARLY.map((id) => by[id]); };
    expect(of(early)).toEqual([[0, 14, null], [0, 12, 86], [4, 12, 86], [2, 10, 71], [2, 4, 29]]);
    expect(of(earlyChosen)).toEqual([[0, 14, null], [0, 12, 86], [4, 4, 29], [2, 6, 43], [2, 4, 29]]);
  });
  it("does not count one that was there only by a slip, and counts one that went back to Applied also while it is open", () => {
    const set = goingThrough({ oa: "some" }), to = (job: Application, id: string, time: string) => applyStatusChange(job, findStatus(set, id) as StatusEntry, `2026-12-${time}:00.000Z`);
    const slip = to(to(app("a", "applied"), "oa", "02T15:00"), "applied", "02T15:01"), back = to(to(app("b", "applied"), "oa", "02T15:00"), "applied", "03T15:00");
    const all = [slip, to(slip, "rejected", "09T15:00"), back, to(back, "rejected", "09T15:00")];
    expect(all.map((job) => got([job], set, ["oa"])[0])).toEqual([0, 0, 1, 1]);
    expect(all.map((job) => got([job], settings, ["oa"])[0])).toEqual([1, 1, 1, 1]);
    // Further back than Applied, and dropped there on the way from an interview to the same interview.
    expect(got([to(back, "saved", "04T15:00")], set, ["oa"])).toEqual([1]);
    const talk = to(app("c", "applied"), "interviewing", "02T15:00");
    expect(got([to(to(talk, "oa", "05T15:00"), "interviewing", "05T15:01")], set, ["oa"])).toEqual([0]);
    expect(got([to(to(talk, "oa", "05T15:00"), "interviewing", "06T15:00")], set, ["oa"])).toEqual([1]);
  });
  it("counts one that only a move without a time names there, open or closed", () => {
    const set = goingThrough({ oa: "some" }), named = (list: string[]): Application => { const job = went("a", list); return { ...job, activity: [{ at: "soon", type: "status", from: "oa" }, ...job.activity] }; };
    expect([["saved", "applied"], ["saved", "applied", "rejected"]].map((list) => got([named(list)], set, ["oa"])[0])).toEqual([1, 1]);
  });
  it("goes by a stored rank only where the activity does not tell the whole way, and the rank is the one of that stage alone", () => {
    const set = goingThrough({ oa: "some" }), twice = { id: "quiz", label: "Quiz", group: "open" as const, stageRank: 5 };
    const told = went("a", ["saved", "applied", "rejected"], { maxStageRank: 5 }), at5 = app("b", "rejected", { maxStageRank: 5 });
    const count5 = (job: Application, by = set) => got([job], by, ["oa"])[0];
    expect([told, at5, app("c", "rejected", { maxStageRank: 6 }), app("d", "gone", { maxStageRank: 5 })].map((job) => count5(job))).toEqual([0, 1, 0, 0]);
    // Also an open one, whose first move is missing.
    expect(count5(went("e", ["rejected", "applied"], { maxStageRank: 5 }))).toBe(1);
    const two = { ...set, pickLists: { ...set.pickLists, statuses: [...set.pickLists.statuses, twice] } };
    expect([at5, went("f", ["applied", "oa", "rejected"]), went("g", ["applied", "quiz", "rejected"])].map((job) => count5(job, two))).toEqual([0, 1, 0]);
    const signed = { ...set, pickLists: { ...set.pickLists, statuses: [...set.pickLists.statuses, { ...twice, group: "won" as const }] } };
    expect(count5(at5, signed)).toBe(0); // it may have been the won one
  });
  it("is counted as before where it does not come after Applied, or where another word stands there", () => {
    const jobs = [...earlyJobs, app("a"), app("b", "preparing"), app("c", "ghosted", { maxStageRank: 4 })], before = count(jobs, early);
    const ends = Object.fromEntries(["saved", "preparing", "applied", "accepted", "rejected"].map((id) => [id, "some"]));
    expect(count(jobs, goingThrough(ends, early))).toEqual(before);
    for (const word of [undefined, null, "", "Some", "only", 1, ["some"]]) expect([word, count(jobs, goingThrough({ passed: word, call: word }, early))]).toEqual([word, before]);
    const moved = (set: Settings, parts: Partial<StatusEntry>): Settings => ({ ...set, pickLists: { ...set.pickLists, statuses: set.pickLists.statuses.map((s) => (s.id === "call" ? { ...s, ...parts } : s)) } });
    const said = goingThrough({ call: "some" }, early);
    expect(count(jobs, said)).not.toEqual(before);
    for (const parts of [{ stageRank: 2.5 }, { group: "lost" as const }]) expect(count(jobs, moved(said, parts))).toEqual(count(jobs, moved(early, parts)));
    // Nothing comes after Applied where that is gone or not open.
    for (const change of [(s: StatusEntry) => [], (s: StatusEntry) => [{ ...s, group: "won" as const }]]) {
      const without = (set: Settings): Settings => ({ ...set, pickLists: { ...set.pickLists, statuses: set.pickLists.statuses.flatMap((s) => (s.id === "applied" ? change(s) : [s])) } });
      expect(count(jobs, without(said))).toEqual(count(jobs, without(early)));
    }
  });
  it("is counted the same way for each channel and each resume", () => {
    const sent = earlyJobs.map((job, i) => ({ ...job, channelId: i % 2 ? "linkedin" : "referral", resumeAssetId: i < 3 ? "r1" : "r2" }));
    const rows = (by: "channel" | "resume", set: Settings) => splitBy(sent, set, by, {}).map(({ id, stages: its }) => [id, ...EARLY.map((stage) => its.find((s) => s.id === stage)?.got)]);
    expect(rows("channel", early)).toEqual([["referral", 4, 3, 3, 3, 0], ["linkedin", 3, 3, 3, 2, 2]]);
    expect(rows("channel", earlyChosen)).toEqual([["referral", 4, 3, 1, 3, 0], ["linkedin", 3, 3, 1, 0, 2]]);
    expect(rows("resume", early)).toEqual([["r2", 4, 3, 3, 3, 2], ["r1", 3, 3, 3, 2, 0]]);
    expect(rows("resume", earlyChosen)).toEqual([["r2", 4, 3, 0, 1, 2], ["r1", 3, 3, 2, 2, 0]]);
  });
});

it("counts nothing where there is nothing", () => {
  expect(stageCounts([], shownStages([], settings), settings).map((s) => [s.now, s.got, s.share])).toEqual(Array.from({ length: 9 }, () => [0, 0, null]));
  expect([splitBy([], settings, "channel", {}), stageSentence([], settings)]).toEqual([[], "0 open."]);
});

describe("a split", () => {
  const rowsOf = (jobs: Application[], set: Settings, by: "channel" | "resume" = "channel", assets = {}) =>
    splitBy(jobs, set, by, assets).map((r) => [r.label, ...r.stages.filter((s) => s.got > 0).map((s) => `${s.label} ${s.now} ${s.got} ${s.share}`)]);

  it("takes each share of the applied ones of its own row", () => {
    const jobs = [...many(9, "applied", { channelId: "linkedin" }), ...many(3, "screening", { channelId: "linkedin" }), ...many(1, "screening", { channelId: "referral" })];
    expect(rowsOf(jobs, settings)).toEqual([
      ["LinkedIn", "Saved 0 12 null", "Preparing 0 12 null", "Applied 9 12 null", "Screening 3 3 25"],
      ["Referral", "Saved 0 1 null", "Preparing 0 1 null", "Applied 0 1 null", "Screening 1 1 null"],
    ]);
  });
  it("has the same stages in every row, also an archived one that only one of them has a job in", () => {
    const ids = splitBy([app("a", "applied", { channelId: "linkedin" }), app("b", "saved", { channelId: "referral" })], appliedArchived, "channel", {}).map((r) => r.stages.map((s) => s.id));
    expect(ids[0]).toContain("applied");
    expect(ids[1]).toEqual(ids[0]);
  });
  it("puts rows of one size in the order of their names, whatever the order of the jobs", () => {
    const jobs = ["wanted", "referral", "linkedin", "wanted", "indeed"].map((channelId, i) => app(`a${i}`, "saved", { channelId }));
    for (const list of [jobs, [...jobs].reverse()]) expect(splitBy(list, settings, "channel", {}).map((r) => [r.id, r.size])).toEqual([["wanted", 2], ["indeed", 1], ["linkedin", 1], ["referral", 1]]);
    const gone = ["r2", "r1"].map((resumeAssetId) => app(resumeAssetId, "saved", { resumeAssetId }));
    for (const list of [gone, [...gone].reverse()]) expect(splitBy(list, settings, "resume", {}).map((r) => [r.id, r.label])).toEqual([["r1", "Deleted resume"], ["r2", "Deleted resume"]]);
  });
  it("names a channel that is archived, gone or not there, and a resume without a name", () => {
    const set = { ...settings, pickLists: { ...settings.pickLists, channels: [{ id: "fair", label: "Career fair", archived: true }, { id: "mail", label: undefined as never }] } };
    const jobs = ["fair", "mail", "old-board", undefined].map((channelId, i) => ({ ...app(`a${i}`), channelId: channelId as string }));
    expect(splitBy(jobs, set, "channel", {}).map((r) => [r.id, r.label])).toEqual([["fair", "Career fair"], ["mail", "mail"], ["", "No channel"], ["old-board", "old-board"]]);
    const nameless = { ...buildAsset({ kindId: "resume", name: "" }, "r1", "2026-12-01T00:00:00.000Z"), name: undefined as never };
    expect(splitBy([app("a", "saved", { resumeAssetId: "r1" })], settings, "resume", { r1: nameless }).map((r) => r.label)).toEqual(["? (v1)"]);
  });
  it("names a resume with its version, as a job does, because two can share a name, and without brackets where it has none", () => {
    const versions = ["v1", "v2", " ", undefined, 3];
    const assets = Object.fromEntries(versions.map((version, i) => [`r${i}`, { ...buildAsset({ kindId: "resume", name: "Backend resume" }, `r${i}`, "2026-12-01T00:00:00.000Z"), version: version as string }]));
    const jobs = versions.map((_, i) => app(`a${i}`, "saved", { resumeAssetId: `r${i}` }));
    expect(splitBy(jobs, settings, "resume", assets).map((r) => [r.id, r.label])).toEqual([
      ["r2", "Backend resume"], ["r3", "Backend resume"], ["r4", "Backend resume (3)"], ["r0", "Backend resume (v1)"], ["r1", "Backend resume (v2)"],
    ]);
  });
});

describe("the sentence", () => {
  it("names what is closed in the order of the board, also an archived stage, and leaves out one that no job is at", () => {
    const set = stages((l) => [{ id: "noShow", label: "No show", group: "lost", stageRank: 9, archived: true }, ...l]);
    expect(stageSentence([...many(1, "ghosted"), ...many(2, "noShow"), ...many(3, "rejected"), ...many(1, "accepted"), ...many(1, "saved")], set)).toBe("1 open, 7 closed: Accepted (1), No show (2), Rejected (3), Ghosted (1).");
    expect(stageSentence(many(2, "applied"), appliedArchived)).toBe("2 open.");
    expect(stageSentence(many(2, "rejected"), settings)).toBe("0 open, 2 closed: Rejected (2).");
  });
  it("leaves each name as it is written and puts the count behind it in brackets, also where a name holds a number or a comma", () => {
    const closed = (names: string[], counts: number[]) => {
      const set = stages((l) => [...l.filter(({ group }) => group === "open"), ...names.map((label, i) => ({ id: `end${i}`, label, group: "lost" as const, stageRank: 0 }))]);
      return stageSentence(counts.flatMap((n, i) => many(n, `end${i}`)), set);
    };
    expect(closed(["1차 면접 탈락", "2차 탈락"], [2, 3])).toBe("0 open, 5 closed: 1차 면접 탈락 (2), 2차 탈락 (3).");
    expect(closed(["Out in round 2", "No reply, 2 months"], [3, 4])).toBe("0 open, 7 closed: Out in round 2 (3), No reply, 2 months (4).");
    const names = ["PhD required", "google said no", "No reply, 2 months", "OA failed", "Closed by HR", "Closed by Noor Haddad", "(No reply)", "Élimé"];
    expect(names.map((name) => closed([name], [1]))).toEqual(names.map((name) => `0 open, 1 closed: ${name} (1).`));
    expect(stageSentence([...many(79, "applied"), ...many(41, "rejected"), ...many(7, "withdrawn"), ...many(13, "ghosted")], settings)).toBe("79 open, 61 closed: Rejected (41), Withdrawn (7), Ghosted (13).");
    expect(stageSentence(many(1, "gone"), settings)).toBe("0 open, 1 at a deleted stage.");
  });
  it("names a stage by its id where it has no label, whatever that is, and one with neither by a question mark", () => {
    const said = (id: unknown) => stageSentence([{ ...app("a"), statusId: id as string }], stages((l) => [...l, { id, group: "lost", stageRank: 0 } as StatusEntry]));
    expect([said("Shelved"), said(7), said(undefined), said(null)]).toEqual(["0 open, 1 closed: Shelved (1).", "0 open, 1 closed: 7 (1).", "0 open, 1 closed: ? (1).", "0 open, 1 closed: ? (1)."]);
  });
  it("counts a job at a stage stored without a group as closed, as the board does", () => {
    const set = stages((l) => [...l, { id: "exam", label: "Exam", stageRank: 3 } as StatusEntry]);
    expect(stageSentence(many(2, "exam"), set)).toBe("0 open, 2 closed: Exam (2).");
  });
  it("says apart from the closed ones how many are at a stage that is gone, and loses no job", () => {
    const jobs = [...many(2, "saved"), ...many(3, "gone"), ...many(1, "rejected"), { ...app("none"), statusId: undefined as never }];
    expect(stageSentence(jobs, settings)).toBe("2 open, 4 at a deleted stage, 1 closed: Rejected (1).");
  });
});

it("reads records and stages with values of the wrong kind, and changes none of them", () => {
  const odd = stages((l) => [...l, { id: "seven", label: 7 as never, group: "open", stageRank: "3.5" as never }, { id: "away", label: undefined as never, group: "lost", stageRank: 0 }]);
  const jobs = [{ ...app("a", "seven"), activity: "Sent by hand" as never }, { ...app("b", "away"), activity: undefined as never, maxStageRank: undefined as never }, { ...app("c"), resumeAssetId: 12 as never }];
  const before = JSON.stringify([jobs, odd]);
  const seen = stageCounts(jobs, shownStages(jobs, odd), odd).map((s) => [s.label, s.now, s.got]);
  expect(seen.slice(0, 5)).toEqual([["Saved", 1, 2], ["Preparing", 0, 1], ["Applied", 0, 1], ["7", 1, 1], ["Screening", 0, 0]]);
  expect(stageSentence(jobs, odd)).toBe("2 open, 1 closed: away (1).");
  expect(splitBy(jobs, odd, "resume", {}).map((r) => [r.id, r.label])).toEqual([["", "No resume linked"], ["12", "Deleted resume"]]);
  expect(JSON.stringify([jobs, odd])).toBe(before);
});
