import { DateTime } from "luxon";
import { browserTimeZone } from "./defaults";
import type { Deadline, ISODate, ISODateTime, ZonedInstant } from "./types";

export function isValidZone(tz: string): boolean {
  return DateTime.utc().setZone(tz).isValid;
}

/** The zone to work in: the first of `zones` that Luxon knows, or the browser's own. Imports and Claude
 * can store a zone that does not exist, such as KST. Pass the home zone after it to stand in. */
export function usableZone(...zones: unknown[]): string {
  return zones.find((zone): zone is string => typeof zone === "string" && isValidZone(zone)) ?? browserTimeZone();
}

/** Year, month and day, as every ISO date that names a day begins. The year has a sign and six digits above 9999.
 * Between them stand two hyphens or none: with only one, as in "101530-0500", it is a time with an offset. */
const WHOLE_DATE = /^([+-]\d{6}|\d{4})(-?)\d\d\2\d\d/;

/** Reads a stored date. Imports and Claude write records too, so a date field can hold anything:
 * the answer is null for whatever is not a readable ISO date. That includes numbers, though Luxon
 * would take 20261220 for a day, and what does not begin with a whole date: Luxon takes "2026-12"
 * for the first of the month and "16:30" for that time today. */
export function readDate(value: unknown, zone = "utc"): DateTime | null {
  if (typeof value !== "string" || !WHOLE_DATE.test(value)) return null;
  const dt = DateTime.fromISO(value, { zone });
  return dt.isValid ? dt : null;
}

/** Whether a stored date names a time, and not the day alone as in "2026-12-25". */
const hasTime = (value: unknown): boolean => /T/i.test(rawDate(value));

/** Whether a stored time says itself which moment it is: with "Z", an offset or the name of a zone in brackets behind it. */
const hasZone = (value: unknown): boolean => /^[^T]*T.*[-+Z[]/i.test(rawDate(value));

/** A stored date as text, whatever it holds, for showing one that cannot be read. */
export function rawDate(value: unknown): string {
  if (value == null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The time in a stored deadline or scheduled time as text, for showing and sorting. An import may
 * have written it as bare text, a number or a list; that is then the text itself, since `at` on text
 * or a list is a built-in function and not a stored time. */
export function rawAt(value: unknown): string {
  const wrapped = typeof value === "object" && value !== null && !Array.isArray(value);
  return rawDate(wrapped ? (value as { at?: unknown }).at : value);
}

/** The form in which the tracker writes a time. */
const AS_WRITTEN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/** The last moment that is written so. A year of five digits would stand before all others. */
const LAST_MOMENT = "9999-12-31T23:59:59.999Z";

/** A stored date as a text that stands where its moment does among others: in UTC, as the tracker writes a time. A record
 * from outside can hold the same moment with an offset. What cannot be read is its own text. The last day there is, which
 * other tools write for "never", can end after the year 9999 in UTC: it stands last. */
export function sortDate(value: unknown): string {
  const text = rawDate(value), moment = AS_WRITTEN.test(text) ? null : readDate(value);
  return !moment ? text : moment.year > 9999 ? LAST_MOMENT : moment.toISO() ?? text;
}

/** Orders stored dates by the moment, and those that cannot be read by their text. */
export const compareDates = (a: unknown, b: unknown): number => sortDate(a).localeCompare(sortDate(b));

function parseLocal(value: string, tz: string): DateTime {
  const dt = DateTime.fromISO(value, { zone: tz });
  if (!dt.isValid) throw new Error(`Invalid date "${value}" for zone ${tz}: ${dt.invalidReason}`);
  return dt;
}

export function localToUtcIso(local: string, tz: string): string {
  return parseLocal(local, tz).toUTC().toISO() as string;
}

/** The latest day a date box takes. Without one, browsers accept six digits for the year, and do not
 * move on to the month after four. */
export const LAST_DAY = "9999-12-31";

/** Whether a date box holds something that is not a whole date yet: part of one, or a year that is not
 * typed out or has a digit too many. Browsers report the date after every digit of the year, padded
 * with zeros: typing 2026 gives 0002, 0020 and 0202 first. */
export const isDateUnfinished = (value: string): boolean => !/^([1-9]\d{3}-|$)/.test(value);

/** A typed date whose year has two digits, 0027 to the browser, as one of this century. Only for a date
 * the person is done with: typing 2027 passes 0020 on its way. */
export const completeYear = (value: string): string => value.replace(/^00(?=[1-9]\d-)/, "20");

export function makeDeadline(value: string, tz: string, dateOnly: boolean): Deadline {
  const read = parseLocal(value, tz);
  // Asked from its start, since Luxon can miss the end of a day by an hour from a later time in it, where the clocks change around midnight.
  const dt = dateOnly ? read.startOf("day").endOf("day") : read;
  return { at: dt.toUTC().toISO() as string, tz, dateOnly };
}

/** Whether a stored plan is a day alone: it is marked so, whatever time stands in it, or an import has left out the time. */
const isDayAlone = ({ at, dateOnly }: Deadline): boolean => !!dateOnly || !hasTime(at);

/** Whether a moment is the last one of its day. Quicker than to ask for the end of that day: the pages want this of every deadline. */
const endsDay = (moment: DateTime): boolean => moment.plus(1).day !== moment.day;

/** A stored deadline as `makeDeadline` writes one. A day alone ends with that day in its own zone. An import can also leave out the
 * zone of a time, which then is one in the zone of the deadline, and at home where that has none. One that needs none of this stays the
 * same object, and so does one that nobody can read. */
export function completeDeadline(deadline: Deadline, homeTz: string): Deadline {
  const { at, tz } = deadline, isDay = isDayAlone(deadline), isMoment = hasZone(at);
  if (isMoment && !isDay) return deadline;
  const zone = usableZone(tz, homeTz), read = readDate(at, zone);
  if (!read || (isMoment && endsDay(read))) return deadline;
  const made = makeDeadline(at, zone, isDay);
  return made.at ? made : deadline; // the last day there is can end later than any time that can be told
}

export function makeZoned(value: string, tz: string): ZonedInstant {
  return { at: localToUtcIso(value, tz), tz };
}

export function formatInstant(iso: string, tz: string, opts: { dateOnly?: boolean } = {}): string {
  const dt = readDate(iso, tz);
  if (!dt) return rawDate(iso);
  return opts.dateOnly ? dt.toFormat("yyyy-MM-dd (ccc)") : dt.toFormat("yyyy-MM-dd (ccc) HH:mm ZZZZ");
}

/** The day alone, in UTC, for "Updated" columns and the like; an unreadable date shows as it is stored. For the day at
 * home ask `dayOf`: a day without a time is the one before or after it in some zones. */
export function formatDay(value: unknown): string {
  return readDate(value)?.toFormat("yyyy-MM-dd") ?? (rawDate(value) || "—");
}

/** A deadline or a scheduled time for home, with the time in its own zone where that is another one. One that is a day alone is that
 * day in its own zone. It is read as `completeDeadline` has it. */
export function formatForHome(z: ZonedInstant & { dateOnly?: boolean }, homeTz: string): { home: string; source: string | null } {
  if (!readDate(z.at)) return { home: rawAt(z), source: null };
  const plan = completeDeadline(z as Deadline, homeTz), tz = usableZone(z.tz, homeTz);
  if (isDayAlone(plan)) return { home: formatInstant(plan.at, tz, { dateOnly: true }), source: null };
  const here = usableZone(homeTz);
  return { home: formatInstant(plan.at, here), source: tz !== here ? formatInstant(plan.at, tz) : null };
}

/** What a date box shows for a stored time in its own zone, `tz`. One without a zone is a time there already. A box that asks
 * for a time too cannot show a bare date, so it stays empty for that: midnight would be a time that nobody gave. */
export function toLocalInputValue(iso: string, tz: string, dateOnly: boolean): string {
  const dt = dateOnly || hasTime(iso) ? readDate(iso, tz) : null;
  if (!dt) return "";
  return dateOnly ? dt.toFormat("yyyy-MM-dd") : dt.toFormat("yyyy-MM-dd'T'HH:mm");
}

/** The day it is at home. Here and below, a home zone that does not exist counts as the browser's own. */
export function todayIso(homeTz: string, now: DateTime = DateTime.utc()): string {
  return now.setZone(usableZone(homeTz)).toISODate() as string;
}

/** Infinity for a date that cannot be read, so it never counts as urgent. */
export function daysUntil(iso: string, homeTz: string, now: DateTime = DateTime.utc()): number {
  const zone = usableZone(homeTz);
  const target = readDate(iso)?.setZone(zone).startOf("day");
  if (!target) return Infinity;
  const today = now.setZone(zone).startOf("day");
  return Math.round(target.diff(today, "days").days);
}

/** Whole days at home until a deadline ends. One without a time ends with its day in its own zone. */
export const daysToDeadline = (deadline: Deadline, homeTz: string, now?: DateTime): number =>
  daysUntil(completeDeadline(deadline, homeTz).at, homeTz, now);

export function isPastDate(isoDate: string, homeTz: string, now: DateTime = DateTime.utc()): boolean {
  const zone = usableZone(homeTz);
  const day = readDate(isoDate, zone);
  return !!day && day < now.setZone(zone).startOf("day");
}

export type Urgency = "overdue" | "urgent" | "soon" | "later";
export function urgency(daysLeft: number): Urgency {
  if (daysLeft < 0) return "overdue";
  if (daysLeft < 2) return "urgent";
  if (daysLeft < 7) return "soon";
  return "later";
}

/** The day of a stored date or time in a zone; null for what cannot be read. */
export function dayIn(value: unknown, tz: string): ISODate | null {
  return readDate(value, usableZone(tz))?.toISODate() ?? null;
}

/** Whole calendar days from `today` to `day`, less than 0 for a day that is over. Counted without a zone,
 * so a change of the clocks in between makes no difference. Infinity when a day cannot be read. */
export function daysFrom(today: string, day: string): number {
  const from = readDate(today)?.startOf("day");
  const to = readDate(day)?.startOf("day");
  return from && to ? Math.round(to.diff(from, "days").days) : Infinity;
}

/** A time for something of which only the day is known: noon in UTC, which `dayOf` reads back as that day in every zone. */
export const dayAsInstant = (day: ISODate): ISODateTime => `${day}T12:00:00.000Z`;

/** The day that a time from `dayAsInstant` stands for, null for every other one. */
function dayAlone(at: unknown): ISODate | null {
  // Read in UTC, a bare date is midnight. At home it could be noon in UTC: in Auckland, half the year.
  const utc = readDate(at);
  if (!utc || +utc !== +utc.startOf("day").set({ hour: 12 })) return null;
  // Noon without a zone is noon at home, where somebody wrote it down. It is another moment in another zone.
  return +utc === +(readDate(at, "utc+1") ?? NaN) ? utc.toISODate() : null;
}

/** The day of a stored time at home. A bare date and a time from `dayAsInstant` are that day, whatever the zone. */
export const dayOf = (at: unknown, homeTz: string): ISODate | null => dayAlone(at) ?? dayIn(at, homeTz);

const HALF_A_DAY = 12 * 60 * 60 * 1000;

/** That day and the time itself, for whoever reads many of them: each is read once. The zone must be one that exists. */
export function dayAndTime(at: unknown, zone: string): { day: ISODate; time: number } | null {
  const dt = readDate(at, zone);
  if (!dt) return null;
  const time = dt.toMillis();
  // Only what stands at noon in UTC can be a day without a time. In Auckland, a bare date can stand there too.
  const day = (time - HALF_A_DAY) % (2 * HALF_A_DAY) === 0 ? dayOf(at, zone) : dt.toISODate();
  return day ? { day, time } : null;
}

/** How far away a day has to be before it is written with its year. */
const YEAR_FROM_DAYS = 300;

function dayInWords(day: string, today: string, format: string): string {
  const dt = readDate(day)?.setLocale("en-US");
  if (!dt) return rawDate(day);
  return dt.toFormat(Math.abs(daysFrom(today, day)) >= YEAR_FROM_DAYS ? `${format}, yyyy` : format);
}

/** A day in words, always in English like the rest of the app: "Mon, Dec 28". One that cannot be read shows as it is stored. */
export const dayLabel = (day: string, today: string): string => dayInWords(day, today, "ccc, LLL d");

/** `dayLabel` without the weekday, for a day inside a sentence: "Dec 28". */
export const shortDay = (day: string, today: string): string => dayInWords(day, today, "LLL d");

/** The days next to today, by how far away they are. */
const NEAR_DAYS: Record<number, string> = { [-1]: "yesterday", 0: "today", 1: "tomorrow" };

function nearDay(day: ISODate, homeTz: string, now: DateTime): string {
  const today = todayIso(homeTz, now);
  return NEAR_DAYS[daysFrom(today, day)] ?? dayLabel(day, today);
}

/** A stored time at home. One without a zone is a time at home, as `dayOf` has it. Null for a bare date, which has no time, and for
 * what cannot be read. */
function timeAtHome(at: unknown, homeTz: string): DateTime | null {
  return hasTime(at) ? readDate(at, usableZone(homeTz)) : null;
}

/** The day of a stored time in words: "today", "yesterday", "tomorrow", or as in `dayLabel`. It is the day that
 * `dayOf` gives, so a day stored without a time stays that day. What cannot be read shows as it is stored. */
export function dayWords(at: string, homeTz: string, now: DateTime): string {
  const day = dayOf(at, homeTz);
  return day ? nearDay(day, homeTz, now) : rawDate(at);
}

/** The time of day at home: "08:13". Empty for a bare date and for what cannot be read. */
export const timeOf = (at: string, homeTz: string): string => timeAtHome(at, homeTz)?.setLocale("en-US").toFormat("HH:mm") ?? "";

/** The day and the time at home, joined by a word. A bare date is its day alone. */
function withTime(at: string, word: "at" | "by", homeTz: string, now: DateTime): string {
  const day = timeAtHome(at, homeTz)?.toISODate();
  return day ? `${nearDay(day, homeTz, now)} ${word} ${timeOf(at, homeTz)}` : dayWords(at, homeTz, now);
}

/** When something happened: "today at 08:13". A day stored without a time, from `dayAsInstant` or as a bare date, is that
 * day alone, so that no line shows a time that nobody wrote down. */
export const atWords = (at: string, homeTz: string, now: DateTime): string =>
  (dayAlone(at) ? dayWords(at, homeTz, now) : withTime(at, "at", homeTz, now));

/** By when something is planned: "tomorrow by 09:00". It names the time also at noon in UTC, which is an ordinary time for
 * a plan, 21:00 in Seoul, and the day is the one that goes with it at home. */
export const byWords = (at: string, homeTz: string, now: DateTime): string => withTime(at, "by", homeTz, now);

/** The place in the name of a zone: "Buenos Aires" for America/Argentina/Buenos_Aires. Empty when a record holds no zone. */
export const placeOf = (tz: string): string => rawDate(tz).replace(/^.*\//, "").replace(/_/g, " ");
