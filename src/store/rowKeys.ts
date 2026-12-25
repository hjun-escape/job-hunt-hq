/** The rows of a list, such as the phone numbers of the profile, have no id, and two of them can be
 * alike. So that typing, saves and removals stay with the row they were meant for, each row object has a
 * key here. Keys live in memory only: they are never stored, backed up or exported. */
const keys = new WeakMap<object, number>();
let lastKey = 0;

export function rowKey(row: object): number {
  const key = keys.get(row) ?? ++lastKey;
  keys.set(row, key);
  return key;
}

/** Says that `now`, a new object, is still the row `was`. */
export function stillRow<T extends object>(was: object, now: T): T {
  keys.set(now, rowKey(was));
  return now;
}

/** The filled cells of a row. A missing cell is the same as an empty one. */
const cells = (row: object) =>
  new Map(Object.entries(row).filter(([, value]) => value != null && value !== "").map(([name, value]) => [name, JSON.stringify(value)]));

/** The same for rows with the same cells, whatever order storage returns those in. */
const content = (row: object) => JSON.stringify([...cells(row)].sort());

const NONE = -1;

/** How many filled cells `now` has kept of `was`, or NONE when it is more likely another row. */
function cellsKept(was: object, now: object): number {
  const [old, fresh] = [cells(was), cells(now)];
  const kept = [...old].filter(([name, value]) => fresh.get(name) === value).length;
  const added = [...fresh.keys()].filter((name) => !old.has(name)).length;
  const onlyFilledIn = old.size === 0;
  const oneCellChanged = old.size === 1 && added === 0;
  return kept > 0 || onlyFilledIn || oneCellChanged ? kept : NONE;
}

/** Which rows that have been matched are the neighbours of row `i`. */
function neighbours(matched: number[], i: number): string {
  const known = (at: number) => at !== NONE;
  return `${matched.slice(0, i).reverse().find(known)} ${matched.slice(i + 1).find(known)}`;
}

/** Gives rows that came from outside, as new objects, the keys of the rows they were before.
 * Their content has to tell. A changed row counts as the same one only between the same neighbours: one
 * that has moved as well may be another row, and typing must never end up in another row. */
export function adoptRows(before: object[], now: object[]): void {
  if (now.every((row) => keys.has(row))) return;
  const old = before.map(rowKey);
  const match = now.map((row) => old.indexOf(keys.get(row) ?? NONE));
  const open = () => [...now.keys()].filter((i) => match[i] === NONE && !keys.has(now[i]));
  const free = () => [...old.keys()].filter((at) => !match.includes(at));
  const [was, is] = [before.map(content), now.map(content)];
  // Rows that are alike: one that did not move is not taken for its twin.
  for (const i of open()) if (was[i] === is[i] && !match.includes(i)) match[i] = i;
  for (const i of open()) match[i] = free().find((at) => was[at] === is[i]) ?? NONE;

  const settled = old.map((_, at) => (match.includes(at) ? at : NONE));
  const pairs = open().flatMap((i) => free()
    .filter((at) => neighbours(match, i) === neighbours(settled, at))
    .map((at) => ({ i, at, kept: cellsKept(before[at], now[i]) }))
    .filter(({ kept }) => kept !== NONE));
  // The most alike first. Among equals the sort keeps the order of the list.
  pairs.sort((a, b) => b.kept - a.kept);
  for (const { i, at } of pairs) if (match[i] === NONE && !match.includes(at)) match[i] = at;

  now.forEach((row, i) => (match[i] === NONE ? rowKey(row) : stillRow(before[match[i]], row)));
}

/** The rows a document holds under this name, if it is a list of them. */
function rowsOf(doc: object | null, name: string): object[] {
  const value = (doc as Record<string, unknown> | null)?.[name];
  return Array.isArray(value) && value.every((row) => typeof row === "object" && row !== null) ? value : [];
}

/** The document this page sent to storage last, and the one that was to replace. */
let sent: object[] = [];

/** Says that `copy`, which goes to storage in place of `stored`, has the rows of `made`. */
export function sendRows(stored: object | null, made: object, copy: object): void {
  for (const name of Object.keys(copy)) rowsOf(copy, name).forEach((row, i) => stillRow(rowsOf(made, name)[i], row));
  sent = stored ? [copy, stored] : [copy];
}

/** `adoptRows` for every list of a document that came from storage. Storage shows this page's own save
 * before it has landed, and takes it back when it fails. Those lists are known, so nothing is guessed. */
export function adoptDocument(before: object | null, now: object): void {
  for (const name of Object.keys(now)) {
    const rows = rowsOf(now, name);
    const whole = rows.map(content).join();
    const known = [before, ...sent].map((doc) => rowsOf(doc, name)).find((list) => list.map(content).join() === whole);
    adoptRows(known ?? rowsOf(before, name), rows);
  }
}
