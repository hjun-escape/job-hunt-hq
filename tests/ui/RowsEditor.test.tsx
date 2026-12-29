import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RowsEditor } from "../../src/ui/RowsEditor";
import { NothingSaved } from "../../src/ui/useSaver";

type Row = { label: string; value: string };

describe("RowsEditor", () => {
  it("adds, edits and removes rows through labelled inputs", () => {
    const onChange = vi.fn();
    const rows: Row[] = [{ label: "CA", value: "" }];
    render(<RowsEditor<Row> label="Phone numbers" rows={rows} columns={[{ key: "label", label: "Label" }, { key: "value", label: "Number" }]} blank={() => ({ label: "", value: "" })} onChange={onChange} addLabel="Add phone" />);
    const number = screen.getByLabelText("Phone numbers 1 Number");
    fireEvent.change(number, { target: { value: "+1 416" } });
    fireEvent.blur(number);
    expect(onChange.mock.lastCall![0](rows)).toEqual([{ label: "CA", value: "+1 416" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add phone" }));
    expect(onChange.mock.lastCall![0](rows)).toEqual([{ label: "CA", value: "" }, { label: "", value: "" }]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Phone numbers 1" }));
    expect(onChange.mock.lastCall![0](rows)).toEqual([]);
  });

  it("applies an edit to the caller's current rows, not the rows it rendered", () => {
    const onChange = vi.fn();
    const rows: Row[] = [{ label: "CA", value: "" }];
    render(<RowsEditor<Row> label="Phone numbers" rows={rows} columns={[{ key: "label", label: "Label" }, { key: "value", label: "Number" }]} blank={() => ({ label: "", value: "" })} onChange={onChange} addLabel="Add phone" />);
    const number = screen.getByLabelText("Phone numbers 1 Number");
    fireEvent.change(number, { target: { value: "+1 416" } });
    fireEvent.blur(number);
    // Take the updater and apply it to a different current state
    const updater = onChange.mock.lastCall![0];
    expect(updater([{ label: "KR", value: "2" }, { label: "CA", value: "" }])).toEqual([{ label: "KR", value: "2" }, { label: "CA", value: "+1 416" }]);
  });

  it("keeps focus on the next field when a committed edit re-renders the rows", async () => {
    const onChange = vi.fn();
    const rows: Row[] = [{ label: "", value: "" }];
    const { rerender } = render(<RowsEditor<Row> label="Phone numbers" rows={rows} columns={[{ key: "label", label: "Label" }, { key: "value", label: "Number" }]} blank={() => ({ label: "", value: "" })} onChange={onChange} addLabel="Add phone" />);
    const label = screen.getByLabelText("Phone numbers 1 Label");
    const number = screen.getByLabelText("Phone numbers 1 Number");
    fireEvent.change(label, { target: { value: "CA" } });
    fireEvent.blur(label);
    number.focus();
    // Simulate the parent re-rendering with the updated rows after the save
    const updatedRows = onChange.mock.lastCall![0](rows);
    expect(updatedRows).toEqual([{ label: "CA", value: "" }]);
    rerender(<RowsEditor<Row> label="Phone numbers" rows={updatedRows} columns={[{ key: "label", label: "Label" }, { key: "value", label: "Number" }]} blank={() => ({ label: "", value: "" })} onChange={onChange} addLabel="Add phone" />);
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText("Phone numbers 1 Number"));
    });
  });

  const columns = [{ key: "label" as const, label: "Label" }, { key: "value" as const, label: "Number" }];
  const editor = (rows: Row[], onChange: (update: (current: Row[]) => Row[]) => Promise<boolean> | void) =>
    <RowsEditor<Row> label="Phone numbers" rows={rows} columns={columns} blank={() => ({ label: "", value: "" })} onChange={onChange} />;
  const number = (n: number) => screen.getByLabelText(`Phone numbers ${n} Number`) as HTMLInputElement;

  it("lets a cell know when its save is still on its way, and when it failed", async () => {
    const finish: ((ok: boolean) => void)[] = [];
    let rows: Row[] = [{ label: "CA", value: "" }];
    const onChange = vi.fn((update: (current: Row[]) => Row[]) => { rows = update(rows); return new Promise<boolean>((resolve) => { finish.push(resolve); }); });
    const { rerender } = render(editor(rows, onChange));
    fireEvent.change(number(1), { target: { value: "1 " } });
    fireEvent.keyDown(number(1), { key: "Enter" });
    fireEvent.change(number(1), { target: { value: "1 2" } });
    fireEvent.change(number(1), { target: { value: "1 " } });
    await act(async () => { rerender(editor(rows, onChange)); finish[0](true); });
    expect(number(1).value).toBe("1 ");
    fireEvent.change(number(1), { target: { value: "1 2" } });
    fireEvent.blur(number(1));
    await act(async () => { finish[1](false); });
    expect(number(1).value).toBe("1 2");
    fireEvent.blur(number(1));
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it("keeps unsaved typing with its own row when another row is removed", () => {
    const onChange = vi.fn();
    const [ca, kr, us]: Row[] = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }, { label: "US", value: "3" }];
    const { rerender } = render(editor([ca, kr, us], onChange));
    fireEvent.change(number(2), { target: { value: "22" } });
    rerender(editor([{ ...kr }, { ...us }], onChange));
    expect([number(1).value, number(2).value]).toEqual(["22", "3"]);
    fireEvent.blur(number(1));
    expect(onChange.mock.lastCall![0]([kr, us])).toEqual([{ label: "KR", value: "22" }, us]);
  });

  // The parent is asked to save, since only its rows of that moment tell whether the row is gone. The
  // update then refuses, which writes nothing and gives the parent the message to show.
  it("does not move unsaved typing of a removed row into the row that takes its place", () => {
    const onChange = vi.fn();
    const kr = { label: "KR", value: "2" };
    const { rerender } = render(editor([{ label: "CA", value: "1" }, { ...kr }], onChange));
    fireEvent.change(number(1), { target: { value: "11" } });
    rerender(editor([kr], onChange));
    expect(number(1).value).toBe("2");
    fireEvent.blur(number(1));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(() => onChange.mock.lastCall![0]([kr])).toThrow(NothingSaved);
  });

  describe("Remove", () => {
    type Update = (current: Row[]) => Row[];
    const GONE = "This row was changed or removed elsewhere, so nothing was removed.";
    const rowsOf = (): Row[] => [{ label: "CA", value: "1" }, { label: "KR", value: "2" }];
    const press = (n: number) => fireEvent.click(screen.getByRole("button", { name: `Remove Phone numbers ${n}` }));
    /** What the page says when this update finds these rows. */
    const says = (update: Update, now: Row[]): string => {
      try { update(now); } catch (e) { expect(e).toBeInstanceOf(NothingSaved); return (e as Error).message; }
      throw new Error("It has changed something.");
    };
    /** Saves that end when the test says so. */
    function slow() {
      const ends: ((as: boolean) => Promise<void>)[] = [];
      const onChange = vi.fn((_: Update) => new Promise<boolean>((done) => { ends.push((as) => act(async () => done(as))); }));
      return { onChange, ends, updates: () => onChange.mock.calls.map(([update]) => update) };
    }

    it("removes the row whose button was pressed, and says so when that row is not there any more", () => {
      const onChange = vi.fn(), rows = rowsOf();
      render(editor(rows, onChange));
      press(1);
      const update = onChange.mock.lastCall![0];
      expect(update([rows[1], rows[0]])).toEqual([rows[1]]);
      expect(says(update, [rows[1]])).toBe(GONE);
    });

    it("takes a second press for the same one until the removal is through, also when the page was left in between", async () => {
      const { onChange, ends } = slow(), rows = rowsOf(), { rerender } = render(editor(rows, onChange));
      press(1); press(1);
      expect(onChange).toHaveBeenCalledTimes(1);
      press(2);
      expect(onChange).toHaveBeenCalledTimes(2);
      rerender(<p />);
      rerender(editor(rows, onChange));
      press(1); press(2);
      expect(onChange).toHaveBeenCalledTimes(2);
      await ends[1](false);
      press(1); press(2);
      expect(onChange).toHaveBeenCalledTimes(3);
    });

    it("says nothing of a row that this page has removed, when late news shows it once more, also after the page was left", async () => {
      const { onChange, ends, updates } = slow(), rows = rowsOf(), { rerender } = render(editor(rows, onChange));
      press(1);
      const left = updates()[0](rows);
      rerender(editor(left, onChange));
      await ends[0](true);
      for (const between of [() => {}, () => rerender(<p />)]) {
        between();
        rerender(editor(rows, onChange));
        press(1);
        expect(says(updates().at(-1)!, left)).toBe("");
        await ends.at(-1)!(false);
        rerender(editor(left, onChange));
      }
      // The other one is not gone by this page's doing.
      press(1);
      expect(says(updates().at(-1)!, [])).toBe(GONE);
    });

    it("says so again of a row whose removal here was refused", async () => {
      const { onChange, ends, updates } = slow(), rows = rowsOf();
      render(editor(rows, onChange));
      press(1);
      await ends[0](false);
      press(1);
      expect(says(updates()[1], [rows[1]])).toBe(GONE);
    });

    it("says nothing of a row whose Add was refused, before and after that, and says so once it was saved", async () => {
      for (const saved of [false, true]) {
        const { onChange, ends, updates } = slow(), rows = rowsOf(), { rerender, unmount } = render(editor(rows, onChange));
        fireEvent.click(screen.getByRole("button", { name: "Add row" }));
        const more = updates()[0](rows); // the page shows it before it has landed
        rerender(editor(more, onChange));
        press(3);
        expect(says(updates()[1], rows)).toBe("");
        await ends[0](saved);
        await ends[1](false);
        press(3);
        expect([saved, says(updates()[2], rows)]).toEqual([saved, saved ? GONE : ""]);
        unmount();
      }
    });

    it("still works after a save that failed at once", async () => {
      const onChange = vi.fn((_: Update): void => { throw new Error("Not loaded yet."); }), rows = rowsOf(), quiet = vi.spyOn(console, "error").mockImplementation(() => {});
      const stop = (e: ErrorEvent) => e.preventDefault(); // React tells the window of what a click handler throws
      window.addEventListener("error", stop);
      try {
        render(editor(rows, onChange));
        press(1);
        await act(async () => {});
        press(1);
        expect(onChange).toHaveBeenCalledTimes(2);
        onChange.mockImplementation(() => {});
        press(1);
        expect(onChange.mock.lastCall![0](rows)).toEqual([rows[1]]);
      } finally {
        window.removeEventListener("error", stop);
        quiet.mockRestore();
      }
    });
  });

  it("saves what is typed in a row when the whole editor leaves the screen", () => {
    const onChange = vi.fn();
    const rows: Row[] = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }];
    render(editor(rows, onChange)).rerender(<p />);
    expect(onChange).not.toHaveBeenCalled();
    const { rerender } = render(editor(rows, onChange));
    fireEvent.change(number(2), { target: { value: "22" } });
    rerender(<p />);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.lastCall![0](rows)).toEqual([rows[0], { label: "KR", value: "22" }]);
  });

  it("keeps unsaved typing when a row is added", () => {
    const { rerender } = render(editor([{ label: "CA", value: "1" }], () => {}));
    fireEvent.change(number(1), { target: { value: "11" } });
    rerender(editor([{ label: "CA", value: "1" }, { label: "", value: "" }], () => {}));
    expect([number(1).value, number(2).value]).toEqual(["11", ""]);
  });

  // Another tab or Claude can change the whole list while someone is typing in one of its rows.
  const [ca, kr, us]: Row[] = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }, { label: "US", value: "3" }];
  it.each<[string, Row[], Row[], number]>([
    ["a row is added above it", [ca, kr], [us, ca, kr], 3],
    ["the rows change places", [ca, kr], [kr, ca], 1],
    ["a row is added above it and the other label changes", [ca, kr], [us, { label: "CA (home)", value: "1" }, kr], 3],
  ])("keeps unsaved typing with its own row when %s", (_name, before, after, place) => {
    const onChange = vi.fn();
    const { rerender } = render(editor(before, onChange));
    const at = before.indexOf(kr) + 1;
    fireEvent.change(number(at), { target: { value: "typed" } });
    rerender(editor(after.map((row) => ({ ...row })), onChange));
    const shown = after.map((_, i) => number(i + 1).value);
    expect(shown).toEqual(after.map((row, i) => (i === place - 1 ? "typed" : row.value)));
    fireEvent.blur(number(place));
    expect(onChange.mock.lastCall![0](after)).toEqual(after.map((row, i) => (i === place - 1 ? { ...row, value: "typed" } : row)));
  });

  it.each<[string, Row[], Row[]]>([
    ["a different row has taken the place of its own", [ca, kr], [ca, us]],
    // These used to keep the typing. A row that is not the same can as well be another one.
    ["its label changes", [ca, kr], [ca, { label: "KR (home)", value: "2" }]],
    ["its label changes and it moves to the top", [ca, us, kr], [{ label: "KR (home)", value: "2" }, ca, us]],
  ])("does not hand unsaved typing to a row that may be another one: %s", (_name, before, after) => {
    const onChange = vi.fn();
    const { rerender } = render(editor(before, onChange));
    fireEvent.change(number(before.indexOf(kr) + 1), { target: { value: "typed" } });
    rerender(editor(after.map((row) => ({ ...row })), onChange));
    expect(after.map((_, i) => number(i + 1).value)).toEqual(after.map((row) => row.value));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(() => onChange.mock.lastCall![0](after.map((row) => ({ ...row })))).toThrow(NothingSaved);
  });

  it("keeps the focus and the typing in one of two empty rows while its first cell is saved and changed", () => {
    const onChange = vi.fn();
    let rows: Row[] = [{ label: "", value: "" }, { label: "", value: "" }];
    const { rerender } = render(editor(rows, onChange));
    const first = number(1);
    first.focus();
    fireEvent.change(first, { target: { value: "2" } });
    for (const label of ["KR", "KR (home)"]) {
      fireEvent.change(screen.getByLabelText("Phone numbers 1 Label"), { target: { value: label } });
      fireEvent.blur(screen.getByLabelText("Phone numbers 1 Label"));
      rows = onChange.mock.lastCall![0](rows) as Row[];
      rerender(editor(rows, onChange));
    }
    expect(rows).toEqual([{ label: "KR (home)", value: "" }, { label: "", value: "" }]);
    expect(document.activeElement).toBe(number(1));
    expect([number(1).value, number(2).value]).toEqual(["2", ""]);
  });
});
