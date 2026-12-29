import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

/** How far two colours such as "#1c1c1a" are apart, from 1 to 21 (WCAG 2). */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("boxes that take no change", () => {
  const css = readFileSync("src/styles/app.css", "utf8");
  const [selectors, body] = /\n(input:disabled[^{]*)\{([^}]*)\}/.exec(css)!.slice(1);
  /** What the rule with exactly this selector says. */
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("}")[0];

  it("look muted by one rule, whether they are switched off or read-only", () => {
    expect(selectors.split(",").map((one) => one.trim()).sort()).toEqual(["input:disabled", "input[readonly]", "select:disabled", "textarea:disabled", "textarea[readonly]"]);
    expect(body).toContain("background-color: var(--surface-2);"); // the short `background` would take the arrow of a drop-down away
  });

  it("keep the text as strong as in any other box, in light and in dark", () => {
    expect(body).toContain("color: var(--text);");
    expect(body).toContain("opacity: 1;"); // browsers pale a select or a box that is switched off
    expect(body).toContain("-webkit-text-fill-color: currentcolor;"); // and Safari does it with this, whatever `color` says
    const themes = readFileSync("src/styles/tokens.css", "utf8").split(/--bg:/).slice(1);
    expect(themes).toHaveLength(3);
    for (const theme of themes) {
      const colour = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(theme)![1];
      expect(contrast(colour("text"), colour("surface-2"))).toBeGreaterThan(12);
    }
  });

  it("keep each part of a date as strong as the box, which Safari would pale by itself", () => {
    // The one for AM and PM has two names: the first is Chrome's, the second Safari's.
    const parts = ["year-field", "month-field", "day-field", "hour-field", "minute-field", "ampm-field", "meridiem-field", "text"].map((part) => `input:disabled::-webkit-datetime-edit-${part}`);
    const said = /\n(input:disabled::-webkit-datetime-edit[^{]*)\{([^}]*)\}/.exec(css)?.slice(1);
    expect(said?.[0].split(",").map((one) => one.trim()).sort()).toEqual(parts.sort());
    for (const one of ["color: var(--text);", "-webkit-text-fill-color: currentcolor;", "opacity: 1;"]) expect(said?.[1]).toContain(one);
  });

  it("mute the whole frame of a tag field, which is what looks like its box", () => {
    expect(rule(".tags")).toContain("background: var(--surface);");
    // Read-only while a tag stands in it that was not added.
    expect(rule(".tags:has(input:disabled), .tags:has(input[readonly])")?.trim()).toBe("background: var(--surface-2);");
  });

  it("do not pale a chip, which can be the only thing that says who interviews", () => {
    expect(rule(".chip-toggle:disabled")).toContain("opacity: 1;");
  });
});
