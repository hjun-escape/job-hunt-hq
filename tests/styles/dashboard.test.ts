import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PARTS } from "../../src/features/dashboard/useGlide";
import { cut, px, read, rulesOf, weight, ZERO, ZEROS } from "./rules";

const css = read("src/styles/dashboard.css");

it("uses only the app's colours, its own names, and variables that have a value", () => {
  expect(css.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
  expect([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]).filter((name) => !name.startsWith("d-"))).toEqual([]);
  const known = [...(css + readFileSync("src/styles/tokens.css", "utf8")).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]).concat("--stages");
  expect([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]).filter((name) => !known.includes(name))).toEqual([]);
  expect(css).not.toMatch(/\b15px/);
});
it("shows the keyboard focus in the accent colour, on this page only", () => {
  const focus = [...css.matchAll(/([^{}]*):focus-visible\s*\{([^}]*)\}/g)].filter((m) => m[2].includes("outline: 2px solid var(--accent)"));
  expect(focus.map((m) => [".d-page", ".d-foot"].filter((name) => m[1].includes(name)))).toEqual([[".d-page", ".d-foot"]]);
});
/** What 1em is in the lists at the usual size of the text, in px. */
const EM = 14;
it("changes at the widths of the mockup, and stands still when the system asks for it", () => {
  // In em, so that with larger text the list looks like one with less room, before its columns no longer fit.
  const widths = [...css.matchAll(/@container list \((min|max)-width: ([\d.]+)(em|px)\)/g)].map(([, side, n, unit]) => ({ side, unit, px: Number(n) * (unit === "em" ? EM : 1) }));
  expect(widths.map(({ unit }) => unit)).not.toContain("px");
  for (const [side, px] of [["min", 940], ["max", 819], ["max", 815], ["max", 679], ["max", 539]] as const) {
    expect(widths.filter((one) => one.side === side && Math.abs(one.px - px) < 0.2), `${side} ${px}`).toHaveLength(1);
  }
  for (const query of ["(min-width: 1360px)", "(max-width: 720px)", "(prefers-reduced-motion: reduce)"]) expect(css).toContain(`@media ${query}`);
});

describe("beside the mockup", () => {
  const rules = rulesOf(css);
  /** All that the rules with this selector say, those without a query or those within this one. */
  const said = (selector: string, query?: string) =>
    rules.filter(({ selectors, queries }) => selectors.includes(selector) && queries.join() === (query ?? "")).map(({ body }) => body).join(" ");
  const PHONE = "media (max-width: 720px)", STILL = "media (prefers-reduced-motion: reduce)", FORCED = "media (forced-colors: active)";

  /** A window and the list in it, by their widths in px. `text` is how much larger than usual a phone makes the letters, and `zero` how
   *  wide "0" is at the usual size: ch grows with the letters, and em does not. */
  interface Place { window: number; list: number; text?: number; zero?: number }
  const LARGER = [1.3, 1.5, 2];
  /** The query for the list of a phone. */
  const NARROW = "container list (max-width: 38.5em) or (max-width: 60ch)";
  /** A small phone, one that just has no two columns, a small tablet, a side column, and the lists of three computers. */
  const PHONES: Place[] = [{ window: 320, list: 288 }, { window: 390, list: 358 }, { window: 571, list: 539 }, { window: 572, list: 540 }, { window: 720, list: 688 }];
  const WIDE: Place[] = [{ window: 1440, list: 288 }, { window: 768, list: 588 }, { window: 1024, list: 824 }, { window: 1440, list: 856 }, { window: 1920, list: 1040 }];
  /** Whether a query holds there. What it asks for beside a width, such as a pointer, counts as given, but not forced colours. */
  const holds = (query: string, { window, list, ...letters }: Place) => query !== FORCED && query.split(" or ").some((part) => [...part.matchAll(/\((min|max)-width: ([\d.]+(?:em|px|ch))\)/g)].every(([, side, length]) => {
    const width = query.startsWith("container") ? list : window, limit = px(length, letters);
    return side === "max" ? width <= limit : width >= limit;
  }));
  /** An element as the page has it. `data-focus-visible` stands for the keyboard being on it, which jsdom does not know. */
  function element(html: string, selector: string): Element {
    document.body.innerHTML = html;
    return document.querySelector(selector) as Element;
  }
  /** What a browser takes from this stylesheet for the element there, or for its `::before`: of the rules that hold, the heaviest,
   * and of those the last. */
  function taken(el: Element, property: string, place: Place, part = ""): string | undefined {
    let best = -1, value: string | undefined;
    for (const { selectors, says, queries } of rules) {
      const said = says.filter(([name]) => name === property).at(-1)?.[1];
      if (said === undefined || !queries.every((query) => holds(query, place))) continue;
      for (const selector of selectors) {
        const [plain, pseudo = ""] = selector.replace(/:focus-visible/g, "[data-focus-visible]").replace(/:(hover|active|focus-within|focus)\b/g, "[data-$1]").split("::");
        if (pseudo !== part.replace("::", "") || weight(selector) < best || !el.matches(plain)) continue;
        best = weight(selector); value = said;
      }
    }
    return value;
  }
  /** What a row looks like: the classes that Row.tsx gives it. */
  const KINDS = ["", "d-first", "d-no-key", "d-by-day d-first", "d-far", "d-far d-quiet", "d-person d-no-key", "d-big", "d-big d-long"];
  const row = (classes: string) => `<div class="d-page"><div class="d-list"><ul class="d-rows"><li></li><li class="d-row ${classes}"><span class="d-key"></span><span class="d-what"><a class="d-task" data-focus-visible><span class="d-t"></span></a></span><span class="d-act"><button class="d-do"></button></span></li></ul></div></div>`;
  const line = `<div class="d-page"><div class="d-list"><ul class="d-rows"><li></li><li class="d-fold"><span class="d-fold-what"></span><span class="d-fold-who"></span><span class="d-act"><button class="d-do" aria-expanded="false"></button></span></li></ul></div></div>`;
  const pick = `<div class="d-foot"><section class="d-group"><div class="d-group-head"><div class="d-pick"><label><input type="radio" checked data-focus-visible></label><label><input type="radio"></label></div></div></section></div>`;

  it("has a rule for every class of the page, and none for a class that is not there", () => {
    const folder = "src/features/dashboard/";
    const source = readdirSync(folder).filter((file) => file.endsWith(".tsx")).map((file) => readFileSync(folder + file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")).join("\n");
    const names = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map((m) => m[1]))].sort();
    expect(names(css, /\.(d-[\w-]+)/g)).toEqual(names(source, /(?<=["\s])(d-[a-z][a-z-]*)(?=["\s])/g));
  });

  it("has as many columns as there are stages", () => {
    expect(css).toContain("repeat(var(--stages), minmax(0, 1fr))");
    expect(css).not.toMatch(/repeat\(\d+, minmax/);
  });

  it("lets the digits and the breaks of other pages be", () => {
    for (const property of ["word-break", "overflow-wrap", "font-variant-numeric"]) {
      expect(rules.filter(({ body }) => new RegExp(`(^|[\\s;])${property}:`).test(body)).flatMap(({ selectors }) => selectors), property).toEqual([".d-page", ".d-foot"]);
    }
    expect(css).not.toMatch(/font-family|--font\b/);
  });

  it("uses the sizes of the design, and on a phone 24 and 18 px for the large text", () => {
    const sizes = [...css.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((size) => !/^(inherit|var\(--fs-(lead|title|section|body|small)\))$/.test(size));
    expect(sizes).toEqual(["24px", "18px"]);
    expect([said(".d-big .d-task", PHONE), said(".d-long .d-task", PHONE)]).toEqual([expect.stringContaining("font-size: 24px"), expect.stringContaining("font-size: 18px")]);
  });

  it("gives a finger 44 px for whatever it can press on a phone", () => {
    for (const target of [".d-row", ".d-iv", ".d-more", ".d-fact", ".d-pick label", ".d-flow::before", ".d-start-buttons > *", ".d-starts a:first-child", ".d-starts li > :not(:first-child)", "a.d-name"]) {
      expect(said(target, PHONE), target).toContain("min-height: 44px");
    }
    expect(said(".d-do", PHONE)).toContain("height: 44px");
  });

  it("keeps the link to the flow as high as its words, so that the ring of the keyboard stands around them, and its place for a finger behind it", () => {
    for (const line of ["position: relative", "text-decoration: underline"]) expect(said(".d-flow")).toContain(line); // the choices beside it have no line
    expect(rules.filter(({ selectors, body }) => selectors.includes(".d-flow") && /(^|[\s;])(display|(min-)?height|margin|padding)/.test(body))).toEqual([]);
    // From the lower edge of the words into the space above, as the choice stands below them. And it is there on a phone alone.
    for (const line of ['content: ""', "position: absolute", "inset: auto 0 0"]) expect(said(".d-flow::before", PHONE)).toContain(line);
    expect(said(".d-flow::before")).toBe("");
  });

  it("lets the choice of the stages go below the heading wherever the two do not fit, not at one width", () => {
    // How much room they need depends on the size of the text. The heading alone can break, so without this it would, letter by letter.
    const wraps = rules.filter(({ selectors, body }) => selectors.some((one) => one.startsWith(".d-group-head")) && body.includes("flex-wrap"));
    // The other headings do so only where the text is so large that nothing on a phone fits beside anything.
    expect(wraps.map(({ selectors, queries }) => [...selectors, ...queries])).toEqual([[".d-group-head:has(.d-pick)"], [".d-group-head", "container list (max-width: 16em)"]]);
    for (const line of ["flex-wrap: wrap", "row-gap: 10px"]) expect(wraps[0].body).toContain(line);
    // But a narrow list never has them in one line, or a heading beside the link and the choice would break into two.
    expect(rules.filter(({ selectors, body }) => selectors.includes(".d-pick") && body.includes("flex-basis: 100%")).map(({ queries }) => queries)).toEqual([["container list (max-width: 34.22em)"]]); // 479 px
  });

  it("lets no other rule make a target lower than 44 px up to 720 px", () => {
    const facts = `<div class="d-page"><div class="d-list"><ul class="d-facts"><li><button class="d-fact"></button></li></ul></div></div>`;
    const starts = `<div class="d-page"><div class="d-list"><ul class="d-starts"><li><a></a><button class="btn"></button></li></ul><div class="d-start"><div class="d-start-buttons"><button class="btn primary"></button></div></div></div></div>`;
    const more = `<div class="d-page"><div class="d-side"><ul class="d-rows"><li class="d-more-row"><button class="d-more"></button></li></ul></div></div>`;
    const targets: [string, string][] = [
      ...KINDS.flatMap((kind): [string, string][] => [[row(kind), ".d-do"], [row(`${kind} d-undo`), ".d-do"], [row(kind), ".d-row"]]),
      [line, ".d-do"], [facts, ".d-fact"], [starts, ".d-starts a"], [starts, ".d-starts button"], [starts, ".d-start-buttons button"], [more, ".d-more"], [pick, "label"],
    ];
    for (const [html, selector] of targets) {
      const el = element(html, selector);
      for (const place of PHONES) {
        const [least, own, most] = ["min-height", "height", "max-height"].map((property) => parseFloat(taken(el, property, place) ?? ""));
        expect(Math.min(Math.max(least || 0, own || 0), most || Infinity), `${el.className} in ${el.parentElement?.closest("li, div")?.className} at ${place.window} px`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  it("shows where the keyboard is on the link of a row and on a choice, and takes no other ring away", () => {
    const RING = "2px solid var(--accent)";
    for (const place of [...PHONES, ...WIDE]) {
      for (const kind of KINDS) expect(taken(element(row(kind), ".d-task"), "outline", place, "::before"), `${kind} at ${place.window} px`).toBe(RING);
      expect(taken(element(pick, "label"), "outline", place), `a choice at ${place.window} px`).toBe(RING);
    }
    // Whoever takes a ring away says here what shows the focus instead.
    const instead: Record<string, string | null> = {
      ".d-task:focus-visible": ".d-task:focus-visible::before",
      ".d-group-head h2:focus": null, // no key leads to a heading: it gets the focus only so that reading goes on there
    };
    expect(rules.filter(({ body }) => /outline:\s*(none|0)/.test(body)).flatMap(({ selectors }) => selectors).sort()).toEqual(Object.keys(instead).sort());
    for (const other of Object.values(instead)) if (other) expect(said(other), other).toContain(`outline: ${RING}`);
    expect(css).not.toMatch(/outline-(style|width|color)/);
  });

  it("makes the whole row the link, with its button on top", () => {
    for (const place of [...PHONES, ...WIDE]) for (const kind of KINDS) {
      const link = element(row(kind), ".d-task"), button = document.querySelector(".d-act") as Element;
      const at = `${kind} at ${place.window} px`;
      expect(["content", "position"].map((property) => taken(link, property, place, "::before")), at).toEqual(['""', "absolute"]);
      expect(taken(element(row(kind).replace(" data-focus-visible", ""), ".d-task"), "inset", place, "::before"), at).toBe("0");
      expect(taken(document.querySelector(".d-row") as Element, "position", place), at).toBe("relative"); // what the link covers
      expect(taken(button, "position", place), at).toBe("relative");
      expect(Number(taken(button, "z-index", place)), at).toBeGreaterThan(Number(taken(link, "z-index", place, "::before")));
    }
  });

  it("has the button of a line below its words where the list is 340 px wide or less", () => {
    const [what, button] = [".d-fold-what", ".d-act"].map((selector) => (list: number) => taken(element(line, selector), selector === ".d-act" ? "grid-row" : "grid-column", { window: 390, list }));
    expect([341, 340, 288].map((list) => [what(list), button(list)])).toEqual([["1", "1 / span 2"], ["1 / -1", "2"], ["1 / -1", "2"]]);
  });

  it("puts the stages side by side only where they are not too many for that", () => {
    const isWide = (query: string) => query.startsWith("container") && holds(query, { window: 1440, list: 820 }) && !holds(query, { window: 1440, list: 819 });
    const beside = rules.filter(({ body, queries }) => /subgrid|var\(--stages\)/.test(body) || queries.some(isWide));
    expect(beside.length).toBeGreaterThan(5);
    for (const { selectors, queries } of beside) {
      expect(queries.map(isWide), selectors.join()).toEqual([true]);
      for (const selector of selectors) expect(selector).toMatch(/^\.d-group:not\(\.d-tall\)( >)? /);
    }
  });

  it("comes after app.css, which it has to change here and there", () => {
    const styles = [...readFileSync("src/main.tsx", "utf8").matchAll(/^import "\.\/styles\/([\w-]+)\.css";$/gm)].map((m) => m[1]);
    expect(styles).toEqual(["tokens", "app", "dashboard"]);
  });

  it("measures in em what holds a time, a day, a number or a button, so that it grows with the text", () => {
    const measures = rules.flatMap(({ selectors, body }) => [...body.matchAll(/(?:^|[;\s])(grid-template-columns|--(?:k|t|w|a|head)|(?:min-|flex-)?(?:width|basis)):\s*([^;]+)/g)].map(([, name, value]) => `${selectors[0]} ${name}: ${value.trim()}`));
    expect(measures.length).toBeGreaterThan(20);
    const inPx = measures.filter((one) => /\d(\.\d+)?px/.test(one) && !/ (min-)?width: 1(px|00%)$/.test(one));
    // The side column is never narrower than in the mockup. The circle, the arrow and the space of a button do not grow, its word does.
    // The large button on a phone is the one exception, see the next test.
    expect(inPx).toEqual([".d-row --a: max(calc(104em / 14), 9.88ch + 16px)", ".d-do svg width: 14px", ".d-big .d-do svg width: 16px", ".d-fold .d-do grid-template-columns: 14px auto", ".d-big .d-do min-width: 136px", ".d-page grid-template-columns: minmax(0, 1fr) clamp(288px, 288em / 14, 36%)", ".d-row:not(.d-far) --a: max(calc(112em / 14), 10.2ch + 20px)"]);
  });

  it("lets the large button on a phone grow with its word only, or larger text would cut the role beside it", () => {
    const least = (kind: string, place: Place) => taken(element(row(kind), ".d-do"), "min-width", place);
    for (const kind of ["d-big", "d-big d-long"]) {
      for (const place of PHONES.slice(0, 3)) expect([least(kind, place), least(`${kind} d-undo`, place)], `${kind} at ${place.window} px`).toEqual(["136px", "0"]);
      for (const place of [PHONES[3], PHONES[4], ...WIDE.slice(1)]) expect(least(kind, place), `${kind} at ${place.window} px`).toBe("calc(136em / 14)");
    }
  });

  it("never breaks a clock", () => {
    for (const place of [...PHONES, ...WIDE]) for (const clock of ["d-when", "d-clock"]) {
      expect(taken(element(`<div class="d-page"><li class="d-iv"><span class="${clock}"></span></li></div>`, `.${clock}`), "white-space", place)).toBe("nowrap");
    }
    expect(taken(element(row("d-far").replace("d-key", "d-when"), ".d-when"), "white-space", WIDE[2])).toBe("nowrap");
  });

  it("begins a finished row at its top at every width, and leaves Undo of a large one in the lower line on a phone", () => {
    for (const place of [...PHONES, ...WIDE]) for (const kind of KINDS.filter((one) => !one.includes("d-big"))) {
      expect(taken(element(row(`${kind} d-undo`), ".d-row"), "align-content", place), `${kind} at ${place.window} px`).toBe("start");
    }
    const large = (place: Place) => { const li = element(row("d-big d-undo"), ".d-row"); return [taken(li, "align-content", place), taken(document.querySelector(".d-act") as Element, "align-self", place)]; };
    expect(large(PHONES[1])).toEqual(["stretch", "end"]);
    expect(large(WIDE[3])).toEqual(["center", "center"]); // in the middle, as the button
  });

  it("gives the button of a line one width for both of its words", () => {
    // Below the word on it stands "Show" once more, out of sight and without a height, in the same column.
    for (const place of [...PHONES, ...WIDE]) {
      const button = element(line, ".d-do");
      expect(["display", "grid-template-columns"].map((property) => taken(button, property, place))).toEqual(["inline-grid", "14px auto"]);
      expect(["content", "grid-column", "height", "visibility"].map((property) => taken(button, property, place, "::after"))).toEqual(['"Show"', "2", "0", "hidden"]);
    }
    expect(readFileSync("src/features/dashboard/lists.tsx", "utf8")).toContain('isOpen ? "Hide" : "Show"');
  });

  it("has colours of the system for the bars, and for the chosen view those of app.css, where the system puts its own over ours", () => {
    expect([said(".d-bar", FORCED), said(".d-bar i", FORCED)]).toEqual([expect.stringMatching(/forced-color-adjust: none.*background: GrayText/), expect.stringContaining("background: CanvasText")]);
    const app = readFileSync("src/styles/app.css", "utf8").split("@media (forced-colors: active) {")[1];
    for (const [here, there] of [[".d-pick label:has(:checked)", ".rating-dot.on {"], [".d-pick label:has(:checked):has(:focus-visible)", ".rating-dot.on:focus-visible {"]]) {
      const words = said(here, FORCED).trim();
      expect(words, here).toContain("Highlight");
      expect(app.split(there)[1].split("}")[0], here).toContain(words);
    }
    expect(rules.filter(({ selectors }) => /\.d-(bar|pick)/.test(selectors.join())).at(-1)?.queries, "nothing below them says something else").toEqual([FORCED]);
  });

  it("lets the headings of the stages break, so that larger text on a phone makes the page no wider than the window", () => {
    const head = `<div class="d-foot"><section class="d-group"><ol class="d-stages"><li class="d-stages-head"><span class="d-name"></span><span class="d-now"></span><span class="d-bar"></span><span class="d-got"></span></li></ol></section></div>`;
    for (const place of [...PHONES, ...WIDE]) for (const name of [".d-now", ".d-got"]) expect(taken(element(head, name), "white-space", place) ?? "normal", `${name} at ${place.window} px`).toBe("normal");
    expect(said(".d-foot")).toContain("overflow-wrap: anywhere");
  });

  it("lets the button of a row break between its words on a phone and grow with them, for the same reason", () => {
    // "Mark applied" stands beside "3 days ago", which stays in one line. At 200 percent both need more than a small phone has.
    const looks = (kind: string, place: Place) => ["flex", "white-space", "height", "min-height"].map((property) => taken(element(row(kind), ".d-do"), property, place));
    const breaks = ["0 1 auto", "normal", "auto", "44px"], whole = ["none", "nowrap", "44px", undefined];
    for (const kind of KINDS) for (const state of ["", " d-undo"]) {
      // Beside these two stands nothing that has to stay in one line, and "Contacted" would break in its middle.
      for (const place of PHONES) expect(looks(kind + state, place), `${kind}${state} at ${place.window} px`).toEqual(/d-big|d-person/.test(kind) ? whole : breaks);
      for (const place of WIDE) expect(looks(kind + state, place).slice(0, 2), `${kind}${state} at ${place.window} px`).toEqual(["none", "nowrap"]);
    }
    expect(taken(element(row(""), ".d-do"), "text-align", PHONES[0])).toBe("left"); // both lines begin beside the circle
    for (const place of PHONES) expect(["flex", "white-space"].map((property) => taken(element(line, ".d-do"), property, place)), `a line at ${place.window} px`).toEqual(["none", "nowrap"]);
  });

  // A phone that makes the letters larger lets em stand and makes ch grow with them. The rows change by both.
  it("gives a row with larger text the look that it has with less room, and at the usual size none but its own, in any font", () => {
    const looks = (place: Place) => ["", "d-first", "d-by-day", "d-far", "d-person d-no-key"].map((kind) => {
      const li = element(row(kind), ".d-row"), side = document.querySelector(".d-act") as Element, button = document.querySelector(".d-do") as Element;
      return [taken(li, "grid-template-columns", place), taken(document.querySelector(".d-key") as Element, "grid-column", place), taken(side, "grid-row", place), taken(button, "margin-block", place)].join("; ");
    });
    const [phone, narrow, tablet, wide] = [500, 600, 700, 900].map((list) => looks({ window: 1000, list }));
    expect(new Set([phone, narrow, tablet, wide].map(String)).size).toBe(4);
    for (const zero of ZEROS) for (const [list, look] of [[539.5, narrow], [600, narrow], [679.5, tablet], [700, tablet], [815.5, wide], [900, wide]] as const) expect(looks({ window: 1000, list, zero }), `${list} px, "0" ${zero} px`).toEqual(look);
    // Windows of 600, 720, 768 and 1024 px. In the first three the list is that of a phone from 130 percent on, or has a wider button.
    for (const text of LARGER) for (const window of [600, 768]) expect(looks({ window: 1000, list: window === 600 ? 568 : 588, text }), `${window} px, letters ${text} times as large`).toEqual(phone);
    expect(LARGER.map((text) => looks({ window: 1024, list: 824, text }))).toEqual([narrow, narrow, phone]);
    // Wider ones, of 1180 and 1300 px, keep the label beside the task and have the role below the company.
    for (const [text, list] of [[1.3, 900], [1.5, 1040]]) expect(looks({ window: 1300, list, text }), `${list} px, letters ${text} times as large`).toEqual(tablet);
    // On a phone too the button reaches into the space of its row only where the row has columns.
    for (const text of [1, ...LARGER]) for (let list = 288; list <= 688; list += 5) {
      const place = { window: list + 32, list, text }, [columns, , , reach] = looks(place)[0].split("; ");
      expect(reach !== "", `${list} px, letters ${text} times as large`).toBe(columns !== phone[0].split("; ")[0]);
    }
  });

  it("gives the button of a row a column that holds its word in one line at any size of the text", () => {
    const column = (name: string, place: Place, kind = "") => px(taken(element(row(kind), ".d-row"), name, place)!, place);
    // "Mark applied" has 20 px before it for the circle and a gap. A Mac needs 83.5 px for the words, and the widest font 90: with that
    // one they fit from a window of 572 to one of 720 px. In a wider one the button never breaks, and reaches past its column.
    for (const [zero, word] of [[ZERO, 83.5], [8.9, 90]]) for (const text of [1, 1.15, ...LARGER]) for (const wide of [...PHONES.slice(3), ...WIDE.slice(1)]) {
      const place = { ...wide, text, zero }, at = `${place.window} px, "0" ${zero} px, letters ${text} times as large`;
      // In the look of a phone the column takes what the button needs.
      if (taken(element(row(""), ".d-row"), "grid-template-columns", place)?.startsWith("auto")) continue;
      if (word < 90 || place.window <= 720) expect(column("--a", place), at).toBeGreaterThanOrEqual(word * text + 20);
      expect(column("--w", place), at).toBeGreaterThanOrEqual(74 * text); // "13 days late"
      expect(column("--w", place, "d-far"), at).toBeGreaterThanOrEqual(130 * text);
    }
    // At the usual size it stands where the mockup has it, in any font.
    for (const zero of ZEROS) for (const place of WIDE.slice(1)) expect([column("--a", { ...place, zero }), column("--w", { ...place, zero })]).toEqual([104, place.list < 940 ? 76 : 136]);
    expect(ZEROS).toContain(ZERO);
  });

  it("gives a time in the short list of interviews a column that holds it at any size of the text, so that it ends before the company", () => {
    const iv = `<div class="d-page"><ul class="d-rows"><li class="d-iv"></li></ul></div>`;
    const column = (place: Place) => px(cut(taken(element(iv, ".d-iv"), "grid-template-columns", place)!, / /)[0], place);
    // "14:00" is 38.7 px wide on a Mac.
    for (const text of [1, 1.15, ...LARGER]) for (const place of PHONES) expect(column({ ...place, text }), `letters ${text} times as large`).toBeGreaterThanOrEqual(38.7 * text);
    for (const zero of ZEROS) expect(column({ ...PHONES[0], zero })).toBe(40);
  });

  it("makes no more room for a button where there is none, or a short one, so that no role is cut for it", () => {
    // Interviews have none. The rows of Easy to forget have none or "Done". A line that opens says "Show" and "Hide" in the column of its rows.
    const none = (html: string) => html.replace(/<button.*<\/button>/, ""), fold = (list: string) => line.replace('"d-fold"', `"d-fold" data-fold="${list}"`), quiet = row("d-far d-quiet");
    const page = readFileSync("src/features/dashboard/DashboardPage.tsx", "utf8"), amongTasks = [...page.matchAll(/<Fold list="(\w+)"/g)].map((m) => m[1]);
    expect(amongTasks.length).toBeGreaterThan(0);
    const kept = [none(row("d-far")), none(quiet), quiet, row("d-far d-quiet d-undo"), fold("waits"), fold("limits:x")], wider = [row(""), none(row("")), row("d-undo"), ...amongTasks.map(fold)];
    for (const zero of ZEROS) for (const place of [...PHONES.slice(3), ...WIDE.slice(1)].map((one) => ({ ...one, zero }))) {
      const columns = [kept, wider].map((all) => [...new Set(all.map((html) => px(taken(element(html, ".d-row, .d-fold"), "--a", place)!, place)))]);
      expect(columns, `${place.window} px, "0" ${zero} px`).toEqual([[104], [place.window <= 720 ? 112 : 104]]);
    }
  });

  it("shows the days of a person whole, and a long company with dots", () => {
    expect(said(".d-row.d-person .d-org", NARROW)).toMatch(/margin-right: -(0\.\d+em); padding-right: \1/);
    expect(said(".d-row.d-person .d-org", NARROW)).toContain("-webkit-line-clamp: 3");
    for (const part of ["max-width: 100%", "white-space: nowrap", "text-overflow: ellipsis"]) expect(said(".d-person .d-co", NARROW)).toContain(part);
  });

  it("keeps the small measures", () => {
    // The label that only a screen reader gets is read as words, as with .sr of app.css.
    expect(said(".d-row:not(.d-first) .d-key")).toContain("white-space: nowrap");
    const starts = element(`<div class="d-page"><ul class="d-starts"><li><span></span><button></button></li><li><span></span></li></ul></div>`, "li");
    expect([taken(starts, "padding-block", WIDE[3]), taken(starts.nextElementSibling as Element, "padding-block", WIDE[3])]).toEqual(["2px", undefined]);
    const pad = (html: string, selector: string, place: Place) => taken(element(html, selector), "--row-pad", place) ?? taken(document.querySelector(".d-page") as Element, "--row-pad", place);
    expect([PHONES[3], PHONES[4], WIDE[1]].map((place) => [pad(row(""), ".d-row", place), pad(line, ".d-fold", place)])).toEqual([["9px", "12px"], ["9px", "12px"], ["9px", "9px"]]);
  });

  it("keeps a button of 44 px inside its row where a row has columns and less space above and below, also below a label", () => {
    // What the button takes up is lower than itself by the space that its row has above and below, and the row makes room for that.
    // So it begins and ends with its row, whatever stands above it there. Its word stays level with the task.
    const looks = (place: Place, html = row("")) => {
      const li = element(html, "li:last-child"), side = document.querySelector(".d-act") as Element, button = document.querySelector(".d-do") as Element;
      return [taken(li, "padding", place), taken(side, "height", place), taken(side, "min-height", place), taken(button, "margin-block", place), taken(button, "padding-bottom", place)];
    };
    const inside = ["var(--row-pad) 0", "auto", "1lh", "calc(-1 * var(--row-pad))", "max(0px, 44px - 2 * var(--row-pad) - 1lh)"];
    for (const place of [PHONES[3], PHONES[4]]) for (const kind of KINDS.filter((one) => !one.includes("d-big"))) {
      expect([looks(place, row(kind)), looks(place, row(`${kind} d-undo`))], `${kind} at ${place.window} px`).toEqual([inside, inside]);
    }
    for (const other of [looks(PHONES[2]), looks(WIDE[1]), looks(PHONES[4], row("d-big")), looks(PHONES[4], line)]) expect(other[3]).toBeUndefined();
  });

  it("puts one below the other what no longer fits side by side on a phone with larger text", () => {
    // Text of 200 percent on a window of 320 px: the list is as wide as 144 px are at the usual size.
    const place: Place = { window: 320, list: 144 }, phone = PHONES[0];
    const act = (kind: string, at: Place) => ["grid-column", "grid-row"].map((property) => taken(element(row(kind), ".d-act"), property, at));
    for (const kind of KINDS.filter((one) => !one.includes("d-big"))) expect([act(kind, place)[0], act(`${kind} d-undo`, place)[0]], kind).toEqual(["1 / -1", "1 / -1"]);
    expect([act("d-big", place), act("d-big d-undo", place)]).toEqual([["1 / -1", "3"], ["1 / -1", "2"]]);
    expect([act("", phone)[0], act("d-big", phone)[0], act("d-undo", phone)[0]]).toEqual(["-2 / -1", "-2 / -1", "-2 / -1"]);
    expect(taken(element(line, ".d-act"), "grid-column", place)).toBe("1 / -1");
  });

  it("can end the words of a finished row with dots at every width, and leaves them room on a phone, where they stand beside Undo", () => {
    const cut = ["display: -webkit-box", "-webkit-box-orient: vertical", "overflow: hidden"];
    for (const line of cut) expect(said(".d-undo .d-what")).toContain(line);
    // Row.tsx says after how many lines, so none stands here, and nothing takes the box away that the dots need.
    const words = rules.filter(({ selectors }) => selectors.some((one) => /\.d-undo\S* \.d-what$/.test(one))).map(({ body }) => body).join(" ");
    expect(words).not.toMatch(/-webkit-line-clamp|display: (?!-webkit-box)/);
    expect([said(".d-big .d-what", NARROW), said(".d-undo.d-big .d-what", NARROW)]).toEqual([expect.stringContaining("display: block"), expect.stringContaining("display: -webkit-box")]);
    for (const line of ["font-size: var(--fs-body)", "line-height: 20px"]) expect(said(".d-undo.d-big .d-what", NARROW)).toContain(line);
    expect(said(".d-undo.d-big .d-do", NARROW)).toContain("min-width: 0");
  });

  it("lets what glides lie above the rest, and leaves it to useGlide.ts to hold a page still that is scrolled down", () => {
    const html = `<div class="d-page"><div class="d-list"><ul class="d-rows"><li class="d-empty"></li><li class="d-more-row"></li><li class="d-day"></li><li class="d-row"></li><li class="d-fold"></li><li class="d-iv"></li></ul><div class="d-group-head"></div><ul class="d-facts"><li></li></ul><ul class="d-starts"><li></li></ul></div></div><div class="d-foot"></div>`;
    element(html, "li"); const all = [...document.querySelectorAll(PARTS)]; expect(all).toHaveLength(12);
    // Without a position a z-index says nothing, and what stands later on the page would lie above.
    for (const place of [...PHONES, ...WIDE]) for (const el of all) expect(taken(el, "position", place), `${el.className || el.parentElement?.className} at ${place.window} px`).toBe("relative");
    for (const name of [".d-page", ".d-foot"]) expect(said(name)).toContain("overflow-anchor: none");
  });

  it("moves nothing when the system asks for it", () => {
    const moving = rules.filter(({ body }) => /(^|[\s;])(transition|animation)(-[a-z]+)?:(?!\s*none)/.test(body)).flatMap(({ selectors }) => selectors);
    expect(moving.length).toBeGreaterThan(0);
    for (const selector of moving) expect(said(selector, STILL), selector).toContain("transition: none");
  });
});
