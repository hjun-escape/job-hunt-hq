import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { navigate } from "../../src/app/router";
import { PAGES } from "../../src/app/routes";
import { Drawer } from "../../src/ui/Drawer";
import { app, now, person, round, step } from "../domain/made";
import { enterOn, go, media, openAt, pass, press, travel } from "./openAt";

afterEach(() => { media(); cleanup(); vi.useRealTimers(); document.documentElement.scrollTop = 0; });

const apps = [app("Fernway", "applied"), app("Noru Bank", "screening")];
const focused = () => document.activeElement as HTMLElement;
/** Where Tab goes from what has the focus. jsdom does not do that itself. */
const afterTab = () => Array.from(document.querySelectorAll("a[href], button:enabled, input:enabled, select:enabled")).find((el) => focused().compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);

it("goes on at the heading of the applications page after Enter on a stage of the dashboard, and Tab reaches its first control", async () => {
  await openAt(now, { apps });
  await enterOn(screen.getByRole("link", { name: /^Screening, 1 now/ }));
  expect(window.location.hash).toBe("#/applications?status=screening");
  expect([focused(), focused().tabIndex]).toEqual([screen.getByRole("heading", { level: 1, name: "Applications" }), -1]); // Tab does not stop there again
  expect(afterTab()).toBe(screen.getByRole("button", { name: "Table view" }));
});

it.each<[string, string, () => HTMLElement, string]>([
  ["another address that is typed", "#/", () => screen.getByRole("combobox", { name: "Filter by tier" }), "Today"],
  ["a page that is not there", "#/nowhere", () => screen.getByRole("button", { name: "Table view" }), "Nothing at /nowhere"],
])("goes on at the heading after %s", async (_how, hash, on, heading) => {
  await openAt(now, { hash: "#/applications", apps });
  act(() => on().focus());
  await go(hash);
  expect(focused()).toBe(screen.getByRole("heading", { name: heading }));
});

it("goes on at the heading when the page that is not there is left by its link", async () => {
  await openAt(now, { hash: "#/nowhere", apps });
  await enterOn(screen.getByRole("link", { name: "Go to the dashboard" }));
  expect(focused()).toBe(screen.getByRole("heading", { level: 1, name: "Today" }));
});

/** How far the page is scrolled. */
const root = document.documentElement;
/** The link of a stage on the dashboard, which is a new one each time the page is drawn anew. */
const stage = (name: string) => screen.getByRole("link", { name: new RegExp(`^${name}, 1 now`) });
const where = () => [root.scrollTop, focused()];
const heading = (name: string) => screen.getByRole("heading", { name });

/** Presses a link with a mouse or a finger, on the words in it. A browser gives the focus to `on` then, and calls the click only
 * after that. */
const pressWith = (on: (link: HTMLElement) => HTMLElement) => async (link: HTMLElement) => {
  act(() => { focused().blur(); on(link).focus(); });
  fireEvent.click(link.firstElementChild ?? link, { detail: 1 });
  await pass(1);
};
/** Safari gives none to a link or a button, but to the page around it. */
const pressInSafari = pressWith(() => document.getElementById("main")!);
const pressWithoutFocus = pressWith(() => document.body);
describe.each<[string, (link: HTMLElement) => Promise<void>]>([
  ["Enter", enterOn],
  ["a mouse or a finger", pressWith((link) => link)],
  ["a mouse or a finger in Safari", pressInSafari],
  ["a press that leaves the focus nowhere", pressWithoutFocus],
])("after %s on a stage", (_how, pressOn) => {
  it("begins at the top of the next page, and Back leads to the place and to that stage, Forward to those of the list", async () => {
    await openAt(now, { apps });
    root.scrollTop = 1000;
    await pressOn(stage("Screening"));
    expect(where()).toEqual([0, heading("Applications")]);
    root.scrollTop = 120;
    await travel(-1);
    expect(where()).toEqual([1000, stage("Screening")]);
    root.scrollTop = 900;
    await travel(1);
    expect(where()).toEqual([120, heading("Applications")]);
    await travel(-1);
    expect(where()).toEqual([900, stage("Screening")]);
  });

  it("leads there too over two pages at once, and over an address that is not there", async () => {
    await openAt(now, { apps });
    root.scrollTop = 1000;
    await pressOn(stage("Applied"));
    root.scrollTop = 120;
    await go("#/companies");
    expect(where()).toEqual([0, heading("Companies")]);
    await travel(-2);
    expect(where()).toEqual([1000, stage("Applied")]);
    await go("#/nowhere");
    expect(where()).toEqual([0, heading("Nothing at /nowhere")]);
    await travel(-1);
    expect(where()).toEqual([1000, stage("Applied")]);
  });
});

describe("what had the focus, on the page as it is drawn anew", () => {
  /** Opens a page of its own, which draws these controls on the first visit and those on every other. */
  async function openPage(first: ReactNode, then: ReactNode = first) {
    let visits = 0;
    PAGES.trial = () => { const [n] = useState(() => ++visits); return <><h2>Trial</h2>{n === 1 ? first : then}</>; };
    onTestFinished(() => { delete PAGES.trial; });
    await openAt(now, { hash: "#/trial", apps });
  }
  /** Leaves the page while this has the focus, and comes back. */
  async function leaveFrom(el: HTMLElement) {
    act(() => el.focus());
    await go("#/companies");
    await travel(-1);
    expect(el.isConnected).toBe(false);
  }

  it("is the same one of several links with one address, or the first where they have become fewer", async () => {
    const two = <><a href="#/assets">Other</a><a href="#/companies">One</a><a href="#/companies">Two</a></>;
    await openPage(two);
    await leaveFrom(screen.getByText("Two"));
    expect(focused()).toBe(screen.getByText("Two")); cleanup();
    await openPage(two, <><a href="#/assets">Other</a><a href="#/companies">One</a></>);
    await leaveFrom(screen.getByText("Two"));
    expect(focused()).toBe(screen.getByText("One"));
  });

  it("is not the link that was pressed before, to somewhere else", async () => {
    await openPage(<><a href="#/assets" onClick={(e) => e.preventDefault()}>Stays</a><button type="button" id="b">Press</button></>);
    await pressWithoutFocus(screen.getByText("Stays"));
    await leaveFrom(screen.getByText("Press"));
    expect(focused()).toBe(screen.getByText("Press"));
  });

  it("is not left to the heading for a link that was pressed for another tab, when Back leads to the same", async () => {
    await openPage(<a href="#/companies" onClick={(e) => e.preventDefault()}>Stays</a>);
    await go("#/companies");
    act(() => rowOf("Fernway").focus());
    await go("#/trial");
    await enterOn(screen.getByText("Stays"));
    await travel(-1);
    expect(focused()).toBe(rowOf("Fernway"));
  });

  it("is not a link on the page for one in the menu that leads to the same", async () => {
    await openPage(<a href="#/companies">Here</a>);
    const menu = screen.getByRole("link", { name: "Companies" });
    await enterOn(menu);
    await travel(-1);
    expect([screen.getByText("Here").isConnected, focused()]).toEqual([true, menu]);
  });

  it.each<[string, string, () => HTMLElement]>([
    ["a row of a table", "#/applications", () => screen.getByText("Noru Bank").closest("tr")!],
    ["a card of the board", "#/applications?view=board", () => screen.getByText("Noru Bank").closest("article")!],
    ["the button of a task", "#/", () => screen.getByRole("button", { name: /^Done: Call them/ })],
    ["the button of a line", "#/", () => screen.getAllByRole("button", { name: /^Show: / })[0]],
    ["the button of a fact", "#/", () => document.querySelector<HTMLElement>("button.d-fact")!],
    ["a box with an id of its own", "#/settings", () => document.getElementById("home-tz")!],
  ])("is %s", async (_what, hash, el) => {
    const called = app("Oakline", "screening", { ...step("Call them", "2026-12-25"), recruiterContactId: "Noor-Haddad" });
    await openAt(now, { hash, apps: [...apps, called, app("Tidewater"), app("Clover Legal")], contacts: [person("Noor Haddad")] });
    await leaveFrom(el());
    expect(focused()).toBe(el());
  });

  it.each<[string, ReactNode]>([
    ["is gone", null],
    ["takes none any more", <button key="b" type="button" id="b" disabled>Press</button>],
  ])("is the heading where it %s", async (_how, then) => {
    await openPage(<button type="button" id="b">Press</button>, then);
    await leaveFrom(screen.getByText("Press"));
    expect(focused()).toBe(heading("Trial"));
  });

  it("is the heading where nothing had it, or something without a name", async () => {
    await openAt(now, { hash: "#/applications", apps });
    await leaveFrom(screen.getByRole("combobox", { name: "Filter by tier" }));
    expect(focused()).toBe(heading("Applications"));
    act(() => focused().blur());
    await go("#/companies"); await travel(-1);
    expect(focused()).toBe(heading("Applications"));
  });
});

it("begins at the top after a press in the menu too, which keeps the focus, and Back gives it to what had it on the page", async () => {
  await openAt(now, { apps });
  root.scrollTop = 1000;
  await enterOn(stage("Applied"));
  root.scrollTop = 120;
  const menu = screen.getByRole("link", { name: "Companies" });
  await enterOn(menu);
  expect(where()).toEqual([0, menu]);
  await travel(-1);
  expect(where()).toEqual([120, menu]); // it had the focus as the list was left, and is still there
  await travel(-1);
  expect(where()).toEqual([1000, stage("Applied")]);
});

it("begins at the top of every page that is opened, also of the one that the app began on, and nowhere else", async () => {
  await openAt(now, { apps });
  await go("#/applications");
  root.scrollTop = 800;
  await enterOn(screen.getByRole("link", { name: "Dashboard" }));
  expect(root.scrollTop).toBe(0);
  await go("#/applications");
  root.scrollTop = 800;
  await go("#/applications?view=board");
  expect(root.scrollTop).toBe(800); // it is the same page
  await go("#/companies");
  expect(root.scrollTop).toBe(0);
});

it("puts the place back on a page that stays, too, and takes the focus from nothing there", async () => {
  await openAt(now, { hash: "#/applications", apps });
  root.scrollTop = 300;
  const board = screen.getByRole("button", { name: "Board view" });
  await enterOn(board);
  expect(where()).toEqual([300, board]); // it is the same page
  root.scrollTop = 800;
  await travel(-1);
  expect(where()).toEqual([300, board]);
  await travel(1);
  expect(where()).toEqual([800, board]);
});

it("leads back from one entry to another with the same address, too, of which a browser tells only by the entry", async () => {
  await openAt(now, { hash: "#/applications", apps });
  root.scrollTop = 1572;
  await enterOn(rowOf("Noru Bank")); await press("Close");
  root.scrollTop = 40;
  await enterOn(rowOf("Fernway")); await press("Close");
  root.scrollTop = 60;
  await travel(-2);
  expect(where()).toEqual([40, rowOf("Fernway")]);
  await travel(-2);
  expect(where()).toEqual([1572, rowOf("Noru Bank")]);
  await travel(4);
  expect(where()).toEqual([60, rowOf("Fernway")]);
});

describe("steps that come faster than a page is drawn", () => {
  /** Goes these steps, one after the other. Chromium then tells of the entries one by one, and of the addresses only behind the last. */
  async function hurry(...steps: number[]) {
    const later = (e: Event) => e.stopImmediatePropagation();
    window.addEventListener("hashchange", later, true);
    for (const by of steps) { act(() => window.history.go(by)); await pass(5); }
    window.removeEventListener("hashchange", later, true);
    act(() => { for (const _ of steps) window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await pass(5);
  }
  const rowsOfCompanies = () => screen.getByText("Noru Bank", { selector: "td *" }).closest("tr")!;

  it("leave the places of the pages in between as they were", async () => {
    await openAt(now, { hash: "#/applications", apps });
    root.scrollTop = 700;
    act(() => rowOf("Fernway").focus());
    await go("#/companies");
    root.scrollTop = 300;
    act(() => rowsOfCompanies().focus());
    await go("#/interviews");
    root.scrollTop = 400;
    await hurry(-1, -1);
    expect(where()).toEqual([700, rowOf("Fernway")]);
    await hurry(1, 1);
    expect(where()).toEqual([400, heading("Interviews")]);
    await travel(-1);
    expect(where()).toEqual([300, rowsOfCompanies()]);
    await travel(-1);
    expect(where()).toEqual([700, rowOf("Fernway")]);
  });

  it("are over with the last one, also where that leads to the address that they began at", async () => {
    await openAt(now, { hash: "#/applications", apps });
    root.scrollTop = 700;
    act(() => rowOf("Fernway").focus());
    await go("#/companies");
    await go("#/applications");
    root.scrollTop = 200;
    await hurry(-1, -1);
    expect(where()).toEqual([700, rowOf("Fernway")]);
    root.scrollTop = 650; // which counts again
    await go("#/companies"); await travel(-1);
    expect(where()).toEqual([650, rowOf("Fernway")]);
  });
});

it("begins at the top of the next page, with the focus on its heading, where the browser lets no entry be marked", async () => {
  await openAt(now, { hash: "#/companies", apps });
  const spy = vi.spyOn(window.history, "replaceState").mockImplementation(() => { throw new DOMException("too often", "SecurityError"); });
  onTestFinished(() => { spy.mockRestore(); });
  for (const [hash, name] of [["#/applications", "Applications"], ["#/contacts", "Contacts"]]) {
    act(() => document.querySelector<HTMLElement>("main input:not([type=search])")!.focus());
    root.scrollTop = 1000;
    await go(hash);
    expect(where()).toEqual([0, heading(name)]);
  }
  expect(spy).toHaveBeenCalled();
});

it("leaves in the entry what others have put there", async () => {
  window.location.hash = "#/companies";
  window.history.replaceState({ theirs: 1 }, "");
  await openAt(now, { hash: "#/companies", apps });
  expect([window.history.state.theirs, Object.keys(window.history.state).length]).toEqual([1, 2]);
});

it("leads to the place that the browser goes to after the app was loaded again, which forgets its own", async () => {
  await openAt(now, { hash: "#/companies", apps });
  await go("#/applications");
  cleanup();
  await openAt(now, { hash: "#/prep", apps });
  act(() => screen.getByRole("button", { name: "Add prep item" }).focus());
  // A browser can lose that place again when what has the focus is taken out with its page.
  const focus = HTMLElement.prototype.focus;
  const spy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, how) { root.scrollTop = 0; focus.call(this, how); });
  onTestFinished(() => { spy.mockRestore(); });
  await travel(-1);
  expect(where()).toEqual([7, heading("Applications")]);
});

it("goes on in Safari at the heading once a record is closed that was opened with the mouse, and Back leads to the task", async () => {
  await openAt(now, { apps, interviews: [round("Fernway", "2026-12-28T10:00")] });
  const link = () => document.querySelector<HTMLElement>("a[href='#/interviews/Fernway-2026-12-28T10-00']")!;
  root.scrollTop = 1000;
  await pressInSafari(link());
  expect(where()).toEqual([0, screen.getByRole("dialog")]);
  await press("Close");
  expect(where()).toEqual([0, heading("Interviews")]);
  await travel(-1);
  expect(where()).toEqual([0, screen.getByRole("dialog")]);
  await travel(-1);
  expect(where()).toEqual([1000, link()]);
});

it("leads back from under the form for a new job too, whose button is on every page", async () => {
  await openAt(now, { apps });
  root.scrollTop = 1000;
  await enterOn(stage("Applied"));
  const button = screen.getByRole("button", { name: "Add job" });
  act(() => button.focus()); await press("Add job");
  expect(focused()).toBe(screen.getByRole("dialog"));
  await travel(-1);
  expect([screen.queryByRole("dialog"), button.isConnected, ...where()]).toEqual([null, true, 1000, stage("Applied")]);
});

describe("on a page that is not as long yet as it was", () => {
  /** How far down it can be scrolled. */
  let max = 0;
  let grow: (to: number) => void = () => {};
  beforeEach(() => {
    max = Infinity;
    let place = 0;
    Object.defineProperty(root, "scrollTop", { configurable: true, get: () => place, set: (to: number) => { place = Math.min(to, max); } });
    const seen = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class { constructor(private tell: () => void) {} observe() { seen.add(this.tell); } disconnect() { seen.delete(this.tell); } });
    grow = (to) => { max = to; seen.forEach((tell) => tell()); };
    return () => { delete (root as Partial<HTMLElement>).scrollTop; vi.unstubAllGlobals(); };
  });
  /** Leaves the dashboard at 1,000 and comes back while it is only 400 long. */
  async function comeBack() {
    await openAt(now, { apps });
    root.scrollTop = 1000;
    await enterOn(stage("Applied"));
    max = 400;
    await travel(-1);
    expect(where()).toEqual([400, stage("Applied")]);
  }

  it("shows what had the focus until then, wherever the page ends", async () => {
    const show = vi.fn();
    HTMLElement.prototype.scrollIntoView = show;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ left: 0, right: 100, top: 1200 - root.scrollTop, bottom: 1240 - root.scrollTop }) as DOMRect);
    onTestFinished(() => { vi.restoreAllMocks(); delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; });
    await comeBack(); // 400 down, where it is 800 below the top of the window, which is 768 high
    expect(show).toHaveBeenCalledTimes(1);
    grow(420); expect(show).toHaveBeenCalledTimes(2);
    grow(2000); expect([root.scrollTop, show.mock.calls.length]).toEqual([1000, 2]);
  });

  it("goes on as it grows, until the place is reached", async () => {
    await comeBack();
    await pass(1000); // as with a list that takes a second to arrive
    grow(700); expect(root.scrollTop).toBe(700);
    grow(2000); expect(root.scrollTop).toBe(1000);
    root.scrollTop = 500;
    grow(3000); expect(root.scrollTop).toBe(500);
  });

  it.each<[string, () => unknown]>([
    ["turns the wheel", () => fireEvent.wheel(document.body)],
    ["touches the page", () => fireEvent.pointerDown(document.body)],
    ["presses a key", () => fireEvent.keyDown(focused(), { key: "Tab" })],
    ["leaves the page", () => go("#/companies")],
    ["reads on for a while", () => pass(3000)],
  ])("moves no more once the person %s", async (_what, act) => {
    await comeBack();
    await act();
    root.scrollTop = 100;
    grow(2000);
    expect(root.scrollTop).toBe(100);
  });
});

it("stays on what does not leave with the page: the menu, the search box, or nothing", async () => {
  await openAt(now, { hash: "#/applications", apps });
  for (const el of [screen.getByRole("link", { name: "Companies" }), screen.getByRole("searchbox")]) {
    act(() => el.focus());
    await go("#/companies"); expect(focused()).toBe(el);
    await go("#/applications"); expect(focused()).toBe(el);
  }
  act(() => focused().blur());
  await go("#/companies");
  expect(focused()).toBe(document.body);
});

it("stays where it is while the page stays, whatever its address says", async () => {
  await openAt(now, { hash: "#/applications", apps });
  for (const el of [screen.getByRole("button", { name: "Board view" }), document.getElementById("main")!]) {
    act(() => el.focus());
    for (const hash of ["#/applications?view=board", "#/applications?status=applied"]) { await go(hash); expect(focused()).toBe(el); }
  }
});

describe("another view of the page, by an address that is typed or a bookmark,", () => {
  it.each<[string, string, () => HTMLElement, string]>([
    ["the row of a table by the board", "#/applications", () => rowOf("Noru Bank"), "#/applications?view=board"],
    ["a card by the table", "#/applications?view=board", () => screen.getByText("Noru Bank").closest("article")!, "#/applications"],
    ["the row by a filter", "#/applications", () => rowOf("Noru Bank"), "#/applications?status=applied"],
  ])("that takes away what had the focus gives it to the heading, and moves the page nowhere: %s", async (_what, hash, el, to) => {
    await openAt(now, { hash, apps });
    const had = el();
    act(() => had.focus());
    root.scrollTop = 300;
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    onTestFinished(() => { focus.mockRestore(); });
    await go(to);
    expect([had.isConnected, ...where(), focused().tabIndex, focus.mock.calls]).toEqual([false, 300, heading("Applications"), -1, [[{ preventScroll: true }]]]);
  });
  it.each<[string, () => HTMLElement]>([
    ["a row that stays in the list", () => rowOf("Fernway")],
    ["the box of a filter", () => screen.getByRole("combobox", { name: "Filter by tier" })],
    ["the menu", () => screen.getByRole("link", { name: "Applications" })],
  ])("leaves it to what still stands: %s", async (_what, el) => {
    await openAt(now, { hash: "#/applications", apps });
    const had = el();
    act(() => had.focus());
    await go("#/applications?status=applied");
    expect([screen.queryByText("Noru Bank", { selector: "td *" }), focused()]).toEqual([null, had]);
  });
  it("gives it to nothing where nothing had it, also after a press on a link that gets none", async () => {
    PAGES.trial = () => <><h2>Trial</h2><a href="#/trial?view=two">Two</a></>;
    onTestFinished(() => { delete PAGES.trial; });
    await openAt(now, { hash: "#/trial", apps });
    await go("#/trial?view=one");
    expect(focused()).toBe(document.body);
    await pressWithoutFocus(screen.getByText("Two"));
    expect([window.location.hash, focused()]).toEqual(["#/trial?view=two", document.body]);
  });
});

it("stays in the record that opens with the new page, which is out of reach until it is closed", async () => {
  await openAt(now, { apps, interviews: [round("Fernway", "2026-12-28T10:00")] });
  const refused: EventTarget[] = [];
  const watch = ({ target }: FocusEvent) => { if ((target as Element).closest("[inert]")) refused.push(target!); };
  window.addEventListener("focusin", watch);
  await enterOn(document.querySelector<HTMLElement>("a[href='#/interviews/Fernway-2026-12-28T10-00']")!);
  expect([screen.getByRole("heading", { level: 1, hidden: true }).textContent, focused()]).toEqual(["Interviews", screen.getByRole("dialog")]);
  await press("Close");
  window.removeEventListener("focusin", watch);
  expect([focused(), refused]).toEqual([heading("Interviews"), []]);
});

const rowOf = (company: string) => screen.getByText(company, { selector: "td *" }).closest("tr")!;
const PRESSES: [string, (link: HTMLElement) => Promise<void>][] = [["Enter", enterOn], ["a mouse or a finger", pressWithoutFocus]];

describe("an open record", () => {
  const record = () => screen.getByRole("dialog");
  const linkIn = (name: string) => within(record()).getByRole("link", { name });
  /** How far down the record is scrolled, and what has the focus. */
  const whereIn = () => [document.querySelector(".drawer-body")!.scrollTop, focused()];
  const scrollRecord = (to: number) => { document.querySelector(".drawer-body")!.scrollTop = to; };
  const tab = () => screen.getByRole("tab", { selected: true }).textContent;
  const choose = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
  const interviews = [round("Fernway", "2026-12-28T10:00")];

  it.each(PRESSES)("goes with its page after %s on a link in it, and Back leads to that link in it, as far down", async (_how, pressOn) => {
    await openAt(now, { hash: "#/applications", apps });
    await enterOn(rowOf("Noru Bank"));
    expect(whereIn()).toEqual([0, record()]);
    root.scrollTop = 300;
    scrollRecord(631);
    await pressOn(linkIn("Assets"));
    expect([screen.queryByRole("dialog"), ...where()]).toEqual([null, 0, heading("Assets")]);
    await travel(-1);
    expect([root.scrollTop, ...whereIn()]).toEqual([300, 631, linkIn("Assets")]);
    await travel(-1); // to the list, from which the row opened it
    expect([screen.queryByRole("dialog"), ...where()]).toEqual([null, 0, rowOf("Noru Bank")]);
    await travel(1);
    expect([root.scrollTop, ...whereIn()]).toEqual([300, 631, linkIn("Assets")]);
  });

  it("has the focus itself after Back where what had it in there has no name to find it by", async () => {
    await openAt(now, { hash: "#/applications/Fernway", apps });
    act(() => within(record()).getByRole("button", { name: "Delete application" }).focus());
    scrollRecord(631);
    await go("#/companies"); await travel(-1);
    expect(whereIn()).toEqual([631, record()]);
  });

  it("stands on the tab that was chosen at each entry of the history, and a new one on the first", async () => {
    await openAt(now, { hash: "#/applications", apps, interviews });
    await enterOn(rowOf("Fernway"));
    choose("Interviews");
    scrollRecord(200);
    await enterOn(linkIn("Open round"));
    await travel(-1);
    expect([tab(), ...whereIn()]).toEqual(["Interviews", 200, linkIn("Open round")]);
    // The next record on the same page goes on with the tab, and Back leads to the one that this one had.
    await go("#/applications/Noru-Bank");
    expect(tab()).toBe("Interviews");
    choose("Notes");
    await travel(-1);
    expect(tab()).toBe("Interviews");
    await travel(-1);
    await enterOn(rowOf("Fernway"));
    expect(tab()).toBe("Overview");
  });

  it("opens on the first tab after the app was loaded again, as every record that is opened by its address", async () => {
    await openAt(now, { hash: "#/applications/Fernway", apps });
    choose("Interviews");
    cleanup();
    await openAt(now, { hash: "#/applications/Fernway", apps });
    expect(tab()).toBe("Overview");
  });

  it("opens on the first tab also where the browser lets no entry be marked, as Safari does after a hundred", async () => {
    await openAt(now, { hash: "#/applications", apps });
    const spy = vi.spyOn(window.history, "replaceState").mockImplementation(() => { throw new DOMException("too often", "SecurityError"); });
    onTestFinished(() => { spy.mockRestore(); });
    await enterOn(rowOf("Fernway"));
    choose("Interviews");
    await go("#/companies"); await go("#/applications/Noru-Bank");
    expect(tab()).toBe("Overview");
  });

  it("on another tab is found on it from the list and from another page, both ways", async () => {
    await openAt(now, { hash: "#/applications", apps });
    await enterOn(rowOf("Fernway"));
    choose("Interviews");
    await go("#/applications/Noru-Bank"); // on Interviews too, which nobody has chosen here
    await go("#/companies");
    await travel(-1);
    expect(tab()).toBe("Interviews");
    await travel(-2);
    expect(screen.queryByRole("dialog")).toBeNull();
    await travel(1);
    expect(tab()).toBe("Interviews");
  });

  describe("that is closed after Back from a link in it", () => {
    /** Follows a link in the record, comes back and closes it. */
    async function lookAway(link: string) {
      await enterOn(linkIn(link));
      await travel(-1);
      await press("Close");
      expect(screen.queryByRole("dialog")).toBeNull();
    }

    it("gives the focus to the row that had opened it", async () => {
      await openAt(now, { hash: "#/applications", apps });
      await enterOn(rowOf("Noru Bank"));
      await enterOn(linkIn("Assets"));
      await travel(-1);
      await lookAway("Contacts"); // the second look away from the same record
      expect(focused()).toBe(rowOf("Noru Bank"));
      await travel(-1);
      await lookAway("Assets"); // and the third, after it was closed and came back
      expect(focused()).toBe(rowOf("Noru Bank"));
    });

    it("gives it to the heading where a link on another page had opened it, also when there is one like it on this page", async () => {
      const link = <a href="#/trial/one">Open it</a>;
      PAGES.start = () => <><h2>Start</h2>{link}</>;
      PAGES.trial = ({ parts }) => <><h2>Trial</h2>{link}<Drawer open={parts[0] === "one"} title="One" onClose={() => navigate("/trial")}><a href="#/companies">Away</a></Drawer></>;
      onTestFinished(() => { delete PAGES.start; delete PAGES.trial; });
      await openAt(now, { hash: "#/start", apps });
      await enterOn(screen.getByText("Open it"));
      await lookAway("Away");
      expect(focused()).toBe(heading("Trial"));
    });

    it("gives it to the row that had opened the first of several", async () => {
      await openAt(now, { hash: "#/applications", apps });
      await enterOn(rowOf("Noru Bank"));
      await go("#/applications/Fernway");
      await lookAway("Assets");
      expect(focused()).toBe(rowOf("Noru Bank"));
    });

    it("gives it to the heading where it came over the form for a new job, and not to the row of the last record", async () => {
      await openAt(now, { hash: "#/applications", apps });
      await enterOn(rowOf("Noru Bank"));
      await press("Close");
      act(() => screen.getByRole("button", { name: "Add job" }).focus());
      await press("Add job");
      await go("#/applications/Fernway");
      await lookAway("Assets");
      expect(focused()).toBe(heading("Applications"));
    });

    it.each<[string, string, () => HTMLElement | null, string, string]>([
      ["a link on another page had opened it", "#/", () => document.querySelector("a[href='#/interviews/Fernway-2026-12-28T10-00']"), "Fernway", "Interviews"],
      ["nothing had opened it", "#/applications/Fernway", () => null, "Assets", "Applications"],
    ])("gives it to the heading where %s", async (_why, hash, opener, link, title) => {
      await openAt(now, { hash, apps, interviews });
      const from = opener();
      if (from) await enterOn(from);
      const inRecord = within(record()).getByRole("link", { name: new RegExp(link) });
      await enterOn(inRecord);
      await travel(-1);
      await press("Close");
      expect(focused()).toBe(heading(title));
    });
  });
});

describe("a link in a record leads to the heading of its page, whatever had the focus before the record came", () => {
  const link = (name: string) => within(screen.getByRole("dialog")).getByRole("link", { name });

  it.each(PRESSES)("when it was opened by Create, after %s", async (_how, pressOn) => {
    await openAt(now, { apps });
    act(() => screen.getByRole("button", { name: "Add job" }).focus());
    await press("Add job");
    fireEvent.change(screen.getByLabelText("Role title"), { target: { value: "Data Engineer" } });
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Oakline" } });
    await press("Create");
    expect(window.location.hash).toMatch(/^#\/applications\/app_/);
    await pressOn(link("Assets"));
    expect(where()).toEqual([0, heading("Assets")]);
  });

  it.each(PRESSES)("when Back opened it while a link of the menu had the focus, after %s", async (_how, pressOn) => {
    await openAt(now, { hash: "#/applications/Fernway", apps, interviews: [round("Fernway", "2026-12-28T10:00")] });
    const comeBack = async () => {
      await go("#/companies");
      act(() => screen.getByRole("link", { name: "Dashboard" }).focus());
      await travel(-1);
    };
    await comeBack();
    await pressOn(link("Contacts"));
    expect(where()).toEqual([0, heading("Contacts")]);
    // Also once the record is closed that opens with the page.
    await travel(-1);
    await comeBack();
    fireEvent.click(screen.getByRole("tab", { name: "Interviews" }));
    await pressOn(link("Open round"));
    expect(focused()).toBe(screen.getByRole("dialog"));
    await press("Close");
    expect(where()).toEqual([0, heading("Interviews")]);
  });
});

describe("what had the focus comes into view after Back", () => {
  const HIGH = 400, WIDE = 300;
  const board = () => document.querySelector(".kanban");
  const shown = vi.fn();
  beforeEach(() => {
    // jsdom lays nothing out. Here the rows of a table stand one below the other, each half as high as the window.
    // The columns of the board stand side by side, two of them in view beside the menu.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const isRow = this.matches("tbody tr"), isCard = this.matches("article"), nth = (el: Element) => [...el.parentElement!.children].indexOf(el);
      const top = (isRow ? nth(this) * HIGH : 0) - root.scrollTop, left = isCard ? 300 + nth(this.parentElement!) * WIDE - board()!.scrollLeft : this.matches(".kanban") ? 300 : 0;
      return { left, right: left + (isCard ? WIDE : this.matches(".kanban") ? 2 * WIDE : 2000), top, bottom: top + (isRow || isCard || this.matches("h1") ? HIGH : 100 * HIGH) } as DOMRect;
    });
    shown.mockReset();
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, how) {
      shown(this, how);
      const { top, bottom } = this.getBoundingClientRect();
      root.scrollTop += Math.min(top, 0) + Math.max(bottom - window.innerHeight, 0);
    };
    return () => { vi.restoreAllMocks(); delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; };
  });
  const many = ["Clover Legal", "Fernway", "Noru Bank", "Oakline", "Sable Media", "Tidewater"].map((name) => app(name, name === "Tidewater" ? "applied" : "saved"));
  const status = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by status" }), { target: { value } });
  /** Opens the list while it shows only this one, because the others are closed. `others` gives it the rest again. */
  async function openWith(company: string) {
    const closed = many.filter(({ companyId }) => companyId !== company).map((one) => ({ ...one, statusId: "rejected" }));
    const db = await openAt(now, { hash: "#/applications", apps: many.map((one) => closed.find(({ id }) => id === one.id) ?? one) });
    act(() => rowOf(company).focus());
    return { others: () => act(async () => { for (const { id } of closed) await db.doc(`applications/${id}`).update({ statusId: "saved" }); }) };
  }
  /** Leaves the list by its address, or over the record of that row and a link in it, and comes back to it after `meanwhile`. */
  const DETOURS: [string, (company: string, meanwhile?: () => Promise<void>) => Promise<void>][] = [
    ["from another page", async (_company, meanwhile) => { await go("#/companies"); await meanwhile?.(); await travel(-1); }],
    ["over its record", async (company, meanwhile) => {
      await enterOn(rowOf(company));
      await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" }));
      await meanwhile?.();
      await travel(-1); await travel(-1);
    }],
  ];
  const bottomOf = (nth: number) => (nth + 1) * HIGH - window.innerHeight;

  it.each(DETOURS)("%s, where the list is a longer one by then", async (_how, detour) => {
    const { others } = await openWith("Tidewater");
    await detour("Tidewater", others);
    expect(where()).toEqual([bottomOf(5), rowOf("Tidewater")]);
    expect(shown.mock.lastCall).toEqual([rowOf("Tidewater"), { block: "nearest", inline: "nearest" }]);
  });

  it.each(DETOURS)("%s, and the page does not move where it is in view, or was not as the page was left", async (_how, detour) => {
    await openAt(now, { hash: "#/applications", apps: many });
    // As far down as the first row is seen whole, by a quarter, by nothing, and as the last one is seen by a quarter.
    for (const [company, y] of [["Clover Legal", 0], ["Clover Legal", 300], ["Clover Legal", 900], ["Tidewater", 5 * HIGH + 100 - window.innerHeight]] as const) {
      act(() => rowOf(company).focus());
      root.scrollTop = y;
      await detour(company);
      expect(where()).toEqual([y, rowOf(company)]);
    }
    expect(shown).not.toHaveBeenCalled();
  });

  it("as far down as it was where the row is gone, on the one in its place, or on the one before it wherever that stands now", async () => {
    const db = await openAt(now, { hash: "#/applications", apps: many });
    const leaveWithout = async (company: string, y: number, ...gone: number[]) => {
      act(() => rowOf(company).focus());
      root.scrollTop = y;
      await go("#/companies");
      await act(async () => { for (const nth of gone) await db.doc(`applications/${many[nth].id}`).update({ statusId: "rejected" }); });
      await travel(-1);
    };
    await leaveWithout("Noru Bank", bottomOf(2), 2);
    expect([...where(), shown.mock.calls]).toEqual([bottomOf(2), rowOf("Oakline"), []]);
    await leaveWithout("Tidewater", bottomOf(4), 0, 1, 3, 5); // which leaves only the one before it, at the top now
    expect([...where(), shown.mock.calls.length]).toEqual([0, rowOf("Sable Media"), 1]);
  });

  it("but not the heading where nothing is left of the list: the page stays as far down as it was", async () => {
    const db = await openAt(now, { hash: "#/applications", apps: many });
    act(() => rowOf("Noru Bank").focus());
    root.scrollTop = bottomOf(2); // the row is in view here, and the heading is not
    await go("#/companies");
    await act(async () => { for (const { id } of many) await db.doc(`applications/${id}`).update({ statusId: "rejected" }); });
    await travel(-1);
    expect([...where(), shown.mock.calls]).toEqual([bottomOf(2), heading("Applications"), []]);
  });

  it.each([
    ["applied", 0], // it stands out to the right now
    ["preparing", 2 * WIDE], // and here out to the left, where the board does not show it beside the menu
    ["preparing", 0], // here it is in view
  ])("on the board not at its card where that stands under %s by now, with the board at %d, but at the next one in the column where it stood, and nothing moves", async (statusId, left) => {
    const db = await openAt(now, { hash: "#/applications?view=board", apps: many });
    const card = () => screen.getByText("Oakline").closest("article")!;
    const move = (to: string) => act(() => db.doc("applications/Oakline").update({ statusId: to }));
    await move(left ? "applied" : "saved");
    const next = (card().nextElementSibling ?? card().previousElementSibling)!.id;
    expect(next).toMatch(/^kanban-card-/);
    for (const leave of [
      async () => { await go("#/companies"); await move(statusId); await travel(-1); },
      async () => { await enterOn(card()); await move(statusId); await press("Close"); },
    ]) {
      await move(left ? "applied" : "saved");
      board()!.scrollLeft = left;
      root.scrollTop = 100;
      act(() => card().focus());
      await leave();
      expect([focused().id, board()!.scrollLeft, root.scrollTop, shown.mock.calls]).toEqual([next, left, 100, []]);
    }
  });

  it("where it would be below the menu of a phone", async () => {
    const real = window.getComputedStyle;
    let bar = "auto";
    window.getComputedStyle = (el, pseudo) => Object.assign(real(el, pseudo), el === root ? { scrollPaddingBottom: bar } : {});
    onTestFinished(() => { window.getComputedStyle = real; });
    for (const [height, times] of [["auto", 0], ["300px", 1]] as const) {
      bar = height;
      const { others } = await openWith("Fernway");
      await go("#/companies");
      await others();
      await travel(-1); // it is the second row now, and most of it in the window
      expect([focused(), shown.mock.calls.length]).toEqual([rowOf("Fernway"), times]);
      cleanup();
    }
  });

  it("where the record is closed after a look at another page, too", async () => {
    await openAt(now, { hash: "#/applications", apps: many });
    status("applied");
    await enterOn(rowOf("Tidewater"));
    await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" }));
    await travel(-1);
    const asked = vi.spyOn(HTMLElement.prototype, "focus");
    await press("Close");
    expect(focused()).toBe(rowOf("Tidewater"));
    // A browser brings what gets the focus into view, unless it is told not to.
    expect(asked.mock.lastCall?.[0]?.preventScroll ?? false).toBe(false);
  });
});

it("puts the board back sideways, too, also below a record", async () => {
  await openAt(now, { hash: "#/applications?view=board", apps });
  const board = () => document.querySelector(".kanban")!;
  const card = () => screen.getByText("Noru Bank").closest("article")!;
  board().scrollLeft = 1640;
  await enterOn(card());
  await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" }));
  await travel(-1);
  expect([board().scrollLeft, screen.queryByRole("dialog") === null]).toEqual([1640, false]);
  await travel(-1);
  expect([board().scrollLeft, focused()]).toEqual([1640, card()]);
  board().scrollLeft = 300;
  await go("#/companies"); await travel(-1);
  expect(board().scrollLeft).toBe(300);
});

it("puts the flow of the jobs back sideways, too", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  document.querySelector(".flow")!.scrollLeft = 240;
  await go("#/companies"); await travel(-1);
  expect(document.querySelector(".flow")!.scrollLeft).toBe(240);
});

it("lets go of the pages that were left", async () => {
  setFlagsFromString("--expose-gc");
  const collect = runInNewContext("gc") as () => void;
  await openAt(now, { apps });
  const left: WeakRef<Element>[] = [];
  for (let n = 0; n < 8; n++) {
    left.push(new WeakRef(stage("Screening").closest("section")!));
    await enterOn(stage("Screening"));
    left.push(new WeakRef(rowOf("Noru Bank").closest("section")!));
    await enterOn(rowOf("Noru Bank"));
    await go("#/");
  }
  vi.useRealTimers();
  await new Promise((done) => setTimeout(done, 20)); // a reference that was read holds until then
  collect();
  // Of these 16, the first two and the last one can still be held by jsdom, by React and by the test. That does not grow.
  expect(left.filter((page) => page.deref()).length).toBeLessThan(4);
});

describe("closing a record whose row has left the list meanwhile", () => {
  // The list shows open jobs only.
  const reject = (db: Awaited<ReturnType<typeof openAt>>, id: string) => act(() => db.doc(`applications/${id}`).update({ statusId: "rejected" }));
  it.each<[string, () => Promise<void>]>([
    ["at once", async () => {}],
    ["after a look at another page and Back", async () => { await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" })); await travel(-1); }],
  ])("leads to the next one there, or else to the one before, and with none left to the heading, and moves the page nowhere: %s", async (_when, look) => {
    const db = await openAt(now, { hash: "#/applications", apps: [...apps, app("Oakline")] });
    act(() => rowOf("Noru Bank").focus());
    for (const [company, next, tabIndex] of [["Noru Bank", () => rowOf("Oakline"), 0], ["Oakline", () => rowOf("Fernway"), 0], ["Fernway", () => heading("Applications"), -1]] as const) {
      expect(focused()).toBe(rowOf(company));
      await enterOn(focused());
      await look();
      root.scrollTop = 300;
      await reject(db, company.replace(" ", "-"));
      expect(screen.queryByText(company, { selector: "td *" })).toBeNull();
      const focus = vi.spyOn(HTMLElement.prototype, "focus");
      await press("Close");
      const last = focus.mock.lastCall;
      focus.mockRestore();
      expect([...where(), focused().tabIndex, last]).toEqual([300, next(), tabIndex, { preventScroll: true }].map((one, n) => (n === 3 ? [one] : one)));
    }
  });
  it("leads to the heading where a row of another page had opened it", async () => {
    const db = await openAt(now, { hash: "#/", apps: [...apps, app("Oakline", "applied", step("Call", "2026-12-25"))] });
    await enterOn(screen.getByRole("link", { name: "Call" }));
    expect(window.location.hash).toBe("#/applications/Oakline");
    await reject(db, "Oakline");
    await press("Close");
    expect(where()).toEqual([0, heading("Applications")]);
  });
  it("leads in Safari to the link on the same page that was pressed, which had no focus, as Back does", async () => {
    PAGES.trial = ({ parts }) => <><h2>Trial</h2><a href="#/trial/one">Open it</a><Drawer open={parts[0] === "one"} title="One" onClose={() => navigate("/trial")}>…</Drawer></>;
    onTestFinished(() => { delete PAGES.trial; });
    await openAt(now, { hash: "#/trial", apps });
    for (const leave of [() => travel(-1), () => press("Close")]) {
      await pressInSafari(screen.getByText("Open it"));
      expect(focused()).toBe(screen.getByRole("dialog"));
      await leave();
      expect([screen.queryByRole("dialog"), focused()]).toEqual([null, screen.getByText("Open it")]);
    }
  });
});

describe("closing a record after Back", () => {
  /** Opens the first job and closes it, opens the second one, and goes back to the first at once. */
  async function goBackToTheFirst() {
    await openAt(now, { hash: "#/applications", apps, interviews: [round("Fernway", "2026-12-28T10:00")] });
    await enterOn(rowOf("Fernway"));
    await press("Close");
    await enterOn(rowOf("Noru Bank"));
    await travel(-2);
    expect(screen.getByRole("dialog").textContent).toMatch(/^Fernway/);
  }

  it("leads to the row that opened the last one", async () => {
    await goBackToTheFirst();
    await press("Close");
    expect(focused()).toBe(rowOf("Noru Bank"));
  });

  it("leads to the heading when that row has gone with its page meanwhile", async () => {
    await goBackToTheFirst();
    fireEvent.click(screen.getByRole("tab", { name: "Interviews" }));
    await enterOn(screen.getByRole("link", { name: "Open round" }));
    await press("Close");
    expect(focused()).toBe(heading("Interviews"));
  });

  it("leaves the page as far down as it is, where nothing on it had opened the record", async () => {
    await openAt(now, { hash: "#/applications/Fernway", apps });
    root.scrollTop = 300;
    await go("#/companies");
    await travel(-1);
    expect(where()).toEqual([300, screen.getByRole("dialog")]);
    // A browser brings what gets the focus into view, unless it is told not to.
    const focus = HTMLElement.prototype.focus;
    const spy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, how) {
      focus.call(this, how);
      if (!how?.preventScroll && this !== document.body) root.scrollTop = 0;
    });
    onTestFinished(() => { spy.mockRestore(); });
    await press("Close");
    expect(where()).toEqual([300, heading("Applications")]);
  });
});
