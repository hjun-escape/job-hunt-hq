import { describe, it, expect } from "vitest";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication } from "../../src/domain/factories";
import { gotTo, openStages, screenRate } from "../../src/domain/funnel";
import { stagePlaces } from "../../src/domain/pickLists";
import { splitBy, stageCounts } from "../../src/domain/stageCounts";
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

  it("never counts by the rank of a lost stage for the screen-rate", () => {
    // As the first version stored them: a lost stage of one's own kept the rank 10 that Add gave it, and its jobs got that too.
    const own = { ...settings, pickLists: { ...settings.pickLists, statuses: [...settings.pickLists.statuses, { id: "no-answer", label: "No answer", group: "lost" as const, stageRank: 10 }] } };
    const moves = (...ids: string[]) => ({ activity: ids.slice(1).map((to, i) => ({ at: NOW, type: "status" as const, from: ids[i], to })) });
    const apps = [
      app("a", "screening", 4, moves("applied", "screening")),
      ...Array.from({ length: 7 }, (_, i) => app(`b${i}`, "no-answer", 10, moves("applied", "no-answer"))),
      app("c", "applied", 3), app("d", "applied", 3),
    ];
    expect(screenRate(apps, own)).toEqual({ reached: 1, rate: 0.1 });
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
    expect(stageCounts(apps, openStages(other), other).slice(2, 6).map((s) => [s.id, s.got])).toEqual([["applied", 4], ["oa", 3], ["screening", 1], ["interviewing", 0]]);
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
    const all = (list = jobs, by = half) => [stageCounts(list, openStages(by), by), splitBy(list, by, "channel", {}), screenRate(list, by)];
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
    expect(stageCounts([app("a", "screening", 4, { activity })], openStages(from0), from0).slice(2, 5).map((s) => [s.id, s.got])).toEqual([["applied", 1], ["screening", 1], ["oa", 0]]);
  });

  it("goes by the home zone, by which the order of the moves can be another one", () => {
    // Rejected on December 20, a day alone: in Toronto that day begins only after the test of the evening before.
    const activity = [["2026-12-10T15:00:00.000Z", "saved", "applied"], ["2026-12-20T03:00:00.000Z", "applied", "oa"], ["2026-12-20", "oa", "rejected"]].map(([at, from, to]) => ({ at, type: "status" as const, from, to }));
    const from0 = typed(Object.fromEntries(settings.pickLists.statuses.map((s) => [s.id, s.stageRank - 1]))), one = app("a", "rejected", 5, { activity: [activity[2], activity[1], activity[0]] });
    const reached = (homeTz: string) => stageCounts([one], openStages(from0), { ...from0, homeTz }).slice(2, 6).map((s) => [s.id, s.got]);
    expect(reached("America/Toronto")).toEqual([["applied", 1], ["screening", 1], ["oa", 1], ["interviewing", 0]]);
    expect(reached("UTC")).toEqual([["applied", 1], ["screening", 1], ["oa", 1], ["interviewing", 1]]);
    // @ts-expect-error: so nobody can leave it out.
    stageCounts([one], [], { pickLists: from0.pickLists });
    // @ts-expect-error: here neither.
    splitBy([one], { pickLists: from0.pickLists }, "channel", {});
  });

  it("counts for the screen-rate as at every stage: only those that were at Screening, where only some go through it", () => {
    const moves = (...ids: string[]) => ({ activity: ids.slice(1).map((to, i) => ({ at: `2026-09-0${i + 1}T15:00:00.000Z`, type: "status" as const, from: ids[i], to })) });
    const apps = [app("a", "oa", 5, moves("applied", "oa")), app("b", "rejected", 4, moves("applied", "screening", "rejected")), app("c", "rejected", 4), app("d", "applied", 3)];
    const said = (through?: "every" | "some") => ({ ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => (s.id === "screening" ? { ...s, through } : s)) } });
    expect([said(), said("every"), said("some")].map((set) => screenRate(apps, set))).toEqual([{ reached: 3, rate: 0.75 }, { reached: 3, rate: 0.75 }, { reached: 2, rate: 0.5 }]);
    for (const set of [said(), said("some")]) {
      const stage = openStages(set).find((s) => s.id === "screening")!, there = apps.filter(gotTo(stage, set)).length;
      expect([screenRate(apps, set)?.reached, stageCounts(apps, [stage], set)[0].got, splitBy(apps, set, "channel", {})[0].stages[3].got]).toEqual([there, there, there]);
    }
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
