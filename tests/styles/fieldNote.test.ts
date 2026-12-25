import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

// A note appears and goes as a box is left, so between pressing the mouse button on something below it and
// letting go. If it took any room, the click would then miss.
it("a note under a field takes no room", () => {
  const css = readFileSync("src/styles/app.css", "utf8");
  const rule = (selector: string) => css.split(`\n${selector} {`)[1].split("}")[0];
  const gap = Number(/gap: (\d+)px/.exec(rule(".field"))![1]);
  const [, height] = /height: (\d+)px/.exec(rule(".field-note"))!;
  const [, top, bottom] = /margin: -(\d+)px 0 -(\d+)px/.exec(rule(".field-note"))!;
  expect(gap + Number(height) - Number(top) - Number(bottom)).toBe(0);
  expect(rule(".field-note")).toContain("white-space: nowrap");
});
