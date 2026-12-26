import type { SetStateAction } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { absentCapabilities } from "../../src/capabilities/types";
import { AppContext } from "../../src/store/context";
import { Repository } from "../../src/store/repository";
import { createStore } from "../../src/store/store";
import { Drawer } from "../../src/ui/Drawer";
import { DrawersOverPage } from "../../src/ui/WhyReadOnly";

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
    const { container } = show({});
    const withState = container.innerHTML;
    expect(container.querySelector(".banner")).toBeNull();
    cleanup();
    expect(render(<Drawer open title="Fernway" onClose={() => {}}><input aria-label="Name" /></Drawer>).container.innerHTML).toBe(withState);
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
