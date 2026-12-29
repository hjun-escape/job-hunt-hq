import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { makeDeadline, makeZoned, toLocalInputValue } from "../../src/domain/dates";
import { DeadlineField } from "../../src/features/applications/DeadlineField";
import { DateField, NumberField } from "../../src/ui/fields";
import { ToastProvider } from "../../src/ui/Toast";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";
import { browserBox } from "./browserBox";

const HOME = "America/Toronto";
const FINISH = "Not saved yet. Type the full date and year.";
type Save = (text: string) => Promise<boolean>;
interface Kind {
  label: string;
  /** The day as this box holds it. */
  at: (day: string) => string;
  /** The field showing `text`, "" for none; its saves arrive as such text too. */
  field: (text: string, save: Save) => ReactNode;
}
const day = (value: string) => value;
const time = (value: string) => `${value}T10:00`;
const kinds: [string, Kind][] = [
  ["DateField", { label: "Date", at: day, field: (text, save) => <DateField label="Date" value={text} onCommit={save} /> }],
  ["DeadlineField for a day", {
    label: "Deadline date", at: day,
    field: (text, save) => <DeadlineField value={text ? makeDeadline(text, "Asia/Seoul", true) : undefined} homeTz={HOME} onCommit={(d) => save(d ? toLocalInputValue(d.at, d.tz, true) : "")} />,
  }],
  ["DeadlineField with a time", {
    label: "Deadline date and time", at: time,
    field: (text, save) => <DeadlineField value={text ? makeDeadline(text, "Asia/Seoul", false) : { at: "", tz: HOME, dateOnly: false }} homeTz={HOME} onCommit={(d) => save(d ? toLocalInputValue(d.at, d.tz, false) : "")} />,
  }],
  ["ZonedTimeField", {
    label: "Scheduled date and time", at: time,
    field: (text, save) => <ZonedTimeField label="Scheduled" value={text ? makeZoned(text, "Asia/Seoul") : undefined} homeTz={HOME} onCommit={(z) => save(z ? toLocalInputValue(z.at, z.tz, false) : "")} />,
  }],
];

describe.each(kinds)("%s", (_name, { label, at, field }) => {
  function mount(start: string) {
    const sent: { text: string; finish: (ok: boolean) => void }[] = [];
    const save: Save = (text) => new Promise((finish) => { sent.push({ text, finish }); });
    const page = (text: string | null) => <ToastProvider>{text === null ? null : field(text, save)}</ToastProvider>;
    const { rerender } = render(page(start));
    const store = (text: string) => rerender(page(text));
    return {
      ...browserBox(screen.getByLabelText(label) as HTMLInputElement),
      store,
      leave: () => act(async () => { rerender(page(null)); }),
      land: (n: number) => act(async () => { store(sent[n].text); sent[n].finish(true); }),
      texts: () => sent.map((s) => s.text),
      message: () => screen.getByRole("status").textContent,
    };
  }
  const stored = at("2026-10-01");

  it("keeps the stored date while another is half typed, and says it is not saved once the person is done", async () => {
    const f = mount(stored);
    f.half("2027-");
    expect(screen.queryByText(FINISH)).toBeNull();
    await f.blur();
    f.store(stored); // anything else that makes the page render again
    expect(f.shown()).toBe("2027-");
    expect(screen.getByText(FINISH)).toBeTruthy();
    f.whole(at("2027-02-03"));
    expect(screen.queryByText(FINISH)).toBeNull();
    expect(f.texts()).toEqual([at("2027-02-03")]);
  });

  it("saves nothing when the page leaves a half-typed date, and says so", async () => {
    for (const start of [stored, ""]) {
      const f = mount(start);
      f.half("2027-");
      await f.leave();
      expect(f.texts()).toEqual([]);
      expect(f.message()).toMatch(/^What you typed in "(Date|Deadline|Scheduled)" was not saved\.$/);
      document.body.innerHTML = "";
    }
  });

  it("removes the stored date once it has been cleared to the last part, which no event reports", async () => {
    const f = mount(stored);
    f.half("2026-");
    f.empty();
    expect(f.texts()).toEqual([]);
    await f.blur();
    expect(f.texts()).toEqual([""]);
    await f.land(0);
    expect(f.shown()).toBe("");
  });

  it("does the same when the page leaves a cleared date", async () => {
    const f = mount(stored);
    f.half("2026-");
    f.empty();
    await f.leave();
    expect(f.texts()).toEqual([""]);
    expect(f.message()).toBe("");
  });

  it("has nothing to save when a date begun in an empty box is cleared again", async () => {
    const f = mount("");
    f.half("2026-");
    await f.blur();
    expect(screen.getByText(FINISH)).toBeTruthy();
    f.empty();
    await f.blur();
    expect(screen.queryByText(FINISH)).toBeNull();
    expect(f.texts()).toEqual([]);
    f.store(stored);
    expect(f.shown()).toBe(stored);
  });

  it("does not wipe a date begun in an empty box when one is stored from elsewhere or a save lands", async () => {
    const f = mount("");
    f.half("2027-");
    f.store(stored);
    expect(f.shown()).toBe("2027-");
    document.body.innerHTML = "";
  });

  it("does not wipe a half-typed date when a save lands", async () => {
    const f = mount("");
    f.whole(at("2027-02-03"));
    f.half("2027-0");
    await f.land(0);
    expect(f.shown()).toBe("2027-0");
    expect(f.texts()).toEqual([at("2027-02-03")]);
  });

  // Typing 27 for the year gives the box the year 0002 and then 0027, as typing 2027 does on its way.
  it.each(["blur", "enter", "leave"] as const)("takes a two-digit year for one of this century on %s, not before", async (how) => {
    const f = mount(stored);
    for (const text of ["0002-02-03", "0027-02-03"]) f.whole(at(text));
    expect(f.shown()).toBe(at("0027-02-03"));
    expect(f.texts()).toEqual([]);
    if (how === "enter") fireEvent.keyDown(f.input, { key: "Enter" });
    else await f[how]();
    expect(f.texts()).toEqual([at("2027-02-03")]);
    if (how !== "leave") expect(f.shown()).toBe(at("2027-02-03"));
    expect(screen.queryByText(FINISH)).toBeNull();
    expect(f.message()).toBe("");
  });

  it("shows the whole year, and saves nothing, when a two-digit year is the stored one", async () => {
    const f = mount(stored);
    f.whole(at("0026-10-01"));
    await f.blur();
    expect(f.shown()).toBe(stored);
    expect(f.texts()).toEqual([]);
  });

  it("waits while the person looks at another window, and goes on from there", async () => {
    const f = mount(stored);
    f.whole(at("0020-10-01"));
    await f.leaveWindow();
    expect(f.shown()).toBe(at("0020-10-01"));
    f.whole(at("0202-10-01"));
    await f.leaveWindow();
    expect(screen.queryByText(FINISH)).toBeNull();
    f.whole(at("2027-10-01"));
    expect(f.texts()).toEqual([at("2027-10-01")]);
    f.half("2027-0");
    await f.leaveWindow(at("2027-01-01"));
    expect(f.texts()).toHaveLength(1);
    expect(f.shown()).toBe(at("2027-01-01"));
    f.whole(at("2027-05-01"));
    expect(f.texts()).toEqual([at("2027-10-01"), at("2027-05-01")]);
  });

  it.each(["blur", "leave"] as const)("saves what waited for another window once the person is done with it, on %s", async (how) => {
    const f = mount(stored);
    f.whole(at("0027-10-01"));
    await f.leaveWindow();
    expect(f.texts()).toEqual([]);
    await f[how]();
    expect(f.texts()).toEqual([at("2027-10-01")]);
  });

  it("saves a date that the browser completed for another window only once the person leaves the box with it", async () => {
    for (const [how, start] of [["blur", stored], ["enter", stored], ["leave", stored], ["leave", ""]] as const) {
      const f = mount(start);
      fireEvent.keyDown(f.input, { key: "0" });
      f.half("2027-0");
      await f.leaveWindow(at("2027-01-01"));
      await f.leaveWindow();
      if (how === "enter") fireEvent.keyDown(f.input, { key: "Enter" });
      else await f[how]();
      expect([how, f.texts()]).toEqual([how, how === "leave" ? [] : [at("2027-01-01")]]);
      expect(f.message()).toMatch(how === "leave" ? /^What you typed in "(Date|Deadline|Scheduled)" was not saved: "2027-01-01( 10:00)?"\.CopyDismiss$/ : /^$/);
      document.body.innerHTML = "";
    }
  });

  it("saves a whole date that a tool puts in the box while another window is in front, as it does any other", () => {
    for (const start of [stored, ""]) {
      const f = mount(start);
      f.input.focus();
      const away = vi.spyOn(document, "hasFocus").mockReturnValue(false);
      f.whole(at("2027-02-03"));
      away.mockRestore();
      expect(f.texts()).toEqual([at("2027-02-03")]);
      document.body.innerHTML = "";
    }
  });

  it.each(["blur", "leave"] as const)("does not save a date over one that was stored elsewhere meanwhile, and says so on %s", async (how) => {
    const other = at("2026-12-24");
    const said = /^"(Date|Deadline|Scheduled)" changed elsewhere while you were typing\. Not saved: "2027-/;
    const ways: ((f: ReturnType<typeof mount>) => Promise<void> | void)[] = [
      (f) => { f.whole(at("0027-10-01")); f.store(other); },
      // Typed to the end over the change, and not changed under the person's hands.
      (f) => { f.half("2027-"); f.store(other); f.whole(at("2027-02-03")); expect(f.shown()).toBe(at("2027-02-03")); },
    ];
    if (how === "blur") ways.push(async (f) => { f.half("2027-0"); await f.leaveWindow(at("2027-01-01")); f.store(other); });
    for (const way of ways) {
      const f = mount(stored);
      await way(f);
      expect(f.message()).toBe("");
      await f[how]();
      expect(f.texts()).toEqual([]);
      expect(f.message()).toMatch(said);
      if (how === "blur") expect(f.shown()).toBe(other);
      expect(screen.queryByText(/Not saved yet/)).toBeNull();
      document.body.innerHTML = "";
    }
  });

  it("goes on asking for a half-typed date to be finished when one was stored elsewhere meanwhile", async () => {
    const f = mount(stored);
    f.half("2027-");
    f.store("");
    await f.blur();
    expect(f.shown()).toBe("2027-");
    expect(screen.getByText(FINISH)).toBeTruthy();
    await f.leave();
    expect(f.texts()).toEqual([]);
    expect(f.message()).toMatch(/^What you typed in .* was not saved\.$/);
  });

  // Chrome then gives an empty value without `badInput`, as for an empty box.
  it("does not take a box with only a 0 in it for a cleared one", async () => {
    const f = mount(stored);
    f.half("2026-");
    f.empty();
    fireEvent.keyDown(f.input, { key: "0" });
    fireEvent.keyDown(f.input, { key: "Meta" }); // on the way to the browser's Back
    await f.leave();
    expect(f.texts()).toEqual([]);
    expect(f.message()).toMatch(/was not saved/);
  });

  it("takes it for a cleared one when the 0 is erased too, or when the date was removed elsewhere", async () => {
    const f = mount(stored);
    f.half("2026-");
    f.empty();
    for (const key of ["0", "Backspace"]) fireEvent.keyDown(f.input, { key });
    await f.blur();
    expect(f.texts()).toEqual([""]);
    document.body.innerHTML = "";
    const g = mount("");
    fireEvent.keyDown(g.input, { key: "3" });
    g.whole(stored);
    await g.land(0);
    fireEvent.keyDown(g.input, { key: "3" }); // over the same 3, which is no change
    g.store("");
    await g.blur();
    expect(screen.queryByText(FINISH)).toBeNull();
    expect(g.texts()).toEqual([stored]);
  });

  it.each(["metaKey", "ctrlKey", "altKey"])("does not take a digit pressed with %s for typing, which goes to another tab or zooms", async (held) => {
    const f = mount(stored);
    f.half("2026-");
    f.empty();
    fireEvent.keyDown(f.input, { key: "2", [held]: true });
    await f.blur();
    expect(f.texts()).toEqual([""]);
    document.body.innerHTML = "";
    const g = mount("");
    fireEvent.keyDown(g.input, { key: "0", [held]: true });
    await g.blur();
    expect(screen.queryByText(FINISH)).toBeNull();
    await g.leave();
    expect(g.message()).toBe("");
  });

  // In Chrome and WebKit, Backspace erases a part of the date whatever is held down with it.
  it.each<[string, unknown[]]>([["2", []], ["Backspace", [""]]])("still knows of a 0 typed before Cmd and %s", async (key, saved) => {
    const f = mount(stored);
    f.half("2026-");
    f.empty();
    fireEvent.keyDown(f.input, { key: "0" });
    fireEvent.keyDown(f.input, { key, metaKey: true });
    await f.blur();
    expect(f.texts()).toEqual(saved);
  });

  /** What takes up room in the field. A `.field-note` does not. */
  const room = () => [...(screen.getByLabelText(label).closest(".field") as Element).children].filter((el) => !el.classList.contains("field-note")).map((el) => el.className);

  it("leaves everything below it where it is when a hint comes or goes", async () => {
    const f = mount("");
    const before = room();
    f.half("2027-");
    await f.blur();
    expect(screen.getByText(FINISH)).toBeTruthy();
    expect(room()).toEqual(before);
    f.whole(at("2027-02-03"));
    expect(room()).toEqual(before);
    await f.land(0);
    expect(room()).toEqual(before);
  });

  // On a narrow screen that text takes two lines, and a hint in its place only one.
  it("leaves the line with the stored date as it is while a hint is there", async () => {
    const f = mount(stored);
    const line = () => (screen.getByLabelText(label).closest(".field") as Element).querySelector(".field-hint:not(.field-note)")?.textContent;
    const before = line();
    f.half("2027-");
    await f.blur();
    expect(screen.getByText(FINISH)).toBeTruthy();
    expect(line()).toBe(before);
  });

  it.each(["0001", "0009", "0100", "0202", "0999"])("does not guess what the year %s was meant to be", async (year) => {
    const f = mount(stored);
    f.whole(at(`${year}-02-03`));
    expect(screen.queryByText(FINISH)).toBeNull();
    await f.blur();
    expect(f.shown()).toBe(at(`${year}-02-03`));
    expect(screen.getByText(FINISH)).toBeTruthy();
    expect(f.texts()).toEqual([]);
    await f.leave();
    expect(f.texts()).toEqual([]);
    expect(f.message()).toContain(` was not saved: "${at(`${year}-02-03`).replace("T", " ")}".CopyDismiss`);
  });

  it("leaves a date alone that is only looked at, also one stored with a two-digit year", async () => {
    for (const text of [stored, at("0027-02-03"), ""]) {
      const f = mount(text);
      await f.blur();
      await f.leave();
      expect(f.texts()).toEqual([]);
      expect(f.message()).toBe("");
      document.body.innerHTML = "";
    }
  });
});

describe("DateField with a stored date the box cannot show", () => {
  it.each([
    ["12/20/2026", "12/20/2026"], ["next Friday", "next Friday"], ["2026-02-30", "2026-02-30"], ["2026-12-20T10:00:00.000Z", "2026-12-20T10:00:00.000Z"],
    [20261220, "20261220"], [{ seconds: 1789000000 }, '{"seconds":1789000000}'],
  ])("says what is stored for %o, until another date is", async (value, text) => {
    const onCommit = vi.fn(async () => true);
    const field = (now: unknown) => <DateField label="Date" value={now as string} onCommit={onCommit} />;
    const { rerender } = render(field(value));
    const said = `Stored as "${text}", which this box cannot show.`;
    expect(screen.getByText(said)).toBeTruthy();
    const box = browserBox(screen.getByLabelText("Date") as HTMLInputElement);
    box.half("2026-1");
    rerender(field(value)); // anything else that makes the page render again
    expect(box.shown()).toBe("2026-1");
    await box.blur();
    expect(screen.getByText(FINISH)).toBeTruthy();
    box.whole("2026-12-20");
    expect(onCommit.mock.calls).toEqual([["2026-12-20"]]);
    await act(async () => rerender(field("2026-12-20")));
    expect(screen.queryByText(/Stored as|Not saved/)).toBeNull();
    expect(box.shown()).toBe("2026-12-20");
  });

  function mount(start = "12/20/2026") {
    const finish: ((ok: boolean) => void)[] = [];
    const onCommit = vi.fn((_date: string) => new Promise<boolean>((done) => { finish.push(done); }));
    const field = (value: string) => <DateField label="Date" value={value} onCommit={onCommit} />;
    const { rerender } = render(field(start));
    const box = browserBox(screen.getByLabelText("Date") as HTMLInputElement);
    const answer = (n: number, ok: boolean) => act(async () => { if (ok) rerender(field(onCommit.mock.calls[n][0])); finish[n](ok); });
    return { box, answer, saved: () => onCommit.mock.calls.map(([date]) => date) };
  }

  it.each(["12/20/2026", "2026-12-20T10:00:00.000Z"])("keeps %s when the box is empty again, on a later visit too", async (start) => {
    const { box, saved } = mount(start);
    box.half("2");
    await box.blur();
    expect(screen.getByText(FINISH)).toBeTruthy();
    box.empty();
    await box.blur();
    expect(screen.getByText(`Stored as "${start}", which this box cannot show.`)).toBeTruthy();
    expect(saved()).toEqual([]);
  });

  it("keeps it when the save of a new date failed and that date is erased again", async () => {
    const { box, answer, saved } = mount();
    box.whole("2026-12-21");
    await answer(0, false);
    box.empty();
    await box.blur();
    expect(saved()).toEqual(["2026-12-21"]);
    expect(screen.queryByText(/Not saved/)).toBeNull();
  });

  it("removes the new date when that is erased, also before its save has landed", async () => {
    for (const landed of [true, false]) {
      const { box, answer, saved } = mount();
      box.whole("2026-12-21");
      if (landed) await answer(0, true);
      box.half("2026-");
      box.empty();
      await box.blur();
      expect(saved()).toEqual(["2026-12-21", ""]);
      if (!landed) await answer(0, true);
      await answer(1, true);
      expect(box.shown()).toBe("");
      expect(screen.queryByText(/Stored as|Not saved/)).toBeNull();
      document.body.innerHTML = "";
    }
  });

  it("says nothing about a date the box shows, or about none", () => {
    render(<><DateField label="A" value="2026-12-20" onCommit={() => {}} /><DateField label="B" value="" onCommit={() => {}} /></>);
    expect(screen.queryByText(/Stored as/)).toBeNull();
  });
});

it("DateField does not remove a stored date it cannot show when it is only looked at", async () => {
  const onCommit = vi.fn();
  const { rerender } = render(<DateField label="Date" value="12/20/2026" onCommit={onCommit} />);
  await browserBox(screen.getByLabelText("Date") as HTMLInputElement).blur();
  rerender(<p />);
  expect(onCommit).not.toHaveBeenCalled();
});

describe("NumberField", () => {
  it("keeps the stored number while another is half typed, such as 12e or a lone minus", async () => {
    const onCommit = vi.fn();
    render(<NumberField label="Min" value={5} onCommit={onCommit} />);
    const box = browserBox(screen.getByLabelText("Min") as HTMLInputElement);
    box.half("12e");
    await box.blur();
    expect(onCommit).not.toHaveBeenCalled();
    expect(box.shown()).toBe("12e");
    expect(screen.getByText("Not saved yet. Finish the number.")).toBeTruthy();
    box.empty();
    fireEvent.keyDown(box.input, { key: "Enter" });
    expect(onCommit.mock.calls).toEqual([[null]]);
  });

  it("saves nothing when the page leaves a half-typed one, and says so, but not what that was, since the browser does not tell", async () => {
    const onCommit = vi.fn();
    const { rerender } = render(<ToastProvider><NumberField label="Min" value={5} onCommit={onCommit} /></ToastProvider>);
    browserBox(screen.getByLabelText("Min") as HTMLInputElement).half("12e");
    await act(async () => { rerender(<ToastProvider>{null}</ToastProvider>); });
    expect([onCommit.mock.calls, screen.getByRole("status").textContent]).toEqual([[], 'What you typed in "Min" was not saved.']);
  });
});

describe("NumberField with something stored that the box cannot show", () => {
  const saidOf = (text: string) => `Stored as "${text}", which this box cannot show.`;
  function mount(start: unknown) {
    const finish: ((ok: boolean) => void)[] = [];
    const onCommit = vi.fn((_value: number | null) => new Promise<boolean>((done) => { finish.push(done); }));
    const field = (value: unknown) => <NumberField label="Min" value={value as number} onCommit={onCommit} />;
    const { rerender } = render(field(start));
    const box = browserBox(screen.getByLabelText("Min") as HTMLInputElement);
    const store = (value: unknown) => rerender(field(value));
    const answer = (n: number, ok: boolean) => act(async () => { if (ok) store(onCommit.mock.calls[n][0]); finish[n](ok); });
    return { box, store, answer, saved: () => onCommit.mock.calls.map(([value]) => value) };
  }

  it.each([
    ["30 days", "30 days"], ["120k", "120k"], ["1,000", "1,000"], ["0x1F", "0x1F"], ["1e999", "1e999"], [true, "true"], [{ min: 5 }, '{"min":5}'],
  ])("says what is stored for %o, and keeps it until there is a new number", async (value, text) => {
    const { box, answer, saved } = mount(value);
    expect(screen.getByText(saidOf(text))).toBeTruthy();
    await box.blur();
    for (const typed of ["-", "5"]) {
      if (typed === "-") {
        box.half(typed);
        await box.blur(); // the next visit finds it half typed
        expect(screen.getByText("Not saved yet. Finish the number.")).toBeTruthy();
      } else box.whole(typed);
      box.empty();
      await box.blur();
      expect(saved()).toEqual([]);
      expect(screen.getByText(saidOf(text))).toBeTruthy();
    }
    box.whole("30");
    await box.blur();
    await answer(0, true);
    expect(saved()).toEqual([30]);
    expect(box.shown()).toBe("30");
    expect(screen.queryByText(/Stored as|Not saved/)).toBeNull();
  });

  it("keeps it when the save of a new number failed and that number is erased again", async () => {
    const { box, answer, saved } = mount("30 days");
    box.whole("30");
    await box.blur();
    await answer(0, false);
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    box.empty();
    await box.blur();
    expect(saved()).toEqual([30]);
    expect(screen.getByText(saidOf("30 days"))).toBeTruthy();
  });

  it("keeps it too when it is stored elsewhere after the box was erased", async () => {
    const { box, store, saved } = mount(5);
    box.empty();
    store("30 days");
    await box.blur();
    expect(saved()).toEqual([]);
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
  });

  it("removes the new number when that is erased, once it is stored", async () => {
    const { box, answer, saved } = mount("30 days");
    box.whole("30");
    await box.blur();
    box.empty();
    await box.blur();
    expect(saved()).toEqual([30]);
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    await answer(0, true);
    await box.blur();
    expect(saved()).toEqual([30, null]);
    await answer(1, true);
    expect(box.shown()).toBe("");
    expect(screen.queryByText(/Stored as|Not saved/)).toBeNull();
  });

  it("says nothing about a number the box shows, or about none", () => {
    for (const value of [5, 0, -0.5, 1e21, "30", "-1.5e3", ".5", "", null]) {
      const { box } = mount(value);
      expect(box.shown()).toBe(value === null ? "" : String(value));
      expect(screen.queryByText(/Stored as/)).toBeNull();
      document.body.innerHTML = "";
    }
  });
});

it("\"Date only\" ticked right after a two-digit year keeps the date", () => {
  const onCommit = vi.fn();
  render(<DeadlineField value={undefined} homeTz={HOME} onCommit={onCommit} />);
  const box = browserBox(screen.getByLabelText("Deadline date") as HTMLInputElement);
  box.whole("0027-02-03");
  fireEvent.click(screen.getByLabelText("Date only"));
  expect(onCommit.mock.lastCall![0]).toEqual(makeDeadline("2027-02-03T23:59", HOME, false));
  expect(box.shown()).toBe("2027-02-03T23:59");
});

// A two-digit year is saved when the person leaves the box, so between pressing the mouse button on
// "Date only" and letting go. In Chrome the row then moved, and the tick was lost.
it.each([
  ["DeadlineField", <DeadlineField value={undefined} homeTz={HOME} onCommit={() => {}} />],
  ["ZonedTimeField", <ZonedTimeField label="Scheduled" value={undefined} homeTz={HOME} onCommit={() => {}} />],
])("%s keeps room for Clear while there is nothing to clear", (_name, field) => {
  render(field);
  expect(screen.getByText("Clear").style.visibility).toBe("hidden");
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
});

describe("the other parts of a deadline and an interview time while the date is half typed", () => {
  const zoneBox = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;

  it.each([[makeDeadline("2026-10-01", "Asia/Seoul", true), "2027-"], [undefined, "2027-"]])("\"Date only\" waits for the date, which stays as it is (stored: %o)", async (value, part) => {
    const onCommit = vi.fn();
    render(<DeadlineField value={value} homeTz={HOME} onCommit={onCommit} />);
    const box = browserBox(screen.getByLabelText("Deadline date") as HTMLInputElement);
    box.half(part);
    fireEvent.click(screen.getByLabelText("Date only"));
    expect(onCommit).not.toHaveBeenCalled();
    expect(box.shown()).toBe(part);
    expect(screen.getByText(FINISH)).toBeTruthy();
    box.whole("2027-02-03");
    fireEvent.click(screen.getByLabelText("Date only"));
    expect(onCommit.mock.lastCall![0]).toMatchObject({ dateOnly: false });
    expect((screen.getByLabelText("Deadline date and time") as HTMLInputElement).value).toBe("2027-02-03T23:59");
  });

  it("a zone picked meanwhile is used once the date is whole", () => {
    const onDeadline = vi.fn();
    const onTime = vi.fn();
    render(<>
      <DeadlineField value={makeDeadline("2026-10-01", "Asia/Seoul", true)} homeTz={HOME} onCommit={onDeadline} />
      <ZonedTimeField label="Scheduled" value={makeZoned("2026-10-01T10:00", "Asia/Seoul")} homeTz={HOME} onCommit={onTime} />
    </>);
    const deadline = browserBox(screen.getByLabelText("Deadline date") as HTMLInputElement);
    const scheduled = browserBox(screen.getByLabelText("Scheduled date and time") as HTMLInputElement);
    for (const box of [deadline, scheduled]) box.half("2027-");
    for (const label of ["Deadline timezone", "Scheduled timezone"]) fireEvent.change(zoneBox(label), { target: { value: "America/Vancouver" } });
    expect([deadline.shown(), scheduled.shown()]).toEqual(["2027-", "2027-"]);
    deadline.whole("2027-02-03");
    scheduled.whole("2027-02-03T10:00");
    expect(onDeadline.mock.calls).toEqual([[makeDeadline("2027-02-03", "America/Vancouver", true)]]);
    expect(onTime.mock.calls).toEqual([[makeZoned("2027-02-03T10:00", "America/Vancouver")]]);
  });

  it("a zone picked after the date was erased removes the date, and does not ask to finish it", async () => {
    const onCommit = vi.fn();
    render(<DeadlineField value={makeDeadline("2026-10-01", "Asia/Seoul", true)} homeTz={HOME} onCommit={onCommit} />);
    const box = browserBox(screen.getByLabelText("Deadline date") as HTMLInputElement);
    box.half("2027-");
    await box.blur();
    box.empty();
    fireEvent.change(zoneBox("Deadline timezone"), { target: { value: "America/Vancouver" } });
    expect(onCommit.mock.calls).toEqual([[undefined]]);
    expect(screen.queryByText(FINISH)).toBeNull();
  });

  it.each([
    ["Deadline date", <DeadlineField value={makeDeadline("2026-10-01", "Asia/Seoul", true)} homeTz={HOME} onCommit={() => {}} />],
    ["Scheduled date and time", <ZonedTimeField label="Scheduled" value={makeZoned("2026-10-01T10:00", "Asia/Seoul")} homeTz={HOME} onCommit={() => {}} />],
  ])("Clear empties the box for %s, which a browser does only when it is told to", (name, field) => {
    for (const safari of [false, true]) {
      render(field);
      const box = browserBox(screen.getByLabelText(name) as HTMLInputElement, safari);
      box.half("2027-");
      fireEvent.click(screen.getByRole("button", { name: "Clear" }));
      expect(box.shown()).toBe("");
      document.body.innerHTML = "";
    }
  });
});
