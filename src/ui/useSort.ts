import type { SortDir } from "./sortRows";

export interface Sorting {
  sortKey: string;
  sortDir: SortDir;
}

/** What a Table needs to be sorted: the same column toggles direction, a new column starts ascending. Takes the state as `useState` or
 * `useAtEntry` give it. */
export function sortWith([{ sortKey, sortDir }, set]: [Sorting, (next: Sorting) => void]) {
  const onSort = (key: string) => set({ sortKey: key, sortDir: key === sortKey && sortDir === "asc" ? "desc" : "asc" });
  return { sortKey, sortDir, onSort };
}
