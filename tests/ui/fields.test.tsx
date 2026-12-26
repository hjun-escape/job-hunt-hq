import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TextArea, TextField, TagInput, RatingField, TriStateField, NumberField, UrlField } from "../../src/ui/fields";

describe("TextField", () => {
  it("commits on blur only when changed, and on Enter", () => {
    const onCommit = vi.fn();
    render(<TextField label="Title" value="old" onCommit={onCommit} />);
    const input = screen.getByLabelText("Title") as HTMLInputElement;
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "new" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("new");
  });

  it("keeps the text after a failed commit, and commits it again on the next blur", async () => {
    let resolveCommit: (ok: boolean) => void = () => {};
    const onCommit = vi.fn(() => new Promise<boolean>((resolve) => { resolveCommit = resolve; }));
    render(<TextField label="Title" value="old" onCommit={onCommit} />);
    const input = screen.getByLabelText("Title") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "new" } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("new");
    await act(async () => {
      resolveCommit(false);
      await Promise.resolve();
    });
    expect(input.value).toBe("new");
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit).toHaveBeenLastCalledWith("new");
  });
});

describe("NumberField", () => {
  it("commits numbers and null for empty", () => {
    const onCommit = vi.fn();
    render(<NumberField label="Min" value={5} onCommit={onCommit} />);
    const input = screen.getByLabelText("Min") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(null);
    fireEvent.change(input, { target: { value: "42" } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(42);
  });
});

describe("TagInput", () => {
  it("adds on Enter, ignores duplicates, removes via button", () => {
    const onChange = vi.fn();
    render(<TagInput label="Tags" value={["a"]} onChange={onChange} />);
    const input = screen.getByLabelText("Tags") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "b" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(typeof onChange.mock.calls[0][0]).toBe("function");
    expect((onChange.mock.calls[0][0] as (c: string[]) => string[])(["a"])).toEqual(["a", "b"]);

    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(2); // re-add still calls onChange; dedupe happens at apply time
    expect((onChange.mock.calls[1][0] as (c: string[]) => string[])(["a"])).toEqual(["a"]);

    fireEvent.click(screen.getByRole("button", { name: "Remove a" }));
    expect(onChange).toHaveBeenCalledTimes(3);
    expect((onChange.mock.calls[2][0] as (c: string[]) => string[])(["a"])).toEqual([]);
  });

  it("computes add/remove against the current list, not the one it rendered from", () => {
    const onChange = vi.fn();
    render(<TagInput label="Tags" value={["a"]} onChange={onChange} />);
    const input = screen.getByLabelText("Tags") as HTMLInputElement;

    // Adding "b": a sibling write already added it (plus "c") by the time this applies --
    // must not be duplicated, and the sibling addition must survive.
    fireEvent.change(input, { target: { value: "b" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const add = onChange.mock.calls[0][0] as (c: string[]) => string[];
    expect(add(["a", "b", "c"])).toEqual(["a", "b", "c"]);
    expect(add(["a", "c"])).toEqual(["a", "c", "b"]);

    // Removing "a": a sibling write already added "c" by the time this applies -- "a" must be
    // removed by value, without losing that concurrent addition.
    fireEvent.click(screen.getByRole("button", { name: "Remove a" }));
    const remove = onChange.mock.calls[1][0] as (c: string[]) => string[];
    expect(remove(["a", "c"])).toEqual(["c"]);
  });

  it("TagInput emits a re-add even when the rendered value still shows the tag", () => {
    const onChange = vi.fn();
    render(<TagInput label="Tags" value={["a"]} onChange={onChange} />);
    const input = screen.getByLabelText("Tags");
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.lastCall![0]([])).toEqual(["a"]);
    expect(onChange.mock.lastCall![0](["a"])).toEqual(["a"]);
  });
});

describe("UrlField", () => {
  it("offers an Open link only for http(s) values", () => {
    const { rerender } = render(<UrlField label="Website" value="https://shopify.com" onCommit={() => {}} />);
    expect(screen.getByRole("link", { name: "Open Website" }).getAttribute("href")).toBe("https://shopify.com");
    rerender(<UrlField label="Website" value="javascript:alert(1)" onCommit={() => {}} />);
    expect(screen.queryByRole("link", { name: "Open Website" })).toBeNull();
  });
});

describe("RatingField", () => {
  it("sets a rating and clears when the same value is clicked", () => {
    const onChange = vi.fn();
    render(<RatingField label="Desire" value={3} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Desire 5" }));
    expect(onChange).toHaveBeenLastCalledWith(5);
    fireEvent.click(screen.getByRole("button", { name: "Desire 3" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("TriStateField", () => {
  it("maps select values to boolean or null", () => {
    const onChange = vi.fn();
    render(<TriStateField label="Sponsorship needed" value={null} onChange={onChange} />);
    const select = screen.getByLabelText("Sponsorship needed") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "yes" } });
    expect(onChange).toHaveBeenLastCalledWith(true);
    fireEvent.change(select, { target: { value: "no" } });
    expect(onChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(select, { target: { value: "unknown" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe.each([["TextField", TextField], ["UrlField", UrlField], ["TextArea", TextArea]])("%s that is switched off", (_name, Box) => {
  const TEXT = "https://example.com/a/long/address/that/goes/on/below/the/last/visible/row";
  const show = (disabled: boolean) => {
    const onCommit = vi.fn();
    const field = (off: boolean) => <Box label="Source" value={TEXT} onCommit={onCommit} placeholder="Paste it here" disabled={off} />;
    const { rerender } = render(field(disabled));
    return { box: screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>("Source"), onCommit, switchOff: () => rerender(field(true)) };
  };

  it("is read-only, so that Tab reaches it", () => {
    const { box } = show(true);
    expect([box.readOnly, box.disabled, box.tabIndex]).toEqual([true, false, 0]);
    box.focus();
    expect(document.activeElement).toBe(box);
    box.select();
    expect(box.value.slice(box.selectionStart!, box.selectionEnd!)).toBe(TEXT);
  });

  it("takes no change, and keeps none", () => {
    const { box, onCommit } = show(true);
    box.focus();
    fireEvent.change(box, { target: { value: "Tidewater" } });
    expect(box.value).toBe(TEXT);
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.blur(box);
    expect(box.value).toBe(TEXT);
    expect(screen.queryByText("Not saved yet.")).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("asks for nothing in an empty box, where the words would look like its text", () => {
    expect(show(true).box.placeholder).toBe("");
  });

  it("is an ordinary box while it is switched on", () => {
    const { box, onCommit } = show(false);
    expect([box.readOnly, box.disabled, box.placeholder]).toEqual([false, false, "Paste it here"]);
    fireEvent.change(box, { target: { value: "Tidewater" } });
    fireEvent.blur(box);
    expect(onCommit.mock.calls).toEqual([["Tidewater"]]);
  });

  it("says that a text was not saved when it is switched off in the middle of it, and leaves it there to be copied", () => {
    const { box, onCommit, switchOff } = show(false);
    fireEvent.change(box, { target: { value: "Tidewater" } });
    switchOff();
    fireEvent.blur(box);
    expect(box.value).toBe("Tidewater");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe("TagInput that is switched off", () => {
  it("keeps a tag that was being typed in reach, to be copied, and adds it no more", () => {
    const onChange = vi.fn();
    const field = (off: boolean) => <TagInput label="Tags" value={["a"]} onChange={onChange} disabled={off} />;
    const { rerender } = render(field(false));
    const box = screen.getByLabelText<HTMLInputElement>("Tags");
    fireEvent.change(box, { target: { value: "Tidewater" } });
    rerender(field(true));
    expect([box.readOnly, box.disabled, box.tabIndex, box.value]).toEqual([true, false, 0, "Tidewater"]);
    for (const key of ["Enter", ",", "Backspace"]) fireEvent.keyDown(box, { key });
    fireEvent.blur(box);
    expect(box.value).toBe("Tidewater");
    expect(onChange).not.toHaveBeenCalled();
    rerender(field(false));
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("disabled fields", () => {
  it("RatingField, TagInput and TriStateField ignore input while disabled", () => {
    const onRating = vi.fn(); const onTags = vi.fn(); const onTri = vi.fn();
    render(<>
      <RatingField label="Desire" value={2} onChange={onRating} disabled />
      <TagInput label="Tags" value={["a"]} onChange={onTags} disabled />
      <TriStateField label="Sponsorship needed" value={null} onChange={onTri} disabled />
    </>);
    fireEvent.click(screen.getByRole("button", { name: "Desire 5" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove a" }));
    const tagInput = screen.getByLabelText("Tags") as HTMLInputElement;
    expect(tagInput.disabled).toBe(true);
    expect(tagInput.placeholder).toBe("");
    expect((screen.getByLabelText("Sponsorship needed") as HTMLSelectElement).disabled).toBe(true);
    expect(onRating).not.toHaveBeenCalled();
    expect(onTags).not.toHaveBeenCalled();
    expect(onTri).not.toHaveBeenCalled();
  });
});
