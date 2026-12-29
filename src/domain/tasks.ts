import type { DateTime } from "luxon";
import { completeDeadline, dayIn, dayLabel, daysFrom, placeOf, readDate, shortDay, timeOf, todayIso, usableZone } from "./dates";
import { byCompany, byStage, hasStep, isWaiting, jobOf, progressOf, stageRules, stepText, type Job, type Progress } from "./stage";
import type { Application, ISODate, RecordSets, Settings } from "./types";

/** What the rules of the dashboard read. */
export type Records = Pick<RecordSets, "applications" | "companies" | "contacts" | "interviews">;

/** "passed" holds deadlines that are over, "undated" steps without a day that can be read. */
export type TaskList = "today" | "late" | "passed" | "next" | "later" | "undated";

/** Something to do for an open job: its next step, or its deadline. */
export interface Task {
  /** "<application id>:deadline" or "<application id>:step". */
  key: string;
  /** "apply" is the deadline of a job that is not applied, "deadline" that of a job past Applied, such as a test to hand in. */
  kind: "apply" | "deadline" | "step";
  job: Job;
  list: TaskList;
  text: string;
  /** The day it stands on. For a deadline that is the day it names, or `closesOn` when that is earlier. */
  day: ISODate | null;
  /** Whole days from today, less than 0 for a day that is over. */
  days: number | null;
  /** When a deadline closes, in words. Empty for a step, and for the end of its own day at home. */
  closes: string;
  /** The moment it closes, for sorting. 0 for a step. */
  closesAt: number;
  /** The last day at home on which it is open, so one at 00:00 closes on the evening before. Null for a step. */
  closesOn: ISODate | null;
  /** Whether the deadline has closed. */
  over: boolean;
  /** Whether it can be marked as done or applied from its row. */
  button: boolean;
}

/** The last day of "next", counted from today. */
const NEXT_DAYS = 6;

const listOn = (days: number): TaskList => (days === 0 ? "today" : days <= NEXT_DAYS ? "next" : "later");

interface Closing {
  /** The moment a deadline closes, in ms. */
  at: number;
  /** The day and the time of that moment at home. */
  here: ISODate;
  time: string;
  /** The last day at home on which it is open. It differs from `here` at midnight, which begins the next day. */
  on: ISODate;
  /** The day the deadline names. */
  named: ISODate;
  /** The day it stands on: the one it names, or its last day when that is earlier. */
  day: ISODate;
  /** Where the day it names ends, for a deadline without a time. */
  place: string;
}

/** Null without a deadline that can be read. One that is a day alone names that day in its own zone, whatever time stands in it, and
 * closes as the day ends there. Where that zone cannot be used, such as KST, it is a day at home, as on every other page. */
function closingOf(deadline: Application["deadline"], home: string): Closing | null {
  if (!deadline) return null;
  const { at, tz, dateOnly } = completeDeadline(deadline, home);
  const zone = usableZone(tz, home);
  // From the start of the day: where the clocks go back at midnight, Luxon takes a late hour an hour into the next day.
  const end = dateOnly ? readDate(at, zone)?.startOf("day").endOf("day") : readDate(at);
  const stored = end?.toISO();
  const here = dayIn(stored, home);
  if (!end || !stored || !here) return null;
  const on = dayIn(end.minus(1).toISO(), home) ?? here, named = (dateOnly && end.toISODate()) || here;
  const day = daysFrom(on, named) > 0 ? on : named;
  return { at: end.toMillis(), here, time: timeOf(stored, home), on, named, day, place: dateOnly ? placeOf(zone) : "" };
}

/** The closing in words. It says its day when that is neither the one the deadline stands on nor today. */
function closingWords({ here, time, on, named, day, place }: Closing, over: boolean, today: ISODate): string {
  if (time === "23:59" && here === named) return "";
  if (on !== here) return over ? "Closed at midnight" : `Closes at midnight ${on === today ? "tonight" : "that night"}`;
  const when = here === day || here === today ? `at ${time}` : `${dayLabel(here, today)} at ${time}`;
  if (over) return `Closed ${when}`;
  return place ? `Closes ${when}, end of ${shortDay(named, today)} in ${place}` : `Closes ${when}`;
}

/** The steps and deadlines of all open jobs, in no order: `ORDER` has one for each list. */
export function tasksOf(records: Records, settings: Settings, now: DateTime): Task[] {
  const home = usableZone(settings.homeTz);
  const today = todayIso(home, now);
  const rules = stageRules(settings);
  const canApply = rules.applied?.group === "open" && !rules.applied.archived;

  /** A job at Applied has met its deadline. One past it can have another ahead, which asks nothing any more once it closed. */
  function deadlineTask(app: Application, job: Job, progress: Progress): Task[] {
    const closing = progress === "applied" ? null : closingOf(app.deadline, home);
    if (!closing) return [];
    const { at: closesAt, on: closesOn, day } = closing;
    const over = closesAt <= now.toMillis();
    const apply = progress === "notApplied";
    if (over && !apply) return [];
    const days = daysFrom(today, day);
    // One that is open past the day it names stays in Today until it closes, and one that has closed until its last day is over.
    const list = over && closesOn !== today ? "passed" : listOn(Math.max(days, 0));
    return [{
      key: `${app.id}:deadline`, kind: apply ? "apply" : "deadline", job, list,
      text: !apply ? "Deadline" : over ? "Deadline passed" : "Apply before the deadline",
      day, days, closes: closingWords(closing, over, today), closesAt, closesOn, over, button: apply && canApply,
    }];
  }

  function stepTask(app: Application, job: Job): Task[] {
    if (!hasStep(app) || isWaiting(app)) return [];
    const day = dayIn(app.nextActionDue, home);
    const days = day === null ? null : daysFrom(today, day);
    const list = days === null ? "undated" : days < 0 ? "late" : listOn(days);
    return [{ key: `${app.id}:step`, kind: "step", job, list, text: stepText(app) || "Next step, no text", day, days, closes: "", closesAt: 0, closesOn: null, over: false, button: true }];
  }

  return Object.values(records.applications).flatMap((app) => {
    const progress = progressOf(app, rules);
    if (!progress) return [];
    const job = jobOf(app, records.companies, rules);
    return [...deadlineTask(app, job, progress), ...stepTask(app, job)];
  });
}

type Compare = (a: Task, b: Task) => number;

const byDay: Compare = (a, b) => Number(a.days) - Number(b.days);
/** The end of every order, so that none depends on how the records are stored. */
const byName: Compare = (a, b) => byCompany(a.job, b.job) || a.key.localeCompare(b.key);
const asToday: Compare = (a, b) =>
  Number(a.over) - Number(b.over) || Number(a.kind === "step") - Number(b.kind === "step") || a.closesAt - b.closesAt || byStage(a.job, b.job) || byName(a, b);

/** The order of each list. */
export const ORDER: Record<TaskList, Compare> = {
  today: asToday,
  late: (a, b) => byStage(a.job, b.job) || byDay(a, b) || byName(a, b),
  passed: (a, b) => b.closesAt - a.closesAt || byName(a, b),
  next: (a, b) => byDay(a, b) || asToday(a, b),
  later: (a, b) => byDay(a, b) || asToday(a, b),
  undated: (a, b) => byStage(a.job, b.job) || byName(a, b),
};

/** How long a step is late: "8 days late" for -8. */
export const lateWords = (days: number): string => (days === -1 ? "1 day late" : `${-days} days late`);

/** How far ahead a day is: "today", "tomorrow", "in 6 days". */
export const aheadWords = (days: number): string => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

/** How long ago a day was: "yesterday", "6 days ago" for -6. A typed date can be wrong, so one still ahead says that. */
export const agoWords = (days: number): string => (days >= 0 ? aheadWords(days) : days === -1 ? "yesterday" : `${-days} days ago`);

/** How long ago a deadline closed, by the days at home: "yesterday". Its row and the note of its job both say this. Empty for a step. */
export const closedAgo = ({ closesOn }: Task, today: ISODate): string => (closesOn ? agoWords(daysFrom(today, closesOn)) : "");
