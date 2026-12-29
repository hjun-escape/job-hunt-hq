import { describe, it, expect } from "vitest";
import { adoptDocument, adoptRows, forgetRows, rowKeys, sendRows, withKeys } from "../../src/store/rowKeys";

const row = (name: string, ...cells: string[]) => ({ name, ...Object.fromEntries(cells.map((cell, i) => [`c${i}`, cell])) });
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** For each row of `now`, the index in `before` of the row it is, or null for a new one. */
function adopted(before: unknown[], now: unknown[]) {
  adoptRows(before, now);
  const keys = rowKeys(before);
  return rowKeys(now).map((key) => { const at = keys.indexOf(key); return at < 0 ? null : at; });
}

describe("row keys", () => {
  it("stay with a list, differ between its rows, and are nowhere to be seen in it", () => {
    const list = Object.freeze([row("a"), row("a"), "text", 1, null, null]);
    expect(rowKeys(list)).toBe(rowKeys(list));
    expect(new Set(rowKeys(list)).size).toBe(6);
    const changed = withKeys([row("b"), ...list.slice(1)], rowKeys(list));
    expect(rowKeys(changed)).toEqual(rowKeys(list));
    expect(changed).toEqual([{ name: "b" }, { name: "a" }, "text", 1, null, null]);
  });
});

describe("adoptRows", () => {
  const [a, b, c] = [row("a", "1", "2"), row("b", "3", "4"), row("c", "5", "6")];
  const empty = row("");
  it.each<[string, unknown[], unknown[], (number | null)[]]>([
    ["nothing changed", [a, b], [a, b], [0, 1]],
    ["a row was added above", [a, b], [c, a, b], [null, 0, 1]],
    ["rows changed places", [a, b, c], [c, a, b], [2, 0, 1]],
    ["storage returns the cells in another order, or leaves out empty ones", [{ x: "1", y: "2", z: "" }], [{ y: "2", x: "1" }], [0]],
    ["the first of two alike was filled in", [empty, empty], [row("a"), empty], [null, 1]],
    ["the second of two alike was filled in", [empty, empty], [empty, row("a")], [0, null]],
    ["one of two alike was removed", [a, empty, empty], [empty, a], [1, 0]],
    ["there is one more of two alike", [a, a], [a, a, a], [0, 1, null]],
    ["one cell of a row changed", [a, b], [row("a", "1", "x"), b], [null, 1]],
    ["the only filled cell changed", [row("a")], [row("b")], [null]],
    ["a cell was filled in", [row("a")], [row("a", "1")], [null]],
    ["some entries are no rows", ["text", 1, null, a, null, "text"], [null, a, "text", 1, "1"], [2, 3, 0, 1, null]],
  ])("knows only a row whose filled cells are the same when %s", (_name, before, now, expected) => {
    expect(adopted(copy(before), copy(now))).toEqual(expected);
  });

  it("changes nothing in a list that has its keys", () => {
    const before = copy([a, b]);
    const swapped = withKeys(copy([a, b]), [...rowKeys(before)].reverse());
    expect(adopted(before, swapped)).toEqual([1, 0]);
  });
});

describe("a document from storage", () => {
  const list = (doc: { rows: object[] }) => rowKeys(doc.rows);
  it("has the rows of a save of this page that storage already shows, and the ones before it when it fails", () => {
    const stored = { rows: [row(""), row(""), row("")] };
    const made = { rows: withKeys(stored.rows.slice(1), rowKeys(stored.rows).slice(1)) };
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

  it("has the rows of each of several quick saves of this page, which storage shows one by one", () => {
    let shown = { rows: [row("a"), row("")] };
    const its = list(shown);
    const saves = ["1", "2", "3", "4"].map((cell) => {
      const made = { rows: withKeys([row("a", cell), row("")], its) };
      const sent = copy(made);
      sendRows(shown, made, sent);
      shown = sent;
      return copy(sent);
    });
    for (const save of saves) {
      adoptDocument(shown, save);
      expect(list(save)).toEqual(its);
      shown = save;
    }
  });

  it("is not taken for an older save of this page that storage has shown long ago", () => {
    let shown = { rows: [row("x")] };
    const save = (rows: object[], its: readonly number[]) => {
      const made = { rows: withKeys(rows as typeof shown.rows, its) };
      const sent = copy(made);
      sendRows(shown, made, sent);
      const back = copy(sent);
      adoptDocument(shown, back);
      shown = back;
    };
    const [first] = list(shown);
    const second = first + 1000;
    save([row("y")], [first]);
    save([row("y"), row("x")], [first, second]);
    const elsewhere = { rows: [row("x")] };
    adoptDocument(shown, elsewhere);
    expect(list(elsewhere)).toEqual([second]);
  });

  /** Saves that this page has sent one after another, each with something else in the first row. */
  const quickSaves = (cells: string[]) => {
    const start = { rows: [row("a"), row("")] }, its = list(start);
    let replaced = start;
    const saves = cells.map((cell) => {
      const made = { rows: withKeys([row("a", cell), row("")], its) }, sent = copy(made);
      sendRows(replaced, made, sent);
      replaced = sent;
      return copy(sent);
    });
    return { start, its, saves };
  };

  it("has the same rows in news that is behind what a reading gave", () => {
    const { start, its, saves } = quickSaves(["11", "12", "13"]), [first, second, third] = saves;
    adoptDocument(start, third, "read"); // the storage itself has them all by then
    expect(list(third)).toEqual(its);
    let shown = third;
    for (const late of [copy(first), copy(second), copy(third)]) {
      adoptDocument(shown, late);
      expect(list(late)).toEqual(its);
      shown = late;
    }
  });

  it("is not taken for one that was sent before the page went", () => {
    const { start, its, saves } = quickSaves(["21", "22"]);
    const again = copy(saves[0]);
    adoptDocument(start, again);
    expect(list(again)).toEqual(its);
    forgetRows();
    const later = copy(saves[1]);
    adoptDocument(null, later);
    expect(list(later).filter((key) => its.includes(key))).toEqual([]);
  });

  it("may hold anything else besides rows", () => {
    const doc = { name: "x", none: null, ids: ["a", "b"], numbers: [1, null], rows: [row("a")] };
    adoptDocument(null, doc);
    const again = copy(doc);
    adoptDocument(doc, again);
    expect(rowKeys(again.ids)).toEqual(rowKeys(doc.ids));
    adoptDocument({ rows: "text", ids: null }, copy(doc));
    sendRows(null, doc, copy(doc));
    expect(doc).toEqual({ name: "x", none: null, ids: ["a", "b"], numbers: [1, null], rows: [row("a")] });
  });
});
