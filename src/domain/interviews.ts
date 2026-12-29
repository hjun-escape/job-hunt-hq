import { DateTime } from "luxon";
import { compareDates, completeDeadline, dayIn, formatForHome, rawAt, readDate, usableZone } from "./dates";
import { listOf } from "./status";
import type { Deadline, Interview, ISODate, ZonedInstant } from "./types";

export type Bucket = "today" | "thisWeek" | "nextWeek" | "later" | "unscheduled" | "past";
export const BUCKET_ORDER: Bucket[] = ["today", "thisWeek", "nextWeek", "later", "unscheduled", "past"];
export const BUCKET_LABELS: Record<Bucket, string> = {
  today: "Today", thisWeek: "This week", nextWeek: "Next week", later: "Later", unscheduled: "Not scheduled", past: "Past",
};

/** When a round is, for the lists. The tracker always stores a time, an import can leave it out, or mark the round as a day
 * alone: it is that whole day in its own zone then, as for a deadline, `dateOnly` is true and `at` is the end of the day.
 * A time without a zone is one in the zone of the round. */
export const slotOf = (scheduledAt: (ZonedInstant & { dateOnly?: boolean }) | undefined, homeTz: string): Deadline =>
  completeDeadline({ ...scheduledAt, dateOnly: !!scheduledAt?.dateOnly } as Deadline, homeTz);

/** The day of a round that is a day alone, in its own zone. Empty for one that has a time, and for what nobody can read. */
export function dayAloneOf(scheduledAt: ZonedInstant | undefined, homeTz: string): ISODate | "" {
  const { at, tz, dateOnly } = slotOf(scheduledAt, homeTz);
  return (dateOnly && dayIn(at, usableZone(tz, homeTz))) || "";
}

/** Orders rounds by time. One without a time comes at the end of its day. */
export const bySlot = (homeTz: string) => (a: Interview, b: Interview): number =>
  compareDates(slotOf(a.scheduledAt, homeTz).at, slotOf(b.scheduledAt, homeTz).at);

/** The end of a day or a week, taken from its start: where the clocks go back at midnight, Luxon takes any later time of it an
 * hour into the next one. */
const endOf = (time: DateTime, unit: "day" | "week"): DateTime => time.startOf(unit).endOf(unit);

/** Buckets by the home-zone calendar: anything before now is past; weeks end on Sunday in the home zone.
 * A round without a time stands under the day that its line names, until that day is over in its own zone.
 * A time that cannot be read is no time: the round counts as not scheduled. */
export function bucketFor(scheduledAt: ZonedInstant | undefined, homeTz: string, now: DateTime = DateTime.utc()): Bucket {
  // In a zone that does not exist no time is before or after another, and nothing would ever be past.
  const tz = usableZone(homeTz);
  const end = readDate(slotOf(scheduledAt, tz).at), day = dayAloneOf(scheduledAt, tz);
  const t = day ? readDate(day, tz) : end?.setZone(tz);
  if (!end || !t) return "unscheduled";
  const local = now.setZone(tz);
  if (end < local) return "past";
  if (t <= endOf(local, "day")) return "today";
  if (t <= endOf(local, "week")) return "thisWeek";
  if (t <= endOf(local.plus({ weeks: 1 }), "week")) return "nextWeek";
  return "later";
}

export function groupInterviews(interviews: Interview[], homeTz: string, now?: DateTime): Record<Bucket, Interview[]> {
  const groups: Record<Bucket, Interview[]> = { today: [], thisWeek: [], nextWeek: [], later: [], unscheduled: [], past: [] };
  for (const i of interviews) groups[bucketFor(i.scheduledAt, homeTz, now)].push(i);
  const byTime = bySlot(homeTz);
  for (const b of BUCKET_ORDER) {
    if (b === "past") groups[b].sort((a, c) => byTime(c, a));
    else if (b === "unscheduled") groups[b].sort((a, c) => compareDates(a.createdAt, c.createdAt));
    else groups[b].sort(byTime);
  }
  return groups;
}

/** An application's rounds: scheduled ones in time order, one without a time at the end of its day, then unscheduled by creation. */
export function roundsFor(applicationId: string, interviews: Interview[], homeTz: string): Interview[] {
  const time = (i: Interview) => {
    const { at } = slotOf(i.scheduledAt, homeTz);
    return readDate(at) ? at : undefined;
  };
  return interviews
    .filter((i) => i.applicationId === applicationId)
    .sort((a, b) => Number(!time(a)) - Number(!time(b)) || compareDates(time(a), time(b)) || compareDates(a.createdAt, b.createdAt));
}

export function formatSlot(scheduledAt: ZonedInstant | undefined, homeTz: string): string {
  if (!scheduledAt || !rawAt(scheduledAt)) return "Not scheduled";
  const f = formatForHome(scheduledAt, homeTz);
  return f.source ? `${f.home} · ${f.source} there` : f.home;
}

/** How much of its checklist is done, "2/5". Empty for a round without one, also where an import left the list out. */
export function prepDone({ prepChecklist }: Interview): string {
  const items = listOf(prepChecklist);
  return items.length ? `${items.filter((c) => c.done).length}/${items.length}` : "";
}
