import { useEffect, useLayoutEffect, useReducer, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useApp } from "../store/context";
import type { Store } from "../store/store";
import { focusPage, goOnAfterRecord, goOnInView, isBelow, titleOf } from "../ui/giveFocusBack";
import { entryNow, markEntry, parseHash, type Route } from "./router";

/** What finds a control again once its page is drawn anew: which one it is of all that the selector finds. */
interface Trace {
  selector: string;
  nth: number;
  /** The name of the part of the page in which it is looked for. Not where it counts wherever it stands. */
  part?: string;
}

/** What had the focus, and what stood beside it. A list is one of the dashboard, the interviews of one time, the rows of a
 * table or a column of the board. */
interface Spot extends Trace {
  /** What to go on at once it has left its list: those behind it there, the nearest first. */
  behind: Trace[];
  /** Then the row at its place in that list, which can be one that the list did not show yet. Not where it stood in no such list. */
  row?: Trace;
  /** And then the one before it there, and those of the lists around it. */
  others: Trace[];
  /** The name of the part of the page that held the list. Empty where none did, and not there for what stood in no list of the page. */
  around?: string;
}

/** Where a page was as it was left. There is one of these for each entry of the history, so all in here is numbers and texts. An
 * element would keep its whole page in memory through its parents, and so would a function that was made where one is at hand. */
interface Place {
  y: number;
  /** How far each of the `SCROLLERS` was moved, sideways and down. */
  moved: [number, number][][];
  /** What had the focus. */
  had?: Spot;
  /** How much of that was in view. */
  seen: number;
  /** What had it before the record came that is open here. */
  opener?: Spot;
}

/** How the address that is open was reached. */
interface Way {
  /** By Back or Forward, and not by a link, a button or typing. */
  isReturn: boolean;
  /** By a link that was pressed on the last page or in its record. */
  isByLink: boolean;
  /** Whether it leads to another page. */
  isOther: boolean;
  /** Whether something had the focus as the last page was left. A link that is pressed gets none in Safari. */
  hadFocus: boolean;
  /** Whether a record lay over the page until then. */
  wasBelow: boolean;
  /** Where the page was as it was left at that address. Not known any more after the app was loaded again. */
  place?: Place;
  /** How far down the page is to be. Without this it stays as it is. */
  y?: number;
}

/** What finds a control: a link by its address and the row it is in, any other by its row, line, fact or card, or by an id of its own.
 * Empty where it has none of these. A job can have two rows in one list of the dashboard, for its deadline and for its step, and both
 * lead to one address. A row there counts only as long as it stands in the same list: a job with a new date moves to another. */
function selectorOf(el: Element): string {
  const by = (name: string, at: Element | null) => (at?.hasAttribute(name) ? `[${name}=${JSON.stringify(at.getAttribute(name))}]` : "");
  const list = by("data-list", el.closest("[data-list]"));
  if (el.hasAttribute("href")) return `${by("data-row", el.closest("[data-row]"))}${list} a${by("href", el)}`;
  for (const [name, of] of [["data-row", "[data-row]"], ["data-fold", "[data-fold]"], ["data-fact", "[data-fact]"], ["id", CARD]]) {
    const at = el.closest(of);
    if (at) return `${by(name, at)}${list}${at === el ? "" : ` ${el.tagName}`}`;
  }
  return el.id && by("id", el);
}

/** A job on the board. */
const CARD = ".kanban-card";
/** What a page is made of, and what says there what it is. */
const PARTS = "#main :is(section, .section)", TITLE = "h1, h2, h3";
/** What a part of the page is called. The heading of a column counts its cards too, but its name does not. */
const nameOf = (part: Element | null | undefined): string => part?.getAttribute("aria-label") ?? part?.querySelector(TITLE)?.textContent ?? "";
/** Each part with that name. Two can have the same one, such as two kinds of assets. */
const partsOf = (name: string): HTMLElement[] => (name ? [...document.querySelectorAll<HTMLElement>(PARTS)].filter((part) => nameOf(part) === name) : []);
/** All that the selector finds there. */
const allOf = ({ selector, part }: Omit<Trace, "nth">): HTMLElement[] =>
  (part ? partsOf(part) : [document]).flatMap((around) => [...around.querySelectorAll<HTMLElement>(selector)]);

/** What finds `el` again on the page, in that part of it, or in the record that is open on it. Several can have one address. */
function traceOf(el: Element | null | undefined, part?: string): Trace | undefined {
  const around = [".drawer", "#main"].find((name) => el?.closest(name)), own = el && around ? selectorOf(el) : "";
  if (!own) return undefined;
  const trace = { selector: `${around} ${own}`, part };
  return { ...trace, nth: allOf(trace).indexOf(el as HTMLElement) };
}

/** What takes the focus in a row: the row itself, or what opens it. For an interview on its page that is a button. */
const linkIn = (row: HTMLElement | undefined): HTMLElement | null | undefined => (row && row.tabIndex < 0 ? row.querySelector<HTMLElement>("a[href], .slot") : row);

/** How many of those behind it are noted, in its list and in the lists behind that. */
const BEHIND = 10;

/** What finds `el` again, and what stands beside it: the links around it in the same list, or the rows and the cards. A row of the
 * dashboard and an interview say themselves which list they are in. One of a table or of the board is in its list only as long as it stands
 * in the same part of the page: a job with another stage moves to another column. */
function spotOf(el: Element | null | undefined): Spot | undefined {
  const own = el?.closest<HTMLElement>(`li, tr, ${CARD}`), isOnPage = !!own?.closest("#main");
  const around = isOnPage ? nameOf(own?.closest(PARTS)) : undefined, part = own?.matches("li") ? undefined : around;
  const trace = traceOf(el, part), list = own?.dataset.list;
  if (!trace) return undefined;
  const beside = (next: "nextElementSibling" | "previousElementSibling", inList: boolean, most: number): Trace[] => {
    const found: Trace[] = [];
    for (let one = own?.[next]; one instanceof HTMLElement && found.length < most; one = one[next]) {
      const there = (one.dataset.list === list) === inList ? traceOf(linkIn(one), part) : undefined;
      if (there) found.push(there);
    }
    return found;
  };
  const rows = list ? `[data-row][data-list=${JSON.stringify(list)}]` : own?.matches("tr") ? "tbody > tr" : own?.matches(CARD) ? CARD : "";
  const all = { selector: `#main ${rows}`, part };
  return {
    ...trace, around, behind: beside("nextElementSibling", true, BEHIND),
    row: own && isOnPage && rows ? { ...all, nth: allOf(all).indexOf(own) } : undefined,
    others: [...beside("previousElementSibling", true, 1), ...beside("nextElementSibling", false, BEHIND), ...beside("previousElementSibling", false, 1)],
  };
}

/** What stands there now. Where there are fewer of them it is the first. */
function findAgain(trace: Trace): HTMLElement | undefined {
  const all = allOf(trace);
  return all[trace.nth] ?? all[0];
}

/** Where to go on: at what had the focus, or once that has left its list at the next one there, so that somebody who works through a
 * list does not begin at its top again after each job. */
function goOnAt(spot: Spot | undefined): HTMLElement | undefined {
  if (!spot) return undefined;
  const { row, behind, others } = spot, firstOf = (traces: Trace[]) => traces.reduce<HTMLElement | undefined>((found, trace) => found ?? findAgain(trace), undefined);
  return firstOf([spot, ...behind]) ?? linkIn(row && allOf(row)[row.nth]) ?? firstOf(others);
}

/** Where to go on where nothing is left of the list: at the heading of the part that held it, or else at that of the page. */
function titleOver(page: HTMLElement, spot: Spot | undefined): HTMLElement | undefined {
  if (spot?.around === undefined) return undefined;
  return titleOf(partsOf(spot.around).find((part) => part.querySelector(TITLE)) ?? page, TITLE);
}

/** What scrolls apart from the page: the board, the flow and a table sideways, a record down. */
const SCROLLERS = [".kanban", ".flow", ".table-wrap", ".drawer-body"];
const scrollers = () => SCROLLERS.map((name) => [...document.querySelectorAll(name)]);

/** How much of `el` is in view, as a share of what there is room for: 1 where it could not show more, 0 where none of it shows. */
function seenOf(el: Element): number {
  const at = el.getBoundingClientRect(), around = el.closest(SCROLLERS.join())?.getBoundingClientRect();
  const bar = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0; // the menu of a phone lies over the page
  const share = (start: number, end: number, first: number, last: number) => Math.max(Math.min(end, last) - Math.max(start, first), 0) / Math.min(end - start, last - first);
  return Math.min(
    share(at.left, at.right, Math.max(around?.left ?? 0, 0), Math.min(around?.right ?? Infinity, window.innerWidth)),
    share(at.top, at.bottom, Math.max(around?.top ?? 0, 0), Math.min(around?.bottom ?? Infinity, window.innerHeight - bar)),
  );
}

/** What a person does with a page. */
const DOINGS = ["wheel", "pointerdown", "keydown"];

/** Scrolls the page to `y`, and then does `after`. One that is not as long yet follows as it grows, for a moment, and only until the
 * person does something. Gives what ends that. */
function scrollPageTo(y: number, after: () => void): (() => void) | undefined {
  const root = document.documentElement;
  const go = () => { root.scrollTop = y; const isThere = root.scrollTop > y - 1; after(); return isThere; };
  if (go() || !("ResizeObserver" in window)) return;
  const stop = () => {
    growing.disconnect();
    window.clearTimeout(timer);
    for (const name of DOINGS) window.removeEventListener(name, stop, true);
  };
  const growing = new ResizeObserver(() => { if (go()) stop(); });
  growing.observe(document.body);
  const timer = window.setTimeout(stop, 2000);
  for (const name of DOINGS) window.addEventListener(name, stop, true);
  return stop;
}

/** Which page an address leads to, whatever record is open on it. */
const pageOf = ({ parts }: Route): string => parts[0] ?? "";
const isSameAddress = (a: Route, b: Route): boolean => a.path === b.path && `${a.query}` === `${b.query}`;

/** Leads from one page to another. A new one begins at its top. Its heading gets the focus after a link, and else when what had it is
 * gone with the last page, or with the last view of the same one: with the focus nowhere, a keyboard or a screen reader would start
 * again at the top. Back and Forward lead to where the person was, as far down and with the focus on the same thing, also in a record
 * that was open. Where that has left its list, as a job does that was dealt with, the next one there gets it, and with none left the
 * heading above that list. So it is once a record is closed, too, while the page stays as far down as it is. Gives what has to hear of
 * each press in `main`, and in the records of its page. */
export function useWayBack(main: RefObject<HTMLElement | null>, route: Route): (e: MouseEvent) => void {
  // The first entry of a tab has no mark yet. It gets one before the page is drawn, which notes under it what is chosen there.
  useState(markEntry);
  const pressed = useRef<HTMLAnchorElement | null>(null);
  const way = useRef<Way | null>(null);
  /** What the page was last drawn for. */
  const shown = useRef(route);
  /** Draws the page for an entry that has the address of the last one. */
  const [draws, drawAgain] = useReducer((n: number) => n + 1, 0);
  /** What had the focus before the record that is open, or before the first of several on this page. None while no record is. */
  const opener = useRef<Spot>(undefined);
  useLayoutEffect(() => {
    const root = document.documentElement, places = new Map<unknown, Place>();
    let here = markEntry();
    // First a browser changes the address and tells of the entry, while all else is as the person has left it. Then it scrolls to a
    // place of its own, as far as the last page is long, and tells of the address. Only then is the next page drawn.
    const onEntry = () => {
      const page = main.current, link = pressed.current, focused = document.activeElement;
      pressed.current = null;
      if (!page) return;
      const to = parseHash(window.location.hash), isReturn = !!entryNow(), isOther = pageOf(to) !== pageOf(shown.current);
      const isByLink = !isReturn && link?.hash === window.location.hash, last = isByLink ? link : focused, had = spotOf(last);
      // While the last step still waits to be drawn, the page of `here` never was on the screen.
      if (!way.current) places.set(here, { y: root.scrollTop, moved: scrollers().map((all) => all.map((el) => [el.scrollLeft, el.scrollTop])), had, seen: last ? seenOf(last) : 0, opener: opener.current });
      here = markEntry();
      const place = isReturn ? places.get(here) : undefined;
      opener.current = isReturn ? place?.opener : isOther ? undefined : isBelow(page) ? opener.current : had;
      way.current = { isReturn, isByLink, isOther, hadFocus: focused !== document.body, wasBelow: isBelow(page), place, y: isReturn ? place?.y : isOther ? 0 : undefined };
      // Where the address stays the same, a browser tells only of the entry. It scrolls all the same, before the next task. That one
      // draws the page to its end: what React puts off until later could come after the next step, and be taken for that one.
      if (isSameAddress(to, shown.current)) window.setTimeout(() => { if (way.current) flushSync(drawAgain); });
    };
    // After a reload only the browser knows a place. It has gone there by now, but no further down than the page that was left is long.
    const onAddress = () => {
      if (way.current?.isReturn) way.current.y ??= root.scrollTop;
    };
    window.addEventListener("popstate", onEntry);
    window.addEventListener("hashchange", onAddress);
    return () => {
      window.removeEventListener("popstate", onEntry);
      window.removeEventListener("hashchange", onAddress);
    };
  }, []);
  // After the records that go with the last page have given their focus back, and the one that comes with this page has taken it. A
  // browser can scroll to what gets the focus, so the place comes last.
  useEffect(() => {
    const page = main.current, came = way.current, from = opener.current;
    way.current = null;
    shown.current = route;
    if (page && !isBelow(page)) opener.current = undefined;
    if (!page || !came) return;
    const { place, y } = came, had = goOnAt(place?.had);
    if (came.isReturn || (came.isOther && (came.hadFocus || came.isByLink))) {
      focusPage(page, came.isByLink, had ?? titleOver(page, place?.had), goOnAt(place?.opener));
    } else if (!came.isOther && !isBelow(page)) {
      if (came.wasBelow) goOnAfterRecord(page, goOnAt(from) ?? titleOver(page, from));
      else if (came.hadFocus) goOnInView(page);
    }
    scrollers().forEach((all, kind) => all.forEach((el, nth) => {
      const to = place?.moved[kind][nth];
      if (to) [el.scrollLeft, el.scrollTop] = to;
    }));
    if (y === undefined) return;
    // The list can be another one by now, shorter or in another order, and then what had the focus is somewhere else on it.
    return scrollPageTo(y, () => {
      if (place && had && seenOf(had) < place.seen / 2) had.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }, [route, draws]);
  return (e) => { pressed.current = e.target instanceof Element ? e.target.closest("a") : null; };
}

/** Where what has the focus leaves the page later, the focus goes on beside it: after a job whose change is saved only once its record was
 * closed, or one that another window has closed. It goes where Back would lead, and the page stays where the person has scrolled to.
 * Whoever moves the focus as the page is drawn comes first: the dashboard, which keeps it on the job, and the board, which takes it along
 * with a card. Gives what `main` has to listen with.
 *
 * A card can also leave by its own drop-down, for a stage that the board does not show. An Enter can still come then that ends the choice
 * there. On the next card it would open that job, so the first one counts for the choice and does nothing. */
export function useFocusBeside(main: RefObject<HTMLElement | null>) {
  /** What has the focus on the page, and what stood beside it when the page was last drawn. None once the person has left it. `isAway`:
   * another window is in front, which leaves the focus where it is. */
  const had = useRef<{ el: Element; spot?: Spot; isAway?: boolean }>(undefined);
  /** Whether what has the focus got it from a drop-down that has left the page, and no Enter has come since. */
  const isChoosing = useRef(false);
  useEffect(() => {
    const page = main.current;
    if (!page) return;
    const look = () => {
      const was = had.current;
      if (was?.el.isConnected) was.spot = spotOf(was.el);
      else if (was && !was.isAway) {
        had.current = undefined;
        // The list behind More closes as soon as the focus goes somewhere else.
        if (document.activeElement !== document.body || document.querySelector(".nav-rest.open")) return;
        const wasChoosing = isChoosing.current || was.el.matches("select");
        (goOnAt(was.spot) ?? titleOver(page, was.spot))?.focus({ preventScroll: true });
        isChoosing.current = wasChoosing;
      }
    };
    const onFront = () => { if (had.current) had.current.isAway = false; look(); };
    // It hears of every drawing, also where only a part of the page is drawn, and before that is on the screen. React tells nobody that
    // the focus left something it took out itself.
    const drawings = new MutationObserver(look);
    drawings.observe(page, { childList: true, subtree: true });
    window.addEventListener("focus", onFront);
    return () => { drawings.disconnect(); window.removeEventListener("focus", onFront); };
  }, [main]);
  return {
    // React tells of a record on the page, too.
    onFocus({ target }: FocusEvent) {
      had.current = main.current?.contains(target) ? { el: target, spot: spotOf(target) } : undefined;
      isChoosing.current = false;
    },
    onBlur({ target }: FocusEvent) {
      if (document.activeElement !== target) had.current = undefined;
      else if (had.current) had.current.isAway = true;
    },
    onKeyDownCapture(e: KeyboardEvent) {
      if (e.key !== "Enter" || !isChoosing.current) return;
      isChoosing.current = false;
      e.stopPropagation(); // it does not reach the card
    },
  };
}

/** What was open and chosen at each entry of the history, by its mark and the name of the thing. An app that is loaded anew knows
 * nothing of it. */
const chosen = new WeakMap<Store, Map<string, unknown>>();
function chosenIn(store: Store): Map<string, unknown> {
  const known = chosen.get(store) ?? new Map<string, unknown>();
  chosen.set(store, known);
  return known;
}

/** `useState` for what is open or chosen on a page: a line, a filter, a sorting. Back and Forward find it again as it was at that entry
 * of the history, also when the page is drawn anew, which otherwise begins with `initial`. While the page stays, a new entry takes the
 * value along, as when a record opens over it or closes. `name` tells it from all others of the app. Not for text that is typed to be
 * saved: `useUnsent` keeps that wherever the person goes. */
export function useAtEntry<T>(name: string, initial: T | (() => T)): [T, (next: T) => void] {
  const notes = chosenIn(useApp().store);
  const entry = entryNow(), key = `${entry} ${name}`;
  const noted = (otherwise: () => T): T => (notes.has(key) ? notes.get(key) as T : otherwise());
  const [held, setHeld] = useState(() => ({ entry, value: noted(() => (initial instanceof Function ? initial() : initial)) }));
  // Given back at once, not only once this is drawn again: a page can compare it with its address.
  const value = held.entry === entry ? held.value : noted(() => held.value);
  // Held as well, although `value` is right without it: the next new entry takes along what is held.
  if (held.entry !== entry) setHeld({ entry, value });
  // An entry without a mark gets no note: it cannot be told from others.
  useEffect(() => { if (entry) notes.set(key, value); }, [notes, entry, key, value]);
  return [value, (next) => setHeld({ entry, value: next })];
}
