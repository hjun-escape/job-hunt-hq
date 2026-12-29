import { useLayoutEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { GLIDE_MS } from "../../src/features/dashboard/hold";
import { useGlide } from "../../src/features/dashboard/useGlide";
import { media } from "../app/openAt";
import { ownClock } from "../ui/clicks";
import { layOut } from "./layout";

/** What the page shows, each by one letter: the rows of two lists, a capital one 200 px high and any other 100, and facts of 20 px.
 * `beside`: the rows of the column beside them.
 * `more`: by how much the first row of all is higher. `meanwhile`: what happens once the page is drawn and before it is measured. */
interface Shown { today?: string; facts?: string; late?: string; beside?: string; opened?: unknown; more?: number; meanwhile?: () => void }

function Meanwhile({ then }: { then?: () => void }) {
  useLayoutEffect(() => { then?.(); });
  return null;
}

let movedAt: (part: string | Element) => number;
function Page({ today = "", facts = "", late, beside, opened, more, meanwhile }: Shown) {
  const page = useRef<HTMLDivElement>(null);
  movedAt = useGlide(page, opened).movedAt;
  return (
    <div ref={page}>
      <div className="d-page">
        <div className="d-list">
          <ul className="d-rows">{[...today].map((key, n) => <li key={key} data-row={key} data-name={key} data-more={n ? undefined : more} />)}</ul>
          {facts ? <ul className="d-facts" data-name="facts">{[...facts].map((key) => <li key={key} data-name={key} />)}</ul> : null}
          {late === undefined ? null : <><div className="d-group-head" data-name="Late" /><ul className="d-rows">{[...late].map((key) => <li key={key} data-row={key} data-name={key} />)}</ul></>}
        </div>
        {beside ? <aside className="d-side"><ul className="d-rows">{[...beside].map((key) => <li key={key} data-row={key} data-name={key} tabIndex={-1} />)}</ul></aside> : null}
      </div>
      <div className="d-foot" data-name="foot" />
      <Meanwhile then={meanwhile} />
    </div>
  );
}

let page: ReturnType<typeof render>, layout: ReturnType<typeof layOut>;
const height = (el: HTMLElement) => (el.matches(".d-foot") ? 1000 : el.matches(".d-group-head") ? 40 : el.matches(".d-facts > li") ? 20 : (/[A-Z]/.test(el.dataset.name ?? "") ? 200 : 100) + Number(el.dataset.more ?? 0));
const show = (shown: Shown) => { page.rerender(<Page {...shown} />); };
const open = (shown: Shown, border?: number) => { layout = layOut(height, border); page = render(<Page {...shown} />); };
/** Where each one is seen in the window. */
const seen = () => Object.fromEntries(Array.from(document.querySelectorAll<HTMLElement>("[data-name]"), (el) => [el.dataset.name, Math.round(layout.topOf(el) * 100) / 100]));
const pass = (ms: number) => { vi.advanceTimersByTime(ms); };
const scrolledTo = () => document.documentElement.scrollTop;

beforeEach(() => { ownClock(); });
afterEach(() => { cleanup(); media(); vi.useRealTimers(); document.body.removeAttribute("style"); });

describe("what a drawing puts in another place", () => {
  it("starts where it was seen and is at its new place 190 ms later, with all that stands below it", () => {
    open({ today: "ab", facts: "x", late: "c" }); show({ today: "b", facts: "x", late: "c" });
    const before = { b: 100, facts: 200, x: 200, Late: 220, c: 260, foot: 360 };
    expect(seen()).toEqual(before);
    pass(GLIDE_MS / 2); expect(seen()).toEqual({ b: 50, facts: 150, x: 150, Late: 170, c: 210, foot: 310 });
    pass(GLIDE_MS / 2); expect([seen(), GLIDE_MS]).toEqual([{ b: 0, facts: 100, x: 100, Late: 120, c: 160, foot: 260 }, 190]);
  });
  it("moves once when one goes and another comes in the same drawing: all of it goes the way that is left", () => {
    open({ today: "ab", late: "c" }); show({ today: "Ab", late: "c" }); expect(seen()).toEqual({ A: 0, b: 100, Late: 200, c: 240, foot: 340 });
    pass(95); expect(seen()).toEqual({ A: 0, b: 150, Late: 250, c: 290, foot: 390 });
  });
  it("goes on from where it is seen when it is moved again in the middle, and takes the whole time from there", () => {
    open({ today: "abd", late: "c" }); show({ today: "bd", late: "c" }); pass(95);
    const middle = seen(); expect(middle).toEqual({ b: 50, d: 150, Late: 250, c: 290, foot: 390 });
    show({ today: "d", late: "c" }); expect(seen()).toEqual({ d: 150, Late: 250, c: 290, foot: 390 });
    pass(95); expect(seen()).toEqual({ d: 75, Late: 175, c: 215, foot: 315 });
    pass(95); expect(seen()).toEqual({ d: 0, Late: 100, c: 140, foot: 240 });
  });
  it("is not held up by a drawing that moves only others, or nothing", () => {
    open({ today: "ab", late: "c" }); show({ today: "b", late: "c" }); pass(95); show({ today: "b", late: "c" }); show({ today: "b", late: "cd" });
    expect(seen()).toEqual({ b: 50, Late: 150, c: 190, d: 240, foot: 290 });
    pass(95); expect(seen()).toEqual({ b: 0, Late: 100, c: 140, d: 240, foot: 315 }); // the part below had to turn
    pass(95); expect(seen().foot).toBe(340);
  });
  it("glides from its place in another list too, as the same row, while one that is new stands at its place at once", () => {
    open({ today: "a", late: "bc" }); show({ today: "ac", late: "db" });
    expect(seen()).toEqual({ a: 0, c: 240, Late: 100, d: 240, b: 140, foot: 340 });
    pass(190); expect(seen()).toEqual({ a: 0, c: 100, Late: 200, d: 240, b: 340, foot: 440 });
  });
  it("takes a fact along with the others, and lets it go its own way among them", () => {
    open({ today: "ab", facts: "xyz" }); show({ today: "b", facts: "yz" });
    expect(seen()).toEqual({ b: 100, facts: 200, y: 220, z: 240, foot: 260 });
    pass(95); expect(seen()).toEqual({ b: 50, facts: 150, y: 160, z: 180, foot: 200 });
    pass(95); expect(seen()).toEqual({ b: 0, facts: 100, y: 100, z: 120, foot: 140 });
  });
  it("lets a fact go on with its own way when only its list has to turn", () => {
    open({ today: "ab", facts: "xyz" }); show({ today: "b", facts: "yz" }); pass(95); show({ facts: "yz" });
    expect(seen()).toEqual({ facts: 150, y: 160, z: 180, foot: 200 });
    pass(95); expect(seen()).toEqual({ facts: 75, y: 75, z: 95, foot: 120 });
  });
  it.each([0, 1, 8])("goes on with a fact from where it is seen when it is moved again in the middle, below a line of %i px above its list", (border) => {
    open({ today: "a", facts: "xyz" }, border); show({ today: "a", facts: "yz" }); pass(95);
    const middle = seen(); expect(middle).toEqual({ a: 0, facts: 100, y: border + 110, z: border + 130, foot: border + 150 });
    show({ today: "a", facts: "z" }); expect(seen()).toEqual({ a: 0, facts: 100, z: middle.z, foot: middle.foot });
    pass(95); expect(seen()).toEqual({ a: 0, facts: 100, z: border + 115, foot: border + 135 });
  });
  it("starts from where it is seen also when it has glided before and arrived", () => {
    open({ today: "abd", late: "c" }); show({ today: "bd", late: "c" }); pass(1000); const arrived = { d: 100, Late: 200, c: 240, foot: 340 }; expect(seen()).toEqual({ b: 0, ...arrived });
    show({ today: "d", late: "c" }); expect(seen()).toEqual(arrived);
    pass(95); expect(seen()).toEqual({ d: 50, Late: 150, c: 190, foot: 290 });
  });
  it("lies above what it passes until it is there, so that a press meets what is seen there", () => {
    open({ today: "ab", late: "c" }); show({ today: "dab", late: "c" }); const at = (...ys: number[]) => ys.map((y) => layout.at(y)?.dataset.name);
    expect(at(10, 110)).toEqual(["a", "b"]);
    pass(95); expect(at(49, 51, 151)).toEqual(["d", "a", "b"]);
    pass(94); expect(at(99.4, 99.6, 199.6)).toEqual(["d", "a", "b"]);
    pass(1); expect(at(10, 99.6, 110)).toEqual(["d", "d", "a"]);
  });
  it.each(["rgb(255, 255, 255)", "rgb(20, 20, 19)"])("has the ground of the page until it is there, so that no text is seen through another: %s", (ground) => {
    document.body.style.backgroundColor = ground; const grounds = () => [...document.querySelectorAll<HTMLElement>("[data-name]")].flatMap((el) => (layout.groundOf(el) ? [[el.dataset.name, layout.groundOf(el)]] : []));
    open({ today: "ab", facts: "xy", late: "c" }); show({ today: "adb", facts: "y", late: "c" }); // the new one and those that stay need none
    const gliding = ["b", "facts", "y", "Late", "c", "foot"].map((name) => [name, ground]); expect(grounds()).toEqual(gliding);
    pass(189); expect(grounds()).toEqual(gliding); pass(1); expect(grounds()).toEqual([]);
  });
});

describe("nothing glides", () => {
  const before = { today: "ab", late: "c" }, after = { today: "b", late: "c" }, there = { b: 0, Late: 100, c: 140, foot: 240 };
  it("with less motion", () => {
    media("(prefers-reduced-motion: reduce)"); open(before); show(after); expect(seen()).toEqual(there);
  });
  it("when the width of the window has changed, and it does with the next drawing", () => {
    open(before); const { innerWidth } = window; window.innerWidth = 700; show(after); window.innerWidth = innerWidth;
    expect(seen()).toEqual(there);
    window.innerWidth = 700; show({ today: "", late: "c" }); expect(seen().c).toBe(140); window.innerWidth = innerWidth;
  });
  it("when a line was opened or closed, and it does with the next drawing", () => {
    open({ ...before, opened: 1 }); show({ ...after, opened: 2 }); expect(seen()).toEqual(there);
    show({ today: "", late: "c", opened: 2 }); expect(seen().c).toBe(140);
  });
  it("as a line is opened, and what does by then is at its new place", () => {
    open(before); show(after); pass(95); show({ today: "db", late: "c", opened: 2 }); expect(seen()).toEqual({ d: 0, b: 100, Late: 200, c: 240, foot: 340 });
  });
  it("as the page is scrolled, and what does goes on from where it is seen then", () => {
    open(before); layout.scrollTo(30); show({ ...before }); expect(seen()).toEqual({ a: -30, b: 70, Late: 170, c: 210, foot: 310 });
    expect(["a", "b", "c"].map(movedAt)).toEqual([-Infinity, -Infinity, -Infinity]);
  });
});

describe("a page that is scrolled down", () => {
  it("keeps the first one in the window that stays there where it is, whatever goes or comes above it", () => {
    open({ today: "abd", late: "cef" }); layout.scrollTo(250); const { Late, c, foot } = seen(); expect(Late).toBe(50);
    show({ today: "bd", late: "cef" }); expect([seen(), document.documentElement.scrollTop]).toEqual([expect.objectContaining({ Late, c, foot }), 150]);
    show({ today: "xybd", late: "cef" }); expect([seen(), document.documentElement.scrollTop]).toEqual([expect.objectContaining({ Late, c, foot }), 350]);
    pass(190); expect([seen(), movedAt("c")]).toEqual([expect.objectContaining({ Late, c, foot }), -Infinity]);
  });
  it("goes by no fact, which has its place in its list, and by no row that goes to another list", () => {
    open({ today: "abd", facts: "xy", late: "cef" }); layout.scrollTo(350); expect(seen().c).toBe(30); show({ today: "bd", facts: "xy", late: "cef" }); expect([seen().c, document.documentElement.scrollTop]).toEqual([30, 250]); cleanup();
    open({ today: "abd", late: "cef" }); layout.scrollTo(335); expect(seen()).toMatchObject({ c: 5, e: 105 }); show({ today: "abdc", late: "ef" }); expect([seen().e, document.documentElement.scrollTop]).toEqual([105, 335]);
  });
  it("does so at another width too, where nothing glides", () => {
    open({ today: "abd", late: "cef" }); layout.scrollTo(250); const { innerWidth } = window; window.innerWidth = 700; show({ today: "b", late: "cef" }); window.innerWidth = innerWidth;
    expect(seen()).toMatchObject({ Late: 50, c: 90, b: -50 });
  });
  it("lets the others glide when what stood first in the window is gone, and when it cannot go up that far", () => {
    open({ today: "abd", late: "cef" }); layout.scrollTo(50); show({ today: "ad", late: "cef" }); expect(seen()).toMatchObject({ a: -50, d: 150 });
    pass(190); expect([seen(), document.documentElement.scrollTop]).toEqual([expect.objectContaining({ a: 0, d: 100 }), 0]);
  });
  it("goes along with nothing below the window while one part covers all of it", () => {
    open({ today: "ab", late: "c", more: 1000 }); layout.scrollTo(100); expect(seen()).toMatchObject({ a: -100, b: 1000 });
    show({ today: "axb", late: "c", more: 1000 }); expect([seen().a, scrolledTo()]).toEqual([-100, 100]);
    show({ today: "a", late: "c", more: 1000 }); expect([seen().a, scrolledTo()]).toEqual([-100, 100]);
  });
  it("goes back to its place when the browser has cut that to the very top meanwhile, as WebKit does while the page is shorter", () => {
    open({ today: "ab", late: "c" }); layout.scrollTo(20); const before = seen(), cut = vi.fn(() => { layout.scrollTo(0); });
    show({ today: "ab", late: "c", meanwhile: cut }); expect([cut.mock.calls.length, scrolledTo(), seen()]).toEqual([1, 20, before]);
  });
  it("starts from the place that is left when it gets too short for the one before, and does not go back to that while things glide below its end, as Chromium does", () => {
    const { innerHeight } = window; window.innerHeight = 1290; onTestFinished(() => { window.innerHeight = innerHeight; });
    open({ today: "abd", late: "c" }); layout.scrollTo(62); const { a, b, Late, c, foot } = seen(); expect(b).toBe(38);
    show({ today: "ab", late: "c" }); expect([seen(), scrolledTo()]).toEqual([{ a, b, Late, c, foot }, 50]);
    pass(190); expect([seen(), scrolledTo()]).toEqual([{ a: -50, b: 50, Late: 150, c: 190, foot: 290 }, 50]);
  });
  it("keeps the part below where it is while nothing else is in the window", () => {
    open({ today: "abd", late: "c" }); layout.scrollTo(600); expect(seen().foot).toBe(-160);
    show({ today: "b", late: "c" }); expect([seen().foot, document.documentElement.scrollTop]).toEqual([-160, 400]);
  });
});

describe("a page that is scrolled down, with a column beside the list", () => {
  /** Puts the pointer into a column until the test is over. */
  const pointInto = (column: string) => {
    const matches = Element.prototype.matches;
    const spy = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, query) { return query === ":hover" ? !!document.querySelector(column)?.contains(this) : matches.call(this, query); });
    onTestFinished(() => { spy.mockRestore(); });
  };
  const start = { today: "abd", late: "cef", beside: "stuvwx" }, after = { ...start, today: "bd" };
  const opened = () => { open(start); layout.scrollTo(250); const { Late, u, v } = seen(); expect([Late, u, v]).toEqual([50, -50, 50]); };

  it("keeps the list where it is while neither the pointer nor the focus is anywhere in it", () => {
    opened(); show(after); expect([seen().Late, scrolledTo()]).toEqual([50, 150]);
    pass(190); expect([seen(), scrolledTo()]).toEqual([expect.objectContaining({ Late: 50, u: 50, v: 150 }), 150]);
  });
  it.each(["pointer", "focus"])("keeps the column beside the list where it is while that has the %s, and the list glides", (what) => {
    opened(); if (what === "pointer") pointInto(".d-side"); else document.querySelector<HTMLElement>('[data-name="v"]')!.focus({ preventScroll: true });
    show(after); expect([seen(), scrolledTo()]).toEqual([expect.objectContaining({ Late: 50, u: -50, v: 50 }), 250]);
    pass(190); expect([seen(), scrolledTo()]).toEqual([expect.objectContaining({ Late: -50, u: -50, v: 50 }), 250]);
  });
  it("goes by no column that is scrolled away, though it has the focus", () => {
    open({ ...start, beside: "st" }); document.querySelector<HTMLElement>('[data-name="s"]')!.focus({ preventScroll: true }); layout.scrollTo(250);
    show({ ...after, beside: "st" }); pass(190); expect([seen().Late, scrolledTo()]).toEqual([50, 150]);
  });
  it("goes by the pointer before the focus", () => {
    opened(); document.querySelector<HTMLElement>('[data-name="v"]')!.focus({ preventScroll: true }); pointInto(".d-list");
    show(after); pass(190); expect([seen(), scrolledTo()]).toEqual([expect.objectContaining({ Late: 50, v: 150 }), 150]);
  });
  it("keeps the list where it is when a row of the column beside it goes, unless the pointer is in that column", () => {
    const gone = { ...start, beside: "tuvwx" };
    opened(); show(gone); pass(190); expect([seen(), scrolledTo()]).toEqual([expect.objectContaining({ Late: 50, v: -50 }), 250]); cleanup();
    opened(); pointInto(".d-side"); show(gone); pass(190); expect([seen(), scrolledTo()]).toEqual([expect.objectContaining({ Late: 150, v: 50 }), 150]);
  });
});

describe("the time of the drawing that put a row in another place", () => {
  it("is kept for each that has moved or is new, however it moved, and for no other", () => {
    open({ today: "ab", late: "c" }); expect(["a", "b", "c", "d"].map(movedAt)).toEqual([-Infinity, -Infinity, -Infinity, -Infinity]);
    pass(1000); const first = performance.now(); show({ today: "adb", late: "c" }); expect(["a", "d", "b", "c"].map(movedAt)).toEqual([-Infinity, first, first, first]);
    pass(95); show({ today: "adb", late: "c" }); expect(movedAt("b")).toBe(first); // it is still on its way
    pass(1000); media("(prefers-reduced-motion: reduce)"); show({ today: "adb", late: "ec" }); expect(["a", "d", "c"].map(movedAt)).toEqual([-Infinity, first, performance.now()]);
  });
  it("is told of all else by its element: a heading, a list, and a fact that has moved with its list or in it, or is new there", () => {
    const at = (name: string) => movedAt(document.querySelector(`[data-name="${name}"]`)!);
    open({ today: "ab", facts: "xyz", late: "c" }); expect(["facts", "x", "Late", "foot"].map(at)).toEqual([-Infinity, -Infinity, -Infinity, -Infinity]);
    pass(1000); const first = performance.now(); show({ today: "b", facts: "xyz", late: "c" }); expect(["facts", "x", "Late", "foot"].map(at)).toEqual([first, first, first, first]);
    pass(1000); show({ today: "b", facts: "xvyz", late: "c" }); expect(["facts", "x", "v", "y", "Late"].map(at)).toEqual([first, first, performance.now(), performance.now(), performance.now()]);
    expect(movedAt(document.createElement("li"))).toBe(-Infinity);
  });
  it("stays the same when a drawing in the middle of the way moves nothing, though what is seen goes on while that is measured, as in WebKit", () => {
    open({ today: "ab", late: "c" }); show({ today: "b", late: "c" }); const first = performance.now(); pass(60);
    const goesOn = vi.fn(() => pass(10)); show({ today: "b", late: "c", meanwhile: goesOn });
    expect([goesOn.mock.calls.length, movedAt("b"), movedAt("c")]).toEqual([1, first, first]);
    pass(120); expect(seen()).toEqual({ b: 0, Late: 100, c: 140, foot: 240 }); // 190 ms after it began, so nothing began anew
  });
  it("is none for less than a pixel, which nobody sees, though a browser tells a place in whole ones", () => {
    open({ today: "ab" }); show({ today: "ab", more: 0.6 }); expect([movedAt("b"), seen().b]).toEqual([-Infinity, 100.6]);
    show({ today: "ab", more: 2.7 }); expect([movedAt("b"), seen().b]).toEqual([performance.now(), 100.6]);
  });
});
