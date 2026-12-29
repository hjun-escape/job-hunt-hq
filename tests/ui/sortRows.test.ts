import { describe, it, expect, vi } from "vitest";
import { sortRows, type Column } from "../../src/ui/sortRows";

interface Row { id: string; n: number | null; s: string }
const rows: Row[] = [
  { id: "a", n: 3, s: "banana" },
  { id: "b", n: null, s: "apple" },
  { id: "c", n: 1, s: "" },
];
const byN: Column<Row> = { key: "n", header: "N", render: (r) => r.n, sortValue: (r) => r.n };
const byS: Column<Row> = { key: "s", header: "S", render: (r) => r.s, sortValue: (r) => r.s };

describe("sortRows", () => {
  it("sorts numbers with nulls last in both directions", () => {
    expect(sortRows(rows, byN, "asc").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sortRows(rows, byN, "desc").map((r) => r.id)).toEqual(["a", "c", "b"]);
  });
  it("sorts strings with empty last", () => {
    expect(sortRows(rows, byS, "asc").map((r) => r.id)).toEqual(["b", "a", "c"]);
  });
  it("asks once for each row for what it is sorted by", () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `r${i}`, n: i % 9 === 0 ? null : (i * 7919) % 41, s: "" }));
    for (const dir of ["asc", "desc"] as const) {
      const sortValue = vi.fn((r: Row) => r.n);
      const sorted = sortRows(many, { ...byN, sortValue }, dir);
      expect(sortValue).toHaveBeenCalledTimes(300);
      expect(new Set(sortValue.mock.calls.map(([row]) => row)).size).toBe(300);
      // The rows themselves, those of one value as they came in, and the empty ones last.
      const at = new Map(many.map((row, i) => [row, i]));
      expect(sorted.every((row) => at.has(row)) && new Set(sorted).size === 300).toBe(true);
      sorted.slice(1).forEach((row, i) => {
        const before = sorted[i], up = dir === "asc" ? 1 : -1;
        const step = before.n === null ? (row.n === null ? 0 : -1) : row.n === null ? 1 : (row.n - before.n) * up;
        expect(step > 0 || (step === 0 && at.get(row)! > at.get(before)!)).toBe(true);
      });
    }
  });
  it("changes neither the list it is given nor the order of equal rows, and keeps empty ones as they came in", () => {
    const given = Object.freeze([{ id: "e1", n: null, s: "" }, { id: "b", n: 2, s: "" }, { id: "e2", n: null, s: "" }, { id: "a", n: 2, s: "" }, { id: "c", n: 1, s: "" }]) as Row[];
    expect(sortRows(given, byN, "asc").map((r) => r.id)).toEqual(["c", "b", "a", "e1", "e2"]);
    expect(sortRows(given, byN, "desc").map((r) => r.id)).toEqual(["b", "a", "c", "e1", "e2"]);
    expect(sortRows([], byN, "asc")).toEqual([]);
  });
  it("returns the input order without a sortable column", () => {
    expect(sortRows(rows, undefined, "asc")).toBe(rows);
  });
});
