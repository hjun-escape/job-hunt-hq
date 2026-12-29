import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  /** In place of "Cancel", where that word does not say what happens. */
  cancelLabel?: string;
  /** One more step before the answer, such as saving a backup. The question stays open, and the button is off
   * while the promise runs. Both answers stay on meanwhile, so take what is to be saved at the press, and not
   * after a wait. The caller shows its own error as a message (Toast) of one short line, which then stands above
   * the question: what this throws goes no further. Only when it breaks before it begins, the question says so. */
  also?: { label: string; onPress(): void | Promise<unknown> };
  danger?: boolean;
  /** When set, the confirm button stays disabled until the viewer types this exact phrase. */
  typed?: string;
}
type ConfirmFn = (req: ConfirmRequest) => Promise<boolean>;
interface Question { id: number; req: ConfirmRequest; resolve: (v: boolean) => void }

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Question | null>(null);
  const last = useRef<Question | null>(null);
  const confirm = useCallback<ConfirmFn>((req) => new Promise((resolve) => {
    // Only one question is on screen. One that is still open there goes, and nobody can answer it any more.
    last.current?.resolve(false);
    last.current = { id: (last.current?.id ?? 0) + 1, req, resolve };
    setPending(last.current);
  }), []);
  const finish = useCallback((v: boolean) => {
    pending?.resolve(v);
    setPending((now) => (now === pending ? null : now));
  }, [pending]);
  const value = useMemo(() => confirm, [confirm]);
  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {/* The key gives each question a box of its own: nothing typed yet, and the focus put there anew. */}
      {pending ? <QuestionBox key={pending.id} req={pending.req} finish={finish} /> : null}
    </ConfirmContext.Provider>
  );
}

function QuestionBox({ req, finish }: { req: ConfirmRequest; finish: (v: boolean) => void }) {
  const [typed, setTyped] = useState("");
  const [alsoRuns, setAlsoRuns] = useState(false);
  const [alsoBroke, setAlsoBroke] = useState({ now: false, times: 0 });
  const locked = !!req.typed && typed !== req.typed;
  useEffect(() => {
    // Capture phase, plus stopPropagation: a Drawer beneath this confirm also listens for
    // Escape (bubble phase) to close itself, and one keypress must not do both.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      finish(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [finish]);
  const { also } = req;
  const pressAlso = async () => {
    if (!also || alsoRuns) return;
    setAlsoBroke(({ times }) => ({ now: false, times }));
    let running: void | Promise<unknown>;
    try {
      running = also.onPress();
    } catch (e) {
      // It broke before it began, so the caller has not said so.
      console.warn("The extra step of a question broke", e);
      setAlsoBroke(({ times }) => ({ now: true, times: times + 1 }));
      return;
    }
    if (!running) return;
    setAlsoRuns(true);
    try {
      await running;
    } catch {
      // The caller has said what went wrong.
    }
    setAlsoRuns(false);
  };
  return (
    <div className={also ? "modal-backdrop with-step" : "modal-backdrop"} onClick={() => finish(false)}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="confirm-title">{req.title}</h2>
        <p>{req.message}</p>
        {req.typed ? (
          <label className="field">
            <span className="field-label">Type {req.typed} to continue</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          </label>
        ) : null}
        {/* It has its place from the start. If it took one only when it comes, the answers would move, and the second click of
            a double one could land on another button. The key makes it a new line each time the step breaks, which screen
            readers say: React would join a line that goes and comes again in one press. */}
        {also ? (
          <p key={alsoBroke.now ? alsoBroke.times : "unsaid"} className="field-hint danger-text" role={alsoBroke.now ? "alert" : undefined} style={alsoBroke.now ? undefined : { visibility: "hidden" }}>That did not work. Try again.</p>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => finish(false)} autoFocus={!req.typed}>{req.cancelLabel ?? "Cancel"}</button>
          {also ? (
            // The focus stays here: a browser takes it from a `disabled` button, and a click in Safari gives it to none.
            <button type="button" className="btn" aria-disabled={alsoRuns || undefined} onClick={(e) => { e.currentTarget.focus(); void pressAlso(); }}>{also.label}</button>
          ) : null}
          <button type="button" className={req.danger === false ? "btn primary" : "btn danger"} disabled={locked} onClick={() => finish(true)}>
            {req.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function useConfirm(): ConfirmFn {
  const v = useContext(ConfirmContext);
  if (!v) throw new Error("ConfirmProvider is missing");
  return v;
}
