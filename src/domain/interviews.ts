import { DateTime } from "luxon";
import { compareDates, formatForHome, rawAt, readDate, usableZone } from "./dates";
import type { Interview, ZonedInstant } from "./types";

export type Bucket = "today" | "thisWeek" | "nextWeek" | "later" | "unscheduled" | "past";
export const BUCKET_ORDER: Bucket[] = ["today", "thisWeek", "nextWeek", "later", "unscheduled", "past"];
export const BUCKET_LABELS: Record<Bucket, string> = {
  today: "Today", thisWeek: "This week", nextWeek: "Next week", later: "Later", unscheduled: "Not scheduled", past: "Past",
};

/** Buckets by the home-zone calendar: anything before now is past; weeks end on Sunday in the home zone.
 * A time that cannot be read is no time: the round counts as not scheduled. */
export function bucketFor(scheduledAt: ZonedInstant | undefined, homeTz: string, now: DateTime = DateTime.utc()): Bucket {
  // In a zone that does not exist no time is before or after another, and nothing would ever be past.
  const tz = usableZone(homeTz);
  const t = readDate(scheduledAt?.at)?.setZone(tz);
  if (!t) return "unscheduled";
  const local = now.setZone(tz);
  if (t < local) return "past";
  if (t.hasSame(local, "day")) return "today";
  const weekEnd = local.endOf("week");
  if (t <= weekEnd) return "thisWeek";
  if (t <= weekEnd.plus({ weeks: 1 })) return "nextWeek";
  return "later";
}

export function groupInterviews(interviews: Interview[], homeTz: string, now?: DateTime): Record<Bucket, Interview[]> {
  const groups: Record<Bucket, Interview[]> = { today: [], thisWeek: [], nextWeek: [], later: [], unscheduled: [], past: [] };
  for (const i of interviews) groups[bucketFor(i.scheduledAt, homeTz, now)].push(i);
  const byTime = (a: Interview, b: Interview) => compareDates(a.scheduledAt?.at, b.scheduledAt?.at);
  for (const b of BUCKET_ORDER) {
    if (b === "past") groups[b].sort((a, c) => byTime(c, a));
    else if (b === "unscheduled") groups[b].sort((a, c) => compareDates(a.createdAt, c.createdAt));
    else groups[b].sort(byTime);
  }
  return groups;
}

/** An application's rounds: scheduled ones in time order, then unscheduled by creation. */
export function roundsFor(applicationId: string, interviews: Interview[]): Interview[] {
  const time = (i: Interview) => (readDate(i.scheduledAt?.at) ? i.scheduledAt?.at : undefined);
  return interviews
    .filter((i) => i.applicationId === applicationId)
    .sort((a, b) => Number(!time(a)) - Number(!time(b)) || compareDates(time(a), time(b)) || compareDates(a.createdAt, b.createdAt));
}

export function formatSlot(scheduledAt: ZonedInstant | undefined, homeTz: string): string {
  if (!scheduledAt || !rawAt(scheduledAt)) return "Not scheduled";
  const f = formatForHome(scheduledAt, homeTz);
  return f.source ? `${f.home} · ${f.source} there` : f.home;
}
