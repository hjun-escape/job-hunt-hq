import { DateTime } from "luxon";
import { browserTimeZone } from "./defaults";
import type { Deadline, ZonedInstant } from "./types";

export function isValidZone(tz: string): boolean {
  return DateTime.utc().setZone(tz).isValid;
}

/** The zone to work in: the first of `zones` that Luxon knows, or the browser's own. Imports and Claude
 * can store a zone that does not exist, such as KST. Pass the home zone after it to stand in. */
export function usableZone(...zones: unknown[]): string {
  return zones.find((zone): zone is string => typeof zone === "string" && isValidZone(zone)) ?? browserTimeZone();
}

/** Reads a stored date. Imports and Claude write records too, so a date field can hold anything:
 * the answer is null for whatever is not a readable ISO date. That includes numbers, though Luxon
 * would take 20261220 for a day. */
export function readDate(value: unknown, zone = "utc"): DateTime | null {
  if (typeof value !== "string") return null;
  const dt = DateTime.fromISO(value, { zone });
  return dt.isValid ? dt : null;
}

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

/** Orders stored dates by their text, for sorts that must survive a date that is not text. */
export const compareDates = (a: unknown, b: unknown): number => rawDate(a).localeCompare(rawDate(b));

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
  const dt = dateOnly ? parseLocal(value, tz).endOf("day") : parseLocal(value, tz);
  return { at: dt.toUTC().toISO() as string, tz, dateOnly };
}

export function makeZoned(value: string, tz: string): ZonedInstant {
  return { at: localToUtcIso(value, tz), tz };
}

export function formatInstant(iso: string, tz: string, opts: { dateOnly?: boolean } = {}): string {
  const dt = readDate(iso)?.setZone(tz);
  if (!dt?.isValid) return rawDate(iso);
  return opts.dateOnly ? dt.toFormat("yyyy-MM-dd (ccc)") : dt.toFormat("yyyy-MM-dd (ccc) HH:mm ZZZZ");
}

/** The day alone, for "Updated" columns and the like; an unreadable date shows as it is stored. */
export function formatDay(value: unknown, tz = "utc"): string {
  const dt = readDate(value)?.setZone(tz);
  return dt?.isValid ? dt.toFormat("yyyy-MM-dd") : rawDate(value) || "—";
}

export function formatForHome(z: ZonedInstant & { dateOnly?: boolean }, homeTz: string): { home: string; source: string | null } {
  if (!readDate(z.at)) return { home: rawAt(z), source: null };
  const tz = usableZone(z.tz, homeTz);
  if (z.dateOnly) return { home: formatInstant(z.at, tz, { dateOnly: true }), source: null };
  const here = usableZone(homeTz);
  return { home: formatInstant(z.at, here), source: tz !== here ? formatInstant(z.at, tz) : null };
}

export function toLocalInputValue(iso: string, tz: string, dateOnly: boolean): string {
  const dt = readDate(iso)?.setZone(tz);
  if (!dt?.isValid) return "";
  return dateOnly ? dt.toFormat("yyyy-MM-dd") : dt.toFormat("yyyy-MM-dd'T'HH:mm");
}

export function todayIso(homeTz: string, now: DateTime = DateTime.utc()): string {
  return now.setZone(homeTz).toISODate() as string;
}

/** Infinity for a date that cannot be read, so it never counts as urgent. */
export function daysUntil(iso: string, homeTz: string, now: DateTime = DateTime.utc()): number {
  const target = readDate(iso)?.setZone(homeTz).startOf("day");
  if (!target) return Infinity;
  const today = now.setZone(homeTz).startOf("day");
  return Math.round(target.diff(today, "days").days);
}

export function isPastDate(isoDate: string, homeTz: string, now: DateTime = DateTime.utc()): boolean {
  const day = readDate(isoDate, homeTz);
  return !!day && day < now.setZone(homeTz).startOf("day");
}

export type Urgency = "overdue" | "urgent" | "soon" | "later";
export function urgency(daysLeft: number): Urgency {
  if (daysLeft < 0) return "overdue";
  if (daysLeft < 2) return "urgent";
  if (daysLeft < 7) return "soon";
  return "later";
}
