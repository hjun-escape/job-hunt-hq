import { useRef, type MouseEvent } from "react";
import type { Press } from "./hold";

/** How long after its pointer came up a click can still arrive. Some browsers wait for a second tap first. */
const CLICK_MS = 500;
/** What takes a press for itself, wherever it stands. */
const PRESSABLE = "a, button, input, label, select, textarea, summary";

/** A pointer that went down and has given no click yet. All times are those of `performance.now()`. */
interface Pointer {
  /** When it went down, as the event itself says. A page that is busy hears of it only later. */
  at: number;
  /** What it went down on, and all that this stands in. */
  path: EventTarget[];
  /** When the page heard that it came up. `nth`: a running number, because two can come up in the same millisecond. */
  up: { at: number; nth: number } | null;
}

/** By `pointerId`, because several fingers can be down at once. */
const pointers = new Map<number, Pointer>();
/** The number of the one that came up last. */
let lastUp = 0;
/** The last one that the browser has taken for itself, as it does to scroll. No click should come from that. Safari sends one all the same
 * where the page has moved under a finger that rests on it: to what is there by then, and as if from a mouse. */
let cancelled: Pointer | null = null;
/** The one that the click on its way comes from. None if a screen reader, voice control or a key sent it. */
let clicked: Pointer | null = null;

/** Hears it on the whole page, and before anything there can stop it. */
const listen = (type: "pointerdown" | "pointerup" | "pointercancel" | "click", then: (e: PointerEvent) => void) =>
  window.addEventListener(type, then, true);

/** Whether a click can still come from what happened then. */
const isRecent = (at: number) => performance.now() - at < CLICK_MS;

listen("pointerdown", (e) => { pointers.set(e.pointerId, { at: e.timeStamp, path: e.composedPath(), up: null }); });
listen("pointerup", (e) => {
  const pointer = pointers.get(e.pointerId);
  if (pointer) pointer.up = { at: performance.now(), nth: ++lastUp };
});
listen("pointercancel", (e) => {
  const pointer = pointers.get(e.pointerId);
  cancelled = pointer ? { ...pointer, up: { at: performance.now(), nth: 0 } } : null;
  pointers.delete(e.pointerId);
});
// Once something is dragged, no click comes from that press. WebKit says neither that it ended nor that the next one began, and
// would have the next one end as this one. Which pointer drags is not said, so all are forgotten, and a click counts in doubt.
window.addEventListener("dragstart", () => { pointers.clear(); }, true);
listen("click", (e) => {
  clicked = null;
  // The click of a key or a screen reader has -1.
  if (e.pointerId === -1) return;
  // Any other number can be a wrong one: WebKit can give that of the mouse for a finger. A pointer that came up just now answers
  // for its own click. If the one with this number did not, the last one that did answers, unless it has had its click. Nothing
  // clicks before it comes up, so one that is still down is asked only when no other can have sent the click. One that was cancelled
  // answers only for a click that the browser counts, because a key and a screen reader send one that it does not.
  const own = pointers.get(e.pointerId), last = [...pointers.values()].find(({ up }) => up?.nth === lastUp);
  const from = [own, last, e.detail > 0 ? cancelled : null].find((pointer) => pointer?.up && isRecent(pointer.up.at)) ?? (own?.up ? undefined : own);
  // One that ends outside the window is never heard to come up, so it is not believed for long either.
  if (from && (from.up || isRecent(from.at))) clicked = from;
  // Those that came up too long ago go too, so that they do not pile up. Any other can still give a click of its own.
  for (const [id, pointer] of pointers) if (pointer === from || (pointer.up && !isRecent(pointer.up.at))) pointers.delete(id);
});

/** Whether a click is one of a pointer. The browser counts those also where nobody knows which one it was. */
const isOfPointer = (e: MouseEvent) => clicked !== null || e.detail > 0;
/** The press that a click on a link comes from. */
export const pressOf = (e: MouseEvent): Press => ({ at: clicked?.at ?? e.timeStamp, isPointer: isOfPointer(e) });

interface HoldButtonProps {
  label: string;
  /** What it acts on, for a screen reader: "Send thank-you note, Noru Bank". */
  name: string;
  finished: boolean;
  onAct: (press: Press) => void;
  onUndo: (press: Press) => void;
}

/** The button of a row, which turns into its Undo. It stays the same element, so the focus stays on it. When rows move while a
 * finger is down, the browser sends the click to what is under it by then. So a press that began outside the row (the `<li>`
 * around the button), or on something else in it that can be pressed, does nothing. In every doubt it counts. */
export function HoldButton({ label, name, finished, onAct, onUndo }: HoldButtonProps) {
  /** When the key went down that the next click comes from. */
  const keyAt = useRef<number | null>(null);
  const shown = finished ? "Undo" : label;
  return (
    <button
      type="button"
      className="d-do"
      aria-label={`${shown}: ${name}`}
      onPointerDown={() => { keyAt.current = null; }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        // A key that is held down goes on sending this. It counts from the first one, and that one was not here if it repeats.
        if (e.repeat) keyAt.current ??= -Infinity;
        else keyAt.current = e.timeStamp;
      }}
      onBlur={() => { keyAt.current = null; }}
      onClick={(e) => {
        const button = e.currentTarget, row = button.closest("li");
        // What it went down on that can be pressed, or else the row: a phone sends a tap a little beside the button to the button.
        // The link of an open row is not beside it. It covers the whole row, and who presses it wants to open the application.
        const on = clicked?.path.find((el) => el === row || (el instanceof Element && el.matches(PRESSABLE)));
        const isKey = keyAt.current !== null, pressedAt = keyAt.current ?? (on === button || on === row ? clicked?.at : undefined);
        keyAt.current = null;
        if (pressedAt === undefined && clicked?.up) return;
        (finished ? onUndo : onAct)({ at: pressedAt ?? e.timeStamp, isPointer: !isKey && isOfPointer(e) });
      }}
    >
      {finished ? null : <svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" /><path className="d-tick" d="M4.2 7.2 6.2 9.2 9.9 5" /></svg>}
      {shown}
    </button>
  );
}
