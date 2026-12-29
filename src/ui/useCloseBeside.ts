import { useEffect, type RefObject } from "react";

/** Closes what is open in `box`, such as the list of a button: with Escape, with a press beside it or the focus going there, where the
 * open list could cover what has it, and when the address changes. */
export function useCloseBeside(open: boolean, box: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const onOther = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onOther);
    window.addEventListener("focusin", onOther);
    window.addEventListener("hashchange", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onOther);
      window.removeEventListener("focusin", onOther);
      window.removeEventListener("hashchange", close);
    };
  }, [open]);
}
