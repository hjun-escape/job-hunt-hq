const KEY = "jhq.flow.titles";

/** Per-viewer convenience in localStorage, as the columns of the table are. Where nothing can be read, the titles are there. */
export function loadTitlesHidden(): boolean {
  try {
    return localStorage.getItem(KEY) === "hidden";
  } catch {
    return false;
  }
}
export function saveTitlesHidden(isHidden: boolean): void {
  try {
    if (isHidden) localStorage.setItem(KEY, "hidden");
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode or full: the choice just does not persist */
  }
}
