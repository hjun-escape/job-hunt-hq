import { sameJson } from "./json";
import { isRow } from "./profile";
import type { CollectionName, EntityMap, Profile, Settings } from "./types";

/** The fields of a document that the app works out by itself, so nobody's words are in them. */
const WORKED_OUT = ["updatedAt", "closedAt", "maxStageRank", "schemaVersion"];

/** What a field is by what it can hold. A tick is yes or no and nothing else. Where there are other answers beside a yes or a no, such
 * as null, it is a question. */
type KindOf<Held> = [Held] extends [boolean | undefined] ? "tick" : [Extract<Held, boolean>] extends [never] ? "other" : "question";
/** The names of the fields of this kind in a stored record, also in its parts and its lists. A record can take any name and still have
 * some of its own, as `Company.sponsorship` does. A name that stands for any name is none and would swallow those, so it goes before
 * they are collected, and what stands under it is looked into on its own. */
type NamesOf<Kind, T> = T extends readonly (infer Entry)[] ? NamesOf<Kind, Entry>
  : T extends object ? NamesIn<Kind, { [Name in keyof T as string extends Name ? never : Name]: T[Name] }> | (string extends keyof T ? NamesOf<Kind, T[keyof T]> : never) : never;
type NamesIn<Kind, Fields> = { [Name in keyof Fields]-?: (KindOf<Fields[Name]> extends Kind ? Name : never) | NamesOf<Kind, Fields[Name]> }[keyof Fields];
/** The list of the ticks in these records: each of them, and no other name. It goes by the name alone, so one that is a question in
 * another record cannot be in it, and that field needs another name. */
export type Ticks<Records> = { [Name in NamesOf<"tick", Records>]: Name extends NamesOf<"question", Records> ? "a question in another record" : true };
const TICKS: Ticks<EntityMap[CollectionName] | Settings | Profile> = { appliedDayUnknown: true, archived: true, dateOnly: true, done: true, nextActionWaiting: true };
/** Whether a field of a record says what it says when it is missing: a tick that is not set, and a policy that nobody knows. In
 * any other field, also in one that nobody knows, `false` is somebody's No. */
const isUsual = (name: string, value: unknown): boolean => (value === false && Object.hasOwn(TICKS, name)) || (name === "policy" && value === "unknown");

/** What a value says. Nothing at all is said in several ways: null, "", a list or a record with nothing in it, and what `isUsual` in
 * a field. A row of a list that says nothing is none. */
function said(value: unknown): unknown {
  if (Array.isArray(value)) {
    const entries = value.map(said).filter((entry) => entry !== undefined);
    return entries.length > 0 ? entries : undefined;
  }
  if (isRow(value)) {
    const fields = Object.entries(value).map(([name, held]) => [name, isUsual(name, held) ? undefined : said(held)]).filter(([, held]) => held !== undefined);
    return fields.length > 0 ? Object.fromEntries(fields) : undefined;
  }
  return value === null || value === "" ? undefined : value;
}

/** A field of a record, nothing where there is no record. A name can be one that every object has, such as "constructor". */
const fieldOf = (value: unknown, name: string): unknown => (isRow(value) && Object.hasOwn(value, name) ? (value as Record<string, unknown>)[name] : undefined);
const namesOf = (...values: unknown[]): string[] => [...new Set(values.flatMap((value) => (isRow(value) ? Object.keys(value) : [])))];

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Whether both are of this kind, where nothing is an empty one of any kind. */
const areBoth = (is: (value: unknown) => boolean, a: unknown, b: unknown): boolean => [a, b].every((value) => value === undefined || is(value));

/** Whether `next` goes over something in `held` that is in none of `known`. */
function goesOver(held: unknown, next: unknown, known: unknown[]): boolean {
  if (sameJson(next, held) || known.some((one) => sameJson(one, held))) return false;
  if (areBoth(isRow, held, next)) return namesOf(held, next).some((name) => goesOver(fieldOf(held, name), fieldOf(next, name), known.map((one) => fieldOf(one, name))));
  if (areBoth(Array.isArray, held, next)) return listGoesOver(listOf(held), listOf(next), ...known.map(listOf));
  return true;
}

const idOf = (entry: unknown): unknown => {
  const id = fieldOf(entry, "id");
  return typeof id === "string" || typeof id === "number" ? id : undefined;
};
/** The same text for all that `sameJson` calls the same. */
const contentOf = (entry: unknown): string =>
  JSON.stringify(entry, (_, value: unknown) => (isRow(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

/** The entries of lists, side by side. One with an id is the same one wherever that id stands: `same` has it of each list. Any
 * other, and one whose id stands twice in a list, is known by all that it says, and of those that are alike only the number
 * counts: `alike` has each of them, and how many there are in each list. The order says nothing. */
function sideBySide(lists: unknown[][]): { same: unknown[][]; alike: { entry: unknown; counts: number[] }[] } {
  const withId = (id: unknown) => lists.map((list) => list.filter((entry) => idOf(entry) === id));
  const ids = new Set([...new Set(lists.flat().map(idOf))].filter((id) => id !== undefined && withId(id).every((entries) => entries.length < 2)));
  const alike = new Map<string, { entry: unknown; counts: number[] }>();
  lists.forEach((list, place) => {
    for (const entry of list) if (!ids.has(idOf(entry))) {
      const content = contentOf(entry), found = alike.get(content) ?? { entry, counts: lists.map(() => 0) };
      found.counts[place]++;
      alike.set(content, found);
    }
  });
  return { same: [...ids].map((id) => withId(id).map(([entry]) => entry)), alike: [...alike.values()] };
}

/** What to take of others, known by the same names, along a change. */
interface Take {
  /** Where the change did nothing, and what stands there. */
  kept: (is: unknown, others: unknown[]) => unknown;
  /** Where it put something else. */
  changed: (would: unknown, others: unknown[]) => unknown;
  /** How many entries of those that are alike, by how many there were, there are, and the others have. */
  many: (is: number, would: number, others: number[]) => number;
}

/** Follows a change from `held` to `next` down to its smallest parts, and puts together what to `take` of the others there. */
function along(held: unknown, next: unknown, others: unknown[], take: Take): unknown {
  const isThere = held !== undefined || next !== undefined;
  if (isThere && areBoth(isRow, held, next)) {
    return Object.fromEntries(namesOf(held, next, ...others).map((name) => [name, along(fieldOf(held, name), fieldOf(next, name), others.map((one) => fieldOf(one, name)), take)]));
  }
  if (!isThere || !areBoth(Array.isArray, held, next)) return sameJson(held, next) ? take.kept(held, others) : take.changed(next, others);
  const { same, alike } = sideBySide([held, next, ...others].map(listOf));
  return [
    ...same.map(([is, would, ...ones]) => along(is, would, ones, take)),
    ...alike.flatMap(({ entry, counts: [is, would, ...ones] }) => Array.from({ length: Math.max(0, take.many(is, would, ones)) }, () => entry)),
  ];
}

/** `goesOver` for lists. */
function listGoesOver(held: unknown[], next: unknown[], ...known: unknown[][]): boolean {
  const { same, alike } = sideBySide([held, next, ...known]);
  // Of those that are alike, more go than anybody knows of, or one comes back that is gone from the storage.
  return same.some(([is, would, ...were]) => goesOver(is, would, were))
    || alike.some(({ counts: [is, would, ...were] }) => is - would > Math.max(...were) || (would > is && is < Math.min(...were)));
}

/** Whether a change replaces something that the person has not seen: a field where `next`, which is to be stored, differs from
 * `held`, which the storage holds, and that from `seen`, which the page showed them. `mine` is what this window stored last. Late
 * news of an older save of its own can take that from the page again, but nobody else has written it.
 *
 * Parts that are records themselves, and entries with an id, are compared field by field. A list loses something when `next`
 * lacks an entry that is new in `held`, or has one again that is gone from there. Give all of them as they come out of `whole`:
 * what was only completed is no change by somebody. */
export function replacesUnseen(seen: object, held: object, next: object, mine?: object): boolean {
  const known = (mine ? [seen, mine] : [seen]).map(said), [is, would] = [said(held), said(next)];
  return namesOf(is, would).some((name) => !WORKED_OUT.includes(name) && goesOver(fieldOf(is, name), fieldOf(would, name), known.map((one) => fieldOf(one, name))));
}

/** The fields in which two documents differ. */
export const changedFields = (from: object, to: object): string[] => namesOf(from, to).filter((name) => !sameJson(fieldOf(from, name), fieldOf(to, name)));

/** What somebody sees of a document while a change of theirs, from `held` to `next`, is on its way: what the page has by `now`. But
 * a box shows no news in the meantime, so where the change is, it is what they saw `then`, when they made it. */
export const seenDuring = (then: object, now: object, held: object, next: object): object => (said(along(said(held), said(next), [then, now].map(said), {
  kept: (_, [, nowThere]) => nowThere,
  changed: (_, [thenThere]) => thenThere,
  many: (is, would, [thenThere, nowThere]) => (is === would ? nowThere : thenThere),
})) ?? {}) as object;

/** What somebody knows after a change of their own, from `held` to `next`: that change, on what they knew before. `known` is all of
 * that, and what they were shown is the first. What stood in `held` unseen is not in it, although it was stored again. */
export const withChange = (known: unknown[], held: unknown, next: unknown): unknown => said(along(said(held), said(next), known.map(said), {
  kept: (is, ones) => (ones.some((one) => sameJson(one, is)) ? is : ones[0]),
  changed: (would) => would,
  // As many of those that were there as anybody knew of, and what the change did to them.
  many: (is, would, ones) => Math.min(Math.max(is, Math.min(...ones)), Math.max(...ones)) + would - is,
}));
