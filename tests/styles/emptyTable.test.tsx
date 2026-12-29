import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Table } from "../../src/ui/Table";

const css = readFileSync("src/styles/app.css", "utf8");
/** What the rule with exactly this selector says, one that holds at every width. */
const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("}")[0] ?? "";

// The table is wider than a phone and is scrolled sideways inside its frame. A sentence as wide as the table would be cut there.
it("the sentence of an empty table is as wide as the frame, begins at its left edge, and stays there", () => {
  render(<Table rows={[]} columns={[]} />);
  expect(screen.getByText("Nothing here yet.").matches(".table-wrap .table-empty")).toBe(true);
  const edge = Number(/padding: \d+px (\d+)px/.exec(rule(".table th, .table td"))?.[1]);
  expect(edge).toBeGreaterThan(0);
  expect(rule(".table-wrap:has(.table-empty)")).toContain("container-type: inline-size;");
  expect(rule(".table-wrap")).toContain("overflow-x: auto;");
  expect(rule(".table-wrap")).not.toContain("container"); // with rows the page would lose the place it is scrolled to
  for (const say of ["position: sticky;", `left: ${edge}px;`, `width: calc(100cqw - ${2 * edge}px);`, "text-align: left;", "overflow-wrap: anywhere;"]) expect(rule(".table-empty")).toContain(say);
});
