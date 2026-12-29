import type { DateTime } from "luxon";
import { dayIn, dayLabel, daysFrom, placeOf, readDate, timeOf, todayIso, usableZone } from "./dates";
import { dayAloneOf, slotOf } from "./interviews";
import { byCompany, jobOf, stageRules, textOf, type Job } from "./stage";
import { listOf, rankOf } from "./status";
import { aheadWords, type Records } from "./tasks";
import type { Interview, ISODate, Settings } from "./types";

/** An interview of an open job that has no result yet and is not over. */
export interface Upcoming {
  id: string;
  job: Job;
  /** What kind of round it is. */
  round: string;
  /** What a sentence calls that kind where `round` does not fit into one: "interview" for none at all, and for one that has
   * the name Other or Interview. */
  roundInText?: string;
  /** The day it starts at home, also for one that began before midnight and is still on. */
  day: ISODate;
  dayLabel: string;
  /** Whole days from today. 0 once it has started. */
  days: number;
  /** "Now" while `now` is true, else the same as `clock`. */
  time: string;
  /** The time it starts at home. */
  clock: string;
  /** Whether it is on, from `start` to `end`, and no round of its application that started later is. */
  now: boolean;
  /** The clock of the other place, null when it shows the same as the one at home. `day` is empty when it is the same day. */
  there: { day: string; time: string; place: string } | null;
  /** "Late Sunday night" for one that starts before 06:00 on Monday, else empty. */
  night: string;
  prepDone: number;
  prepTotal: number;
  /** In ms. A round without a length ends as the next one of its application starts, if that is before the usual end. This is
   * for clashes and `now`: it stays in the list until `roundEnd`. */
  start: number;
  end: number;
  /** The rounds it clashes with, in words. Empty without any. */
  clash: string;
}

const MINUTE = 60 * 1000;
/** How long a round takes that has no usable length, in minutes. */
const USUAL_LENGTH = 60;
/** The last day of the window, counted from today. */
const WINDOW_DAYS = 6;
/** How many rounds are listed at least, however far away. */
const LISTED = 5;
const MORNING = "06:00";
/** The names of a kind of round, in small letters, that say no more in a sentence than none at all: "another Other". */
const SAY_NOTHING = ["", "other", "interview"];

/** Whether an interview belongs to today: one of the coming night does, too. Who reads in the evening that today is done goes to bed. */
export const isOfToday = ({ days, night }: Upcoming): boolean => days === 0 || (days === 1 && night !== "");

/** Whether a round has no result yet. An import can leave the result out; any text but "pending" is one. */
export const isPending = ({ outcome }: Interview): boolean => ["", "pending"].includes(textOf(outcome));

/** The label of the kind of a round, or the stored id for a kind that is gone. Empty without a kind. */
const kindName = ({ roundTypeId }: Interview, { pickLists }: Settings): string =>
  textOf(pickLists.roundTypes.find(({ id }) => id === roundTypeId)?.label ?? roundTypeId);

/** What kind of round it is, in words. */
export const roundName = (interview: Interview, settings: Settings): string => kindName(interview, settings) || "Interview";

/** The minute a round starts. A time that is stored without a zone is one in the zone of the round, and at home where that has none.
 * Null for what cannot be read, and for a day alone, whatever its zone. */
function startOf({ scheduledAt }: Interview, home: string): DateTime | null {
  const { at, dateOnly } = slotOf(scheduledAt, home);
  return dateOnly ? null : readDate(at)?.startOf("minute") ?? null;
}

/** The stored length of a round in minutes, 0 without one that can be used. One written as text counts as its number, as a
 * rank does. */
const lengthOf = ({ durationMin }: Interview): number => Math.max(rankOf(durationMin), 0);

/** When a round is over, in ms. Null without a time that can be read. */
export function roundEnd(interview: Interview, home: string): number | null {
  const start = startOf(interview, home);
  return start && start.toMillis() + (lengthOf(interview) || USUAL_LENGTH) * MINUTE;
}

/** When a round is and whether that is over, by what is stored. One that is stored as a day alone has no time yet until that day
 * ends in its own zone, and is over after that. It keeps that day, and stands at the end of it. */
export function standing(interview: Interview, home: string, now: DateTime) {
  const { at, dateOnly } = slotOf(interview.scheduledAt, home), moment = readDate(at)?.setZone(home);
  const end = dateOnly ? moment?.toMillis() ?? null : roundEnd(interview, home);
  const over = end !== null && end <= now.toMillis();
  const day = dateOnly ? dayAloneOf(interview.scheduledAt, home) : moment?.toISODate();
  return { day, first: moment?.toMillis(), over, noTimeYet: !over && (dateOnly || end === null) };
}

/** The name of a weekday, "Tue" or "Sunday", always in English like the rest of the app. */
const weekday = (day: ISODate | null, format: "ccc" | "cccc", daysLater = 0): string =>
  readDate(day)?.plus({ days: daysLater }).setLocale("en-US").toFormat(format) ?? "";

/** What the calendar and the clock of a zone show. An interview at noon in UTC has that time, so its day comes from `dayIn`. */
const clockIn = (at: string, zone: string) => ({ day: dayIn(at, zone), time: timeOf(at, zone) });

/** The interviews of all open jobs that have no result and are not over, by the time they start. */
export function interviewsAhead(records: Records, settings: Settings, now: DateTime): Upcoming[] {
  const home = usableZone(settings.homeTz);
  const today = todayIso(home, now), moment = now.toMillis();
  const rules = stageRules(settings);

  const pending = Object.values(records.interviews).flatMap((interview) => {
    const app = records.applications[interview.applicationId];
    if (!isPending(interview) || !app || rules.status(app.statusId)?.group !== "open") return [];
    const at = startOf(interview, home)?.toISO(), over = roundEnd(interview, home);
    return at && over !== null ? [{ interview, app, at, start: Date.parse(at), over }] : [];
  });
  const rounds = pending.map((round) => {
    const next = Math.min(...pending.filter(({ app, start }) => app === round.app && start > round.start).map(({ start }) => start));
    return { ...round, end: lengthOf(round.interview) ? round.over : Math.min(round.over, next) };
  });
  const on = rounds.filter(({ start, end }) => start <= moment && end > moment);

  const all = rounds.flatMap((round): Upcoming[] => {
    const { interview, app, at, start, end, over } = round, { day, time: clock } = clockIn(at, home);
    if (over <= moment || !day) return [];

    const zone = usableZone(interview.scheduledAt?.tz, home), there = clockIn(at, zone);
    const prep = listOf(interview.prepChecklist);
    const isNow = on.includes(round) && !on.some((other) => other.app === app && other.start > start);
    return [{
      id: interview.id, job: jobOf(app, records.companies, rules), round: roundName(interview, settings),
      roundInText: SAY_NOTHING.includes(kindName(interview, settings).toLowerCase()) ? "interview" : undefined,
      day, dayLabel: dayLabel(day, today), days: start <= moment ? 0 : daysFrom(today, day), time: isNow ? "Now" : clock, clock, now: isNow,
      there: there.day === day && there.time === clock ? null : { day: there.day === day ? "" : weekday(there.day, "ccc"), time: there.time, place: placeOf(zone) },
      night: clock < MORNING ? `Late ${weekday(day, "cccc", -1)} night` : "",
      prepDone: prep.filter((item) => item?.done).length, prepTotal: prep.length, start, end, clash: "",
    }];
  });
  all.sort((a, b) => a.start - b.start || byCompany(a.job, b.job) || a.id.localeCompare(b.id));
  return all.map((round) => ({ ...round, clash: clashWords(round, all) }));
}

/** What a sentence calls the kind of a round. */
const kindOf = ({ round, roundInText }: Upcoming): string => roundInText ?? round;

/** Whether two rounds have the same company, role and kind, so that no name tells them apart. */
const isAlike = (a: Upcoming, b: Upcoming): boolean => a.job.company === b.job.company && a.job.role === b.job.role && kindOf(a) === kindOf(b);

/** The name of a round among others: its company, with the role in brackets where that company is there more than once, or
 * with the kind of round where the role is the same too or missing. `count` is how many of them share that name. */
function nameAmong(rounds: Upcoming[], round: Upcoming, count = 1): string {
  const { company, role } = round.job;
  const roles = rounds.filter(({ job }) => job.company === company).map(({ job }) => job.role);
  if (roles.length < 2) return company;
  const own = role && roles.filter((other) => other === role).length < 2 ? role : kindOf(round);
  return `${company} (${own}${count < 2 ? "" : `, ${times(count)}`})`;
}

/** The name of a round on the row of another one at its company: what tells it apart from that row. The row shows the company
 * and the kind of round, so a round with neither a role of its own nor another kind is "another System design". */
function nameBeside(row: Upcoming, other: Upcoming): string {
  const { company, role } = other.job, kind = kindOf(other);
  if (role && role !== row.job.role) return `${company} (${role})`;
  return kind === kindOf(row) ? `another ${kind}` : `${company} (${kind})`;
}

/** What a round says about the others that are on while it is: "Same time as Fernway, overlaps with Clover Legal". */
function clashWords(round: Upcoming, all: Upcoming[]): string {
  const others = all.filter((other) => other !== round && other.start < round.end && other.end > round.start);
  // Rounds that are alike share one name, so they count once.
  const named = others.filter((one, n) => others.findIndex((other) => isAlike(other, one)) === n);
  const nameOf = (other: Upcoming) => (other.job.company === round.job.company ? nameBeside(round, other) : nameAmong(named, other));
  const same = [...new Set(others.filter(({ start }) => start === round.start).map(nameOf))];
  const over = andList([...new Set(others.map(nameOf))].filter((name) => !same.includes(name)));
  if (same.length === 0) return over && `Overlaps with ${over}`;
  return `Same time as ${andList(same)}${over && `, overlaps with ${over}`}`;
}

/** The rounds from today to day 6. When those are fewer than five, the next five and any more on the day of the fifth. With
 * what the list says about itself. */
export function interviewWindow(all: Upcoming[]): { shown: Upcoming[]; heading: string; more: number; lastDay: string } {
  const near = all.filter(({ days }) => days <= WINDOW_DAYS);
  const shown = near.length >= LISTED ? near : all.filter(({ day }, n) => n < LISTED || day === all[LISTED - 1].day);
  const first = shown[0], last = shown.at(-1);
  if (!first || !last) return { shown, heading: "", more: 0, lastDay: "" };
  const heading = last.days <= WINDOW_DAYS ? "Next 7 days" : `First ${first.days < 2 ? "one " : ""}${aheadWords(first.days)}`;
  return { shown, heading, more: all.length - shown.length, lastDay: last.dayLabel };
}

/** Rounds that are on at one moment, as a sentence. */
export interface Clash {
  ids: string[];
  /** Whether all of them start together. */
  same: boolean;
  /** The names, with the times where those differ. The sentence begins with them. */
  strong: string;
  rest: string;
  /** The whole sentence. */
  text: string;
}

/** The rounds that are on at one moment, once for each largest set of them. Takes the rounds by the time they start. */
export function clashes(all: Upcoming[]): Clash[] {
  // A largest set is on at the moment the last of its rounds starts.
  const sets = all.map(({ start: moment }) => all.filter(({ start, end }) => start <= moment && end > moment));
  // One that is whole in the next set is no largest one. If it is in a later one, it is in the next one too.
  const largest = sets.filter((set, n) => set.length > 1 && !set.every((round) => sets[n + 1]?.includes(round)));
  return largest.map((set) => {
    const same = set.every(({ start }) => start === set[0].start);
    const [strong, rest] = same ? sameTimeWords(set) : overlapWords(set);
    return { ids: set.map(({ id }) => id), same, strong, rest, text: strong + rest };
  });
}

const times = (n: number): string => (n === 2 ? "twice" : `${n} times`);

/** The names in a set, each once, with what `after` puts behind it: "Fernway (System design, twice) at 14:00". */
function namesIn(set: Upcoming[], after: (round: Upcoming) => string = () => ""): string[] {
  const all = set.map((round) => nameAmong(set, round) + after(round));
  return [...new Set(set.map((round, n) => nameAmong(set, round, all.filter((name) => name === all[n]).length) + after(round)))];
}

/** The names, and the rest of the sentence. */
function sameTimeWords(set: Upcoming[]): [string, string] {
  const names = namesIn(set), when = `at ${set[0].clock} on ${set[0].dayLabel}.`;
  if (names.length < 2) return [nameAmong(set, set[0]), ` stands ${times(set.length)} ${when}`];
  return [andList(names), ` are ${set.length === 2 ? "both" : "all"} ${when}`];
}

/** Names the day once, or after each time when the overlap goes over midnight. */
function overlapWords(set: Upcoming[]): [string, string] {
  const day = set.every((round) => round.day === set[0].day) ? ` on ${set[0].dayLabel}` : "";
  const names = namesIn(set, ({ clock, dayLabel }) => ` at ${clock}${day ? "" : ` on ${dayLabel}`}`);
  return [andList(names), ` overlap${day}.`];
}

/** "a, b and c". Each name stays as the person wrote it, so among three or more, one with a comma of its own reads as one
 * name more: "Fernway, Sable, Inc. and Noru Bank". */
export const andList = (names: string[]): string =>
  (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
