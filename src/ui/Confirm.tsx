import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { giveFocusBack } from "./giveFocusBack";
import { useOwnClicks } from "./ownClicks";
import { usePressBeside } from "./usePressBeside";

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
interface Question {
  id: number;
  req: ConfirmRequest;
  /** The address it was asked on. */
  address: string;
  /** Takes it from the screen too. Only the first answer counts. */
  answer(v: boolean): void;
}

/** How long after a press in a question a second one still counts as the rest of a double press. */
const DOUBLE_MS = 600;

const ConfirmContext = createContext<ConfirmFn | null>(null);
/** Whether a question is open. Nothing below it can be reached then: every record asks here, and the shell for the page. */
export const QuestionOpen = createContext(false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Question | null>(null);
  const last = useRef<Question | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** What had the focus when the question was asked. */
  const asker = useRef<Element | null>(null);
  const confirm = useCallback<ConfirmFn>((req) => new Promise((resolve) => {
    // Only one question is on screen. One that is still open there goes, and nobody can answer it any more.
    last.current?.answer(false);
    // Now, because the box takes the focus as it is drawn. While one is on screen it is in there already.
    if (!box.current) asker.current = document.activeElement;
    const question: Question = {
      id: (last.current?.id ?? 0) + 1, req, address: window.location.hash,
      answer: (v) => { resolve(v); setPending((now) => (now === question ? null : now)); },
    };
    last.current = question;
    setPending(question);
  }), []);
  useEffect(() => {
    const onAddress = () => { if (last.current && last.current.address !== window.location.hash) last.current.answer(false); };
    window.addEventListener("hashchange", onAddress);
    return () => window.removeEventListener("hashchange", onAddress);
  }, []);
  // A question takes the focus and gives it back while the key that asked or answered is still down, or comes down again for a
  // double press. The key would go on where the focus is by then: ask and cancel by turns, many times a second, or press what
  // else had it. A record and the list behind More move it too. So one press counts once, on every page: Enter that is held
  // down goes on only in the text where it went down, and the second press of a double one in a question does nothing outside it,
  // however long that one is held down.
  useEffect(() => {
    /** The last key, what heard it, the question that this was in, and when: for Space from when it comes up, which is what presses
     * a button. */
    let last: { key: string; on: EventTarget | null; asked: Element | null; at: number } = { key: "", on: null, asked: null, at: 0 };
    /** The key whose last press was stopped. What it repeats belongs to that press. */
    let stopped = "";
    const onKey = (e: KeyboardEvent) => {
      const { key, target: on, repeat } = e, now = Date.now();
      const isIn = (question: Element | null) => on instanceof Node && !!question?.contains(on);
      const isHeld = key === "Enter" && repeat && !(on === last.on && on instanceof HTMLTextAreaElement);
      // Another key in between says that the person has gone on, as in a text that has the focus back.
      const isSecond = (key === "Enter" || key === " ") && key === last.key && last.asked !== null && !isIn(last.asked) && now >= last.at && now - last.at < DOUBLE_MS;
      if (!isHeld && !isSecond && !(repeat && key === stopped)) {
        if (key === stopped) stopped = "";
        last = { key, on, asked: isIn(box.current) ? box.current : null, at: now };
        return;
      }
      stopped = key;
      e.preventDefault();
      e.stopPropagation(); // rows and cards have keys of their own
    };
    const onKeyUp = ({ key }: KeyboardEvent) => { if (key === " " && key === last.key && key !== stopped) last.at = Date.now(); };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, []);
  const isOpen = pending !== null;
  useEffect(() => {
    if (!isOpen) return;
    return () => giveFocusBack(asker.current);
  }, [isOpen]);
  return (
    <ConfirmContext.Provider value={confirm}>
      <QuestionOpen value={isOpen}>{children}</QuestionOpen>
      {/* The key gives each question a box of its own: nothing typed yet, and the focus put there anew. */}
      {pending ? <QuestionBox key={pending.id} ref={box} req={pending.req} finish={pending.answer} /> : null}
    </ConfirmContext.Provider>
  );
}

function QuestionBox({ ref, req, finish }: { ref: Ref<HTMLDivElement>; req: ConfirmRequest; finish: (v: boolean) => void }) {
  const [typed, setTyped] = useState("");
  const [alsoRuns, setAlsoRuns] = useState(false);
  const [alsoBroke, setAlsoBroke] = useState({ now: false, times: 0 });
  const locked = !!req.typed && typed !== req.typed;
  useOwnClicks(true);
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
  const beside = usePressBeside(() => finish(false));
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
    <div ref={ref} className={also ? "modal-backdrop with-step" : "modal-backdrop"} {...beside}>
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
