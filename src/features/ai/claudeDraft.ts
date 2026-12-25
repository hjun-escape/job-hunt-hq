import { useRef } from "react";
import { useConfirm } from "../../ui/Confirm";
import { useUnsentHere } from "../../ui/useUnsent";

/** The name a draft is kept under, with the application or answer that is open. */
export const DRAFT = "claude draft";

/** Whether that application or answer has a draft, or a question for one, that is neither saved nor discarded. */
export const useHasDraft = (): boolean => useUnsentHere<unknown>(DRAFT, null)[0] !== null;

export type DraftGuard = ReturnType<typeof useDraftGuard>;

/** Asks before leaving, which stops Claude, while a draft is being written. A draft that is written needs no
 * question: it is there again when the person comes back. */
export function useDraftGuard() {
  const confirm = useConfirm();
  /** Discards the draft that is being written. Set by the panel, for as long as Claude writes. */
  const writing = useRef<(() => void) | null>(null);
  const mayLeave = async (): Promise<boolean> => {
    const discard = writing.current;
    if (!discard) return true;
    const ok = await confirm({ title: "Discard the draft?", message: "Claude is still writing. The draft so far will be lost.", confirmLabel: "Discard draft" });
    if (ok) discard();
    return ok;
  };
  return { writing, mayLeave };
}
