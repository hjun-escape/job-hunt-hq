import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, expect, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ConfirmProvider, useConfirm, type ConfirmRequest } from "../../src/ui/Confirm";
import { Drawer } from "../../src/ui/Drawer";
import { ToastProvider, useToast, type ToastApi } from "../../src/ui/Toast";
import { click, ownClock, tap } from "./clicks";

function Harness({ typed, onResult }: { typed?: string; onResult: (v: boolean) => void }) {
  const confirm = useConfirm();
  return <button onClick={() => void confirm({ title: "Delete?", message: "Gone forever.", confirmLabel: "Delete", typed }).then(onResult)}>open</button>;
}

describe("useConfirm", () => {
  it("resolves true on confirm and false on cancel", async () => {
    const results: boolean[] = [];
    render(<ConfirmProvider><Harness onResult={(v) => results.push(v)} /></ConfirmProvider>);
    fireEvent.click(screen.getByText("open"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByText("open"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(results).toEqual([true, false]);
  });

  it("keeps the confirm button disabled until the typed phrase matches", async () => {
    render(<ConfirmProvider><Harness typed="REPLACE" onResult={() => {}} /></ConfirmProvider>);
    fireEvent.click(screen.getByText("open"));
    const button = (await screen.findByRole("button", { name: "Delete" })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/type REPLACE/i), { target: { value: "REPLACE" } });
    expect(button.disabled).toBe(false);
  });

  it("cancels on Escape", async () => {
    const results: boolean[] = [];
    render(<ConfirmProvider><Harness onResult={(v) => results.push(v)} /></ConfirmProvider>);
    fireEvent.click(screen.getByText("open"));
    await screen.findByRole("alertdialog");
    fireEvent.keyDown(window, { key: "Escape" });
    await new Promise((r) => setTimeout(r, 0));
    expect(results).toEqual([false]);
  });

  it("focuses the typed-phrase input when a phrase is required", async () => {
    render(<ConfirmProvider><Harness typed="RESET" onResult={() => {}} /></ConfirmProvider>);
    fireEvent.click(screen.getByText("open"));
    await screen.findByRole("alertdialog");
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
  });

  it("focuses Cancel when no phrase is required", async () => {
    render(<ConfirmProvider><Harness onResult={() => {}} /></ConfirmProvider>);
    fireEvent.click(screen.getByText("open"));
    await screen.findByRole("alertdialog");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });
});

/** A page that asks. `ask` puts a question on screen and gives back what is called with its answer. */
function page() {
  let confirm!: ReturnType<typeof useConfirm>;
  function Page() {
    confirm = useConfirm();
    return null;
  }
  const { rerender } = render(<ConfirmProvider><Page /></ConfirmProvider>);
  const ask = async (req: Partial<ConfirmRequest> = {}, rightAfter?: () => void) => {
    const answered = vi.fn();
    await act(async () => {
      void confirm({ title: "Delete Sable Media?", message: "This cannot be undone.", confirmLabel: "Delete", ...req }).then(answered);
      rightAfter?.();
    });
    return answered;
  };
  return { ask, leave: () => rerender(<ConfirmProvider>{null}</ConfirmProvider>) };
}
const box = () => screen.getByRole("alertdialog");
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => act(async () => { fireEvent.click(button(name)); });
const escape = () => act(async () => { fireEvent.keyDown(document.activeElement ?? window, { key: "Escape" }); });
const isOff = (name: string) => button(name).disabled || button(name).getAttribute("aria-disabled") === "true";

describe("a question without words of its own", () => {
  const around = (inside: string) =>
    `<div class="modal-backdrop"><div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">${inside}</div></div>`;
  it.each<[string, ConfirmRequest, string]>([
    ["plain", { title: "Delete Sable Media?", message: "This cannot be undone." },
      '<h2 id="confirm-title">Delete Sable Media?</h2><p>This cannot be undone.</p><div class="modal-actions"><button type="button" class="btn">Cancel</button><button type="button" class="btn danger">Confirm</button></div>'],
    ["with a typed word", { title: "Replace everything?", message: "Every record goes.", confirmLabel: "Replace", typed: "REPLACE" },
      '<h2 id="confirm-title">Replace everything?</h2><p>Every record goes.</p><label class="field"><span class="field-label">Type REPLACE to continue</span><input value=""></label><div class="modal-actions"><button type="button" class="btn">Cancel</button><button type="button" class="btn danger" disabled="">Replace</button></div>'],
    ["without danger", { title: "Send it?", message: "Clover Legal gets it.", confirmLabel: "Send", danger: false },
      '<h2 id="confirm-title">Send it?</h2><p>Clover Legal gets it.</p><div class="modal-actions"><button type="button" class="btn">Cancel</button><button type="button" class="btn primary">Send</button></div>'],
  ])("is the box it always was: %s", async (_, req, inside) => {
    await page().ask({ confirmLabel: undefined, ...req });
    expect(box().parentElement!.outerHTML).toBe(around(inside));
  });

  it("stays when the page that asked goes away, and still answers", async () => {
    const { ask, leave } = page();
    const answered = await ask();
    leave();
    await press("Delete");
    expect(answered.mock.calls).toEqual([[true]]);
  });
});

it("stays when text is selected out of it, and is a No with a press that begins beside it", async () => {
  const answered = await page().ask(), beside = box().parentElement!;
  fireEvent.mouseDown(screen.getByText("This cannot be undone.")); await act(async () => { fireEvent.click(beside); });
  expect(answered).not.toHaveBeenCalled();
  fireEvent.mouseDown(beside); await act(async () => { fireEvent.click(beside); });
  expect(answered.mock.calls).toEqual([[false]]);
});

describe("cancelLabel", () => {
  it("stands in place of Cancel and has the focus", async () => {
    await page().ask({ cancelLabel: "Keep it" });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Keep it", "Delete"]);
    expect(document.activeElement).toBe(button("Keep it"));
  });

  it.each<[string, () => Promise<void>]>([
    ["that button", () => press("Keep it")],
    ["Escape", escape],
    ["a click beside the box", () => act(async () => { fireEvent.click(box().parentElement!); })],
  ])("answers false by %s", async (_, leave) => {
    const answered = await page().ask({ cancelLabel: "Keep it" });
    await leave();
    expect(answered.mock.calls).toEqual([[false]]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("also", () => {
  const LABEL = "Download a backup first";
  /** One more step that ends when the test says so. */
  const slow = () => {
    const ends: { resolve: (v?: unknown) => void; reject: (e: Error) => void }[] = [];
    const onPress = vi.fn(() => new Promise<unknown>((resolve, reject) => { ends.push({ resolve, reject }); }));
    return { onPress, ends };
  };
  /** What the browser would write to its console as uncaught. */
  const uncaught = () => {
    const seen = vi.fn();
    const onError = (e: ErrorEvent) => { e.preventDefault(); seen(e.error); };
    window.addEventListener("error", onError);
    process.on("unhandledRejection", seen);
    onTestFinished(() => {
      window.removeEventListener("error", onError);
      process.off("unhandledRejection", seen);
    });
    return seen;
  };
  /** Node tells of an uncaught rejection only after the promises of the moment are done. */
  const later = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  it("stands between the two others and leaves the focus where it was", async () => {
    await page().ask({ cancelLabel: "Keep it", also: { label: LABEL, onPress: () => {} } });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Keep it", LABEL, "Delete"]);
    expect(document.activeElement).toBe(button("Keep it"));
  });

  it("runs on each press and leaves the question open with its typed words", async () => {
    const onPress = vi.fn();
    const answered = await page().ask({ confirmLabel: "Replace", typed: "REPLACE", also: { label: LABEL, onPress } });
    const input = screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(input, { target: { value: "REPL" } });
    fireEvent.click(button(LABEL));
    fireEvent.click(button(LABEL));
    await press(LABEL);
    expect(onPress).toHaveBeenCalledTimes(3);
    expect(answered).not.toHaveBeenCalled();
    expect([screen.getByRole<HTMLInputElement>("textbox").value, isOff("Replace")]).toEqual(["REPL", true]);
    fireEvent.change(input, { target: { value: "REPLACE" } });
    await press(LABEL);
    expect([input.value, isOff("Replace")]).toEqual(["REPLACE", false]);
    await press("Replace");
    expect(answered.mock.calls).toEqual([[true]]);
  });

  it("does not confirm by Enter", async () => {
    const onPress = vi.fn();
    const answered = await page().ask({ also: { label: LABEL, onPress } });
    button(LABEL).focus();
    // jsdom makes no press out of Enter, so the press a browser makes of it is the second line.
    const goesOn = fireEvent.keyDown(button(LABEL), { key: "Enter" });
    if (goesOn) await press(LABEL);
    fireEvent.keyUp(button(LABEL), { key: "Enter" });
    expect([goesOn, onPress.mock.calls.length, button(LABEL).type, button(LABEL).form]).toEqual([true, 1, "button", null]);
    expect(answered).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button(LABEL));
  });

  it("is off while its promise runs, and keeps the focus", async () => {
    const { onPress, ends } = slow();
    const answered = await page().ask({ also: { label: LABEL, onPress } });
    button(LABEL).focus();
    await press(LABEL);
    await press(LABEL);
    expect([onPress.mock.calls.length, isOff(LABEL), isOff("Cancel"), isOff("Delete")]).toEqual([1, true, false, false]);
    // A browser takes the focus from a button with `disabled`, and jsdom does not. So it must not have it.
    expect([button(LABEL).disabled, document.activeElement]).toEqual([false, button(LABEL)]);
    await act(async () => { ends[0]!.resolve(); });
    expect([isOff(LABEL), document.activeElement]).toEqual([false, button(LABEL)]);
    await press(LABEL);
    expect(onPress).toHaveBeenCalledTimes(2);
    expect(answered).not.toHaveBeenCalled();
  });

  it("has the focus after a click too, which Safari and jsdom give to no button", async () => {
    await page().ask({ typed: "REPLACE", also: { label: LABEL, onPress: () => {} } });
    await press(LABEL);
    expect(document.activeElement).toBe(button(LABEL));
  });

  it.each<[string, "resolve" | "reject"]>([["succeeds", "resolve"], ["fails", "reject"]])("keeps the typed word and the focus when a step that takes time %s", async (_, end) => {
    const seen = uncaught();
    const { onPress, ends } = slow();
    const answered = await page().ask({ confirmLabel: "Replace", typed: "REPLACE", also: { label: LABEL, onPress } });
    const input = screen.getByRole<HTMLInputElement>("textbox");
    const now = () => [input.value, document.activeElement, isOff(LABEL), isOff("Replace")];
    fireEvent.change(input, { target: { value: "REPL" } });
    await press(LABEL);
    expect(now()).toEqual(["REPL", button(LABEL), true, true]);
    await act(async () => { ends[0]![end](new Error("no room")); });
    expect(now()).toEqual(["REPL", button(LABEL), false, true]);
    // Someone who goes on typing while it runs is not taken out of the box as it ends.
    await press(LABEL);
    input.focus();
    fireEvent.change(input, { target: { value: "REPLACE" } });
    await act(async () => { ends[1]![end](new Error("no room")); });
    expect(now()).toEqual(["REPLACE", input, false, false]);
    await later();
    expect([box().contains(input), answered.mock.calls, seen.mock.calls]).toEqual([true, [], []]);
  });

  it("says in the console that a step broke before it began, since the caller cannot have said it", async () => {
    const seen = uncaught();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warned.mockRestore());
    const broken = new Error("no such list");
    const answered = await page().ask({ typed: "REPLACE", also: { label: LABEL, onPress: () => { throw broken; } } });
    const input = screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(input, { target: { value: "REPL" } });
    await press(LABEL);
    await later();
    expect(warned.mock.calls).toEqual([[expect.any(String), broken]]);
    expect([input.value, document.activeElement, isOff(LABEL)]).toEqual(["REPL", button(LABEL), false]);
    expect([answered.mock.calls, seen.mock.calls]).toEqual([[], []]);
  });

  it("says in the box that a step broke before it began, until it is pressed again", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warned.mockRestore());
    const { onPress, ends } = slow();
    onPress.mockImplementationOnce(() => { throw new Error("no such list"); });
    const { ask } = page();
    const req = { typed: "REPLACE", also: { label: LABEL, onPress } };
    await ask(req);
    const problem = () => screen.queryAllByRole("alert").map((line) => [box().contains(line), line.textContent]);
    expect(problem()).toEqual([]);
    await press(LABEL);
    expect(problem()).toEqual([[true, "That did not work. Try again."]]);
    // Typing changes nothing about it.
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "REPL" } });
    expect(problem()).toHaveLength(1);
    await press(LABEL);
    expect([problem(), isOff(LABEL)]).toEqual([[], true]);
    // What fails after it began, the caller says.
    await act(async () => { ends[0]!.reject(new Error("no room")); });
    expect([problem(), isOff(LABEL), warned.mock.calls.length]).toEqual([[], false, 1]);
    // Each time it breaks, and never in the next question.
    onPress.mockImplementationOnce(() => { throw new Error("no such list"); });
    await press(LABEL);
    expect([problem().length, warned.mock.calls.length]).toEqual([1, 2]);
    await ask(req);
    expect(problem()).toEqual([]);
  });

  it("says it anew each time a step breaks at once, also twice in a row, so that a screen reader says it too", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warned.mockRestore());
    await page().ask({ also: { label: LABEL, onPress: () => { throw new Error("no such list"); } } });
    const lines: HTMLElement[] = [];
    for (let n = 0; n < 3; n++) {
      await press(LABEL);
      lines.push(screen.getByRole("alert"));
    }
    expect([new Set(lines).size, lines.map((line) => line.isConnected), warned.mock.calls.length]).toEqual([3, [false, false, true], 3]);
  });

  it.each<[string, string | undefined]>([["alone", undefined], ["with a typed word", "REPLACE"]])("moves nothing when that line comes and goes, so that a double click stays on its button: %s", async (_, typed) => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warned.mockRestore());
    const onPress = vi.fn().mockImplementationOnce(() => { throw new Error("no such list"); });
    await page().ask({ typed, also: { label: LABEL, onPress } });
    /** What takes room in the box, and whether the line can be seen. */
    const room = () => [...box().children].map((el) => [el.tagName, el.className, el.textContent]);
    const seen = () => [screen.queryByRole("alert")?.textContent, getComputedStyle(screen.getByText("That did not work. Try again.")).visibility];
    const before = room();
    expect(seen()).toEqual([undefined, "hidden"]);
    await press(LABEL);
    expect([seen(), room()]).toEqual([["That did not work. Try again.", "visible"], before]);
    await press(LABEL);
    expect([seen(), room()]).toEqual([[undefined, "hidden"], before]);
  });

  it.each<[string, number, () => void | Promise<unknown>]>([
    ["throws", 1, () => { throw new Error("no room"); }],
    ["rejects", 0, () => Promise.reject(new Error("no room"))],
    ["rejects after a while", 0, () => new Promise((_, reject) => setTimeout(() => reject(new Error("no room")), 0))],
  ])("stays open and is on again when it %s, with no error left uncaught", async (_, warnings, fails) => {
    const seen = uncaught();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warned.mockRestore());
    const onPress = vi.fn(fails);
    const answered = await page().ask({ also: { label: LABEL, onPress } });
    await press(LABEL);
    await later();
    expect([isOff(LABEL), answered.mock.calls, seen.mock.calls, warned.mock.calls.length]).toEqual([false, [], [], warnings]);
    await press(LABEL);
    await later();
    expect([onPress.mock.calls.length, seen.mock.calls]).toEqual([2, []]);
    await press("Delete");
    expect(answered.mock.calls).toEqual([[true]]);
  });

  it("does not hold up the answer, and is not heard of after it", async () => {
    const seen = uncaught();
    const { onPress, ends } = slow();
    const { ask } = page();
    const answered = await ask({ also: { label: LABEL, onPress } });
    await press(LABEL);
    await escape();
    expect(answered.mock.calls).toEqual([[false]]);
    await act(async () => { ends[0]!.reject(new Error("no room")); });
    await later();
    expect([screen.queryByRole("alertdialog"), seen.mock.calls]).toEqual([null, []]);
  });
});

describe("a message while a question is open", () => {
  /** The two providers as App has them, with the styles of the app. */
  const openWith = async (also?: (toast: ToastApi) => Promise<unknown>) => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = readFileSync("src/styles/app.css", "utf8");
    onTestFinished(() => style.remove());
    const answered = vi.fn();
    let toast!: ToastApi;
    function Page() {
      const confirm = useConfirm();
      toast = useToast();
      const ask = () => confirm({ title: "Replace everything?", message: "Every record goes.", confirmLabel: "Replace", ...(also ? { also: { label: "Download a backup first", onPress: () => also(toast) } } : {}) });
      return <button onClick={() => void ask().then(answered)}>open</button>;
    }
    render(<ToastProvider><ConfirmProvider><Page /></ConfirmProvider></ToastProvider>);
    await press("open");
    return { answered, show: (message: string) => act(async () => { toast.show(message, "error"); }) };
  };
  const looks = (inside: string) => getComputedStyle(screen.getByText(inside).closest(".toasts, .modal-backdrop")!);

  it("stands above it when the extra step says something, at the top, where no answer is", async () => {
    const { answered } = await openWith(async (toast) => {
      toast.show("Could not save the file. Try again.", "error");
      throw new Error("no room");
    });
    await press("Download a backup first");
    const message = looks("Could not save the file. Try again.");
    expect(Number(message.zIndex)).toBeGreaterThan(Number(looks("Every record goes.").zIndex));
    // The box stands in the middle of the window. Its buttons begin at about the middle, and a little above it where each
    // needs a line of its own. So messages that hang from the top and end well before that cover none of them, however
    // many there are.
    expect([message.position, message.top, message.bottom, message.maxHeight]).toEqual(["fixed", "8px", "auto", "38%"]);
    // Too many of them run out over the top of the window. With `overflow: hidden` WebKit scrolls back to an older one.
    expect([message.justifyContent, message.overflow]).toEqual(["flex-end", ""]);
    await act(async () => { fireEvent.click(screen.getByText("Could not save the file. Try again.")); });
    expect([box().textContent!.includes("Every record goes."), answered.mock.calls]).toEqual([true, []]);
  });

  it("stays under a question without an extra step, in its corner", async () => {
    const { show } = await openWith();
    await show("Saved.");
    const message = looks("Saved.");
    expect([message.zIndex, message.bottom, message.top, looks("Every record goes.").zIndex]).toEqual(["50", "16px", "", "60"]);
  });

  it("goes back to its corner when the question is answered", async () => {
    await openWith(async (toast) => { toast.show("Could not save the file. Try again.", "error"); });
    await press("Download a backup first");
    await press("Replace");
    const message = looks("Could not save the file. Try again.");
    expect([message.zIndex, message.bottom, message.top]).toEqual(["50", "16px", ""]);
  });
});

it("stays inside the window and scrolls there when it is a low one", async () => {
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = readFileSync("src/styles/app.css", "utf8");
  onTestFinished(() => style.remove());
  await page().ask();
  const { maxHeight, overflowY } = getComputedStyle(box());
  expect([maxHeight, overflowY]).toEqual(["calc(100% - 16px)", "auto"]);
});

describe("a second question while one is open", () => {
  it("answers the first with false and stands in its place", async () => {
    const { ask } = page();
    const first = await ask();
    const second = await ask({ title: "Delete Oakline?" });
    expect([first.mock.calls, second.mock.calls]).toEqual([[[false]], []]);
    expect(screen.getAllByRole("alertdialog").map((b) => b.querySelector("h2")!.textContent)).toEqual(["Delete Oakline?"]);
    await press("Delete");
    expect([first.mock.calls, second.mock.calls]).toEqual([[[false]], [[true]]]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("takes the focus from the first, so that an Enter meant for that one does not confirm this one", async () => {
    const { ask } = page();
    await ask();
    button("Delete").focus();
    await ask({ title: "Delete Oakline?" });
    expect(document.activeElement).toBe(button("Cancel"));
  });

  it("starts with nothing typed and its own third button on, also when the first one's still runs", async () => {
    const { ask } = page();
    const ends: (() => void)[] = [];
    const req = { typed: "REPLACE", also: { label: "Save a copy", onPress: () => new Promise<void>((r) => { ends.push(r); }) } };
    await ask(req);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "REPLACE" } });
    await press("Save a copy");
    await ask(req);
    const input = screen.getByRole<HTMLInputElement>("textbox");
    expect([input.value, document.activeElement, isOff("Delete"), isOff("Save a copy")]).toEqual(["", input, true, false]);
    await press("Save a copy");
    await act(async () => { ends[0]!(); });
    expect(isOff("Save a copy")).toBe(true); // its own still runs
    await act(async () => { ends[1]!(); });
    expect(isOff("Save a copy")).toBe(false);
  });

  it("is not taken away by a press on the first that comes before it is on screen", async () => {
    const { ask } = page();
    const first = await ask();
    const second = await ask({ title: "Delete Oakline?" }, () => { fireEvent.click(button("Delete")); });
    expect([first.mock.calls, second.mock.calls]).toEqual([[[false]], []]);
    expect(box().querySelector("h2")!.textContent).toBe("Delete Oakline?");
  });

  it("answers only the open one by Escape", async () => {
    const { ask } = page();
    const [first, second] = [await ask(), await ask()];
    await escape();
    expect([first.mock.calls, second.mock.calls]).toEqual([[[false]], [[false]]]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("a key that goes on while a question comes and goes", () => {
  const NOON = Date.parse("2026-12-27T12:00:00.000Z");
  const answers: boolean[] = [];
  const heard = vi.fn();
  let ask!: (also?: ConfirmRequest["also"]) => void;
  /** A page with a button that asks, and with more that can have the focus when something else does. */
  function Asks() {
    const confirm = useConfirm();
    ask = (also) => void confirm({ title: "Delete it?", message: "It will be gone.", confirmLabel: "Delete", also }).then((answer) => answers.push(answer));
    return (
      <>
        <button type="button" onClick={() => ask()}>Ask</button>
        <a href="#/companies">Oakline</a>
        <textarea aria-label="Notes" />
        <article tabIndex={0} onKeyDown={heard}>Fernway</article>
      </>
    );
  }
  beforeEach(() => {
    answers.length = 0;
    heard.mockClear();
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    render(<ConfirmProvider><Asks /></ConfirmProvider>);
  });
  afterEach(() => { vi.useRealTimers(); });
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const isOpen = () => screen.queryByRole("alertdialog") !== null;
  /** What a browser does with a key: what has the focus hears it, and Enter or Space presses a button unless that is prevented.
   * Gives whether it was not. */
  const send = async (key: string, repeat: boolean) => {
    const on = document.activeElement!;
    let goesOn = false;
    await act(async () => {
      goesOn = fireEvent.keyDown(on, { key, repeat });
      if (goesOn && on.matches("button") && ["Enter", " "].includes(key)) fireEvent.click(on);
    });
    return goesOn;
  };
  const down = (key = "Enter") => send(key, false);
  /** How many of ten repeats still did something. */
  const hold = async (key = "Enter") => { let n = 0; for (let i = 0; i < 10; i++) { later(90); if (await send(key, true)) n++; } return n; };

  it("asks once and answers once, however long Enter is held down", async () => {
    button("Ask").focus();
    expect([await down(), await hold(), isOpen(), document.activeElement, answers]).toEqual([true, 0, true, button("Cancel"), []]);
    expect([await down(), await hold(), isOpen(), document.activeElement, answers]).toEqual([true, 0, false, button("Ask"), [false]]);
    expect([await down(), isOpen()]).toEqual([true, true]); // a press of its own
    button("Delete").focus();
    expect([await down(), await hold(), isOpen(), document.activeElement, answers]).toEqual([true, 0, false, button("Ask"), [false, true]]);
  });

  it.each([["a link", () => screen.getByRole("link")], ["a text", () => screen.getByRole("textbox")], ["a card with keys of its own", () => screen.getByRole("article")]])("does nothing to %s that gets the focus back while Enter is held down", async (_what, asker) => {
    asker().focus();
    await act(async () => ask());
    expect([await down(), document.activeElement, await hold(), heard.mock.calls.length]).toEqual([true, asker(), 0, 0]);
  });

  it("lets Enter go on in the text where it went down, and any other key everywhere", async () => {
    screen.getByRole("textbox").focus();
    expect([await down(), await hold(), await down(" "), await hold(" ")]).toEqual([true, 10, true, 10]);
    button("Ask").focus();
    expect(await hold("ArrowDown")).toBe(10);
  });

  it.each(["Enter", " "].flatMap((key) => ["Cancel", "Delete"].map((answer) => [key, answer])))("takes a second \"%s\" right after one on %s for the same press", async (key, answer) => {
    button("Ask").focus();
    await down();
    later(600);
    button(answer).focus();
    await down(key);
    for (const ms of [0, 300, 299]) { later(ms); expect([await down(key), isOpen()], `${ms} ms more`).toEqual([false, false]); }
    later(1);
    expect([await down(key), isOpen()]).toEqual([true, true]);
  });

  it.each(["Enter", " "].flatMap((key) => ["Ask", "Notes"].map((asker) => [key, asker])))("takes a second \"%s\" that is held down past that time for the same press until it is up, on %s", async (key, asker) => {
    const on = asker === "Ask" ? button("Ask") : screen.getByRole("textbox");
    on.focus();
    await act(async () => ask());
    await down(key);
    later(130);
    expect([document.activeElement, await down(key), await hold(key), isOpen()]).toEqual([on, false, 0, false]); // for 900 ms
    expect([await down("Shift"), await hold(key), isOpen()]).toEqual([true, 0, false]); // the first key is still down
    expect([await down(key), isOpen()]).toEqual([true, asker === "Ask"]);
    if (asker === "Notes") expect(await hold(key)).toBe(10); // a new press goes on in a text
  });

  /** Holds Space down for so long on a computer that repeats no keys. A browser presses the button only as the key comes up. */
  const space = async (ms = 0) => {
    const on = document.activeElement!;
    let goesOn = false;
    await act(async () => { goesOn = fireEvent.keyDown(on, { key: " " }); });
    later(ms);
    await act(async () => { fireEvent.keyUp(on, { key: " " }); if (goesOn && on.matches("button")) fireEvent.click(on); });
    return goesOn;
  };
  it.each(["Cancel", "Delete"])("counts the time of a Space on %s from when it comes up", async (answer) => {
    button("Ask").focus();
    expect([await space(), isOpen()]).toEqual([true, true]);
    later(5000); button(answer).focus();
    expect([await space(650), isOpen(), answers.length]).toEqual([true, false, 1]);
    later(100); expect([await space(650), isOpen()]).toEqual([false, false]);
    // The one that was stopped begins no time of its own.
    expect([await space(), isOpen()]).toEqual([true, true]);
    later(5000); button(answer).focus(); await space(650);
    later(599); expect([await space(), isOpen()]).toEqual([false, false]);
    later(1); expect([await space(), isOpen()]).toEqual([true, true]);
  });
  it.each(["Enter", " "])("lets another key go on that is held down after a \"%s\" that was stopped", async (key) => {
    screen.getByRole("textbox").focus();
    await act(async () => ask());
    await down(key);
    expect([document.activeElement, await down(key)]).toEqual([screen.getByRole("textbox"), false]);
    for (const other of ["Backspace", "ArrowLeft"]) expect([await down(other), await hold(other)], other).toEqual([true, 10]);
  });

  it("presses a button once that keeps the focus, such as the one more step of a question", async () => {
    const onPress = vi.fn();
    await act(async () => ask({ label: "Save a copy", onPress }));
    button("Save a copy").focus();
    expect([await down(), await hold(), document.activeElement, onPress.mock.calls.length]).toEqual([true, 0, button("Save a copy"), 1]);
  });

  it("keeps the second one from the answers of a question that follows, and neither from those of the same nor from a message above it", async () => {
    await act(async () => ask({ label: "Save a copy", onPress: () => {} }));
    screen.getByRole("link").focus(); // stands for a button of a message
    expect([await down(), await down()]).toEqual([true, true]);
    button("Save a copy").focus();
    await down();
    button("Delete").focus();
    expect([await down(), answers]).toEqual([true, [true]]);
    await act(async () => ask());
    expect([document.activeElement, await down(), isOpen(), answers]).toEqual([button("Cancel"), false, true, [true]]);
  });

  it("takes no space for a second one that is typed into the text right after an answer", async () => {
    screen.getByRole("textbox").focus();
    for (const [answer, typed] of [["Enter", [" "]], ["Enter", ["I", " "]], ["Enter", ["I", "Enter"]], [" ", ["I", " "]]] as const) {
      await act(async () => ask());
      await down(answer);
      expect(document.activeElement).toBe(screen.getByRole("textbox"));
      for (const key of typed) expect(await down(key), `${answer}, ${typed}`).toBe(true);
    }
  });

  it("takes nothing for a second one after Escape, or when the clock was set back", async () => {
    button("Ask").focus();
    await down();
    await escape();
    expect(await down("Escape")).toBe(true); // it closes the record that asked
    expect([await down(), isOpen()]).toEqual([true, true]);
    await down();
    later(-3_600_000);
    expect([await down(), isOpen(), answers]).toEqual([true, true, [false, false]]);
  });
});

describe("the second click of a double one", () => {
  /** A button that asks, and what the answers were. */
  const show = () => { const onResult = vi.fn(); render(<ConfirmProvider><Harness onResult={onResult} /></ConfirmProvider>); return onResult; };

  it("answers no question that the first one asked, neither on an answer nor beside the box", async () => {
    const onResult = show();
    await click(screen.getByText("open"));
    for (const el of [button("Delete"), button("Cancel"), box(), box().parentElement!]) await click(el, 2);
    expect([onResult.mock.calls.length, screen.queryAllByRole("alertdialog").length]).toEqual([0, 1]);
    await click(button("Delete"));
    expect([onResult.mock.calls, screen.queryByRole("alertdialog")]).toEqual([[[true]], null]);
  });
  it("counts where both began in it, and each question is a new one", async () => {
    const onResult = show();
    await click(screen.getByText("open")); await click(box()); await click(box().parentElement!, 2);
    expect(onResult.mock.calls).toEqual([[false]]);
    await click(screen.getByText("open")); await click(box().parentElement!, 2);
    expect([onResult.mock.calls.length, screen.queryAllByRole("alertdialog").length]).toEqual([1, 1]);
  });
  it("leaves a record alone that the question lay over: the first one was the answer", async () => {
    const onClose = vi.fn();
    render(<ConfirmProvider><Drawer open title="T" onClose={onClose}><Harness onResult={() => {}} /></Drawer></ConfirmProvider>);
    await click(screen.getByText("open")); await click(button("Cancel")); await click(screen.getByRole("dialog").parentElement!, 2);
    expect(onClose).not.toHaveBeenCalled();
    await click(screen.getByRole("dialog").parentElement!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("leaves a page alone that the question lay over", async () => {
    const onResult = show();
    for (const answer of ["Cancel", "Delete"]) { await click(screen.getByText("open")); await click(button(answer)); await click(screen.getByText("open"), 2); }
    expect([onResult.mock.calls, screen.queryByRole("alertdialog")]).toEqual([[[false], [true]], null]);
  });

  describe("of a finger, whatever the browser counts it as", () => {
    beforeEach(() => { ownClock(); });
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    it("answers no question that the first one asked", async () => {
      const onResult = show();
      await wait(5000); await tap(screen.getByText("open")); await wait(499);
      for (const nth of [1, 2, 3]) for (const el of [button("Delete"), button("Cancel"), box().parentElement!]) await tap(el, [0, 0], nth);
      expect([onResult.mock.calls.length, screen.queryAllByRole("alertdialog").length]).toEqual([0, 1]);
      await wait(500); await tap(button("Delete"));
      expect([onResult.mock.calls, screen.queryByRole("alertdialog")]).toEqual([[[true]], null]);
    });
    it("leaves a record alone that the question lay over, however long that is open", async () => {
      const pressed = vi.fn(), onClose = vi.fn();
      render(<ConfirmProvider><Drawer open title="T" onClose={onClose}><Harness onResult={() => {}} /><button onClick={pressed}>Weaknesses</button></Drawer></ConfirmProvider>);
      await wait(5000); await tap(screen.getByText("open")); await wait(5000);
      await tap(button("Cancel")); await wait(150);
      for (const nth of [1, 2]) { await tap(button("Weaknesses"), [0, 0], nth); await tap(screen.getByRole("dialog").parentElement!, [0, 0], nth); }
      expect([pressed.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 0]);
      await wait(500); await tap(button("Weaknesses"));
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    it("presses a box to tick each time that is tapped soon after an answer, where that was not", async () => {
      render(<ConfirmProvider><Harness onResult={() => {}} /><input type="checkbox" /></ConfirmProvider>);
      const ticked = () => screen.getByRole<HTMLInputElement>("checkbox").checked, tick = () => tap(screen.getByRole("checkbox"), [200, 163]); // 63 px below the answer
      await wait(5000); await tap(screen.getByText("open")); await wait(5000); await tap(button("Cancel"), [200, 100]);
      await wait(150); await tick(); expect(ticked()).toBe(true);
      await wait(250); await tick(); expect(ticked()).toBe(false);
    });
  });
});
