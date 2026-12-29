/** What storage can hold. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** The names that hold something: storage has no `undefined`, so a name that holds it is missing there. */
const namesOf = (value: object): string[] => Object.keys(value).filter((name) => (value as Record<string, unknown>)[name] !== undefined);

/** Whether two values are the same by content. The order of names does not count, the order of a list does. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, place) => sameJson(value, b[place]));
  }
  const names = namesOf(a);
  return names.length === namesOf(b).length
    && names.every((name) => Object.hasOwn(b, name) && sameJson((a as Record<string, unknown>)[name], (b as Record<string, unknown>)[name]));
}
