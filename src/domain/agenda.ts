import { DateTime } from "luxon";
import { followUpDue, type FollowUp } from "./contacts";
import { todayIso, usableZone } from "./dates";
import type { Contact, RecordSets, Settings } from "./types";

export type AgendaRecords = Pick<RecordSets, "applications" | "companies" | "contacts" | "interviews">;
export interface FollowUpFlag {
  contact: Contact;
  followUp: FollowUp;
}

/** Contacts due for a follow-up (spec §4), never-contacted first, then the longest-waiting. */
export function followUpFlags(records: AgendaRecords, settings: Settings, now: DateTime = DateTime.utc()): FollowUpFlag[] {
  const apps = Object.values(records.applications);
  const today = todayIso(usableZone(settings.homeTz), now);
  const rank = (f: FollowUp) => f.daysSince ?? Number.MAX_SAFE_INTEGER;
  return Object.values(records.contacts)
    .map((contact) => ({ contact, followUp: followUpDue(contact, apps, settings.pickLists.statuses, settings.followUpCadenceDays, today) }))
    .filter((f) => f.followUp.due)
    .sort((a, b) => rank(b.followUp) - rank(a.followUp));
}
