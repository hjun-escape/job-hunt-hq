import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useToast } from "./Toast";
import { handedOver, withText } from "./typedText";
import { DraftPlace, UnsentContext } from "./useUnsent";

export type SaveStatus = "idle" | "saving" | "saved" | "failed";

/** Thrown by a save that finds nothing left to write to. Without a message, the page itself says what was not saved. */
export class NothingSaved extends Error {}

/** What the person has been told of each refusal. Several saves can fail with the same one. */
const told = new WeakMap<object, Set<string>>();
/** Whether this has not been said of this refusal yet. From now on it has. */
function isNews(why: unknown, says: string): boolean {
  if (!(why instanceof Error)) return true;
  const said = told.get(why) ?? new Set<string>();
  told.set(why, said);
  return said.size < said.add(says).size;
}

/** Runs a write, tracks its status for an indicator, and toasts failures with the repository's message. That message also gives back
 * what someone typed, when no box holds it any more, or names what they chose. Of a refusal that several saves fail with, the same
 * is said once.
 *
 * Several saves on their way have one word at the end. Until the last one has ended, the indicator says that they are being saved, or
 * that one has failed, which stays until the next save begins. A failure that a newer choice has followed does not count, and neither
 * does a save that finds nothing left to write to. So the indicator is empty at the end where nothing else was saved. It is empty too
 * where such a save has told the person that something was not saved, whichever of them ended first: "Saved" beside that message would
 * say two things at once. After such a message the next save begins anew, also while others are still on their way: from its start on
 * every save that lands counts, also an older one. */
export function useSaver() {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const toast = useToast();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** How many saves are on their way, and whether one has landed since none was. Whether one has failed since the last one began, and
   * whether the person was told since then that nothing was left to write to. What has landed before such a message, or lands after it
   * and before the next one begins, does not count. */
  const saves = useRef({ onTheWay: 0, hasLanded: false, hasFailed: false, hasTold: false });
  /** A save can land after its page has gone. Nobody sees the indicator then, so nothing waits to change it. */
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; if (timer.current) clearTimeout(timer.current); };
  }, []);
  const run = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      const typed = handedOver();
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      setStatus("saving");
      const all = saves.current;
      if (all.onTheWay === 0) all.hasLanded = false;
      all.hasFailed = all.hasTold = false;
      all.onTheWay++;
      try {
        await fn();
        all.hasLanded = !all.hasTold;
        return true;
      } catch (e) {
        const message = e instanceof Error ? e.message : "Could not save.";
        const back = message ? typed?.giveBack(e) : undefined;
        const says = back ? back.message ?? withText(message, back) : message;
        if (e instanceof NothingSaved) {
          if (says) { all.hasTold = true; all.hasLanded = false; }
        } else if (!back?.isFollowed) all.hasFailed = true;
        if (says && isNews(e, says)) toast.show(says, "error", back?.text);
        return false;
      } finally {
        all.onTheWay--;
        const now = all.hasFailed ? "failed" : all.onTheWay > 0 ? "saving" : all.hasLanded ? "saved" : "idle";
        setStatus(now);
        if (now === "saved" && isHere.current) timer.current = setTimeout(() => setStatus("idle"), 1500);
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
