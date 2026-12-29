import { afterEach, describe, it, expect, vi } from "vitest";
import { StrictMode, useLayoutEffect, type ComponentType, type ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DateField, NumberField, TextArea, TextField } from "../../src/ui/fields";
import { createUnsent, DraftPlace, UnsentContext } from "../../src/ui/useUnsent";
import { ToastProvider } from "../../src/ui/Toast";

afterEach(() => { vi.useRealTimers(); });

interface FieldProps {
  label: string;
  value: string;
  onCommit: (value: string) => Promise<boolean>;
}

/** Mounts one field under a parent whose saves finish when the test says so. As in the app, the
 * stored value changes first and the save's promise resolves after it. */
function mount(Field: ComponentType<FieldProps>, start = "old") {
  const sent: { text: string; finish: (ok: boolean) => void }[] = [];
  const onCommit = vi.fn((text: string) => new Promise<boolean>((resolve) => { sent.push({ text, finish: resolve }); }));
  const page = (value: string) => <ToastProvider><Field label="Team" value={value} onCommit={onCommit} /></ToastProvider>;
  const view = render(page(start));
  const input = screen.getByLabelText("Team") as HTMLInputElement;
  const store = (value: string) => view.rerender(page(value));
  return {
    input,
    store,
    type: (value: string) => fireEvent.change(input, { target: { value } }),
    enter: () => fireEvent.keyDown(input, { key: "Enter" }),
    blur: () => fireEvent.blur(input),
    land: (n: number, stored: string) => act(async () => { store(stored); sent[n].finish(true); }),
    finish: (n: number, ok: boolean) => sent[n].finish(ok),
    fail: (n: number) => act(async () => { sent[n].finish(false); }),
    texts: () => sent.map((s) => s.text),
  };
}
const messages = () => [...document.querySelectorAll(".toast p")].map((p) => p.textContent);
const over = (text: string) => `"Team" changed elsewhere while you were typing. Not saved: "${text}".`;

describe.each([["TextField", TextField], ["TextArea", TextArea]] as [string, ComponentType<FieldProps>][])("%s keeps what a person types", (_name, Field) => {
  it("keeps typing done after a save was sent when that save lands", async () => {
    const f = mount(Field);
    f.type("Eng");
    f.blur();
    f.type("Engine");
    await f.land(0, "Eng");
    expect(f.input.value).toBe("Engine");
    f.blur();
    expect(f.texts()).toEqual(["Eng", "Engine"]);
  });

  it("keeps newer typing when the save stored a tidied copy of the text", async () => {
    const f = mount(Field);
    f.type("Eng ");
    f.blur();
    f.type("Eng t");
    await f.land(0, "Eng");
    expect(f.input.value).toBe("Eng t");
    f.blur();
    expect(f.texts()).toEqual(["Eng ", "Eng t"]);
  });

  it("keeps newer typing that has come back to the text that was sent", async () => {
    const f = mount(Field);
    f.type("Eng ");
    f.blur();
    f.type("Eng t");
    f.type("Eng ");
    await f.land(0, "Eng");
    expect(f.input.value).toBe("Eng ");
    f.type("Eng x");
    f.blur();
    expect(f.texts()).toEqual(["Eng ", "Eng x"]);
  });

  it("does not put older text back when the first of two saves lands", async () => {
    const f = mount(Field);
    f.type("one");
    f.blur();
    f.type("one two");
    f.blur();
    await f.land(0, "one");
    expect(f.input.value).toBe("one two");
    f.type("one two three");
    await f.land(1, "one two");
    expect(f.input.value).toBe("one two three");
    f.blur();
    await f.land(2, "one two three");
    expect(f.input.value).toBe("one two three");
    expect(f.texts()).toEqual(["one", "one two", "one two three"]);
  });

  it("shows what is stored once every save has finished", async () => {
    const f = mount(Field);
    f.type("Eng ");
    f.blur();
    await f.land(0, "Eng");
    expect(f.input.value).toBe("Eng");
    // Tidied down to what was already stored: the stored value never changes, the field still has to.
    f.type("Eng  ");
    f.blur();
    await f.land(1, "Eng");
    expect(f.input.value).toBe("Eng");
  });

  it("keeps the text when its save fails, says so, and tries again on the next blur", async () => {
    const f = mount(Field);
    f.type("new");
    f.blur();
    expect(screen.queryByText("Not saved yet.")).toBeNull();
    await f.fail(0);
    expect(f.input.value).toBe("new");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    f.blur();
    expect(f.texts()).toEqual(["new", "new"]);
    expect(screen.queryByText("Not saved yet.")).toBeNull();
    await f.land(1, "new");
    f.store("newer");
    expect(f.input.value).toBe("newer");
  });

  it("keeps the text when the newest save fails after an older one landed", async () => {
    const f = mount(Field);
    f.type("one");
    f.blur();
    f.type("two");
    f.blur();
    await f.land(0, "one");
    await f.fail(1);
    expect(f.input.value).toBe("two");
    f.blur();
    expect(f.texts()).toEqual(["one", "two", "two"]);
  });

  it("does not take text for unsaved when only an older save fails", async () => {
    const f = mount(Field);
    f.type("one");
    f.blur();
    f.type("two ");
    f.blur();
    await f.fail(0);
    await f.land(1, "two");
    expect(f.input.value).toBe("two");
    f.blur();
    expect(f.texts()).toEqual(["one", "two "]);
  });

  it("keeps newer typing when a save fails, and saves the text that failed if asked again", async () => {
    const f = mount(Field);
    f.type("new");
    f.blur();
    f.type("newer");
    await f.fail(0);
    expect(f.input.value).toBe("newer");
    f.type("new");
    f.blur();
    expect(f.texts()).toEqual(["new", "new"]);
  });

  it("keeps newer typing equal to the text that failed, and saves it on blur", async () => {
    const f = mount(Field);
    f.type("new");
    f.blur();
    f.type("newer");
    f.type("new");
    await f.fail(0);
    expect(f.input.value).toBe("new");
    f.blur();
    expect(f.texts()).toEqual(["new", "new"]);
  });

  it("does not save over a change from elsewhere that was not shown, but shows it, and keeps the text at hand", () => {
    const f = mount(Field);
    f.store("from another tab");
    expect(f.input.value).toBe("from another tab");
    f.type("mine");
    f.store("from Claude");
    expect(f.input.value).toBe("mine");
    expect(messages()).toEqual([]);
    f.blur();
    expect(f.texts()).toEqual([]);
    expect(f.input.value).toBe("from Claude");
    expect(messages()).toEqual([over("mine")]);
    f.type("from Claude and me");
    f.blur();
    expect(f.texts()).toEqual(["from Claude and me"]);
    expect(messages()).toHaveLength(1);
  });

  it("says that a box was emptied in vain when the text in it changed elsewhere", () => {
    const f = mount(Field);
    f.type("");
    f.store("from Claude");
    f.blur();
    expect([f.texts(), f.input.value]).toEqual([[], "from Claude"]);
    expect(messages()).toEqual(['"Team" changed elsewhere while you were typing. Your change was not saved.']);
  });

  it.each(["while its save is on its way", "after its save has failed"])("does not try a failed save again over a change that came %s", async (when) => {
    const f = mount(Field);
    f.type("mine");
    f.blur();
    if (when.startsWith("while")) f.store("from Claude");
    await f.fail(0);
    f.store("from Claude");
    expect(f.input.value).toBe("mine");
    f.blur();
    expect(f.texts()).toEqual(["mine"]);
    expect(f.input.value).toBe("from Claude");
    expect(messages()).toEqual([over("mine")]);
    expect(screen.queryByText("Not saved yet.")).toBeNull();
  });

  it("does not take what its own saves stored for a change from elsewhere", async () => {
    const f = mount(Field);
    f.type("one");
    f.blur();
    f.type("one two");
    f.blur();
    f.type("one two three");
    f.store("one two"); // storage may show the next save before it lands
    await act(async () => f.finish(0, true));
    f.store("one");
    await f.fail(1);
    f.blur();
    await f.land(2, "one two three");
    f.type("four");
    f.blur();
    expect(f.texts()).toEqual(["one", "one two", "one two three", "four"]);
    expect(messages()).toEqual([]);
  });

  it.each([["what it replaced", "old"], ["an older save of its own", "one"]])("does not take late news of %s for a change from elsewhere", async (_, late) => {
    const f = mount(Field);
    for (const text of ["one", "two"]) {
      f.type(text);
      f.blur();
      await f.land(f.texts().length - 1, text);
    }
    for (const text of ["three", "four"]) {
      f.type(text);
      f.store(late); // while they are typing
      f.blur();
      await f.land(f.texts().length - 1, text);
      f.store(late); // and when they are not
    }
    expect([f.texts(), messages()]).toEqual([["one", "two", "three", "four"], []]);
    f.type("five");
    f.store("from Claude");
    f.blur();
    expect([f.texts().length, messages()]).toEqual([4, [over("five")]]);
    f.type("six");
    f.store(late); // after a change of somebody else, somebody has put it back
    f.blur();
    expect([f.texts().length, messages()]).toEqual([4, [over("five"), over("six")]]);
  });

  it("does not take a change from elsewhere for what its own save stored", async () => {
    const f = mount(Field);
    f.type("one");
    f.blur();
    f.type("two");
    f.blur();
    await f.land(0, "one");
    f.store("from Claude");
    await f.fail(1);
    f.blur();
    expect(f.texts()).toEqual(["one", "two"]);
    expect(messages()).toEqual([over("two")]);
  });

  it("shows a change it held back once the typing is undone, without saving over it", () => {
    const f = mount(Field);
    f.type("older");
    f.store("from Claude");
    f.type("old");
    f.blur();
    expect(f.input.value).toBe("from Claude");
    expect(f.texts()).toEqual([]);
  });

  it("keeps typing done before the field's first effect has run", () => {
    // The parent's layout effect runs after the field is on the page and before passive effects.
    const TypesAtOnce = ({ children }: { children: ReactNode }) => {
      useLayoutEffect(() => { fireEvent.change(screen.getByLabelText("Team"), { target: { value: "early" } }); }, []);
      return children;
    };
    const onCommit = vi.fn(async () => true);
    render(<TypesAtOnce><Field label="Team" value="old" onCommit={onCommit} /></TypesAtOnce>);
    const input = screen.getByLabelText("Team") as HTMLInputElement;
    expect(input.value).toBe("early");
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith("early");
  });

  it("never writes an older value into the input while a save lands", async () => {
    const real = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value") as PropertyDescriptor;
    const realArea = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value") as PropertyDescriptor;
    const written: string[] = [];
    const spy = (d: PropertyDescriptor): PropertyDescriptor => ({ ...d, set(v: string) { written.push(v); d.set?.call(this, v); } });
    Object.defineProperty(HTMLInputElement.prototype, "value", spy(real));
    Object.defineProperty(HTMLTextAreaElement.prototype, "value", spy(realArea));
    try {
      const f = mount(Field);
      f.type("Eng ");
      f.blur();
      written.length = 0;
      await f.land(0, "Eng");
      expect(f.input.value).toBe("Eng");
      expect([...new Set(written)]).toEqual(["Eng"]);
    } finally {
      Object.defineProperty(HTMLInputElement.prototype, "value", real);
      Object.defineProperty(HTMLTextAreaElement.prototype, "value", realArea);
    }
  });
});

describe("a field that leaves the screen and comes back while its save is on its way", () => {
  function mountAt(place: string) {
    const finish: ((ok: boolean) => void)[] = [];
    const onCommit = vi.fn((_text: string) => new Promise<boolean>((resolve) => { finish.push(resolve); }));
    const page = (on: string, shown: boolean, value: string) => <ToastProvider><DraftPlace value={on}>{shown ? <TextField label="Team" value={value} onCommit={onCommit} /> : null}</DraftPlace></ToastProvider>;
    const { rerender } = render(page(place, true, "old"));
    const input = () => screen.getByLabelText("Team") as HTMLInputElement;
    const type = (value: string) => fireEvent.change(input(), { target: { value } });
    return {
      input, type, onCommit,
      send: (value: string) => { type(value); fireEvent.blur(input()); },
      leaveAndOpen: (on: string, value = "old") => { rerender(page(on, false, value)); rerender(page(on, true, value)); },
      land: (n: number, on: string, stored: string) => act(async () => { rerender(page(on, true, stored)); finish[n](true); }),
      fail: (n: number) => act(async () => { finish[n](false); }),
    };
  }

  it("shows the newest text sent, and then what was stored", async () => {
    const f = mountAt("/a");
    f.send("one");
    f.send("two ");
    f.leaveAndOpen("/a");
    expect(f.input().value).toBe("two ");
    await f.land(0, "/a", "one");
    expect(f.input().value).toBe("two ");
    await f.land(1, "/a", "two");
    expect(f.input().value).toBe("two");
    expect(f.onCommit).toHaveBeenCalledTimes(2);
  });

  it("keeps the text when that save fails, and anything newer that was typed", async () => {
    const f = mountAt("/a");
    f.send("one");
    f.leaveAndOpen("/a");
    await f.fail(0);
    expect(f.input().value).toBe("one");
    fireEvent.blur(f.input());
    expect(f.onCommit).toHaveBeenLastCalledWith("one");
    f.leaveAndOpen("/a");
    f.type("one two");
    await f.fail(1);
    expect(f.input().value).toBe("one two");
  });

  it("does not try that save again over a change from elsewhere, but does so after an earlier one of its own", async () => {
    const f = mountAt("/c");
    f.send("one");
    f.send("two");
    f.leaveAndOpen("/b", "other");
    await f.land(0, "/b", "other");
    f.leaveAndOpen("/c", "one");
    await f.fail(1);
    fireEvent.blur(f.input());
    expect(f.onCommit.mock.calls).toEqual([["one"], ["two"], ["two"]]);
    f.leaveAndOpen("/b", "other");
    f.leaveAndOpen("/c", "from Claude");
    await f.fail(2);
    fireEvent.blur(f.input());
    expect(f.onCommit).toHaveBeenCalledTimes(3);
    expect(f.input().value).toBe("from Claude");
    expect(messages()).toEqual([over("two")]);
  });

  // A label can change with the row it is in, such as "Links 2 URL" for what was "Links 3 URL".
  it.each([["TextField", TextField, "old", "new"], ["DateField", DateField, "2026-09-01", "2026-10-01"]] as const)("%s finds its save by draftName when its label has changed", (_name, Field, old, typed) => {
    const onCommit = vi.fn(() => new Promise<boolean>(() => {}));
    const page = (label: string | null, draftName: string) => <DraftPlace value="/a">{label && <Field label={label} draftName={draftName} value={old} onCommit={onCommit} />}</DraftPlace>;
    const { rerender } = render(page("Links 3 URL", "url"));
    fireEvent.change(screen.getByLabelText("Links 3 URL"), { target: { value: typed } });
    fireEvent.blur(screen.getByLabelText("Links 3 URL"));
    rerender(page(null, "url"));
    rerender(page("Links 3 URL", "label"));
    expect((screen.getByLabelText("Links 3 URL") as HTMLInputElement).value).toBe(old);
    rerender(page(null, "url"));
    rerender(page("Links 2 URL", "url"));
    expect((screen.getByLabelText("Links 2 URL") as HTMLInputElement).value).toBe(typed);
  });

  it("starts from storage in another place", async () => {
    const f = mountAt("/a");
    f.send("one");
    f.leaveAndOpen("/b", "other");
    expect(f.input().value).toBe("other");
    await f.land(0, "/b", "other");
    expect(f.input().value).toBe("other");
  });
});

describe("a field that leaves the screen while someone is typing in it", () => {
  type Commit = (value: string) => boolean | Promise<boolean> | void;
  /** One field per record, as the pages show them: another record is another field. */
  const page = (record: string | null, commits: Record<string, Commit>, Field: ComponentType<{ label: string; value: string; onCommit: Commit }> = TextField) => (
    <ToastProvider>
      <DraftPlace value={`/${record}`}>{record ? <Field key={record} label="Team" value={record} onCommit={commits[record]} /> : null}</DraftPlace>
    </ToastProvider>
  );
  const box = () => screen.getByLabelText("Team") as HTMLInputElement;
  const type = (value: string) => fireEvent.change(box(), { target: { value } });

  it.each([["TextField", TextField], ["TextArea", TextArea]] as const)("%s saves the text, once, and shows it on coming back", async (_name, Field) => {
    let finish: (ok: boolean) => void = () => {};
    const a = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    const { rerender } = render(page("a", { a }, Field));
    type("typed");
    rerender(page(null, { a }, Field));
    expect(a.mock.calls).toEqual([["typed"]]);
    rerender(page("a", { a }, Field));
    expect(box().value).toBe("typed");
    await act(async () => finish(true));
    rerender(page(null, { a }, Field));
    expect(a).toHaveBeenCalledTimes(1);
  });

  it("hands the text to a field that takes its place in the same update", () => {
    const a = vi.fn(async () => true);
    const twin = (n: number) => <DraftPlace value="/a"><TextField key={n} label="Team" value="old" onCommit={a} /></DraftPlace>;
    const { rerender } = render(twin(1));
    type("typed");
    rerender(twin(2));
    expect(box().value).toBe("typed");
    expect(a.mock.calls).toEqual([["typed"]]);
  });

  it("saves into its own record and not into the one that comes next", () => {
    const a = vi.fn(async () => true);
    const b = vi.fn(async () => true);
    const { rerender } = render(page("a", { a, b }));
    type("typed");
    rerender(page("b", { a, b }));
    expect(box().value).toBe("b");
    expect([a.mock.calls, b.mock.calls]).toEqual([[["typed"]], []]);
  });

  it("saves through the last handler it was given", () => {
    const [first, last] = [vi.fn(async () => true), vi.fn(async () => true)];
    const { rerender } = render(page("a", { a: first }));
    type("typed");
    rerender(page("a", { a: last }));
    rerender(page(null, {}));
    expect([first.mock.calls, last.mock.calls]).toEqual([[], [["typed"]]]);
  });

  it("tries a failed save again", async () => {
    const a = vi.fn(async () => false);
    const { rerender } = render(page("a", { a }));
    type("typed");
    await act(async () => { fireEvent.blur(box()); });
    rerender(page(null, { a }));
    expect(a.mock.calls).toEqual([["typed"], ["typed"]]);
  });

  it("does nothing when nothing was typed, or the typing is already on its way", () => {
    const a = vi.fn(async () => true);
    const { rerender } = render(page("a", { a }));
    rerender(page(null, { a }));
    rerender(page("a", { a }));
    type("typed");
    fireEvent.blur(box());
    rerender(page(null, { a }));
    expect(a).toHaveBeenCalledTimes(1);
  });

  it("says so when an emptied box is refused", () => {
    const { rerender } = render(page("a", { a: () => false }));
    type("");
    rerender(page(null, {}));
    expect(screen.getByRole("status").textContent).toBe('What you typed in "Team" was not saved.');
  });

  it.each([["TextField", TextField], ["TextArea", TextArea]] as const)("gives the text of a %s back, to be copied for as long as they need, when it takes no change any more", async (_name, Field) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // The tracker turns read-only while they type, or after a save that has failed.
    for (const [sent, before] of [() => {}, () => fireEvent.blur(box())].entries()) {
      const a = vi.fn(async () => false);
      const at = (locked: boolean | null) => <ToastProvider>{locked === null ? null : <Field label="Team" value="old" onCommit={a} disabled={locked} />}</ToastProvider>;
      const { rerender, unmount } = render(at(false));
      type("ten minutes of typing");
      await act(async () => { before(); });
      rerender(at(true));
      fireEvent.blur(box());
      expect([box().value, messages(), !!screen.queryByText("Not saved yet.")]).toEqual(["ten minutes of typing", [], true]);
      rerender(at(null));
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(screen.getByRole("status").textContent).toBe('What you typed in "Team" was not saved: "ten minutes of typing".CopyDismiss');
      expect(a).toHaveBeenCalledTimes(sent);
      unmount();
    }
  });

  it("lets go of what was typed before its record was replaced, and of nothing typed since", async () => {
    const typedIn = vi.fn(async () => true);
    const unsent = createUnsent();
    let finish: (count: number) => void = () => {};
    const replace = () => unsent.erase(["/other"], new Promise((resolve) => { finish = resolve; }));
    const { rerender } = render(<UnsentContext value={unsent}>{page("other", { other: typedIn })}</UnsentContext>);
    for (const done of [() => {}, () => fireEvent.blur(box())]) {
      type("typed");
      replace();
      done();
      expect(box().value).toBe("typed");
      await act(async () => finish(1));
      expect(box().value).toBe("other");
    }
    replace();
    type("typed since");
    await act(async () => finish(1));
    expect(box().value).toBe("typed since");
    rerender(<UnsentContext value={unsent}>{page(null, {})}</UnsentContext>);
    expect(typedIn.mock.calls).toEqual([["typed since"]]);
  });

  it("does not save over a change from elsewhere either, and says once what was not saved", () => {
    const a = vi.fn(async () => true);
    const at = (value: string | null) => <ToastProvider><DraftPlace value="/c">{value === null ? null : <TextField label="Team" value={value} onCommit={a} />}</DraftPlace></ToastProvider>;
    const { rerender } = render(at("old"));
    type("typed");
    rerender(at("from Claude"));
    rerender(at(null));
    expect(a).not.toHaveBeenCalled();
    expect(messages()).toEqual([over("typed")]);
  });

  it("does not save when strict mode takes the field off the screen and puts it back to check it", () => {
    const a = vi.fn(async () => true);
    const strict = (record: string | null) => <StrictMode>{page(record, { a })}</StrictMode>;
    const { rerender } = render(strict("a"));
    expect(a).not.toHaveBeenCalled();
    type("typed");
    expect(a).not.toHaveBeenCalled();
    rerender(strict(null));
    expect(a.mock.calls).toEqual([["typed"]]);
  });
});

describe("TextField", () => {
  it("saves once for Enter followed by blur, also after the save has landed", async () => {
    const f = mount(TextField);
    f.type("Eng ");
    f.enter();
    f.blur();
    await f.land(0, "Eng");
    f.enter();
    f.blur();
    expect(f.texts()).toEqual(["Eng "]);
  });

  it("keeps the text after a save whose outcome the caller does not report, and follows the stored value", () => {
    const onCommit = vi.fn();
    const { rerender } = render(<TextField label="Team" value="old" onCommit={onCommit} />);
    const input = screen.getByLabelText("Team") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Eng " } });
    fireEvent.blur(input);
    expect(input.value).toBe("Eng ");
    rerender(<TextField label="Team" value="Eng" onCommit={onCommit} />);
    expect(input.value).toBe("Eng");
  });

  it("leaves text the caller refuses in the box, says it is not saved, and asks again", () => {
    const onCommit = vi.fn(() => false);
    render(<TextField label="Team" value="old" onCommit={onCommit} />);
    const input = screen.getByLabelText("Team") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(input.value).toBe("");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledTimes(2);
    fireEvent.change(input, { target: { value: "old" } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Not saved yet.")).toBeNull();
  });
});

describe("NumberField", () => {
  function mountNumber(start: number | null) {
    const finish: ((ok: boolean) => void)[] = [];
    const onCommit = vi.fn((_value: number | null) => new Promise<boolean>((resolve) => { finish.push(resolve); }));
    const { rerender } = render(<NumberField label="Min" value={start} onCommit={onCommit} />);
    const input = screen.getByLabelText("Min") as HTMLInputElement;
    const store = (value: number | null) => rerender(<NumberField label="Min" value={value} onCommit={onCommit} />);
    return {
      input, onCommit, store,
      type: (value: string) => fireEvent.change(input, { target: { value } }),
      land: (n: number, value: number | null) => act(async () => { store(value); finish[n](true); }),
      fail: (n: number) => act(async () => { finish[n](false); }),
    };
  }

  it("keeps digits typed after a save was sent, and shows the stored number once nothing newer is typed", async () => {
    const f = mountNumber(5);
    f.type("10");
    fireEvent.keyDown(f.input, { key: "Enter" });
    f.type("100");
    await f.land(0, 10);
    expect(f.input.value).toBe("100");
    fireEvent.blur(f.input);
    expect(f.onCommit.mock.calls).toEqual([[10], [100]]);
    await f.land(1, 90); // the caller may store another number than the one it was given
    expect(f.input.value).toBe("90");
  });

  it("keeps newer digits after a failed save and can save the failed number again", async () => {
    const f = mountNumber(5);
    f.type("10");
    fireEvent.blur(f.input);
    f.type("100");
    await f.fail(0);
    expect(f.input.value).toBe("100");
    f.type("10");
    fireEvent.blur(f.input);
    expect(f.onCommit.mock.calls).toEqual([[10], [10]]);
  });

  it("keeps a number whose save failed, and tries again on Enter", async () => {
    const f = mountNumber(5);
    f.type("10");
    fireEvent.blur(f.input);
    await f.fail(0);
    expect(f.input.value).toBe("10");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    fireEvent.keyDown(f.input, { key: "Enter" });
    expect(f.onCommit.mock.calls).toEqual([[10], [10]]);
  });

  it("does not save over a number that was stored elsewhere meanwhile", () => {
    const onCommit = vi.fn();
    const field = (value: number) => <ToastProvider><NumberField label="Team" value={value} onCommit={onCommit} /></ToastProvider>;
    const { rerender } = render(field(5));
    const input = screen.getByLabelText("Team") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "10" } });
    rerender(field(7));
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe("7");
    expect(messages()).toEqual([over("10")]);
  });

  it("does not save the same number written another way", () => {
    const f = mountNumber(5);
    f.type("5.0");
    fireEvent.blur(f.input);
    expect(f.onCommit).not.toHaveBeenCalled();
  });
});

describe("DateField", () => {
  it("saves each change at once, and does not put the old date back while the save is on its way", async () => {
    const f = mount(DateField, "2026-09-01");
    f.type("2026-10-01");
    expect(f.texts()).toEqual(["2026-10-01"]);
    f.store("2026-09-01"); // anything else that makes the page render again
    expect(f.input.value).toBe("2026-10-01");
    f.type("2026-10-12");
    expect(f.texts()).toEqual(["2026-10-01", "2026-10-12"]);
    await f.land(0, "2026-10-01");
    expect(f.input.value).toBe("2026-10-12");
    await f.land(1, "2026-10-12");
    expect(f.input.value).toBe("2026-10-12");
    f.blur();
    expect(f.texts()).toHaveLength(2);
  });

  // A browser reports the date after every digit of the year: 0002, 0020, 0202, then 2026.
  it("waits for the whole year before it saves", async () => {
    const f = mount(DateField, "2025-11-30");
    for (const date of ["0002-11-30", "0020-11-30", "0202-11-30", "20261-11-30", "202611-11-30"]) {
      f.type(date);
      expect(f.input.value).toBe(date);
    }
    f.blur();
    expect(f.texts()).toEqual([]);
    f.type("2026-11-30");
    expect(f.texts()).toEqual(["2026-11-30"]);
  });

  // Without a latest date, a browser takes six digits for the year and does not move on after four.
  it("takes four digits for the year", () => {
    expect(mount(DateField, "").input.max).toBe("9999-12-31");
  });

  it("keeps the date when its save fails, says so, and tries again on blur and on Enter", async () => {
    const f = mount(DateField, "2026-09-01");
    f.type("2026-10-01");
    await f.fail(0);
    expect(f.input.value).toBe("2026-10-01");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    f.blur();
    await f.fail(1);
    f.enter();
    expect(f.texts()).toEqual(["2026-10-01", "2026-10-01", "2026-10-01"]);
  });

  it("can be cleared, and shows a date set from elsewhere", async () => {
    const f = mount(DateField, "2026-09-01");
    f.type("");
    expect(f.texts()).toEqual([""]);
    await f.land(0, "");
    expect(f.input.value).toBe("");
    f.store("2026-11-05");
    expect(f.input.value).toBe("2026-11-05");
  });
});
