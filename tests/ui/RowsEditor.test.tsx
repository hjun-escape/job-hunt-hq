import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RowsEditor } from "../../src/ui/RowsEditor";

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
    const differentCurrent = [{ label: "KR", value: "" }];
    expect(updater(differentCurrent)).toEqual([{ label: "KR", value: "+1 416" }]);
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
    const updatedRows = [{ label: "CA", value: "" }];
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
    const onChange = vi.fn(() => new Promise<boolean>((resolve) => { finish.push(resolve); }));
    const { rerender } = render(editor([{ label: "CA", value: "" }], onChange));
    fireEvent.change(number(1), { target: { value: "1 " } });
    fireEvent.keyDown(number(1), { key: "Enter" });
    fireEvent.change(number(1), { target: { value: "1 2" } });
    fireEvent.change(number(1), { target: { value: "1 " } });
    await act(async () => { rerender(editor([{ label: "CA", value: "1" }], onChange)); finish[0](true); });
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

  it("does not move unsaved typing of a removed row into the row that takes its place", () => {
    const onChange = vi.fn();
    const { rerender } = render(editor([{ label: "CA", value: "1" }, { label: "KR", value: "2" }], onChange));
    fireEvent.change(number(1), { target: { value: "11" } });
    rerender(editor([{ label: "KR", value: "2" }], onChange));
    expect(onChange).not.toHaveBeenCalled();
    expect(number(1).value).toBe("2");
    fireEvent.blur(number(1));
    expect(onChange).not.toHaveBeenCalled();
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
    rerender(editor([{ label: "CA (home)", value: "1" }, { label: "", value: "" }], () => {}));
    expect([number(1).value, number(2).value]).toEqual(["11", ""]);
  });

  // Another tab or Claude can change the whole list while someone is typing in one of its rows.
  const [ca, kr, us]: Row[] = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }, { label: "US", value: "3" }];
  it.each<[string, Row[], Row[], number]>([
    ["a row is added above it", [ca, kr], [us, ca, kr], 3],
    ["the rows change places", [ca, kr], [kr, ca], 1],
    ["a row is added above it and its own label changes", [ca, kr], [us, ca, { label: "KR (home)", value: "2" }], 3],
    ["another row is removed and its own label changes", [ca, kr, us], [ca, { label: "KR (home)", value: "2" }], 2],
    ["its label changes and it moves to the top", [ca, us, kr], [{ label: "KR (home)", value: "2" }, ca, us], 1],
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

  it("does not hand unsaved typing to a different row that has taken the place of its own", () => {
    const onChange = vi.fn();
    const { rerender } = render(editor([ca, kr], onChange));
    fireEvent.change(number(2), { target: { value: "typed" } });
    rerender(editor([ca, us], onChange));
    expect([number(1).value, number(2).value]).toEqual(["1", "3"]);
    fireEvent.blur(number(2));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the focus and the typing in one of two empty rows while its first cell is saved and changed", () => {
    const empty: Row = { label: "", value: "" };
    const { rerender } = render(editor([empty, empty], () => {}));
    const first = number(1);
    first.focus();
    fireEvent.change(first, { target: { value: "2" } });
    rerender(editor([{ label: "KR", value: "" }, empty], () => {}));
    rerender(editor([{ label: "KR (home)", value: "" }, empty], () => {}));
    expect(document.activeElement).toBe(number(1));
    expect([number(1).value, number(2).value]).toEqual(["2", ""]);
  });
});
