import { onTestFinished, vi } from "vitest";

/** jsdom lays nothing out and moves nothing. */

const ONES = ".d-rows > li, .d-group-head, .d-facts > li, .d-starts > li, .d-foot";
const root = document.documentElement;

interface Glide { by: number; begins: number; ms: number }

/** Gives what the dashboard is made of a place, until the test is over: one below the other in the order of the document, but for what
 * is in the column beside the list, which begins at the top as the list does. Each is as high as `heightOf` says, in a window of 768 px that can be scrolled. `border`: how thick the line above the facts and above the start lines
 * is. A movement goes in a straight line, by the clock of the test. The place to which the page is scrolled behaves as measured in
 * Chromium, and what an animation tells of itself as in WebKit. */
export function layOut(heightOf: (el: HTMLElement) => number, border = 0) {
  /** What moves each element, and what lies above the others, until when and on which ground. */
  const glides = new Map<Element, Glide>(), above = new Map<Element, { until: number; ground?: string }>();
  const all = () => [...document.querySelectorAll<HTMLElement>(ONES)];
  const LISTS = ".d-facts, .d-starts", listOf = (el: Element) => el.parentElement?.closest(LISTS) ?? null;
  /** The line above it, where it is the first one of its list. */
  const lineAbove = (el: Element) => (listOf(el)?.firstElementChild === el ? border : 0);
  const partOf = ({ by, begins, ms }: Glide, late = 0) => { const part = Math.max(0, Date.now() - late - begins) / ms; return part < 1 ? { part, by } : null; };
  /** How far the movements of the element, and of those around it, put it from its place. */
  const shiftOf = (el: Element): number => {
    let shift = 0;
    for (let at: Element | null = el; at; at = at.parentElement) { const now = glides.has(at) && partOf(glides.get(at)!); if (now) shift += now.by * (1 - now.part); }
    return shift;
  };
  const isBeside = (el: Element) => !!el.closest(".d-side"), isFoot = (el: Element) => el.matches(".d-foot");
  const sumOf = (some: HTMLElement[]) => some.reduce((sum, one) => sum + lineAbove(one) + heightOf(one), 0);
  /** Where the place of this one begins: below those before it in its column. The part below both columns begins below the longer one. */
  const topIn = (ones: HTMLElement[], at: number) => {
    const before = ones.slice(0, at), beside = before.filter(isBeside), list = before.filter((el) => !isBeside(el));
    return isFoot(ones[at]) ? Math.max(sumOf(beside), sumOf(list)) : sumOf(isBeside(ones[at]) ? beside : list);
  };
  /** The furthest place to scroll to. What glides makes the page longer for as long as it is seen below its end. */
  const furthest = () => {
    const ends = all().map((el, n, ones) => { const end = topIn(ones, n) + lineAbove(el) + heightOf(el); return Math.max(end, end + shiftOf(el)); });
    return Math.max(0, Math.max(0, ...ends) - window.innerHeight);
  };
  let scrolled = 0;
  /** A page that gets shorter cuts the place, and one that gets longer again goes back to it, unless it could not be scrolled at all. */
  const scroll = () => {
    const most = furthest();
    if (most === 0) scrolled = 0;
    return Math.min(scrolled, most);
  };
  /** One that is set to where it is already sets nothing, so that the page still goes back. */
  const setScroll = (to: number) => {
    const next = Math.max(0, Math.min(to, furthest()));
    if (next !== scroll()) scrolled = next;
  };
  /** Where it belongs on the page. The place of a list is that of the line above its first entry. Null for what has no place here. */
  const placeOf = (el: Element): number | null => {
    const ones = all(), first = ones.findIndex((one) => el.contains(one));
    return first < 0 ? null : topIn(ones, first) + lineAbove(el);
  };
  /** Where it is seen in the window. */
  const topOf = (el: Element): number => { const place = placeOf(el); return place === null ? 0 : place + shiftOf(el) - scroll(); };
  const heightIn = (el: Element) => all().filter((one) => el.contains(one)).reduce((sum, one) => sum + heightOf(one), 0);

  const places = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = topOf(this), height = heightIn(this);
    return { top, height, bottom: top + height, left: 0, right: 100, width: 100 } as DOMRect;
  });
  const offsets = [
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return heightIn(this); }),
    vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) { return listOf(this); }),
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) { const place = placeOf(this), list = listOf(this); return place === null ? 0 : Math.round(place - (list ? placeOf(list)! + border : 0)); }), // from the inner edge of a line
    vi.spyOn(Element.prototype, "clientTop", "get").mockImplementation(function (this: Element) { return this.matches(LISTS) ? border : 0; }),
  ];
  Object.defineProperty(root, "scrollTop", { configurable: true, get: scroll, set: setScroll });
  Element.prototype.animate = function (this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
    const ms = Number(typeof options === "object" ? options.duration : options), by = Number(/translateY\((-?[\d.]+)px\)/.exec(JSON.stringify(frames))?.[1] ?? 0);
    const glide = { by, begins: Date.now(), ms }, { zIndex, backgroundColor: ground } = (frames ?? {}) as Record<string, string[] | undefined>;
    if (by) glides.set(this, glide);
    if (zIndex) above.set(this, { until: Date.now() + ms, ground: ground?.every((colour) => colour === ground[0]) ? ground[0] : undefined });
    const isOn = (late?: number) => (glides.get(this) === glide ? partOf(glide, late) : null);
    return {
      get playState() { return isOn() ? "running" : "finished"; },
      effect: { getComputedTiming: () => ({ progress: isOn(16)?.part ?? null }) }, // of the last frame, while it is seen further on
      cancel: () => { if (glides.get(this) === glide) glides.delete(this); },
    } as unknown as Animation;
  };
  onTestFinished(() => {
    for (const spy of [places, ...offsets]) spy.mockRestore();
    delete (root as Partial<HTMLElement>).scrollTop; delete (Element.prototype as Partial<Element>).animate;
  });
  const isAbove = (el: Element) => (above.get(el)?.until ?? 0) > Date.now();
  return {
    topOf,
    scrollTo: (to: number) => { scrolled = to; },
    /** The first one that stands there in the window, those above the others first. */
    at: (y: number): HTMLElement | undefined => {
      const there = all().filter((el) => { const top = topOf(el); return top <= y && y < top + heightOf(el); });
      return there.find(isAbove) ?? there[0];
    },
    /** The colour that hides what it lies over by now. */
    groundOf: (el: Element): string | undefined => (isAbove(el) ? above.get(el)?.ground : undefined),
  };
}
