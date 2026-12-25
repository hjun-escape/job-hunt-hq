import { describe, it, expect } from "vitest";
import { adoptDocument, adoptRows, rowKey, sendRows, stillRow } from "../../src/store/rowKeys";

const row = (name: string, ...cells: string[]) => ({ name, ...Object.fromEntries(cells.map((cell, i) => [`c${i}`, cell])) });
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** For each row of `now`, the index in `before` of the row it is, or null for a new one. */
function adopted(before: object[], now: object[]) {
  adoptRows(before, now);
  const keys = before.map(rowKey);
  return now.map((one) => { const at = keys.indexOf(rowKey(one)); return at < 0 ? null : at; });
}

describe("row keys", () => {
  it("stay with a row object, differ between rows, and are nowhere to be seen in it", () => {
    const [a, b] = [Object.freeze(row("a")), row("a")];
    expect(rowKey(a)).toBe(rowKey(a));
    expect(rowKey(a)).not.toBe(rowKey(b));
    expect(rowKey(stillRow(b, { ...b, name: "c" }))).toBe(rowKey(b));
    expect(b).toEqual({ name: "a" });
  });
});

describe("adoptRows", () => {
  const [a, b, c] = [row("a", "1", "2"), row("b", "3", "4"), row("c", "5", "6")];
  const empty = row("");
  it.each<[string, object[], object[], (number | null)[]]>([
    ["nothing changed", [a, b], [a, b], [0, 1]],
    ["a row was added above", [a, b], [c, a, b], [null, 0, 1]],
    ["rows changed places", [a, b, c], [c, a, b], [2, 0, 1]],
    ["storage returns the cells in another order, or leaves out empty ones", [{ x: "1", y: "2", z: "" }], [{ y: "2", x: "1" }], [0]],
    ["the first of two alike was filled in", [empty, empty], [row("a"), empty], [0, 1]],
    ["the second of two alike was filled in", [empty, empty], [empty, row("a")], [0, 1]],
    ["one of two alike was removed", [a, empty, empty], [empty, a], [1, 0]],
    ["one cell is kept", [a], [row("x", "y", "2")], [0]],
    ["only one cell changed, and there was no other", [row("a")], [row("b")], [0]],
    ["no cell is kept", [a], [b], [null]],
    ["the row has moved as well", [a, b], [b, row("x", "1", "2")], [1, null]],
    ["the row above is gone", [a, b, c], [row("x", "3", "4"), c], [1, 2]],
    ["both rows between the same neighbours changed", [c, a, b], [c, row("a", "x", "2"), row("b", "x", "4")], [0, 1, 2]],
    ["it could be either, and one kept more", [row("a", "1", "2"), row("a", "3", "4")], [row("a", "3", "x")], [1]],
    ["it could be either of several", [row(""), row(""), a], [b, c, row("x", "1", "2")], [0, 1, 2]],
  ])("knows which row is which when %s", (_name, before, now, expected) => {
    expect(adopted(copy(before), copy(now))).toEqual(expected);
  });

  it("never takes a key from a row that has one, and gives no key twice", () => {
    const before = copy([a, b]);
    const moved = stillRow(before[1], copy(a));
    expect(adopted(before, [moved, copy(b)])).toEqual([1, null]);
  });
});

describe("a document from storage", () => {
  const list = (doc: { rows: object[] }) => doc.rows.map(rowKey);
  it("has the rows of a save of this page that storage already shows, and the ones before it when it fails", () => {
    const stored = { rows: [row(""), row(""), row("")] };
    const made = { rows: stored.rows.slice(1) };
    const sent = copy(made);
    sendRows(stored, made, sent);
    expect(list(sent)).toEqual(list(made));
    const early = copy(sent);
    adoptDocument(stored, early);
    expect(list(early)).toEqual(list(made));
    const back = copy(stored);
    adoptDocument(early, back);
    expect(list(back)).toEqual(list(stored));
  });

  it("may hold anything else besides rows", () => {
    const doc = { name: "x", none: null, ids: ["a", "b"], numbers: [1], rows: [row("a")] };
    adoptDocument(null, doc);
    adoptDocument({ rows: "text", ids: null }, copy(doc));
    sendRows(null, doc, copy(doc));
    expect(doc).toEqual({ name: "x", none: null, ids: ["a", "b"], numbers: [1], rows: [row("a")] });
  });
});
