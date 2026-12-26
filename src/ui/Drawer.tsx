import { useCallback, useContext, useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { DrawersOverPage, WhyReadOnly } from "./WhyReadOnly";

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
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    asideRef.current?.focus();
    return () => { previous?.focus(); };
  }, [open]);
  const count = useContext(DrawersOverPage);
  useLayoutEffect(() => {
    if (!open) return;
    count((n) => n + 1);
    return () => count((n) => n - 1);
  }, [open, count]);
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onMouseDown={keepCursor} onClick={() => void attempt()}>
      <aside ref={asideRef} tabIndex={-1} className={wide ? "drawer wide" : "drawer"} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div className="drawer-title">{title}</div>
          <button type="button" className="btn ghost" onMouseDown={keepCursor} onClick={() => void attempt()} aria-label="Close">✕</button>
        </header>
        <div className="drawer-body"><WhyReadOnly />{children}</div>
        {footer ? <footer className="drawer-foot">{footer}</footer> : null}
      </aside>
    </div>
  );
}
