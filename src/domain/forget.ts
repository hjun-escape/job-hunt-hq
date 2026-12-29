import type { DateTime } from "luxon";
import { appliedOn, type AppliedOn } from "./appliedOn";
import { dayIn, dayLabel, daysFrom, readDate, todayIso, usableZone } from "./dates";
import { byCompany, byStage, hasStep, isWaiting, jobOf, progressOf, stageRules, stepText, type Job } from "./stage";
import { rankReached } from "./status";
import { agoWords, type Records, type Task } from "./tasks";
import type { Application, ISODate, Settings } from "./types";
import { clashes, interviewWindow, isOfToday, isPending, roundName, standing, type Clash, type Upcoming } from "./upcoming";

/** The lines of this page under Easy to forget. */
export type QuietId = "fresh" | "planned" | "past" | "noTime" | "waits" | "noReply" | "dayUnknown";

/** A job in one of these lines, or a round of it. */
export interface QuietRow {
  /** "<id of the application or the interview>:<id of the line>". */
  key: string;
  job: Job;
  /** What the line has to say about it, empty when that is nothing more. */
  words: string;
  /** The round that the row is about. */
  interviewId?: string;
  /** What the person waits for, only in "waits". */
  step?: string;
}

export interface QuietLine {
  id: QuietId;
  text: string;
  rows: QuietRow[];
}

/** Something that could change the day, in one sentence. */
export interface DayFact {
  key: string;
  label: string;
  /** How the sentence begins, in bold. */
  strong: string;
  rest: string;
  warn: boolean;
  /** What it opens: a record, a list of the page, or the page with all interviews. */
  to: { applicationId: string } | { interviewId: string } | "interviews" | "people" | { page: "interviews" };
}

/** How many days a reply can take before the job is named, on the day after them. */
const REPLY_DAYS = 30;

/** Each line in words, in the order of the page. */
const TEXT: Record<QuietId, (n: number) => string> = {
  fresh: (n) => `${n} not applied yet, nothing planned`,
  planned: (n) => `${n} in progress, nothing planned`,
  past: (n) => `${n} past ${n === 1 ? "interview" : "interviews"} with no result`,
  noTime: (n) => `${n} ${n === 1 ? "interview" : "interviews"} with no time yet`,
  waits: (n) => `${n} waiting past your date`,
  noReply: (n) => `${n} with no reply for over ${REPLY_DAYS} days`,
  dayUnknown: (n) => `${n} applied, day not known`,
};
const LINES = Object.keys(TEXT) as QuietId[];

/** What a line says about itself: "3 waiting past your date". */
export const quietText = (id: QuietId, n: number): string => TEXT[id](n);

/** A row and its place in the line: the largest number first. Where a line has no time to sort by, it is 0. */
interface Found { row: QuietRow; first: number }

/** Rows of the same number stand by stage, the furthest first. The key at the end, so that no order depends on how the records
 * are stored. */
const inOrder = (a: Found, b: Found): number =>
  b.first - a.first || byStage(a.row.job, b.row.job) || byCompany(a.row.job, b.row.job) || a.row.key.localeCompare(b.row.key);

/** The day of applying as these lines count it. A guess can be a day off. One that lies further ahead says nothing. */
function appliedDay(app: Application, settings: Settings, today: ISODate): AppliedOn | null {
  const applied = appliedOn(app, settings);
  return applied && "day" in applied && applied.about && daysFrom(today, applied.day) > 1 ? { unknown: true } : applied;
}

function appliedWords(applied: AppliedOn | null, today: ISODate): string {
  if (!applied) return "";
  if ("unknown" in applied) return "Applied, day not known";
  const days = daysFrom(today, applied.day);
  if (!applied.about) return `Applied ${agoWords(days)}`;
  return days >= -1 ? "Applied a day or so ago" : `Applied about ${agoWords(days)}`;
}

/** What waits in the open jobs without being due: the lines that have something, in their order. `tasks` and `ahead` are
 * those of all open jobs, from `tasksOf` and `interviewsAhead`. */
export function quietLines(records: Records, settings: Settings, now: DateTime, tasks: Task[], ahead: Upcoming[]): QuietLine[] {
  const home = usableZone(settings.homeTz);
  const today = todayIso(home, now);
  const rules = stageRules(settings);
  const interviews = Object.values(records.interviews);
  const withInterview = new Set(interviews.map(({ applicationId }) => applicationId));
  /** The rounds without a result. */
  const pending = interviews.filter(isPending).map((interview) => ({ interview, ...standing(interview, home, now) }));
  const withPlan = new Set([...[...tasks, ...ahead].map(({ job }) => job.id), ...pending.filter(({ noTimeYet }) => noTimeYet).map(({ interview }) => interview.applicationId)]);

  const found: Record<QuietId, Found[]> = { fresh: [], planned: [], past: [], noTime: [], waits: [], noReply: [], dayUnknown: [] };
  function add(line: QuietId, id: string, row: Omit<QuietRow, "key">, first = 0): void {
    found[line].push({ row: { key: `${id}:${line}`, ...row }, first });
  }

  for (const app of Object.values(records.applications)) {
    const progress = progressOf(app, rules);
    if (!progress) continue;
    const job = jobOf(app, records.companies, rules);
    const waiting = isWaiting(app);
    const due = dayIn(app.nextActionDue, home);
    const daysPast = due === null ? 0 : -daysFrom(today, due);
    // The line about replies leaves out a job that has an interview, so one still at Applied counts as in progress from then on.
    const awaitsReply = progress === "applied" && !withInterview.has(app.id);

    if (progress === "notApplied") {
      if (!hasStep(app) && !readDate(app.deadline?.at) && !withPlan.has(app.id)) add("fresh", app.id, { job, words: "" }, Number(readDate(app.createdAt) ?? 0));
    } else if (!awaitsReply) {
      // A step with a date is a plan, also one to wait for them.
      if (!due && !withPlan.has(app.id)) add("planned", app.id, { job, words: appliedWords(appliedDay(app, settings, today), today) });
    } else if (!due) {
      const applied = appliedDay(app, settings, today);
      const daysAgo = applied && "day" in applied ? -daysFrom(today, applied.day) : 0;
      if (daysAgo > REPLY_DAYS) add("noReply", app.id, { job, words: appliedWords(applied, today) }, daysAgo);
      if (applied && "unknown" in applied) add("dayUnknown", app.id, { job, words: "" });
    }
    if (waiting && (due ? daysPast > 0 : !awaitsReply)) {
      const words = due ? `${daysPast} ${daysPast === 1 ? "day" : "days"} past` : "No date";
      add("waits", app.id, { job, words, step: stepText(app) || "Next step, no text" }, daysPast);
    }
  }

  for (const { interview, day, first, over, noTimeYet } of pending) {
    const app = records.applications[interview.applicationId];
    if (!app || !progressOf(app, rules)) continue;
    const row = { job: jobOf(app, records.companies, rules), interviewId: interview.id };
    const round = roundName(interview, settings);
    if (noTimeYet) {
      add("noTime", interview.id, { ...row, words: day ? `${round}, ${dayLabel(day, today)}` : round });
    } else if (over && day && !isWaiting(app)) {
      // Far to the west of its zone, a day can be over before it begins at home. Nothing that is over reads "tomorrow".
      add("past", interview.id, { ...row, words: `${round}, ${agoWords(Math.min(daysFrom(today, day), 0))}` }, first);
    }
  }

  return LINES.filter((id) => found[id].length > 0)
    .map((id) => ({ id, text: quietText(id, found[id].length), rows: found[id].sort(inOrder).map(({ row }) => row) }));
}

/** The facts under Today: offers with nothing planned, the next interview after today and every clash. `ahead` are all
 * interviews, by the time they start, and `planned` the rows of that line. */
export function facts(settings: Settings, ahead: Upcoming[], planned: QuietRow[]): DayFact[] {
  const { offer } = stageRules(settings);
  // 0 for a stage that is lost and for one without a rank: then no stage is known to come after it.
  const offerRank = offer ? rankReached(offer) : 0;
  const offers = offerRank > 0 ? planned.filter(({ job }) => job.rank >= offerRank) : [];
  // Those of today stand above the facts.
  const next = ahead.find((one) => !isOfToday(one));
  const hasOther = [...ahead, ...offers].some(({ job }) => job.company === next?.job.company && job.id !== next.job.id);
  const listed = new Set(interviewWindow(ahead).shown.map(({ id }) => id));
  return [...offers.map(offerFact), ...(next ? [interviewFact(next, hasOther)] : []), ...clashes(ahead).map((clash) => clashFact(clash, listed))];
}

/** The full stop behind a sentence, or nothing where a name already ends it with a mark of its own: "Sable, Inc.". */
export const stopAfter = (text: string): string => (/[.!?…]$/.test(text) ? "" : ".");

/** The role in brackets, as it stands behind a company. Empty for a job without one. */
const inBrackets = ({ role }: Job): string => role && ` (${role})`;

function offerFact({ job }: QuietRow): DayFact {
  const role = inBrackets(job);
  return { key: `offer:${job.id}`, label: job.stage, strong: job.company, rest: `${role}${stopAfter(job.company + role)} Nothing planned yet.`, warn: false, to: { applicationId: job.id } };
}

function interviewFact({ id, job, dayLabel, clock, night, there, prepDone, prepTotal }: Upcoming, withRole: boolean): DayFact {
  const role = withRole ? inBrackets(job) : "";
  const late = night && `, ${night.charAt(0).toLowerCase()}${night.slice(1)}`;
  const place = there ? ` (${[there.day, there.time].filter(Boolean).join(" ")} in ${there.place})` : "";
  const prep = prepTotal === 0 ? "" : prepDone === 0 ? " No prep yet." : ` Prep ${prepDone} of ${prepTotal}.`;
  return { key: `interview:${id}`, label: "Interview", strong: job.company, rest: `${role}, ${dayLabel} at ${clock}${late}${place}.${prep}`, warn: false, to: { interviewId: id } };
}

/** `listed`: the rounds that the list of the page shows. */
const clashFact = ({ ids, same, strong, rest }: Clash, listed: ReadonlySet<string>): DayFact => ({
  key: `clash:${ids.join("+")}`, label: same ? "Same time" : "Overlap", strong, rest, warn: true, to: ids.every((id) => listed.has(id)) ? "interviews" : { page: "interviews" },
});
