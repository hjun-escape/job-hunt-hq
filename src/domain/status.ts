import { rawDate, readDate } from "./dates";
import type { ActivityEntry, Application, Settings, StatusEntry } from "./types";

export const ACTIVITY_CAP = 200;

/** A number as people and spreadsheets write one: "1.36", "+1.36", ".5", "5.", "1e3" or "5.3E-05", with blanks around it.
 * Each digit can stand in one place only, or a long row of them with a letter behind it would take seconds to refuse. */
const NUMBER = /^\s*[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?\s*$/i;

/** A stored number. Imports and Claude write records too, so its place can hold anything: a text that is a number counts as
 * that one, and what is no finite number as none. */
export function numberIn(value: unknown): number | undefined {
  const number = typeof value === "string" && NUMBER.test(value) ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

/** A stored stage rank, 0 where none can be read. */
export const rankOf = (value: unknown): number => numberIn(value) ?? 0;

/** A stored list, empty where a record holds none or something else. */
export const listOf = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);

export function findStatus(settings: Pick<Settings, "pickLists">, id: string): StatusEntry | undefined {
  return settings.pickLists.statuses.find((s) => s.id === id);
}

/** How far a stage says a job has come. A lost stage says nothing about that, also when it has a rank: one that was open or
 * won before keeps its own, so that it can go back. */
export const rankReached = (status: StatusEntry): number => (status.group === "lost" ? 0 : rankOf(status.stageRank));

/** The log of a record as an action or a page starts from it: the stored list, whatever it holds. What an import left in
 * its place is one note from the day the record was added. */
export function logOf({ activity, createdAt }: { activity?: unknown; createdAt?: unknown }): ActivityEntry[] {
  if (Array.isArray(activity)) return activity;
  const text = rawDate(activity);
  return text ? [{ at: createdAt as string, type: "note", text }] : [];
}

/** The time of an entry of a log, for its order. One that cannot be read counts as older than any other. */
export const timeOfEntry = (entry: ActivityEntry): number => Number(readDate(entry?.at) ?? 0);

/** A log of at most `ACTIVITY_CAP` entries, empty for what is no list; nothing else cuts it. The oldest entries that are no
 * change of stage go first, then the oldest changes of stage. The last in the list is the one just added, and stays
 * whatever its time. */
export function capLog(list: ActivityEntry[]): ActivityEntry[] {
  const entries = listOf(list);
  const over = entries.length - ACTIVITY_CAP;
  if (over <= 0) return entries;
  const inTurn = entries.slice(0, -1)
    .map((entry, place) => ({ place, move: Number(entry?.type === "status"), time: timeOfEntry(entry) }))
    .sort((a, b) => a.move - b.move || a.time - b.time);
  const gone = new Set(inTurn.slice(0, over).map(({ place }) => place));
  return entries.filter((_, place) => !gone.has(place));
}

export function appendActivity(app: Application, entry: Omit<ActivityEntry, "at">, now: string): Application {
  return { ...app, activity: capLog([...logOf(app), { at: now, ...entry }]), updatedAt: now };
}

export function applyStatusChange(app: Application, next: StatusEntry, now: string, note?: string): Application {
  if (next.id === app.statusId) return app;
  const entry: Omit<ActivityEntry, "at"> = { type: "status", from: app.statusId, to: next.id, ...(note ? { text: note } : {}) };
  const withLog = appendActivity(app, entry, now);
  const closing = next.group !== "open";
  const { closedAt: _closedAt, closedReasonId: _closedReasonId, ...rest } = withLog;
  return {
    ...rest,
    statusId: next.id,
    maxStageRank: Math.max(rankOf(app.maxStageRank), rankReached(next)),
    ...(closing ? { closedAt: now, ...(app.closedReasonId ? { closedReasonId: app.closedReasonId } : {}) } : {}),
  };
}
