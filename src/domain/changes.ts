import { sameJson, type Json } from "./json";
import { isRow } from "./profile";
import { logOf, timeOfEntry } from "./status";
import type { ActivityEntry } from "./types";

export const STAGE_FIELDS = ["statusId", "maxStageRank", "appliedAt", "appliedDayUnknown", "closedAt", "closedReasonId"] as const;
export const STEP_FIELDS = ["nextAction", "nextActionDue", "nextActionWaiting"] as const;
/** The fields of a job that change together or not at all. Every other field stands alone. */
export const FIELD_GROUPS = [STAGE_FIELDS, STEP_FIELDS] as const;
/** The groups that hold these fields, each once. A field that stands alone is a group of its own. */
const groupsOf = (names: string[]): (readonly string[])[] =>
  [...new Set(names.map((name) => FIELD_GROUPS.find((group: readonly string[]) => group.includes(name)) ?? [name]))];

/** What one action changed in one record: enough to take that back and nothing else. */
export interface FieldChange {
  fields: Record<string, { from: Json | undefined; to: Json | undefined }>;
  /** What the action left in the other fields of each group that `fields` names a part of. */
  beside?: Record<string, Json | undefined>;
  /** The entry the action added to the log, and those that the limit of the log took out for it, in their order. `behind`:
   * how many entries stood behind each of those, without the ones that stand behind the entry of the action, given only
   * where their times do not tell their place. `later`: how many other changes of stage the log held right after the
   * action, from the time of the entry on as `movesSince` counts them. Missing: none. */
  activity?: { entry: ActivityEntry; dropped?: ActivityEntry[]; behind?: number[]; later?: number };
}
type EntryChange = NonNullable<FieldChange["activity"]>;

/** The log goes by its entries, and the time of the last write is the writer's: neither is a field of a change. */
const NO_FIELDS: PropertyKey[] = ["activity", "updatedAt"];

/** The places of the entries of a log that the other does not hold, each as often as it is missing there. Of several that
 * are alike, the earlier ones: they are the first to go out of a full log. */
function missing(log: ActivityEntry[], other: ActivityEntry[]): number[] {
  const left = [...other].reverse(); // both backwards, so that the twin of an entry is nearly always the first
  const places: number[] = [];
  for (let place = log.length - 1; place >= 0; place--) {
    const twin = left.findIndex((entry) => sameJson(entry, log[place]));
    if (twin < 0) places.unshift(place);
    else left.splice(twin, 1);
  }
  return places;
}

/** The last place of an entry in a log, -1 where the log does not hold it. */
const lastPlaceOf = (log: ActivityEntry[], entry: ActivityEntry): number => log.map((held) => sameJson(held, entry)).lastIndexOf(true);

/** How much older than the entry of an action a later one can look. A day without a time stands at noon in UTC, which is up
 * to 26 hours after that day began, so what is done by hand on that day can bear an earlier time than an import before it. */
const LOOKS_OLDER = 26 * 60 * 60 * 1000;

/** How many changes of stage a log holds from the time of an entry on, without that entry itself. They go by their time and
 * not by their place, since an import and a mail sort the log: they put it in order by day and keep the stored order within
 * a day. */
function movesSince(log: ActivityEntry[], entry: ActivityEntry): number {
  const own = lastPlaceOf(log, entry), from = timeOfEntry(entry) - LOOKS_OLDER;
  return log.filter((held, place) => held?.type === "status" && place !== own && timeOfEntry(held) >= from).length;
}

/** Whether a job went on after an action: its log holds more changes of stage from then on than right after the action. */
const wentOn = (log: ActivityEntry[], { entry, later = 0 }: EntryChange): boolean => movesSince(log, entry) > later;

/** A log without the entry of an action. What the limit took out for it comes back, each before the first entry that is not
 * older, or where `behind` says. A log that does not hold the entry any more stays as it is.
 *
 * So a full log can lose a little when actions are taken back out of order. If the limit took the entry of the first out for
 * the second, and the first is taken back before the second, then the entry of the first comes in again with the second,
 * although it was taken back, and the old note that had to go for the first stays away. */
function logWithout(log: ActivityEntry[], { entry, dropped = [], behind }: EntryChange): ActivityEntry[] {
  const place = lastPlaceOf(log, entry);
  if (place < 0) return log;
  const timed = (held: ActivityEntry) => ({ held, time: timeOfEntry(held) });
  const list = log.filter((_, i) => i !== place).map(timed);
  // From the last to the first, so that those of the same time keep their order. `end`: where the log ended before the action.
  for (let i = dropped.length - 1, end = place; i >= 0; i--, end++) {
    const back = timed(dropped[i]);
    const next = list.findIndex(({ time }) => time >= back.time);
    const byTime = next < 0 ? list.length : next;
    list.splice(behind ? Math.max(0, end - behind[i]) : byTime, 0, back);
  }
  return list.map(({ held }) => held);
}

/** What an action made of a record: those of the named fields that differ, what stands beside them in their groups, and the
 * entry it added to the log. A group goes back whole, so whoever names one of its fields gets all of it, and the stage's
 * comes along with a change of stage in the log. */
export function changeOf<T extends object>(before: T, after: T, fields: (keyof T)[]): FieldChange {
  const was = logOf(before), is = logOf(after);
  const added = missing(is, was);
  if (added.length > 1) throw new Error("An action adds at most one entry to the activity.");
  const moved = added.some((place) => is[place]?.type === "status");
  const named = groupsOf([...(fields as string[]), ...(moved ? STAGE_FIELDS : [])]).flat() as (keyof T)[];
  const differ = named.filter((name) => !NO_FIELDS.includes(name) && !sameJson(before[name], after[name]));
  const others = groupsOf(differ as string[]).flat().filter((name) => !differ.includes(name as keyof T));
  const change = {
    fields: Object.fromEntries(differ.map((name) => [name, { from: before[name], to: after[name] }])),
    ...(others.length > 0 ? { beside: Object.fromEntries(others.map((name) => [name, after[name as keyof T]])) } : {}),
  } as FieldChange;
  if (added.length === 0) return change;
  const entry = is[added[0]], later = movesSince(is, entry);
  const activity: EntryChange = { entry, ...(later > 0 ? { later } : {}) };
  const places = missing(was, is);
  if (places.length === 0) return { ...change, activity };
  const dropped = places.map((place) => was[place]);
  if (sameJson(logWithout(is, { entry, dropped }), was)) return { ...change, activity: { ...activity, dropped } };
  // Counted from the place of the entry, the only one that is known once more was written.
  const upToEntry = was.length - (is.length - 1 - lastPlaceOf(is, entry));
  return { ...change, activity: { ...activity, dropped, behind: places.map((place) => upToEntry - 1 - place) } };
}

/** The record without that change. What was written since stays, and `kept` names the fields that it keeps from going back.
 * Each group goes back whole or not at all. A field that holds what it held before is back already. Where nothing goes back,
 * `next` is `current` itself, also with an empty `kept`.
 *
 * A change is taken back once. Where it holds only an entry, nothing in the record tells that it went back already, and a
 * second call would take out an entry of somebody else that is like its own. */
export function takeBack<T extends object>(current: T, { fields, beside = {}, activity }: FieldChange): { next: T; kept: string[] } {
  const next = { ...current } as Record<string, unknown>;
  const kept: string[] = [];
  const groups = groupsOf(Object.keys(fields)), back: typeof groups = []; // those of the change, and those this call puts back
  for (const group of groups) {
    const left = group.filter((name) => Object.hasOwn(fields, name) && !sameJson(next[name], fields[name].from));
    if (left.length === 0) continue;
    const changedSince = left.some((name) => !sameJson(next[name], fields[name].to))
      || group.some((name) => Object.hasOwn(beside, name) && !sameJson(next[name], beside[name]))
      || (group === STAGE_FIELDS && activity !== undefined && wentOn(logOf(current), activity));
    if (changedSince) {
      kept.push(...left);
      continue;
    }
    for (const name of left) {
      if (fields[name].from === undefined) delete next[name];
      else next[name] = fields[name].from;
    }
    back.push(group);
  }
  if (activity && Array.isArray(next.activity)) {
    // A change of stage goes with the stage. One that the action wrote without touching the stage goes unless the job went
    // on. Any other entry tells of the whole action.
    const goes = activity.entry.type === "status"
      ? back.includes(STAGE_FIELDS) || (!groups.includes(STAGE_FIELDS) && !wentOn(next.activity, activity))
      : groups.length === 0 || (back.length > 0 && kept.length === 0);
    if (goes) next.activity = logWithout(next.activity, activity);
  }
  const isSame = back.length === 0 && next.activity === (current as { activity?: unknown }).activity;
  return { next: isSame ? current : next as T, kept };
}

/** `undefined` in a stored change, because storage has no word for it. */
const NONE = { none: true };
const toStored = (value: Json | undefined): Json => (value === undefined ? NONE : value);
const fromStored = (stored: Json): Json | undefined => (sameJson(stored, NONE) ? undefined : stored);

/** The same names, each with what `turn` makes of its value. */
const mapValues = <A, B>(row: Record<string, A>, turn: (value: A) => B): Record<string, B> =>
  Object.fromEntries(Object.entries(row).map(([name, value]) => [name, turn(value)]));

/** A change as storage can hold it. `readChange` reads it back. */
export function storeChange({ fields, beside, activity }: FieldChange): Json {
  const stored = mapValues(fields, ({ from, to }) => ({ from: toStored(from), to: toStored(to) }));
  return JSON.parse(JSON.stringify({ fields: stored, beside: beside && mapValues(beside, toStored), activity })) as Json;
}

/** Names and what they hold. Writing to `__proto__` would reach into the record itself, so no field has that name. */
const isNamed = (part: unknown): part is Record<string, Json> => isRow(part) && !Object.hasOwn(part, "__proto__");

/** A stored change, null for anything else. What the limit took out of a log is taken as it is: an import may have left
 * anything in there. */
export function readChange(raw: unknown): FieldChange | null {
  if (!isRow(raw)) return null;
  const { fields, beside, activity } = raw as { fields?: unknown; beside?: unknown; activity?: unknown };
  if (!isNamed(fields) || !Object.values(fields).every((field) => isRow(field) && "from" in field && "to" in field)) return null;
  if (beside !== undefined && !isNamed(beside)) return null;
  const change: FieldChange = {
    fields: mapValues(fields as Record<string, { from: Json; to: Json }>, ({ from, to }) => ({ from: fromStored(from), to: fromStored(to) })),
    ...(beside ? { beside: mapValues(beside, fromStored) } : {}),
  };
  if (activity === undefined) return change;
  if (!isRow(activity)) return null;
  const { entry, dropped, behind, later } = activity as { entry?: unknown; dropped?: unknown; behind?: unknown; later?: unknown };
  if (!isEntry(entry) || (dropped !== undefined && !Array.isArray(dropped))) return null;
  if (later !== undefined && typeof later !== "number") return null;
  const counts = Array.isArray(behind) && behind.length === dropped?.length && behind.every((count) => typeof count === "number");
  if (behind !== undefined && !counts) return null;
  return { ...change, activity: { entry, ...(dropped ? { dropped } : {}), ...(counts ? { behind } : {}), ...(later === undefined ? {} : { later }) } };
}

const isEntry = (entry: unknown): entry is ActivityEntry =>
  isRow(entry) && typeof (entry as ActivityEntry).at === "string" && typeof (entry as ActivityEntry).type === "string";
