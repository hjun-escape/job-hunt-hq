import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

const css = readFileSync("src/styles/app.css", "utf8");
/** What the rule with exactly this selector says, one that holds at every width. */
const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("}")[0] ?? "";
/** What it says for a phone, on top of that. */
const phone = (selector: string) => css.slice(css.lastIndexOf("@media (max-width: 720px)")).split(`\n  ${selector} {`)[1]?.split("}")[0] ?? "";
/** The number of pixels that this pattern finds in a rule. */
const px = (body: string, pattern: string) => Number(new RegExp(`(?:^|[ ;])${pattern}px`).exec(body)?.[1]);

// A note appears and goes as a box is left, so between pressing the mouse button on something below it and
// letting go. If it took any room, the click would then miss.
describe("a note under a field", () => {
  const gap = px(rule(".field"), "gap: (\\d+)");
  const margin = px(rule(".field"), "margin-bottom: (\\d+)");
  const note = rule(".field-note");
  const [line, up] = [px(note, "line-height: (\\d+)"), px(note, "margin: -(\\d+)")];

  it("takes no room", () => {
    expect(gap + px(note, "height: (\\d+)") - up - px(note, "margin: -\\d+px 0 -(\\d+)")).toBe(0);
    expect(px(note, "height: (\\d+)")).toBe(line);
    expect(note).toContain("white-space: nowrap");
  });

  describe("in the last row of a section", () => {
    const [row, long] = [rule(".last-row"), rule(".last-row .field-note")];

    it("has two whole lines at every width, and takes no room either", () => {
      expect(px(long, "height: (\\d+)")).toBe(2 * line);
      expect(gap + 2 * line - px(long, "margin: -(\\d+)") - px(long, "margin: -\\d+px 0 -(\\d+)")).toBe(0);
      expect(px(long, "margin: -(\\d+)")).toBe(up); // beside a note of one line, it begins at the same height
      expect(long).toContain("white-space: normal");
      expect(long).not.toContain("line-height"); // a line of 14 px cuts the feet of 13 px letters
    });

    it("ends before the edge of the section, and on a phone before the next field", () => {
      const reach = gap - up + 2 * line; // from the lower edge of the box
      expect(reach).toBeLessThanOrEqual(margin + px(row, "padding-bottom: (\\d+)") + px(rule(".section"), "padding: (\\d+)"));
      expect(reach).toBeLessThanOrEqual(margin + px(row, "row-gap: (\\d+)"));
      expect(css.indexOf("\n.last-row {")).toBeGreaterThan(css.indexOf("\n.grid-3 {")); // whose gap it changes
    });

    it("leaves the first letter of a line whole, such as a j, whose foot reaches to the left", () => {
      const aside = px(long, "padding-left: (\\d+)");
      expect(aside).toBeGreaterThan(0);
      expect(px(long, "margin: -\\d+px 0 -\\d+px -(\\d+)")).toBe(aside); // and the text stands under the box as before
    });

    it("shows that there is more where two lines are not enough, also of a text without a space", () => {
      for (const one of ["display: -webkit-box", "-webkit-box-orient: vertical", "-webkit-line-clamp: 2", "overflow-wrap: anywhere"]) expect(long).toContain(one);
      expect(note).toContain("overflow: hidden");
    });
  });

  it("is as wide as the date and the tick box together, and stands where it would in its field", () => {
    expect(rule(".step-due")).toContain("position: relative");
    const beside = rule(".step-due .field-note");
    expect(beside).toContain("position: absolute");
    expect(beside).toContain("left: 0");
    expect(beside).not.toContain("width"); // the one of every note: that of what it is placed in
    expect(note).toContain("min-width: 100%");
    expect(px(beside, "top: calc\\(100% - (\\d+)")).toBe(margin - gap);
    // The date stands at the lower edge, whatever is taller, and no word beside it hangs down into the note.
    for (const one of ["align-items: end", "align-self: start"]) expect(rule(".step-due")).toContain(one);
    expect(px(rule(".step-due label.row"), "margin-bottom: (\\d+)")).toBe(margin);
  });
});

describe("a tick box", () => {
  it("stands beside its words, however many there are, and so does a radio button", () => {
    // Both, because the words of either stay on its line, and a button as wide as the label would press them together.
    expect(rule('input[type="radio"], input[type="checkbox"]')).toContain("width: auto;");
    expect(rule("label.row")).toContain("flex-wrap: nowrap");
  });

  it("is easy to hit with a thumb, also by its words, and so is the one beside the due date", () => {
    for (const label of ["label.row", ".step-due label.row"]) expect(px(phone(label), "min-height: (\\d+)"), label).toBeGreaterThanOrEqual(44);
    // Its words stand in the middle of the 44 px, 12 above the edge, and so does "4 shown" beside it in the same row. Beside a box
    // alone it needs no such room, and would stand too high.
    expect(rule(".row")).toContain("align-items: center");
    for (const page of ["applications/ApplicationsPage", "contacts/ContactsPage"]) {
      expect(readFileSync(`src/features/${page}.tsx`, "utf8")).toMatch(/<div className="row">\s*<label className="row"><input type="checkbox"[^\n]*<\/label>\s*<Shown /);
    }
    expect(readFileSync("src/ui/Shown.tsx", "utf8")).toMatch(/=> <span className="muted shown">/);
    expect(css).not.toMatch(/\.toolbar > \.muted\s*[,{]|\.shown \{[^}]*(padding|margin)/);
  });

  it("alone in a cell of a table takes a press anywhere in that cell, and stands in the middle under its heading", () => {
    expect(rule(".tick-cell")).toContain("position: relative");
    for (const one of ["position: absolute", "inset: 0", "display: flex", "justify-content: center"]) expect(rule(".tick-cell label")).toContain(one);
    // The label fills the cell without the line under it, which is 1 px.
    expect(px(phone(".tick-cell"), "height: (\\d+)")).toBeGreaterThanOrEqual(45);
  });
});
