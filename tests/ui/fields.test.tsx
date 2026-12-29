import { describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TextArea, TextField, TagInput, RatingField, SelectField, TriStateField, NumberField, UrlField, offered } from "../../src/ui/fields";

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

const EmailBox = (props: ComponentProps<typeof TextField>) => <TextField {...props} type="email" />;
/** A browser drops the line breaks of a text that is put in a box of one line, and so does jsdom. */
describe.each([["TextField", TextField], ["UrlField", UrlField], ["a box for an address", EmailBox]])("%s that is given a text of several lines", (_name, Box) => {
  const show = (value: string, disabled = false) => {
    const onCommit = vi.fn();
    const field = (now: string) => <Box label="Source" value={now} onCommit={onCommit} disabled={disabled} />;
    const { rerender } = render(field(value));
    return { box: screen.getByLabelText<HTMLInputElement>("Source"), onCommit, store: (now: string) => rerender(field(now)) };
  };
  const type = (box: HTMLInputElement, value: string) => fireEvent.change(box, { target: { value } });

  it.each([["Fern\nBakery", "Fern Bakery"], ["Fern\r\nBakery", "Fern Bakery"], ["Fern\rBakery", "Fern Bakery"], ["Fern\n\nBakery\r\nOakline", "Fern  Bakery Oakline"], ["Fern Bakery", "Fern Bakery"]])("shows a blank for each line break of %j, also to somebody who may only look", (text, words) => {
    for (const disabled of [false, true]) {
      const { box } = show(text, disabled);
      expect(box.value).toBe(words);
      cleanup();
    }
  });

  it.each(["Fern\nBakery", "Fern\r\nBakery\n", "\nFern\n\nBakery", "\n"])("stores nothing when %j is left without a change, or with one that was taken back", (text) => {
    const { box, onCommit } = show(text), words = box.value;
    fireEvent.focus(box);
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.blur(box);
    type(box, `${words}x`);
    type(box, words);
    fireEvent.blur(box);
    expect([onCommit.mock.calls, box.value, screen.queryByText("Not saved yet.")]).toEqual([[], words, null]);
  });

  it("stores the text as it stands in the box once something is typed there", () => {
    const { box, onCommit, store } = show("Fern\nBakery");
    type(box, `${box.value}!`);
    fireEvent.blur(box);
    expect(onCommit.mock.calls).toEqual([["Fern Bakery!"]]);
    store("Fern Bakery!");
    expect(box.value).toBe("Fern Bakery!");
  });

  it("keeps what is typed and not sent when the page is drawn again, and when only the line breaks went elsewhere", () => {
    const { box, onCommit, store } = show("Fern\nBakery");
    type(box, "Fern Bakery, Oakline");
    for (const now of ["Fern\nBakery", "Fern Bakery"]) {
      store(now);
      expect(box.value).toBe("Fern Bakery, Oakline");
    }
    fireEvent.blur(box);
    expect(onCommit.mock.calls).toEqual([["Fern Bakery, Oakline"]]);
  });
});

it.each([[" Fern\n", " Fern "], [2026, "2026"], [null, ""], [undefined, ""], [{ a: 1 }, '{"a":1}']])("a TextField shows %j, which can stand in the profile, as %j", (value, words) => {
  render(<TextField label="Full name" value={value as unknown as string} onCommit={() => {}} />);
  expect(screen.getByLabelText<HTMLInputElement>("Full name").value).toBe(words);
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

  const show = (value: string) => {
    const onCommit = vi.fn();
    render(<NumberField label="Min" value={value as unknown as number} onCommit={onCommit} />);
    const box = screen.getByLabelText<HTMLInputElement>("Min");
    return { box, onCommit, note: () => document.querySelector(".field-note")?.textContent, type: (text: string) => { fireEvent.change(box, { target: { value: text } }); fireEvent.blur(box); } };
  };

  it.each([
    ["1e3", "1e3", "1000"], ["5.3E-05", "5.3E-05", "0.000053"], [".5", ".5", "0.5"], ["5.", "5", "5.0"], ["+1.36", "1.36", "1.360"], [" 10 ", "10", "10.0"], ["\t+5.e2 ", "5e2", "500"], ["-0.5", "-0.5", "-.5"], ["007", "007", "7"],
  ])("shows %j, which every page counts as a number, and lets go of it", (stored, shown, same) => {
    const { box, onCommit, note, type } = show(stored);
    expect([box.value, note()]).toEqual([shown, undefined]);
    fireEvent.blur(box);
    type(same); // the same number written another way is no change
    expect(onCommit).not.toHaveBeenCalled();
    type("");
    expect(onCommit.mock.calls).toEqual([[null]]);
  });

  it.each(["0x10", "1,36", "7 days", "Infinity", "1e999", "+"])("says that it cannot show %j, and keeps it when the box is left empty", (stored) => {
    const { box, onCommit, note, type } = show(stored);
    expect([box.value, note()]).toEqual(["", `Stored as "${stored}", which this box cannot show.`]);
    type("4");
    type("");
    expect(onCommit.mock.calls).toEqual([[4]]);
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

  it("goes to the address that the box shows, before that is saved too, and has no link while that is none", () => {
    const { rerender } = render(<UrlField label="Website" value={" https://fernway.example/jobs\nBakery "} onCommit={() => new Promise(() => {})} />);
    const box = screen.getByLabelText<HTMLInputElement>("Website"), link = () => screen.queryByRole("link", { name: "Open Website" })?.getAttribute("href");
    expect([box.value, link()]).toEqual(["https://fernway.example/jobs Bakery", box.value]);
    const type = (value: string) => { fireEvent.change(box, { target: { value } }); };
    for (const address of ["https://oakline.example", "HTTP://oakline.example/a"]) { type(address); expect(link()).toBe(address); }
    fireEvent.blur(box);
    expect(link()).toBe("HTTP://oakline.example/a"); // on its way
    for (const none of ["javascript:alert(1)", "oakline.example", ""]) { type(none); expect(link()).toBeUndefined(); }
    type("https://oakline.example/b");
    // Somebody else stores another one: the box keeps what is typed in it, and the link goes with the box.
    rerender(<UrlField label="Website" value="https://tidewater.example" onCommit={() => {}} />);
    expect([box.value, link()]).toEqual(["https://oakline.example/b", "https://oakline.example/b"]);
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

/** The chosen entry of a select, and all that it offers. */
const chosen = (label: string) => {
  const select = screen.getByLabelText<HTMLSelectElement>(label);
  return [select.selectedOptions[0]?.textContent, [...select.options].map((option) => option.textContent)];
};

describe("SelectField", () => {
  const CHANNELS = [{ id: "linkedin", label: "LinkedIn" }, { id: "fair", label: "Job fair", archived: true }, { id: "friend", label: "A friend" }];
  it.each<[string, unknown, boolean, string, string[]]>([
    ["an entry", "friend", false, "A friend", ["LinkedIn", "A friend"]],
    ["an archived entry", "fair", false, "Job fair", ["LinkedIn", "Job fair", "A friend"]],
    ["an id that no list has", "trial", false, "trial", ["trial", "LinkedIn", "A friend"]],
    ["an id that no list has, where none can be chosen", "trial", true, "trial", ["None yet", "trial", "LinkedIn", "A friend"]],
    ["nothing", "", false, "—", ["—", "LinkedIn", "A friend"]],
    ["nothing, where none can be chosen", "", true, "None yet", ["None yet", "LinkedIn", "A friend"]],
    ["what is missing", undefined, false, "—", ["—", "LinkedIn", "A friend"]],
    ["a number", 5, false, "5", ["5", "LinkedIn", "A friend"]],
    ["a part", { a: 1 }, false, '{"a":1}', ['{"a":1}', "LinkedIn", "A friend"]],
  ])("shows %s that is stored, and never the first of the list for it", (_, value, allowEmpty, shown, all) => {
    render(<SelectField label="Channel" value={value as string} options={CHANNELS} onChange={() => {}} allowEmpty={allowEmpty} emptyLabel={allowEmpty ? "None yet" : undefined} />);
    expect(chosen("Channel")).toEqual([shown, all]);
  });

  it("can be given the first of the list when no list has what is stored", () => {
    const onChange = vi.fn();
    render(<SelectField label="Channel" value="trial" options={CHANNELS} onChange={onChange} allowEmpty={false} />);
    fireEvent.change(screen.getByLabelText("Channel"), { target: { value: "linkedin" } });
    expect(onChange.mock.calls).toEqual([["linkedin"]]);
  });

  it("shows what is stored, as before, when onChange gives nothing back", () => {
    const box = (value: string) => <SelectField label="Channel" value={value} options={CHANNELS} onChange={() => {}} />, { rerender } = render(box("linkedin"));
    fireEvent.change(screen.getByLabelText("Channel"), { target: { value: "friend" } });
    expect(chosen("Channel")[0]).toBe("LinkedIn");
    rerender(box("friend"));
    expect(chosen("Channel")[0]).toBe("A friend");
  });

  it("offers a choice for as long as it is being saved, also when it leaves the list meanwhile", async () => {
    let refuse = () => {};
    const onChange = () => new Promise<boolean>((done) => { refuse = () => done(false); });
    const box = (options: typeof CHANNELS) => <SelectField label="Channel" value="linkedin" options={options} onChange={onChange} allowEmpty={false} />, { rerender } = render(box(CHANNELS));
    fireEvent.change(screen.getByLabelText("Channel"), { target: { value: "friend" } });
    rerender(box(CHANNELS.map((entry) => ({ ...entry, archived: entry.id !== "linkedin" }))));
    expect(chosen("Channel")).toEqual(["A friend", ["LinkedIn", "A friend"]]);
    await act(async () => refuse());
    expect(chosen("Channel")).toEqual(["LinkedIn", ["LinkedIn"]]);
  });

  it("gives the entries of the list themselves", () => {
    expect(offered(CHANNELS, "fair")).toEqual(CHANNELS);
    expect(offered(CHANNELS, "fair")[1]).toBe(CHANNELS[1]);
  });
});

describe("a TriStateField that holds something else than yes, no or null", () => {
  it.each<[unknown, string]>([[undefined, "Unknown"], [null, "Unknown"], [false, "No"], [true, "Yes"], ["no", "No"], ["yes", "Yes"], [" Yes", "Yes"], ["true", "Yes"], ["FALSE", "No"], ["maybe", "maybe"], [0, "0"], [{ a: 1 }, '{"a":1}']])("shows %j as %s", (value, shown) => {
    render(<TriStateField label="Sponsorship needed" value={value as boolean | null} onChange={() => {}} />);
    expect(chosen("Sponsorship needed")[0]).toBe(shown);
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
