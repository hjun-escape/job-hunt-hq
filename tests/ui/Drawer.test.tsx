import { useState, type SetStateAction } from "react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { absentCapabilities } from "../../src/capabilities/types";
import { AppContext } from "../../src/store/context";
import { Repository } from "../../src/store/repository";
import { createStore } from "../../src/store/store";
import { Drawer } from "../../src/ui/Drawer";
import { OpenDrawers } from "../../src/ui/OpenDrawers";
import { DrawersOverPage } from "../../src/ui/WhyReadOnly";
import { openAt, pass, press } from "../app/openAt";
import { app, now, step } from "../domain/made";
import { click, COUNTINGS, down, later as laterDay, lift, madeBefore, ownClock, take, tap } from "./clicks";

describe("Drawer focus", () => {
  it("moves focus into the dialog on open and restores it on close", () => {
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    const { rerender } = render(<Drawer open title="T" onClose={() => {}}>body</Drawer>);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    rerender(<Drawer open={false} title="T" onClose={() => {}}>body</Drawer>);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});

it("stands beside the page and not in it, and counts itself for as long as it is open", () => {
  const count = vi.fn();
  const page = (open: boolean) => <OpenDrawers value={count}><Drawer open={open} title="T" onClose={() => {}}>body</Drawer></OpenDrawers>;
  const { container, rerender, unmount } = render(page(false));
  const calls = () => count.mock.calls.splice(0).flat();
  expect(calls()).toEqual([]);
  rerender(page(true));
  expect([calls(), container.contains(screen.getByRole("dialog"))]).toEqual([[1], false]);
  rerender(page(true));
  expect(calls()).toEqual([]);
  rerender(page(false));
  expect([calls(), screen.queryByRole("dialog")]).toEqual([[-1], null]);
  rerender(page(true));
  unmount();
  expect([calls(), screen.queryByRole("dialog")]).toEqual([[1, -1], null]);
});

it("has its title as its name, also where that has several parts", async () => {
  render(<Drawer open title={<span>Fernway <span className="muted">·</span> <a href="#/companies">Data Engineer</a></span>} onClose={() => {}}>body</Drawer>);
  expect(screen.getByRole("dialog", { name: "Fernway · Data Engineer" })).toBeTruthy(); cleanup();
  await openAt(now, { apps: [app("Fernway")], hash: "#/applications/Fernway" });
  expect(screen.getByRole("dialog", { name: "Fernway · Data Engineer" })).toBeTruthy();
});

it("stays open when text is selected out of it, and closes with the next press beside it", () => {
  const onClose = vi.fn();
  render(<Drawer open title="T" onClose={onClose}><textarea /></Drawer>);
  const backdrop = document.querySelector(".drawer-backdrop")!;
  fireEvent.mouseDown(screen.getByRole("textbox")); fireEvent.mouseUp(backdrop); fireEvent.click(backdrop);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.mouseDown(backdrop); fireEvent.mouseUp(backdrop); fireEvent.click(backdrop);
  return vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

describe("Drawer closeGuard", () => {
  it("asks the close guard before Escape, ✕ and backdrop close it", async () => {
    const onClose = vi.fn();
    let allow = false;
    const closeGuard = vi.fn(() => allow);
    render(
      <Drawer open title="T" onClose={onClose} closeGuard={closeGuard}>
        body
      </Drawer>,
    );

    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("dialog").parentElement as HTMLElement);
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(closeGuard).toHaveBeenCalledTimes(3);

    allow = true;
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
      await Promise.resolve();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Drawer of somebody who can change nothing", () => {
  const LINE = "You can look at this tracker but not change it. Only its owner and Editors can. If you are one of them, reload the page.";
  const STORAGE = "Storage is unavailable in this view. You can browse, but changes will not be saved.";
  const show = (state: { canEdit?: boolean; readOnly?: boolean }, onClose = () => {}) => {
    const store = createStore({ ready: true, ...state });
    const services = { store, repo: new Repository(null, store), caps: absentCapabilities() };
    return render(<AppContext.Provider value={services}><Drawer open title="Fernway" onClose={onClose}><input aria-label="Name" /></Drawer></AppContext.Provider>);
  };

  it.each([
    ["a viewer", { canEdit: false }, "note", LINE],
    ["an editor whose storage failed", { readOnly: true }, "alert", STORAGE],
    ["a viewer whose storage failed", { canEdit: false, readOnly: true }, "alert", STORAGE],
  ])("tells %s why, above the record", (_who, state, role, line) => {
    show(state);
    const dialog = screen.getByRole("dialog");
    expect(screen.getAllByRole(role).map((el) => el.textContent)).toEqual([line]);
    expect(dialog.querySelector(".drawer-body")?.firstElementChild).toBe(screen.getByRole(role));
    expect(dialog.querySelectorAll(".banner")).toHaveLength(1);
  });

  it("is what it always was for an editor with working storage", () => {
    // Each drawer gives its title an id of its own.
    const drawn = () => document.querySelector(".drawer-backdrop")!.outerHTML.replaceAll(document.querySelector(".drawer-title")!.id, "title");
    show({});
    const withState = drawn();
    expect(screen.getByRole("dialog").querySelector(".banner")).toBeNull();
    cleanup();
    render(<Drawer open title="Fernway" onClose={() => {}}><input aria-label="Name" /></Drawer>);
    expect(drawn()).toBe(withState);
  });

  /** A drawer over a page that counts, as the shell does, how many cover its line. */
  const overPage = (state: { canEdit?: boolean; readOnly?: boolean }) => {
    const store = createStore({ ready: true, ...state });
    const services = { store, repo: new Repository(null, store), caps: absentCapabilities() };
    let covering = 0;
    const count = vi.fn((next: SetStateAction<number>) => { covering = typeof next === "function" ? next(covering) : next; });
    const page = (open: boolean) => <AppContext.Provider value={services}><DrawersOverPage value={count}><Drawer open={open} title="Fernway" onClose={() => {}}>One</Drawer></DrawersOverPage></AppContext.Provider>;
    const { rerender } = render(page(false));
    return { store, count, covering: () => covering, show: (open: boolean) => rerender(page(open)) };
  };

  it.each([["a viewer", { canEdit: false }], ["an editor whose storage failed", { readOnly: true }]])("covers the line of the page for %s, for as long as it is open", (_who, state) => {
    const { covering, show } = overPage(state);
    expect(covering()).toBe(0);
    show(true);
    expect(covering()).toBe(1);
    show(false);
    expect(covering()).toBe(0);
  });

  it("has the page count nothing for an editor with working storage, because that draws the whole page once more", () => {
    const { store, count, covering, show } = overPage({});
    show(true);
    show(false);
    expect(count).not.toHaveBeenCalled();
    show(true);
    act(() => { store.setState({ readOnly: true }); });
    expect(covering()).toBe(1);
  });

  it("keeps the focus on the drawer and closes with Escape", async () => {
    const onClose = vi.fn();
    show({ canEdit: false }, onClose);
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: "Escape" }); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the second click of a double one", () => {
  afterEach(() => { vi.useRealTimers(); });
  const box = () => screen.queryByRole("dialog");
  const behind = () => box()!.parentElement as HTMLElement;
  /** A page with a button that opens a drawer after `ms`, and one that does as it goes down. The drawer has a button, a box to tick,
   * a label, a link and a choice. */
  function show(ms = 0) {
    const pressed = vi.fn();
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => (ms ? setTimeout(setOpen, ms, true) : setOpen(true))}>Open</button><button onMouseDown={() => setOpen(true)}>Open at once</button><button onClick={() => pressed()}>Done</button><select aria-label="Status"><option>Any</option></select>
          <Drawer open={open} title="T" onClose={() => setOpen(false)}>
            <button onClick={() => pressed()}>Delete</button><input type="checkbox" /><label>Sure<input type="radio" onChange={() => pressed()} /></label><a href="#/gone">Away</a><select aria-label="Stage"><option>Saved</option></select>
          </Drawer>
        </>
      );
    }
    render(<Page />);
    return pressed;
  }
  const opener = () => screen.getByText("Open"), closer = () => screen.getByRole("button", { name: "Close" });
  /** Whether a choice would open, and a text get the cursor, as the button goes down for the `nth` time. */
  const takes = (label: string, nth: number) => fireEvent.mouseDown(screen.getByLabelText(label), { detail: nth });
  /** The page some seconds after it was drawn. */
  async function later(ms?: number) { ownClock(); const pressed = show(ms); await pass(5000); return pressed; }

  it("does nothing in the drawer that the first one opened: neither behind it nor on what is in it", async () => {
    const pressed = show();
    window.location.hash = "";
    await click(opener());
    for (const nth of [2, 3]) {
      for (const el of [screen.getByText("Delete"), screen.getByRole("checkbox"), screen.getByRole("link"), closer(), behind()]) await click(el, nth);
    }
    expect([!!box(), pressed.mock.calls.length, screen.getByRole<HTMLInputElement>("checkbox").checked, window.location.hash]).toEqual([true, 0, false, ""]);
    expect([takes("Stage", 2), takes("Stage", 1)]).toEqual([false, true]);
  });
  it("does nothing on the page once the first one closed the drawer", async () => {
    const pressed = show();
    for (const close of [behind, closer]) {
      await click(opener()); await click(close());
      for (const nth of [2, 3]) for (const el of [opener(), screen.getByText("Done")]) await click(el, nth);
      expect([box(), pressed.mock.calls.length, takes("Status", 2)]).toEqual([null, 0, false]);
    }
    await click(screen.getByText("Done")); await click(screen.getByText("Done"), 2);
    expect([pressed.mock.calls.length, takes("Status", 2)]).toEqual([2, true]);
    // A row can also begin on what gives no click, such as a button that is off.
    await click(opener()); await click(closer());
    fireEvent.mouseDown(screen.getByText("Done"), { detail: 1 }); await click(screen.getByText("Done"), 2);
    expect(pressed).toHaveBeenCalledTimes(3);
  });
  it("counts where both began in it, and closes it after a click of its own", async () => {
    const pressed = show();
    await click(opener()); await click(screen.getByText("Delete")); await click(screen.getByText("Delete"), 2);
    expect(pressed).toHaveBeenCalledTimes(2);
    await click(behind(), 2);
    expect(box()).toBeNull();
  });
  it("does nothing in one that is opened again, whatever was pressed in it before", async () => {
    show();
    await click(opener()); await click(screen.getByText("Delete")); await click(behind()); expect(box()).toBeNull();
    await click(opener()); await click(behind(), 2);
    expect(box()).not.toBeNull();
  });
  it("leaves a single click right after the opening alone, and the keyboard, which counts none", async () => {
    const pressed = show();
    await click(opener()); await click(screen.getByText("Delete"));
    fireEvent.click(screen.getByText("Delete"), { detail: 0 });
    expect(pressed).toHaveBeenCalledTimes(2);
    await click(behind());
    expect(box()).toBeNull();
    fireEvent.click(opener(), { detail: 0 });
    await act(async () => { fireEvent.click(behind(), { detail: 0 }); });
    expect(box()).toBeNull();
  });

  describe.each(COUNTINGS)("of a finger, in a browser that counts taps up to $upTo", ({ nth }) => {
    const at: [number, number] = [200, 100], remove = () => screen.getByText("Delete");

    it.each([100, 200, 350, 450])("is no press of its own, and neither are the next two, %i ms apart", async (ms) => {
      const pressed = await later();
      await tap(opener(), at);
      for (const index of [1, 2, 3]) { await pass(ms); await tap(remove(), at, nth(index)); expect([!!box(), pressed.mock.calls.length]).toEqual([true, 0]); }
      await pass(5000); await tap(closer(), at);
      for (const index of [1, 2, 3]) { await pass(ms); await tap(screen.getByText("Done"), at, nth(index)); expect([box(), pressed.mock.calls.length]).toEqual([null, 0]); }
    });
    it("is a press 50 px away, or after 600 ms", async () => {
      const pressed = await later();
      await tap(opener(), at); await pass(200); await tap(remove(), [230, 140], nth(1));
      expect(pressed).toHaveBeenCalledTimes(1);
      await pass(5000); await tap(closer(), at); await pass(600); await tap(screen.getByText("Done"), at, nth(1));
      expect([box(), pressed.mock.calls.length]).toEqual([null, 2]);
    });
    it.each([[0, 6], [1, 7], [299, 7]])("holds up steady taps only for a while: where the drawer takes %i ms to come, tap %i and all after it count", async (takes, first) => {
      const pressed = await later(takes), counted: number[] = [];
      await tap(opener(), at);
      for (const n of [2, 3, 4, 5, 6, 7, 8]) {
        await pass(300);
        const before = pressed.mock.calls.length;
        await tap(remove(), at, nth(n - 1));
        if (pressed.mock.calls.length > before) counted.push(n);
      }
      expect(counted).toEqual([6, 7, 8].filter((n) => n >= first));
    });
  });

  describe("of a finger", () => {
    const remove = () => screen.getByText("Delete");

    it("is told by the time since the drawer came", async () => {
      const pressed = await later();
      await tap(opener()); await pass(499);
      await tap(remove()); await tap(behind());
      expect([!!box(), pressed.mock.calls.length]).toEqual([true, 0]);
      fireEvent.click(remove(), { detail: 0 }); // with a key
      expect(pressed).toHaveBeenCalledTimes(1);
      await pass(500); await tap(remove());
      expect(pressed).toHaveBeenCalledTimes(2);
      await tap(behind());
      expect(box()).toBeNull();
      await pass(500); await tap(opener()); await pass(500); await tap(behind());
      expect(box()).toBeNull();
      // With the mouse a first click is one, however soon.
      await pass(500); await tap(opener()); await click(behind());
      expect(box()).toBeNull();
    });
    it("goes by a clock that nobody can set: one that was set back in between changes nothing", async () => {
      const pressed = await later(), setBack = () => vi.setSystemTime(Date.now() - 3_600_000);
      await tap(opener()); setBack(); await pass(300); await tap(remove()); setBack(); await pass(499); await tap(remove()); await tap(behind());
      expect([!!box(), pressed.mock.calls.length]).toEqual([true, 0]);
      await pass(500); await tap(remove());
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    it.each([
      ["500 ms after the drawer came is none when it was made 100 ms after that", 500, 400, 0],
      ["is none either when it was made before the drawer came", 1000, 1200, 0],
      ["is a press of its own when it was made 500 ms after that", 1000, 500, 1],
    ])("goes by when it was made and not by when a page that hung heard of it: one heard %s", async (_which, ms, late, count) => {
      const pressed = await later();
      await tap(opener()); await pass(ms); await tap(remove(), [0, 0], 1, "touch", late);
      expect([!!box(), pressed.mock.calls.length]).toEqual([true, count]);
    });
    it("and of two that a page heard of late, the second one is none after one that was stopped, by when both were made", async () => {
      const pressed = await later();
      await tap(opener()); await pass(3000); await tap(remove(), [0, 0], 1, "touch", 2600); await tap(remove(), [0, 0], 1, "touch", 2200); // after 400 and 800 ms
      expect(pressed).toHaveBeenCalledTimes(0);
      await tap(remove(), [0, 0], 1, "touch", 1700); // after 1,300 ms
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    it("does nothing 200 ms after the mouse opened the drawer at that place, whatever that pressed since, and counts elsewhere", async () => {
      const pressed = await later(); await tap(document.body, [300, 300]);
      await click(opener()); await pass(200); await tap(remove()); expect(pressed).toHaveBeenCalledTimes(0);
      await pass(5000); await click(closer()); await click(opener()); await click(remove()); await tap(remove()); expect(pressed).toHaveBeenCalledTimes(1);
      await tap(remove(), [0, 40]); expect(pressed).toHaveBeenCalledTimes(2);
    });
    it("is told once for all that it sends, for a second at most", async () => {
      const pressed = await later(), clicks = () => { fireEvent.click(remove(), { detail: 1 }); return pressed.mock.calls.length; };
      await tap(opener()); await pass(400); await tap(remove()); // none
      await pass(999); expect(clicks()).toBe(0);
      await pass(5000); expect(clicks()).toBe(1);
      await tap(closer()); await pass(5000); await tap(opener()); await pass(400); await tap(remove()); await pass(1000); expect(clicks()).toBe(2);
    });
    it("and by the time since it went", async () => {
      const pressed = await later();
      for (const close of [behind, closer]) {
        await tap(opener()); await pass(5000); await tap(close()); await pass(499);
        await tap(screen.getByText("Done")); await tap(opener());
        expect([box(), pressed.mock.calls.length]).toEqual([null, 0]);
        await pass(500);
      }
      await tap(screen.getByText("Done"));
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    it("and by the time since the last one that was stopped, until 1,500 ms after the drawer came", async () => {
      const pressed = await later();
      await tap(opener());
      for (const ms of [400, 499]) { await pass(ms); await tap(remove()); }
      expect(pressed).toHaveBeenCalledTimes(0);
      await pass(500); await tap(remove()); // after 1,399 ms
      expect(pressed).toHaveBeenCalledTimes(1);
      for (const [last, count] of [[299, 1], [300, 2]]) {
        await pass(5000); await tap(closer()); await pass(5000); await tap(opener());
        for (const ms of [400, 400, 400, last]) { await pass(ms); await tap(remove()); }
        expect(pressed).toHaveBeenCalledTimes(count);
      }
    });
    it("and by its place: one that is 40 px from the press before it, stopped or not, is a press of its own", async () => {
      const pressed = await later();
      await tap(opener(), [200, 100]); await tap(remove(), [224, 131]);
      expect(pressed).toHaveBeenCalledTimes(0);
      await tap(remove(), [200, 163]); // 40 px from there
      expect(pressed).toHaveBeenCalledTimes(1);
      await tap(remove(), [200, 100]); // where the first one was
      expect(pressed).toHaveBeenCalledTimes(2);
      await tap(behind(), [20, 700]); await tap(screen.getByText("Done"), [20, 700]);
      expect([box(), pressed.mock.calls.length]).toEqual([null, 2]);
      await tap(screen.getByText("Done"), [20, 600]);
      expect(pressed).toHaveBeenCalledTimes(3);
    });
    it.each(["touch", "pen"] as const)("and one of its own ends the row: what is tapped after it at its place counts too, by %s, until a drawer comes or goes again", async (kind) => {
      const pressed = await later(), at: [number, number] = [200, 163];
      await tap(opener(), [200, 100], 1, kind); await tap(remove(), [200, 100], 1, kind); // that one is stopped
      for (const count of [1, 2, 3]) { await tap(remove(), at, 1, kind); expect(pressed).toHaveBeenCalledTimes(count); await pass(100); }
      await tap(closer(), at, 1, kind); await pass(100); await tap(screen.getByText("Done"), at, 1, kind);
      expect([box(), pressed.mock.calls.length]).toEqual([null, 3]);
    });
    it.each([
      ["goes on the same way, 70 px from the first by then, is none", [235, 270], []],
      ["goes back past the first, 35 px from it but 70 from the press before, is one", [235, 165], [165]],
    ])("and by the place of the press before it, though that was stopped: one that %s", async (_which, places, own) => {
      const pressed = await later(), counted: number[] = [];
      await tap(opener(), [200, 100]);
      for (const x of places) {
        await pass(100);
        const before = pressed.mock.calls.length;
        await tap(remove(), [x, 100]);
        if (pressed.mock.calls.length > before) counted.push(x);
      }
      expect(counted).toEqual(own);
    });
    it("is one press with all that it sends: a label passes its click on, and some send nothing as they go down", async () => {
      const pressed = await later(), sure = () => screen.getByText("Sure");
      await tap(opener(), [200, 100]); await tap(sure(), [200, 100]);
      expect(pressed).toHaveBeenCalledTimes(0);
      const clickOnly = (y: number) => { down(remove(), "touch"); fireEvent.click(remove(), { detail: 1, clientX: 200, clientY: y }); };
      clickOnly(100);
      expect(pressed).toHaveBeenCalledTimes(0);
      clickOnly(200);
      expect(pressed).toHaveBeenCalledTimes(1);
      await tap(sure(), [200, 300]);
      expect(pressed).toHaveBeenCalledTimes(2);
    });
    it("is told for each of two that were down at once", async () => {
      const pressed = await later(), up = (y: number) => { for (const send of [fireEvent.mouseDown, fireEvent.click]) send(remove(), { detail: 1, clientX: 200, clientY: y }); };
      await tap(opener(), [200, 100]);
      down(remove(), "touch"); down(remove(), "touch"); up(100);
      expect(pressed).toHaveBeenCalledTimes(0);
      up(200);
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    describe("that went down before a drawer came or went", () => {
      const far = { detail: 1, clientX: 20, clientY: 600 };
      /** What a finger still sends as it goes up there. */
      const up = (el: Element, at = far) => act(async () => { fireEvent.mouseDown(el, at); fireEvent.click(el, at); });
      const escape = () => act(async () => { fireEvent.keyDown(window, { key: "Escape" }); });

      it.each(["touch", "pen"])("does nothing wherever it lies, by %s, and what is pressed after that counts", async (kind) => {
        const pressed = await later(700);
        await tap(opener(), [200, 100]); await pass(600);
        down(document.body, kind); await pass(400); // the drawer has come meanwhile
        expect(fireEvent.mouseDown(screen.getByLabelText("Stage"), far)).toBe(false); // or its choices would open
        for (const el of [remove(), screen.getByRole("checkbox"), behind()]) await up(el);
        expect([!!box(), pressed.mock.calls.length, screen.getByRole<HTMLInputElement>("checkbox").checked]).toEqual([true, 0, false]);
        await tap(remove(), [200, 300]); expect(pressed).toHaveBeenCalledTimes(1);
        await pass(5000); down(remove(), kind); await pass(300); await escape(); await pass(5000);
        await up(screen.getByText("Done")); expect([box(), pressed.mock.calls.length]).toEqual([null, 1]);
        await tap(screen.getByText("Done"), [200, 300]); expect(pressed).toHaveBeenCalledTimes(2);
      });
      it("is the first one of a double tap: a second one at its place is none either, and one 40 px away counts", async () => {
        const pressed = await later(700);
        for (const [y, count] of [[639, 0], [640, 1]] as const) {
          await tap(opener(), [200, 100]); await pass(600); down(document.body, "touch"); await pass(200);
          await up(remove()); await pass(200); await tap(remove(), [20, y]);
          expect(pressed).toHaveBeenCalledTimes(count);
          await pass(5000); await escape(); await pass(5000);
        }
      });
      it("counts with a mouse", async () => {
        const pressed = await later(700);
        await tap(opener(), [200, 100]); await pass(600); down(document.body, "mouse"); await pass(200); await up(remove());
        expect(pressed).toHaveBeenCalledTimes(1);
      });
    });
    describe("in Safari, which says of a click when the page heard of it, and only of the finger when that went down,", () => {
      /** A tap that a page which hung heard of so many ms late. */
      const heard = (el: Element, y: number, late: number) => act(async () => {
        down(el, "touch", performance.now() - late);
        for (const send of [fireEvent.mouseDown, fireEvent.click]) send(el, { detail: 1, clientX: 200, clientY: y });
      });
      it.each([
        [500, 1, 0], [500, 0, 1], // made 499 and 500 ms after the drawer came
      ])("is told by that: %i ms after the drawer came, and made %i ms before that", async (ms, late, count) => {
        const pressed = await later();
        await tap(opener(), [200, 100]); await pass(ms); await heard(remove(), 100, late); expect(pressed).toHaveBeenCalledTimes(count);
        await pass(5000); await tap(closer(), [200, 100]); await pass(3000 + ms); await heard(screen.getByText("Done"), 100, 3000 + late); expect(pressed).toHaveBeenCalledTimes(2 * count);
        await pass(3000); await heard(screen.getByText("Done"), 300, 2900); expect(pressed).toHaveBeenCalledTimes(2 * count + 1);
      });
      it("and so is the time since the last one that was stopped", async () => {
        const pressed = await later();
        await tap(opener(), [200, 100]); await pass(1000);
        await heard(remove(), 100, 600); await heard(remove(), 100, 101); expect(pressed).toHaveBeenCalledTimes(0); // after 400 and 899 ms
        await pass(500); await heard(remove(), 100, 101); expect(pressed).toHaveBeenCalledTimes(1); // after 1,399 ms
      });
    });
    describe.each([
      ["in Chromium, which says of a click when the finger came up,", (ago: number) => ago],
      ["in Safari, should it do the same, which says of a click when the page heard of it,", () => 0],
    ])("of several that a page which hung hears of before the first click, %s", (_where, clickedBefore) => {
      type Tap = [on: () => Element, at: [x: number, y: number], ago: number];
      /** Such taps, each made so many ms ago. After each click it says how often something was pressed. */
      async function hear(pressed: ReturnType<typeof show>, ...taps: Tap[]) {
        for (const [on, at, ago] of taps) for (const tell of [down, lift]) tell(on(), "touch", performance.now() - ago, at);
        const counts: number[] = [];
        for (const [on, [clientX, clientY], ago] of taps) {
          await act(async () => {
            for (const make of [createEvent.mouseDown, createEvent.click]) fireEvent(on(), madeBefore(clickedBefore(ago), make(on(), { detail: 1, clientX, clientY })));
          });
          counts.push(pressed.mock.calls.length);
        }
        return counts;
      }
      const done = () => screen.getByText("Done");

      it("each is told by when it was made itself: one from before a drawer came or went is none, and the next one counts", async () => {
        const pressed = await later(700);
        await tap(opener(), [200, 100]); await pass(700); await pass(700); // the drawer came in between
        expect(await hear(pressed, [remove, [200, 300], 900], [remove, [200, 500], 50])).toEqual([0, 1]);
        await pass(5000); await tap(closer(), [200, 100]); await pass(700);
        expect(await hear(pressed, [done, [200, 300], 900], [done, [200, 500], 800], [done, [20, 600], 50])).toEqual([1, 1, 2]);
      });
      it("also where they lie at one place", async () => {
        const pressed = await later(700);
        await tap(opener(), [200, 100]); await pass(700); await pass(700);
        expect(await hear(pressed, [remove, [200, 300], 900], [remove, [210, 300], 50])).toEqual([0, 1]);
      });
    });
    it("is told by the one at its place where the page heard of its end, hung, and heard of the next one before the click", async () => {
      const pressed = await later(700), first = { detail: 1, clientX: 200, clientY: 300 };
      await tap(opener(), [200, 100]); await pass(690);
      for (const tell of [down, lift]) tell(document.body, "touch", undefined, [200, 300]);
      await pass(10); await pass(600); down(remove(), "touch", performance.now() - 50, [200, 500]); // the drawer came 550 ms before that
      await act(async () => { fireEvent.mouseDown(remove(), first); fireEvent.click(remove(), first); });
      expect(pressed).toHaveBeenCalledTimes(0);
    });
    it("is told by the first of two where Safari makes one click between two that tap at once", async () => {
      const pressed = await later(700), between = { detail: 1, clientX: 200, clientY: 350 };
      await tap(opener(), [200, 100]); await pass(690); down(document.body, "touch", undefined, [200, 300], 1); await pass(10); // the drawer has come
      await pass(10); down(remove(), "touch", undefined, [200, 400], 2); await pass(600);
      for (const id of [1, 2]) lift(remove(), "touch", undefined, [200, 200 + 100 * id], id);
      await act(async () => { fireEvent.mouseDown(remove(), between); fireEvent.click(remove(), between); });
      expect(pressed).toHaveBeenCalledTimes(0);
      await pass(600); await tap(remove(), [200, 400]);
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    it.each<[string, typeof lift | null]>([
      ["that scrolled", take], ["that rested until the browser gave up on it", lift], ["of which nothing more was heard", null],
    ])("is not told by one before it at its place %s and gave no click", async (_which, end) => {
      const pressed = await later(700), at: [number, number] = [200, 300];
      await tap(opener(), [200, 100]); await pass(300); down(document.body, "touch", undefined, at); await pass(200); end?.(document.body, "touch", undefined, at);
      await pass(200); await pass(500); // the drawer came 500 ms ago
      down(remove(), "touch", undefined, at); await pass(40); lift(remove(), "touch", undefined, at);
      await act(async () => { for (const send of [fireEvent.mouseDown, fireEvent.click]) send(remove(), { detail: 1, clientX: 200, clientY: 300 }); });
      expect(pressed).toHaveBeenCalledTimes(1);
      // Nor is a click of which no finger tells, once another one has come in between.
      await tap(closer(), at); await pass(5000); fireEvent.click(screen.getByText("Done"), { detail: 1, clientX: 20, clientY: 600 });
      expect([box(), pressed.mock.calls.length]).toEqual([null, 2]);
    });
    it("takes nothing in a drawer that came as the same one went down", async () => {
      const pressed = await later(), at = { detail: 1, clientX: 200, clientY: 100 };
      down(screen.getByText("Open at once"), "touch"); fireEvent.mouseDown(screen.getByText("Open at once"), at); fireEvent.click(remove(), at);
      expect([!!box(), pressed.mock.calls.length]).toEqual([true, 0]);
    });
  });

  it("on Create asks nothing on the record that the job opens, though Delete application stands in its place", async () => {
    await openAt(now, { apps: [app("Fernway")] });
    await press("Add job");
    for (const [label, value] of [["Role title", "Analyst"], ["Company", "Fernway"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await click(screen.getByRole("button", { name: "Create" })); await pass(0);
    const remove = screen.getByRole("button", { name: "Delete application" });
    await click(remove, 2);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await click(remove);
    expect(screen.getByRole("alertdialog").textContent).toMatch(/^Delete Analyst at Fernway\?/);
  });
  it("beside the form for a new job, or on its Close button, leaves the page behind it alone", async () => {
    const TASK = "Write to Noor Haddad", real = await openAt(now, { apps: [app("Oakline", "saved", step(TASK, "2026-12-25"))] });
    const done = () => screen.getByRole("button", { name: `Done: ${TASK}, Oakline` }), addJob = () => screen.getByRole("button", { name: "Add job" });
    const stored = async () => ((await real.doc("applications/Oakline").get()).data()?.activity as { text: string }[]).map(({ text }) => text);
    await press("Add job"); await click(behind()); await click(done(), 2); await pass(0);
    expect([box(), await stored(), !!done()]).toEqual([null, [], true]);
    await press("Add job"); await click(closer()); await click(addJob(), 2);
    expect(box()).toBeNull();
    await click(done()); await pass(0);
    expect(await stored()).toEqual([expect.stringContaining(TASK)]);
    await click(addJob());
    expect(box()).not.toBeNull();
  });
});

describe.each(COUNTINGS)("quick taps at one place in a browser that counts them up to $upTo", ({ nth }) => {
  afterEach(() => { vi.useRealTimers(); });
  const at: [number, number] = [300, 640], button = (name: string) => screen.getByRole("button", { name });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  /** Opens the app, with one job. The time since the last drawer or question is long. */
  const open = async (hash: string) => { await openAt(laterDay(now), { apps: [app("Fernway")], hash }); await pass(5000); };
  /** What is tapped, what comes to stand there, and whether that was pressed too. */
  const cases: [string, () => Promise<[string, string, () => boolean]>][] = [
    ["Close opens the form no second time", async () => { await open("#/"); await press("Add job"); await pass(5000); return ["Close", "Add job", () => !!screen.queryByRole("dialog")]; }],
    ["Cancel presses nothing in the record", async () => { await open("#/applications/Fernway"); await press("Delete application"); await pass(5000); return ["Cancel", "Delete application", () => !!screen.queryByRole("alertdialog")]; }],
    ["Create asks nothing on the new record", async () => { await open("#/"); await press("Add job"); type("Role title", "Analyst"); type("Company", "Fernway"); await pass(5000); return ["Create", "Delete application", () => !!screen.queryByRole("alertdialog")]; }],
  ];

  it.each(cases.flatMap(([what, prepare]) => ([[100, "touch"], [200, "touch"], [350, "touch"], [450, "touch"], [200, "pen"]] as const).map(([ms, kind]) => [what, ms, kind, prepare] as const)))("%s after four, %i ms apart, by %s", async (_what, ms, kind, prepare) => {
    const [first, then, isPressed] = await prepare();
    await tap(button(first), at, nth(0), kind); await pass(0);
    for (const index of [1, 2, 3]) { await pass(ms); await tap(button(then), at, nth(index), kind); await pass(0); expect(isPressed()).toBe(false); }
  });
  it("leave a single one alone on something else, 41 px away", async () => {
    await open("#/applications/Fernway");
    await tap(button("Delete application"), at); await pass(80); await tap(button("Cancel"), [300, 599], nth(1)); await pass(0);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("one tap on Delete, 200 ms after Delete application", () => {
  afterEach(() => { vi.useRealTimers(); });
  /** Taps Delete there, and says whether the question is still open and the job still stored. */
  async function remove(...at: [x: number, y: number]) {
    const real = await openAt(laterDay(now), { apps: [app("Fernway")], hash: "#/applications/Fernway" });
    await pass(5000); await tap(screen.getByRole("button", { name: "Delete application" }), [300, 640]);
    await pass(200); await tap(screen.getByRole("button", { name: "Delete" }), at); await pass(0);
    return [!!screen.queryByRole("alertdialog"), "applications/Fernway" in real._dump()];
  }

  it("does nothing 21 px away, because it can be the second one of a double tap, and deletes the job 60 px away", async () => {
    expect(await remove(300, 619)).toEqual([true, true]); cleanup();
    expect(await remove(300, 580)).toEqual([false, false]);
  });
});
