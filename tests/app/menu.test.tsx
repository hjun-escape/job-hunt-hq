import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { useMedia } from "../../src/ui/useMedia";
import { app, now } from "../domain/made";
import { px, ZEROS } from "../styles/rules";
import { go, media, openAt, pass } from "./openAt";

afterEach(() => { media(); vi.useRealTimers(); });

const more = () => screen.getByRole("button", { name: "More" });
/** A press with a pointer. Enter, Space and a screen reader make a click without one, whose `detail` is 0. */
const tap = () => fireEvent.click(more(), { detail: 1 });
const rest = () => Array.from(document.querySelectorAll("#nav-rest a")).map((a) => a.textContent);
const isOpen = () => {
  const said = more().getAttribute("aria-expanded") === "true";
  expect(document.getElementById(more().getAttribute("aria-controls")!)!.classList.contains("open")).toBe(said);
  return said;
};

it("has four items and the others under More, which is marked when the page is one of them", async () => {
  await openAt(now, { hash: "#/prep", apps: [app("Fernway")] });
  expect(rest()).toEqual(["Interviews", "Assets", "Answers", "Prep", "Profile", "Settings"]);
  expect([more().classList.contains("active"), more().getAttribute("aria-current")]).toEqual([true, "true"]);
  await go("#/contacts");
  expect([more().classList.contains("active"), more().getAttribute("aria-current")]).toEqual([false, null]);
  act(() => media("(max-width: 374px)")); // there it is one of the others
  expect(more().classList.contains("active")).toBe(true);
  await go("#/search?q=a"); // a page that is not in the menu
  expect(document.querySelectorAll(".nav .active, .nav [aria-current]")).toHaveLength(0);
});

it("counts four of what a viewer can see, and three on the narrowest phones", async () => {
  await openAt(now, { canEdit: false, apps: [app("Fernway")] });
  expect(rest()).toEqual(["Prep", "Settings"]);
  act(() => media("(max-width: 374px)"));
  expect(rest()).toEqual(["Interviews", "Prep", "Settings"]);
});

it("keeps every link in the order of the menu, and the button after them", async () => {
  const all = () => Array.from(document.querySelectorAll(".nav a, .nav button")).map((el) => el.textContent);
  const names = ["Dashboard", "Applications", "Companies", "Contacts", "Interviews", "Assets", "Answers", "Prep", "Profile", "Settings", "More"];
  await openAt(now, { apps: [app("Fernway")] });
  expect(all()).toEqual(names);
  act(() => media("(max-width: 374px)"));
  expect(all()).toEqual(names);
});

it("closes with Escape, with a press outside and with a choice", async () => {
  await openAt(now, { apps: [app("Fernway")] });
  for (const close of [() => fireEvent.keyDown(window, { key: "Escape" }), () => fireEvent.pointerDown(document.body), () => fireEvent.click(screen.getByRole("link", { name: "Answers" }))]) {
    tap();
    expect(more().getAttribute("aria-expanded")).toBe("true");
    close();
    expect(more().getAttribute("aria-expanded")).toBe("false");
  }
});

it.each<[string, () => unknown]>([
  ["a second press on More", () => tap()],
  ["the page that is open already", () => fireEvent.click(screen.getByRole("link", { name: "Companies" }))],
  ["another page, as by the back button", () => go("#/prep")],
  ["a record on the same page", () => go("#/companies/Fernway")],
  ["the focus going to the page", () => act(() => screen.getByRole("searchbox").focus())],
])("closes with %s", async (_how, close) => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] });
  tap();
  expect(isOpen()).toBe(true);
  await close();
  expect(isOpen()).toBe(false);
});

it("stays open with a press, the focus or another key in it", async () => {
  await openAt(now, { apps: [app("Fernway")] });
  tap();
  const link = screen.getByRole("link", { name: "Settings" });
  fireEvent.pointerDown(link);
  act(() => link.focus());
  fireEvent.keyDown(link, { key: "Tab" });
  fireEvent.pointerDown(more()); // or the press would close it, and the click after it open it again
  expect(isOpen()).toBe(true);
});

it("gives the focus to More when what had it goes out of sight, and moves it from nowhere else", async () => {
  await openAt(now, { apps: [app("Fernway")] });
  const link = screen.getByRole("link", { name: "Answers" });
  for (const close of [() => fireEvent.keyDown(link, { key: "Escape" }), () => fireEvent.click(link)]) {
    tap();
    act(() => link.focus());
    close();
    await pass(0);
    expect([isOpen(), document.activeElement]).toEqual([false, more()]);
  }
  // In the bar, and on a computer, where the list is always there, a link keeps it.
  const first = screen.getByRole("link", { name: "Companies" });
  tap();
  for (const one of [first, link]) { act(() => one.focus()); fireEvent.click(one); await pass(0); expect(document.activeElement).toBe(one); }
});

it.each([["", "Interviews"], ["(max-width: 374px)", "Contacts"]])("gives the focus to the first link behind More when no pointer pressed it, and back to More with Escape %s", async (query, name) => {
  act(() => media(query));
  await openAt(now, { apps: [app("Fernway")] });
  const first = screen.getByRole("link", { name });
  // A browser gives none to what is not on the screen yet.
  const onScreen: boolean[] = [];
  first.addEventListener("focus", () => onScreen.push(first.closest("#nav-rest.open") !== null));
  act(() => more().focus());
  fireEvent.click(more());
  expect([isOpen(), document.activeElement, onScreen]).toEqual([true, first, [true]]);
  fireEvent.keyDown(first, { key: "Escape" });
  expect([isOpen(), document.activeElement]).toEqual([false, more()]);
  tap();
  expect([isOpen(), document.activeElement]).toEqual([true, more()]);
  fireEvent.click(more());
  expect([isOpen(), document.activeElement]).toEqual([false, more()]);
  // A screen reader can press More while the focus is still in the list.
  for (let press = 0; press < 2; press++) fireEvent.click(more());
  expect([isOpen(), document.activeElement]).toEqual([false, more()]);
});

it("takes Enter that is still held down for the same press, so that More opens its list and not the first page in it", async () => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] });
  act(() => more().focus());
  const enter = (el: Element, repeat: boolean) => fireEvent.keyDown(el, { key: "Enter", repeat }); // false when it is prevented
  // jsdom makes no press out of Enter, so the press that a browser makes of it is the second line.
  expect(enter(more(), false)).toBe(true);
  fireEvent.click(more());
  const first = screen.getByRole("link", { name: "Interviews" });
  expect([isOpen(), document.activeElement, enter(first, true), enter(first, true)]).toEqual([true, first, false, false]);
  expect(enter(first, false)).toBe(true); // a press of its own
  for (const key of ["Tab", "ArrowDown", " "]) expect(fireEvent.keyDown(first, { key, repeat: true }), key).toBe(true);
});

it.each<[string, string, string, string, () => Element]>([
  ["fewer, from a link in the list", "", "(max-width: 374px)", "Answers", more],
  ["more, from the link that joins them", "(max-width: 374px)", "", "Contacts", more],
  ["fewer, from a link in the bar", "", "(max-width: 374px)", "Companies", () => screen.getByRole("link", { name: "Companies" })],
])("closes the list when the bar has %s, and gives the focus to More only from the list", async (_what, before, after, name, has) => {
  act(() => media(before));
  await openAt(now, { apps: [app("Fernway")] });
  const inBar = () => document.querySelectorAll(".nav > a").length;
  tap();
  act(() => screen.getByRole("link", { name }).focus());
  expect([isOpen(), inBar()]).toEqual([true, before ? 3 : 4]);
  act(() => media(after));
  expect([isOpen(), inBar(), document.activeElement]).toEqual([false, after ? 3 : 4, has()]);
  tap();
  expect(isOpen()).toBe(true);
});

it("takes a browser that cannot tell how wide the window is for a wide one", () => {
  const known = window.matchMedia;
  onTestFinished(() => { window.matchMedia = known; });
  const Asks = () => <p>{String(useMedia("(max-width: 374px)"))}</p>;
  act(() => media("(max-width: 374px)"));
  render(<Asks />);
  expect(screen.getByText("true")).toBeTruthy();
  cleanup();
  Reflect.deleteProperty(window, "matchMedia");
  render(<Asks />);
  expect(screen.getByText("false")).toBeTruthy();
});

describe("in the stylesheet", () => {
  const css = readFileSync("src/styles/app.css", "utf8");
  /** Opens the app with app.css. jsdom takes a block only for "screen", so the ones that hold in this window are named so, and
   * it knows no pointer, so `data-hover` stands for one. */
  async function openWide(width: number): Promise<(el: Element | string, property: string) => string> {
    const style = document.head.appendChild(document.createElement("style"));
    onTestFinished(() => style.remove());
    await openAt(now, { hash: "#/prep", apps: [app("Fernway")] });
    style.textContent = css.replaceAll(":hover", "[data-hover]")
      .replace(/@media \((max|min)-width: (\d+)px\)/g, (query, side, px) => ((side === "max" ? width <= Number(px) : width >= Number(px)) ? "@media screen" : query));
    return (el, property) => getComputedStyle(typeof el === "string" ? document.querySelector(el)! : el).getPropertyValue(property);
  }

  it.each([[1440, "200px"], [1430, "200px"], [1429, "152px"], [900, "152px"], [899, "132px"], [721, "132px"]])("is a column with every page and without More at %i px", async (width, column) => {
    const styleOf = await openWide(width);
    expect(styleOf(".shell", "grid-template-columns")).toBe(`${column} minmax(0, 1fr)`);
    expect([styleOf("#nav-rest", "display"), styleOf(".nav-more", "display"), styleOf(".nav", "position")]).toEqual(["contents", "none", "sticky"]);
  });

  it("is a bar on a phone, and More shows the others above it, big enough for a thumb", async () => {
    const styleOf = await openWide(720);
    expect([styleOf(".shell", "display"), styleOf(".nav", "position"), styleOf(".nav", "display"), styleOf(".nav-more", "display")]).toEqual(["block", "fixed", "grid", "block"]);
    expect(styleOf(".nav", "height")).toBe("auto"); // the column is as high as the window, and that bar would cover the page
    expect([styleOf(".brand", "display"), styleOf("#nav-rest", "display")]).toEqual(["none", "none"]);
    tap();
    // jsdom lays nothing out, so this is what puts the list into the window: the bar at the lower edge and the list on top of it,
    // both from side to side. With the bar at the upper edge the whole list would lie outside.
    expect(styleOf(".nav", "inset")).toBe("auto 0 0 0");
    expect(["display", "position", "bottom", "left", "right"].map((property) => styleOf("#nav-rest", property))).toEqual(["grid", "absolute", "100%", "0px", "0px"]);
    for (const property of ["overflow", "overflow-x", "overflow-y"]) expect(styleOf(".nav", property), property).not.toMatch(/auto|clip|hidden|scroll/); // it would cut off the list, which stands outside the bar
    expect([styleOf(".nav", "background"), styleOf("#nav-rest", "background")]).toEqual(["var(--bg)", "var(--raised)"]); // or the page shows through
    for (const item of document.querySelectorAll(".nav > .nav-item")) {
      expect(parseFloat(styleOf(item, "height")), item.textContent!).toBeGreaterThanOrEqual(44);
      expect(styleOf(item, "line-height"), item.textContent!).toBe(styleOf(item, "height")); // or its word sticks to the upper edge
    }
  });

  // A phone can make text larger, and a line height in px with it. In a box of a fixed height the word would slide down and be cut.
  it("keeps the words of the bar at their size, because five of them fit at one size only, and lets those of the list grow with their boxes", async () => {
    const styleOf = await openWide(390);
    tap();
    const bar = [...document.querySelectorAll(".nav > .nav-item")], list = [...document.querySelectorAll(".nav-rest .nav-item")];
    expect([bar.length, list.length]).toEqual([5, 6]);
    // jsdom knows only the name with the prefix, which a phone with iOS asks for. Android asks for the other one. The flow has it too: the
    // places of its names are reckoned for one size.
    const kept = [...css.matchAll(/([^{}]+)\{([^{}]*text-size-adjust[^{}]*)\}/g)].map(([, places, rule]) => [places.replace(/\/\*.*?\*\//gs, "").trim(), rule.match(/[\w-]*text-size-adjust: [^;]+;/g)]);
    const both = ["-webkit-text-size-adjust: 100%;", "text-size-adjust: 100%;"];
    expect(kept).toEqual([[".flow", both], [".nav > .nav-item, .nav-more", both]]);
    for (const item of bar) expect(styleOf(item, "-webkit-text-size-adjust"), item.textContent!).toBe("100%");
    for (const item of list) {
      expect(["-webkit-text-size-adjust", "height", "white-space"].map((property) => styleOf(item, property)), item.textContent!).toEqual(["", "auto", "nowrap"]);
      // One line at the usual size of 16 px, with the same space above and below, is as high as the box at least.
      const line = styleOf(item, "line-height"), [above, , below = above] = styleOf(item, "padding").split(" ").map(parseFloat);
      expect(line, item.textContent!).toMatch(/^[\d.]+$/); // a number, which the letters are multiplied with, also larger ones
      expect([parseFloat(styleOf(item, "min-height")), Number(line) * 16 + above + below], item.textContent!).toEqual([48, 48]);
    }
  });

  it("has two columns in the list, and one where larger letters would cut a word of it", async () => {
    const styleOf = await openWide(390);
    tap();
    const FILLED = /^repeat\(auto-fill, minmax\((.+), 1fr\)\)$/, said = styleOf("#nav-rest", "grid-template-columns");
    expect(said).toMatch(FILLED);
    const least = said.replace(FILLED, "$1");
    const columns = (wide: number, letters: { text?: number; zero?: number }) => Math.max(1, Math.floor(wide / px(least, { ...letters, all: wide })));
    for (let wide = 304; wide <= 704; wide += 10) {
      for (const zero of ZEROS) expect(columns(wide, { zero }), `${wide} px`).toBe(2);
      // "Interviews" takes 74 px and has 8 beside it on both sides.
      for (const text of [1, 1.15, 1.3, 1.5, 2]) expect(wide / columns(wide, { text }) - 16, `${wide} px, letters ${text} times as large`).toBeGreaterThanOrEqual(74 * text);
    }
    expect([columns(374, { text: 2 }), columns(304, { text: 2 })]).toEqual([2, 1]);
  });

  it("shares the width of the bar between its words, so that the end of More stays inside the narrowest windows, and has larger ones in the list", async () => {
    const styleOf = await openWide(360);
    act(() => media("(max-width: 374px)"));
    const looks = (selector: string, ...properties: string[]) => Array.from(document.querySelectorAll(selector), (item) => properties.map((property) => styleOf(item, property)));
    // A column of a grid is as wide as its words where there is room, and else a word that can be cut gives way.
    expect([styleOf(".nav", "grid-auto-flow"), looks(".nav > .nav-item", "padding", "white-space", "font-size", "text-align")]).toEqual(["column", Array(4).fill(["0px", "nowrap", "var(--fs-small)", "center"])]);
    expect(looks(".nav > .nav-item", "overflow", "text-overflow").slice(0, 3)).toEqual(Array(3).fill(["hidden", "ellipsis"]));
    expect(styleOf(".nav-more", "overflow")).toBe("visible");
    expect(looks("#nav-rest .nav-item", "font-size", "text-align")).toEqual(Array(7).fill(["var(--fs-section)", "left"]));
  });

  // Nothing is laid out here, so the next three name the lines that do it in a browser, where it was measured.
  it.each([1440, 844])("scrolls by itself in a window that is lower than the menu, and only up and down, at %i px", async (width) => {
    const styleOf = await openWide(width);
    // As high as what can be seen of the window: the end of a higher one could not be reached.
    expect([styleOf(".nav", "height"), styleOf(".nav", "overflow")]).toEqual(["100dvh", "hidden auto"]);
    expect(parseFloat(styleOf(".nav", "scroll-padding-block"))).toBeGreaterThanOrEqual(4); // the ring around what has the focus, and its gap
  });

  it.each([720, 390])("scrolls the open list on a phone, which is no higher than what the bar leaves of the window, at %i px", async (width) => {
    const styleOf = await openWide(width);
    tap();
    expect([styleOf("#nav-rest", "max-height"), styleOf("#nav-rest", "overflow-y")]).toEqual(["calc(100dvh - 100%)", "auto"]); // the 100% are the bar
    expect(parseFloat(styleOf("#nav-rest", "scroll-padding-block"))).toBeGreaterThanOrEqual(4);
  });

  it.each([[1430, "nowrap"], [900, "nowrap"], [899, "normal"], [390, "normal"]])("keeps the day and the time in one piece as long as they stand beside the search, at %i px", async (width, wraps) => {
    const styleOf = await openWide(width);
    await go("#/");
    const title = (...properties: string[]) => properties.map((property) => styleOf(".topbar .title", property));
    // The search gives way to them, and digits of one width keep it where it is from one minute to the next.
    expect(title("flex-shrink", "white-space", "font-variant-numeric")).toEqual(["0", wraps, "tabular-nums"]);
    expect(styleOf(".topbar form", "min-width")).toBe("0"); // or it is never narrower than its box
    if (width < 900) expect(title("flex-basis", "min-width")).toEqual(["100%", "0"]); // a line of their own, no wider than the page
  });

  it("covers neither the end of the page nor what gets the focus", async () => {
    const styleOf = await openWide(390);
    const bar = parseFloat(styleOf(".nav-more", "height")) + 1; // and the line above it
    expect(Number(/^calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)$/.exec(styleOf(".main", "padding-bottom"))?.[1])).toBeGreaterThan(bar);
    expect(parseFloat(styleOf("html", "scroll-padding-bottom"))).toBeGreaterThan(bar);
  });

  it("leaves room for the bar of the phone itself below its own, and so do the messages above it", () => {
    const phone = css.slice(css.indexOf("@media (max-width: 720px)"));
    expect(phone).toMatch(/\n  \.nav \{[^}]*padding: 0 4px env\(safe-area-inset-bottom\);/);
    expect(phone).toMatch(/\n  \.toasts \{ bottom: 72px; margin-bottom: env\(safe-area-inset-bottom\);/);
  });

  it("lies over a message that stays while its list is open, and else below it and below a record", async () => {
    const styleOf = await openWide(390);
    const layer = (selector: string) => Number(styleOf(selector, "z-index"));
    const record = document.body.appendChild(Object.assign(document.createElement("div"), { className: "drawer-backdrop" }));
    onTestFinished(() => record.remove());
    expect([layer(".nav") < layer(".drawer-backdrop"), layer(".nav") < layer(".toasts")]).toEqual([true, true]);
    tap();
    expect(layer(".nav")).toBeGreaterThan(layer(".toasts"));
  });

  it.each([[1440, "var(--surface-2)"], [390, "none"]])("marks the page by a heavier text and not by blue at %i px, and shows the pointer by a ground only where a touch leaves none behind", async (width, ground) => {
    const styleOf = await openWide(width);
    const [here, other] = ["prep", "settings"].map((key) => document.querySelector(`.nav a[href="#/${key}"]`)!);
    const looks = () => [here, other].map((el) => ["color", "font-weight", "background"].map((property) => styleOf(el, property)));
    const light = expect.not.stringMatching("600");
    expect(looks()).toEqual([["var(--text)", "600", "none"], ["var(--text-muted)", light, "none"]]);
    for (const el of [here, other]) el.toggleAttribute("data-hover", true);
    expect(looks()).toEqual([["var(--text)", "600", ground], ["var(--text)", light, ground]]);
  });
});
