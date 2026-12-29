import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { QuestionOpen } from "./Confirm";
import { giveFocusBack } from "./giveFocusBack";
import { OpenDrawers } from "./OpenDrawers";
import { useOwnClicks } from "./ownClicks";
import { usePressBeside } from "./usePressBeside";
import { WhyReadOnly } from "./WhyReadOnly";

interface DrawerProps {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Runs before Escape, the ✕ button or a backdrop click actually close the drawer; a falsy
   * result (or a rejected/false-resolving promise) keeps the drawer open. */
  closeGuard?: () => boolean | Promise<boolean>;
}

/** Leaves the cursor where it is, so that closing with the mouse is the same to a field as closing with Escape.
 * A browser makes a whole date of some half-typed ones as their box is left, such as month 01 of a lone 0. */
const keepCursor = (e: MouseEvent) => { if (e.target === e.currentTarget) e.preventDefault(); };

export function Drawer({ open, title, onClose, children, footer, wide, closeGuard }: DrawerProps) {
  const asideRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const attempt = useCallback(async () => {
    if (closeGuard && !(await closeGuard())) return;
    onClose();
  }, [closeGuard, onClose]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void attempt();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, attempt]);
  const count = useContext(OpenDrawers);
  // It ends before the effect below does, and only then can the page take the focus again.
  useLayoutEffect(() => {
    if (!open) return;
    count(1);
    return () => count(-1);
  }, [open, count]);
  useEffect(() => {
    if (!open) return;
    // A box in here with `autoFocus` would have it by now, and would be taken for what opened the drawer.
    const opener = document.activeElement;
    // This runs some moments after the drawer is on the page. Whoever types in it already keeps the cursor.
    if (!asideRef.current?.contains(opener)) asideRef.current?.focus();
    return () => giveFocusBack(opener);
  }, [open]);
  const isCovered = useContext(QuestionOpen);
  const beside = usePressBeside(() => void attempt());
  useOwnClicks(open);
  if (!open) return null;
  // Beside the page and not in it, because the page is inert for as long as a drawer is open.
  return createPortal(
    <div className="drawer-backdrop" inert={isCovered} onMouseDown={(e) => { beside.onMouseDown(e); keepCursor(e); }} onClick={beside.onClick}>
      <aside ref={asideRef} tabIndex={-1} className={wide ? "drawer wide" : "drawer"} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div id={titleId} className="drawer-title">{title}</div>
          <button type="button" className="btn ghost" onMouseDown={keepCursor} onClick={() => void attempt()} aria-label="Close">✕</button>
        </header>
        <div className="drawer-body"><WhyReadOnly inDrawer />{children}</div>
        {footer ? <footer className="drawer-foot">{footer}</footer> : null}
      </aside>
    </div>,
    document.body,
  );
}
