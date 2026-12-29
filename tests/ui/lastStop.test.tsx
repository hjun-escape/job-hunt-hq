import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { StrictMode, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Deadline } from "../../src/domain/types";
import { DeadlineField } from "../../src/features/applications/DeadlineField";
import { RepoError } from "../../src/store/repository";
import { AppContext, type AppServices } from "../../src/store/context";
import { createStore, type StoreState } from "../../src/store/store";
import { DropDown, TextField } from "../../src/ui/fields";
import { ToastProvider } from "../../src/ui/Toast";
import { useDropDown } from "../../src/ui/useChosen";
import { useSaver } from "../../src/ui/useSaver";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";

// With the keys a person passes through a drop-down, and each step is a change of its own. Only the last stop is saved.

const STAGES = ["saved", "applied", "oa", "final", "offer"].map((id) => ({ id, label: id }));
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const box = (label = "Stage") => screen.getByLabelText(label) as HTMLSelectElement;
/** What a browser does as a key goes to a closed drop-down and leads to another entry. */
const step = (value: string, { key = "ArrowDown", label = "Stage" } = {}) => { fireEvent.keyDown(box(label), { key }); fireEvent.change(box(label), { target: { value } }); };
const pick = (value: string, label = "Stage") => { fireEvent.pointerDown(box(label)); fireEvent.change(box(label), { target: { value } }); };
/** A browser that can say whether a list is open, which jsdom cannot. The list opens and closes when the test says so, and in a browser
 * that is only after the key or the press that does it has been heard. */
function sayingBrowser() {
  let open: Element | null = null;
  const { matches } = Element.prototype;
  vi.stubGlobal("CSS", { supports: (what: string) => what === "selector(:open)" });
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, what: string) { return what === ":open" ? this === open : matches.call(this, what); });
  return { opens: (label?: string) => { open = box(label); }, closes: () => { open = null; } };
}
const key = (name: string, more = {}, label = "Stage") => { fireEvent.keyDown(box(label), { key: name, ...more }); };
const press = (label = "Stage") => { fireEvent.pointerDown(box(label)); fireEvent.click(box(label)); };
/** An entry of the opened list itself. The page hears of no key and no press there. */
const fromList = (value: string, label = "Stage") => { fireEvent.change(box(label), { target: { value } }); };
const said = () => [...document.querySelectorAll(".toast p")].map((message) => message.textContent);

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** A page with a drop-down and a store. Each save waits until the test says how it ends. */
function page({ start = "applied", strict = false, options = STAGES as Parameters<typeof DropDown>[0]["options"] } = {}) {
  const store = createStore(), saves: { chosen: string; knew: StoreState; end: (why?: Error) => Promise<void> }[] = [];
  let show!: (change: { stored?: string; isHere?: boolean; list?: typeof options }) => void;
  function Page() {
    const [{ stored, isHere, list }, set] = useState({ stored: start, isHere: true, list: options }), { run } = useSaver();
    show = (change) => set((now) => ({ ...now, ...change }));
    const save = (chosen: string) => run(() => new Promise<void>((done, fail) => {
      saves.push({ chosen, knew: store.known(), end: (why) => act(async () => { if (why) return fail(why); store.setState({}); set((now) => ({ ...now, stored: chosen })); done(); }) });
    }));
    return <>{isHere ? <DropDown aria-label="Stage" value={stored} options={list} onChange={save} /> : null}<input aria-label="Search" /></>;
  }
  const services = { store } as AppServices, all = <AppContext.Provider value={services}><ToastProvider><Page /></ToastProvider></AppContext.Provider>;
  const { unmount } = render(strict ? <StrictMode>{all}</StrictMode> : all);
  return {
    saves, unmount,
    asked: () => saves.map(({ chosen }) => chosen),
    /** What another window has stored, and this page has heard of. */
    news: (stored: string) => act(() => { store.setState({ ready: true }); show({ stored }); }),
    lists: (list: typeof options) => act(() => show({ list })),
    leave: () => act(() => show({ isHere: false })),
    state: () => store.getState(),
  };
}

const [TORONTO, SEOUL, PARIS] = ["America/Toronto", "Asia/Seoul", "Europe/Paris"], at = "2026-12-20T20:00:00.000Z";
const FIELDS = [["Deadline", "Deadline timezone"], ["Scheduled", "Scheduled timezone"]] as const;
/** A date with a zone beside it. Each save waits until the test says how it ends. */
function field(name: string, tz = SEOUL) {
  const saves: { value: { at: string; tz: string }; end: (ok: boolean) => Promise<void> }[] = [];
  const save = (value: unknown) => new Promise<boolean>((done) => { saves.push({ value: value as never, end: (ok) => act(async () => done(ok)) }); });
  const page = (value: { at: string; tz: string } | null) => (
    <ToastProvider>
      {value === null ? null : name === "Deadline" ? <DeadlineField value={{ dateOnly: false, ...value } as Deadline} homeTz={TORONTO} onCommit={save} /> : <ZonedTimeField label="Scheduled" value={value} homeTz={TORONTO} onCommit={save} />}
    </ToastProvider>
  );
  const { rerender } = render(page({ at, tz }));
  return { saves, zones: () => saves.map(({ value }) => value.tz), store: (value: { at: string; tz: string } | null) => rerender(page(value)) };
}

describe.each([["", false], [" in strict mode", true]])("a choice made by keys%s", (_, strict) => {
  it("shows at once with each step, and is saved once, a second after the last key", async () => {
    const { asked, saves } = page({ strict });
    for (const stage of ["oa", "final", "offer"]) {
      step(stage);
      expect([box().value, asked()]).toEqual([stage, []]);
      await tick(100);
    }
    await tick(899);
    expect(asked()).toEqual([]);
    await tick(1);
    expect([asked(), box().value]).toEqual([["offer"], "offer"]);
    await saves[0].end();
    await tick(5000);
    expect([asked(), box().value]).toEqual([["offer"], "offer"]);
  });

  it.each<[string, (page: { leave: () => void; unmount: () => void }) => void]>([
    ["Enter", () => { fireEvent.keyDown(box(), { key: "Enter" }); }],
    ["the focus that goes elsewhere", () => { box().focus(); act(() => screen.getByLabelText("Search").focus()); }],
    ["a press elsewhere on the page", () => { fireEvent.pointerDown(screen.getByLabelText("Search")); }],
    ["a press on the page that nobody else hears of", () => { const search = screen.getByLabelText("Search"); search.addEventListener("pointerdown", (e) => e.stopPropagation()); fireEvent.pointerDown(search); }],
    ["the drop-down that leaves the page", ({ leave }) => leave()],
    ["the page that goes away", ({ unmount }) => unmount()],
    ["the page that is loaded again or closed", () => { fireEvent(window, new Event("pagehide")); }],
    ["another tab that comes to the front", () => { vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden"); fireEvent(document, new Event("visibilitychange")); }],
  ])("is saved at once and not again with %s", async (_what, stop) => {
    const at = page({ strict });
    step("oa");
    step("final");
    await tick(500);
    expect(at.asked()).toEqual([]);
    stop(at);
    expect(at.asked()).toEqual(["final"]);
    await tick(5000);
    expect(at.asked()).toEqual(["final"]);
  });
});

describe("a choice in a drop-down", () => {
  it.each<[string, () => void]>([
    ["by a pointer", () => pick("offer")],
    ["by a pointer after a key that led nowhere", () => { fireEvent.keyDown(box(), { key: "ArrowDown" }); pick("offer"); }],
    ["by neither, as a program does it", () => { fireEvent.change(box(), { target: { value: "offer" } }); }],
    // The browser reports that one only as the list closes.
    ["with Enter in an opened list", () => { fireEvent.keyDown(box(), { key: "ArrowDown" }); step("offer", { key: "Enter" }); }],
  ])("%s is saved at once", async (_, choose) => {
    const { asked } = page();
    choose();
    expect([asked(), box().value]).toEqual([["offer"], "offer"]);
    await tick(5000);
    expect(asked()).toEqual(["offer"]);
  });

  it("made by keys goes on waiting as its tab comes to the front again", async () => {
    const { asked } = page();
    step("offer");
    fireEvent(document, new Event("visibilitychange"));
    await tick(999);
    expect(asked()).toEqual([]);
    await tick(1);
    expect(asked()).toEqual(["offer"]);
  });

  it("waits for another key also when that leads nowhere, and not for one in another box", async () => {
    const { asked } = page();
    step("offer", { key: "o" });
    for (const key of ["f", "Shift", "Escape"]) {
      await tick(900);
      fireEvent.keyDown(box(), { key });
    }
    await tick(900);
    expect([asked(), box().value]).toEqual([[], "offer"]);
    fireEvent.keyDown(screen.getByLabelText("Search"), { key: "a" });
    await tick(100);
    expect(asked()).toEqual(["offer"]);
  });

  it("is saved alone with a pointer after one with the keys, which was only passed, and for itself the other way round", async () => {
    const { asked, saves } = page();
    step("oa");
    pick("offer");
    expect([asked(), box().value]).toEqual([["offer"], "offer"]);
    await saves[0].end();
    step("final");
    expect([asked(), box().value]).toEqual([["offer"], "final"]);
    await tick(1000);
    expect(asked()).toEqual(["offer", "final"]);
  });

  it("made by keys leaves nothing on the page that listens or counts on, once it is saved", () => {
    const listens = [document, window].map((on) => vi.spyOn(on as Document, "addEventListener")), { asked } = page();
    const ended = () => listens.flatMap((on) => on.mock.calls).flatMap(([, , how]) => (typeof how === "object" && how.signal ? how.signal.aborted : []));
    step("oa");
    expect([ended(), vi.getTimerCount()]).toEqual([[false, false, false], 1]);
    key("Enter");
    expect([asked(), ended(), vi.getTimerCount()]).toEqual([["oa"], [true, true, true], 0]);
  });

  it("is not saved when it is back at the stored one", async () => {
    const { asked } = page();
    step("oa");
    step("applied", { key: "ArrowUp" });
    await tick(5000);
    expect([asked(), box().value]).toEqual([[], "applied"]);
    step("oa");
    await tick(1000);
    expect(asked()).toEqual(["oa"]);
  });

  it.each([["an archived one", "old", "old"], ["one that no list has", "gone", "gone"], ["none", "", "—"]])("can go back with the keys to %s, which stands in the list until another one is saved", async (_, start, label) => {
    const { asked, saves } = page({ start, options: [...STAGES, { id: "old", label: "old", archived: true }] });
    const all = [...box().options].map((option) => option.text);
    expect(all).toContain(label);
    for (const next of ["saved", start]) {
      step(next);
      expect([box().value, [...box().options].map((option) => option.text)]).toEqual([next, all]);
    }
    await tick(1000);
    expect([asked(), box().value]).toEqual([[], start]);
    step("saved");
    await tick(1000);
    await saves[0].end();
    expect([box().value, [...box().options].map((option) => option.text)]).toEqual(["saved", all.filter((text) => text !== label)]);
  });
});

describe("while a choice made by keys waits", () => {
  // New ones each time: nothing is said twice of the same one.
  const refused = () => new RepoError("changed_elsewhere", "Changed elsewhere, and nothing was saved.", { reason: "Changed elsewhere." }), full = () => new Error("Storage is full.");

  it("it stays in the box when news come in, and is saved for somebody who has not seen them", async () => {
    const { asked, news, saves, state } = page(), before = state();
    step("oa");
    news("final");
    expect(box().value).toBe("oa");
    step("offer");
    await tick(1000);
    expect([asked(), saves[0].knew === before]).toEqual([["offer"], true]);
    await saves[0].end(refused());
    expect([box().value, said()]).toEqual(["final", ["Stage was not saved. Changed elsewhere."]]);
    // They have seen them now.
    step("offer");
    await tick(1000);
    expect([asked(), saves[1].knew === state()]).toEqual([["offer", "offer"], true]);
  });

  it.each([["archived", STAGES.map((stage) => ({ ...stage, archived: stage.id === "offer" }))], ["removed", STAGES.filter(({ id }) => id !== "offer")]])("it stays in the box when its entry is %s in another window", async (_, list) => {
    const { asked, lists } = page();
    step("offer");
    lists(list);
    expect(box().value).toBe("offer");
    await tick(1000);
    expect([asked(), box().value]).toEqual([["offer"], "offer"]);
  });

  it("and news came in, nothing is saved when it ends back at what stood there before", async () => {
    const { asked, news } = page();
    step("oa");
    news("final");
    step("applied", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value, said()]).toEqual([[], "final", []]);
  });

  // News can be older than what the person has seen, and only the storage can tell. So a choice is not dropped for being in them.
  it("and the news have the same as it, the save is still asked for, for somebody who has not seen them", async () => {
    const { asked, news, saves, state } = page(), before = state();
    step("oa");
    news("final");
    step("final");
    await tick(1000);
    expect([asked(), saves[0].knew === before]).toEqual([["final"], true]);
    await saves[0].end();
    expect([box().value, said()]).toEqual(["final", []]);
  });

  it("an earlier one can land and old news come in after it, and going back to what they have is a change", async () => {
    const { asked, news, saves } = page();
    pick("offer");
    step("final");
    await saves[0].end();
    news("applied");
    step("applied", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value]).toEqual([["offer", "applied"], "applied"]);
  });

  it("an earlier one can be refused, of which nothing is said then, and be chosen again", async () => {
    const { asked, saves } = page();
    pick("oa");
    step("final");
    await saves[0].end(full());
    expect([box().value, said()]).toEqual(["final", []]);
    step("oa", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value]).toEqual([["oa", "oa"], "oa"]);
    await saves[1].end(full());
    expect([box().value, said()]).toEqual(["applied", ["Stage was not saved. Storage is full."]]);
  });

  it("an earlier one can be on its way, and is not saved again by going back to it, and has its name in the message as the last one", async () => {
    const { asked, saves } = page();
    pick("oa");
    step("final");
    step("oa", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value]).toEqual([["oa"], "oa"]);
    await saves[0].end(full());
    expect([box().value, said()]).toEqual(["applied", ["Stage was not saved. Storage is full."]]);
  });

  it("the last of two earlier ones can still be on its way, and going back to the first takes that back", async () => {
    const { asked, saves } = page();
    pick("oa");
    pick("offer");
    await saves[0].end();
    step("oa", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value]).toEqual([["oa", "offer", "oa"], "oa"]);
  });

  it("going back to what is stored takes back an earlier one that is on its way", async () => {
    const { asked, saves } = page();
    pick("oa");
    step("applied", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value]).toEqual([["oa", "applied"], "applied"]);
    await saves[0].end();
    expect(box().value).toBe("applied");
    await saves[1].end();
    expect([box().value, said()]).toEqual(["applied", []]);
  });

  it("an earlier one can land, and going back to that one is no change", async () => {
    const { asked, saves } = page();
    pick("oa");
    step("final");
    await saves[0].end();
    expect(box().value).toBe("final");
    step("oa", { key: "ArrowUp" });
    await tick(1000);
    expect([asked(), box().value]).toEqual([["oa"], "oa"]);
  });

  it("what somebody else did during an earlier save is not taken for seen", async () => {
    const { news, saves, state } = page(), before = state();
    pick("oa");
    news("final"); // the box still shows the choice
    step("offer");
    await saves[0].end(refused());
    expect([box().value, said()]).toEqual(["offer", []]);
    await tick(1000);
    expect(saves[1].knew).toBe(before);
    await saves[1].end(refused());
    expect([box().value, said()]).toEqual(["final", ["Stage was not saved. Changed elsewhere."]]);
  });

  it("what somebody else did during an earlier save is said with the reason of the last one, where that fails for another", async () => {
    const { news, saves } = page();
    pick("oa");
    step("offer");
    await saves[0].end(refused());
    news("final");
    await tick(1000);
    await saves[1].end(full());
    expect([box().value, said()]).toEqual(["final", ["Stage was not saved. Changed elsewhere. Storage is full."]]);
  });

  it("and is said where they went back to what they knew, by a save that is asked for all the same, and not again of a later one", async () => {
    const { asked, news, saves, state } = page();
    // One that was saved is a row of its own, and the next one begins another.
    pick("saved");
    await saves[0].end();
    const before = state();
    pick("oa");
    step("offer");
    await saves[1].end(refused());
    news("final");
    step("saved", { key: "ArrowUp" });
    expect([asked(), said()]).toEqual([["saved", "oa"], []]);
    await tick(1000);
    expect([asked(), saves[2].knew === before, box().value]).toEqual([["saved", "oa", "saved"], true, "saved"]);
    await saves[2].end(refused());
    expect([box().value, said()]).toEqual(["final", ["Stage was not saved. Changed elsewhere."]]);
    // Now they know, so going back to what they see is no change.
    step("oa", { key: "ArrowUp" });
    step("final");
    await tick(1000);
    expect(asked()).toEqual(["saved", "oa", "saved"]);
    pick("applied");
    await saves[3].end(full());
    expect(said().at(-1)).toBe("Stage was not saved. Storage is full.");
  });

  it.each<[string, (() => Error) | undefined, string]>([["was saved", undefined, "oa"], ["found the storage full", full, "applied"]])("an earlier one that %s asks for no save and says nothing, where they went back to what they knew", async (_, why, known) => {
    const { asked, saves } = page();
    pick("oa");
    step("offer");
    await saves[0].end(why?.());
    step(known, { key: "ArrowUp" });
    await tick(5000);
    expect([asked(), box().value, said()]).toEqual([["oa"], known, []]);
  });

  it("nor what came in after an earlier one had landed", async () => {
    const { news, saves, state } = page();
    pick("oa");
    step("offer");
    await saves[0].end();
    const landed = state();
    news("applied");
    await tick(1000);
    expect([saves[1].chosen, saves[1].knew === landed]).toEqual(["offer", true]);
  });
});

// Somebody who opens the list goes on choosing. What the keys had led to before that was only passed.
describe("while the list of the drop-down is open", () => {
  describe("and the browser says so", () => {
    const OPENERS: [string, () => void][] = [["a press", press], ["an arrow", () => key("ArrowDown")], ["an arrow with Alt", () => key("ArrowDown", { altKey: true })], ["Space", () => key(" ")], ["F4", () => key("F4")], ["Enter", () => key("Enter")]];

    it.each(OPENERS)("after %s, nothing is saved, and the second begins as it closes", async (_, open) => {
      const { asked } = page(), { opens, closes } = sayingBrowser();
      step("oa");
      await tick(500);
      open();
      opens();
      await tick(10_000);
      expect([asked(), box().value]).toEqual([[], "oa"]);
      closes();
      await tick(900);
      expect(asked()).toEqual([]);
      await tick(100);
      expect([asked(), box().value]).toEqual([["oa"], "oa"]);
      await tick(5000);
      expect(asked()).toEqual(["oa"]);
    });

    it.each(OPENERS)("after %s, an entry of it is saved at once, and what was passed before is not", async (_, open) => {
      const { asked } = page(), { opens, closes } = sayingBrowser();
      step("oa");
      open();
      opens();
      await tick(3000);
      closes(); // some browsers report the choice before that, and some after it
      fromList("final");
      expect([asked(), box().value]).toEqual([["final"], "final"]);
      await tick(5000);
      expect(asked()).toEqual(["final"]);
    });

    it("the stored one can be chosen there, and nothing is saved", async () => {
      const { asked } = page(), { opens } = sayingBrowser();
      step("oa");
      press();
      opens();
      await tick(3000);
      fromList("applied");
      await tick(5000);
      expect([asked(), box().value]).toEqual([[], "applied"]);
    });

    it("a key that the page hears all the same is one step more", async () => {
      const { asked } = page(), { opens, closes } = sayingBrowser();
      step("oa");
      press();
      opens();
      await tick(3000);
      step("final", { key: "f" });
      key("Enter");
      await tick(3000);
      expect([asked(), box().value]).toEqual([[], "final"]);
      closes();
      await tick(1000);
      expect(asked()).toEqual(["final"]);
    });

    it.each<[string, (page: { leave: () => void }) => void]>([
      ["the focus goes elsewhere", () => { act(() => screen.getByLabelText("Search").focus()); }],
      ["somebody presses elsewhere", () => { fireEvent.pointerDown(screen.getByLabelText("Search")); }],
      ["the drop-down leaves the page", ({ leave }) => leave()],
    ])("what waits is saved as %s", async (_, stop) => {
      const at = page(), { opens } = sayingBrowser();
      act(() => box().focus());
      step("oa");
      press();
      opens();
      await tick(3000);
      stop(at);
      expect(at.asked()).toEqual(["oa"]);
      await tick(5000);
      expect(at.asked()).toEqual(["oa"]);
    });

    it("Enter that opens none is the last stop, and a press that opens none is not", async () => {
      const { asked, saves } = page();
      sayingBrowser();
      step("oa");
      key("Enter");
      await tick(50); // by then a list would be open
      expect(asked()).toEqual(["oa"]);
      await saves[0].end();
      step("final");
      await tick(900);
      press();
      await tick(900);
      expect(asked()).toEqual(["oa"]);
      await tick(100);
      expect(asked()).toEqual(["oa", "final"]);
    });

    it.each(FIELDS)("a zone beside a date is not saved either (%s)", async (name, label) => {
      const { zones } = field(name), { opens } = sayingBrowser();
      step("Europe/Paris", { label });
      press(label);
      opens(label);
      await tick(5000);
      expect([zones(), box(label).value]).toEqual([[], "Europe/Paris"]);
      fromList("Europe/Rome", label);
      expect([zones(), box(label).value]).toEqual([["Europe/Rome"], "Europe/Rome"]);
    });
  });

  // Then what opens a list in one browser or another counts as opening it.
  describe("and the browser cannot say so", () => {
    const OPENERS: [string, () => void][] = [["a press", press], ["Space", () => key(" ")], ["ArrowDown with Alt", () => key("ArrowDown", { altKey: true })], ["ArrowUp with Alt", () => key("ArrowUp", { altKey: true })]];

    it.each(OPENERS)("after %s, nothing is saved until the focus goes elsewhere", async (_, open) => {
      const { asked } = page();
      act(() => box().focus());
      step("oa");
      await tick(500);
      open();
      await tick(10_000);
      expect([asked(), box().value]).toEqual([[], "oa"]);
      act(() => screen.getByLabelText("Search").focus());
      expect(asked()).toEqual(["oa"]);
    });

    it.each<[string, () => void]>([["Escape", () => key("Escape")], ["Enter", () => key("Enter")], ["one more step with the keys", () => step("oa", { key: "o" })]])("the second begins with %s", async (_, close) => {
      const { asked } = page();
      step("final");
      key(" ");
      await tick(5000);
      close();
      const { value } = box();
      await tick(999);
      expect(asked()).toEqual([]);
      await tick(1);
      expect([asked(), box().value]).toEqual([[value], value]);
    });

    it.each<[string, () => void]>([["a press", press], ["Space, with Enter", () => { key(" "); key("Enter"); }]])("after %s, an entry of it is saved at once and alone", async (_, open) => {
      const { asked } = page();
      step("oa");
      open();
      fromList("final");
      expect([asked(), box().value]).toEqual([["final"], "final"]);
      await tick(5000);
      expect(asked()).toEqual(["final"]);
    });

    it("Enter saves what waits, and a step after it waits again", async () => {
      const { asked, saves } = page();
      step("oa");
      key("Enter");
      expect(asked()).toEqual(["oa"]);
      await saves[0].end();
      step("final");
      await tick(999);
      expect(asked()).toEqual(["oa"]);
      await tick(1);
      expect(asked()).toEqual(["oa", "final"]);
    });

    it("an arrow alone does not count as opening it", async () => {
      const { asked } = page();
      step("oa");
      key("ArrowDown");
      await tick(1000);
      expect(asked()).toEqual(["oa"]);
    });
  });
});

describe("the drop-downs of one page", () => {
  it("save each their own when somebody goes from one to the next with Tab", async () => {
    const asked: string[] = [];
    const one = (label: string) => <DropDown aria-label={label} value="applied" options={STAGES} onChange={(id) => { asked.push(`${label} ${id}`); }} />;
    render(<>{one("Stage")}{one("Former stage")}<TextField label="Title" value="" onCommit={() => {}} /></>);
    act(() => box().focus());
    step("oa");
    fireEvent.keyDown(box(), { key: "Tab" });
    act(() => box("Former stage").focus());
    expect(asked).toEqual(["Stage oa"]);
    step("offer", { label: "Former stage" });
    expect(asked).toEqual(["Stage oa"]);
    act(() => screen.getByLabelText("Title").focus());
    await tick(5000);
    expect(asked).toEqual(["Stage oa", "Former stage offer"]);
  });

  it("tell nobody to hold still for a choice by a pointer, and once for all steps with the keys, until just before it is saved or taken back", async () => {
    const told: unknown[] = [];
    const Menu = () => <select aria-label="Stage" {...useDropDown("applied", (id) => { told.push(id); }, (waits) => { told.push(waits); })}>{STAGES.map(({ id }) => <option key={id}>{id}</option>)}</select>;
    render(<Menu />);
    pick("oa");
    expect(told.splice(0)).toEqual(["oa"]);
    for (const [last, all] of [["final", [true, false, "final"]], ["applied", [true, false]]] as const) {
      step("oa");
      step(last);
      expect(told).toEqual([true]);
      await tick(5000);
      expect(told.splice(0)).toEqual(all);
    }
  });
});

describe("the time zone beside a date", () => {
  it.each(FIELDS)("of a %s is saved once, at the last stop with the keys", async (name, label) => {
    const { zones, saves } = field(name);
    for (const zone of [PARIS, "Europe/Rome", TORONTO]) {
      step(zone, { label });
      expect([box(label).value, zones()]).toEqual([zone, []]);
      await tick(100);
    }
    await tick(900);
    expect(zones()).toEqual([TORONTO]);
    await saves[0].end(true);
    step(PARIS, { label });
    fireEvent.keyDown(box(label), { key: "Enter" });
    expect(zones()).toEqual([TORONTO, PARIS]);
    pick(SEOUL, label);
    expect(zones()).toEqual([TORONTO, PARIS, SEOUL]);
    await tick(5000);
    expect(zones()).toEqual([TORONTO, PARIS, SEOUL]);
  });

  it.each(FIELDS)("of a %s is saved as the field leaves the page, once, and not when it is back at the stored one", async (name, label) => {
    const { zones, store } = field(name);
    step(PARIS, { label });
    step(SEOUL, { label, key: "ArrowUp" });
    await tick(1000);
    expect([zones(), box(label).value]).toEqual([[], SEOUL]);
    step(PARIS, { label });
    store(null);
    await tick(5000);
    expect(zones()).toEqual([PARIS]);
  });

  it.each(FIELDS)("of a %s stays in the box when somebody else picks another one meanwhile, and does not go over that", async (name, label) => {
    const { zones, store } = field(name);
    step(PARIS, { label });
    store({ at, tz: TORONTO });
    expect(box(label).value).toBe(PARIS);
    await tick(1000);
    expect([zones(), box(label).value, said().length, said()[0]]).toEqual([[], TORONTO, 1, expect.stringContaining(`"${name}" changed elsewhere`)]);
  });

  // A year of two digits is what a browser has of "2026" after the second key. Whoever is done with the date gets the whole year.
  it.each(FIELDS)("of a %s ends no year that is being typed, once it is saved with Enter or chosen by a pointer after some steps", async (name, label) => {
    sayingBrowser(); // else the wait is over with the press by itself
    const { zones } = field(name), date = screen.getByLabelText(`${name} date and time`) as HTMLInputElement, typed = "0020-12-24T09:00";
    const typing = async () => { fireEvent.change(date, { target: { value: typed } }); fireEvent.pointerDown(date); await tick(5000); return [date.value, zones()]; };
    step(PARIS, { label });
    fireEvent.keyDown(box(label), { key: "Enter" });
    await tick(50);
    expect(await typing()).toEqual([typed, [PARIS]]);
    fireEvent.change(date, { target: { value: "2026-12-24T09:00" } });
    step(SEOUL, { label });
    pick(TORONTO, label);
    expect(await typing()).toEqual([typed, [PARIS, PARIS, TORONTO]]);
  });

  it.each(FIELDS)("of a %s asks for no save where they only pass through it, also when that of the date has failed", async (name, label) => {
    const { zones, saves } = field(name);
    fireEvent.change(screen.getByLabelText(`${name} date and time`), { target: { value: "2026-12-24T09:00" } });
    await saves[0].end(false);
    fireEvent.focus(box(label));
    fireEvent.keyDown(box(label), { key: "Tab" });
    fireEvent.blur(box(label));
    await tick(5000);
    expect(zones()).toEqual([SEOUL]);
  });

  it.each(FIELDS)("of a %s can go back with the keys to one that nobody knows", async (name, label) => {
    const { zones } = field(name, "KST"), known = `KST (read as ${TORONTO})`;
    const first = () => [box(label).options[0].text, box(label).selectedOptions[0].text];
    expect(first()).toEqual([known, known]);
    step(PARIS, { label });
    expect(first()).toEqual([known, PARIS]);
    step("KST", { label, key: "k" });
    await tick(1000);
    expect([first(), zones()]).toEqual([[known, known], []]);
  });
});
