import { afterEach, describe, it, expect, vi } from "vitest";
import { changeOf, STAGE_FIELDS, STEP_FIELDS, takeBack } from "../../src/domain/changes";
import { finishStep, markApplied, markContacted } from "../../src/domain/quickActions";
import type { Application, Contact } from "../../src/domain/types";
import { app, appliedArchived, onDay, person, settings, stages, step, withoutApplied } from "./made";

/** 01:30 in UTC is still the evening of December 25 in Toronto. */
const NOW = "2026-12-26T01:30:00.000Z", LATER = "2026-12-26T01:31:00.000Z";
const sable = app("Sable Media", "preparing", { ...onDay("2026-12-25"), ...step("Tailor resume", "2026-12-17") });
const seen = { text: "Tailor resume", due: "2026-12-17" };
const applied = markApplied(sable, settings, NOW) as Application;
/** What Undo makes of the record as it is by then. */
const undo = <T extends object>(before: T, after: T, fields: readonly (keyof T)[], current = after) => takeBack(current, changeOf(before, after, [...fields]));

afterEach(() => { vi.restoreAllMocks(); });

it("Mark applied writes the stage, today at home, the highest stage and one entry, and leaves the step", () => {
  expect(applied).toEqual({ ...sable, statusId: "applied", appliedAt: "2026-12-25", maxStageRank: 3, updatedAt: NOW, activity: [{ at: NOW, type: "status", from: "preparing", to: "applied" }] });
  expect(markApplied({ ...sable, maxStageRank: 7 }, settings, NOW)?.maxStageRank).toBe(7);
  expect(markApplied({ ...sable, appliedAt: "12/20/2026" }, settings, NOW)?.activity[0].text).toBe('Applied date was "12/20/2026"');
  expect(markApplied({ ...sable, activity: undefined as never }, settings, NOW)?.activity).toHaveLength(1);
  expect(Object.keys(markApplied({ ...sable, appliedDayUnknown: true }, settings, NOW) ?? {})).not.toContain("appliedDayUnknown");
});
it("Mark applied does nothing to a job that is past Applied, dated or closed, nor without an Applied stage in use", () => {
  for (const extra of [{ statusId: "screening" }, { appliedAt: "2026-12-20" }, { statusId: "withdrawn" }]) expect(markApplied({ ...sable, ...extra }, settings, NOW)).toBeNull();
  for (const set of [withoutApplied, appliedArchived]) expect(markApplied(sable, set, NOW)).toBeNull();
});
it.each(["lost", "won"] as const)("Mark applied does nothing while the Applied stage counts as %s", (group) => {
  expect(markApplied(sable, stages((list) => list.map((s) => (s.id === "applied" ? { ...s, group } : s))), NOW)).toBeNull();
});
it.each([["Tailor resume", "2026-12-17", "Done: Tailor resume, due 2026-12-17"], ["", "2026-12-17", "Done: step due 2026-12-17"], ["Apply or skip", undefined, "Done: Apply or skip"], ["Call back", "next week", "Done: Call back, due next week"]])
  ("Done clears %j due %s with its waiting mark, and notes both", (text, due, note) => {
    const { nextAction, nextActionDue, nextActionWaiting, activity } = finishStep(app("Sable Media", "preparing", step(text, due, true)), { text, due: due ?? "" }, NOW) as Application;
    expect([nextAction, nextActionDue, nextActionWaiting, activity]).toEqual([undefined, undefined, undefined, [{ at: NOW, type: "note", text: note }]]);
  });
it("Done takes the step off a job that was closed in the meantime", () => {
  const { statusId, nextAction, activity } = finishStep({ ...sable, statusId: "withdrawn" }, seen, NOW) as Application;
  expect([statusId, nextAction, activity.map((e) => e.text)]).toEqual(["withdrawn", undefined, ["Done: Tailor resume, due 2026-12-17"]]);
});
it("Done and Contacted do nothing when the record is no longer the one that was shown", () => {
  expect([finishStep({ ...sable, nextAction: "Call back" }, seen, NOW), finishStep(app("Sable Media", "preparing"), seen, NOW)]).toEqual([null, null]);
  const noor = person("Noor Haddad", "2026-11-22");
  expect(markContacted(noor, "2026-11-22", settings, NOW)).toEqual({ ...noor, lastContactedAt: "2026-12-25", updatedAt: NOW });
  expect(markContacted({ ...noor, lastContactedAt: "2026-12-24" }, "2026-11-22", settings, NOW)).toBeNull();
});
it("Done does nothing without a step, nor when only the date is another one", () => {
  for (const nextActionDue of ["2026-12-30", undefined]) expect(finishStep({ ...sable, nextActionDue }, seen, NOW)).toBeNull();
  for (const extra of [{}, step(" "), step(undefined, undefined, true)]) expect(finishStep(app("Sable Media", "preparing", extra), { text: "", due: "" }, NOW)).toBeNull();
});
it("takes the day where the browser is when the home zone does not exist", () => {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) { return { ...real.call(this), timeZone: "America/Toronto" }; });
  const odd = { ...settings, homeTz: "KST" };
  expect([markApplied(sable, odd, NOW)?.appliedAt, markContacted(person("Noor Haddad"), "", odd, NOW)?.lastContactedAt]).toEqual(["2026-12-25", "2026-12-25"]);
});
describe("Undo", () => {
  it("takes back all that a button wrote, also marks, a value of the wrong kind and an empty date", () => {
    for (const extra of [{}, { appliedDayUnknown: true }, { closedReasonId: "no-reply" }, { appliedAt: "12/20/2026" }, { maxStageRank: "3rd" }] as Partial<Application>[]) {
      const before = { ...sable, ...extra }, after = markApplied(before, settings, NOW) as Application;
      expect(undo(before, after, STAGE_FIELDS)).toEqual({ next: { ...before, updatedAt: NOW }, kept: [] });
    }
    const waiting = { ...sable, nextActionWaiting: true }, done = finishStep(waiting, seen, NOW) as Application;
    expect(undo(waiting, done, STEP_FIELDS)).toEqual({ next: { ...waiting, updatedAt: NOW }, kept: [] });
    for (const before of [person("Noor Haddad", "2026-11-22"), person("Noor Haddad")]) {
      const after = markContacted(before, before.lastContactedAt ?? "", settings, NOW) as Contact;
      expect(undo(before, after, ["lastContactedAt"])).toEqual({ next: { ...before, updatedAt: NOW }, kept: [] });
    }
  });
  it("names what was changed again, and then takes back nothing at all", () => {
    const done = finishStep(sable, seen, NOW) as Application, noor = person("Noor Haddad", "2026-11-22"), called = markContacted(noor, "2026-11-22", settings, NOW) as Contact;
    for (const [mine, change] of [
      [{ ...applied, statusId: "screening" }, changeOf(sable, applied, [...STAGE_FIELDS])], [{ ...applied, appliedAt: "2026-12-24" }, changeOf(sable, applied, [...STAGE_FIELDS])],
      [{ ...done, nextAction: "Call back" }, changeOf(sable, done, [...STEP_FIELDS])], [{ ...called, lastContactedAt: "2026-12-27" }, changeOf(noor, called, ["lastContactedAt"])],
    ] as const) expect(takeBack<object>(mine, change)).toEqual({ next: mine, kept: Object.keys(change.fields) });
  });
  it("keeps the second of two actions when the first is taken back, and the other way round", () => {
    const both = finishStep(applied, seen, LATER) as Application;
    const { next } = undo(sable, applied, STAGE_FIELDS, both);
    expect([next.statusId, next.nextAction, next.activity.map((e) => e.text)]).toEqual(["preparing", undefined, ["Done: Tailor resume, due 2026-12-17"]]);
    expect(undo(applied, both, STEP_FIELDS)).toEqual({ next: { ...applied, updatedAt: LATER }, kept: [] });
  });
});
