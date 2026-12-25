import { useRef } from "react";
import { useConfirm } from "../../ui/Confirm";
import { useUnsent } from "../../ui/useUnsent";

/** The name a draft is kept under, one for each application or answer it is written for. */
export const draftName = (ownerId: string): string => `claude draft ${ownerId}`;

/** Whether this application or answer has a draft, or a question for one, that is neither saved nor discarded. */
export const useHasDraft = (ownerId: string): boolean => useUnsent<unknown>(draftName(ownerId), null)[0] !== null;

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
