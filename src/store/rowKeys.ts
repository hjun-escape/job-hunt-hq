import { isRow } from "../domain/profile";

/** The rows of a list, such as the phone numbers of the profile, have no id, and two of them can be
 * alike. So that typing, saves and removals stay with the row they were meant for, a list has a key here for
 * each of its rows. Keys live in memory only: they are never stored, backed up or exported. */
const keys = new WeakMap<readonly unknown[], readonly number[]>();
let lastKey = 0;
export const newKey = (): number => ++lastKey;

export function rowKeys(rows: readonly unknown[]): readonly number[] {
  const its = keys.get(rows) ?? rows.map(newKey);
  keys.set(rows, its);
  return its;
}

/** Says which rows the ones of `rows`, a new list, are. */
export function withKeys<T>(rows: T[], its: readonly number[]): T[] {
  keys.set(rows, its);
  return rows;
}

/** The filled cells of a row, in whatever order storage returns them. A missing cell is the same as an empty one. */
const content = (row: unknown) => JSON.stringify(isRow(row)
  ? Object.entries(row).filter(([, value]) => value != null && value !== "").sort(([a], [b]) => (a < b ? -1 : 1))
  : row);
const contents = (rows: readonly unknown[]) => JSON.stringify(rows.map(content));

/** Gives the rows of a list that came from outside the keys of the rows they were before. Only a row whose
 * filled cells are all the same is the same row. Any other is a new one: a guess could put what someone types
 * in one row into another. */
export function adoptRows(before: readonly unknown[], now: readonly unknown[]): void {
  if (keys.has(now)) return;
  const [was, is] = [before.map(content), now.map(content)];
  // Rows that are alike: one that did not move is not taken for its twin.
  const match = is.map((one, i) => (was[i] === one ? i : -1));
  is.forEach((one, i) => { if (match[i] < 0) match[i] = was.findIndex((other, at) => other === one && !match.includes(at)); });
  const old = rowKeys(before);
  keys.set(now, match.map((at) => old[at] ?? newKey()));
}

/** The list a document holds under this name, if it does. */
function listOf(doc: object | null, name: string): unknown[] {
  const value = (doc as Record<string, unknown> | null)?.[name];
  return Array.isArray(value) ? value : [];
}

/** The documents this page sent to storage, each with the one it was to replace, newest first: the last one,
 * and those that a slow storage has not shown yet. */
let sent: object[] = [];

/** Says that `copy`, which goes to storage in place of `stored`, has the rows of `made`. */
export function sendRows(stored: object | null, made: object, copy: object): void {
  for (const name of Object.keys(copy)) withKeys(listOf(copy, name), rowKeys(listOf(made, name)));
  sent = [copy, ...(stored ? [stored] : []), ...sent];
}

/** `adoptRows` for every list of a document that came from storage. Storage shows this page's own save
 * before it has landed, and takes it back when it fails. The rows of those lists are known. */
export function adoptDocument(before: object | null, now: object): void {
  for (const name of Object.keys(now)) {
    const rows = listOf(now, name);
    const known = [before, ...sent].map((doc) => listOf(doc, name));
    adoptRows(known.find((list) => contents(list) === contents(rows)) ?? known[0], rows);
  }
  // Storage shows the saves in their order, so the ones before this one are done with. The answer to a read can be ahead of
  // that order. A row shown later in an older save then gets a new key until the newest one shows.
  const at = sent.findIndex((doc) => Object.keys(now).every((name) => contents(listOf(doc, name)) === contents(listOf(now, name))));
  if (at >= 0) sent = sent.slice(0, at + 2);
}
