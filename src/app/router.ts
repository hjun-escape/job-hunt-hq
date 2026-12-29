import { useMemo, useSyncExternalStore } from "react";

export interface Route {
  path: string;
  parts: string[];
  query: URLSearchParams;
}

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment; // a malformed escape must not blank the page
  }
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [pathPart, queryPart = ""] = raw.split("?");
  const parts = pathPart.split("/").filter(Boolean).map(decode);
  return { path: "/" + parts.join("/"), parts, query: new URLSearchParams(queryPart) };
}

export function navigate(to: string): void {
  window.location.hash = to.startsWith("#") ? to : `#${to}`;
}

/** The name of the mark that each entry of the history gets, to know it again after Back and Forward. */
const MARK = "jobHuntHqEntry";
/** The mark of the entry that is open. A new one has none yet. */
export const entryNow = (): unknown => window.history.state?.[MARK];

/** Marks the entry that is open, if it has no mark yet, and gives its mark. */
export function markEntry(): unknown {
  try {
    if (!entryNow()) window.history.replaceState({ ...window.history.state, [MARK]: Math.random() }, "");
  } catch { /* Safari allows this 100 times in half a minute. An entry without a mark counts as a new one. */ }
  return entryNow();
}

function onHashChange(changed: () => void): () => void {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

/** The address is read again right after listening starts, so a change made before then is not missed. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  return useMemo(() => parseHash(hash), [hash]);
}
