import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { heldOrder, heldWords, type Act, type Press } from "../../src/features/dashboard/hold";
import { HoldButton } from "../../src/features/dashboard/HoldButton";
import { useHold, type Hold } from "../../src/features/dashboard/useHold";
import { RepoError } from "../../src/store/repository";
import { ToastProvider } from "../../src/ui/Toast";
import { NothingSaved } from "../../src/ui/useSaver";
import { madeBefore, ownClock, setBack } from "../ui/clicks";

const SAID: Record<string, string> = { Cho: "Done: Cho. Also late." };
const LISTS = { today: ["Ada", "Ben", "Cho"], late: [] as string[] };

let written: string[];
/** Whose Undo was asked for, and whose has ended. */
let undoing: string[], undone: string[];
let refuse: boolean;
/** An Undo waits for `land()` too. */
let slowUndo: boolean;
let problem: Error;
let landing: ((ok: boolean) => void)[];
let asked: string[];
/** Somebody is about to press, whatever has the focus: anywhere, or in one list. */
let busy: boolean | keyof typeof LISTS;
/** What an open row says when that is not its name. */
let words: Record<string, string>;
/** What the button of an open row acts on when that is not its name. */
let abouts: Record<string, string>;
/** When a drawing put a row in another place, by its name. */
let moved: Record<string, number>;
/** How many ms each drawing of the page takes. */
let takes: number;
/** The names that lose their place when they are gone. */
let guests: string[];
/** What stood on the page in each drawing: the rows of both lists, a finished one as a small letter, and whether they keep their order. */
let drawings: string[];
/** What came or went somewhere else, by list. */
let change: (list: keyof typeof LISTS, names: string[]) => void;

const answer = () => new Promise<boolean>((resolve) => { landing.push(resolve); });

/** Two lists of names, each with one button. An open row has the link that opens it. A list is busy while the focus is in one of its finished rows. */
function Page() {
  const [lists, setLists] = useState(LISTS);
  if (takes) vi.setSystemTime(Date.now() + takes);
  change = (list, names) => act(() => setLists((now) => ({ ...now, [list]: names })));
  const hold: Hold<{ key: string; text: string; act: Act }> = useHold((list) => {
    asked.push(list);
    const row = document.activeElement?.closest("li");
    return { busy: busy === true || busy === list || (row?.parentElement?.id === list && hold.held.has(row.dataset.key ?? "")) };
  }, (key) => moved[key] ?? -Infinity);
  const write = (list: keyof typeof LISTS, name: string) => () => {
    written.push(name);
    const before = lists[list], done = answer().then((ok) => {
      if (!ok) throw problem;
      setLists((now) => ({ ...now, [list]: now[list].filter((other) => other !== name) }));
    });
    return { done, undo: async () => {
      undoing.push(name);
      if (!(await done.then(() => true, () => false))) return;
      if (slowUndo) await answer();
      if (refuse) throw new Error("Changed.");
      undone.push(name);
      setLists((now) => ({ ...now, [list]: [...before.filter((other) => other === name || now[list].includes(other)), ...now[list].filter((other) => !before.includes(other))] }));
    } };
  };
  const listOf = (list: keyof typeof LISTS) => {
    const shown = hold.rows(list, lists[list].filter((name) => !hold.held.has(name)).map((key) => ({ key, text: words[key] ?? key, act: { label: "Done", said: SAID[key] ?? `Done: ${key}`, about: abouts[key] ?? key, write: write(list, key) } })), ({ key }) => guests.includes(key));
    stands.push(shown.map(({ key }) => (hold.held.has(key) ? key[0].toLowerCase() : key[0])).join(""));
    return (
      <ul id={list}>
        {shown.map((row) => {
          const entry = hold.entry(row.key);
          return (
            <li key={row.key} data-key={row.key} data-state={entry?.state} title={row.text}>
              {entry ? heldWords(entry) : <a href={`#${row.key}`}><span>{row.text}</span></a>}
              <HoldButton label="Done" name={row.key} finished={!!entry}
                onAct={(by) => hold.finish(list, row, shown, row.act, by)}
                onUndo={(by) => void hold.undo(row.key, by)} />
            </li>
          );
        })}
      </ul>
    );
  };
  const stands: string[] = [], both = <>{listOf("today")}{listOf("late")}</>;
  drawings.push([...stands, hold.holding ? "held" : "free"].join(" "));
  return <><p id="message">{hold.message}</p><p id="holding">{String(hold.holding)}</p>{both}</>;
}

/** Adds to a list that holds its rows itself, so that the page around it is not drawn again. */
let arrive: (names: string[]) => void;
function OwnRows({ hold }: { hold: Hold<{ key: string }> }) {
  const [names, setNames] = useState(LISTS.today);
  arrive = (more) => act(() => setNames((now) => [...now, ...more]));
  const shown = hold.rows("own", names.filter((name) => !hold.held.has(name)).map((key) => ({ key })));
  const finish = (row: { key: string }, by: Press) =>
    hold.finish("own", row, shown, { label: "Done", said: `Done: ${row.key}`, about: row.key, write: () => ({ done: Promise.resolve(), undo: async () => {} }) }, by);
  return (
    <ul id="own">
      {shown.map((row) => (
        <li key={row.key}>{row.key}<HoldButton label="Done" name={row.key} finished={hold.held.has(row.key)} onAct={(by) => finish(row, by)} onUndo={() => {}} /></li>
      ))}
    </ul>
  );
}
function PageAround() {
  return <OwnRows hold={useHold<{ key: string }>(() => ({ busy: false }))} />;
}

/** The page is drawn once all of it has passed. So what comes at once needs a `pass(0)` before the time that starts with it. */
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Lets the oldest one that waits for the storage come to its end. */
const land = async (ok = true) => { landing.shift()?.(ok); await pass(0); };
const button = (name: string) => screen.getByRole("button", { name });
const push = (name: string) => { fireEvent.pointerDown(button(name)); fireEvent.click(button(name)); };
const hit = (name: string, key: string, repeat = false) => { fireEvent.keyDown(button(name), { key, repeat }); fireEvent.click(button(name)); };
/** A press that begins on `from`. By the time it ends, `to` is under the finger. */
const slide = (from: Element, to: Element) => { fireEvent.pointerDown(from); fireEvent.pointerUp(to); fireEvent.click(to); };
/** What one of several fingers does, or a browser that says which pointer a click comes from. jsdom has no PointerEvent. `late`: how
 * many ms before the page hears of it that was. */
const finger = (pointerId: number, type: string, where: Element, late = 0) =>
  fireEvent(where, madeBefore(late, Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId })));
const done = async (name: string) => { push(`Done: ${name}`); await land(); };
const rowsOf = (list: string) => Array.from(document.querySelectorAll(`#${list} li`), (li) => li.textContent);
const items = () => rowsOf("today");
const state = (name: string) => document.querySelector<HTMLElement>(`[data-key="${name}"]`)?.dataset.state;
const holding = () => document.querySelector("#holding")?.textContent;
const said = () => ["#message", ".toasts"].map((part) => document.querySelector(part)?.textContent);

let page: ReturnType<typeof render>;
beforeEach(() => {
  ownClock();
  written = []; undoing = []; undone = []; landing = []; asked = []; busy = false; words = {}; abouts = {}; moved = {}; takes = 0; guests = []; drawings = []; refuse = false; slowUndo = false; problem = new Error("Storage is full.");
  page = render(<ToastProvider><Page /></ToastProvider>);
});
afterEach(() => { vi.useRealTimers(); });

it("keeps the order of the first click, and puts what came since at the end", () => {
  const rows = (s: string) => [...s].map((key) => ({ key }));
  const order = (frozen: string, live: string, held: string) => heldOrder(rows(frozen), rows(live), new Set(held)).map((r) => r.key).join("");
  expect([order("abc", "ac", "b"), order("abc", "xcab", ""), order("abc", "xca", "b"), order("abc", "", "a")]).toEqual(["abc", "abcx", "abcx", "a"]);
});
it("shows a row that is still there as it is now, and a finished one as it was", () => {
  const row = (key: string, text: string) => ({ key, text });
  expect(heldOrder([row("a", "old"), row("b", "old")], [row("a", "new")], new Set("b"))).toEqual([row("a", "new"), row("b", "old")]);
});

describe("a finished row", () => {
  it("says so in its place at once, and leaves with the others eight seconds after the last one", async () => {
    push("Done: Ben");
    expect([items(), said()[0]]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone"], "Done: Ben. Undo is available."]);
    await land(); await pass(5000); await done("Ada"); await pass(7999);
    expect(items()).toEqual(["Done: AdaUndo", "Done: BenUndo", "ChoDone"]);
    await pass(300);
    expect(items()).toEqual(["ChoDone"]);
  });
  it("can say a second sentence, without a full stop too many", async () => {
    push("Done: Cho");
    expect([items()[2], said()[0]]).toEqual(["Done: Cho. Also late.Undo", "Done: Cho. Also late. Undo is available."]);
  });
  it("comes back with Undo, on the same button", async () => {
    const button = screen.getByRole("button", { name: "Done: Ben" });
    await done("Ben"); await pass(400);
    expect(screen.getByRole("button", { name: "Undo: Ben" })).toBe(button);
    push("Undo: Ben"); await pass(0);
    expect([items(), undone, said()[0]]).toEqual([["AdaDone", "BenDone", "ChoDone"], ["Ben"], "Back on the list: Ben"]);
  });
  it("does not take a double click or a held key for Undo, nor on Undo for the action", async () => {
    await done("Ben"); await pass(300); push("Undo: Ben"); await pass(200); hit("Undo: Ben", "Enter", true); await pass(0);
    expect(undone).toEqual([]);
    push("Undo: Ben"); await pass(180); push("Done: Ben"); await pass(300); hit("Done: Ben", "Enter", true); await pass(0);
    expect([items()[1], written, undone]).toEqual(["BenDone", ["Ben"], ["Ben"]]);
  });
  it("takes the first Undo from the keyboard, also after Tab, and a Space that was held long", async () => {
    hit("Done: Ben", "Enter"); await land(); await pass(200);
    const b = screen.getByRole("button", { name: "Undo: Ben" });
    b.focus(); fireEvent.keyDown(b, { key: "Tab" }); b.blur(); await pass(3000); b.focus();
    fireEvent.keyDown(b, { key: " " }); await pass(600); fireEvent.keyDown(b, { key: " ", repeat: true }); fireEvent.click(b); await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
  it("says that it is still saving, and waits for its write before it leaves and before Undo", async () => {
    push("Done: Ben"); await pass(1999); expect(items()[1]).toBe("Done: BenUndo");
    await pass(1); expect(items()[1]).toBe("Saving…Undo");
    await pass(7000); push("Undo: Ben"); await pass(0);
    expect([items()[1], undone]).toEqual(["Undoing…Undo", []]);
    await land();
    expect([items()[1], undone]).toEqual(["BenDone", ["Ben"]]);
  });
  it("comes back when its write fails, and stays finished when Undo is refused, with a message that names it", async () => {
    push("Done: Ben"); await land(false);
    expect([items()[1], said()[1]]).toEqual(["BenDone", "Not saved: Ben. Storage is full."]);
    refuse = true; await pass(500); await done("Ben"); await pass(500); push("Undo: Ben"); await pass(0);
    expect([items()[1], said()[1]]).toEqual(["Done: BenUndo", "Not saved: Ben. Storage is full.Not undone: Ben. Changed."]);
  });
  it("does not leave while the keyboard focus is on it", async () => {
    screen.getByRole("button", { name: "Done: Ben" }).focus(); await done("Ben"); await pass(20_000);
    expect(items()).toHaveLength(3);
    act(() => (document.activeElement as HTMLElement).blur()); await pass(2200);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
  it("leaves in strict mode too, where every effect runs twice", async () => {
    page.unmount(); page = render(<StrictMode><ToastProvider><Page /></ToastProvider></StrictMode>);
    await done("Ben"); await pass(7999);
    expect(items()).toEqual(["AdaDone", "Done: BenUndo", "ChoDone"]);
    await pass(1);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
});

it("has the circle with the check mark on its button while it is open, and none on Undo", async () => {
  expect(button("Done: Ben").querySelector("svg")?.outerHTML)
    .toBe('<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6"></circle><path class="d-tick" d="M4.2 7.2 6.2 9.2 9.9 5"></path></svg>');
  await done("Ben");
  expect(button("Undo: Ben").querySelector("svg")).toBeNull();
});

describe("the rows around it", () => {
  it("keep their order until the last finished one has left, with what came since at the end", async () => {
    await done("Ben"); change("today", ["Eve", "Cho", "Ada"]);
    expect(items()).toEqual(["AdaDone", "Done: BenUndo", "ChoDone", "EveDone"]);
    await pass(8000);
    expect(items()).toEqual(["EveDone", "ChoDone", "AdaDone"]);
  });
  it("keep it for as long after the last Undo, so that nothing slides under a second click", async () => {
    await done("Ben"); await pass(500); push("Undo: Ben"); await pass(0); change("today", ["Cho", "Ben", "Ada"]);
    expect([items(), holding()]).toEqual([["AdaDone", "BenDone", "ChoDone"], "true"]);
    await pass(8000);
    expect(items()).toEqual(["ChoDone", "BenDone", "AdaDone"]);
  });
  it("can be finished too when they came since, and stay in their place", async () => {
    await done("Ben"); change("today", ["Eve", "Ada", "Cho"]); await done("Eve");
    expect(items()).toEqual(["AdaDone", "Done: BenUndo", "ChoDone", "Done: EveUndo"]);
  });
  it("are kept as they were when they were finished, and not as they were at the first click", async () => {
    await done("Ben"); words = { Cho: "Cho, on Monday" }; change("today", ["Ada", "Cho"]); await done("Cho");
    expect(Array.from(document.querySelectorAll<HTMLElement>("#today li"), (li) => li.title)).toEqual(["Ada", "Ben", "Cho, on Monday"]);
  });
  it("come back to their place when they were gone for a moment", async () => {
    await done("Ben"); change("today", ["Cho"]); await done("Cho"); change("today", ["Ada"]);
    expect(items()).toEqual(["AdaDone", "Done: BenUndo", "Done: Cho. Also late.Undo"]);
  });
  it("come back behind the others when they are among those that lose their place, and only then", async () => {
    guests = ["Ada", "Cho"]; await done("Ben"); change("today", ["Ada", "Eve", "Cho"]); expect(items()).toEqual(["AdaDone", "Done: BenUndo", "ChoDone", "EveDone"]);
    change("today", ["Eve", "Cho"]); change("today", ["Ada", "Eve", "Cho"]); expect(items()).toEqual(["Done: BenUndo", "ChoDone", "EveDone", "AdaDone"]);
    await done("Cho"); change("today", ["Fay", "Eve"]); expect(items()).toEqual(["Done: BenUndo", "Done: Cho. Also late.Undo", "EveDone", "FayDone"]);
    change("today", ["Fay", "Eve", "Ada"]); expect(items()).toEqual(["Done: BenUndo", "Done: Cho. Also late.Undo", "EveDone", "FayDone", "AdaDone"]);
  });
  it("stay for eight more seconds after an Undo beside them", async () => {
    await done("Ada"); await done("Ben"); await pass(7000); push("Undo: Ada"); await pass(7999);
    expect(items()).toEqual(["AdaDone", "Done: BenUndo", "ChoDone"]);
    await pass(200);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
  describe.each([
    ["the last Undo", async () => { await done("Ben"); await pass(500); push("Undo: Ben"); await pass(0); }],
    ["a write that failed", async () => { push("Done: Ben"); await land(false); }],
  ])("after %s", (_what, comesBack) => {
    const kept = ["AdaDone", "BenDone", "ChoDone", "EveDone"], free = ["EveDone", "AdaDone", "BenDone", "ChoDone"];
    it("keep their order for eight seconds", async () => {
      await comesBack(); change("today", ["Eve", "Ada", "Ben", "Cho"]); await pass(7999);
      expect(items()).toEqual(kept);
      await pass(1);
      expect(items()).toEqual(free);
    });
    it("keep it for longer while somebody is about to press", async () => {
      busy = true; await comesBack(); change("today", ["Eve", "Ada", "Ben", "Cho"]); await pass(20_000);
      expect(items()).toEqual(kept);
      busy = false; await pass(2000);
      expect(items()).toEqual(free);
    });
  });
  it("keep it with the finished one while somebody is about to press, however long that is", async () => {
    busy = true; await done("Ben"); change("today", ["Cho", "Ada"]); await pass(18_000);
    expect(items()).toEqual(["AdaDone", "Done: BenUndo", "ChoDone"]);
    busy = false; await pass(2000);
    expect(items()).toEqual(["ChoDone", "AdaDone"]);
  });
  it("stay in the order in which they came, whatever happens to them since", async () => {
    const before = ["AdaDone", "Done: BenUndo", "ChoDone"];
    await done("Ben"); change("today", ["Ada", "Cho", "Xia"]); change("today", ["Ada", "Cho", "Yan", "Xia"]);
    expect(items()).toEqual([...before, "XiaDone", "YanDone"]);
    words = { Xia: "Xia, on Monday" }; change("today", ["Ada", "Cho", "Yan", "Xia"]);
    expect(items()).toEqual([...before, "Xia, on MondayDone", "YanDone"]);
    await done("Yan");
    expect(items()).toEqual([...before, "Xia, on MondayDone", "Done: YanUndo"]);
    change("today", ["Zoe", "Xia", "Cho", "Ada"]);
    expect(items()).toEqual([...before, "Xia, on MondayDone", "Done: YanUndo", "ZoeDone"]);
    await pass(8000);
    expect(items()).toEqual(["ZoeDone", "Xia, on MondayDone", "ChoDone", "AdaDone"]);
  });
});

it("leaves the rows in their place when the list was drawn without the page around it", async () => {
  page.unmount(); page = render(<ToastProvider><PageAround /></ToastProvider>);
  push("Done: Ben"); await pass(0); arrive(["Xia", "Yan"]); push("Done: Yan"); await pass(0);
  expect(rowsOf("own")).toEqual(["AdaDone", "BenUndo", "ChoDone", "XiaDone", "YanUndo"]);
});

describe("the page knows that a list keeps its order", () => {
  it("from the first Done until the last finished row has left", async () => {
    expect(holding()).toBe("false");
    push("Done: Ben");
    expect(holding()).toBe("true");
    await land(); await pass(7999);
    expect(holding()).toBe("true");
    await pass(1);
    expect(holding()).toBe("false");
  });
  it("for eight seconds after the last Undo, and for longer while somebody is about to press", async () => {
    await done("Ben"); await pass(500); push("Undo: Ben"); await pass(7999);
    expect(holding()).toBe("true");
    busy = true; await pass(10_000);
    expect(holding()).toBe("true");
    busy = false; await pass(2000);
    expect(holding()).toBe("false");
  });
  it("as long as one of two does", async () => {
    change("late", ["Dan"]); await done("Ben"); await pass(4000); push("Done: Dan"); await land(false); await pass(7999);
    expect([items(), rowsOf("late"), holding()]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone"], ["DanDone"], "true"]);
    await pass(1);
    expect([items(), holding()]).toEqual([["AdaDone", "ChoDone"], "false"]);
  });
});

describe("two lists with a finished row in each", () => {
  beforeEach(() => { change("late", ["Dan", "Eve", "Fay"]); });
  it("keep an order of their own when a row arrives in one", async () => {
    await done("Ben"); await done("Dan"); change("late", ["Fay", "Eve"]); change("today", ["Gus", "Ada", "Cho"]);
    expect([items(), rowsOf("late")]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone", "GusDone"], ["Done: DanUndo", "EveDone", "FayDone"]]);
    change("late", ["Hal", "Fay", "Eve"]); change("late", ["Ivy", "Hal", "Fay", "Eve"]);
    const late = ["Done: DanUndo", "EveDone", "FayDone", "HalDone", "IvyDone"];
    expect(rowsOf("late")).toEqual(late);
    change("today", ["Jon", "Gus", "Ada", "Cho"]); change("today", ["Kim", "Jon", "Gus", "Ada", "Cho"]);
    expect([items(), rowsOf("late")]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone", "GusDone", "JonDone", "KimDone"], late]);
  });
  it("lose them together eight seconds after the last press on the page, in one drawing, and are free in the same", async () => {
    await done("Ben"); await pass(6000); await done("Dan"); change("today", ["Cho", "Ada"]); change("late", ["Fay", "Eve"]); await pass(7999);
    expect([items(), rowsOf("late"), holding()]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone"], ["Done: DanUndo", "EveDone", "FayDone"], "true"]);
    drawings = []; await pass(1);
    expect([new Set(drawings), items(), rowsOf("late")]).toEqual([new Set(["CA FE free"]), ["ChoDone", "AdaDone"], ["FayDone", "EveDone"]]);
  });
  it.each<[string, () => Promise<unknown>, string, string]>([
    ["an Undo in the other", async () => { await done("Ben"); await done("Dan"); await pass(6000); push("Undo: Dan"); await pass(0); }, "AbC DEF held", "AC DEF free"],
    ["a write in the other that was refused", async () => { await done("Ben"); await pass(6000); push("Done: Dan"); await land(false); }, "AbC DEF held", "AC DEF free"],
    ["an Undo in the other that was refused", async () => { refuse = true; await done("Ben"); await done("Dan"); await pass(6000); push("Undo: Dan"); await pass(0); }, "AbC dEF held", "AC EF free"],
    ["a slow write in the other that is stored now", async () => { push("Done: Dan"); push("Done: Ben"); landing.reverse(); await land(); await pass(6000); await land(); }, "AbC dEF held", "AC EF free"],
  ])("have their whole time again after %s", async (_what, last, before, after) => {
    await last(); await pass(7999); expect(drawings.at(-1)).toBe(before);
    drawings = []; await pass(1); expect(new Set(drawings)).toEqual(new Set([after]));
  });
  it.each<[string, () => Promise<unknown>, () => unknown, number, string, string]>([
    ["somebody is about to press in one", async () => { busy = "late"; await done("Dan"); await done("Ben"); }, () => { busy = false; }, 2000, "AbC dEF held", "AC EF free"],
    ["somebody is about to press in one that has no finished row any more", async () => { busy = "late"; await done("Dan"); await done("Ben"); await pass(500); push("Undo: Dan"); await pass(0); }, () => { busy = false; }, 2000, "AbC DEF held", "AC DEF free"],
    ["a write in one is on its way", async () => { push("Done: Dan"); push("Done: Ben"); landing.reverse(); await land(); }, () => land(), 8000, "AbC dEF held", "AC EF free"],
    ["an Undo in one is", async () => { slowUndo = true; await done("Dan"); await done("Ben"); await pass(500); push("Undo: Dan"); await pass(0); }, () => land(), 8000, "AbC dEF held", "AC DEF free"],
  ])("both keep all their rows while %s, and look again every two seconds", async (_what, begin, over, ms, before, after) => {
    await begin(); await pass(20_000); expect(drawings.at(-1)).toBe(before);
    await over(); await pass(ms); expect(drawings.at(-1)).toBe(after);
  });
});

it("shows a row in the list it was finished in, and not where it stood before", async () => {
  change("late", ["Dan", "Eve"]); await done("Eve"); change("late", []); change("today", ["Ada", "Dan"]); await done("Dan");
  expect([items(), rowsOf("late")]).toEqual([["AdaDone", "Done: DanUndo"], ["Done: EveUndo"]]);
});

describe("a slow storage", () => {
  it("has the row say what was done once it is saved, and not that before an Undo that waits", async () => {
    push("Done: Ben"); push("Done: Ada"); await pass(1500); push("Undo: Ada"); await pass(500);
    expect(items()).toEqual(["Undoing…Undo", "Saving…Undo", "ChoDone"]);
    await land();
    expect(items()).toEqual(["Undoing…Undo", "Done: BenUndo", "ChoDone"]);
    await land();
    expect([items(), undone]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone"], ["Ada"]]);
  });
  it("hears of an Undo as it is pressed, and once more after one that was refused, but not of a row whose write was refused", async () => {
    push("Done: Ben"); await pass(500); push("Undo: Ben");
    expect([undoing, undone]).toEqual([["Ben"], []]);
    refuse = true; await land(); await pass(500);
    expect([items()[1], undoing, undone, said()[1]]).toEqual(["Done: BenUndo", ["Ben"], [], "Not undone: Ben. Changed."]);
    refuse = false; push("Undo: Ben"); await pass(0);
    expect([items()[1], undoing, undone]).toEqual(["BenDone", ["Ben", "Ben"], ["Ben"]]);
    push("Done: Ada"); await pass(500); push("Undo: Ada"); await land(false);
    expect([items()[0], undone, said()]).toEqual(["AdaDone", ["Ben"], ["", "Not undone: Ben. Changed.Not saved: Ada. Storage is full."]]);
  });
  it("keeps the row until its Undo is over, and for the whole time when that is refused", async () => {
    slowUndo = refuse = true; await done("Ben"); await pass(500); push("Undo: Ben"); await pass(30_000);
    expect(items()[1]).toBe("Undoing…Undo");
    await land(); await pass(7999);
    expect(items()[1]).toBe("Done: BenUndo");
    await pass(200);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
});

describe("the time of a finished row", () => {
  it("starts again once a slow write is stored", async () => {
    push("Done: Ben"); await pass(7990);
    expect(items()[1]).toBe("Saving…Undo");
    await land(); await pass(7999);
    expect([items()[1], state("Ben")]).toEqual(["Done: BenUndo", "done"]);
    await pass(1);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
  it("stays the same with a write that is stored before the row says that it is saving", async () => {
    push("Done: Ben"); await pass(1999); await land(); await pass(6000);
    expect(state("Ben")).toBe("done");
    await pass(1);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
});

describe("a press", () => {
  it("counts from when it began, and not for what the button turned into since", async () => {
    await done("Ben"); await pass(300); fireEvent.pointerDown(button("Undo: Ben")); await pass(200); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual([]);
    push("Done: Ada"); await pass(1000); fireEvent.pointerDown(button("Undo: Ada")); await land(false); fireEvent.click(button("Done: Ada"));
    expect(written).toEqual(["Ben", "Ada"]);
  });
  it("counts from the click when a screen reader sends nothing else", async () => {
    fireEvent.click(button("Done: Ben")); await land(); await pass(399); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect([written, undone]).toEqual([["Ben"], []]);
    await pass(1); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
  it("without a pointer or a key counts from the click also after one with a pointer", async () => {
    await done("Ben"); await pass(3000); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
  it("without either counts from the click also soon after one with a pointer", async () => {
    await done("Ben"); await pass(400); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
  it("without either counts also after a Tab that was held down until the button had the focus", async () => {
    fireEvent.keyDown(button("Done: Ada"), { key: "Tab", repeat: true }); await pass(3000); fireEvent.click(button("Done: Ada"));
    expect(written).toEqual(["Ada"]);
  });
  it("does nothing with a key that was held down before the button had the focus", async () => {
    hit("Done: Ada", "Enter", true); await pass(0);
    expect([written, items()[0]]).toEqual([[], "AdaDone"]);
    hit("Done: Ada", "Enter");
    expect(written).toEqual(["Ada"]);
  });
  it("does nothing with a Space that was held down while the focus went away and came back", async () => {
    fireEvent.keyDown(button("Done: Ada"), { key: " " }); fireEvent.blur(button("Done: Ada")); await pass(1000); hit("Done: Ada", " ", true);
    expect(written).toEqual([]);
  });
  it.each([
    ["the pointer was pulled off the button", (b: HTMLElement) => fireEvent.pointerDown(b)],
    ["the focus went away with the key down", (b: HTMLElement) => { fireEvent.keyDown(b, { key: " " }); fireEvent.blur(b); }],
    ["another key", (b: HTMLElement) => fireEvent.keyDown(b, { key: "Shift" })],
  ])("on the keyboard is a new one after %s", async (_what, before) => {
    await done("Ben"); await pass(100); before(button("Undo: Ben")); await pass(3000);
    hit("Undo: Ben", "Enter"); await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
  it("on Undo counts once, also while the write is on its way and when Undo is refused", async () => {
    push("Done: Ben"); await pass(500); push("Undo: Ben"); await pass(500); push("Undo: Ben"); await land();
    expect(undone).toEqual(["Ben"]);
    refuse = true; await done("Ada"); await pass(500); push("Undo: Ada"); await pass(100); push("Undo: Ada"); await pass(0);
    expect(said()[1]).toBe("Not undone: Ada. Changed.");
  });
  it("on an Undo that is running does nothing, also when the write landed after the first press", async () => {
    slowUndo = true; push("Done: Ben"); await pass(500); push("Undo: Ben"); await land(); await pass(500);
    const running = items()[1];
    push("Undo: Ben"); await land(); await land();
    expect([running, undone, items()[1]]).toEqual(["Undoing…Undo", ["Ben"], "BenDone"]);
  });
});

describe("a press on a row that a drawing has put in another place", () => {
  it.each<["Done" | "Undo", () => Promise<unknown>]>([
    ["Done", async () => {}],
    ["Undo", async () => { await done("Ben"); await pass(3000); }],
  ])("does nothing on %s for 400 ms, as it was meant for what stood there before", async (label, bring) => {
    await bring(); const before = [[...written], [...undone]]; moved = { Ben: performance.now(), Ada: performance.now() - 5000 };
    push(`${label}: Ben`); await pass(300); push(`${label}: Ben`); await pass(99); push(`${label}: Ben`); await pass(0);
    expect([written, undone]).toEqual(before);
    await pass(1); push(`${label}: Ben`); await pass(0);
    expect([written, undone]).toEqual([["Ben"], label === "Undo" ? ["Ben"] : []]);
  });
  it("does nothing either when it began before the row moved, and counts on another row", async () => {
    fireEvent.pointerDown(button("Done: Ben")); await pass(100); moved = { Ben: performance.now() }; await pass(600); fireEvent.pointerUp(button("Done: Ben")); fireEvent.click(button("Done: Ben"));
    expect(written).toEqual([]);
    push("Done: Ada"); expect(written).toEqual(["Ada"]);
  });
  it("counts on one that was finished long ago and moved long ago", async () => {
    moved = { Ben: performance.now() }; await pass(500); await done("Ben"); await pass(500); push("Undo: Ben"); await pass(0); expect(undone).toEqual(["Ben"]);
  });
});

describe("a press without a pointer on a row that a drawing has put in another place", () => {
  it.each<[string, (name: string) => unknown]>([
    ["Enter", (name) => hit(name, "Enter")],
    ["Space", (name) => hit(name, " ")],
    ["a screen reader or voice control", (name) => fireEvent.click(button(name))],
    ["Enter after a pointer that came up elsewhere", (name) => { fireEvent.pointerDown(button(name)); fireEvent.pointerUp(document.body); hit(name, "Enter"); }],
  ])("counts at once, because it presses what has the focus, wherever that went: %s", async (_how, press) => {
    moved = { Ben: performance.now() }; press("Done: Ben"); await land(); expect(written).toEqual(["Ben"]);
    await pass(3000); moved = { Ben: performance.now() }; await pass(150); press("Undo: Ben"); await pass(0); expect(undone).toEqual(["Ben"]);
  });
  it("does nothing for 400 ms all the same when the row was finished just now", async () => {
    hit("Done: Ben", "Enter"); await land(); await pass(399); hit("Undo: Ben", "Enter"); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual([]);
  });
  it("is one with a pointer when a click is counted, though nobody knows where that began", async () => {
    const count = () => { finger(1, "pointerdown", link("Cho")); fireEvent.dragStart(link("Cho")); fireEvent.click(button("Done: Ben"), { detail: 1 }); };
    moved = { Ben: performance.now() }; await pass(399); count(); expect(written).toEqual([]);
    await pass(1); count(); expect(written).toEqual(["Ben"]);
  });
});

describe("a press on a button that acts on something else by now", () => {
  /** Another window writes other words into that step. */
  const says = (name: string, about: string) => { abouts = { ...abouts, [name]: about }; change("today", ["Ada", "Ben", "Cho"]); };

  it.each<[string, (name: string) => unknown]>([["a pointer", push], ["Enter", (name) => hit(name, "Enter")]])("does nothing for 400 ms, with %s, and no other row is held for it", async (_how, press) => {
    says("Ben", "Ben, on Monday"); await pass(300); press("Done: Ben"); await pass(99); press("Done: Ben");
    expect([written, holding()]).toEqual([[], "false"]);
    press("Done: Ada"); expect(written).toEqual(["Ada"]);
    await pass(1); press("Done: Ben"); expect(written).toEqual(["Ada", "Ben"]);
  });
  it("counts at once after a drawing that left the words as they were, on a row that is new, and once the words were the same for long", async () => {
    says("Ben", "Ben"); push("Done: Ben"); change("today", ["Ada", "Cho", "Eve"]); push("Done: Eve"); expect(written).toEqual(["Ben", "Eve"]);
    says("Ada", "Ada, on Monday"); await pass(300); says("Ada", "Ada, on Monday"); await pass(100); push("Done: Ada"); expect(written).toEqual(["Ben", "Eve", "Ada"]);
  });
  it("is none on an Undo, which takes back what was done, and gives the finished rows no more time", async () => {
    await done("Ben"); await pass(7000); says("Ben", "Ben, on Monday"); says("Ada", "Ada, on Monday"); push("Undo: Ben"); await pass(0); expect(undone).toEqual(["Ben"]);
    await done("Cho"); await pass(5000); says("Ada", "Ada, on Tuesday"); await pass(2999); expect(items()[2]).toBe("Done: Cho. Also late.Undo");
    await pass(1); expect(state("Cho")).toBeUndefined();
  });
  it("is one too where the Undo stood until its time was over", async () => {
    await done("Ben"); says("Ben", "Ben, once more"); await pass(8000); expect(items()).toEqual(["AdaDone", "BenDone", "ChoDone"]);
    push("Done: Ben"); await pass(399); push("Done: Ben"); expect(written).toEqual(["Ben"]);
    await pass(1); push("Done: Ben"); expect(written).toEqual(["Ben", "Ben"]);
  });
});

describe("a press that takes long", () => {
  it("does nothing when the row changed in the middle of it", async () => {
    push("Done: Ada"); await pass(1000); fireEvent.pointerDown(button("Undo: Ada")); await pass(100); await land(false); await pass(100); fireEvent.click(button("Done: Ada"));
    expect(written).toEqual(["Ada"]);
    slowUndo = refuse = true; await done("Ben"); await pass(500); push("Undo: Ben"); await pass(1000);
    fireEvent.pointerDown(button("Undo: Ben")); await pass(100); await land(); await pass(100); fireEvent.click(button("Undo: Ben"));
    expect(items()[1]).toBe("Done: BenUndo");
  });
  it("counts from its beginning, however long the pointer is down", async () => {
    await done("Ben"); await pass(300); fireEvent.pointerDown(button("Undo: Ben")); await pass(5000); fireEvent.pointerUp(button("Undo: Ben")); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual([]);
  });
  it("does nothing with a Space that went down too soon, however late it comes up", async () => {
    await done("Ben"); await pass(200); const space = (repeat: boolean) => fireEvent.keyDown(button("Undo: Ben"), { key: " ", repeat });
    space(false); await pass(450); space(true); await pass(50); fireEvent.click(button("Undo: Ben")); await pass(0);
    expect(undone).toEqual([]);
  });
  it("does nothing with a key that was held down since before a pointer gave the button the focus", async () => {
    fireEvent.pointerDown(button("Done: Ada")); hit("Done: Ada", "Enter", true); await pass(0);
    expect(written).toEqual([]);
  });
  it("is over with the next one when its key led to no click", async () => {
    push("Done: Ben"); await pass(500); fireEvent.keyDown(button("Undo: Ben"), { key: "Enter" }); await pass(100); await land(false); await pass(500);
    hit("Done: Ben", "Enter");
    expect(written).toEqual(["Ben", "Ben"]);
  });
  it("is over with a pointer too when its key led to no click", async () => {
    push("Done: Ben"); await pass(500); fireEvent.keyDown(button("Undo: Ben"), { key: " " }); await pass(100); await land(false); await pass(500);
    push("Done: Ben");
    expect(written).toEqual(["Ben", "Ben"]);
  });
});

describe("a press that a busy page hears of late", () => {
  /** What was pressed `late` ms ago. */
  type Send = (name: string, late: number) => unknown;
  const tapped: Send = (name, late) => { for (const type of ["pointerdown", "pointerup", "click"]) finger(1, type, button(name), late); };

  describe.each<[string, Send]>([
    ["a finger", tapped],
    ["Enter", (name, late) => { fireEvent(button(name), madeBefore(late, createEvent.keyDown(button(name), { key: "Enter" }))); fireEvent.click(button(name)); }],
    ["a screen reader", (name, late) => { fireEvent(button(name), madeBefore(late, createEvent.click(button(name)))); }],
  ])("counts by when it was made, with %s:", (_how, send) => {
    it.each([
      [480, 120, "none, as the rest of a double tap"],
      [600, 450, "none, as the page did not show yet that the row is finished"],
      [480, 480, "none, in a browser that tells only when the page heard of it, as WebKit can"],
      [480, 879, "none 399 ms after the page showed that"],
      [480, 880, "one 400 ms after the page showed that"],
    ])("where a drawing takes %i ms, a second one after %i ms is %s", async (ms, made, which) => {
      takes = ms; push("Done: Ben"); takes = 0; await pass(Math.max(0, made - ms)); send("Undo: Ben", Math.max(0, ms - made)); await land();
      expect([written, undone]).toEqual([["Ben"], which.startsWith("one") ? ["Ben"] : []]);
    });
    it("and on the way back too: one that was made before the row was open again finishes nothing", async () => {
      await done("Ben"); await pass(1000); takes = 360; push("Undo: Ben"); await pass(0); takes = 0; expect(undone).toEqual(["Ben"]); send("Done: Ben", 300); expect(written).toEqual(["Ben"]);
      await pass(1000); send("Done: Ben", 700); expect(written).toEqual(["Ben"]);
      send("Done: Ben", 600); expect(written).toEqual(["Ben", "Ben"]);
    });
  });
  it("does nothing 95 ms after its row moved, however late the page hears of it, and counts 400 ms after that", async () => {
    moved = { Ben: performance.now() }; await pass(1000); tapped("Done: Ben", 905); tapped("Done: Ben", 601); expect(written).toEqual([]);
    tapped("Done: Ben", 600); expect(written).toEqual(["Ben"]);
  });
  it("does nothing either when it began somewhere else, however late", () => {
    finger(1, "pointerdown", button("Done: Cho"), 900); finger(1, "pointerup", button("Done: Ben"), 800); finger(1, "click", button("Done: Ben"), 800);
    expect(written).toEqual([]);
  });
});

const row = (name: string) => document.querySelector(`[data-key="${name}"]`)!;
const link = (name: string) => row(name).querySelector("a")!;

describe("a press that began somewhere else", () => {
  beforeEach(() => { change("today", ["Ada", "Ben", "Cho", "Dan"]); });
  describe.each<[string, "Done" | "Undo", () => Promise<unknown>]>([
    ["open", "Done", async () => {}],
    ["saving", "Undo", async () => { push("Done: Dan"); await pass(2500); }],
    ["finished", "Undo", async () => { await done("Dan"); await pass(3000); }],
    ["back after an Undo", "Done", async () => { await done("Dan"); await pass(500); push("Undo: Dan"); await pass(0); await pass(500); }],
  ])("does nothing to a row that is %s, and the next one counts:", (_state, label, bring) => {
    it.each<[string, () => Element]>([
      ["on another button", () => button("Done: Cho")],
      ["in another row", () => row("Cho")],
      ["on the page", () => document.body],
    ])("%s", async (_where, from) => {
      await bring(); const so = { written: [...written], undone: [...undone], state: state("Dan") }, at = from();
      slide(at, button(`${label}: Dan`)); await pass(0);
      expect({ written, undone, state: state("Dan") }).toEqual(so);
      const dan = button(`${label}: Dan`); slide(dan, dan); await land();
      expect([written, undone]).toEqual(label === "Done" ? [[...so.written, "Dan"], so.undone] : [so.written, [...so.undone, "Dan"]]);
    });
  });
  it("does nothing either when the row it began on has gone since", () => {
    fireEvent.pointerDown(button("Done: Ben")); change("today", ["Ada", "Cho", "Dan"]); fireEvent.pointerUp(button("Done: Dan")); fireEvent.click(button("Done: Dan"));
    expect(written).toEqual([]);
  });
  it("does nothing either when the browser waited for a second tap before it sent the click", async () => {
    fireEvent.pointerDown(button("Done: Cho")); await pass(100); fireEvent.pointerUp(button("Done: Cho")); await pass(350); fireEvent.click(button("Done: Dan"));
    expect(written).toEqual([]);
  });
  it("does nothing either after a long time with the pointer down", async () => {
    fireEvent.pointerDown(button("Done: Cho")); await pass(5000); fireEvent.pointerUp(button("Done: Cho")); fireEvent.click(button("Done: Dan"));
    expect(written).toEqual([]);
  });
  describe("does nothing either where Safari has cancelled it, as the page moved, and still sends a click, as one of a mouse:", () => {
    const click = (name: string) => fireEvent(button(name), Object.assign(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }), { pointerId: 1 }));
    const cancel = async (from: string, to: string) => { finger(5, "pointerdown", button(from)); await pass(450); finger(5, "pointercancel", button(to)); await pass(36); };
    it("on another row, and the next one there counts", async () => {
      await cancel("Done: Cho", "Done: Dan"); click("Done: Dan"); expect(written).toEqual([]);
      slide(button("Done: Dan"), button("Done: Dan")); expect(written).toEqual(["Dan"]);
    });
    it("on its own one, where that has moved since it began, and else it counts", async () => {
      moved = { Dan: performance.now() + 100 }; await cancel("Done: Dan", "Done: Dan"); await pass(500); click("Done: Dan"); expect(written).toEqual(["Dan"]);
      moved = { Cho: performance.now() + 100 }; await cancel("Done: Cho", "Done: Cho"); click("Done: Cho"); expect(written).toEqual(["Dan"]);
      moved = {}; await cancel("Done: Cho", "Done: Cho"); click("Done: Cho"); expect(written).toEqual(["Dan", "Cho"]);
    });
    it("but not later than half a second after that, and not where another finger has come up", async () => {
      await cancel("Done: Cho", "Done: Dan"); await pass(464); click("Done: Dan"); expect(written).toEqual(["Dan"]);
      finger(6, "pointerdown", button("Done: Ada")); finger(5, "pointerdown", document.body); finger(6, "pointerup", button("Done: Ada")); finger(5, "pointercancel", document.body); click("Done: Ada");
      expect(written).toEqual(["Dan", "Ada"]);
    });
  });
  it("counts when it began beside the button in the same row, where a phone still takes it for one on the button", () => {
    slide(row("Dan"), button("Done: Dan"));
    expect(written).toEqual(["Dan"]);
  });
  it.each<[string, () => Element]>([
    ["the link", () => link("Dan")],
    ["the text in the link", () => link("Dan").querySelector("span")!],
    ...["another button", "an input", "a label", "a select", "a textarea", "a summary"].map((what): [string, () => Element] =>
      [what, () => row("Dan").appendChild(document.createElement(what.split(" ")[1]!))]),
  ])("does nothing when it began on %s of the same row, and the next one counts", (_where, from) => {
    slide(from(), button("Done: Dan"));
    expect(written).toEqual([]);
    slide(button("Done: Dan"), button("Done: Dan"));
    expect(written).toEqual(["Dan"]);
  });
  it("counts when it began on the circle in the button", () => {
    slide(button("Done: Dan").querySelector("circle")!, button("Done: Dan"));
    expect(written).toEqual(["Dan"]);
  });
  it("does nothing when it began beside a button that stands in no row, and the next one counts", () => {
    const onAct = vi.fn();
    page.unmount(); page = render(<div id="alone"><HoldButton label="Done" name="Dan" finished={false} onAct={onAct} onUndo={() => {}} /></div>);
    slide(document.querySelector("#alone")!, button("Done: Dan"));
    expect(onAct).not.toHaveBeenCalled();
    slide(button("Done: Dan"), button("Done: Dan"));
    expect(onAct).toHaveBeenCalledOnce();
  });
});

describe("a click without a pointer, a press of Enter and one of Space", () => {
  describe.each<[string, () => unknown]>([
    ["no other press", () => {}],
    ["a press elsewhere that ended in its own click", () => slide(row("Cho"), row("Cho"))],
    ["one that was cancelled", () => { fireEvent.pointerDown(button("Done: Cho")); fireEvent.pointerCancel(button("Done: Cho")); }],
    ["one that came up beside its button and gave no click", async () => { fireEvent.pointerDown(button("Done: Cho")); fireEvent.pointerUp(document.body); await pass(1000); }],
    ["one of which nobody heard the end", () => fireEvent.pointerDown(button("Done: Cho"))],
    ["one that was moved to another row and did nothing", () => slide(button("Done: Cho"), button("Done: Ada"))],
  ])("count after %s:", (_what, before) => {
    it.each<[string, (name: string) => unknown]>([
      ["click", (name) => fireEvent.click(button(name))],
      ["Enter", (name) => hit(name, "Enter")],
      ["Space", (name) => hit(name, " ")],
    ])("%s", async (_how, press) => {
      await before(); press("Done: Ben"); await land(); await pass(400); await before(); press("Undo: Ben"); await pass(0);
      expect([written, undone]).toEqual([["Ben"], ["Ben"]]);
    });
  });
  it.each(["Enter", " "])("count at once after a pointer that came up elsewhere: key %j", (key) => {
    fireEvent.pointerDown(button("Done: Cho")); fireEvent.pointerUp(document.body); hit("Done: Ben", key);
    expect(written).toEqual(["Ben"]);
  });
  it("count at once also as a click of which the browser says that it comes from no pointer", () => {
    fireEvent.pointerDown(button("Done: Cho")); fireEvent.pointerUp(document.body); finger(-1, "click", button("Done: Ben"));
    expect(written).toEqual(["Ben"]);
  });
  it.each<[string, number, () => unknown]>([
    ["was pulled off", 1000, () => fireEvent.pointerUp(document.body)],
    ["came up where nobody heard of it", 1000, () => {}],
    ["was cancelled", 400, () => fireEvent.pointerCancel(button("Undo: Ben"))],
  ])("count from the click after a pointer on the same button that %s before the row changed", async (_how, ms, end) => {
    push("Done: Ben"); await pass(1000); fireEvent.pointerDown(button("Undo: Ben")); end(); await land(false); await pass(ms);
    fireEvent.click(button("Done: Ben"));
    expect(written).toEqual(["Ben", "Ben"]);
  });
  it("count after a link was dragged, when WebKit sends neither the end of that press nor the beginning of the next", async () => {
    finger(1, "pointerdown", link("Cho")); fireEvent.dragStart(link("Cho")); fireEvent.dragEnd(link("Cho")); await pass(2000);
    finger(1, "pointerup", button("Done: Ben")); finger(1, "click", button("Done: Ben"));
    expect(written).toEqual(["Ben"]);
  });
});

describe("with several fingers", () => {
  beforeEach(() => { change("today", ["Ada", "Ben", "Cho", "Dan"]); });
  it("a tap counts while another finger rests on the page, or went down after it", () => {
    finger(1, "pointerdown", document.body); finger(2, "pointerdown", button("Done: Ada")); finger(2, "pointerup", button("Done: Ada")); finger(2, "click", button("Done: Ada"));
    expect(written).toEqual(["Ada"]);
    finger(3, "pointerdown", button("Done: Dan")); finger(4, "pointerdown", document.body); finger(3, "pointerup", button("Done: Dan")); finger(3, "click", button("Done: Dan"));
    expect(written).toEqual(["Ada", "Dan"]);
  });
  it("one that is still down is remembered after the click of another, however long ago it went down", async () => {
    finger(1, "pointerdown", button("Done: Cho")); await pass(1000); finger(2, "pointerdown", document.body); finger(2, "pointerup", document.body); finger(2, "click", document.body);
    finger(1, "pointerup", button("Done: Cho")); finger(1, "click", button("Done: Dan"));
    expect(written).toEqual([]);
  });
  it("one of two is remembered when the other is cancelled", () => {
    finger(1, "pointerdown", button("Done: Cho")); finger(2, "pointerdown", document.body); finger(2, "pointercancel", document.body);
    finger(1, "pointerup", button("Done: Dan")); finger(1, "click", button("Done: Dan"));
    expect(written).toEqual([]);
  });
  it.each([["its own number", 3], ["the number of a mouse that was never down", 7]])("two that came up beside it without a click do not answer for a tap: with %s", async (_which, number) => {
    finger(1, "pointerdown", row("Ada")); finger(2, "pointerdown", row("Dan")); finger(1, "pointerup", row("Ada")); finger(2, "pointerup", row("Dan")); await pass(150);
    finger(3, "pointerdown", button("Done: Cho")); finger(3, "pointerup", button("Done: Cho")); finger(number, "click", button("Done: Dan"));
    expect(written).toEqual([]);
  });
  /** Finger 1 goes down on the button of Cho and 2 on that of Dan, or of `second`. All of it is in one millisecond. */
  const both = (down: number[], up: number[], second = "Dan") => {
    for (const number of down) finger(number, "pointerdown", button(number === 1 ? "Done: Cho" : `Done: ${second}`));
    for (const number of up) finger(number, "pointerup", document.body);
  };
  it.each([
    [[1, 2], [1, 2], ["Dan"]],
    [[2, 1], [1, 2], ["Dan"]],
    [[1, 2], [2, 1], []],
    [[2, 1], [2, 1], []],
  ])("of two that go down as %j and come up as %j, the last one answers for a click with the number of neither", (down, up, expected) => {
    both(down, up); finger(7, "click", button("Done: Dan"));
    expect(written).toEqual(expected);
  });
  it.each([
    [[1, 2], "Dan", ["Dan"]],
    [[2, 1], "Dan", ["Dan"]],
    [[1, 2], "Ada", []],
    [[2, 1], "Ada", []],
  ])("each of two that come up as %j answers for the click with its own number, the second one from %s", (up, second, expected) => {
    both([1, 2], up, second); finger(1, "click", button("Done: Dan"));
    expect(written).toEqual([]);
    finger(2, "click", button("Done: Dan"));
    expect(written).toEqual(expected);
  });
  it("one that came up long ago does not answer for a click with its number, but the one that came up last", async () => {
    finger(1, "pointerdown", button("Done: Dan")); finger(1, "pointerup", document.body); await pass(500);
    finger(2, "pointerdown", button("Done: Cho")); finger(2, "pointerup", button("Done: Cho")); finger(1, "click", button("Done: Dan"));
    expect(written).toEqual([]);
  });
  /** A mouse, or a finger, that taps the page and is no part of the press. */
  const tapPage = (number: number) => { finger(number, "pointerdown", document.body); finger(number, "pointerup", document.body); };
  it.each<[string, () => unknown, string[]]>([
    ["and counts, when no other came up", () => {}, ["Dan"]],
    ["and counts, when another came up half a second ago", async () => { tapPage(2); await pass(500); }, ["Dan"]],
    ["but not when another came up on the page just before", async () => { tapPage(2); await pass(499); }, []],
  ])("one that is still down answers for a click with its number, %s", async (_when, other, expected) => {
    finger(1, "pointerdown", button("Done: Cho")); await pass(1000); await other(); finger(1, "click", button("Done: Dan"));
    expect(written).toEqual(expected);
  });
  describe("while the mouse is held down on the page, and WebKit gives the click of a finger the number of the mouse", () => {
    const tap = (from: Element, to = from) => { finger(2, "pointerdown", from); finger(2, "pointerup", to); finger(1, "click", to); };
    beforeEach(async () => { finger(1, "pointerdown", document.body); await pass(5000); });
    it("a tap whose row has moved away writes nothing", () => {
      tap(button("Done: Cho"), button("Done: Dan"));
      expect(written).toEqual([]);
    });
    it("a tap on a button counts, and so does the next one", () => {
      tap(button("Done: Cho")); tap(button("Done: Dan"));
      expect(written).toEqual(["Cho", "Dan"]);
    });
    it("the mouse still answers for its own click", () => {
      tap(button("Done: Cho")); finger(1, "pointerup", button("Done: Dan")); finger(1, "click", button("Done: Dan"));
      expect(written).toEqual(["Cho"]);
    });
  });
  it("one that has answered for a click with a wrong number answers for no other", () => {
    finger(1, "pointerdown", button("Done: Cho")); finger(1, "pointerup", button("Done: Cho")); finger(7, "click", document.body);
    finger(7, "click", button("Done: Dan"));
    expect(written).toEqual(["Dan"]);
  });
  it.each([[499, []], [500, ["Dan"]]])("one that came up %i ms ago: a click with its number on another row writes %j", async (ms, expected) => {
    finger(1, "pointerdown", button("Done: Cho")); finger(1, "pointerup", button("Done: Cho")); await pass(ms); finger(1, "click", button("Done: Dan"));
    expect(written).toEqual(expected);
  });
  it("a click with the number of neither counts once the one that came up last has had its click", () => {
    both([1, 2], [1, 2]); finger(2, "click", button("Done: Dan")); finger(7, "click", button("Done: Ada"));
    expect(written).toEqual(["Dan", "Ada"]);
  });
  it("a second tap on one button counts from its own beginning", async () => {
    await done("Ben"); await pass(300); finger(1, "pointerdown", button("Undo: Ben")); finger(1, "pointerup", document.body); await pass(100);
    for (const type of ["pointerdown", "pointerup", "click"]) finger(2, type, button("Undo: Ben"));
    await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
});

describe("when the clock of the computer is set back by an hour, nothing changes:", () => {
  it.each([[499, []], [500, ["Ben"]]])("%i ms after a pointer that came up elsewhere a click writes %j", async (ms, expected) => {
    fireEvent.pointerDown(button("Done: Cho")); fireEvent.pointerUp(document.body); setBack(); await pass(ms); fireEvent.click(button("Done: Ben"));
    expect(written).toEqual(expected);
  });
  it("a press counts from 400 ms on, on Undo, on Done after a write that failed, and on a row that has moved", async () => {
    await done("Ben"); setBack(); await pass(399); push("Undo: Ben"); await pass(0); expect(undone).toEqual([]);
    await pass(1); push("Undo: Ben"); await pass(0); expect(undone).toEqual(["Ben"]);
    push("Done: Ada"); await land(false); setBack(); await pass(399); hit("Done: Ada", "Enter"); expect(written).toEqual(["Ben", "Ada"]);
    await pass(1); hit("Done: Ada", "Enter"); expect(written).toEqual(["Ben", "Ada", "Ada"]);
    moved = { Cho: performance.now() }; setBack(); await pass(399); push("Done: Cho"); expect(written).toEqual(["Ben", "Ada", "Ada"]);
    await pass(1); push("Done: Cho"); expect(written).toEqual(["Ben", "Ada", "Ada", "Cho"]);
  });
  it("a key that was held down before the button had the focus still does nothing", async () => {
    await done("Ben"); push("Done: Ada"); await land(false); setBack();
    for (const name of ["Undo: Ben", "Done: Ada", "Done: Cho"]) hit(name, "Enter", true);
    await pass(0);
    expect([written, undone]).toEqual([["Ben", "Ada"], []]);
  });
  it("an Enter that is still held down after Done does not undo", async () => {
    hit("Done: Ada", "Enter"); await land(); setBack(); hit("Undo: Ada", "Enter", true); await pass(0);
    expect([written, undone]).toEqual([["Ada"], []]);
  });
});

describe("the messages", () => {
  it("add no full stop to a name that ends with one, or with a mark of its own", async () => {
    change("today", ["Sable Inc.", "Noru!"]); push("Done: Noru!");
    expect(said()[0]).toBe("Done: Noru! Undo is available.");
    await land(); push("Done: Sable Inc.");
    expect(said()[0]).toBe("Done: Sable Inc. Undo is available.");
    await land(false);
    expect(said()[1]).toBe("Not saved: Sable Inc. Storage is full.");
  });
  it("add none to a text that was cut either", async () => {
    change("today", ["Ask about the…"]); push("Done: Ask about the…"); await land(false);
    expect(said()[1]).toBe("Not saved: Ask about the… Storage is full.");
  });
  it("name what was not saved also when nobody says why", async () => {
    problem = new NothingSaved(); push("Done: Ben"); await land(false);
    expect([items()[1], said()[1]]).toEqual(["BenDone", "Not saved: Ben."]);
  });
  it("say that nothing was saved only once, like the message about a choice", async () => {
    problem = new RepoError("not_found", "This is gone, so the change was not saved.", { reason: "This is gone." }); push("Done: Ben"); await land(false);
    expect(said()[1]).toBe("Not saved: Ben. This is gone.");
  });
  it("promise no Undo for a row that has left or was not saved, and keep what is said about another", async () => {
    await done("Ben"); await pass(8000);
    expect(said()[0]).toBe("");
    push("Done: Ada"); await land(false);
    expect(said()[0]).toBe("");
    await pass(500); push("Done: Ada"); push("Done: Cho"); await land(false);
    expect([items(), said()[0]]).toEqual([["AdaDone", "Done: Cho. Also late.Undo"], "Done: Cho. Also late. Undo is available."]);
  });
});

describe("leaving the page", () => {
  const leave = () => { page.rerender(<ToastProvider><p /></ToastProvider>); asked = []; };
  it("stops every timer", async () => {
    await done("Ben"); push("Done: Ada"); await pass(1500); leave();
    expect(vi.getTimerCount()).toBe(0);
    await land(); await pass(20_000);
    expect([written, undone, asked]).toEqual([["Ben", "Ada"], [], []]);
  });
  it("carries out an Undo that was pressed before, and says by name what went wrong", async () => {
    push("Done: Ben"); await pass(500); push("Undo: Ben"); leave(); await land(); await pass(20_000);
    expect([undone, asked]).toEqual([["Ben"], []]);
    page.rerender(<ToastProvider><Page /></ToastProvider>); refuse = true;
    push("Done: Ada"); await pass(500); push("Undo: Ada"); leave(); await land();
    expect(said()[1]).toBe("Not undone: Ada. Changed.");
    await pass(20_000);
    expect(asked).toEqual([]);
  });
});
