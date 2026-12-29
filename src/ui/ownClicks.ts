import { useLayoutEffect, type MouseEvent as ReactMouseEvent } from "react";

/** A press of a finger or a pen can be the second one of a double tap for this long, up to this far from the press before it. */
const DOUBLE = { ms: 500, px: 40 };
/** How long after what is there changed a press that was stopped can stop the next one. Longer than four quick taps take, and then steady
 * taps get through. */
const STEADY_MS = 1500;
/** For how long what was found out about a press holds for the events that it still sends. */
const SETTLED_MS = 1000;

/** What stands around a drawer, and around a question. */
const AROUND = ".drawer-backdrop, .modal-backdrop";

/** What the row of clicks that goes on began in: a drawer, a question, or null for the page. */
let beganIn: Element | null = null;
/** Whether the last press was one of a finger or a pen. */
let isFinger = false;

/** A press as the page hears of it at first. */
interface Down {
  id: number;
  /** When it went down, as the event itself says, and where. */
  at: number;
  x: number;
  y: number;
  /** When the page heard that it came up. Minus infinity until then, and for good if the browser took it for itself, as to scroll. */
  upAt: number;
}
/** Those that no click has come from yet, the oldest first. There can be several: Chromium tells a page that hung of all fingers that went
 * down and came up meanwhile, and only then of the first click. */
let downs: Down[] = [];
/** Whether it was the rest of a double one, and when that was settled for all that it still sends. */
let isRest = false, settledAt = -Infinity;
/** When it was made, and where. Nowhere before the first one. All times here are those of `performance.now()`, which nobody can set, and
 * which the events of a browser carry. */
let madeAt = -Infinity, place = { x: NaN, y: NaN };
/** When something else came to be there last, as a drawer or a question came or went or a press moved the page, unless the row of taps has
 * ended since, and when the last press was made that was stopped. */
let turnedAt = -Infinity, stoppedAt = -Infinity;

/** Whether a press of a finger or a pen, which is at `x`, `y` now, is the rest of a double one, by the time and the place alone. One that
 * was made before something else came to be there was not meant for that, wherever it lies: the finger was down meanwhile, or the page was
 * busy and heard of it only later. */
const isSecondTap = (x: number, y: number) =>
  madeAt < turnedAt ||
  (Math.hypot(x - place.x, y - place.y) < DOUBLE.px &&
    (madeAt - turnedAt < DOUBLE.ms || (madeAt - stoppedAt < DOUBLE.ms && madeAt - turnedAt < STEADY_MS)));

/** The press that a click comes from, or what comes before that click. It is one of those at that place. Only where there is none it is any:
 * Safari makes one click between two fingers that tap at once. The clicks arrive in the order of the presses, so it is the oldest of these.
 * But one that scrolls or rests for long gives no click. It is passed over once another went down after the page had heard of its end:
 * its own click would have come first. All that are older than the one found are over too. */
function downOf(e: MouseEvent): Down | undefined {
  const near = downs.filter(({ x, y }) => Math.hypot(e.clientX - x, e.clientY - y) < DOUBLE.px), from = near.length > 0 ? near : downs;
  const own = from.find(({ upAt }, nth) => nth === from.length - 1 || from[nth + 1].at < upAt);
  if (own) downs = downs.slice(downs.indexOf(own) + 1);
  return own;
}

/** A double click is one press. What its first click opened takes no more of it, and neither does what lay behind something that
 * its first click closed: nothing there is pressed, and nothing closes. For a mouse the browser tells by its count of the clicks in
 * a row (`detail`): one that is no first click has to come where the first one was. For a finger or a pen that count says nothing.
 * Some browsers give each tap a 1, others count up to two or three, or join two that lie far apart. So there the time and the place
 * tell, and one that has gone elsewhere means what it touches. With that the row is over: the next one at that place counts too. */
function onlyOwn(e: MouseEvent) {
  if (e.detail === 0) return; // of a key, or in WebKit the one that a label passes on
  const isIn = e.target instanceof Element ? e.target.closest(AROUND) : null;
  // One press sends more than one event, such as a second click for the box of a label, and all come at its own place.
  if (e.type === "mousedown" || e.timeStamp - settledAt >= SETTLED_MS) {
    // Safari says of these events only when the page heard of them. A finger pressed when it went down.
    madeAt = downOf(e)?.at ?? e.timeStamp;
    if (isFinger) isRest = isSecondTap(e.clientX, e.clientY);
    if (isFinger && !isRest) turnedAt = -Infinity;
    place = { x: e.clientX, y: e.clientY };
    settledAt = e.timeStamp;
  }
  if (!isFinger) isRest = e.detail > 1 && isIn !== beganIn;
  if (!isRest) {
    beganIn = isIn;
    return;
  }
  stoppedAt = madeAt;
  e.preventDefault();
  e.stopPropagation();
}

// On the whole window, and before anything there can stop it. A choice opens, and a text gets the cursor and a phone its keyboard,
// before the click comes.
window.addEventListener("pointerdown", (e) => {
  isFinger = e.pointerType === "touch" || e.pointerType === "pen";
  downs.push({ id: e.pointerId, at: e.timeStamp, x: e.clientX, y: e.clientY, upAt: -Infinity });
  settledAt = -Infinity;
}, true);
window.addEventListener("pointerup", (e) => {
  const down = downs.filter(({ id }) => id === e.pointerId).at(-1); // WebKit can give the same number to one after the other
  if (down) down.upAt = performance.now();
}, true);
window.addEventListener("mousedown", onlyOwn, true);
window.addEventListener("click", onlyOwn, true);

/** Something else is there now. What the press that did it still sends is no longer meant for that. */
function noteTurn() {
  turnedAt = performance.now();
  settledAt = -Infinity;
}

/** For a drawer or a question, with whether it is open. */
export function useOwnClicks(isOpen: boolean) {
  useLayoutEffect(() => {
    if (!isOpen) return;
    noteTurn();
    return noteTurn;
  }, [isOpen]);
}

/** For a part of the page that moves or grows after a press, as its `onClickCapture`: a double click is one press there too, whatever the
 * first click brought under the second. All that comes here from a finger or a pen is a press of its own, whatever the count says. */
export function onePress(e: ReactMouseEvent) {
  if (e.detail === 0) return; // of a key
  if (isFinger) noteTurn();
  else if (e.detail > 1) {
    e.preventDefault();
    e.stopPropagation();
  }
}
