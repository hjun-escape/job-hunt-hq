import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { GLIDE_MS } from "./hold";

/** What has a place of its own on the page: each row, line and sentence, each heading with what stands beside it, the facts and the
 * start lines. The part below the lists moves as one. */
export const PARTS = ".d-page .d-rows > li, .d-page .d-group-head, .d-facts, .d-facts > li, .d-starts, .d-starts > li, .d-foot";
/** Those that hold others of them. An entry goes along with its list, and what it does by itself counts from the top of that. */
const LISTS = ".d-facts, .d-starts";
/** The list, and what stands beside it in a wide window. */
const COLUMNS = ".d-list, .d-side";

interface Part {
  el: HTMLElement;
  isEntry: boolean;
  /** Where it is seen, from the top of the window or of its list. */
  top: number;
  /** Where it belongs, in whole pixels. Something else only while it is on its way there. */
  place: number;
}

/** The list that it is an entry of. */
const listOf = (el: Element) => el.parentElement?.closest(LISTS) ?? null;

/** Where it belongs, from the top of `list` or of the page. Asked of the page and not of what moves it: in WebKit that tells how far it
 * was in the last frame, while the page is seen as it is by now. A list can have a border. An entry says how far it is from the inner
 * edge of that, and here it counts from the outer one, as where it is seen does. */
function placeOf(el: HTMLElement, list: Element | null): number {
  let place = el.offsetTop + (list?.clientTop ?? 0);
  for (let at = el.offsetParent; at instanceof HTMLElement && at !== list; at = at.offsetParent) place += at.offsetTop + at.clientTop;
  return place;
}

/** Lets everything that a drawing puts in another place glide there from where it is seen, all of it at once, so that nothing goes up
 * and back down whatever came and went. `page` holds all of it. `opened` changes when a line is opened or closed, or a list shown
 * whole: then nothing glides, or it would lie over the rows that come. `movedAt`: when a drawing last put a row in another place, by its
 * key, or any other part, by its element, or brought it, in the time of `performance.now()`. Scrolling moves nothing. */
export function useGlide(page: RefObject<HTMLElement | null>, opened: unknown): { movedAt: (part: string | Element) => number } {
  /** What moves each part. */
  const glides = useRef(new WeakMap<Element, Animation>());
  const movedRows = useRef(new Map<string, number>()), movedParts = useRef(new WeakMap<Element, number>());
  const last = useRef({ width: window.innerWidth, opened });

  /** All that can be seen, a row by its key: it can come back in another list, as another element. */
  const look = (): Map<string | Element, Part> => {
    const parts = new Map<string | Element, Part>();
    for (const el of page.current?.querySelectorAll<HTMLElement>(PARTS) ?? []) {
      const { top, height } = el.getBoundingClientRect(), list = listOf(el);
      if (height === 0) continue;
      parts.set(el.dataset.row ?? el, { el, isEntry: !!list, top: top - (list?.getBoundingClientRect().top ?? 0), place: placeOf(el, list) - (list ? 0 : document.documentElement.scrollTop) });
    }
    return parts;
  };
  // As this drawing begins the last one still stands there, wherever it was scrolled to since. The first one has none. A page that is
  // shorter for a moment while it is drawn can be scrolled less far, and WebKit then cuts the place, down to 0.
  const before = look(), wasAt = document.documentElement.scrollTop;

  useLayoutEffect(() => {
    const { width, opened: openBefore } = last.current;
    last.current = { width: window.innerWidth, opened };
    if (before.size === 0) return;
    let now = look();
    // Who has scrolled down keeps what they read where it is: the page goes along with the first part in the window that stays there. A
    // browser does the same, but only after the glides have begun, so dashboard.css turns that off. With two columns it goes along with
    // the one that holds the pointer, or else the focus. Otherwise rows that leave one would put another link under a pointer in the other.
    const root = document.documentElement;
    if (wasAt > 0) {
      const columns = [...page.current?.querySelectorAll(COLUMNS) ?? []];
      const stay = [...before].filter(([key, { el, isEntry, top }]) => !isEntry && top < window.innerHeight && now.get(key)?.el === el);
      const inside = (column: Element | undefined) => stay.filter(([, { el }]) => column?.contains(el));
      const begins = (parts: typeof stay) => parts.find(([, { top }]) => top >= 0);
      const pointed = inside(columns.find((el) => el.matches(":hover"))), focused = inside(columns.find((el) => el.contains(document.activeElement)));
      // Of no use is a column with the focus that is scrolled away. Else the last one above, which can cover the whole window.
      const first = begins(pointed) ?? pointed.at(-1) ?? begins(focused) ?? begins(stay) ?? stay.at(-1);
      const by = first ? (now.get(first[0])?.place ?? 0) - first[1].place : 0;
      if (Math.abs(by) > 1) {
        root.scrollTop += by;
        now = look();
      }
    }
    /** What glides from now on, and from how far away. */
    const ways: { el: HTMLElement; by: number }[] = [];
    const canGlide = width === window.innerWidth && openBefore === opened && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for (const [key, { el, top, place }] of now) {
      const was = before.get(key);
      // It stays, or is on its way already. One pixel can come of two places in whole ones that are less than that apart.
      if (was && Math.abs(was.place - place) <= 1) continue;
      if (el.dataset.row) movedRows.current.set(el.dataset.row, performance.now());
      else movedParts.current.set(el, performance.now());
      const isOnWay = glides.current.get(el)?.playState === "running";
      ways.push({ el, by: !was || !canGlide ? 0 : isOnWay ? was.place - place + (top - place) : was.top - top });
    }
    const glide = ways.filter(({ by }) => Math.abs(by) >= 1);
    // Here the page is as long as it will be, and what glides below its end makes it longer for a while. Chromium would then go back to
    // the place from before it got shorter, unless another one was written since. To write the one it has already is not enough.
    if (glide.length > 0 && wasAt > 0) {
      const at = root.scrollTop;
      root.scrollTop = at - 1;
      root.scrollTop = at;
    }
    const ground = getComputedStyle(document.body).backgroundColor;
    for (const { el } of ways) glides.current.get(el)?.cancel();
    for (const { el, by } of glide) {
      glides.current.set(el, el.animate({ transform: [`translateY(${by}px)`, "none"] }, { duration: GLIDE_MS, easing: "ease-out" }));
      // Until it is there it lies above what it passes. So a press meets what is seen, and no text is seen through another.
      el.animate({ zIndex: [2, 2], backgroundColor: [ground, ground] }, GLIDE_MS);
    }
  });
  return {
    movedAt: useCallback((part) => {
      if (typeof part === "string") return movedRows.current.get(part) ?? -Infinity;
      // An entry goes along with its list.
      return Math.max(...[part, listOf(part)].map((el) => (el && movedParts.current.get(el)) ?? -Infinity));
    }, []),
  };
}
