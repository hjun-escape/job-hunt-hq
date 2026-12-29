import { describe, expect, it } from "vitest";
import { reachedApplied } from "../../src/domain/appliedOn";
import { beforeEnd, boardOf, flowOf, wayOf, type FlowStart } from "../../src/domain/flow";
import { layoutFlow } from "../../src/domain/flowLayout";
import { gotTo } from "../../src/domain/funnel";
import { columnNames, kanbanColumns } from "../../src/domain/kanban";
import { highestRank, movesInOrder, stageRules, stagesOf } from "../../src/domain/stage";
import { splitBy } from "../../src/domain/stageCounts";
import { applyStatusChange, findStatus } from "../../src/domain/status";
import type { ActivityEntry, Application, PickEntry, Settings, StatusEntry } from "../../src/domain/types";
import { anyJobs, app, appliedArchived, early, earlyChosen, earlyJobs, fromAnywhere, goingThrough, settings, stages, went, withoutApplied } from "./made";

const flow = (apps: Application[], start: FlowStart = "all", set: Settings = settings) => {
  const { boxes, bands } = flowOf(apps, set, start)!, name = new Map(boxes.map((b) => [b.id, b.name]));
  return { boxes: boxes.map((b) => `${b.name} ${b.apps.length}${b.here ? `, ${b.here} here` : ""}`), bands: bands.map((b) => `${name.get(b.from)} > ${name.get(b.to)} ${b.count}`) };
};
const with2 = (entry: Partial<StatusEntry> & { id: string }) => stages((l) => [...l, { label: entry.id, group: "open", stageRank: 0, ...entry } as StatusEntry]);

it("has one box for each stage, however a job got there", () => {
  expect(flow([
    app("a"), went("b", ["saved", "withdrawn"]), went("c", ["saved", "applied"]), went("d", ["applied", "rejected"]), went("e", ["applied", "screening", "rejected"]),
    went("f", ["applied", "screening", "oa", "interviewing", "rejected"]), went("g", ["applied", "oa"]), went("h", ["applied", "interviewing", "offer", "accepted"]),
  ])).toEqual({
    boxes: ["Added 8", "Applied 6", "Accepted 1, 1 here", "Offer 1", "Interviewing 2", "Online assessment 2, 1 here", "Screening 2", "Not applied yet 1, 1 here", "Waiting for a reply 1, 1 here", "Rejected 3, 3 here", "Withdrawn 1, 1 here"],
    bands: [
      "Added > Applied 6", "Added > Not applied yet 1", "Added > Withdrawn 1", "Applied > Interviewing 1", "Applied > Online assessment 1", "Applied > Screening 2", "Applied > Waiting for a reply 1", "Applied > Rejected 1",
      "Offer > Accepted 1", "Interviewing > Offer 1", "Interviewing > Rejected 1", "Online assessment > Interviewing 1", "Screening > Online assessment 1", "Screening > Rejected 1",
    ],
  });
});
it("starts with Applied without the jobs that were never applied to", () => {
  expect(flow([app("a"), went("b", ["saved", "withdrawn"]), went("c", ["saved", "applied", "withdrawn"])], "applied"))
    .toEqual({ boxes: ["Applied 1", "Withdrawn 1, 1 here"], bands: ["Applied > Withdrawn 1"] });
  expect(flow([app("a")], "applied")).toEqual({ boxes: [], bands: [] });
});

describe("where a job is", () => {
  /** The boxes that a job goes through, as the bands lead from one to the next. */
  const path = (job: Application, set: Settings = settings, start: FlowStart = "all") => {
    const { boxes, bands } = flowOf([job], set, start)!, next = new Map(bands.map(({ from, to }) => [from, to])), way = boxes.slice(0, 1).map(({ id }) => id);
    if (boxes.length === 0) return [];
    while (next.has(way.at(-1)!) && way.length < boxes.length) way.push(next.get(way.at(-1)!)!);
    expect([way.length, bands.length]).toEqual([boxes.length, boxes.length - 1]); // one way through all of them
    return way.map((id) => boxes.find((b) => b.id === id)!.name);
  };
  it.each<[string, Application, string[]]>([
    ["an applied date counts, whatever the stage says", app("a", "saved", { appliedAt: "2026-12-01" }), ["Added", "Applied", "Waiting for a reply"]],
    ["also for one that was entered as closed", app("a", "rejected", { appliedAt: "2026-12-01" }), ["Added", "Applied", "Rejected"]],
    ["moved back on a later day to a stage after Applied: it went through both", went("a", ["applied", "interviewing", "screening"]), ["Added", "Applied", "Interviewing", "Screening after Interviewing"]],
    ["moved back to Applied: it waits", went("a", ["applied", "interviewing", "applied"]), ["Added", "Applied", "Waiting for a reply"]],
    ["moved back before Applied: not applied yet", went("a", ["applied", "saved"]), ["Added", "Not applied yet"]],
    ["closed twice, and opened between: only the last end", went("a", ["applied", "rejected", "screening", "withdrawn"]), ["Added", "Applied", "Screening", "Withdrawn"]],
    ["twice at one stage: once, where it came to it last", went("a", ["applied", "screening", "oa", "screening", "oa", "rejected"]), ["Added", "Applied", "Screening", "Online assessment", "Rejected"]],
    ["an import that only knows how far it got", app("a", "rejected", { maxStageRank: 6 }), ["Added", "Applied", "Interviewing", "Rejected"]],
    ["not for a job that is open: it is where it is", app("a", "screening", { maxStageRank: 6 }), ["Added", "Applied", "Screening"]],
    ["closed after the last open stage", went("a", ["applied", "negotiating", "rejected"]), ["Added", "Applied", "Negotiating", "Rejected"]],
    ["a stage that is gone", app("a", "gone"), ["Added", "Unknown status"]],
    ["one that is gone after Applied", went("a", ["applied", "gone"]), ["Added", "Applied", "Unknown status"]],
  ])("%s", (_, job, boxes) => { expect(path(job)).toEqual(boxes); });

  /** A job that was moved from this stage to these at these times, as the page writes it. Home is Toronto, five hours behind UTC. */
  const movedFrom = (start: string, ...moves: [to: string, at: string][]) => moves.reduce((job, [to, time]) => applyStatusChange(job, findStatus(settings, to)!, `2026-12-${time}:00.000Z`), app("a", start));
  const moved = (...moves: [to: string, at: string][]) => movedFrom("applied", ...moves);
  it.each<[string, Application, string[]]>([
    ["back at Applied on the same day", moved(["offer", "02T15:00"], ["applied", "02T15:01"], ["rejected", "09T15:00"]), ["Added", "Applied", "Rejected"]],
    ["back at the later stage it was at", moved(["screening", "01T15:00"], ["offer", "02T15:00"], ["screening", "02T15:01"], ["rejected", "09T15:00"]), ["Added", "Applied", "Screening", "Rejected"]],
    ["the day is the one at home, not the one in UTC", moved(["offer", "02T23:00"], ["applied", "03T02:00"], ["rejected", "09T15:00"]), ["Added", "Applied", "Rejected"]],
    ["two of them in a row", moved(["interviewing", "02T15:00"], ["offer", "02T15:01"], ["applied", "02T15:02"], ["rejected", "09T15:00"]), ["Added", "Applied", "Rejected"]],
    ["closed by mistake too, and opened again", moved(["offer", "02T15:00"], ["rejected", "02T15:01"], ["applied", "02T15:02"], ["withdrawn", "09T15:00"]), ["Added", "Applied", "Withdrawn"]],
    ["a job that is open and further by now", moved(["interviewing", "02T15:00"], ["applied", "02T15:01"], ["offer", "09T15:00"]), ["Added", "Applied", "Offer"]],
  ])("leaves out a slip: %s", (_, job, boxes) => {
    expect(path(job)).toEqual(boxes);
    expect(path({ ...job, activity: [...job.activity!].reverse() })).toEqual(boxes);
  });
  const TEST_THEN_CALL = ["Online assessment", "Screening after Online assessment"], USUAL = ["Screening", "Online assessment", "Interviewing"];
  const callTestTalk: [string, string][] = [["screening", "01T15:00"], ["oa", "02T15:00"], ["interviewing", "04T15:00"]], testCallTalk: [string, string][] = [["oa", "01T15:00"], ["screening", "02T15:00"], ["interviewing", "04T15:00"]];
  it.each<[string, Application, string[]]>([
    ["dropped on the call", moved(...callTestTalk, ["screening", "08T15:00"], ["interviewing", "08T15:01"]), USUAL],
    ["the same, and closed on that day too", moved(...callTestTalk, ["screening", "08T15:00"], ["interviewing", "08T15:01"], ["rejected", "08T15:02"]), [...USUAL, "Rejected"]],
    ["dropped on the test after a call that came after it", moved(...testCallTalk, ["oa", "08T15:00"], ["interviewing", "08T15:01"]), [...TEST_THEN_CALL, "Interviewing"]],
    ["dropped on Applied", moved(["oa", "01T15:00"], ["screening", "03T15:00"], ["applied", "05T15:00"], ["screening", "05T15:01"]), TEST_THEN_CALL],
    ["dropped on Saved", moved(["oa", "01T15:00"], ["screening", "03T15:00"], ["saved", "05T15:00"], ["screening", "05T15:01"]), TEST_THEN_CALL],
    ["over two stages on the way back, each of them further than the one before", moved(...callTestTalk, ["applied", "08T15:00"], ["screening", "08T15:01"], ["interviewing", "08T15:02"]), USUAL],
    ["over a further one, where it did not stay either", moved(...callTestTalk, ["offer", "08T15:00"], ["screening", "08T15:01"], ["offer", "08T15:02"], ["interviewing", "08T15:03"]), USUAL],
    ["over a closed one", moved(...callTestTalk, ["screening", "08T15:00"], ["rejected", "08T15:01"], ["interviewing", "08T15:02"]), USUAL],
    ["over a closed one first", moved(["interviewing", "04T15:00"], ["rejected", "08T15:00"], ["screening", "08T15:01"], ["interviewing", "08T15:02"]), ["Interviewing"]],
    ["back at the stage that it had only come to that day", moved(["oa", "01T15:00"], ["interviewing", "08T15:00"], ["screening", "08T15:01"], ["interviewing", "08T15:02"]), ["Online assessment", "Interviewing"]],
    ["and not what came before it on that day", moved(["screening", "08T15:00"], ["interviewing", "08T15:01"], ["oa", "08T15:02"], ["interviewing", "08T15:03"]), ["Screening", "Interviewing"]],
    ["and on from there on the same day", moved(...callTestTalk, ["screening", "08T15:00"], ["interviewing", "08T15:01"], ["offer", "08T15:02"]), [...USUAL, "Offer"]],
    ["the day is the one at home, not the one in UTC", moved(...callTestTalk, ["screening", "08T23:00"], ["interviewing", "09T02:00"]), USUAL],
    ["where the moves do not say what they came from", ((job) => ({ ...job, activity: job.activity.map((move) => ({ ...move, from: undefined })) }))(moved(...callTestTalk, ["screening", "08T15:00"], ["interviewing", "08T15:01"])), USUAL],
    ["where no move led to the stage that it left", ((job) => ({ ...job, activity: job.activity.filter(({ to, at }) => to !== "interviewing" || at.includes("-08T")) }))(moved(...callTestTalk, ["screening", "08T15:00"], ["interviewing", "08T15:01"])), USUAL],
  ])("leaves out a stage on the way back to the one that the job had left that day: %s", (_, job, boxes) => {
    expect(path(job)).toEqual(["Added", "Applied", ...boxes]);
    expect(path({ ...job, activity: [...job.activity].reverse() })).toEqual(["Added", "Applied", ...boxes]);
    if (findStatus(settings, job.statusId)!.group === "open") expect(path(applyStatusChange(job, findStatus(settings, "rejected")!, "2026-12-19T15:00:00.000Z"))).toEqual(["Added", "Applied", ...boxes, "Rejected"]);
  });
  it("leaves it out also where an import wrote only the day of both moves", () => {
    expect(path(moved(...callTestTalk, ["screening", "08T12:00"], ["interviewing", "08T12:00"]))).toEqual(["Added", "Applied", ...USUAL]);
  });
  it.each<[string, Application, string[]]>([
    ["on to a third one on the same day", moved(["oa", "01T15:00"], ["screening", "05T15:00"], ["interviewing", "05T15:01"]), [...TEST_THEN_CALL, "Interviewing"]],
    ["back on a later day", moved(["oa", "01T15:00"], ["screening", "02T15:00"], ["oa", "03T15:00"]), ["Screening", "Online assessment"]],
    ["put right only on a later day", moved(...callTestTalk, ["screening", "08T15:00"], ["interviewing", "09T15:00"]), ["Online assessment", "Screening after Online assessment", "Interviewing"]],
    ["on the next day at home, which is the same one in UTC", moved(...callTestTalk, ["screening", "08T03:00"], ["interviewing", "08T15:00"]), ["Online assessment", "Screening after Online assessment", "Interviewing"]],
    ["back at a stage that it had left on an earlier day", moved(["screening", "01T15:00"], ["interviewing", "04T15:00"], ["oa", "05T15:00"], ["screening", "08T15:00"], ["interviewing", "08T15:01"]), ["Online assessment", "Screening after Online assessment", "Interviewing"]],
    ["from a closed stage and back to it, the only way to add one later on", moved(["rejected", "01T15:00"], ["interviewing", "08T15:00"], ["rejected", "08T15:01"]), ["Interviewing", "Rejected"]],
    ["the same with two of them", moved(["rejected", "01T15:00"], ["screening", "08T15:00"], ["interviewing", "08T15:01"], ["rejected", "08T15:02"]), ["Screening", "Interviewing", "Rejected"]],
    ["the same after the job was won", moved(["accepted", "01T15:00"], ["interviewing", "08T15:00"], ["accepted", "08T15:01"]), ["Interviewing", "Accepted"]],
  ])("takes a stage for a real one that the job did not leave again for the one before on that day: %s", (_, job, boxes) => { expect(path(job)).toEqual(["Added", "Applied", ...boxes]); });
  it.each<[string, Application, string[]]>([
    ["back on another day at home", moved(["offer", "03T03:00"], ["applied", "03T06:00"], ["rejected", "09T15:00"]), ["Added", "Applied", "Offer", "Rejected"]],
    ["on to a further stage on the same day", moved(["screening", "02T15:00"], ["offer", "02T15:01"], ["rejected", "09T15:00"]), ["Added", "Applied", "Screening", "Offer", "Rejected"]],
    ["closed on the same day", moved(["offer", "02T15:00"], ["rejected", "02T15:01"]), ["Added", "Applied", "Offer", "Rejected"]],
    ["a slip first, and there again later", moved(["offer", "02T15:00"], ["applied", "02T15:01"], ["offer", "05T15:00"], ["rejected", "09T15:00"]), ["Added", "Applied", "Offer", "Rejected"]],
    ["there before, and only the stage after it was a slip", moved(["interviewing", "01T15:00"], ["offer", "02T15:00"], ["screening", "02T15:01"], ["rejected", "09T15:00"]), ["Added", "Applied", "Interviewing", "Screening after Interviewing", "Rejected"]],
    ["no move says since when", went("a", ["offer", "applied", "rejected"]), ["Added", "Applied", "Offer", "Rejected"]],
    ["no move says how it came back there", app("a", "rejected", { activity: [["applied", "offer", "02T15:00"], ["offer", "applied", "02T15:01"], ["offer", "rejected", "02T15:02"]].map(([from, to, time]) => ({ at: `2026-12-${time}:00.000Z`, type: "status", from, to })) }), ["Added", "Applied", "Offer", "Rejected"]],
    ["a time that cannot be read", app("a", "rejected", { activity: [["applied", "offer"], ["offer", "applied"], ["applied", "rejected"]].map(([from, to]) => ({ at: "soon", type: "status", from, to })) }), ["Added", "Applied", "Offer", "Rejected"]],
  ])("leaves out no stage that may have been one: %s", (_, job, boxes) => { expect(path(job)).toEqual(boxes); });

  it.each<[string, string[], string[]]>([
    ["a call after a test", ["oa", "screening"], ["Online assessment", "Screening after Online assessment"]],
    ["test, call, test: at each where it came to it last", ["oa", "screening", "oa"], ["Screening", "Online assessment"]],
    ["call, test, call", ["screening", "oa", "screening"], ["Online assessment", "Screening after Online assessment"]],
    ["three boxes in a row", ["interviewing", "oa", "screening"], ["Interviewing", "Online assessment after Interviewing", "Screening after Online assessment after Interviewing"]],
    ["the stages it came after are only the further ones", ["interviewing", "screening", "oa", "offer", "final"], ["Interviewing", "Screening after Interviewing", "Online assessment after Interviewing", "Offer", "Final round after Offer"]],
    ["closed and opened again between", ["oa", "rejected", "screening"], ["Online assessment", "Screening after Online assessment"]],
  ])("draws the true order, open and closed: %s", (_, stagesInOrder, boxes) => {
    expect(path(went("a", ["saved", "applied", ...stagesInOrder]))).toEqual(["Added", "Applied", ...boxes]);
    expect(path(went("a", ["saved", "applied", ...stagesInOrder, "withdrawn"]))).toEqual(["Added", "Applied", ...boxes, "Withdrawn"]);
  });
  it.each<[string, string[], string[], string[]]>([
    ["and got as far again", ["screening", "offer", "applied", "offer"], ["Screening", "Offer"], ["Screening", "Offer"]],
    ["and got less far", ["screening", "offer", "applied", "oa"], ["Screening", "Online assessment"], ["Screening", "Offer", "Online assessment after Offer"]],
    ["and got less far, in the order of before", ["oa", "screening", "final", "saved", "interviewing"], ["Online assessment", "Screening after Online assessment", "Interviewing"], ["Online assessment", "Screening after Online assessment", "Final round", "Interviewing after Final round"]],
    ["and came to two stages since", ["offer", "applied", "interviewing", "screening"], ["Interviewing", "Screening after Interviewing"], ["Offer", "Interviewing after Offer", "Screening after Interviewing after Offer"]],
    ["twice: the last time says it", ["offer", "applied", "final", "applied", "oa"], ["Online assessment"], ["Offer", "Final round after Offer", "Online assessment after Final round after Offer"]],
  ])("went back to Applied or before on a later day %s: what lay further is left out while it is open", (_, stagesInOrder, open, closed) => {
    expect(path(went("a", ["applied", ...stagesInOrder]))).toEqual(["Added", "Applied", ...open]);
    expect(path(went("a", ["applied", ...stagesInOrder, "rejected"]))).toEqual(["Added", "Applied", ...closed, "Rejected"]);
  });
  it("takes the moves of one day in the order in which they are stored, also where their times run backwards", () => {
    const [forth, back] = [["screening", "oa"], ["oa", "screening"]].map(([first, then]) => moved([first, "02T16:00"], [then, "02T15:00"], ["rejected", "09T15:00"]));
    expect(path(forth)).toEqual(["Added", "Applied", "Screening", "Online assessment", "Rejected"]);
    expect(path(back)).toEqual(["Added", "Applied", "Screening", "Rejected"]); // so the test was a slip
    // An import wrote the first one as a day alone, which is noon in UTC, and somebody made the second one by hand that morning.
    expect(path(moved(["screening", "02T12:00"], ["oa", "02T06:30"], ["rejected", "09T15:00"]))).toEqual(["Added", "Applied", "Screening", "Online assessment", "Rejected"]);
  });
  it("puts a stage that only a move without a time names where the board has it, before the first further one of the way", () => {
    const way = ["applied", "interviewing", "screening"], named = (list: string[], ...undated: { from?: string; to?: string }[]) => {
      const job = went("a", list);
      return path({ ...job, activity: [...undated.map((move) => ({ at: "soon", type: "status" as const, ...move })), ...job.activity] });
    };
    expect(named(way, { to: "oa" })).toEqual(["Added", "Applied", "Online assessment", "Interviewing", "Screening after Interviewing"]);
    expect(named(way, { from: "oa" })).toEqual(named(way, { to: "oa" }));
    expect(named([...way, "rejected"], { to: "oa" })).toEqual([...named(way, { to: "oa" }), "Rejected"]);
    // Where no further one is, it is the last stage of a closed job, and an open one is known to be somewhere else.
    expect(named(way, { to: "final" })).toEqual(named(way));
    expect(named([...way, "rejected"], { to: "offer" }, { from: "final" })).toEqual(["Added", "Applied", "Interviewing", "Screening after Interviewing", "Final round", "Offer", "Rejected"]);
    // One that has its place already keeps it, and so does each move without a time where the moves tell the whole way as they are stored.
    expect(named(way, { to: "screening" }, { from: "interviewing" }, { to: "applied" }, { from: "gone" })).toEqual(named(way));
    const whole = went("a", ["applied", "oa", "screening"]);
    expect(path({ ...whole, activity: whole.activity.map((move) => ({ ...move, at: "soon" })) })).toEqual(["Added", "Applied", "Online assessment", "Screening after Online assessment"]);
  });
  it("says of a job which stages after Applied it went through, for whoever counts them", () => {
    const board = boardOf(settings)!, ids = (job: Application) => wayOf(job, board).map(({ id }) => id);
    expect(ids(went("a", ["saved", "applied", "oa", "rejected", "screening", "oa", "accepted"]))).toEqual(["screening", "oa"]);
    expect(ids(moved(["offer", "02T15:00"], ["screening", "02T15:01"]))).toEqual(["screening"]); // without a slip
    // And without a guess: that a stored rank says it got further is another question.
    expect([app("a"), app("b", "applied"), app("c", "rejected", { maxStageRank: 6 })].map(ids)).toEqual([[], [], []]);
    for (const set of [withoutApplied, stages((l) => l.map((s) => (s.id === "applied" ? { ...s, group: "won" } : s)))]) expect(boardOf(set)).toBeNull();
  });

  const PASSED = "Passed resume", CALL = "Recruiter call", TEST = "Online assessment";
  it.each<[string, string[], string[]]>([
    ["straight to the test", [TEST], [PASSED, TEST]],
    ["to the call", [CALL], [PASSED, CALL]],
    ["test, then call", [TEST, `${CALL} after ${TEST}`], [PASSED, TEST, `${CALL} after ${TEST}`]],
    ["straight to an interview", ["Interviewing"], [PASSED, "Interviewing"]],
    ["rejected right after Applied", ["Rejected"], ["Rejected"]],
    ["accepted right after Applied", ["Accepted"], [PASSED, "Accepted"]],
    ["an import with a rank and no moves", [TEST, "Rejected"], [PASSED, TEST, "Rejected"]],
  ])("draws each job that got further through a stage that every job goes through, and at one that only some do no other than before: %s", (company, before, then) => {
    const job = earlyJobs.find(({ id }) => id === app(company).id)!;
    expect(path(job, early)).toEqual(["Added", "Applied", ...before]);
    expect(path(job, earlyChosen)).toEqual(["Added", "Applied", ...then]);
    // What a stage says that only some go through is for the dashboard.
    expect(path(job, goingThrough({ call: "some", test: "some", passed: "some" }, early))).toEqual(["Added", "Applied", ...before]);
  });
  it.each<[string, Application, string[], string[]]>([
    ["a move led to it, also after a further stage: there it stays", went("a", ["applied", "oa", "screening", "rejected"]), ["screening"], ["Online assessment", "Screening after Online assessment", "Rejected"]],
    ["two of them, in the order of the board", went("a", ["applied", "final"]), ["oa", "screening"], ["Screening", "Online assessment", "Final round"]],
    ["on a way that goes back, before the first further stage", went("a", ["applied", "interviewing", "screening"]), ["oa"], ["Online assessment", "Interviewing", "Screening after Interviewing"]],
    ["one that was won got further than all", went("a", ["applied", "interviewing", "accepted"]), ["screening", "negotiating"], ["Screening", "Interviewing", "Negotiating", "Accepted"]],
    ["one that was lost only as far as its way goes", went("a", ["applied", "interviewing", "rejected"]), ["screening", "negotiating"], ["Screening", "Interviewing", "Rejected"]],
    ["one that was won before it was lost too: its end is what counts", went("a", ["applied", "accepted", "withdrawn"]), ["screening"], ["Withdrawn"]],
    ["one that is open too", went("a", ["applied", "oa"]), ["screening", "interviewing"], ["Screening", "Online assessment"]],
    ["at it now", went("a", ["applied", "screening"]), ["screening"], ["Screening"]],
    ["back at Applied on a later day, it waits again", went("a", ["applied", "oa", "applied"]), ["screening"], ["Waiting for a reply"]],
    ["further only by a slip", moved(["offer", "02T15:00"], ["applied", "02T15:01"], ["rejected", "09T15:00"]), ["screening"], ["Rejected"]],
    ["at it by a slip, and further later", moved(["screening", "02T15:00"], ["applied", "02T15:01"], ["offer", "09T15:00"]), ["screening"], ["Screening", "Offer"]],
    ["an archived one", went("a", ["applied", "oa"]), ["old"], ["Old", "Online assessment"]],
  ])("a stage that every job goes through: %s", (_, job, every, boxes) => {
    const set = with2({ id: "old", label: "Old", stageRank: 3.5, archived: true });
    expect(path(job, goingThrough(Object.fromEntries(every.map((id) => [id, "every"])), set))).toEqual(["Added", "Applied", ...boxes]);
  });
  it("leaves the way of a job as its moves tell it, for whoever asks where it really was", () => {
    const set = goingThrough({ screening: "every" });
    expect(wayOf(went("a", ["applied", "oa"]), boardOf(set)!).map(({ id }) => id)).toEqual(["oa"]);
    expect(path(went("a", ["saved", "rejected"]), set)).toEqual(["Added", "Rejected"]); // it was never applied to
  });
  it("makes nothing of what a stage says that does not come after Applied, or of any other word", () => {
    const jobs = [...earlyJobs, app("a"), went("b", ["saved", "withdrawn"]), went("c", ["saved", "preparing", "applied"])], before = flow(jobs, "all", early);
    const said = (through: Record<string, unknown>, from = early) => flow(jobs, "all", goingThrough(through, from));
    for (const word of ["every", "some"]) expect(said(Object.fromEntries(["saved", "preparing", "applied", "accepted", "rejected", "withdrawn"].map((id) => [id, word])))).toEqual(before);
    for (const word of [undefined, null, "", "Every", "always", true, ["every"]]) expect([word, said({ passed: word, call: word })]).toEqual([word, before]);
    // One that went to another group or before Applied, with what it said.
    const other = (parts: Partial<StatusEntry>): Settings => ({ ...early, pickLists: { ...early.pickLists, statuses: early.pickLists.statuses.map((s) => (s.id === "passed" ? { ...s, ...parts } : s)) } });
    for (const parts of [{ stageRank: 2.5 }, { group: "lost" as const }, { group: "won" as const }]) expect(said({ passed: "every" }, other(parts))).toEqual(flow(jobs, "all", other(parts)));
  });

  const INBOUND = "Recruiter reached out", inbound = { channelId: "recruiter-inbound" };
  /** With "Every job", with "Applied" and with "How it started". */
  const paths = (job: Application, set: Settings = settings) => (["all", "applied", "source"] as const).map((start) => path(job, set, start));
  it.each<[string, Application, string[]]>([
    ["a call, and rejected", went("a", ["saved", "screening", "rejected"], inbound), ["Screening", "Rejected"]],
    ["at the call now", went("a", ["saved", "screening"], inbound), ["Screening"]],
    ["added at the call", app("a", "screening", inbound), ["Screening"]],
    ["a test, then a call", went("a", ["saved", "oa", "screening"], inbound), ["Online assessment", "Screening after Online assessment"]],
    ["won at once", went("a", ["saved", "accepted"], inbound), ["Accepted"]],
    ["won, and then withdrawn", went("a", ["saved", "accepted", "withdrawn"], inbound), ["Withdrawn"]],
    ["an import that only knows how far it got", app("a", "rejected", { ...inbound, maxStageRank: 5 }), ["Online assessment", "Rejected"]],
    ["further than Applied, and nobody knows to which stage", app("a", "rejected", { ...inbound, maxStageRank: 3.5 }), ["Rejected"]],
    ["at a stage that is gone, and it was further than Applied", app("a", "gone", { ...inbound, maxStageRank: 4 }), ["Unknown status"]],
    ["a date that cannot be read is none", went("a", ["saved", "screening"], { ...inbound, appliedAt: "soon" }), ["Screening"]],
    ["the channel with a space around it", went("a", ["saved", "screening"], { channelId: " recruiter-inbound " }), ["Screening"]],
    ["at Applied only by a slip", { ...movedFrom("saved", ["applied", "01T15:00"], ["saved", "01T15:01"], ["screening", "09T15:00"]), ...inbound }, ["Screening"]],
    ["dropped on Applied after the call, and put back that day", { ...movedFrom("saved", ["screening", "01T15:00"], ["applied", "05T15:00"], ["screening", "05T15:01"], ["rejected", "09T15:00"]), ...inbound }, ["Screening", "Rejected"]],
    // Clearing a wrong date sets that mark as well, so it does not say that somebody applied.
    ["the day of applying is marked as not known", went("a", ["saved", "screening", "rejected"], { ...inbound, appliedDayUnknown: true }), ["Screening", "Rejected"]],
  ])("does not go through Applied where a recruiter wrote first: %s", (_, job, after) => {
    expect(paths(job)).toEqual([["Added", INBOUND, ...after], [], [INBOUND, ...after]]);
  });
  it.each<[string, Application, string[]]>([
    ["an applied date", went("a", ["saved", "screening", "rejected"], { ...inbound, appliedAt: "2026-12-03" }), ["Screening", "Rejected"]],
    ["a move to Applied after the call", went("a", ["saved", "screening", "applied", "rejected"], inbound), ["Screening", "Rejected"]],
    ["at Applied now, after the call", went("a", ["saved", "screening", "applied"], inbound), ["Waiting for a reply"]],
    ["a move that came from Applied", went("a", ["applied", "screening"], inbound), ["Screening"]],
    ["a move to Applied without a time", { ...went("a", ["saved", "screening"], inbound), activity: [{ at: "soon", type: "status", to: "applied" }, ...went("a", ["saved", "screening"]).activity] }, ["Screening"]],
    ["a stored rank that says Applied, and no more", app("a", "rejected", { ...inbound, maxStageRank: 3 }), ["Rejected"]],
    ["back before Applied on a later day", { ...movedFrom("saved", ["applied", "01T15:00"], ["saved", "02T15:00"], ["screening", "09T15:00"]), ...inbound }, ["Screening"]],
    ["on from Applied to the call on one day", { ...movedFrom("saved", ["applied", "01T15:00"], ["screening", "01T15:01"]), ...inbound }, ["Screening"]],
    ["at Applied only by a slip, and nothing says that it got further", { ...app("a", "rejected", inbound), activity: movedFrom("saved", ["applied", "01T15:00"], ["saved", "01T15:01"]).activity }, ["Rejected"]],
    ["another channel", went("a", ["saved", "screening", "rejected"]), ["Screening", "Rejected"]],
  ])("goes through Applied like any other, whoever wrote first: %s", (_, job, after) => {
    expect(paths(job)).toEqual([["Added", "Applied", ...after], ["Applied", ...after], [job.channelId === "company-site" ? "Company site" : INBOUND, ...after]]);
  });
  it.each<[string, Application, string]>([
    ["still at Saved", app("a", "saved", inbound), "Not applied yet"],
    ["back at Saved after the call", went("a", ["saved", "screening", "saved"], inbound), "Not applied yet"],
    ["withdrawn right away", went("a", ["saved", "withdrawn"], inbound), "Withdrawn"],
  ])("has a recruiter's job that got nowhere only with every job: %s", (_, job, end) => { expect(paths(job)).toEqual([["Added", end], [], []]); });
  it("counts a stage of the rank of Applied, and a won one of any rank, as further than Applied for a recruiter's job too", () => {
    const set = with2({ id: "sent", label: "Sent again", stageRank: 3 }), low = stages((l) => l.map((s) => (s.id === "accepted" ? { ...s, stageRank: 2 } : s)));
    expect(paths(app("a", "sent", inbound), set)).toEqual([["Added", INBOUND, "Sent again"], [], [INBOUND, "Sent again"]]);
    expect(paths(went("a", ["saved", "accepted"], inbound), low)).toEqual([["Added", INBOUND, "Accepted"], [], [INBOUND, "Accepted"]]);
  });
  it("takes a recruiter's job through no stage that every job goes through, since nobody read an application, unless it was there", () => {
    const set = goingThrough({ screening: "every", interviewing: "every" }), job = went("a", ["saved", "oa", "accepted"], inbound);
    expect(paths(job, set)).toEqual([["Added", INBOUND, "Online assessment", "Accepted"], [], [INBOUND, "Online assessment", "Accepted"]]);
    const after = ["Screening", "Online assessment", "Interviewing", "Accepted"];
    expect(paths({ ...job, appliedAt: "2026-12-03" }, set)).toEqual([["Added", "Applied", ...after], ["Applied", ...after], [INBOUND, ...after]]);
    expect(path(went("a", ["saved", "screening", "oa"], inbound), set)).toEqual(["Added", INBOUND, "Screening", "Online assessment"]);
  });

  it("makes no job one that was applied to by closing it", () => {
    const back = movedFrom("saved", ["applied", "02T15:00"], ["saved", "02T15:01"]), closed = applyStatusChange(back, findStatus(settings, "withdrawn")!, "2026-12-09T15:00:00.000Z");
    expect([path(back), path(closed)]).toEqual([["Added", "Not applied yet"], ["Added", "Withdrawn"]]);
    expect([back, closed].map((job) => flow([job], "applied"))).toEqual(Array(2).fill({ boxes: [], bands: [] }));
    // Also one that was further, whichever day it came back on.
    for (const day of ["02", "05"]) expect(path(moved(["offer", "02T15:00"], ["saved", `${day}T15:01`], ["withdrawn", "09T15:00"]))).toEqual(["Added", "Withdrawn"]);
    const others = [...["b", "c", "d"].map((id) => app(id)), ...["e", "f", "g", "h", "i"].map((id) => went(id, ["saved", "applied"]))];
    expect(flow([...others, back]).boxes).toEqual(["Added 9", "Applied 5", "Not applied yet 4, 4 here", "Waiting for a reply 5, 5 here"]);
    expect(flow([...others, closed]).boxes).toEqual(["Added 9", "Applied 5", "Not applied yet 3, 3 here", "Waiting for a reply 5, 5 here", "Withdrawn 1, 1 here"]);
  });
  it("counts a job that was won as applied to, whatever the rank of that stage", () => {
    const set = stages((l) => l.map((s) => (s.id === "accepted" ? { ...s, stageRank: 2 } : s)));
    for (const way of [["saved", "accepted"], ["applied", "accepted"], ["accepted"]]) expect([way, path(went("a", way), set)]).toEqual([way, ["Added", "Applied", "Accepted"]]);
  });
  it.each<[string, (move: number) => string]>([["on days of their own", (n) => `0${1 + n}T15`], ["on one day", (n) => `01T1${n}`], ["two on each day", (n) => `0${1 + (n >> 1)}T1${5 + (n % 2)}`]])(
    "takes a job through Applied exactly when the shared rule says that it was applied to, with up to 4 moves %s", (_, time) => {
      const ids = ["saved", "applied", "screening", "offer", "rejected", "withdrawn", "accepted"], all = ids.map((id) => app(id, id));
      // The list grows while it is walked: each history is followed by the ones that go on from it.
      for (const job of all) if (job.activity.length < 4) all.push(...ids.filter((id) => id !== job.statusId).map((id) => applyStatusChange(job, findStatus(settings, id)!, `2026-12-${time(job.activity.length)}:00:00.000Z`)));
      const wayOf = (job: Application) => [job.companyId, ...job.activity.map(({ to }) => to)].join(" > ");
      const through = new Set(flowOf(all, settings, "all")!.boxes.find((b) => b.kind === "applied")!.apps.map(wayOf));
      expect([all.length, through.size]).toEqual([10_885, 8_700]);
      expect(all.filter((job) => through.has(wayOf(job)) !== reachedApplied(job, settings)).map(wayOf)).toEqual([]);
      // So closing one that is open changes nothing.
      const open = all.filter((job) => job.activity.length < 4 && findStatus(settings, job.statusId)!.group === "open").map(wayOf);
      for (const end of ["rejected", "withdrawn"]) expect(open.filter((way) => through.has(way) !== through.has(`${way} > ${end}`))).toEqual([]);
    });

  it("guesses no stage where the history tells the way, whatever ranks the stages got since", () => {
    const many = (count: number, ...way: string[]) => Array.from({ length: count }, () => movedFrom(way[0], ...way.slice(1).map((to, i): [string, string] => [to, `0${1 + i}T15:00`])));
    const jobs = [...many(20, "saved", "applied", "rejected"), ...many(5, "saved", "applied", "screening", "rejected"), ...many(4, "saved", "applied")];
    const before = flow(jobs);
    expect(before.boxes).toEqual(["Added 29", "Applied 29", "Screening 5", "Waiting for a reply 4, 4 here", "Rejected 25, 25 here"]);
    expect(flow(jobs, "all", stages((l) => l.filter((s) => s.id !== "preparing").map((s, i) => (s.group === "lost" ? s : { ...s, stageRank: 1 + i }))))).toEqual(before);

    const swapped = stages((l) => l.map((s) => (s.id === "screening" ? { ...s, stageRank: 5 } : s.id === "oa" ? { ...s, stageRank: 4 } : s)));
    for (const set of [settings, swapped]) expect(path(many(1, "saved", "applied", "oa", "rejected")[0], set)).toEqual(["Added", "Applied", "Online assessment", "Rejected"]);
  });
  it("goes by the stored rank only where the history does not tell the way", () => {
    const job = went("a", ["saved", "applied", "rejected"], { maxStageRank: 6 }), [first, last] = job.activity;
    expect(path(job)).toEqual(["Added", "Applied", "Rejected"]);
    for (const activity of [[], [first], [first, { ...last, from: undefined }]]) expect([activity, path({ ...job, activity })]).toEqual([activity, ["Added", "Applied", "Interviewing", "Rejected"]]);
    // It is further than all that they name, and so it comes last.
    const named = went("a", ["applied", "oa", "screening"]).activity;
    expect(path({ ...job, activity: named })).toEqual(["Added", "Applied", "Online assessment", "Screening after Online assessment", "Interviewing", "Rejected"]);
    // An open job is where it is, also then.
    expect(path({ ...job, statusId: "screening", activity: [first] })).toEqual(["Added", "Applied", "Screening"]);
  });
  it("guesses no stage for a rank that a move explains, or that may be the one of a stage that is gone", () => {
    const set = with2({ id: "signed", label: "Signed", group: "won", stageRank: 6 });
    expect(path(went("a", ["applied", "signed"]), set)).toEqual(["Added", "Applied", "Signed"]);
    expect(path(went("a", ["applied", "gone", "rejected"], { maxStageRank: 4 }))).toEqual(["Added", "Applied", "Rejected"]);
    expect(path(app("a", "gone", { maxStageRank: 4 }))).toEqual(["Added", "Applied", "Unknown status"]);
  });
  it("guesses no stage where two have the rank", () => {
    const set = with2({ id: "phoned", label: "Phoned", stageRank: 6 });
    expect(path(app("a", "rejected", { maxStageRank: 6 }), set)).toEqual(["Added", "Applied", "Rejected"]);
    expect(path(app("a", "phoned"), set)).toEqual(["Added", "Applied", "Phoned"]);
  });
  it.each<[string, Partial<StatusEntry>, string[]]>([
    ["a won one has it too", { group: "won", stageRank: 6 }, []],
    ["a lost one has it too, which kept it for the day on which it comes back", { group: "lost", stageRank: 6 }, []],
    ["a stage without a group has it too", { group: undefined, stageRank: 6 }, []],
    ["an archived one has it too", { group: "won", stageRank: 6, archived: true }, []],
    ["the other one has none", { group: "lost", stageRank: 0 }, ["Interviewing"]],
    ["the other one has another", { group: "won", stageRank: 6.5 }, ["Interviewing"]],
  ])("looks among all stages for those that a stored rank can mean: %s", (_, other, between) => {
    expect(path(app("a", "rejected", { maxStageRank: 6 }), with2({ id: "other", label: "Other", ...other }))).toEqual(["Added", "Applied", ...between, "Rejected"]);
  });
  it("still has one meaning for a stored 0 where that is the rank of a stage after Applied, which no lost stage without a rank changes", () => {
    const low = stages((l) => l.map((s) => (s.group === "open" ? { ...s, stageRank: s.stageRank - 4 } : s)));
    // A stored 0 says nothing, as in every new record, so the rank before it is the lowest that can say something.
    expect(path(app("a", "rejected", { maxStageRank: 0 }), low)).toEqual(["Added", "Rejected"]);
    expect(path(app("a", "rejected", { maxStageRank: 1 }), low)).toEqual(["Added", "Applied", "Online assessment", "Rejected"]);
  });
  it("counts a stage of the rank of Applied as a later one, and never by the rank alone", () => {
    const set = with2({ id: "sent", label: "Sent again", stageRank: 3 });
    expect(path(app("a", "sent"), set)).toEqual(["Added", "Applied", "Sent again"]);
    expect(path(app("a", "rejected", { maxStageRank: 3 }), set)).toEqual(["Added", "Applied", "Rejected"]);
  });
});

describe("how it started", () => {
  const channels = (change: (list: PickEntry[]) => PickEntry[]): Settings => ({ ...settings, pickLists: { ...settings.pickLists, channels: change(settings.pickLists.channels) } });
  const from = (channelId: unknown, ...names: string[]) => names.map((name) => app(name, "applied", { channelId: channelId as string }));
  const first = (apps: Application[], set: Settings = settings) => flowOf(apps, set, "source")!.boxes.filter(({ kind }) => kind === "source");
  const jobs = [
    went("a", ["saved", "applied", "screening"], { channelId: "referral" }), went("b", ["saved", "applied", "rejected"], { channelId: "referral" }),
    went("c", ["saved", "screening", "rejected"], { channelId: "recruiter-inbound" }), app("d", "saved", { channelId: "recruiter-inbound" }),
    ...from("company-site", "e", "f", "g"), went("h", ["applied", "rejected"], { channelId: "old-board" }), ...from(undefined, "i"),
  ];
  it("begins with one box for each channel, the smallest at the top, and none for Added or Applied", () => {
    expect(flow(jobs, "source")).toEqual({
      boxes: ["Recruiter reached out 1", "No channel 1", "old-board 1", "Referral 2", "Company site 3", "Screening 2, 1 here", "Waiting for a reply 4, 4 here", "Rejected 3, 3 here"],
      bands: ["Recruiter reached out > Screening 1", "No channel > Waiting for a reply 1", "old-board > Rejected 1", "Referral > Screening 1", "Referral > Rejected 1", "Company site > Waiting for a reply 3", "Screening > Rejected 1"],
    });
    expect(flow([app("a"), app("b", "saved", { channelId: "recruiter-inbound" })], "source")).toEqual({ boxes: [], bands: [] });
  });
  it("has the box of a recruiter who wrote first above Applied with every job, and leaves it out with Applied", () => {
    expect(flow(jobs)).toEqual({
      boxes: ["Added 9", "Recruiter reached out 1", "Applied 7", "Screening 2, 1 here", "Not applied yet 1, 1 here", "Waiting for a reply 4, 4 here", "Rejected 3, 3 here"],
      bands: ["Added > Recruiter reached out 1", "Added > Applied 7", "Added > Not applied yet 1", "Recruiter reached out > Screening 1", "Applied > Screening 1", "Applied > Waiting for a reply 4", "Applied > Rejected 2", "Screening > Rejected 1"],
    });
    expect(flow(jobs, "applied")).toEqual({
      boxes: ["Applied 7", "Screening 1, 1 here", "Waiting for a reply 4, 4 here", "Rejected 2, 2 here"],
      bands: ["Applied > Screening 1", "Applied > Waiting for a reply 4", "Applied > Rejected 2"],
    });
  });
  it("puts two channels of one size in the order of Settings, and after them those that are gone, however the records are stored", () => {
    const some = [...from("old-board", "a"), ...from("wanted", "b"), ...from("", "c"), ...from("linkedin", "d"), ...from("referral", "e", "f"), ...from("fair", "g")];
    for (const list of [some, [...some].reverse()]) {
      expect(first(list).map(({ name }) => name)).toEqual(["LinkedIn", "Wanted", "No channel", "fair", "old-board", "Referral"]);
      expect(first(list, channels((l) => [...l].reverse())).map(({ name }) => name)).toEqual(["Wanted", "LinkedIn", "No channel", "fair", "old-board", "Referral"]);
    }
  });
  it("calls a channel as the dashboard does, whatever a record holds", () => {
    const set = channels(() => [{ id: "fair", label: "Career fair", archived: true }, { id: "mail", label: undefined as never }, { id: "7", label: " Lucky " }]);
    const some = ["fair", "mail", 7, null, undefined, " fair ", "constructor"].flatMap((id, i) => from(id, `a${i}`));
    const called = (list: { id: string; label: string }[]) => list.map(({ label }) => label).sort();
    expect(called(first(some, set))).toEqual(["Career fair", "Lucky", "No channel", "constructor", "mail"]);
    expect(called(first(some, set))).toEqual(called(splitBy(some, set, "channel", {})));
  });
  it("has the colour that Settings gives the channel, and without one purple for a recruiter, green for a referral and blue for the rest", () => {
    const some = ["linkedin", "referral", "recruiter-inbound", "", "constructor"].flatMap((id) => from(id, `from ${id}`));
    const colors = (set: Settings) => Object.fromEntries(first(some, set).map(({ label, color }) => [label, color]));
    expect(colors(settings)).toEqual({ LinkedIn: "blue", Referral: "green", "Recruiter reached out": "purple", "No channel": "blue", constructor: "blue" });
    const own = (color: unknown) => channels((l) => l.map((c) => ({ ...c, color: color as never })));
    expect(colors(own("amber"))).toEqual({ LinkedIn: "amber", Referral: "amber", "Recruiter reached out": "amber", "No channel": "blue", constructor: "blue" });
    for (const color of [null, "", "teal"]) expect([color, colors(own(color))]).toEqual([color, colors(settings)]); // none that the chips have
    expect(flowOf([app("a", "screening", { channelId: "recruiter-inbound" })], settings, "all")!.boxes.map(({ color }) => color)).toEqual(["gray", "purple", "blue"]);
  });
  it("tells a channel apart from another one or a stage with the same label, also where the other box is not there", () => {
    const twice = channels((l) => [...l, { id: "own", label: "LinkedIn" }, { id: "call", label: "Screening" }, { id: "wait", label: "Waiting for a reply" }]);
    const some = [...from("own", "a"), ...from("call", "b"), ...from("wait", "c")];
    expect(first(some, twice).map(({ label, name }) => [label, name])).toEqual([["LinkedIn", "LinkedIn (own)"], ["Screening", "Screening (call)"], ["Waiting for a reply", "Waiting for a reply (wait)"]]);
    expect(flowOf([...some, app("d", "screening")], twice, "source")!.boxes.filter(({ kind }) => kind !== "source").map(({ name }) => name)).toEqual(["Screening", "Waiting for a reply"]);
  });
  it("calls the box of the jobs without a channel by a word in brackets where a channel has that very name", () => {
    const own = channels((l) => [...l, { id: "none-yet", label: "No channel" }]);
    expect(first([...from("none-yet", "a"), ...from("", "b", "c")], own).map(({ label, name }) => [label, name])).toEqual([["No channel", "No channel"], ["No channel", "No channel (none)"]]);
    expect(first(from(undefined, "a"), own).map(({ name }) => name)).toEqual(["No channel (none)"]); // also while the other box is not there
    expect(first([...from("none-yet", "a"), ...from("", "b", "c")]).map(({ name }) => name)).toEqual(["none-yet", "No channel"]);
  });
  it("has one box for a channel that is in the list twice, and another one than the stage for one with the id of a stage", () => {
    const twice = channels((l) => [...l, { ...l[1], label: "Another" }, { id: "applied", label: "By hand" }]);
    expect(first([...from("linkedin", "a", "b"), ...from("applied", "c")], twice).map(({ name, apps }) => [name, apps.length])).toEqual([["By hand", 1], ["LinkedIn", 2]]);
  });
});

it("draws a list whose first stage every job goes through that gets further, and the same one as before where the stages say nothing", () => {
  const PASSED = "Passed resume", CALL = "Recruiter call", TEST = "Online assessment", CALL_AFTER = `${CALL} after ${TEST}`;
  expect(flow(earlyJobs, "applied", early)).toEqual({
    boxes: ["Applied 7", "Accepted 1, 1 here", "Interviewing 1, 1 here", `${CALL_AFTER} 1, 1 here`, `${TEST} 3, 1 here`, `${CALL} 1, 1 here`, "Rejected 2, 2 here"],
    bands: ["Applied > Accepted 1", "Applied > Interviewing 1", `Applied > ${TEST} 3`, `Applied > ${CALL} 1`, "Applied > Rejected 1", `${TEST} > ${CALL_AFTER} 1`, `${TEST} > Rejected 1`],
  });
  expect(flow(earlyJobs, "applied", earlyChosen)).toEqual({
    boxes: ["Applied 7", "Accepted 1, 1 here", "Interviewing 1, 1 here", `${CALL_AFTER} 1, 1 here`, `${TEST} 3, 1 here`, `${CALL} 1, 1 here`, `${PASSED} 6`, "Rejected 2, 2 here"],
    bands: [`Applied > ${PASSED} 6`, "Applied > Rejected 1", `${TEST} > ${CALL_AFTER} 1`, `${TEST} > Rejected 1`, `${PASSED} > Accepted 1`, `${PASSED} > Interviewing 1`, `${PASSED} > ${TEST} 3`, `${PASSED} > ${CALL} 1`],
  });
});
it("follows the person's own stages, and needs an open Applied", () => {
  const own = stages((l) => l.map((s) => (s.id === "applied" ? { ...s, label: "지원함" } : s.id === "ghosted" ? { ...s, label: " " } : s)));
  expect(flow([went("a", ["applied", "ghosted"])], "all", own).boxes).toEqual(["Added 1", "지원함 1", "ghosted 1, 1 here"]);
  expect(flow([app("a", "applied")], "all", appliedArchived).boxes).toEqual(["Added 1", "Applied 1", "Waiting for a reply 1, 1 here"]);
  for (const set of [withoutApplied, ...(["lost", "won"] as const).map((group) => stages((l) => l.map((s) => (s.id === "applied" ? { ...s, group } : s))))]) expect(flowOf([app("a")], set, "all")).toBeNull();
});
it("goes by the order of the board, not by the one of the list in Settings, and by ranks that are texts", () => {
  const jobs = [went("a", ["applied", "interviewing", "oa", "screening", "rejected"]), went("b", ["applied", "interviewing", "screening"]), went("c", ["applied", "oa", "interviewing"]), app("d", "rejected", { maxStageRank: 6 })];
  expect(flow(jobs, "all", stages((l) => [...l].reverse()))).toEqual(flow(jobs));
  const texts = stages((l) => l.map((s) => ({ ...s, stageRank: String(s.stageRank + 6) as never })));
  expect(flow([...jobs.slice(0, 3), app("d", "rejected", { maxStageRank: 12 })], "all", texts)).toEqual(flow(jobs));
});
it("puts the won stages first and a stage without a group last, each in the order of the board", () => {
  const set = stages((l) => [{ id: "parked", label: "Parked", stageRank: 5, group: undefined as never }, { id: "started", label: "Started", group: "won", stageRank: 11 }, ...l]);
  expect(flow([went("a", ["applied", "parked"]), app("b", "applied"), went("c", ["applied", "started"]), went("d", ["applied", "accepted"]), went("e", ["applied", "ghosted"])], "all", set).boxes)
    .toEqual(["Added 5", "Applied 4", "Accepted 1, 1 here", "Started 1, 1 here", "Waiting for a reply 1, 1 here", "Ghosted 1, 1 here", "Parked 1, 1 here"]);
});
it.each([undefined, null, "teal"])("shows a stage whose colour is %s in grey", (color) => {
  expect(flowOf([app("a", "odd")], with2({ id: "odd", stageRank: 4, color: color as never }), "all")!.boxes.map((b) => b.color)).toEqual(["gray", "blue", "gray"]);
});
it.each([undefined, null, " "])("calls a stage whose label is %s by its id, and one without both a question mark, in its box and everywhere else", (label) => {
  const own = (id: string, group: StatusEntry["group"]) => ({ id, label: label as never, group, stageRank: 4 }), set = stages((l) => [...l, own("early", "open"), own("odd", "lost"), own("", "lost")]);
  const { boxes } = flowOf([went("a", ["applied", "oa", "early"]), went("b", ["applied", "odd"]), went("c", ["applied", ""])], set, "applied")!;
  expect(boxes.map(({ label, name, stageName }) => [label, name, stageName])).toEqual([
    ["Applied", "Applied", undefined], ["early", "early after Online assessment", "early"], ["Online assessment", "Online assessment", "Online assessment"], ["odd", "odd", undefined], ["?", "?", undefined],
  ]);
});
it("takes no colour or name of its own from a stage called added, waiting or unknown", () => {
  const set = stages((l) => [...l, ...["added", "waiting", "notYet", "unknown"].map((id, i) => ({ id, label: `Own ${id}`, group: "open" as const, stageRank: 4 + i, color: "purple" as const }))]);
  const found = flowOf([app("a", "added"), app("b", "waiting"), app("c", "notYet"), app("d", "unknown"), app("e", "applied")], set, "all")!;
  expect(found.boxes.map(({ label, color }) => `${label} ${color}`)).toEqual(["Added gray", "Applied blue", "Own unknown purple", "Own notYet purple", "Own waiting purple", "Own added purple", "Waiting for a reply amber"]);
});
it("names a box as the board names the column of its stage, so that two stages with one label can be told apart", () => {
  const twice = with2({ id: "own6", label: "Interviewing", stageRank: 6 }), names = (apps: Application[], set: Settings) => flowOf(apps, set, "all")!.boxes.map(({ label, name }) => (label === name ? name : [label, name]));
  const [first, second] = ["interviewing", "own6"].map((id) => went(id, ["applied", id]));
  expect(names([first, second], twice)).toEqual(["Added", "Applied", ["Interviewing", "Interviewing (own6)"], "Interviewing"]);
  expect(names([second], twice)).toEqual(["Added", "Applied", ["Interviewing", "Interviewing (own6)"]]); // the other one has a column too, an empty one
  // An archived stage has a column only while a job is there. So where jobs only went through it, the other one has the plain name.
  const old = { ...twice, pickLists: { ...twice.pickLists, statuses: twice.pickLists.statuses.map((s) => (s.id === "interviewing" ? { ...s, archived: true } : s)) } };
  expect(names([went("a", ["applied", "interviewing", "own6"])], old)).toEqual(["Added", "Applied", "Interviewing", ["Interviewing", "Interviewing (interviewing)"]]);
  expect(names([first, second], old)).toEqual(["Added", "Applied", ["Interviewing", "Interviewing (own6)"], "Interviewing"]);
});
it("names a box by the way that led to it, shows the label of its stage, and says which stage that is", () => {
  const { boxes, bands } = flowOf([went("a", ["applied", "oa", "screening"]), went("b", ["applied", "screening", "oa"]), went("c", ["applied", "oa", "screening", "rejected"])], settings, "applied")!;
  expect(boxes.map(({ kind, label, name, stage, color, apps, here }) => [kind, label, name, stage, color, apps.map(({ id }) => id).join(), here])).toEqual([
    ["applied", "Applied", "Applied", undefined, "blue", "a,b,c", 0],
    ["stage", "Screening", "Screening after Online assessment", "screening", "blue", "a,c", 1],
    ["stage", "Online assessment", "Online assessment", "oa", "blue", "a,b,c", 1],
    ["stage", "Screening", "Screening", "screening", "blue", "b", 0],
    ["lost", "Rejected", "Rejected", undefined, "red", "c", 1],
  ]);
  const called = new Map(boxes.map(({ id, name }) => [id, name]));
  expect(bands.map(({ from, to, count }) => [called.get(from), called.get(to), count])).toEqual([
    ["Applied", "Online assessment", 2], ["Applied", "Screening", 1], ["Screening after Online assessment", "Rejected", 1],
    ["Online assessment", "Screening after Online assessment", 2], ["Screening", "Online assessment", 1],
  ]);
});
it("keeps the names different also where stages have one label, or a label that reads like a way", () => {
  const twice = with2({ id: "own6", label: "Interviewing", stageRank: 6 }), last = (set: Settings, ...ids: string[]) => flowOf([went("a", ["applied", ...ids])], set, "all")!.boxes.map(({ name }) => name);
  expect(last(twice, "own6", "interviewing")).toEqual(["Added", "Applied", "Interviewing after Interviewing (own6)", "Interviewing (own6)"]);
  const own = with2({ id: "again", label: "Screening after Online assessment", stageRank: 6 });
  expect(last(own, "oa", "screening", "again")).toEqual(["Added", "Applied", "Screening after Online assessment", "Screening after Online assessment (screening)", "Online assessment"]);
  // Also where somebody's own stage is called like that one, with the id.
  const both = stages((l) => [...l, ...["Screening after Online assessment", "Screening after Online assessment (screening)"].map((label, i) => ({ id: `again${i}`, label, group: "open" as const, stageRank: 6 + i / 10 }))]);
  expect(last(both, "oa", "screening", "again0", "again1")).toEqual(["Added", "Applied", "Screening after Online assessment (screening)", "Screening after Online assessment", "Screening after Online assessment (screening) (screening)", "Online assessment"]);
});
it("tells a stage apart from a box that only the flow has, too", () => {
  const set = with2({ id: "own7", label: "Waiting for a reply", stageRank: 6 }), { boxes } = flowOf([app("a", "applied"), app("b", "own7"), app("c", "gone")], set, "all")!;
  expect(boxes.map(({ name }) => name)).toEqual(["Added", "Applied", "Waiting for a reply (own7)", "Waiting for a reply", "Unknown status"]);
});

const STARTS: FlowStart[] = ["all", "applied", "source"];
it("adds up, and says of each stage how many are there now as the board does, whatever the histories hold", () => {
  const sets = [
    settings, appliedArchived, with2({ id: "phoned", label: "Screening", stageRank: 4 }), stages((l) => [...l, { ...l[4] }, { ...l[10] }]), stages((l) => [...l].reverse()),
    goingThrough({ oa: "every", interviewing: "some" }), goingThrough({ screening: "every", phoned: "some" }, with2({ id: "phoned", label: "Screening", stageRank: 4 })),
  ];
  for (let seed = 1; seed <= 300; seed += 1) {
    const set = sets[seed % sets.length], some = fromAnywhere(anyJobs(seed, 40, [...set.pickLists.statuses.map((s) => s.id), "gone"]), seed);
    // One to four moves fall on one day, by turns, so that there are slips of every length.
    const aDay = 1 + (seed % 4), apps = some.map((a) => ({ ...a, activity: a.activity!.map((e, i) => ({ ...e, at: `2026-12-0${1 + Math.floor(i / aDay)}T1${5 + (i % aDay)}:00:00.000Z` })) }));
    for (const start of STARTS) {
      const { boxes, bands } = flowOf(apps, set, start)!, sum = (list: { count: number }[]) => list.reduce((n, b) => n + b.count, 0);
      for (const key of ["id", "name"] as const) expect(new Set(boxes.map((b) => b[key])).size).toBe(boxes.length);
      expect(boxes.map((b) => [sum(bands.filter((x) => x.from === b.id)) + b.here, sum(bands.filter((x) => x.to === b.id))]))
        .toEqual(boxes.map(({ kind, apps: { length } }, i) => [length, i === 0 || (start === "source" && kind === "source") ? 0 : length]));
      if (start === "all") {
        expect(boxes[0].apps).toEqual(apps);
        const here = (id: string) => sum(boxes.filter((b) => b.id === id || (b.stage !== undefined && `stage:${b.stage}` === id)).map((b) => ({ count: b.here }))), rank = findStatus(set, "applied")!.stageRank;
        const columns = kanbanColumns(apps, set, true), called = columnNames(columns.map(({ status }) => status));
        columns.forEach(({ status: { id } }, i) => {
          const box = boxes.find((b) => b.id === `stage:${id}`); // of two stages with one id the flow knows the first
          if (box && columns.findIndex(({ status }) => status.id === id) === i) expect(box.name).toBe(called[i]);
        });
        let early = 0;
        for (const { status: s, apps: { length }, gone } of kanbanColumns(apps, set, true)) {
          if (!gone && (s.id === "applied" || (s.group === "open" && s.stageRank < rank))) early += length;
          else expect([s.id, here(gone ? "unknown" : `stage:${s.id}`)]).toEqual([s.id, length]);
        }
        expect(here("notYet") + here("waiting")).toBe(early);
      }
    }
  }
});

/** Jobs with what a hand, an import and a mail can leave behind, the same ones for the same seed: several moves on a day with their
 * times in any order, moves without a time or with a wrong stage or none as the one they came from, jobs that were closed and opened
 * again, applied dates and stored ranks that fit nothing, and records without a move. `isForward`: no move goes back or is wrong. */
function roughJobs(seed: number, size: number, isForward = false): Application[] {
  const stagesOnBoard = settings.pickLists.statuses.map(({ id }) => id), lost = stagesOnBoard.indexOf("rejected"), ids = isForward ? stagesOnBoard : [...stagesOnBoard, "gone"];
  let x = seed;
  const below = (n: number) => {
    x = (x + 0x6d2b79f5) | 0;
    let y = Math.imul(x ^ (x >>> 15), 1 | x);
    y = (y + Math.imul(y ^ (y >>> 7), 61 | y)) ^ y;
    return Math.floor((((y ^ (y >>> 14)) >>> 0) / 4294967296) * n);
  };
  const any = () => ids[below(ids.length)];
  return Array.from({ length: size }, (_, i) => {
    let now = isForward ? "saved" : any(), day = 1, furthest = 0;
    const activity: ActivityEntry[] = [];
    for (let tries = below(9); tries > 0; tries -= 1) {
      const to = any(), place = ids.indexOf(to);
      if (to === now || (isForward && place < lost && place <= furthest)) continue;
      day += below(3);
      const time = `${10 + (isForward ? activity.length : below(9))}:00:00.000Z`, from = isForward || below(12) ? now : [any(), undefined][below(2)];
      activity.push({ at: below(10) ? `2026-12-${String(day).padStart(2, "0")}T${time}` : "soon", type: "status", from, to });
      if (place < lost) furthest = place;
      now = to;
    }
    return app(`j${i}`, now, { activity: below(12) ? activity : [], ...(below(3) ? {} : { maxStageRank: below(12) }), ...(below(4) ? {} : { appliedAt: "2026-12-01" }) });
  });
}
/** The open stages after Applied, and the settings for each two of them, of which every job goes through the first and only some
 * through the second. */
const later = settings.pickLists.statuses.filter((s) => s.group === "open" && s.stageRank > 3).map(({ id }) => id);
const pairs = later.flatMap((every) => later.filter((id) => id !== every).map((some) => ({ every, some, set: goingThrough({ [every]: "every", [some]: "some" }) })));

/** Whether a job was at this open stage, and not only by a slip: read from the rule once more. It was, when it is there now, when a move
 * without a place in the order names it, when one began there that did not go on from the one before, or when one led there and none of
 * the later ones of that day led to an earlier open stage, or to an open one that it had left on that day by then. */
function wasReallyAt(job: Application, id: string): boolean {
  const { moves, undated } = movesInOrder(job, stageRules(settings)), open = settings.pickLists.statuses.filter((s) => s.group === "open").map((s) => s.id);
  const from = (i: number) => moves[i].from ?? moves[i - 1]?.to, isSame = (i: number, k: number) => moves[i].day !== undefined && moves[i].day === moves[k].day;
  const isPutRight = (i: number) => moves.some(({ to = "" }, later) => later > i && isSame(i, later) && open.includes(to) &&
    (open.indexOf(to) < open.indexOf(id) || moves.some((_, k) => k <= i && isSame(i, k) && from(k) === to)));
  return job.statusId === id || undated.some((move) => move.from === id || move.to === id) ||
    moves.some(({ to }, i) => (from(i) === id && moves[i - 1]?.to !== id) || (to === id && !isPutRight(i)));
}
/** Whether a recruiter wrote first to this job that counts as applied to, and nothing says that anybody applied: read from the
 * rule once more, for the usual ranks. */
const wroteFirst = (job: Application): boolean => job.channelId === "recruiter-inbound" && !job.appliedAt && highestRank(job, stageRules(settings)) > 3 && !wasReallyAt(job, "applied");

it.each<[string, (seed: number) => Settings]>([
  ["nothing is said about the stages", () => settings], ["every job goes through one stage, and only some through another", (seed) => pairs[seed % pairs.length].set],
])("runs every band to the right and loses nobody, whatever the histories hold, where %s", (_, settingsOf) => {
  const faults: string[] = [];
  let withMore = 0, first = 0;
  for (let seed = 1; seed <= 2_000; seed += 1) {
    const set = settingsOf(seed), apps = fromAnywhere(roughJobs(seed, 1 + (seed % 12)), seed), sent = apps.filter((job) => reachedApplied(job, set)), wrote = sent.filter(wroteFirst);
    first += wrote.length;
    for (const start of STARTS) {
      const shown = start === "all" ? apps : start === "source" ? sent : sent.filter((job) => !wrote.includes(job));
      const board = new Map(kanbanColumns(start === "applied" ? shown : apps, set, true).map((column) => [column.status.id, column.apps.length]));
      const { boxes, bands } = flowOf(apps, set, start)!, column = new Map(layoutFlow({ boxes, bands }).boxes.map((b) => [b.id, b.column]));
      const check = (isRight: boolean, what: string) => { if (!isRight) faults.push(`${what}: seed ${seed}, ${start}`); };
      const count = (list: { count: number }[]) => list.reduce((n, b) => n + b.count, 0);
      check(bands.every(({ from, to }) => column.get(from)! < column.get(to)!), "a band that does not run to the right");
      for (const key of ["id", "name"] as const) check(new Set(boxes.map((b) => b[key])).size === boxes.length, `one ${key} twice`);
      for (const { id, name, apps: { length }, here } of boxes) {
        check(count(bands.filter(({ from }) => from === id)) + here === length, `not all go on from ${name}`);
        check(column.get(id) === 0 || count(bands.filter(({ to }) => to === id)) === length, `not all came to ${name}`);
      }
      // Each job begins in one box: at Added, at Applied, or at its channel.
      const inOrder = (jobs: Application[]) => jobs.map(({ id }) => id).sort().join(), begin = boxes.filter(({ id }) => column.get(id) === 0);
      check(inOrder(begin.flatMap((b) => b.apps)) === inOrder(shown), "a job that begins nowhere or twice, or that should not be there");
      const [byChannel, byApplied] = ["source", "applied"].map((kind) => boxes.filter((b) => b.kind === kind));
      check(byChannel.every((b) => new Set(b.apps.map(({ channelId }) => channelId)).size === 1), "two channels in one box");
      check(byChannel.every((b, i) => i === 0 || b.apps.length >= byChannel[i - 1].apps.length), "a larger channel above a smaller one");
      if (start === "source") check(byApplied.length === 0 && begin.length === byChannel.length, "a box beside those of the channels");
      else check(inOrder(byChannel.flatMap((b) => b.apps)) === (start === "all" ? inOrder(wrote) : "") && inOrder(byApplied.flatMap((b) => b.apps)) === inOrder(sent.filter((job) => !wrote.includes(job))), "not all of those that a recruiter wrote to first");
      const ofStage = later.map((id) => boxes.filter(({ stage }) => stage === id));
      ofStage.forEach((own, i) => {
        const jobs = own.flatMap((b) => b.apps);
        check(new Set(jobs).size === jobs.length, `a job twice at ${later[i]}`);
        check(own.reduce((n, { here }) => n + here, 0) === board.get(later[i]), `not as many still at ${later[i]} as on the board`);
      });
      withMore += Number(ofStage.some((own) => own.length > 1));
    }
  }
  expect(faults.slice(0, 5)).toEqual([]);
  expect(withMore).toBeGreaterThan(3_000); // of 6,000, or these lists would say little about the second boxes
  expect(first).toBeGreaterThan(300);
});

describe("what came before the end of a job", () => {
  const wordsOf = (job: Application, set: Settings = settings) => beforeEnd(job, boardOf(set)!).words;
  it.each<[string, Application, string]>([
    ["the last stage that it was at", went("a", ["applied", "screening", "oa", "rejected"]), "after Online assessment"],
    ["also where that is not the furthest one", went("a", ["applied", "oa", "screening", "withdrawn"]), "after Screening"],
    ["no more than an application", went("a", ["saved", "applied", "ghosted"]), "after applying"],
    ["not even that", went("a", ["saved", "preparing", "withdrawn"]), "before applying"],
    ["entered as closed, with the date typed after that", app("a", "rejected", { appliedAt: "2026-12-01" }), "after applying"],
    ["an import that only knows how far it got", app("a", "rejected", { maxStageRank: 6 }), "after Interviewing"],
    ["closed twice: where it was before the last end", went("a", ["applied", "screening", "rejected", "oa", "withdrawn"]), "after Online assessment"],
    ["a recruiter wrote first", went("a", ["saved", "screening", "rejected"], { channelId: "recruiter-inbound" }), "after Screening"],
    ["nothing for one that was won", went("a", ["applied", "offer", "accepted"]), ""],
    ["nor for one that is open", went("a", ["applied", "screening"]), ""],
    ["nor where nobody knows whether its stage is an end", went("a", ["applied", "screening", "gone"]), ""],
  ])("%s", (_, job, words) => { expect(wordsOf(job)).toBe(words); });
  it("counts a stage that every job goes through, as the flow does", () => {
    expect(wordsOf(went("a", ["applied", "oa", "rejected"]), goingThrough({ screening: "every" }))).toBe("after Online assessment");
    expect(wordsOf(went("a", ["applied", "rejected"]), goingThrough({ screening: "every" }))).toBe("after applying"); // nothing tells that it got there
  });
  it("says nothing of a recruiter's job of which no open stage is known", () => {
    expect(wordsOf(went("a", ["saved", "accepted", "rejected"], { channelId: "recruiter-inbound" }))).toBe("");
  });
  it("never says another stage than the one from which the last band of the job leads, whatever its history holds", () => {
    const met: Record<string, number> = {}, wrong: string[] = [];
    for (let seed = 1; seed <= 1_500; seed += 1) {
      const { set } = pairs[seed % pairs.length], board = boardOf(set)!;
      for (const job of roughJobs(seed, 1 + (seed % 12))) {
        const { boxes, bands } = flowOf([job], set, "all")!, end = boxes.find(({ here }) => here > 0)!, last = boxes.find(({ id }) => id === bands.find(({ to }) => to === end.id)?.from)!;
        const { words } = beforeEnd(job, board), isLost = end.kind === "lost" && findStatus(set, job.statusId) !== undefined;
        const expected = !isLost || last.kind === "source" ? "" : last.kind === "added" ? "before applying" : last.kind === "applied" ? "after applying" : `after ${last.label}`;
        if (words !== expected) wrong.push(`seed ${seed}, ${job.id}: "${words}" and not "${expected}"`);
        const kind = isLost ? last.kind : "not lost";
        met[kind] = (met[kind] ?? 0) + 1;
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(Object.keys(met)).toEqual(expect.arrayContaining(["added", "applied", "stage", "not lost"]));
    expect(met.stage).toBeGreaterThan(500);
  });
});

describe("on both pages, whatever the histories hold", () => {
  const isOpen = ({ statusId }: Application) => findStatus(settings, statusId)?.group === "open";
  const onOwnDays = (job: Application): Application => {
    const { moves, undated } = movesInOrder(job, stageRules(settings));
    return { ...job, activity: [...moves.map(({ from, to }, i): ActivityEntry => ({ at: `2026-12-${String(i + 1).padStart(2, "0")}T15:00:00.000Z`, type: "status", from, to })), ...undated] };
  };
  const closed = (job: Application) => applyStatusChange(job, findStatus(settings, "withdrawn")!, "2026-12-31T15:00:00.000Z");
  /** The jobs in the boxes of a stage. */
  const inBoxes = (apps: Application[], id: string, set: Settings) => new Set(flowOf(apps, set, "all")!.boxes.filter(({ stage }) => stage === id).flatMap((b) => b.apps));
  /** The jobs that the dashboard counts at a stage, without the number that is stored with them too. */
  const counted = (apps: Application[], id: string, set: Settings) => apps.filter(gotTo(findStatus(set, id)!, set));
  const withoutRank = (job: Application): Application => ({ ...job, maxStageRank: 0 });
  const add = (to: Record<string, number>, why: string) => { to[why] = (to[why] ?? 0) + 1; };

  it("a stage that every job goes through holds those that the dashboard counts there, but for the ones that are known to be no further", () => {
    const why: Record<string, number> = {}, wrong: string[] = [];
    for (let seed = 1; seed <= 1_500; seed += 1) {
      const { every: id, set } = pairs[seed % pairs.length], apps = roughJobs(seed, 1 + (seed % 12)), rank = findStatus(set, id)!.stageRank;
      const has = (job: Application) => inBoxes([job], id, set).has(job), there = inBoxes(apps, id, set), got = counted(apps, id, set);
      wrong.push(...[...there].filter((job) => !got.includes(job)).map(() => `seed ${seed}: more at ${id} than got there`));
      for (const job of got) {
        const bare = withoutRank(job);
        if (there.has(job)) add(why, "there");
        else if (highestRank(bare, stageRules(set)) < rank) add(why, "only a stored rank says so");
        else if (!reachedApplied(job, set)) add(why, "taken back before it was applied to");
        else if (findStatus(set, job.statusId)?.group !== "won" && stagesOf(job, stageRules(set)).some(({ group }) => group === "won")) add(why, "was won, and is not any more");
        else if (!isOpen(job) && has(onOwnDays(bare))) add(why, "only a slip took it further");
        else if (isOpen(job) && has(closed(bare))) add(why, "went back, and is open");
        else if (isOpen(job) && has(closed(onOwnDays(bare)))) add(why, "open, and only a slip took it further");
        else wrong.push(`seed ${seed}: ${job.id} is not at ${id}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    // Each of these is met, or the lists would say little.
    expect(Object.keys(why).sort()).toEqual(["only a slip took it further", "only a stored rank says so", "open, and only a slip took it further", "taken back before it was applied to", "there", "was won, and is not any more", "went back, and is open"]);
    expect(why.there).toBeGreaterThan(2_000);
  });
  it("a stage that only some go through has the same jobs in both, but for open ones that went back or that a stored rank took there, and those never applied to", () => {
    const why: Record<string, number> = {}, wrong: string[] = [];
    for (let seed = 1; seed <= 1_500; seed += 1) {
      const { some: id, set } = pairs[seed % pairs.length], apps = roughJobs(seed, 1 + (seed % 12)), there = inBoxes(apps, id, set), got = counted(apps, id, set);
      wrong.push(...[...there].filter((job) => !got.includes(job)).map(() => `seed ${seed}: more at ${id} in the flow`));
      for (const job of got) {
        if (there.has(job)) add(why, "there");
        else if (!reachedApplied(job, set)) add(why, "taken back before it was applied to");
        else if (isOpen(job) && counted([withoutRank(job)], id, set).length === 0) add(why, "open, and a stored rank says so");
        else if (isOpen(job) && inBoxes([closed(withoutRank(job))], id, set).size === 1) add(why, "went back, and is open");
        else wrong.push(`seed ${seed}: ${job.id} is not at ${id}`);
      }
      wrong.push(...apps.filter((job) => wasReallyAt(job, id) && !got.includes(job)).map((job) => `seed ${seed}: ${job.id} was at ${id} and does not count`));
      wrong.push(...got.filter((job) => !wasReallyAt(job, id) && counted([withoutRank(job)], id, set).length > 0).map((job) => `seed ${seed}: ${job.id} was not at ${id} and counts`));
      wrong.push(...apps.filter((job) => isOpen(job) && got.includes(job) !== counted([closed(job)], id, set).length > 0).map((job) => `seed ${seed}: closing ${job.id} changes whether it counts at ${id}`));
      if (apps.some((job) => job.statusId === id && !got.includes(job))) wrong.push(`seed ${seed}: one that is at ${id} does not count`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(Object.keys(why).sort()).toEqual(["open, and a stored rank says so", "taken back before it was applied to", "there", "went back, and is open"]);
    expect(why.there).toBeGreaterThan(1_000);
  });
});

it("has one box for each stage, in the order of the board, where no move goes back", () => {
  // These numbers are from the flow that knew no other box.
  expect(flow(roughJobs(4, 120, true))).toEqual({
    boxes: [
      "Added 120", "Applied 100", "Accepted 22, 22 here", "Negotiating 36, 16 here", "Offer 14, 5 here", "Final round 20, 2 here", "Interviewing 19, 7 here", "Online assessment 22, 1 here", "Screening 12, 2 here",
      "Not applied yet 12, 12 here", "Waiting for a reply 4, 4 here", "Rejected 20, 20 here", "Withdrawn 10, 10 here", "Ghosted 19, 19 here",
    ],
    bands: [
      "Added > Applied 100", "Added > Not applied yet 12", "Added > Rejected 1", "Added > Withdrawn 3", "Added > Ghosted 4",
      "Applied > Accepted 7", "Applied > Negotiating 16", "Applied > Offer 9", "Applied > Final round 12", "Applied > Interviewing 14", "Applied > Online assessment 21", "Applied > Screening 12",
      "Applied > Waiting for a reply 4", "Applied > Rejected 3", "Applied > Withdrawn 2",
      "Negotiating > Accepted 5", "Negotiating > Rejected 7", "Negotiating > Withdrawn 1", "Negotiating > Ghosted 7",
      "Offer > Accepted 3", "Offer > Negotiating 4", "Offer > Rejected 2",
      "Final round > Accepted 2", "Final round > Negotiating 6", "Final round > Rejected 4", "Final round > Withdrawn 2", "Final round > Ghosted 4",
      "Interviewing > Accepted 2", "Interviewing > Negotiating 4", "Interviewing > Offer 2", "Interviewing > Final round 1", "Interviewing > Rejected 1", "Interviewing > Ghosted 2",
      "Online assessment > Accepted 2", "Online assessment > Negotiating 5", "Online assessment > Offer 2", "Online assessment > Final round 5", "Online assessment > Interviewing 3", "Online assessment > Withdrawn 2", "Online assessment > Ghosted 2",
      "Screening > Accepted 1", "Screening > Negotiating 1", "Screening > Offer 1", "Screening > Final round 2", "Screening > Interviewing 2", "Screening > Online assessment 1", "Screening > Rejected 2",
    ],
  });
});
