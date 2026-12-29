import { DateTime } from "luxon";
import { followUpDue, type FollowUp } from "./contacts";
import { compareDates, completeDeadline, readDate, todayIso, usableZone } from "./dates";
import { bucketFor, bySlot, slotOf } from "./interviews";
import { companyName, progressOf, stageRules } from "./stage";
import type { Application, Contact, Interview, RecordSets, Settings } from "./types";

export type AgendaKind = "deadline" | "nextAction" | "interview";
export interface AgendaItem {
  kind: AgendaKind;
  /** ISO UTC instant used for ordering and display. */
  at: string;
  dateOnly: boolean;
  /** Source zone of a deadline or interview slot; absent for next-action dates (home zone). */
  tz?: string;
  applicationId: string;
  interviewId?: string;
  company: string;
  title: string;
  detail: string;
}
export type AgendaRecords = Pick<RecordSets, "applications" | "companies" | "contacts" | "interviews">;
export interface FollowUpFlag {
  contact: Contact;
  followUp: FollowUp;
}

function openStatusIds(settings: Settings): Set<string> {
  return new Set(settings.pickLists.statuses.filter((s) => s.group === "open").map((s) => s.id));
}
function roundLabel(settings: Settings, id: string): string {
  return settings.pickLists.roundTypes.find((r) => r.id === id)?.label ?? id;
}
const byTime = (a: AgendaItem, b: AgendaItem) => compareDates(a.at, b.at);

/** Spec §4: items dated inside [startOfToday, startOfToday + 7 days) in the home zone, one sorted list. */
export function dueThisWeek(records: AgendaRecords, settings: Settings, now: DateTime = DateTime.utc()): AgendaItem[] {
  const tz = usableZone(settings.homeTz);
  const start = now.setZone(tz).startOf("day");
  const end = start.plus({ days: 7 }).startOf("day"); // today can begin at 01:00, where the clocks change at midnight
  const inWindow = (t: DateTime | null | undefined): t is DateTime => !!t && t >= start && t < end;
  const open = openStatusIds(settings);
  const items: AgendaItem[] = [];
  for (const a of Object.values(records.applications)) {
    if (!open.has(a.statusId)) continue;
    const company = companyName(records.companies, a.companyId);
    const deadline = a.deadline && completeDeadline(a.deadline, tz);
    if (deadline && inWindow(readDate(deadline.at))) {
      items.push({ kind: "deadline", at: deadline.at, dateOnly: deadline.dateOnly, tz: deadline.tz, applicationId: a.id, company, title: a.title, detail: "Deadline" });
    }
    const due = readDate(a.nextActionDue, tz)?.startOf("day");
    if (inWindow(due)) items.push({ kind: "nextAction", at: due.toUTC().toISO() as string, dateOnly: true, applicationId: a.id, company, title: a.title, detail: `Next action: ${a.nextAction ?? "—"}` });
  }
  for (const i of Object.values(records.interviews)) {
    if (!i.scheduledAt || i.outcome !== "pending") continue;
    const a = records.applications[i.applicationId];
    if (!a) continue;
    const slot = slotOf(i.scheduledAt, tz);
    if (!inWindow(readDate(slot.at))) continue;
    items.push({ kind: "interview", at: slot.at, dateOnly: slot.dateOnly, tz: slot.tz, applicationId: i.applicationId, interviewId: i.id, company: companyName(records.companies, a.companyId), title: a.title, detail: roundLabel(settings, i.roundTypeId) });
  }
  return items.sort(byTime);
}

/** Spec §4: open applications with a next action due before today, or a passed deadline while `progressOf` says not applied:
 * a job moved to Applied on the board has no applied date. */
export function overdue(records: AgendaRecords, settings: Settings, now: DateTime = DateTime.utc()): AgendaItem[] {
  const tz = usableZone(settings.homeTz);
  const today = now.setZone(tz).startOf("day");
  const open = openStatusIds(settings);
  const rules = stageRules(settings);
  const items: AgendaItem[] = [];
  for (const a of Object.values(records.applications)) {
    if (!open.has(a.statusId)) continue;
    const company = companyName(records.companies, a.companyId);
    const due = readDate(a.nextActionDue, tz)?.startOf("day");
    if (due && due < today) {
      items.push({ kind: "nextAction", at: due.toUTC().toISO() as string, dateOnly: true, applicationId: a.id, company, title: a.title, detail: `Next action: ${a.nextAction ?? "—"}` });
    }
    const deadline = a.deadline && completeDeadline(a.deadline, tz);
    const end = readDate(deadline?.at);
    if (deadline && end && end < now && progressOf(a, rules) === "notApplied") {
      items.push({ kind: "deadline", at: deadline.at, dateOnly: deadline.dateOnly, tz: deadline.tz, applicationId: a.id, company, title: a.title, detail: "Deadline passed, not applied" });
    }
  }
  return items.sort(byTime);
}

/** Contacts due for a follow-up (spec §4), never-contacted first, then the longest-waiting. */
export function followUpFlags(records: AgendaRecords, settings: Settings, now: DateTime = DateTime.utc()): FollowUpFlag[] {
  const apps = Object.values(records.applications);
  const today = todayIso(settings.homeTz, now);
  const rank = (f: FollowUp) => f.daysSince ?? Number.MAX_SAFE_INTEGER;
  return Object.values(records.contacts)
    .map((contact) => ({ contact, followUp: followUpDue(contact, apps, settings.pickLists.statuses, settings.followUpCadenceDays, today) }))
    .filter((f) => f.followUp.due)
    .sort((a, b) => rank(b.followUp) - rank(a.followUp));
}

/** Pending, scheduled, not yet past — soonest first. Skips interviews whose application is gone when `applications` is given. */
export function upcomingInterviews(interviews: Interview[], homeTz: string, now: DateTime = DateTime.utc(), limit = 5, applications?: Record<string, Application>): Interview[] {
  const ahead = (i: Interview) => !["past", "unscheduled"].includes(bucketFor(i.scheduledAt, homeTz, now));
  return interviews
    .filter((i) => i.outcome === "pending" && ahead(i) && (!applications || i.applicationId in applications))
    .sort(bySlot(homeTz))
    .slice(0, limit);
}
