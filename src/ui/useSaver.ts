import { useCallback, useContext, useRef, useState } from "react";
import { useToast } from "./Toast";
import { DraftPlace, UnsentContext } from "./useUnsent";

export type SaveStatus = "idle" | "saving" | "saved" | "failed";

/** Thrown by a save that finds nothing left to write to. Without a message, the page itself says what was not saved. */
export class NothingSaved extends Error {}

/** Runs a write, tracks its status for an indicator, and toasts failures with the repository's message. */
export function useSaver() {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const toast = useToast();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      setStatus("saving");
      try {
        await fn();
        setStatus("saved");
        timer.current = setTimeout(() => setStatus("idle"), 1500);
        return true;
      } catch (e) {
        setStatus(e instanceof NothingSaved ? "idle" : "failed");
        const message = e instanceof Error ? e.message : "Could not save.";
        if (message) toast.show(message, "error");
        return false;
      }
    },
    [toast],
  );
  const unsent = useContext(UnsentContext);
  const here = useContext(DraftPlace);
  /** `run` for a delete or a reset that the person has just confirmed. What they had typed in that place, or
   * else on this page or record, and was not saved goes with it. */
  const erase = (fn: () => Promise<unknown>, place = here ?? ""): Promise<boolean> => {
    const saved = run(fn);
    unsent.erase([place], saved.then(Number));
    return saved;
  };
  return { status, run, erase };
}

export function saveLabel(status: SaveStatus): string {
  switch (status) {
    case "saving": return "Saving…";
    case "saved": return "Saved";
    case "failed": return "Failed, retry";
    default: return "";
  }
}
