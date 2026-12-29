import { expect, it } from "vitest";
import { rulesOf, weight } from "./rules";

it("reads each rule with what it says and the queries around it, but no step of a movement", () => {
  const css = `a, .b { color: red; } @keyframes turn { from { top: 0; } 50%, to { top: 1px; } }
    @media (min-width: 1px) { @container list (max-width: 2em) { i { margin: 0 1px; --gap: 2px } } b { top: 0; } } u { top: 3px; }`;
  expect(rulesOf(css).map(({ selectors, says, queries }) => [selectors, says, queries])).toEqual([
    [["a", ".b"], [["color", "red"]], []],
    [["i"], [["margin", "0 1px"], ["--gap", "2px"]], ["media (min-width: 1px)", "container list (max-width: 2em)"]],
    [["b"], [["top", "0"]], ["media (min-width: 1px)"]],
    [["u"], [["top", "3px"]], []],
  ]);
});

it("cuts a list of selectors, but not inside brackets, however deep", () => {
  expect(rulesOf(`.a:not(.b, .c:has(d, e), [title="f, g"]), h > i { top: 0; }`)[0].selectors).toEqual([`.a:not(.b, .c:has(d, e), [title="f, g"])`, "h > i"]);
});

it.each([
  ["li", 1], ["#a", 10_000], ["ul > li.a:hover", 202], ['input[type="radio"]', 101], [".a::before", 101], [".a:nth-child(odd)", 200],
  [":where(.a, b:not(.c)) li", 1], [":is(.a, li) :focus-visible", 200], ["li:not(.a, :is(b, .c.d))", 201], [".a .b:has(> input)", 201],
])("weighs %s as a browser does", (selector, expected) => {
  expect(weight(selector)).toBe(expected);
});
