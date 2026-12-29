import { readdirSync, readFileSync } from "node:fs";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THROUGH_LABELS } from "../../src/domain/pickLists";
import { OWN_LINE } from "../../src/features/settings/PickListEditor";
import { media, openAt } from "../app/openAt";
import { app as job, now, person, round } from "../domain/made";
import { cut, px, read, rulesOf, weight, ZEROS } from "./rules";

const tokens = read("src/styles/tokens.css");

/** The two stylesheets that follow the colours, in the order of main.tsx. */
const rules = rulesOf(read("src/styles/app.css") + read("src/styles/dashboard.css"));

const FORCED = "media (forced-colors: active)";
/** The usual window, and each one for which the stylesheets ask, all without forced colours. */
const WINDOWS = [...new Map(rules.map(({ queries }) => [queries.join(" "), queries])).values()].filter((queries) => !queries.join().includes("forced-colors"));

/** Whether a selector meets the element. `data-autofill` stands for a box that the browser has filled in, which jsdom does not know. */
const fits = (el: Element, selector: string) => !selector.includes("::") && el.matches(selector.replace(/:autofill\b/g, "[data-autofill]"));
/** All that is said of the element where these queries hold, the word that counts last. */
const said = (el: Element, queries: string[]) => rules
  .flatMap((rule) => (rule.queries.every((one) => queries.includes(one)) ? rule.selectors.filter((one) => fits(el, one)).map((selector) => ({ weight: weight(selector), says: rule.says })) : []))
  .sort((a, b) => a.weight - b.weight).flatMap(({ says }) => says);
function last(el: Element, name: string, queries: string[] = []): string | undefined {
  const all = said(el, queries), part = all.find(([one]) => name === "background-position" && one.startsWith(`${name}-`));
  if (part) throw new Error(`${part[0]}: this test reads only the place as a whole.`);
  return all.filter(([one]) => one === name).at(-1)?.[1];
}

/** The four sides of a margin or a padding in px: top, right, bottom, left. */
function sides(el: Element, name: "margin" | "padding", queries: string[] = []): number[] {
  const all = [0, 0, 0, 0];
  for (const [one, value] of said(el, queries)) {
    const part = value.split(/\s+/).map(parseFloat);
    if (one === name) all.splice(0, 4, part[0], part[1] ?? part[0], part[2] ?? part[0], part[3] ?? part[1] ?? part[0]);
    else if (one.startsWith(`${name}-`)) {
      const side = ["top", "right", "bottom", "left"].indexOf(one.slice(name.length + 1));
      if (side < 0) throw new Error(`${one}: this test does not know which side that is.`);
      all[side] = part[0];
    }
  }
  return all;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  document.body.append(el);
  return el;
}
afterEach(() => { cleanup(); document.body.replaceChildren(); media(); vi.useRealTimers(); });

/** The `className` of each drop-down in a file, from its own tag alone, however many lines that has. */
function classesIn(file: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ["select", "DropDown", "ZoneSelect"].includes(node.tagName.getText())) {
      for (const one of node.attributes.properties) if (ts.isJsxAttribute(one) && one.name.getText() === "className") {
        if (!one.initializer || !ts.isStringLiteral(one.initializer)) throw new Error(`${file}: this test cannot read ${one.getText()}`);
        found.push(one.initializer.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true));
  return found;
}
/** The class of each drop-down in the app. Most have none. */
const CLASSES = ["", ...new Set(readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx")).flatMap((file) => classesIn(`src/${file}`)))];

/** Where boxes stand in the app, since a rule can ask for what is around one. The box takes the place of the slot. */
const PLACES = {
  alone: "<slot></slot>",
  "in a bar": '<div class="toolbar"><label class="field"><span class="field-label"></span><slot></slot></label></div>',
  "beside a time": '<div class="field"><div class="row zoned-row"><input type="datetime-local"><slot></slot></div></div>',
  "in a table": '<div class="table-wrap"><table class="table"><tbody><tr><td><slot></slot></td></tr></tbody></table></div>',
  "on a card of the board": '<div class="kanban"><section class="kanban-col"><article class="kanban-card"><slot></slot></article></section></div>',
  "in a drawer": '<div class="drawer-backdrop"><aside class="drawer wide"><div class="drawer-body"><div class="section"><div class="grid-2"><div class="field"><slot></slot></div></div></div></div></aside></div>',
  "in the panel of Claude": '<div class="drawer-body"><div class="tab-panel"><section class="section ai-panel"><div class="grid-3"><div class="field"><slot></slot></div></div></section></div></div>',
  "in a row of a list": '<div class="drawer-body"><div class="rows"><div class="rows-row"><div class="grid-3"><div class="field"><slot></slot></div></div></div></div></div>',
};
function placed<T extends Element>(box: T, place: keyof typeof PLACES): T {
  document.body.innerHTML = PLACES[place];
  document.querySelector("slot")!.replaceWith(box);
  return box;
}
/** Goes over each kind of drop-down in each place, and gives its name for a message. */
function eachDropDown(look: (select: HTMLSelectElement, where: string) => void): void {
  for (const place of Object.keys(PLACES) as (keyof typeof PLACES)[]) for (const name of CLASSES) look(placed(element("select", name), place), `"${name}" ${place}`);
}

/** What a block of colours says of a variable. */
const token = (block: string, name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens.split(`${block} {`)[1].split("}")[0])?.[1] ?? "";
const picture = (block: string) => new DOMParser().parseFromString(decodeURIComponent(/^url\("data:image\/svg\+xml,([^"#<>]+)"\)$/.exec(token(block, "chevron"))?.[1] ?? ""), "image/svg+xml").documentElement;
const BLOCKS = [":root", ':root:not([data-theme="light"])', ':root[data-theme="dark"]'];

// A browser puts its own arrow at the edge of the box and takes no padding for it.
describe("the arrow of a drop-down", () => {
  it("is ours, and stands there once", () => {
    const names = ["appearance", "-webkit-appearance", "background-image", "background-repeat", "background-size"];
    eachDropDown((select, where) => {
      for (const queries of WINDOWS) expect(names.map((name) => last(select, name, queries)), `${where} ${queries.join(" ")}`).toEqual(["none", "none", "var(--chevron)", "no-repeat", undefined]);
    });
  });

  it.each(BLOCKS)("has the colour of quiet text in %s, which a picture cannot read by itself", (block) => {
    const svg = picture(block);
    // Without its namespace, or with a mistake in it, it would show nothing.
    expect([svg.localName, svg.namespaceURI]).toEqual(["svg", "http://www.w3.org/2000/svg"]);
    expect(svg.getAttribute("stroke")).toBe(token(block, "text-muted"));
    expect(["width", "height", "fill", "stroke-width", "stroke-linecap", "stroke-linejoin"].map((name) => svg.getAttribute(name))).toEqual(["12", "12", "none", "1.6", "round", "round"]);
    expect(Array.from(svg.children, (part) => [part.localName, part.getAttribute("d")])).toEqual([["path", "M2 4.2l4 4 4-4"]]);
  });

  it("stands as far from its edge as the text from the other one, and the text ends before it", () => {
    expect(CLASSES).toContain("kanban-move"); // whose padding is smaller
    const wide = Number(picture(":root").getAttribute("width"));
    eachDropDown((select, place) => {
      for (const queries of WINDOWS) {
        const where = `${place} ${queries.join(" ")}`, [, right, , left] = sides(select, "padding", queries);
        const edge = Number(/^right (\d+)px center$/.exec(last(select, "background-position", queries) ?? "")?.[1]);
        expect(edge, where).toBe(left);
        expect(right - edge - wide, where).toBeGreaterThanOrEqual(6);
      }
    });
    expect(last(element("select"), "text-overflow")).toBe("ellipsis"); // a long text in a narrow box
  });

  it("is taken away by no rule, also in a box that takes no change", () => {
    /** Whether a rule with this selector can ever meet the drop-down: wherever that stands, so only the last part counts, and with
     *  the mouse and the keyboard on it or not, and filled in by the browser or not. Each one here has a class and none has a title. */
    const canMeet = (el: Element, selector: string) => !selector.includes("::") && ["[class]", "[title]"]
      .some((state) => el.matches(cut(selector, /[\s>+~]/).at(-1)!.replace(/:(hover|active|autofill|focus(-visible|-within)?)\b/g, state)));
    const ground = /^background(-image)?$/;
    for (const name of CLASSES) for (const disabled of [false, true]) {
      const select = Object.assign(element("select", name), { disabled });
      // The short word sets the picture too, to none. So each rule that has it must come before the arrow and weigh no more.
      const arrow = rules.findIndex(({ selectors, says }) => selectors.includes("select") && says.some(([, value]) => value === "var(--chevron)"));
      expect(arrow).toBeGreaterThan(-1);
      const taking = rules.flatMap(({ selectors, says, queries }, i) => (i === arrow || selectors.join() === "select:autofill" || queries.includes(FORCED) || !says.some(([one]) => ground.test(one)) ? []
        : selectors.filter((one) => canMeet(select, one) && (i > arrow || weight(one) > weight("select")))));
      expect(taking, `"${name}"${disabled ? ", switched off" : ""}`).toEqual([]); // but for the two cases below, where the browser's own stands
      expect(rules[arrow].says.filter(([one]) => ground.test(one))).toHaveLength(1);
    }
    expect(last(Object.assign(element("select"), { disabled: true }), "background-color")).toBe("var(--surface-2)");
  });

  it("is the browser's where the system puts its own colours over ours, because a picture keeps the colour it has", () => {
    for (const name of CLASSES) {
      const select = element("select", name);
      expect(["appearance", "-webkit-appearance", "background-image"].map((one) => last(select, one, [FORCED])), name).toEqual(["auto", "auto", "none"]);
      // The browser adds the room for its own.
      const [, right, , left] = sides(select, "padding", [FORCED]);
      expect(right, name).toBe(left);
    }
    expect(sides(element("select"), "padding", [FORCED])).toEqual(sides(element("input"), "padding", [FORCED]));
  });

  it("is the browser's in a box that it has filled in by itself, on a ground of its own that has no picture", () => {
    eachDropDown((select, where) => {
      select.toggleAttribute("data-autofill", true);
      for (const queries of WINDOWS) {
        // Not every browser takes the picture away, and there must not be two arrows. The room for its own is added by the browser.
        expect(["appearance", "-webkit-appearance", "background-image"].map((one) => last(select, one, queries)), `${where} ${queries.join(" ")}`).toEqual(["auto", "auto", "none"]);
        expect(sides(select, "padding", queries)[1], `${where} ${queries.join(" ")}`).toBe(sides(element("input"), "padding", queries)[1]);
      }
    });
  });

  it("keeps a long text inside its box: Safari counts what is cut as part of the page, and a long name of a job made it wider than a phone", () => {
    eachDropDown((select, where) => { for (const queries of WINDOWS) expect(["overflow", "text-overflow"].map((name) => last(select, name, queries)), where).toEqual(["hidden", "ellipsis"]); });
  });

  it("does not make the box lower that the browser has filled in: its own line of text is less high than ours", () => {
    const line = Number(/font: \d+px\/([\d.]+) /.exec(rules.find(({ selectors, body }) => selectors.join() === "body" && body.includes("font:"))!.body)?.[1]);
    expect(line).toBeGreaterThan(1);
    eachDropDown((select, where) => {
      for (const filled of [false, true]) for (const queries of WINDOWS) {
        select.toggleAttribute("data-autofill", filled);
        const [above, , below] = sides(select, "padding", queries); // and an edge of 1 px on both sides
        expect(last(select, "min-height", queries), `${where} ${queries.join(" ")}`).toBe(`calc(${line}em + ${above + below + 2}px)`);
      }
    });
  });
});

/** What is said of a box in that place, or of the part around it, in every window: one line where that is always the same. */
const always = (box: string, place: keyof typeof PLACES, names: string[], around?: string) => {
  const el = Object.assign(document.createElement("div"), { innerHTML: box }).firstElementChild!;
  const at = placed(el, place).closest(around ?? "*")!;
  return [...new Set(WINDOWS.map((queries) => names.map((name) => `${name}: ${last(at, name, queries)}`).join("; ")))];
};

/** How large a phone can make the letters, beside the usual size. */
const LARGER = [1.15, 1.3, 1.5, 2];
/** The longest hint of a bar, "Title, question, body, tag", and what its box has around it, in px. */
const HINT = 160, AROUND_IT = 20;

describe("a bar with filters", () => {
  const PAGES = ["applications", "contacts", "companies", "answers", "prep", "assets", "settings"];
  const open = (page: string) => openAt(now, { hash: `#/${page}`, apps: [job("Fernway"), job("Oakline")], contacts: [person("Noor Haddad")] });
  const bars = () => [...document.querySelectorAll(".toolbar")];

  it.each(PAGES)("lets each box for text give way on the page %s, and nothing else, with a width that follows the letters", async (page) => {
    await open(page);
    const fields = bars().flatMap((bar) => [...bar.querySelectorAll(".field")]);
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) {
      const box = field.querySelector("input"), what = field.textContent!;
      expect(field.classList.contains("text-field"), what).toBe(!!box);
      for (const queries of WINDOWS) {
        const flex = last(field, "flex", queries), most = last(field, "max-width", queries);
        if (!box) { expect([flex, most], what).toEqual([undefined, undefined]); continue; }
        expect(last(box, "text-overflow", queries), what).toBe("ellipsis"); // a hint or a text that is cut all the same
        const [, own] = /^1 1 (.+)$/.exec(flex!)!;
        // At the usual size it is the same in each font. Two of them just fit side by side on the narrowest phone.
        for (const zero of ZEROS) expect([px(own, { zero }), px(most!, { zero })], what).toEqual([140, 203]);
        for (const text of LARGER) {
          expect(px(own, { text }), `${what} at ${text}`).toBeGreaterThan(140 * text);
          expect(px(most!, { text }), `${what} at ${text}`).toBeGreaterThanOrEqual(HINT * text + AROUND_IT);
        }
      }
    }
  });

  // The line of a flex box is filled one by one: a part comes into it where its own room is still free. So the last part asks for more
  // than it needs, and what comes behind it gives that back. In a line with the count, the search therefore has it.
  it.each([["applications", "Include closed"], ["contacts", "Follow-up due only"], ["answers", ""], ["prep", ""]])("lets the search of %s give way for the count only as far as its hint can be read", async (page, tick) => {
    await open(page);
    const bar = bars()[0], end = bar.lastElementChild!;
    expect([bar.querySelector(".text-field")?.textContent, end.textContent]).toEqual(["Search", expect.stringMatching(new RegExp(`^ ?${tick}\\d+ shown$`))]);
    expect(bar.querySelectorAll("label:not(.field)")).toHaveLength(tick ? 1 : 0);
    for (const box of bar.querySelectorAll("label:not(.field)")) expect(end.contains(box)).toBe(true); // both come into the line, or none
    const gap = parseFloat(last(bar, "gap")!);
    for (const queries of WINDOWS) {
      // On a phone the two never meet in one line, and the room asked for would only push the count below the last filter.
      const room = last(end, "margin-right", queries)!, own = last(bar.querySelector(".text-field")!, "flex", queries)!.slice(4);
      const asks = (all: number, text = 1) => px(room, { all, text });
      expect([asks(430 - 32), asks(33 * 14)]).toEqual([0, 49]);
      // With larger letters the search, one filter and a tick box come into one line in a bar that is as much wider.
      for (const text of LARGER) expect([asks((430 - 32) * text, text), asks(33 * 14 * text, text)], `letters ${text} times as large`).toEqual([0, 49]);
      const behind = rules.filter(({ selectors, queries: of }) => selectors.includes(".filters::after") && of.every((one) => queries.includes(one)));
      expect(bar.matches(".filters"), page).toBe(true);
      for (const text of [1, ...LARGER]) expect(px(own, { text }) + 49, `letters ${text} times as large`).toBeGreaterThanOrEqual(HINT * text + AROUND_IT);
      expect(px(own) + 49).toBeLessThanOrEqual(203);
      expect(behind.map(({ body }) => body.trim())).toEqual([`content: ""; margin-left: calc(-${gap}px - ${room});`]);
    }
  });

  it.each(["applications", "contacts", "answers", "prep"])("gives the count of %s the same room for each number up to 9,999, so that nothing beside it moves", async (page) => {
    await open(page);
    const count = bars()[0].querySelector(".shown")!;
    expect(count.textContent).toMatch(/^\d shown$/);
    for (const queries of WINDOWS) expect(["font-variant-numeric", "white-space"].map((name) => last(count, name, queries))).toEqual(["tabular-nums", "nowrap"]);
    // The widest one stands below it, out of sight and without a height, so it holds in any font.
    expect(rules.filter(({ selectors }) => selectors.some((one) => one.includes(".shown"))).map(({ selectors, body, queries }) => [selectors, body.trim(), queries]).slice(1))
      .toEqual([[[".shown::after"], 'content: "9999 shown"; display: block; height: 0; overflow: hidden; visibility: hidden;', []]]);
  });

  it("has the same width with and without a scroll bar, which goes when few rows are left", () => {
    for (const queries of WINDOWS) expect(last(document.documentElement, "scrollbar-gutter", queries)).toBe("stable");
  });
});

it("no stylesheet asks for a child with :has(>", () => {
  // jsdom misreads it: once it has met one, it no longer finds what other rules with :has() say, such as the one that lifts the
  // messages above the foot of an open drawer. Then a test of the look fails and nothing is wrong with the app.
  for (const file of readdirSync("src/styles")) expect(read(`src/styles/${file}`), file).not.toMatch(/:has\(\s*>/);
});

it("a box in a table is wide enough to be read, also on a phone, where the table is moved sideways in its frame", () => {
  const box = (html: string) => always(html, "in a table", ["min-width", "width"]);
  expect(box("<select></select>")).toEqual(["min-width: 84px; width: 100%"]);
  expect(box('<input type="text">')).toEqual(["min-width: 144px; width: 100%"]);
  expect(box('<input type="number">')).toEqual(["min-width: undefined; width: 70px"]);
  expect(always("<select></select>", "in a table", ["overflow-x"], ".table-wrap")).toEqual(["overflow-x: auto"]);
});

it("the labels of the filters do not stand close under the buttons above them, at any width", () => {
  for (const queries of WINDOWS) expect(sides(element("div", "toolbar"), "margin", queries), queries.join(" ")).toEqual([12, 0, 12, 0]);
});

/** The two forms that the stages have in Settings, and what asks for each. */
const FORMS: [string, string[]][] = [["with a column for the choice about a stage", []], ["with that in a line of its own", [OWN_LINE]]];

it.each(FORMS)("keeps the name of an entry in sight in Settings while the table is moved to its Delete button, on a ground of its own, %s", async (_, asked) => {
  media(...asked);
  await openAt(now, { hash: "#/settings" });
  const table = document.querySelector(".table-wrap .table")!, wrap = table.parentElement!, rows = [...table.querySelectorAll("tr")];
  expect(rows.length).toBeGreaterThan(5);
  const box = document.querySelector(".table-wrap input[type=text]")!, column = parseFloat(last(box, "min-width")!) + sides(box.closest("td")!, "padding")[1] + sides(box.closest("td")!, "padding")[3];
  for (const queries of [...WINDOWS, [FORCED]]) {
    for (const row of rows) for (const [n, cell] of [...row.children].entries()) {
      const look = ["position", "left", "background-color", "background"].map((name) => last(cell, name, queries));
      // What it lies over has its own place too, such as a tick box, and comes later.
      if (n === 0) expect([...look.slice(0, 3), last(cell, "z-index", queries)], cell.outerHTML).toEqual(["sticky", "0", "var(--surface)", "1"]);
      else expect([look[0] === "sticky", last(cell, "z-index", queries)]).toEqual([false, undefined]);
    }
    // Lines that belong to the table and not to a cell would move away from below the names.
    expect(["border-collapse", "border-spacing"].map((name) => last(table, name, queries))).toEqual(["separate", "0"]);
    // They stay in place in what is moved, and that is the frame, with all its classes: the short word would win over the long one.
    expect(["overflow-x", "overflow"].map((name) => last(wrap, name, queries))).toEqual(["auto", undefined]);
    // What gets the focus from the keyboard comes out from below the names.
    expect(last(wrap, "scroll-padding-left", queries)).toBe(`${column}px`);
    // That is as wide as the names are only while nothing else makes the table wider than its boxes: each column gets a part of that.
    expect(["min-width", "width"].map((name) => last(table, name, queries))).toEqual([undefined, "100%"]);
  }
});

/** Whether a width is one that a query asks for, such as "media (max-width: 720px)". Not one that asks for more. */
const isAt = (query: string, width: number) => {
  const [, side, px] = /^(?:media )?\((max|min)-width: (\d+)px\)$/.exec(query) ?? [];
  return side === "max" ? width <= Number(px) : side === "min" && width >= Number(px);
};
/** What the stylesheets ask for that holds in a window of this width. */
const holdingAt = (width: number) => [...new Set(rules.flatMap(({ queries }) => queries))].filter((query) => isAt(query, width));

/** How wide the choices about a stage are at 14 px in Chrome and Safari. jsdom lays nothing out, so a new one has to be measured. */
const MEASURED: Record<string, number> = { "Not set": 48, "Always went through it": 147, "Went through it only if they were here": 243 };
/** The same for the headings of that table, at 13 px, and for its buttons with their edges. */
const HEADINGS: Record<string, number> = { Label: 34.4, Color: 34.1, Group: 38.8, Rank: 31.6, "Jobs that get further": 131.4, Archived: 56.1, Order: 36.5 }, BUTTONS: Record<string, number> = { "↑": 36.8, "↓": 36.8, Delete: 67.8 };
/** How wide a part of that table is with all that stands in it. A word that nobody has measured makes it no number. */
function widthOf(el: Element, queries: string[]): number {
  if (el.matches("button")) return BUTTONS[el.textContent!];
  if (el.matches("select, input")) return parseFloat([last(el, "width", queries), last(el, "min-width", queries)].find((width) => width?.endsWith("px")) ?? "0"); // a tick box is narrower than its heading
  const [, right, , left] = sides(el, "padding", queries), parts = [...el.children].map((part) => widthOf(part, queries)), gap = parseFloat(last(el, "gap", queries) ?? "0");
  const inside = !parts.length ? (el.textContent ? HEADINGS[el.textContent] : 0) : last(el, "flex-direction", queries) === "column" ? Math.max(...parts) : parts.reduce((sum, part) => sum + gap + part);
  return left + right + inside;
}
/** How wide a table is at least: each column as its widest cell, and all of them as a line that goes over several. */
function tableWidth(table: HTMLTableElement, queries: string[]): number {
  const isLine = (cell: HTMLTableCellElement) => cell.colSpan > 1, cells = [...table.rows].flatMap((row) => [...row.cells]), widest = (list: Element[]) => Math.max(0, ...list.map((cell) => widthOf(cell, queries)));
  const columns = [...table.tHead!.rows[0].cells].map((_, n) => widest(cells.filter((cell) => !isLine(cell) && cell.cellIndex === n)));
  return Math.max(widest(cells.filter(isLine)), columns.reduce((sum, column) => sum + column, 0));
}
/** How wide a part of the page is inside in a window of this width: what is around it has its edges and its room beside the menu. */
function roomOf(el: Element, width: number): number {
  const queries = holdingAt(width), shell = el.closest(".shell")!, menu = last(shell, "display", queries) === "grid" ? parseFloat(last(shell, "grid-template-columns", queries)!) : 0;
  let room = width - menu;
  for (let around: Element | null = el; around && around !== shell; around = around.parentElement) {
    const [, right, , left] = around === el ? [0, 0, 0, 0] : sides(around, "padding", queries);
    room -= left + right + 2 * parseFloat(last(around, "border", queries) ?? "0");
  }
  return room;
}

// 1,280 px and not less than that: it has to fit beside a scroll bar that takes room as well, up to 17 px on Windows.
it.each([[1024, false], [1279, false], [1280, true], [1440, true]])("has all of the table of the stages in its frame in a window of %i px, and says there with a column of its own what the jobs that get further did: %s", async (width, isColumn) => {
  media(...[OWN_LINE].filter((query) => isAt(query, width)));
  await openAt(now, { hash: "#/settings" });
  const box = document.querySelector<HTMLSelectElement>('[aria-label="Jobs that get further oa"]')!, table = box.closest("table")!;
  expect(document.querySelector('[aria-label="Label oa"]')!.closest("tr")!.contains(box)).toBe(isColumn);
  expect(tableWidth(table, holdingAt(width))).toBeLessThanOrEqual(roomOf(table.parentElement!, width) - 17);
});
it("has the words of that beside the choice where a line of its own has room for both, and above it on a phone", async () => {
  media(OWN_LINE);
  await openAt(now, { hash: "#/settings" });
  const line = document.querySelector('[aria-label="Jobs that get further oa"]')!.closest("label")!, wrap = line.closest(".table-wrap")!, [, right, , left] = sides(line.closest("td")!, "padding");
  for (const width of [320, 390, 720, 721, 899, 900, 1024, 1279]) {
    const queries = holdingAt(width), isBeside = width > 720;
    expect([last(line, "display", queries), last(line, "flex-direction", queries) !== "column", ...(isBeside ? [last(line, "align-items", queries)] : [])], `${width}`).toEqual(["flex", isBeside, ...(isBeside ? ["center"] : [])]);
    if (isBeside) expect(widthOf(line, queries), `${width}`).toBeLessThanOrEqual(roomOf(wrap, width) - 17 - left - right);
  }
});

it.each(FORMS)("shows the words of a choice about a stage whole, and the arrows of a stage beside each other, %s", async (_, asked) => {
  media(...asked);
  await openAt(now, { hash: "#/settings" });
  const boxes = [...document.querySelectorAll<HTMLSelectElement>('select[aria-label^="Jobs that get further"]')];
  expect(boxes.length).toBeGreaterThan(3);
  expect(Object.keys(MEASURED)).toEqual(expect.arrayContaining(Object.values(THROUGH_LABELS)));
  for (const box of boxes) for (const queries of [...WINDOWS, [FORCED]]) {
    const [, right, , left] = sides(box, "padding", queries), width = parseFloat(last(box, "width", queries)!);
    expect(last(box, "width", queries)).toMatch(/^\d+px$/); // and not a part of the table, which is wider than a phone
    expect(width).toBeGreaterThanOrEqual(Math.max(...Array.from(box.options, ({ text }) => MEASURED[text])) + left + right + 2);
    if (!asked.length) continue;
    // There it stands alone in its line and stays in sight while the table is moved. The frame is 68 px narrower than the window.
    const line = box.closest("label")!, start = sides(line.closest("td")!, "padding", queries)[3];
    expect([line.closest("td")!.previousElementSibling, last(line, "position", queries), last(line, "width", queries)]).toEqual([null, "sticky", "fit-content"]);
    const [, usual, rest] = /^min\((\d+)px, 100vw - (\d+)px\)$/.exec(last(line, "left", queries) ?? "")!.map(Number);
    expect(usual).toBe(start);
    // Where the frame is narrower than the box, it goes along until its other end is as far from the edge as this one was.
    for (const phone of [320, 360, 390, 720]) expect(Math.min(usual, phone - rest) + width, `${phone}`).toBeLessThanOrEqual(phone - 68 - start);
    expect(390 - rest).toBeGreaterThan(usual);
  }
  const ups = [...document.querySelectorAll('[aria-label^="Move up"]')];
  expect(ups.length).toBeGreaterThan(5);
  for (const up of ups) for (const queries of WINDOWS) expect([up.nextElementSibling?.getAttribute("aria-label"), last(up.closest("td")!, "white-space", queries)]).toEqual([up.getAttribute("aria-label")!.replace("up", "down"), "nowrap"]);
});

it("a long name in the head of a drawer breaks, and its close button stays in the window", () => {
  const title = Object.assign(element("div"), { innerHTML: '<div class="drawer"><header class="drawer-head"><div class="drawer-title"></div></header></div>' }).querySelector(".drawer-title")!;
  for (const queries of WINDOWS) expect(["min-width", "overflow-wrap"].map((name) => last(title, name, queries))).toEqual(["0", "anywhere"]);
});

it("the box of an address is as wide as those above it while nothing stands beside it", () => {
  // A gap of the grid would be there without the link too.
  const line = Object.assign(element("div"), { innerHTML: '<div class="url-field"><div class="field"></div><a class="btn ghost url-open"></a></div>' }).firstElementChild!;
  for (const queries of WINDOWS) {
    expect(["display", "grid-template-columns", "gap", "column-gap"].map((name) => last(line, name, queries))).toEqual(["grid", "1fr auto", undefined, undefined]);
    expect(sides(line.lastElementChild!, "margin", queries)).toEqual([0, 0, 16, 6]);
  }
});

it("the button of a row in Profile goes below its boxes where larger text leaves no room beside them, so that it does not stick out of the page", () => {
  const row = Object.assign(element("div"), { innerHTML: '<div class="rows"><div class="rows-row"><div class="grid-3"></div><button class="btn ghost"></button></div></div>' }).querySelector(".rows-row")!;
  for (const queries of WINDOWS) {
    // The boxes take all the room beside the button. What they need at least decides whether it fits.
    expect(["display", "flex-wrap"].map((name) => last(row, name, queries))).toEqual(["flex", "wrap"]);
    expect(["flex", "min-width"].map((name) => last(row.firstElementChild!, name, queries))).toEqual(["1 1 0", undefined]);
  }
});

it("a time, a company and a chip in a list of interviews can break at every width, so that no larger text and no long name makes a page wider than the window", async () => {
  await openAt(now, { hash: "#/interviews", apps: [job("Fernway")], interviews: [round("Fernway", "2026-12-28T10:00")] });
  const slot = document.querySelector(".slot")!, [time, company, chips] = slot.children;
  expect([slot.children.length, company.textContent, chips.contains(slot.querySelector(".chip"))]).toEqual([3, "Fernway · Data Engineer", true]);
  const PHONE = "media (max-width: 720px)", phone = WINDOWS.find((queries) => queries.join() === PHONE)!;
  const breaks = (part: Element, queries: string[]) => ["min-width", "overflow-wrap"].map((name) => last(part, name, queries));
  for (const queries of WINDOWS) {
    for (const part of [time, chips]) expect(breaks(part, queries)).toEqual(["0", "anywhere"]);
    // The chips take their room first. Beside them the company has a least width, or it would stand there one letter below the other.
    // On a phone each part has a line of its own.
    expect(breaks(company, queries), queries.join(" ")).toEqual([queries.includes(PHONE) ? "0" : "7em", "anywhere"]);
    for (const chip of slot.querySelectorAll(".chip")) expect(["white-space", "overflow-wrap"].map((name) => last(chip, name, queries))).toEqual(["normal", "anywhere"]);
  }
  expect(last(slot, "grid-template-columns", phone)).toBe("1fr");
});

it("a very long name breaks in the drawer of a record and in the search, at every width: in a chip, and in a list of what belongs to it", () => {
  const drawer = Object.assign(element("div"), { innerHTML: '<aside class="drawer"><div class="drawer-body"><div class="row"><button class="chip chip-toggle"></button></div><ul><li><a href="#/"></a></li></ul></div></aside>' });
  const search = Object.assign(element("div"), { innerHTML: '<section class="section search-results"><ul><li><a href="#/"></a></li></ul></section>' });
  for (const queries of WINDOWS) {
    expect(["white-space", "overflow-wrap"].map((name) => last(drawer.querySelector(".chip")!, name, queries))).toEqual(["normal", "anywhere"]);
    for (const line of [drawer, search].map((part) => part.querySelector("li")!)) expect(last(line, "overflow-wrap", queries)).toBe("anywhere");
  }
});

it("the menu of the columns lies inside the window on a phone, wherever its button stands", async () => {
  await openAt(now, { hash: "#/applications", apps: [job("Fernway")] });
  fireEvent.click(screen.getByRole("button", { name: "Columns" }));
  const menu = document.querySelector(".chooser-menu")!, phone = WINDOWS.find((queries) => queries.join() === "media (max-width: 720px)")!;
  // Nothing around it has a place of its own there, so the sides are those of the window: as far in as the page is.
  for (let up = menu.parentElement; up; up = up.parentElement) expect([undefined, "static"], up.className).toContain(last(up, "position", phone));
  expect(["position", "left", "right", "width", "margin-left"].map((name) => last(menu, name, phone))).toEqual(["absolute", "16px", "16px", "fit-content", "auto"]);
  expect(sides(document.querySelector(".main")!, "padding", phone).slice(1, 2)).toEqual([16]);
  // In a wider window it hangs from its button.
  expect([last(menu.parentElement!, "position"), last(menu, "right"), last(menu, "left")]).toEqual(["relative", "0", undefined]);
});

it("a chip with a text in place of a day breaks at every width, and has the look of the others while it has one line", () => {
  const [text, day] = ["chip chip-gray chip-text", "chip chip-gray"].map((name) => element("span", name));
  for (const queries of WINDOWS) {
    expect([text, day].map((chip) => ["white-space", "overflow-wrap"].map((name) => last(chip, name, queries)))).toEqual([["normal", "anywhere"], ["nowrap", undefined]]);
    for (const name of ["display", "padding", "font-size", "background"]) expect(last(text, name, queries), name).toBe(last(day, name, queries));
    // Half of one line, which is 23 px high, and no more: round ends as high as three lines would cut into its words.
    const round = parseFloat(last(text, "border-radius", queries)!);
    expect(round).toBeGreaterThanOrEqual(11.5); expect(round).toBeLessThanOrEqual(14);
  }
});

it("the tabs of a record stand in one line, which is moved sideways where they do not fit, with room for the ring around one", async () => {
  await openAt(now, { hash: "#/applications/Fernway", apps: [job("Fernway")] });
  const line = document.querySelector('[role="tablist"]')!, [tab] = line.children, panel = document.querySelector('[role="tabpanel"]')!;
  for (const queries of [...WINDOWS, [FORCED]]) {
    expect([last(line, "display", queries), last(line, "flex-wrap", queries), last(line, "overflow-x", queries)]).toEqual(["flex", undefined, "auto"]);
    expect([last(tab, "flex", queries), last(tab, "white-space", queries)]).toEqual(["none", "nowrap"]);
    // What moves cuts off what lies outside it: the ring reaches 4 px further than the tab. So it is larger by that on each side, which
    // its margins make up for, and the thin line right below the tabs is that of the panel.
    expect([sides(line, "padding", queries), sides(line, "margin", queries)]).toEqual([[4, 4, 4, 4], [-4, -4, -4, -4]]);
    expect([last(line, "border-bottom", queries), last(panel, "border-top", queries), sides(panel, "padding", queries)[0]]).toEqual([undefined, "1px solid var(--border)", 14]);
    // Where scroll bars take room, theirs stands at the lower edge, where that thin line is. So the tabs lie over the panel, and their
    // bar hides it. Where there is none they have no ground, and it is seen.
    expect([last(line, "isolation", queries), last(panel, "isolation", queries), last(panel, "position", queries), last(line, "background", queries)]).toEqual(["isolate", undefined, undefined, undefined]);
  }
  const phone = WINDOWS.find((queries) => queries.join() === "media (max-width: 720px)")!;
  expect([last(line, "gap", phone), sides(tab, "padding", phone)]).toEqual(["0", [8, 7, 8, 7]]); // or "Notes" would not fit at 390 px
});
