import { describe, it, expect } from "vitest";
import { todayIso } from "../../src/domain/dates";
import { tasksOf, type TaskList } from "../../src/domain/tasks";
import { dayPlan, keepToday, lateNote, leadWords } from "../../src/domain/today";
import { interviewsAhead } from "../../src/domain/upcoming";
import type { Application, Interview } from "../../src/domain/types";
import { app, at, atTime, now, onDay, records, round, settings, step, TZ } from "./made";

/** The plan of a day, with the companies of each list and the large task in words. */
function plan(applications: Application[], interviews: Interview[] = [], keepLead?: string | null, when = now) {
  const all = records(applications, interviews);
  const tasks = tasksOf(all, settings, when), ahead = interviewsAhead(all, settings, when);
  const p = dayPlan(tasks, ahead, when, { keepLead });
  const names = (list: TaskList) => p[list].map(({ job }) => job.company);
  return {
    tasks, ahead, p, today: names("today"), late: names("late"), passed: names("passed"), next: names("next"), later: names("later"), undated: names("undated"),
    lead: p.lead && [p.lead.job.company, leadWords(p.lead, todayIso(TZ, when))],
  };
}
const x = (name: string, due?: string, status = "saved") => app(name, status, step("x", due));

it("puts today's deadlines first, the first to close on top, then steps by stage, and closed ones last", () => {
  const { today, p } = plan([x("Early", "2026-12-25"), x("Final", "2026-12-25", "final"), app("Midnight", "saved", onDay("2026-12-25")), app("Two", "saved", atTime("2026-12-25T14:00")), app("Closed", "preparing", atTime("2026-12-25T08:00"))]);
  expect([today, p.nothingDue, p.lead]).toEqual([["Two", "Midnight", "Final", "Early", "Closed"], false, null]);
});
describe("the one thing to do when nothing is due", () => {
  const late = [x("Saved", "2026-12-01"), x("Final", "2026-12-17", "final"), x("Longer", "2026-12-10", "final")];
  it("is the first late step: furthest stage, then the longest late", () => { expect(plan(late)).toMatchObject({ lead: ["Longer", "15 days late"], late: ["Final", "Saved"] }); });
  it("is else the next dated task, however far away, and leaves its own list", () => {
    expect(plan([x("a", "2026-12-27"), x("b", "2026-12-28")])).toMatchObject({ lead: ["a", "Next, Sun, Dec 27"], next: ["b"] });
    expect([plan([x("a", "2026-12-26")]).lead, plan([x("a", "2027-02-01")]).lead]).toEqual([["a", "Next, tomorrow"], ["a", "Next, Mon, Feb 1"]]);
  });
  it("is a late step before one that is due tomorrow, however far that job got", () => {
    expect(plan([x("Soon", "2026-12-26", "final"), x("Late", "2026-12-24")])).toMatchObject({ lead: ["Late", "1 day late"], next: ["Soon"], late: [] });
  });
  it("is before a late step the deadline of a job that is not applied, where that closes within 24 hours, the first to close", () => {
    const late = x("Late", "2026-12-20", "final"), closes = (company: string, local: string, status = "saved") => app(company, status, atTime(local));
    const lead = (...apps: Application[]) => plan([late, ...apps]).lead?.[0];
    expect([lead(closes("Soon", "2026-12-26T09:00")), lead(closes("Soon", "2026-12-26T09:01")), lead(closes("Sooner", "2026-12-26T03:01"), closes("Soon", "2026-12-26T08:00"))]).toEqual(["Soon", "Late", "Sooner"]);
    // What is left for a job past Applied, and a step, can wait for a day.
    expect([lead(closes("Test", "2026-12-26T08:00", "oa")), lead(x("Step", "2026-12-26"))]).toEqual(["Late", "Late"]);
    expect(plan([late, closes("Soon", "2026-12-26T08:00")])).toMatchObject({ lead: ["Soon", "Next, tomorrow"], next: [], late: ["Late"] });
    // One at midnight is today's, and then nothing is large.
    expect(plan([late, closes("Tonight", "2026-12-26T00:00"), closes("Soon", "2026-12-26T08:00")])).toMatchObject({ lead: null, today: ["Tonight"], next: ["Soon"] });
    expect(plan([late, closes("Soon", "2026-12-26T08:00")], [], "Late:step").lead).toEqual(["Late", "5 days late"]); // chosen before
  });
  it("takes no other task of its job out of the lists", () => {
    expect(plan([app("Ada", "saved", { ...step("x", "2026-12-20"), ...onDay("2026-12-27") })])).toMatchObject({ lead: ["Ada", "5 days late"], late: [], next: ["Ada"] });
    expect(plan([app("Ada", "saved", { ...step("x", "2027-01-02"), ...onDay("2026-12-27") })])).toMatchObject({ lead: ["Ada", "Next, Sun, Dec 27"], next: [], later: ["Ada"] });
  });
  it("is taken from what comes after day 6 only when nothing is due before, and leaves that list too", () => {
    expect(plan([x("c", "2027-01-02"), x("b", "2027-01-01"), x("a", "2026-12-31")])).toMatchObject({ lead: ["a", "Next, Thu, Dec 31"], next: [], later: ["b", "c"] });
    expect(plan([x("c", "2027-01-02"), x("b", "2027-01-01")])).toMatchObject({ lead: ["b", "Next, Fri, Jan 1"], later: ["c"] });
  });
  it("is the first by date, whatever the names say, and so are the lists it is taken from", () => {
    const next = [x("b", "2026-12-28"), x("a", "2026-12-30"), x("c", "2026-12-26")], later = [x("b", "2027-01-05"), x("a", "2027-01-07"), x("c", "2027-01-03")];
    expect(plan(next)).toMatchObject({ lead: ["c", "Next, tomorrow"], next: ["b", "a"] });
    expect(plan(later)).toMatchObject({ lead: ["c", "Next, Sun, Jan 3"], later: ["b", "a"] });
    expect([plan(next, [], null).next, plan(later, [], null).later]).toEqual([["c", "b", "a"], ["c", "b", "a"]]);
  });
  it("can be a deadline, also the one of a test to hand in", () => {
    expect([plan([app("a", "saved", onDay("2026-12-26"))]).lead, plan([app("a", "oa", onDay("2026-12-28"))]).lead]).toEqual([["a", "Next, tomorrow"], ["a", "Next, Mon, Dec 28"]]);
  });
  it("is a deadline at midnight by its last day, and is none on that day", () => {
    const seen = (when: string) => { const { lead, today, p } = plan([app("a", "saved", atTime("2026-12-26T00:00"))], [], undefined, at(when)); return [lead, today, p.nothingDue]; };
    expect(["2026-12-20T09:00", "2026-12-24T09:00", "2026-12-25T09:00"].map(seen)).toEqual([[["a", "Next, Fri, Dec 25"], [], true], [["a", "Next, tomorrow"], [], true], [null, ["a"], false]]);
  });
  it("is not taken while an interview today is not over, and stays the same while a row is held", () => {
    expect(plan(late, [round("Final", "2026-12-25T08:30")])).toMatchObject({ lead: null, late: ["Longer", "Final", "Saved"] });
    expect(plan(late, [], null)).toMatchObject({ lead: null, p: { nothingDue: true } });
    expect(plan(late, [], "Final:step")).toMatchObject({ lead: ["Final", "8 days late"], late: ["Longer", "Saved"] });
  });
  it("comes also when today's deadlines have all closed, and is never a passed deadline or a step with no date", () => {
    expect(plan([...late, app("Closed", "saved", atTime("2026-12-25T08:00"))])).toMatchObject({ today: ["Closed"], lead: ["Longer", "15 days late"] });
    expect(plan([app("a", "saved", onDay("2026-12-20")), x("b")])).toMatchObject({ lead: null, passed: ["a"], undated: ["b"] });
  });
  it("is none on an empty day", () => {
    expect(plan([]).p).toEqual({ today: [], late: [], passed: [], next: [], later: [], undated: [], interviews: [], nothingDue: true, lead: null, alsoPassed: false });
  });
});
describe("a large task that is kept while an Undo shows", () => {
  const ada = x("Ada", "2026-12-17");
  it("stays when something has become due meanwhile", () => {
    expect(plan([ada, x("Ben", "2026-12-25")], [], "Ada:step")).toMatchObject({ lead: ["Ada", "8 days late"], late: [], today: ["Ben"], p: { nothingDue: false } });
    expect(plan([ada], [round("Ada", "2026-12-25T14:00")], "Ada:step")).toMatchObject({ lead: ["Ada", "8 days late"], late: [], p: { nothingDue: false } });
  });
  it("has no other in its place once it is gone, not even the deadline of its job", () => {
    expect(plan([ada], [], "Ben:step")).toMatchObject({ lead: null, late: ["Ada"] });
    expect(plan([app("Ada", "saved", onDay("2026-12-27"))], [], "Ada:step")).toMatchObject({ lead: null, next: ["Ada"] });
  });
  it("stays also when it is not late, and not the first of its list", () => {
    expect(plan([x("Ada", "2026-12-28"), x("Ben", "2026-12-27")], [], "Ada:step")).toMatchObject({ lead: ["Ada", "Next, Mon, Dec 28"], next: ["Ben"] });
    expect(plan([x("Ada", "2027-01-05"), x("Ben", "2027-01-04")], [], "Ada:step")).toMatchObject({ lead: ["Ada", "Next, Tue, Jan 5"], later: ["Ben"] });
  });
  it("is a task of today like the others once its day has come, and never a deadline that is over", () => {
    expect(plan([x("Ada", "2026-12-26")], [], "Ada:step", at("2026-12-26T00:00"))).toMatchObject({ lead: null, today: ["Ada"], p: { nothingDue: false } });
    expect(plan([app("Ada", "saved", onDay("2026-12-20")), app("Ben", "saved", atTime("2026-12-25T08:00"))], [], "Ada:deadline")).toMatchObject({ lead: null, passed: ["Ada"], today: ["Ben"] });
    expect(plan([app("Ben", "saved", atTime("2026-12-25T08:00"))], [], "Ben:deadline")).toMatchObject({ lead: null, today: ["Ben"] });
  });
});
it("counts the interviews of today, also one that began before midnight, until each is over", () => {
  const rounds = [round("a", "2026-12-26T10:00"), round("a", "2026-12-25T14:00"), round("a", "2026-12-24T23:30")];
  const seen = (when: string) => { const { p } = plan([x("a", "2026-12-20")], rounds, undefined, at(when)); return [p.interviews.map(({ clock }) => clock), p.nothingDue, p.lead?.key]; };
  expect(["2026-12-25T00:15", "2026-12-25T14:59", "2026-12-25T15:00"].map(seen)).toEqual([[["23:30", "14:00"], false, undefined], [["14:00"], false, undefined], [[], true, "a:step"]]);
});
it("does not count a passed deadline again when its job is late, also when that job is the large one", () => {
  const both = app("Both", "saved", { ...step("x", "2026-12-17"), ...onDay("2026-12-19") });
  expect(plan([both, app("Only", "saved", onDay("2026-12-18")), app("Newer", "saved", onDay("2026-12-20"))])).toMatchObject({ lead: ["Both", "8 days late"], late: [], passed: ["Newer", "Only"], p: { alsoPassed: true } });
});
it("goes by the tasks from before a press for what is counted with a late job, so that finishing the step brings no line", () => {
  const all = records([app("Both", "saved", { ...step("x", "2026-12-17"), ...onDay("2026-12-19") }), app("Only", "saved", onDay("2026-12-18"))]);
  const atPress = tasksOf(all, settings, now), left = atPress.filter(({ key }) => key !== "Both:step");
  const seen = (p: ReturnType<typeof dayPlan>) => [p.passed.map(({ job }) => job.company), p.alsoPassed];
  expect([seen(dayPlan(atPress, [], now)), seen(dayPlan(left, [], now, { keepLead: null, atPress })), seen(dayPlan(left, [], now))]).toEqual([[["Only"], true], [["Only"], true], [["Both", "Only"], false]]);
});
describe("Today while its rows keep their place", () => {
  const apps = [app("Closes", "saved", onDay("2026-12-25")), x("Step", "2026-12-25"), app("Two", "saved", atTime("2026-12-25T14:00")), x("Lead", "2026-12-26"), x("Next", "2026-12-26"), x("Late", "2026-12-24")];
  /** The list of each task, with "over" for a deadline that counts as closed. */
  const lists = (when: string, stood: string[], lead: string | null = null) => {
    const all = records(apps), { tasks, brought } = keepToday(tasksOf(all, settings, at(when)), tasksOf(all, settings, now), new Set(stood), lead);
    return [tasks.map(({ job, list, over }) => [job.company, list, over ? "over" : ""].join(" ").trim()), [...brought]];
  };
  const TODAY = ["Closes:deadline", "Step:step", "Two:deadline"];
  it("keeps those that stood there, open as they were, when a deadline closes and when midnight comes", () => {
    expect(lists("2026-12-25T15:00", TODAY)).toEqual([["Closes today", "Step today", "Two today", "Lead next", "Next next", "Late late"], []]);
    expect(lists("2026-12-26T00:00", TODAY)).toEqual([["Closes today", "Step today", "Two today", "Lead today", "Next today", "Late late"], ["Lead:step", "Next:step"]]);
  });
  it("keeps none that did not stand there", () => {
    expect(lists("2026-12-26T00:00", [])).toEqual([["Closes passed over", "Step late", "Two passed over", "Lead today", "Next today", "Late late"], ["Lead:step", "Next:step"]]);
  });
  it("keeps the large task the large one, and knows that midnight has made it one of today", () => {
    expect(lists("2026-12-26T00:00", [...TODAY, "Lead:step", "Next:step"], "Lead:step")).toEqual([["Closes today", "Step today", "Two today", "Lead next", "Next today", "Late late"], ["Lead:step", "Next:step"]]);
  });
});
it("counts the passed deadline of another role at a company with a late step", () => {
  const { p } = plan([x("Noru Bank", "2026-12-17"), { ...app("Noru Bank", "saved", { title: "Product Manager", ...onDay("2026-12-19") }), id: "other" }]);
  expect([p.lead?.key, p.passed.map(({ key }) => key), p.alsoPassed]).toEqual(["Noru-Bank:step", ["other:deadline"], false]);
});
it("knows of no other passed deadline when no late job has one", () => {
  const step20 = step("x", "2026-12-20");
  expect(plan([app("a", "saved", { ...step("x", "2026-12-28"), ...onDay("2026-12-19") }), app("Late", "saved", step20)])).toMatchObject({ passed: ["a"], p: { alsoPassed: false } });
  expect(plan([app("Closed", "saved", { ...step20, ...atTime("2026-12-25T08:00") })])).toMatchObject({ today: ["Closed"], passed: [], p: { alsoPassed: false } });
});
it("says below a late step what else its job has", () => {
  const note = (extra: Partial<Application>, rounds: Interview[] = [], status = "saved") => { const { p, tasks, ahead } = plan([app("a", status, { ...step("x", "2026-12-17"), ...extra })], rounds); return lateNote(p.lead!, tasks, ahead, "2026-12-25"); };
  expect([note({}), note(onDay("2026-12-19")), note(onDay("2026-12-24")), note(onDay("2026-12-31"))]).toEqual(["", "Deadline passed 6 days ago", "Deadline passed yesterday", "Deadline Thu, Dec 31"]);
  expect([note(onDay("2026-12-26"), [round("a", "2026-12-28T10:00")]), note(onDay("2026-12-26"), [], "final")]).toEqual(["Deadline tomorrow. Interview Mon, Dec 28", ""]);
});
describe("the note of a late step", () => {
  const note = (extra: Partial<Application>, rounds: Interview[] = [], when = now) => {
    const { tasks, ahead } = plan([app("a", "saved", { ...step("x", "2026-12-17"), ...extra }), app("Other", "saved", onDay("2026-12-27"))], rounds, undefined, when);
    return lateNote(tasks.find(({ key }) => key === "a:step")!, tasks, ahead, todayIso(TZ, when));
  };
  it("calls a deadline today's until it closes, also past the end of its own day, and then passed today", () => {
    const angeles = onDay("2026-12-24", "America/Los_Angeles");
    expect([note(onDay("2026-12-25")), note(atTime("2026-12-25T08:00"))]).toEqual(["Deadline today", "Deadline passed today"]);
    expect(["2026-12-25T01:00", "2026-12-25T09:00", "2026-12-26T09:00"].map((t) => note(angeles, [], at(t)))).toEqual(["Deadline today", "Deadline passed today", "Deadline passed yesterday"]);
  });
  it("counts to the evening before for a deadline at midnight, and from it once that has passed", () => {
    expect(["2026-12-20T09:00", "2026-12-24T09:00", "2026-12-25T09:00", "2026-12-26T00:00"].map((t) => note(atTime("2026-12-26T00:00"), [], at(t)))).toEqual(["Deadline Fri, Dec 25", "Deadline tomorrow", "Deadline today", "Deadline passed yesterday"]);
  });
  it("names no deadline and no interview of another role at the company", () => {
    const other = { ...app("a", "saved", { title: "Product Manager", ...onDay("2026-12-27") }), id: "other" };
    const { p, tasks, ahead } = plan([x("a", "2026-12-17"), other], [{ ...round("a", "2026-12-28T10:00"), applicationId: "other" }]);
    expect([p.lead?.key, ahead.length, lateNote(p.lead!, tasks, ahead, "2026-12-25")]).toEqual(["a:step", 1, ""]);
  });
  it("names the first interview of this job, by the words of a deadline", () => {
    expect(note({}, [round("Other", "2026-12-26T10:00"), round("a", "2026-12-30T10:00"), round("a", "2026-12-28T10:00")])).toBe("Interview Mon, Dec 28");
    expect(["2026-12-25T14:00", "2026-12-26T10:00"].map((t) => note({}, [round("a", t)]))).toEqual(["Interview today", "Interview tomorrow"]);
    expect(note({}, [round("a", "2026-12-24T23:30")], at("2026-12-25T00:15"))).toBe("Interview today");
  });
});
it("says 1 day late, and the year of a day far away", () => {
  expect([plan([x("a", "2026-12-24")]).lead, plan([x("a", "2028-01-03")]).lead]).toEqual([["a", "1 day late"], ["a", "Next, Mon, Jan 3, 2028"]]);
});
it("orders what is next by date, and what has no date by stage", () => {
  expect(plan([app("t", "saved", onDay("2026-12-25")), x("c", "2026-12-27"), x("b", "2026-12-27", "final"), app("a", "saved", onDay("2026-12-27")), x("n"), x("f", undefined, "final")])).toMatchObject({ next: ["a", "b", "c"], undated: ["f", "n"] });
});
it("sorts lists of its own, not the ones it is given", () => {
  const all = records([x("b", "2026-12-20"), x("a", "2026-12-10")], [round("a", "2026-12-25T14:00")]);
  const tasks = tasksOf(all, settings, now), ahead = interviewsAhead(all, settings, now);
  Object.freeze(tasks); Object.freeze(ahead);
  expect([tasks.map(({ key }) => key), dayPlan(tasks, ahead, now).late.map(({ key }) => key)]).toEqual([["b:step", "a:step"], ["a:step", "b:step"]]);
});

it("counts an interview of the coming night as one of today, from the morning on and until it is over", () => {
  const job = app("Noru Bank", "final"), seen = (start: string, when: string) => { const { p } = plan([job], [round("Noru Bank", start)], undefined, at(when)); return [p.interviews.length, p.nothingDue]; };
  for (const start of ["2026-12-26T00:00", "2026-12-26T01:00", "2026-12-26T05:59"]) {
    for (const when of ["2026-12-25T09:00", "2026-12-25T23:59", start]) expect(seen(start, when), `${start} at ${when}`).toEqual([1, false]);
  }
  // From 06:00 on it is a morning, and the night after next is not this one.
  for (const start of ["2026-12-26T06:00", "2026-12-27T01:00"]) expect(seen(start, "2026-12-25T23:59"), start).toEqual([0, true]);
});
