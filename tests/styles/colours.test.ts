import { readFileSync } from "node:fs";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { media, openAt } from "../app/openAt";
import { app as job, now, person, round } from "../domain/made";
import { read, rulesOf, weight } from "./rules";

const tokens = read("src/styles/tokens.css");
const app = read("src/styles/app.css");

/** The variables that the block with this selector sets. */
const block = (selector: string): Record<string, string> =>
  Object.fromEntries([...tokens.split(`${selector} {`)[1].split("}")[0].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const light = block(":root");
const darkBySystem = block(':root:not([data-theme="light"])');
const darkByChoice = block(':root[data-theme="dark"]');
const dark = { ...light, ...darkByChoice };

/** What the rule with exactly this selector says, or nothing if there is none. */
const rule = (selector: string) => app.split(`\n${selector} {`)[1]?.split("}")[0] ?? "";

const rules = rulesOf(app);

/** An element as in the app. `data-hover`, `data-active` (pressed), `data-focus` and `data-focus-visible` stand for what a
 *  mouse and a keyboard do, which jsdom does not know. */
function element(html: string): Element {
  const box = document.createElement("div");
  box.innerHTML = html;
  document.body.append(box); // or jsdom finds nothing for :has()
  return box.firstElementChild!;
}

/** A window that somebody has the app in: its width, and what else holds there, such as forced colours. */
interface Window { width: number; also: string }
/** The conditions of a query, such as "(max-width: 720px)". One without any, such as "media print", is a condition itself. */
const conditions = (query: string): string[] => query.match(/\([^()]*\)/g) ?? [query];
const widthIn = (condition: string) => /^\((max|min)-width:\s*([\d.]+)px\)$/.exec(condition);
const isOpen = ({ width, also }: Window, query: string) => query.split(",").some((part) => conditions(part).every((one) => {
  const [, side, px] = widthIn(one) ?? [];
  return side ? (side === "max" ? width <= Number(px) : width >= Number(px)) : also.includes(one);
}));

/** Where the system puts its own colours over ours. */
const SYSTEM = "(forced-colors: active)";
/** The widths of a computer, a small one, a tablet and a phone, and each one at which app.css changes something. */
const WIDTHS = [...new Set([1440, 1200, 800, 390, ...rules.flatMap(({ queries }) => queries.flatMap(conditions)).map((one) => Number(widthIn(one)?.[2])).filter(Boolean)])];
/** Nothing else, forced colours, and all else that app.css asks for, alone and together with forced colours, each at every width. */
const ALSO = [...new Set(["", ...rules.map(({ queries }) => queries.flatMap(conditions).filter((one) => !widthIn(one)).join(" "))].flatMap((one) => [one, one.includes(SYSTEM) ? one : `${one} ${SYSTEM}`.trim()]))];
const [FORCED, WINDOWS] = [true, false].map((forced) => ALSO.filter((also) => also.includes(SYSTEM) === forced).flatMap((also) => WIDTHS.map((width): Window => ({ width, also }))));

/** What one selector of app.css says about a property, or about a part of it such as its colour or one side. */
interface Saying { selector: string; value: string; queries: string[] }
function sayings(property: string): Saying[] {
  const part = new RegExp(`^${property}(-(top|right|bottom|left|(inline|block)(-(start|end))?))?(-(color|width|style))?$`);
  return rules.flatMap(({ selectors, says, queries }) => {
    const value = says.filter(([name]) => part.test(name)).at(-1)?.[1];
    return value === undefined ? [] : selectors.filter((one) => !one.includes("::")).map((selector) => ({ selector, value, queries }));
  });
}
const fits = (el: Element, selector: string) => el.matches(selector.replace(/:(hover|active|focus(?:-visible|-within)?)\b/g, "[data-$1]"));
const holds = ({ queries }: Saying, window: Window) => queries.every((one) => isOpen(window, one));
const heaviness = ({ selector, value }: Saying) => weight(selector) + (value.includes("!important") ? 1_000_000 : 0);
/** Of those that hold, a browser takes the heaviest, and of those the last. */
const winner = (list: Saying[]) => list.reduce<Saying | undefined>((best, one) => (best && heaviness(best) > heaviness(one) ? best : one), undefined);

/** What a browser takes from app.css for this element where it stands, with all that holds in this window. */
const taken = (el: Element, property: string, window = WINDOWS[0]) => winner(sayings(property).filter((one) => holds(one, window) && fits(el, one.selector)))?.value;

/** The same, but if it is another in any window, or a rule for another place in the page would change it, the answer names the
 *  rules that do and is no longer the plain value. So one is noticed wherever it stands, also in the phone block and behind the
 *  name of a part around the element. Those for another place are tried one by one, and that is enough: what wins among
 *  several wins alone as well. */
function shown(el: Element, property: string): string | undefined {
  const usual = taken(el, property);
  const all = sayings(property);
  const here = new Set(all.filter((one) => fits(el, one.selector)));
  // By its last part, without what must stand around it.
  const elsewhere = all.filter((one) => !here.has(one) && fits(el, one.selector.replace(/^.*[\s>+~](?![^()]*\)|[^[\]]*\])/, "")));
  const changes = new Set<string>();
  for (const window of [...WINDOWS, ...FORCED]) for (const extra of [undefined, ...elsewhere.filter((one) => holds(one, window))]) {
    const won = winner(all.filter((one) => one === extra || (here.has(one) && holds(one, window))));
    if (won?.value !== usual) changes.add(won ? [won.value, "by", won.selector, ...won.queries.map((one) => `in @${one}`)].join(" ") : `nothing at ${window.width} px`);
  }
  return changes.size ? `${usual}, but ${[...changes].join(", ")}` : usual;
}

/** How far two colours such as "#1c1c1a" are apart, from 1 to 21 (WCAG 2). NaN for one that is not there. */
function contrast(a?: string, b?: string): number {
  const luminance = (hex = "") => {
    const [r, g, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The design's table: light, dark. */
const TABLE = {
  bg: ["#ffffff", "#141413"], surface: ["#ffffff", "#141413"], raised: ["#ffffff", "#252522"], "surface-2": ["#f6f5f2", "#1e1e1c"], pressed: ["#e9e8e3", "#2f2f2b"],
  border: ["#ecebe6", "#262623"], "line-run": ["#d6d4cd", "#3a3a35"], "line-strong": ["#b9b7ae", "#55544d"], control: ["#8b8981", "#79786f"],
  text: ["#1c1c1a", "#ecebe6"], "text-muted": ["#62615b", "#a9a89f"], accent: ["#2f6fed", "#7aa2ff"], danger: ["#b3261e", "#f2938f"], warn: ["#8a5200", "#e3b562"], radius: ["6px", "6px"],
};

const CHIPS = ["gray", "blue", "purple", "green", "red", "amber"];

/** What stands on what, and how far apart the two must be at least. */
const PAIRS: [string, string, number][] = [
  ...["bg", "surface", "raised", "surface-2"].flatMap((ground): [string, string, number][] => [
    ["text", ground, 4.5], ["text-muted", ground, 4.5], ["danger", ground, 4.5], ["warn", ground, 4.5], ["control", ground, 3],
  ]),
  // No blue on --surface-2: in light that is only 4.17. A link in a row that changes on hover takes --text.
  ["accent", "bg", 4.5], ["accent", "raised", 4.5], ["ok", "bg", 4.5], ["ok", "raised", 4.5],
  ["accent-text", "accent", 4.5], ["danger-text", "danger", 4.5], ["text", "pressed", 4.5], ["text-muted", "pressed", 4.5],
  ...CHIPS.map((name): [string, string, number] => [`chip-${name}-text`, `chip-${name}`, 4.5]),
];

const PEOPLE = [person("Noor Haddad"), person("Ines Calder")];
const ROUNDS = [round("Fernway", "2026-12-28T10:00", { interviewerContactIds: [PEOPLE[0].id], selfRating: 3 }), round("Oakline", "2026-12-29T10:00")];
const ROUND = `#/interviews/${ROUNDS[0].id}`;
/** Every place that shows which one of several is chosen: where the app has it, the chosen one, and another. They are found by
 *  what a screen reader is told, where there is such a thing, so a page that forgets the class is noticed. */
const CHOICES = {
  page: [ROUND, '.nav [aria-current="page"]', ".nav a:not([aria-current])"],
  tab: ["#/applications/Fernway", '[role="tab"][aria-selected="true"]', '[role="tab"][aria-selected="false"]'],
  chip: [ROUND, '[role="dialog"] .chip[aria-pressed="true"]', '[role="dialog"] .chip[aria-pressed="false"]'],
  view: ["#/applications", '[aria-label="View"] [aria-pressed="true"]', '[aria-label="View"] [aria-pressed="false"]'],
  rating: [ROUND, '[aria-label="Self rating 3"]', '[aria-label="Self rating 4"]'],
  row: [ROUND, "tr.selected", "tr.clickable:not(.selected)"],
  card: ["#/applications/Fernway?view=board", ".kanban-card.selected", ".kanban-card:not(.selected)"],
};
/** Opens the app there and gives the two. */
async function choice(name: keyof typeof CHOICES): Promise<Element[]> {
  const [hash, ...both] = CHOICES[name];
  await openAt(now, { hash, apps: [job("Fernway"), job("Oakline")], contacts: PEOPLE, interviews: ROUNDS });
  return both.map((selector) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`Nothing on ${hash} is ${selector}`);
    return el;
  });
}

/** What a person sees of an element where it stands: its ground, its text, its edge if that can be seen, and how heavy the text is. */
function look(el: Element, theme: Record<string, string>, window: Window) {
  const colour = (at: Element, property: string) => /#\w{6}/.exec((taken(at, property, window) ?? "").replace(/var\(--([\w-]+)\)/g, (_, name: string) => theme[name]))?.[0];
  // Without a ground of its own it shows the one behind it, and without a colour of its own its text has the one around it. (A
  // button has the browser's own then, as the numbers of a rating do. It is as strong as ours, in light and in dark.)
  const nearest = (property: string) => { for (let at: Element | null = el; at; at = at.parentElement) { const found = colour(at, property); if (found) return found; } };
  const [ground, edge] = [nearest("background"), colour(el, "border")];
  return { ground, text: nearest("color"), edge: contrast(edge, ground) >= 3 ? edge : undefined, weight: taken(el, "font-weight", window) };
}

/** What a rule keeps of the ground, the text and the edge of an element where the system puts its own colours over ours. Without
 *  `forced-color-adjust: none` that is nothing, and all three are like those of every other element. */
const kept = (el: Element, window: Window) => ["background", "color", "border"].map((property) => (taken(el, "forced-color-adjust", window) === "none" ? taken(el, property, window) : undefined));

describe("the colours", () => {
  // The app goes first: React takes an open record out of the body itself, and fails when that is not there any more.
  afterEach(() => { media(); cleanup(); vi.useRealTimers(); document.body.replaceChildren(); });

  it("are those of the design, in light and in dark", () => {
    expect(Object.fromEntries(Object.keys(TABLE).map((name) => [name, [light[name], dark[name]]]))).toEqual(TABLE);
  });

  it("are the same whether the system or the person asks for dark", () => {
    expect(darkBySystem).toEqual(darkByChoice);
  });

  it.each([["light", light], ["dark", dark]])("keep text and the edges of controls readable in %s", (_, theme) => {
    expect(PAIRS.filter(([a, b, least]) => !(contrast(theme[a], theme[b]) >= least))).toEqual([]);
  });

  it("give what a person can fill in or press an edge that can be seen", () => {
    const chip = (pressed: boolean) => `<button class="chip chip-toggle" aria-pressed="${pressed}"></button>`;
    for (const html of ["<select></select>", "<textarea></textarea>", '<button class="btn"></button>', '<div class="tags"></div>', '<button class="rating-dot"></button>', '<button class="slot"></button>', chip(false)]) {
      expect(shown(element(html), "border"), html).toBe("1px solid var(--control)");
    }
    expect(shown(element("<input>"), "border")).toBe("1px solid var(--control), but 0 by .tags input"); // there the box around it has the edge
    expect(shown(element(chip(true)), "border")).toBe(`var(--accent), but Highlight by .chip-toggle[aria-pressed="true"] in @media ${SYSTEM}`);
  });

  it("give each chip its ground and the text that goes with it", () => {
    for (const name of CHIPS) {
      const chip = element(`<span class="chip chip-${name}"></span>`);
      expect([shown(chip, "background"), shown(chip, "color")]).toEqual([`var(--chip-${name})`, `var(--chip-${name}-text)`]);
    }
  });

  it("put a blue ring around the box that has the focus", () => {
    const tags = (state: string) => element(`<div class="tags"><button class="chip-x"></button><input ${state}></div>`);
    for (const box of [element("<select data-focus></select>"), element("<textarea data-focus></textarea>"), tags("data-focus")]) {
      expect(shown(box, "outline"), box.outerHTML).toBe("2px solid var(--accent)");
    }
    expect(shown(element("<input data-focus>"), "outline")).toBe("2px solid var(--accent), but none by .tags input:focus");
    expect(shown(tags(""), "outline")).toBeUndefined();
    for (const window of [...WINDOWS, ...FORCED]) expect(taken(tags("data-focus").querySelector("input")!, "outline", window), `${window.width} ${window.also}`).toBe("none");
    // For tags it stands around the whole box, so the text box in it has none. A drawer and the page take the focus only so
    // that reading begins there. Nothing else goes without.
    const without = rules.filter(({ body }) => /outline(-style|-width|-color)?:\s*(none|0|transparent)/.test(body)).flatMap(({ selectors }) => selectors);
    expect(without.filter((one) => ![".tags input:focus", ".drawer:focus", ".main:focus"].includes(one))).toEqual([]);
    for (const theme of [light, dark]) for (const ground of ["bg", "raised"]) expect(contrast(theme.accent, theme[ground])).toBeGreaterThanOrEqual(3);
  });

  it("put a blue ring around a button that the keyboard is on, with a gap, or nobody sees it on the blue and the red one", () => {
    for (const kind of ["btn", "btn ghost", "btn primary", "btn danger", "rating-dot", "rating-dot on"]) {
      const ring = (state: string) => ["outline", "outline-offset"].map((property) => shown(element(`<button class="${kind}" ${state}></button>`), property));
      // A chosen rating has the system's own blue where that puts its colours over ours, as every chosen control does.
      expect(ring("data-focus data-focus-visible"), kind).toEqual([`2px solid var(--accent)${kind === "rating-dot on" ? `, but 2px solid Highlight by .rating-dot.on:focus-visible in @media ${SYSTEM}` : ""}`, "2px"]);
      expect(ring("data-focus"), kind).toEqual([undefined, undefined]); // a mouse has pressed it
    }
  });

  it.each(Object.keys(CHOICES) as (keyof typeof CHOICES)[])("show which %s is the chosen one, in every window, and let both be read", async (name) => {
    const [chosen, other] = await choice(name);
    for (const theme of [light, dark]) for (const window of WINDOWS) {
      const where = `${theme === light ? "light" : "dark"} ${window.width} ${window.also}`;
      expect(look(chosen, theme, window), where).not.toEqual(look(other, theme, window));
      for (const el of [chosen, other]) for (const pointed of [false, true]) {
        el.toggleAttribute("data-hover", pointed);
        const { ground, text } = look(el, theme, window);
        expect(contrast(text, ground), `${where} ${el.outerHTML}`).toBeGreaterThanOrEqual(4.5);
        el.removeAttribute("data-hover");
      }
    }
  });

  // An open row and an open card have no mark there: their record lies over the page and says which one it is.
  it.each(["page", "tab", "chip", "view", "rating"] as const)("tell the chosen %s from another one, and with the focus from itself without it, where the system puts its own colours over ours", async (name) => {
    const [chosen, other] = await choice(name);
    for (const window of FORCED) for (const state of ["data-rest", "data-hover", "data-active", "data-focus-visible"]) {
      const where = `${window.width} ${window.also} ${state}`;
      const [mine, another] = [chosen, other].map((el) => {
        el.toggleAttribute(state, true);
        const [colours, ring] = [kept(el, window), ["outline", "outline-offset"].map((property) => taken(el, property, window))];
        el.removeAttribute(state);
        return { colours, ring };
      });
      expect(mine.colours, where).toEqual(["Highlight", "HighlightText", "Highlight"]);
      expect(another.colours, where).toEqual([undefined, undefined, undefined]);
      // The ground is in the system's blue already, and so is what a browser draws around it. Only the gap between the two shows
      // that there is a ring.
      if (state === "data-focus-visible") expect(mine.ring, where).toEqual(["2px solid Highlight", "2px"]);
      else expect([mine.ring, another.ring], where).toEqual([[undefined, undefined], [undefined, undefined]]);
    }
  });

  it("put the ring of an item in the bar of a phone inside it, where the system puts its own colours over ours, because its lower side would lie outside the window", async () => {
    const [hash, , link] = CHOICES.page;
    await openAt(now, { hash, apps: [job("Fernway"), job("Oakline")], contacts: PEOPLE, interviews: ROUNDS });
    const more = document.querySelector(".nav-more.active")!; // the page is one of those behind it
    for (const window of FORCED) for (const [el, inBar] of [[document.querySelector(".nav > a:not(.active)")!, true], [more, true], [document.querySelector(".nav-rest .active")!, false], [document.querySelector(`.nav-rest ${link.split(" ")[1]}`)!, false]] as const) {
      el.toggleAttribute("data-focus-visible", true);
      const [ring, offset] = ["outline", "outline-offset"].map((property) => taken(el, property, window));
      el.removeAttribute("data-focus-visible");
      const isInside = inBar && window.width <= 720;
      // On the ground of what is chosen only the colour of its text can be told. Any other item has the ring of the browser.
      const chosen = el.matches(".active") ? [`2px solid ${isInside ? "HighlightText" : "Highlight"}`, "2px"] : [undefined, undefined];
      expect([ring, offset], `${window.width} ${window.also} ${el.textContent}`).toEqual([chosen[0], isInside ? "-4px" : chosen[1]]);
    }
  });

  it("lift what floats off the page", () => {
    for (const name of ["toast", "modal", "drawer", "drawer-head", "drawer-foot", "chooser-menu"]) expect(shown(element(`<div class="${name}"></div>`), "background"), name).toBe("var(--raised)");
  });

  it("keep the thin lines on what floats in sight, where the line of the page is lost in dark", () => {
    const floats = /\n(\.toast, [^{]*) \{ --border: var\(--([\w-]+)\); \}/.exec(app)?.slice(1) ?? [];
    expect(floats[0]?.split(", ")).toEqual(expect.arrayContaining([".toast", ".modal", ".drawer", ".chooser-menu"]));
    // What floats casts a shadow, so a new part that does and is not in the list is noticed. It may hold more, such as a part
    // with its shadow in another file.
    const shadows = rules.filter(({ body }) => /box-shadow:(?!\s*none)/.test(body)).flatMap(({ selectors }) => selectors);
    expect(shadows.filter((one) => !floats[0]?.split(", ").includes(one))).toEqual([]);
    for (const theme of [light, dark]) {
      expect(contrast(theme.border, theme.bg)).toBeGreaterThan(1.15);
      expect(contrast(theme[floats[1]], theme.raised)).toBeGreaterThan(1.15);
    }
  });

  it("give the hint in an empty box the colour of second text, because a browser's own is too pale in dark", () => {
    expect(rule("input::placeholder, textarea::placeholder")).toContain("color: var(--text-muted); opacity: 1;"); // Firefox pales it
  });

  it("leave a box its thin line and no ground of its own", () => {
    for (const name of ["kanban-col", "kanban-card", "section"]) expect(shown(element(`<div class="${name}"></div>`), "border"), name).toBe("1px solid var(--border)");
    // On the page its ground would be that of the page, but a drawer in dark is lighter, and there it would be a hole.
    for (const name of ["kanban-col", "section"]) expect(shown(element(`<div class="${name}"></div>`), "background"), name).toBeUndefined();
  });

  it("say in red that something failed, and in green that it went well", () => {
    const said = (name: string, property: string) => shown(element(`<div class="${name}"></div>`), property);
    expect(["toast toast-error", "toast toast-success"].map((name) => said(name, "border"))).toEqual(["var(--danger)", "var(--ok)"]);
    expect(["danger-text", "save-indicator save-failed", "save-indicator save-saved"].map((name) => said(name, "color"))).toEqual(["var(--danger)", "var(--danger)", "var(--ok)"]);
  });

  it("write on the page in the colour of text", () => {
    expect([shown(document.body, "background"), shown(document.body, "color")]).toEqual(["var(--bg)", "var(--text)"]);
  });

  const button = (kind: string, state: string) => element(`<button class="${kind}" ${state}></button>`);
  const POINTED = ["data-hover", "data-hover data-active"]; // a mouse that presses also hovers

  it("show the pointer and a press on a button, and leave the blue and the red one theirs", () => {
    for (const [kind, ground] of [["btn", "var(--surface)"], ["btn ghost", "transparent"], ["slot", "var(--surface)"]]) for (const [state, on] of [["", ground], [POINTED[0], "var(--surface-2)"], [POINTED[1], "var(--pressed)"]]) {
      const el = button(kind, state);
      expect([shown(el, "background"), shown(el, "color")], el.outerHTML).toEqual([on, "var(--text)"]);
    }
    // Their text could not be read on either of the two.
    for (const name of ["accent", "danger"]) for (const state of POINTED) {
      const el = button(name === "accent" ? "btn primary" : "btn danger", state);
      expect([shown(el, "background"), shown(el, "color")], el.outerHTML).toEqual([`var(--${name})`, `var(--${name}-text)`]);
    }
  });

  it("show neither on a button that is switched off", () => {
    for (const kind of ["btn", "btn ghost", "btn primary", "btn danger", "slot"]) for (const off of ["disabled", 'aria-disabled="true"']) for (const state of POINTED) {
      const el = button(kind, `${off} ${state}`);
      expect(shown(el, "background"), el.outerHTML).toBe(shown(button(kind, ""), "background"));
    }
  });

  it("pale a button that is switched off, and no other", () => {
    for (const kind of ["btn", "btn ghost", "btn primary", "btn danger"]) for (const [off, opacity, cursor] of [["", undefined, "pointer"], ["disabled", "0.5", "not-allowed"], ['aria-disabled="true"', "0.5", "not-allowed"]]) {
      const el = button(kind, off ?? "");
      expect([shown(el, "opacity"), shown(el, "cursor")], el.outerHTML).toEqual([opacity, cursor]);
    }
  });

  it("say that a rating and a tag take no change, and let the numbers be read", () => {
    const said = (kind: string, state = "") => ["background", "color", "cursor", "opacity"].map((property) => shown(element(`<button class="${kind}" ${state}></button>`), property));
    expect(said("rating-dot")).toEqual(["var(--surface)", undefined, "pointer", undefined]);
    expect(said("rating-dot", "disabled")).toEqual(["var(--surface)", "var(--text-muted)", "not-allowed", undefined]); // a browser's own is too pale
    // A filled one stays as full as it is for an editor, because it says what was chosen.
    const [ground, text] = said("rating-dot on");
    expect(said("rating-dot on", "disabled")).toEqual([ground, text, "not-allowed", undefined]);
    // The cross of a tag goes and keeps its place, so nothing moves when the storage fails.
    expect(["", "disabled"].map((state) => shown(element(`<button class="chip-x" ${state}></button>`), "visibility"))).toEqual([undefined, "hidden"]);
  });

  it("gives every variable in app.css a value", () => {
    // Known is only what has a value in light too and for every element. --border has one on what floats, whatever tokens.css says.
    const forAll = rules.filter(({ selectors, queries }) => !queries.length && selectors.some((one) => [":root", "html", "body", "*"].includes(one)));
    const known = new Set([...Object.keys(light), ...forAll.flatMap(({ body }) => [...body.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]))]);
    expect([...app.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]).filter((name) => !known.has(name))).toEqual([]);
    expect(Object.keys({ ...darkBySystem, ...darkByChoice }).filter((name) => !(name in light))).toEqual([]);
  });
});

describe("the type", () => {
  it("has its five sizes, and nothing in app.css is smaller than the smallest", () => {
    for (const size of ["--fs-lead: 28px", "--fs-title: 20px", "--fs-section: 16px", "--fs-body: 14px", "--fs-small: 13px"]) expect(tokens).toContain(size);
    // In `font` the size comes after the style and the weight, and before the "/". One in another unit, such as 0.8em, could be
    // of any size, and so could one that is worked out, such as calc(var(--fs-small) - 2px).
    const sizes = [...app.matchAll(/[\s;{]font(?:-size)?:\s*(?:(?:normal|italic|oblique|bold|bolder|lighter|\d+)\s+)*((?:\([^;}]*\)|[^\s;}/(])+)/g)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThan(10);
    expect(sizes.filter((size) => !/^(inherit|var\(--fs-(lead|title|section|body|small)\))$/.test(size) && !(Number(/^([\d.]+)px$/.exec(size)?.[1]) >= 13))).toEqual([]);
  });

  it("can be there for a screen reader alone", () => {
    expect(rule(".sr")).toMatch(/position: absolute;.*overflow: hidden;.*clip-path: inset\(50%\)/);
    expect(rule(".sr")).not.toMatch(/display|visibility/); // those would hide it from the screen reader too
  });

  it("is that of body on the page for development too, whose own style comes after app.css", () => {
    expect(rule("body")).toContain('"IBM Plex Sans", system-ui');
    expect(readFileSync("public/dev.html", "utf8")).not.toMatch(/font(-family)?:/);
  });
});

describe("a date with a tick box beside it", () => {
  it("keeps the two side by side, and the date inside its column, in every window", () => {
    const both = element('<div class="step-due"><div class="field"></div></div>');
    expect(shown(both, "display")).toBe("flex");
    // Safari reckons the width of the column with the least width of the date and not with the 140 px that it starts from.
    expect([shown(both.firstElementChild!, "min-width"), shown(both.firstElementChild!, "flex")]).toEqual(["140px", "1 0 140px"]);
  });
});
