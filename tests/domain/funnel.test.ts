import { describe, it, expect } from "vitest";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication } from "../../src/domain/factories";
import { funnel, funnelBy, openStages, screenRate } from "../../src/domain/funnel";
import { stagePlaces } from "../../src/domain/pickLists";
import type { StatusEntry } from "../../src/domain/types";

const NOW = "2026-09-14T00:00:00.000Z";
const settings = defaultSettings("America/Toronto", NOW);
const app = (id: string, statusId: string, maxStageRank: number, extra: Partial<Parameters<typeof buildApplication>[0]> = {}) =>
  buildApplication({ companyId: "co_1", title: id, countryId: "CA", channelId: "linkedin", statusId, maxStageRank, ...extra }, id, NOW);

/** The default stages with these ranks, as typed in Settings. */
const typed = (ranks: Record<string, number>) =>
  ({ ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => ({ ...s, stageRank: ranks[s.id] ?? s.stageRank })) } });

describe("funnel", () => {
  it("lists open stages in rank order and never won or lost ones", () => {
    const stages = openStages(settings);
    expect(stages.map((s) => s.id)).toEqual(["saved", "preparing", "applied", "screening", "oa", "interviewing", "final", "offer", "negotiating"]);
  });

  it("puts stages whose ranks are texts, or are missing, in the order that Settings offers", () => {
    const statuses = [1, "soon", "2", undefined].map((stageRank, i) => ({ id: `s${i}`, label: `Stage ${i}`, group: "open", stageRank }) as StatusEntry);
    const stages = openStages({ pickLists: { ...settings.pickLists, statuses } }).map((s) => s.id);
    expect(stages).toEqual(["s1", "s3", "s0", "s2"]);
    expect(stages.map((id) => `after:${id}`)).toEqual(stagePlaces(statuses).map((place) => place.value).filter((value) => value.startsWith("after:")));
  });

  it("counts a stage without a rank, or with one that is no number, as rank 0, and one that is a text as its number", () => {
    const statuses = [1, "soon", "2", undefined, 10].map((stageRank, i) => ({ id: `s${i}`, label: `Stage ${i}`, group: "open", stageRank }) as StatusEntry);
    const stages = openStages({ pickLists: { ...settings.pickLists, statuses } });
    // Each left a stage that counts as 0 for one that is gone, so that the stored rank says how far it got.
    const activity = [{ at: NOW, type: "status" as const, from: "s1", to: "closed" }];
    const apps = [0, 1, "2", 10, "soon", undefined].map((rank, i) => app(`a${i}`, "closed", rank as number, { activity }));
    const f = funnel(apps, stages, { ...settings, pickLists: { ...settings.pickLists, statuses } });
    expect(f.map((s) => [s.id, s.stageRank, s.reached])).toEqual([["s1", 0, 6], ["s3", 0, 6], ["s0", 1, 3], ["s2", 2, 2], ["s4", 10, 1]]);
    expect(f.map((s) => s.conversion)).toEqual([null, 1, 1 / 2, 2 / 3, 1 / 2]);
  });

  it("counts every application that reached a stage, including ones lost later, with stage-to-stage conversion", () => {
    const apps = [app("a", "applied", 3), app("b", "screening", 4), app("c", "rejected", 4), app("d", "saved", 1)];
    const f = funnel(apps, openStages(settings), settings);
    const by = Object.fromEntries(f.map((s) => [s.id, s]));
    expect(by.saved.reached).toBe(4);
    expect(by.applied.reached).toBe(3);
    expect(by.screening.reached).toBe(2);
    expect(by.oa.reached).toBe(0);
    expect(by.saved.conversion).toBeNull();
    expect(by.applied.conversion).toBeCloseTo(3 / 3);
    expect(by.screening.conversion).toBeCloseTo(2 / 3);
    expect(by.oa.conversion).toBeCloseTo(0);
    expect(by.interviewing.conversion).toBeNull(); // nothing reached the previous stage
  });

  it("counts by the ranks as they are now, like the screen-rate, and never by the rank of a lost stage", () => {
    // As the first version stored them: a lost stage of one's own kept the rank 10 that Add gave it, and its jobs got that too.
    const own = { ...settings, pickLists: { ...settings.pickLists, statuses: [...settings.pickLists.statuses, { id: "no-answer", label: "No answer", group: "lost" as const, stageRank: 10 }] } };
    const moves = (...ids: string[]) => ({ activity: ids.slice(1).map((to, i) => ({ at: NOW, type: "status" as const, from: ids[i], to })) });
    const apps = [
      app("a", "screening", 4, moves("applied", "screening")),
      ...Array.from({ length: 7 }, (_, i) => app(`b${i}`, "no-answer", 10, moves("applied", "no-answer"))),
      app("c", "applied", 3), app("d", "applied", 3),
    ];
    const reached = (list: typeof apps) => funnel(list, openStages(own), own).slice(2).map((s) => s.reached);
    expect(reached(apps)).toEqual([10, 1, 0, 0, 0, 0, 0]);
    expect(screenRate(apps, own)).toEqual({ reached: 1, rate: 0.1 });
    // Without a stored rank, the stage it is at and its moves say it.
    const bare = apps.map(({ maxStageRank: _rank, ...a }) => a as typeof apps[number]);
    expect(reached(bare)).toEqual([10, 1, 0, 0, 0, 0, 0]);
    expect(funnelBy(bare, openStages(own), "channel", own).get("linkedin")?.[3]).toMatchObject({ id: "screening", reached: 1, conversion: 0.1 });
  });

  it("counts a job that got nowhere at no stage, also at none with the rank 0 or below", () => {
    const ranks = { saved: -3, preparing: -1, applied: 0, screening: 1 }, low = typed(ranks);
    const nowhere = ["a", "b", "c"].map((id) => app(id, "rejected", 0));
    const reached = (...more: typeof nowhere) => funnel([...nowhere, ...more], openStages(low), low).slice(0, 5).map((s) => s.reached);
    expect(reached()).toEqual([0, 0, 0, 0, 0]);
    // One job at each of the four, with the rank of its stage stored or the 0 of a new record.
    for (const stored of [(rank: number) => rank, () => 0]) expect(reached(...Object.entries(ranks).map(([id, rank]) => app(id, id, stored(rank))))).toEqual([4, 3, 2, 1, 0]);
    // One that was rejected at Preparing.
    expect(reached(app("d", "rejected", 0, { activity: [{ at: NOW, type: "status", from: "preparing", to: "rejected" }] }))).toEqual([1, 1, 0, 0, 0]);
  });

  it("counts a closed job with an applied date as applied to, though it went from Saved straight to Rejected", () => {
    const made = (count: number, ...rest: [string, number, Parameters<typeof app>[3]?]) => Array.from({ length: count }, (_, i) => app(`${rest[0]}${i}`, ...rest));
    const activity = [{ at: NOW, type: "status" as const, from: "saved", to: "rejected" }];
    const got = (appliedAt: string) => {
      const apps = [...made(10, "applied", 3), ...made(3, "screening", 4), ...made(12, "rejected", 1, { activity, appliedAt })];
      return [...funnel(apps, openStages(settings), settings).slice(2, 4).map((s) => [s.id, s.reached, s.conversion]), screenRate(apps, settings)];
    };
    expect(got("2026-09-01")).toEqual([["applied", 25, 1], ["screening", 3, 0.12], { reached: 3, rate: 0.12 }]);
    // Nobody can read this one, so nothing says that they were sent.
    expect(got("09/01/2026")).toEqual([["applied", 13, 1], ["screening", 3, 3 / 13], { reached: 3, rate: 0.12 }]);
  });

  it("groups by channel or by resume version", () => {
    const apps = [app("a", "screening", 4), app("b", "applied", 3, { channelId: "referral", resumeAssetId: "as_1" }), app("c", "screening", 4, { resumeAssetId: "as_1" })];
    const byChannel = funnelBy(apps, openStages(settings), "channel", settings);
    expect([...byChannel.keys()].sort()).toEqual(["linkedin", "referral"]);
    expect(byChannel.get("linkedin")!.find((s) => s.id === "screening")!.reached).toBe(2);
    const byResume = funnelBy(apps, openStages(settings), "resume", settings);
    expect([...byResume.keys()].sort()).toEqual(["", "as_1"]);
    expect(byResume.get("as_1")!.find((s) => s.id === "applied")!.reached).toBe(2);
  });

  it("computes the screen-rate as the share that reached Screening, or null without a screening stage or applications", () => {
    const without = { ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.filter((s) => s.id !== "screening") } };
    expect(screenRate([app("a", "screening", 4), app("b", "applied", 3)], settings)).toEqual({ reached: 1, rate: 0.5 });
    expect([screenRate([], settings), screenRate([app("a", "screening", 4)], without)]).toEqual([null, null]);
  });

  it("counts each job at the stages it was at, whatever was stored before two of them changed places", () => {
    const other = typed({ oa: 4, screening: 5 }), moves = (...ids: string[]) => ({ activity: ids.slice(1).map((to, i) => ({ at: NOW, type: "status" as const, from: ids[i], to })) });
    // The 5 was the rank of Online assessment, and is the one of Screening now.
    const apps = [app("a", "rejected", 5, moves("saved", "applied", "oa", "rejected")), app("b", "oa", 5), app("c", "applied", 3), app("d", "rejected", 5)];
    expect(funnel(apps, openStages(other), other).slice(2, 6).map((s) => [s.id, s.reached])).toEqual([["applied", 4], ["oa", 3], ["screening", 1], ["interviewing", 0]]);
    expect(screenRate(apps, other)).toEqual({ reached: 1, rate: 0.25 });
  });

  it("asks how far a job got once for each job as it is, however often the page is drawn", () => {
    // Halved, a stored rank can be higher than any stage that a job names, so its moves are looked at too.
    const half = typed(Object.fromEntries(settings.pickLists.statuses.map((s) => [s.id, s.stageRank / 2])));
    let asked = 0;
    /** The job, and it counts how often somebody looks at its stored rank. */
    const counted = (job: ReturnType<typeof app>) => Object.defineProperty({ ...job }, "maxStageRank", { enumerable: true, get: () => { asked++; return job.maxStageRank; } });
    const asks = (work: () => unknown) => { asked = 0; return [work(), asked]; };
    const jobs = Array.from({ length: 300 }, (_, i) => counted(app(`a${i}`, i % 3 ? "screening" : "applied", 4, { channelId: i % 2 ? "linkedin" : "referral" })));
    const all = (list = jobs, by = half) => [funnel(list, openStages(by), by), [...funnelBy(list, openStages(by), "channel", by)], screenRate(list, by)];
    const [shown, first] = asks(all);
    expect([(shown as ReturnType<typeof all>)[2], first]).toEqual([{ reached: 200, rate: 2 / 3 }, 300]);
    expect(asks(all)).toEqual([shown, 0]);
    const changed = jobs.map((job, i) => (i === 7 ? counted(app("a7", "saved", 1)) : job));
    expect(asks(() => all(changed)[2])).toEqual([{ reached: 199, rate: 199 / 300 }, 1]);
    // Other stages can change every answer.
    expect(asks(() => all(jobs, { ...half })[2])).toEqual([{ reached: 200, rate: 2 / 3 }, 300]);
  });

  it("counts no stage that a job never got to, also when it was closed on a day alone and opened again on that morning", () => {
    // The stages from 0 on, as typed in Settings after the 4 of Screening was stored. That is the rank of the test now.
    const from0 = { ...typed(Object.fromEntries(settings.pickLists.statuses.map((s) => [s.id, s.stageRank - 1]))), homeTz: "Asia/Seoul" };
    const activity = [["2026-12-10T03:00:00.000Z", "saved", "applied"], ["2026-12-15T03:00:00.000Z", "applied", "screening"], ["2026-12-25T12:00:00.000Z", "screening", "rejected"], ["2026-12-25T01:00:00.000Z", "rejected", "screening"]]
      .map(([at, from, to]) => ({ at, type: "status" as const, from, to }));
    expect(funnel([app("a", "screening", 4, { activity })], openStages(from0), from0).slice(2, 5).map((s) => [s.id, s.reached])).toEqual([["applied", 1], ["screening", 1], ["oa", 0]]);
  });

  it("goes by the home zone, by which the order of the moves can be another one", () => {
    // Rejected on December 20, a day alone: in Toronto that day begins only after the test of the evening before.
    const activity = [["2026-12-10T15:00:00.000Z", "saved", "applied"], ["2026-12-20T03:00:00.000Z", "applied", "oa"], ["2026-12-20", "oa", "rejected"]].map(([at, from, to]) => ({ at, type: "status" as const, from, to }));
    const from0 = typed(Object.fromEntries(settings.pickLists.statuses.map((s) => [s.id, s.stageRank - 1]))), one = app("a", "rejected", 5, { activity: [activity[2], activity[1], activity[0]] });
    const reached = (homeTz: string) => funnel([one], openStages(from0), { ...from0, homeTz }).slice(2, 6).map((s) => [s.id, s.reached]);
    expect(reached("America/Toronto")).toEqual([["applied", 1], ["screening", 1], ["oa", 1], ["interviewing", 0]]);
    expect(reached("UTC")).toEqual([["applied", 1], ["screening", 1], ["oa", 1], ["interviewing", 1]]);
    // @ts-expect-error: so nobody can leave it out.
    funnel([one], [], { pickLists: from0.pickLists });
    // @ts-expect-error: here neither.
    funnelBy([one], [], "channel", { pickLists: from0.pickLists });
  });

  it("counts no job that got nowhere for the screen-rate, also when Screening has the rank 0", () => {
    expect(screenRate([app("a", "rejected", 0), app("b", "screening", 0)], typed({ screening: 0 }))).toEqual({ reached: 1, rate: 0.5 });
  });

  it("counts for the screen-rate how far each application got by the ranks as they are now", () => {
    const apart = { ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => ({ ...s, stageRank: s.stageRank * 10 })) } };
    const activity = [{ at: NOW, type: "status" as const, from: "screening", to: "rejected" }];
    expect(screenRate([app("a", "rejected", 4, { activity }), app("b", "applied", 3), app("c", "rejected", 0, { activity }), app("d", "saved", 1)], apart)).toEqual({ reached: 2, rate: 0.5 });
  });
});
