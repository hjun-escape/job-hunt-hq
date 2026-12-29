import { useContext, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from "react";
import { errorCode } from "../capabilities/errors";
import { AppContext } from "../store/context";
import { RepoError } from "../store/repository";
import type { Store, StoreState } from "../store/store";
import { handOver, type GivenBack } from "./typedText";
import { isPromiseLike, type CommitOutcome } from "./useDraft";
import { NothingSaved } from "./useSaver";
import { DraftPlace, isEnter, UnsentContext } from "./useUnsent";

/** The choices in one control that were each made before the save of the one before had ended. */
interface Row {
  /** The save of the last one. Nothing goes back when any other fails. None while a newer choice waits, see `useDropDown`. */
  last?: object;
  /** Why an earlier one was refused, where that was a change by somebody else. The last one says it. */
  unsaid?: string;
}
/** The row of each save. */
const rowOf = new WeakMap<object, Row>();

/** Why a save failed, for a message that has said already that it did. */
export const reasonOf = (why: unknown): string => (why instanceof RepoError ? why.reason : why instanceof Error ? why.message : "");

/** What is said of a choice with this name that was not saved. */
export const notSaved = (name: string, why?: unknown): string => [`${name} was not saved.`, reasonOf(why)].filter(Boolean).join(" ");

/** Runs the save of something that was chosen or moved. It goes back when that fails, and the person may look elsewhere by then,
 * so the message begins with `undone`: "Work mode was not saved." One that finds nothing left to do says by itself what that was.
 *
 * Hand what this gives back to `choose`, as the outcome. By that it knows a choice that a newer one has followed. Nothing goes back
 * then and nobody has to do it again, so it says nothing, whatever the reason, and neither does the save indicator: what there is to
 * say comes with the last one, and where that is saved, all is well. Only that somebody else had changed it is said with the last one
 * too, unless the record is gone by then and that change with it. */
export function naming<R>(undone: string, save: () => R): R {
  let outcome: R | undefined; // still nothing for a save that fails at once
  const giveBack = (why: unknown): GivenBack | undefined => {
    const row = isPromiseLike(outcome) ? rowOf.get(outcome) : undefined, reason = reasonOf(why), code = errorCode(why);
    if (row && row.last !== outcome) {
      if (code === "changed_elsewhere") row.unsaid = reason;
      return { text: "", message: "", isFollowed: true };
    }
    if (why instanceof NothingSaved) return undefined;
    return { text: "", message: [...new Set([undone, code === "not_found" ? "" : row?.unsaid, reason])].filter(Boolean).join(" ") };
  };
  return (outcome = handOver({ giveBack }, save));
}
/** `naming` for a control with this name. */
export const namingChoice = <R>(name: string, save: () => R): R => naming(notSaved(name), save);

/** What a person has chosen and is still being saved, each choice under the name of the thing it was made for. For a page whose
 * things can stand somewhere else after a choice, such as the cards on the board; the rest calls `useChosen`. */
export function useChoices<T>() {
  const [choices, setChoices] = useState<ReadonlyMap<string, { chosen: T }>>(new Map());
  /** The row under each name whose last save has not ended. */
  const rows = useRef(new Map<string, Row>());
  return {
    /** The last choice while its save is on its way, else what is stored. */
    shown(name: string, stored: T): T {
      const choice = choices.get(name);
      return choice ? choice.chosen : stored;
    },
    /** `outcome`: what the save of this choice gave back. Without a promise nothing says when it ends, so what is stored shows. */
    choose(name: string, next: T, outcome: CommitOutcome): void {
      const sent = isPromiseLike(outcome) ? outcome : undefined;
      // One save can be handed to two of these: the board knows a move, and so does the drop-down of the card.
      const row = (sent && rowOf.get(sent)) ?? rows.current.get(name) ?? {};
      row.last = sent;
      rows.current.set(name, row);
      if (sent) rowOf.set(sent, row);
      const choice = { chosen: next };
      setChoices((all) => new Map(all).set(name, choice));
      // Only its own save ends a choice: that of an earlier one can end later.
      const end = () => {
        if (row.last === sent) {
          rows.current.delete(name);
          delete row.unsaid;
        }
        setChoices((all) => (all.get(name) === choice ? new Map([...all].filter(([other]) => other !== name)) : all));
      };
      if (sent) sent.then(end, end);
      else end();
    },
  };
}

/** For a control that shows what is stored, such as a check box. A change is stored only some moments after it was
 * made, and until then the control would jump back. `shown` is the last choice while its save is on its way, and what is stored
 * as soon as that has ended, whichever way. */
export function useChosen<T>(stored: T): { shown: T; choose(next: T, outcome: CommitOutcome): void } {
  const { shown, choose } = useChoices<T>();
  return { shown: shown("", stored), choose: (next, outcome) => choose("", next, outcome) };
}

/** How long a choice made by keys waits for the next key. */
export const LAST_STOP_MS = 1000;
/** How long a press elsewhere holds a choice, where the page never hears that it has ended. */
const PRESS_LIMIT_MS = 10_000;
/** How often it looks whether the list of the drop-down is open. */
const LOOK_MS = 50;

/** Whether the list of a drop-down is open. `undefined`: this browser cannot say. */
const isListOpen = (box: Element): boolean | undefined => (globalThis.CSS?.supports?.("selector(:open)") ? box.matches(":open") : undefined);
/** Whether this key opens a list in one browser or another. An Enter does too, but no choice waits any more after that. */
const isOpener = (e: KeyboardEvent): boolean => e.key === " " || (e.altKey && /^Arrow(Up|Down)$/.test(e.key));

/** See `useLastStop`. */
function lastStop(stop: () => void, isMoving: boolean) {
  /** The drop-down, as soon as the person has done something in it. */
  let box: Element | null = null;
  /** The last thing that the person did in it was a key. An Enter there ends what they were at, in an opened list too. */
  let byKeys = false;
  /** There while a choice waits: takes away what listens on the page. */
  let waiting: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Somebody has pressed elsewhere on the page while a choice waits. With their next key or press in the drop-down that is over. */
  let isPressed = false;
  /** They have done what opens a list, in a browser that cannot say whether it did. */
  let seemsOpen = false;
  const quit = () => { waiting?.abort(); waiting = null; clearTimeout(timer); };
  const end = () => {
    if (!waiting) return;
    quit();
    stop();
  };
  /** Ends the wait after this time. While the list is open, the person is still choosing, and the second begins when it closes. No event
   * tells of that, so this looks again and again. In a browser that cannot say, it begins with what they do next. */
  const endIn = (ms: number) => {
    clearTimeout(timer);
    if (seemsOpen) return;
    timer = setTimeout(() => {
      if (box && isListOpen(box)) {
        // The page hears nothing of what they do in there, so what is chosen next comes out of the list, unless it does hear a key.
        byKeys = false;
        endIn(LAST_STOP_MS);
      } else if (ms > LOOK_MS) endIn(ms - LOOK_MS);
      else end();
    }, LOOK_MS);
  };
  /** Lets the browser finish first with what it is at, where that matters. */
  const endNow = () => {
    if (!isMoving) return end();
    clearTimeout(timer);
    timer = setTimeout(end, 0);
  };
  const wait = () => {
    const { signal } = (waiting = new AbortController());
    // Loaded again, closed, or behind another tab, where a phone may end it: nothing here can count on a moment later.
    window.addEventListener("pagehide", end, { signal });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") end(); }, { signal });
    /** On the page, but not in the drop-down itself: a press there opens its list or closes it. */
    const hear = (type: string, then: () => void) => document.addEventListener(type, (e) => { if (!box?.contains(e.target as Node)) then(); }, { capture: true, signal });
    if (!isMoving) return hear("pointerdown", end);
    // From the press on, the wait stands still until that has ended. The pointer goes up before the click, and also where none comes.
    hear("pointerdown", () => { isPressed = true; seemsOpen = false; endIn(PRESS_LIMIT_MS); });
    document.addEventListener("pointerup", () => { if (isPressed) endIn(LAST_STOP_MS); }, { capture: true, signal });
    for (const type of ["click", "dragstart", "pointercancel"]) hear(type, endNow);
  };
  return {
    end,
    isStep(): boolean {
      seemsOpen = false;
      if (!byKeys) quit();
      else {
        if (!waiting) wait();
        endIn(LAST_STOP_MS);
      }
      return byKeys;
    },
    on: {
      onPointerDown: (e: PointerEvent<HTMLSelectElement>) => {
        box = e.currentTarget;
        byKeys = isPressed = false;
        seemsOpen = isListOpen(box) === undefined;
        if (waiting) endIn(LAST_STOP_MS);
      },
      onKeyDown: (e: KeyboardEvent<HTMLSelectElement>) => {
        box = e.currentTarget;
        byKeys = !isEnter(e);
        isPressed = false;
        const says = isListOpen(box), isOpen = says ?? seemsOpen;
        if (says === undefined) {
          if (!byKeys && !isOpen) end();
          seemsOpen = isOpen ? byKeys && e.key !== "Escape" : isOpener(e);
        }
        // An Enter in the list chooses there. On a closed one it is the last stop, unless it opens the list, which shows a moment later.
        if (waiting) endIn(byKeys || isOpen ? LAST_STOP_MS : LOOK_MS);
      },
      onBlur: () => { if (!isPressed) endNow(); },
    },
  };
}

/** For a drop-down whose choice is saved without a button. With the keys, somebody passes through its entries, and each step is a
 * change of its own: a letter does that in every browser, an arrow in those of Windows and Linux. Only where they stop is their
 * choice, and what they passed must not be stored.
 *
 * Hand `on` to the `<select>` and ask `isStep` at each change. If it says no, the change was made by a pointer or in the open list:
 * save it now. If it says yes, show it, and save it when `stop` is called. That is when the first of these comes: Enter, the box loses
 * the focus, a press of a pointer elsewhere on the page, a second without a key, or the drop-down leaves the page, or the page itself
 * is loaded again, closed or hidden behind another tab. A save that begins only then may still not reach the storage. Opening the list,
 * by key or by press, ends nothing: the person goes on choosing there, and the second begins when it closes.
 *
 * `isMoving`: with `stop`, the drop-down goes somewhere else on the page. What the person is pressing on would go from under their
 * hand, so the wait stands still while they press elsewhere. It ends with the click there, with the start of a drag, or a second after
 * the pointer goes up. And `stop` waits for the focus to be where it is going. */
export function useLastStop(stop: () => void, isMoving = false) {
  const latest = useRef(stop);
  const [last] = useState(() => lastStop(() => latest.current(), isMoving));
  useLayoutEffect(() => { latest.current = stop; });
  useLayoutEffect(() => last.end, []);
  return last;
}

/** What a drop-down goes by at a choice, besides what is stored: the choices before it. */
export function pastChoices(store: Store | undefined) {
  /** The last save, while it is on its way. */
  let sent: { chosen: string; outcome: object } | null = null;
  /** How many saves are on their way, the last one and those before it. */
  let onTheWay = 0;
  /** The row of the last save, also after that has ended. */
  let row: Row | undefined;
  /** What the person knows to be stored, and the page as it was then. A choice that waits or is on its way hides the rest. */
  let known: { value?: string; page?: StoreState } = {};
  const note = (value: string) => { known = { value, page: store?.getState() }; };
  return {
    sent: () => sent,
    onTheWay: () => onTheWay,
    known: () => known,
    /** Whether one of them was refused because of somebody else, and nobody has said so yet. */
    isUnsaid: () => !!row?.unsaid,
    /** Before a choice: they see what is `stored`, unless one of their own is still on its way. */
    see(stored: string): void { if (!sent) note(stored); },
    /** `outcome`: what the save of this choice gave back. */
    follow(chosen: string, outcome: CommitOutcome): void {
      sent = null;
      if (!isPromiseLike(outcome)) return;
      const mine = (sent = { chosen, outcome });
      row = rowOf.get(outcome);
      const end = () => { onTheWay--; };
      onTheWay++;
      outcome.then(end, end);
      void outcome.then((ok) => { if (ok !== false) note(chosen); }, () => {}).then(() => { if (sent === mine) sent = null; });
    },
  };
}

/** The save of the last choice in each place, beside the count of `countAt`. */
const lastAt = new WeakMap<Map<string, number>, Map<string, object>>();

/** Counts a choice in `choosing` of `createUnsent` while its save is on its way, for the record whose place this is, and notes it as the
 * last one there. `useDropDown` does that for its own. Whoever saves a choice past it, such as a card that is dragged, calls this. */
export function countAt(choosing: Map<string, number>, place: string | null, outcome: CommitOutcome): void {
  if (place === null || !isPromiseLike(outcome)) return;
  lastAt.set(choosing, (lastAt.get(choosing) ?? new Map<string, object>()).set(place, outcome));
  const count = (by: number) => { choosing.set(place, (choosing.get(place) ?? 0) + by); }, end = () => count(-1);
  count(1);
  outcome.then(end, end);
}

/** All that the `<select>` of a stored value needs besides its entries. It shows a choice at once, and saves one made by keys only at
 * the last stop, see `useLastStop`. Back at what was stored before, nothing is saved, unless a choice before it was refused because of
 * somebody else: this one is then refused too, and with that they hear of it. It is saved as well where a choice in the same record
 * that this drop-down knows nothing of was on its way as this one began: that can be its own, from before it left the page and came
 * back. News from elsewhere do not show while a choice waits, so it is saved for somebody who has not seen them.
 *
 * `save` gives back what `choose` of `useChosen` takes. `hold`: for a drop-down that goes somewhere else on the page with its choice.
 * It hears `true` when a choice begins to wait, and `false` just before that one is saved or given up. `moved`: for one that is another
 * element there. `shown` is what it shows while no choice waits, also that of a move on its way. `past` outlives the element and lives
 * as long as the board: it knows every choice that was made for this one there. Those from before the board was left, and those from
 * the record's own page, count by the place, so such a drop-down stands in a `DraftPlace` with the path of that page. The drawer opens
 * over the board, so what was chosen there can be newer than the last choice here: going back to this one is saved again then. */
export function useDropDown(stored: string, save: (chosen: string) => CommitOutcome, hold?: (waits: boolean) => void, moved?: { shown: string; past: ReturnType<typeof pastChoices> }) {
  const store = useContext(AppContext)?.store;
  const { shown, choose } = useChosen(stored);
  /** The choice that waits, for the screen and by now. */
  const [waits, setWaits] = useState<string | null>(null), waiting = useRef<string | null>(null);
  const [own] = useState(() => pastChoices(store)), past = moved?.past ?? own;
  const place = useContext(DraftPlace), { choosing } = useContext(UnsentContext), mayFollow = useRef(false);

  const send = (chosen: string, outcome: CommitOutcome) => {
    choose(chosen, outcome);
    past.follow(chosen, outcome);
    countAt(choosing, place, outcome);
  };
  const stop = () => {
    const chosen = waiting.current;
    if (chosen === null) return;
    waiting.current = null;
    setWaits(null);
    hold?.(false);
    const before = past.sent(), { value, page } = past.known();
    // The place counts older choices too, also one from the drawer before the card was moved. Only a newer one is a reason to save again.
    const isLast = !mayFollow.current || (place !== null && lastAt.get(choosing)?.get(place) === before?.outcome);
    // Is the choice before this one the last again, or is it back at what they knew? That `stored` has the same does not count: news
    // can be older than what the person has seen, and the repository finds out by itself that nothing is left to change.
    if (before?.chosen === chosen && isLast) rowOf.get(before.outcome)!.last = before.outcome;
    else if (before || past.isUnsaid() || chosen !== value || mayFollow.current) send(chosen, store && page ? store.knowing(page, () => save(chosen)) : save(chosen));
    else choose(chosen, undefined); // there is no newer choice
  };
  const last = useLastStop(stop, !!hold);
  const onChange = ({ target: { value: chosen } }: ChangeEvent<HTMLSelectElement>) => {
    const isStep = last.isStep(), isFirst = waiting.current === null;
    if (isFirst) {
      past.see(stored);
      // The place counts those of this drop-down too. While one of them is on its way, only a card can have been followed elsewhere.
      mayFollow.current = place !== null && (!!moved || !past.sent()) && (choosing.get(place) ?? 0) > past.onTheWay();
    }
    if (isFirst && !isStep) return send(chosen, save(chosen));
    waiting.current = chosen;
    setWaits(chosen);
    if (isFirst) {
      const before = past.sent();
      if (before) rowOf.get(before.outcome)!.last = undefined; // a newer one follows it
      hold?.(true);
    }
    if (!isStep) stop();
  };
  return { value: waits ?? moved?.shown ?? shown, onChange, ...last.on };
}
