import { useCallback, useSyncExternalStore } from "react";

/** Whether this media query holds now, such as "(max-width: 374px)". False where the browser cannot say. */
export function useMedia(query: string): boolean {
  const listen = useCallback((changed: () => void) => {
    const list = window.matchMedia?.(query);
    list?.addEventListener("change", changed);
    return () => list?.removeEventListener("change", changed);
  }, [query]);
  return useSyncExternalStore(listen, () => window.matchMedia?.(query).matches ?? false);
}
