import { afterEach, describe, it, expect, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { absentCapabilities, type Capabilities } from "../../src/capabilities/types";
import { buildBackup } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact } from "../../src/domain/factories";
import { appliedOn } from "../../src/domain/appliedOn";
import { kanbanColumns } from "../../src/domain/kanban";
import { referencedPickIds } from "../../src/domain/pickLists";
import { Repository } from "../../src/store/repository";
import type { CollectionName, PickListName, Settings } from "../../src/domain/types";
import { OWN_LINE } from "../../src/features/settings/PickListEditor";
import { media } from "../app/openAt";
import { deafDb } from "../store/deafDb";
import { heldDb } from "../store/gatedDb";

// As it is, and counted.
vi.mock("../../src/domain/pickLists", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/domain/pickLists")>();
  return { ...real, referencedPickIds: vi.fn(real.referencedPickIds) };
});

const NOW = "2026-09-11T00:00:00.000Z";

async function open(hash: string, seed?: (db: ReturnType<typeof createFakeDb>) => Promise<void>, extra: Partial<Capabilities> = {}) {
  const db = createFakeDb();
  await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
  if (seed) await seed(db);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db), ...extra }} />);
  await screen.findByRole("heading", { name: "Settings" });
  return db;
}

/** `db` with one list of which the browser's own copy has one record, and that the storage answers for only with `arrive`:
 * by then, that record is gone. */
function withLateList(db: DB, name: CollectionName) {
  let arrive = () => {};
  const onSnapshot = (next: (snap: QuerySnapshot) => void) => {
    const metadata = { fromCache: true, hasPendingWrites: false };
    const old = { id: "old_1", exists: true, data: () => ({ id: "old_1", statusId: "applied", channelId: "linkedin" }), metadata };
    next({ docs: [old], size: 1, empty: false, docChanges: () => [], metadata });
    arrive = () => next({ docs: [], size: 0, empty: true, docChanges: () => [], metadata: { ...metadata, fromCache: false } });
    return () => {};
  };
  const late = { ...db.collection(name), onSnapshot };
  return { db: { ...db, collection: (path: string) => (path === name ? late : db.collection(path)) } as DB, arrive: () => act(async () => arrive()) };
}

afterEach(() => media());

describe("SettingsPage", () => {
  it("saves a cadence change on blur", async () => {
    const db = await open("#/settings");
    const input = screen.getByLabelText("Follow-up cadence (days)");
    fireEvent.change(input, { target: { value: "10" } });
    fireEvent.blur(input);
    await waitFor(async () => expect((await db.doc("settings/main").get()).data()?.followUpCadenceDays).toBe(10), { timeout: 3000 });
  });

  it("takes a currency code for the display currency and says so about anything else, which would read as the usual one", async () => {
    const db = await open("#/settings");
    const input = screen.getByLabelText<HTMLInputElement>("Display currency"), stored = async () => (await db.doc("settings/main").get()).data()?.displayCurrency;
    const type = (value: string) => { fireEvent.change(input, { target: { value } }); fireEvent.blur(input); };
    type("$");
    expect([!!screen.queryByText('"$" is not a currency code, such as CAD.'), input.value, input.closest(".field")?.querySelector(".field-note")?.textContent, await stored()]).toEqual([true, "$", "Not saved yet.", "CAD"]);
    type("usdt");
    await waitFor(async () => expect(await stored()).toBe("USDT"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Exchange rates to USDT" })).toBeTruthy());
    type(" ");
    await waitFor(async () => expect(await stored()).toBe("CAD"));
  });

  it("adds an exchange rate", async () => {
    const db = await open("#/settings");
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "usd" } });
    fireEvent.change(screen.getByLabelText("Rate"), { target: { value: "1.36" } });
    fireEvent.click(screen.getByRole("button", { name: "Add rate" }));
    await waitFor(async () => expect(((await db.doc("settings/main").get()).data() as unknown as Settings).fxRates.USD).toBe(1.36));
  });

  describe("a new exchange rate", () => {
    const type = (currency: string, rate: string) => {
      fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: currency } });
      fireEvent.change(screen.getByLabelText("Rate"), { target: { value: rate } });
      fireEvent.click(screen.getByRole("button", { name: "Add rate" }));
    };
    const says = () => screen.queryByRole("alert", { name: /rate/i })?.textContent;
    const stored = async (db: DB) => ((await db.doc("settings/main").get()).data() as unknown as Settings).fxRates;

    it("is a number as the rest of the tracker reads one, for a currency code, and anything else is refused with a word", async () => {
      const SAYS = "Enter a currency code such as USD and a rate above 0.";
      const db = await open("#/settings"), before = await stored(db);
      for (const rate of ["0x10", "0b11", "Infinity", "1e400", "1,36", "-1", "0", "", "high"]) {
        type("JPY", rate);
        expect([rate, says()]).toEqual([rate, SAYS]);
      }
      for (const code of ["", "ZZ", "K R W", "¥¥¥", "YEN1"]) {
        type(code, "2");
        expect([code, says()]).toEqual([code, SAYS]);
      }
      expect(await stored(db)).toEqual(before);
    });

    it.each([[" 1.5 ", 1.5], ["+2", 2], [".009", 0.009], ["9e-3", 0.009]])("reads %j as %d", async (text, rate) => {
      const db = await open("#/settings");
      type(" jpy ", text);
      expect(says()).toBeUndefined();
      await waitFor(async () => expect((await stored(db)).JPY).toBe(rate));
    });

    it("can be the one that the pay of a job asks for, also where its code is longer than three letters", async () => {
      const go = async (hash: string) => { act(() => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }); await act(async () => {}); };
      const db = await open("#/settings", async (db) => {
        await db.doc("companies/co_1").set(buildCompany({ name: "Oakline" }, "co_1", NOW) as unknown as Record<string, unknown>);
        await db.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied", comp: { max: 1000, currency: "USDT", period: "month" } }, "app_1", NOW) as unknown as Record<string, unknown>);
      });
      const pay = async () => (await screen.findByText("In CAD")).parentElement?.textContent;
      await go("#/applications/app_1");
      const [, asked] = /^In CADSet a rate for (.+) in Settings$/.exec((await pay()) ?? "") ?? [];
      expect(asked).toBe("USDT");
      await go("#/settings");
      type(asked, "1.4");
      expect(says()).toBeUndefined();
      await waitFor(async () => expect(await stored(db)).toMatchObject({ USDT: 1.4 }));
      await go("#/applications/app_1");
      expect((await pay())?.replace("CA$", "$")).toBe("In CADup to $1,400");
    });
  });

  it("adds a pick-list entry with a slug id", async () => {
    const db = await open("#/settings");
    fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
    fireEvent.change(screen.getByLabelText("New entry"), { target: { value: "Hacker News" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(async () => {
      const s = (await db.doc("settings/main").get()).data() as unknown as Settings;
      expect(s.pickLists.channels.some((c) => c.id === "hacker-news" && c.label === "Hacker News")).toBe(true);
    });
  });

  it("blocks deleting a status that records use", async () => {
    await open("#/settings", async (db) => {
      await db.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW) as unknown as Record<string, unknown>);
    });
    const del = screen.getByRole("button", { name: "Delete applied" }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    const free = screen.getByRole("button", { name: "Delete ghosted" }) as HTMLButtonElement;
    expect(free.disabled).toBe(false);
  });

  it("blocks deleting a status that a job only passed through", async () => {
    const activity = [{ at: NOW, type: "status" as const, from: "saved", to: "screening" }, { at: NOW, type: "status" as const, from: "screening", to: "applied" }];
    await open("#/settings", async (db) => {
      await db.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied", activity }, "app_1", NOW) as unknown as Record<string, unknown>);
    });
    const del = (id: string) => screen.getByRole("button", { name: `Delete ${id}` }) as HTMLButtonElement;
    expect(["saved", "screening", "applied", "ghosted"].map((id) => del(id).disabled)).toEqual([true, true, true, false]);
    expect([del("screening").title, del("ghosted").title]).toEqual(["In use by existing records or their history; archive it instead", "Delete"]);
  });

  it("never deletes the stage Applied, which every job is measured by, also when no job names it, and lets it be archived", async () => {
    const activity = [{ at: NOW, type: "status" as const, from: "saved", to: "screening" }];
    const db = await open("#/settings", async (db) => {
      await db.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "applied", statusId: "screening", activity }, "app_1", NOW) as unknown as Record<string, unknown>);
      const settings = defaultSettings("America/Toronto", NOW);
      await db.doc("settings/main").set({ ...settings, pickLists: { ...settings.pickLists, levels: [{ id: "applied", label: "Applied" }] } } as unknown as Record<string, unknown>);
    });
    const del = () => screen.getByRole<HTMLButtonElement>("button", { name: "Delete applied" });
    expect([del().disabled, del().title]).toEqual([true, "Every job is measured by this stage; archive it instead"]);
    // The write looks too. Nobody can press the button, so its handler is called here.
    const { onClick } = Object.entries(del()).find(([name]) => name.startsWith("__reactProps"))?.[1] as { onClick(e: object): void };
    await act(async () => onClick({ detail: 1, currentTarget: del() }));
    expect(screen.getByText('"Applied" was not deleted: every job is measured by this stage. Archive it instead.')).toBeTruthy();
    const stored = async () => ((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists;
    expect((await stored()).statuses.map((s) => s.id)).toContain("applied");
    fireEvent.click(screen.getByLabelText("Archive applied"));
    await waitFor(async () => expect((await stored()).statuses.find((s) => s.id === "applied")?.archived).toBe(true));
    // An entry of another list can have the same id.
    fireEvent.change(screen.getByLabelText("List"), { target: { value: "levels" } });
    expect([del().disabled, del().title]).toEqual([false, "Delete"]);
    fireEvent.click(del());
    await waitFor(async () => expect((await stored()).levels).toEqual([]));
  });

  it("takes a press anywhere in the cell of the box Archived, whose name stays", async () => {
    const db = await open("#/settings");
    const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Archive ghosted" });
    const cell = box().closest("td") as HTMLElement;
    const [label, ...others] = cell.childNodes;
    expect([cell.className, box().labels?.[0], others]).toEqual(["tick-cell", label, []]); // app.css has the label fill such a cell
    fireEvent.click(label);
    await waitFor(async () => expect(((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists.statuses.find((s) => s.id === "ghosted")?.archived).toBe(true));
    await waitFor(() => expect(box().checked).toBe(true));
  });

  describe("the table of a list, whose names stay in place while it is moved", () => {
    const FRAME = { left: 17, width: 358 }, NAMES = 164;
    /** The boxes of a row after its name, each with where it begins in the table and how wide it is. */
    const BOXES: [label: string, left: number, width: number][] = [["Color", 174, 84], ["Group", 278, 84], ["Rank", 382, 70], ["Archive", 520, 13], ["Move up", 577, 38], ["Move down", 619, 38], ["Delete", 667, 66]];
    const frame = () => document.querySelector<HTMLElement>(".keep-names")!;
    const box = (name: string, id = "interviewing") => screen.getByLabelText<HTMLElement>(`${name} ${id}`);
    /** Places everything as a phone of 390 px does, the boxes so many px further on. jsdom lays nothing out. */
    const layOut = (names = NAMES, further = 0) => {
      const places = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        if (this === frame()) return { left: FRAME.left, right: FRAME.left + FRAME.width, width: FRAME.width } as DOMRect;
        if (this === this.closest("tr")?.cells[0]) return { left: FRAME.left + 1, right: FRAME.left + 1 + names, width: names } as DOMRect;
        const of = BOXES.find(([label]) => this.getAttribute("aria-label")?.startsWith(`${label} `));
        const [, begins, width] = of ?? ["", 10, 144], left = FRAME.left + 1 + begins + (of ? further - frame().scrollLeft : 0);
        return { left, right: left + width, width } as DOMRect;
      });
      onTestFinished(() => places.mockRestore());
    };
    /** How much of the box lies under the names or outside the frame, with its ring: that of a button reaches 4 px around it. */
    const hidden = (el: Element, names = NAMES) => { const { left, right } = el.getBoundingClientRect(); return [Math.max(0, FRAME.left + 1 + names + 4 - left), Math.max(0, right + 4 - (FRAME.left + FRAME.width - 1))]; };
    const reach = (el: HTMLElement, by: "Tab" | "press") => {
      if (by === "Tab") fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" }); else fireEvent.pointerDown(el);
      act(() => el.focus());
      expect(document.activeElement).toBe(el);
    };

    it("moves a box that the keyboard has reached clear of the names and of the edge, forwards and backwards", async () => {
      await open("#/settings");
      layOut();
      const all = BOXES.map(([label]) => label);
      for (const label of [...all, ...all.reverse()]) {
        reach(box(label), "Tab");
        expect(hidden(box(label)), label).toEqual([0, 0]);
      }
      // One that is in sight already moves nothing, and neither does a name, which never goes away.
      const at = frame().scrollLeft;
      reach(box("Color", "saved"), "Tab");
      expect(frame().scrollLeft).toBe(at);
      frame().scrollLeft = 300;
      reach(box("Label"), "Tab");
      expect(frame().scrollLeft).toBe(300);
    });

    it("moves on by the next whole px for a box at a place that is none, since Safari leaves out what is less", async () => {
      await open("#/settings");
      layOut(NAMES, 0.4);
      const moves = ["Group", "Rank", "Archive", "Delete"].map((label) => {
        const before = frame().scrollLeft, [, over] = hidden(box(label));
        reach(box(label), "Tab");
        return [label, over % 1 > 0, frame().scrollLeft - before === Math.ceil(over)];
      });
      expect(moves).toEqual(moves.map(([label]) => [label, true, true]));
    });

    it("leaves nothing on the window that listens for it once the page is left", async () => {
      const added = vi.spyOn(window, "addEventListener"), removed = vi.spyOn(window, "removeEventListener");
      onTestFinished(() => { added.mockRestore(); removed.mockRestore(); });
      const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });
      await open("#/settings");
      await go("#/prep");
      expect(frame()).toBeNull();
      added.mockClear(); removed.mockClear();
      await go("#/settings");
      expect(frame()).not.toBeNull();
      const HEARD = ["pointerdown", "blur", "pointercancel", "keydown"], came = added.mock.calls.filter(([type]) => HEARD.includes(type));
      expect(new Set(came.map(([type]) => type))).toEqual(new Set(HEARD));
      await go("#/prep");
      const stay = came.filter(([type, listener]) => !removed.mock.calls.some((one) => one[0] === type && one[1] === listener));
      expect([frame(), stay.map(([type]) => type)]).toEqual([null, []]);
    });

    it("shows where a box begins when it is wider than what the names leave", async () => {
      await open("#/settings");
      layOut(270);
      frame().scrollLeft = 0;
      reach(box("Group"), "Tab");
      const beside = box("Group").getBoundingClientRect().left - (FRAME.left + 1 + 270);
      expect(beside).toBeGreaterThanOrEqual(4); expect(beside).toBeLessThanOrEqual(6);
      expect(hidden(box("Group"), 270)[1]).toBeGreaterThan(0);
    });

    it("moves nothing after a press, also where the box gets the focus only with the click of its label", async () => {
      await open("#/settings");
      layOut();
      for (const [label, at] of [["Color", 60], ["Group", 0], ["Rank", 0], ["Archive", 440]] as const) {
        frame().scrollLeft = at;
        expect(Math.max(...hidden(box(label))), label).toBeGreaterThan(0);
        reach(box(label), "press");
        expect(frame().scrollLeft, label).toBe(at);
        act(() => box(label).blur());
        // The words around it take the press, and the browser hands the focus on after it has ended.
        fireEvent.pointerDown(box(label).closest("td")!); fireEvent.pointerUp(box(label).closest("td")!);
        act(() => box(label).focus());
        expect(frame().scrollLeft, label).toBe(at);
      }
      // The next key counts again. So do the arrows above the keyboard of a phone, which send none, also after the table was moved by hand.
      frame().scrollLeft = 0;
      reach(box("Group"), "Tab");
      expect(hidden(box("Group"))).toEqual([0, 0]);
      reach(box("Color"), "press");
      for (const move of [() => {}, () => { fireEvent.pointerDown(frame()); fireEvent.pointerCancel(frame()); }]) {
        frame().scrollLeft = 0;
        move();
        act(() => box("Rank").focus());
        expect(hidden(box("Rank"))).toEqual([0, 0]);
        act(() => box("Rank").blur());
      }
    });

    it("gives the browser no reason to move a box for text after a press, until the next key", async () => {
      await open("#/settings");
      // Chromium brings the cursor of such a box out from below the names by itself, as far as the stylesheet says for the keyboard.
      const asked = () => frame().style.getPropertyValue("scroll-padding-left");
      expect(asked()).toBe("");
      fireEvent.pointerDown(box("Rank"));
      expect(asked()).toBe("0px");
      act(() => box("Rank").focus());
      expect(asked()).toBe("0px"); // the browser does so only now
      fireEvent.keyDown(box("Rank"), { key: "1" });
      expect(asked()).toBe("");
    });

    it("hears the press and the window from the moment on that the table is there", async () => {
      layOut();
      const heard = new Promise<unknown[]>((done) => {
        // Runs right after React has put the table on the page, before it has run what it leaves for later.
        const seen = new MutationObserver(() => {
          if (!frame()) return;
          seen.disconnect();
          fireEvent.pointerDown(box("Rank"));
          const asked = frame().style.getPropertyValue("scroll-padding-left");
          fireEvent.keyDown(box("Rank"), { key: "Tab" });
          fireEvent.blur(window);
          fireEvent.focusIn(box("Rank"));
          done([asked, frame().scrollLeft]);
        });
        seen.observe(document.body, { childList: true, subtree: true });
      });
      await open("#/settings");
      expect(await heard).toEqual(["0px", 0]);
    });

    it("moves nothing when the window has the focus back, which can be with a press on the table", async () => {
      await open("#/settings");
      layOut();
      reach(box("Rank"), "Tab");
      frame().scrollLeft = 0;
      fireEvent.blur(window);
      fireEvent.focusIn(box("Rank"));
      expect(frame().scrollLeft).toBe(0);
    });
  });

  it("offers no group on the other side of lost for a stage that a job or its activity names", async () => {
    const job = (id: string, statusId: string, activity: object[] = []) => buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId, activity: activity as never }, id, NOW) as unknown as Record<string, unknown>;
    await open("#/settings", async (db) => {
      await db.doc("applications/app_1").set(job("app_1", "applied", [{ at: NOW, type: "status", from: "saved", to: "rejected" }, { at: NOW, type: "status", from: "rejected", to: "applied" }]));
      await db.doc("applications/app_2").set(job("app_2", "accepted"));
    });
    const group = (id: string) => { const box = screen.getByLabelText<HTMLSelectElement>(`Group ${id}`); return [box.value, [...box.options].map((o) => o.value), box.title]; };
    const title = "In use by existing records or their history. Add a new stage and archive this one.";
    // Before Applied, open is not yet applied to, and won is.
    expect(["applied", "saved", "accepted", "rejected"].map(group)).toEqual([["open", ["open", "won"], "Every job is measured by this stage. It can always be set back to open."], ["open", ["open"], title], ["won", ["open", "won"], title], ["lost", ["lost"], title]]);
    expect(["preparing", "ghosted"].map(group)).toEqual([["open", ["open", "won", "lost"], ""], ["lost", ["open", "won", "lost"], ""]]);
  });

  it.each<[unknown, string, boolean]>([["paused", "open", true], ["paused", "open", false], [5, "open", true], ["Won", "won", true]])("shows the group %j of a stage as %s, and stores another one that is chosen, with a job at that stage: %s", async (held, shown, inUse) => {
    const usual = defaultSettings("America/Toronto", NOW), stage = { id: "on-hold", label: "On hold", color: "gray", stageRank: 3.5 };
    const db = await open("#/settings", async (db) => {
      const statuses = [...usual.pickLists.statuses, { ...stage, group: held }];
      await db.doc("settings/main").set({ ...usual, pickLists: { ...usual.pickLists, statuses } } as unknown as Record<string, unknown>);
      if (inUse) await db.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "on-hold" }, "app_1", NOW) as unknown as Record<string, unknown>);
    });
    const box = () => screen.getByLabelText<HTMLSelectElement>("Group on-hold");
    const group = async () => ((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists.statuses.find((s) => s.id === "on-hold")?.group;
    expect([box().value, [...box().options].map((o) => o.value)]).toEqual([shown, ["open", "won", ...(inUse ? [] : ["lost"])]]);
    expect(await group()).toBe(held);
    const other = shown === "open" ? "won" : "open";
    fireEvent.change(box(), { target: { value: other } });
    await waitFor(async () => expect([await group(), box().value]).toEqual([other, other]));
  });

  it("shows a stage without a group as the open one that every page takes it for, and stores that with the next change", async () => {
    const usual = defaultSettings("America/Toronto", NOW), stage = { id: "on-hold", label: "On hold", color: "gray", stageRank: 3.5 }, statuses = [...usual.pickLists.statuses, stage];
    const db = await open("#/settings", async (db) => { await db.doc("settings/main").set({ ...usual, pickLists: { ...usual.pickLists, statuses } } as unknown as Record<string, unknown>); });
    const box = screen.getByLabelText<HTMLSelectElement>("Group on-hold"), stored = async () => ((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists.statuses;
    expect([box.value, [...box.options].map((o) => o.value), await stored()]).toEqual(["open", ["open", "won", "lost"], statuses]);
    fireEvent.click(screen.getByLabelText("Archive on-hold"));
    await waitFor(async () => expect((await stored()).at(-1)).toEqual({ ...stage, group: "open", archived: true }));
  });

  it("counts Applied as in use when only the applied date of a job says that it was sent", async () => {
    const job = (appliedAt: string) => buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved", appliedAt }, "app_1", NOW) as unknown as Record<string, unknown>;
    const db = await open("#/settings", async (db) => { await db.doc("applications/app_1").set(job("12/20/2026")); });
    const group = () => { const box = screen.getByLabelText<HTMLSelectElement>("Group applied"); return [[...box.options].map((o) => o.value), box.title]; };
    // A date that nobody can read says nothing.
    expect(group()).toEqual([["open", "won", "lost"], ""]);
    await act(() => db.doc("applications/app_1").set(job("2026-12-20")));
    expect(group()).toEqual([["open", "won"], "Every job is measured by this stage. It can always be set back to open."]);
  });

  it("shows the new list's labels after switching to a list that shares an id", async () => {
    const db = await open("#/settings");
    const label = () => screen.getByLabelText("Label final") as HTMLInputElement;
    expect(label().value).toBe("Final round");
    fireEvent.change(screen.getByLabelText("List"), { target: { value: "roundTypes" } });
    expect(label().value).toBe("Final");
    fireEvent.blur(label());
    const s = (await db.doc("settings/main").get()).data() as unknown as Settings;
    expect(s.pickLists.roundTypes.find((e) => e.id === "final")?.label).toBe("Final");
    expect(s.pickLists.statuses.find((e) => e.id === "final")?.label).toBe("Final round");
  });

  it("explains an invalid exchange rate and an empty pick-list label", async () => {
    await open("#/settings");
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "usd" } });
    fireEvent.change(screen.getByLabelText("Rate"), { target: { value: "-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add rate" }));
    expect(await screen.findByRole("alert", { name: /rate/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert", { name: /label/i })).toBeTruthy();
  });

  it("moves the last pick-list entry by identity, not by its rendered index", async () => {
    const modifySpy = vi.spyOn(Repository.prototype, "modifySettings");
    try {
      const db = await open("#/settings");
      const base = defaultSettings("America/Toronto", NOW);
      const originalIndex = base.pickLists.statuses.findIndex((s) => s.id === "ghosted");

      fireEvent.click(screen.getByRole("button", { name: "Move up ghosted" }));
      expect(modifySpy).toHaveBeenCalledTimes(1);
      const updater = modifySpy.mock.calls[0][0] as (cur: Settings) => Partial<Settings>;

      // Simulate a document that already reflects one prior "move up" for ghosted -- e.g. a
      // fast double-click on the same button whose first write already landed. Ghosted now
      // sits one position higher than the list this test's click was rendered from.
      const statuses = [...base.pickLists.statuses];
      [statuses[originalIndex - 1], statuses[originalIndex]] = [statuses[originalIndex], statuses[originalIndex - 1]];
      const cur: Settings = { ...base, pickLists: { ...base.pickLists, statuses } };

      const patch = updater(cur);
      const nextStatuses = patch.pickLists?.statuses ?? [];
      const newIndex = nextStatuses.findIndex((s) => s.id === "ghosted");
      // Applied on top of the already-moved list, a second "move up" for the same entry
      // should land it two positions above where it started -- not swap it back to where
      // it began, which is what happens when the update re-uses the stale rendered index.
      expect(newIndex).toBe(originalIndex - 2);

      // Let the real click's write (against the actual current settings, untouched by the
      // simulated `cur` above) settle so no state update escapes this test unflushed.
      await waitFor(async () => {
        const s = (await db.doc("settings/main").get()).data() as unknown as Settings;
        expect(s.pickLists.statuses.findIndex((x) => x.id === "ghosted")).toBe(originalIndex - 1);
      });
    } finally {
      modifySpy.mockRestore();
    }
  });

  it("shows a colour that is stored and that no list has", async () => {
    await open("#/settings", async (db) => {
      const settings = defaultSettings("America/Toronto", NOW);
      const statuses = settings.pickLists.statuses.map((s) => (s.id === "saved" ? { ...s, color: "pink" } : s));
      await db.doc("settings/main").set({ ...settings, pickLists: { ...settings.pickLists, statuses } } as unknown as Record<string, unknown>);
    });
    expect(screen.getByLabelText<HTMLSelectElement>("Color saved").selectedOptions[0].textContent).toBe("pink");
  });

  it("downloads a backup and a CSV through the downloads capability", async () => {
    const downloads = createFakeDownloads();
    await open("#/settings", async (db) => { await db.doc("companies/co_1").set(buildCompany({ name: "Shopify" }, "co_1", NOW) as unknown as Record<string, unknown>); }, { downloads: Promise.resolve(downloads) });
    fireEvent.click(await screen.findByRole("button", { name: "Download backup (JSON)" }));
    await waitFor(() => expect(downloads.saved).toHaveLength(1));
    expect(downloads.saved[0].filename).toMatch(/^job-hunt-hq-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(downloads.saved[0].data)).toMatchObject({ app: "job-hunt-hq", companies: [{ name: "Shopify" }] });
    fireEvent.change(screen.getByLabelText("Collection to export"), { target: { value: "companies" } });
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(downloads.saved).toHaveLength(2));
    expect(downloads.saved[1].filename).toMatch(/^job-hunt-hq-companies-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(downloads.saved[1].data).toContain("Shopify");
  });

  it("hides the export buttons when downloads are unavailable", async () => {
    await open("#/settings");
    await screen.findByText(/Downloads are not available in this view/);
    expect(screen.queryByRole("button", { name: "Download backup (JSON)" })).toBeNull();
  });

  it("validates a restore file, shows problems, and merges a valid one", async () => {
    const db = await open("#/settings");
    const input = screen.getByLabelText("Restore from backup") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([JSON.stringify({ app: "other" })], "bad.json", { type: "application/json" })] } });
    expect((await screen.findByRole("alert", { name: "Backup problems" })).textContent).toMatch(/not a Job Hunt HQ backup/);
    const backup = buildBackup({ settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW), applications: {}, companies: { co_imp: buildCompany({ name: "Imported Co" }, "co_imp", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, NOW);
    fireEvent.change(input, { target: { files: [new File([JSON.stringify(backup)], "good.json", { type: "application/json" })] } });
    expect(await screen.findByText(/good\.json: 0 applications, 1 companies/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(async () => expect((await db.doc("companies/co_imp").get()).data()?.name).toBe("Imported Co"));
  });

  it("replace mode deletes current records after a typed confirmation", async () => {
    const db = await open("#/settings", async (d) => { await d.doc("companies/co_old").set(buildCompany({ name: "Old" }, "co_old", NOW) as unknown as Record<string, unknown>); });
    const backup = buildBackup({ settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW), applications: {}, companies: { co_imp: buildCompany({ name: "Imported Co" }, "co_imp", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, NOW);
    fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [new File([JSON.stringify(backup)], "good.json", { type: "application/json" })] } });
    await screen.findByText(/good\.json/);
    fireEvent.click(screen.getByRole("radio", { name: "Replace everything" }));
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "REPLACE" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Replace" }));
    await waitFor(async () => expect((await db.doc("companies/co_old").get()).exists).toBe(false));
    expect((await db.doc("companies/co_imp").get()).exists).toBe(true);
  });

  describe("while the page shows only the old copy of the browser", () => {
    const FAIR = { id: "job-fair", label: "Job fair" }, PATH = "settings/main";
    async function late() {
      const db = createFakeDb(), page = deafDb(db, [PATH]), settings = defaultSettings("America/Toronto", NOW);
      page.copy(PATH, settings);
      await db.doc(PATH).set({ ...settings, pickLists: { ...settings.pickLists, channels: [...settings.pickLists.channels, FAIR] } } as unknown as Record<string, unknown>);
      window.location.hash = "#/settings";
      render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(page.db) }} />);
      await screen.findByRole("heading", { name: "Settings" });
      return { db, page, stored: () => db._dump()[PATH] as unknown as Settings };
    }

    it("a merge can begin, and keeps an entry that another window has added", async () => {
      const { db, stored } = await late();
      const file = buildBackup({ settings: { ...defaultSettings("America/Toronto", NOW), followUpCadenceDays: 21 }, profile: defaultProfile(NOW), applications: {}, companies: { co_imp: buildCompany({ name: "Oakline" }, "co_imp", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, NOW);
      fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [new File([JSON.stringify(file)], "good.json", { type: "application/json" })] } });
      await screen.findByText(/good\.json/);
      expect(screen.getByRole<HTMLInputElement>("radio", { name: "Replace everything" }).disabled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
      expect(await screen.findByText("Restored 3 documents.")).toBeTruthy();
      expect([stored().followUpCadenceDays, stored().pickLists.channels.at(-1), (await db.doc("companies/co_imp").get()).exists]).toEqual([21, FAIR, true]);
    });

    it("a change keeps that entry too, and says so when the settings cannot be read, with the text back in its box", async () => {
      const { page, stored } = await late(), before = stored();
      const box = screen.getByLabelText<HTMLInputElement>("Follow-up cadence (days)");
      const leave = () => act(async () => { fireEvent.change(box, { target: { value: "9" } }); fireEvent.blur(box); });
      page.fail("cache");
      await leave();
      expect(await screen.findByText("The settings could not be read just now, so nothing was changed. Try again.")).toBeTruthy();
      expect([stored(), box.value]).toEqual([before, "9"]);
      await leave();
      await waitFor(() => expect([stored().followUpCadenceDays, stored().pickLists.channels.at(-1)]).toEqual([9, FAIR]));
    });

    it("a new or a changed label is refused when the storage holds it already, with the text back in its box", async () => {
      const { stored } = await late(), before = stored(), told = 'An entry labelled "job FAIR" already exists in this list.';
      const [entry, rename] = ["New entry", "Label referral"];
      fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
      for (const label of [entry, rename]) {
        await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value: " job FAIR " } }); });
        await act(async () => { if (label === entry) fireEvent.click(screen.getByRole("button", { name: "Add" })); else fireEvent.blur(screen.getByLabelText(label)); });
        expect([label, stored(), screen.getByLabelText<HTMLInputElement>(label).value.trim()]).toEqual([label, before, "job FAIR"]);
      }
      expect(screen.getAllByText(told)).toHaveLength(2);
      expect(screen.queryByText("Saved")).toBeNull();
      // The label an entry has already is its own, also when it is only written another way.
      await act(async () => { fireEvent.change(screen.getByLabelText(rename), { target: { value: "REFERRAL" } }); fireEvent.blur(screen.getByLabelText(rename)); });
      await waitFor(() => expect(stored().pickLists.channels.find(({ id }) => id === "referral")?.label).toBe("REFERRAL"));
    });

    it("a new stage is refused as well when the storage holds one of that label by now", async () => {
      const { db, stored } = await late(), { pickLists } = stored(), statuses = [...pickLists.statuses, { id: "trial", label: "Trial day", group: "open" as const, stageRank: 3.5 }];
      await db.doc(PATH).set({ ...stored(), pickLists: { ...pickLists, statuses } } as unknown as Record<string, unknown>);
      fireEvent.change(screen.getByLabelText("New entry"), { target: { value: "Trial Day" } });
      fireEvent.change(screen.getByLabelText("Where it belongs"), { target: { value: "first" } });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add" })); });
      expect([stored().pickLists.statuses, screen.queryAllByText('An entry labelled "Trial Day" already exists in this list.').length, screen.getByLabelText<HTMLInputElement>("New entry").value]).toEqual([statuses, 1, "Trial Day"]);
    });

    it("a change keeps an entry that the page begins to show while they are read, and the page goes on showing it", async () => {
      const { db, page, stored } = await late(), TRAINEE = { id: "trainee", label: "Trainee" };
      page.meanwhile(async () => {
        const { pickLists } = stored();
        await db.doc(PATH).set({ ...stored(), pickLists: { ...pickLists, levels: [...pickLists.levels, TRAINEE] } } as unknown as Record<string, unknown>);
        await page.hear(PATH);
      });
      fireEvent.change(screen.getByLabelText("List"), { target: { value: "levels" } });
      const box = screen.getByLabelText("Follow-up cadence (days)");
      await act(async () => { fireEvent.change(box, { target: { value: "9" } }); fireEvent.blur(box); });
      await waitFor(() => expect([stored().followUpCadenceDays, stored().pickLists.channels.at(-1), stored().pickLists.levels.at(-1), screen.queryAllByDisplayValue("Trainee").length]).toEqual([9, FAIR, TRAINEE, 1]));
    });
  });

  describe("for somebody who does not get everything", () => {
    const NOTE = "Contacts, assets, answers and the profile are not in this file, so a restore leaves yours as they are.";
    const FROM_FILE = /Settings and profile come from the file/;
    const records = { applications: {}, companies: { co_imp: buildCompany({ name: "Oakline" }, "co_imp", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} };
    const parts = { settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW), ...records };
    const theirs = {
      profile: { ...defaultProfile(NOW), name: "Noor Haddad" },
      contacts: { ct_1: buildContact({ name: "Noor Haddad", relationshipId: "recruiter" }, "ct_1", NOW) },
      assets: { as_1: buildAsset({ kindId: "resume", name: "Backend resume" }, "as_1", NOW) },
      answers: { an_1: buildAnswer({ kindId: "answer", title: "Why us", body: "Because." }, "an_1", NOW) },
    };
    const canOnlyLook = () => Promise.resolve({ canEdit: async () => false });
    /** Puts these of the four into the tracker, from where the page gets them. */
    const holding = (got: string[]) => async (d: ReturnType<typeof createFakeDb>) => {
      for (const part of got) {
        if (part === "profile") await d.doc("profile/main").set(theirs.profile as unknown as Record<string, unknown>);
        else for (const doc of Object.values(theirs[part as "contacts"])) await d.doc(`${part}/${doc.id}`).set(doc as unknown as Record<string, unknown>);
      }
    };
    const pick = async (backup: object) => {
      fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [new File([JSON.stringify(backup)], "file.json", { type: "application/json" })] } });
      return (await screen.findByText(/^file\.json: /)).parentElement!.textContent;
    };

    it("a backup has a name of its own and says what is not in it", async () => {
      const downloads = createFakeDownloads();
      await open("#/settings", undefined, { downloads: Promise.resolve(downloads), user: canOnlyLook() });
      fireEvent.click(await screen.findByRole("button", { name: "Download backup (JSON)" }));
      await waitFor(() => expect(downloads.saved).toHaveLength(1));
      expect(downloads.saved[0].filename).toMatch(/^job-hunt-hq-partial-backup-\d{4}-\d{2}-\d{2}\.json$/);
      expect(JSON.parse(downloads.saved[0].data)).toMatchObject({ leftOut: ["contacts", "assets", "answers", "profile"], contacts: [], assets: [], answers: [] });
    });

    it.each([
      ["a backup names only what is really missing", ["contacts", "profile"], ["assets", "answers"], "partial-"],
      ["a backup is like any other when nothing is missing", ["contacts", "assets", "answers", "profile"], undefined, ""],
    ])("%s, for somebody whose rights could not be read", async (_, got, leftOut, named) => {
      const downloads = createFakeDownloads();
      await open("#/settings", holding(got), { downloads: Promise.resolve(downloads), user: canOnlyLook() });
      fireEvent.click(await screen.findByRole("button", { name: "Download backup (JSON)" }));
      await waitFor(() => expect(downloads.saved).toHaveLength(1));
      expect(downloads.saved[0].filename).toMatch(new RegExp(`^job-hunt-hq-${named}backup-\\d{4}-\\d{2}-\\d{2}\\.json$`));
      const saved = JSON.parse(downloads.saved[0].data);
      expect(saved.leftOut).toEqual(leftOut);
      expect(saved.profile.name).toBe("Noor Haddad");
      expect([saved.contacts, saved.assets, saved.answers].map((list) => list.length)).toEqual(["contacts", "assets", "answers"].map((part) => (got.includes(part) ? 1 : 0)));
    });

    const listToExport = () => screen.findByLabelText<HTMLSelectElement>("Collection to export");
    const offered = async () => [...(await listToExport()).options].map((option) => option.text);
    const SEEN = "An export holds the records you can see and the settings.";
    const SEEN_AND_PROFILE = "An export holds the records you can see, the settings and the profile.";
    it.each([
      [[], `${SEEN} Contacts, assets, answers and the profile are hidden from you.`, ["Applications", "Companies", "Interviews", "Prep"]],
      [["contacts", "profile"], `${SEEN_AND_PROFILE} Assets and answers are hidden from you.`, ["Applications", "Companies", "Contacts", "Interviews", "Prep"]],
      [["contacts", "assets", "answers"], `${SEEN} The profile is hidden from you.`, ["Applications", "Companies", "Contacts", "Assets", "Answers", "Interviews", "Prep"]],
      [["contacts", "assets", "answers", "profile"], "The backup holds every record, your settings and profile. Uploaded files are not included; their ids are.", ["Applications", "Companies", "Contacts", "Assets", "Answers", "Interviews", "Prep"]],
    ])("says of a page that holds %j what an export has, and offers the lists that it has", async (got, line, lists) => {
      await open("#/settings", holding(got), { downloads: Promise.resolve(createFakeDownloads()), user: canOnlyLook() });
      expect(await offered()).toEqual(lists);
      expect(screen.getByText(/^(An export|The backup) holds/).textContent).toBe(line);
    });

    it("a CSV can be had of a hidden list as soon as the page holds a record of it, and of what the box shows when that is gone", async () => {
      const downloads = createFakeDownloads();
      const db = await open("#/settings", async (d) => {
        await d.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "Backend engineer", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW) as unknown as Record<string, unknown>);
      }, { downloads: Promise.resolve(downloads), user: canOnlyLook() });
      expect(await offered()).not.toContain("Contacts");
      await act(() => holding(["contacts"])(db));
      expect(await offered()).toContain("Contacts");
      fireEvent.change(await listToExport(), { target: { value: "contacts" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => expect(downloads.saved).toHaveLength(1));
      expect(downloads.saved[0].filename).toMatch(/^job-hunt-hq-contacts-/);
      expect(downloads.saved[0].data).toContain("Noor Haddad");
      await act(() => db.doc("contacts/ct_1").delete());
      expect(await offered()).not.toContain("Contacts");
      expect((await listToExport()).value).toBe("applications");
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => expect(downloads.saved).toHaveLength(2));
      expect(downloads.saved[1].filename).toMatch(/^job-hunt-hq-applications-/);
      expect(downloads.saved[1].data).toContain("Backend engineer");
    });

    it("the restore box tells whoever restores such a backup that their own stay, and says nothing of it for any other file", async () => {
      await open("#/settings");
      const said = await pick(buildBackup({ ...parts, canEdit: false }, NOW));
      expect(said).toContain(`.${NOTE}`);
      // An owner with a new tracker whose rights could not be read gets such a file too.
      expect(said).not.toContain("viewer");
      expect(said).not.toMatch(FROM_FILE);
      for (const other of [buildBackup(parts, NOW), { ...buildBackup(parts, NOW), leftOut: ["letters"] }]) {
        const saidNow = await pick(other);
        expect(saidNow).not.toContain("not in this file");
        expect(saidNow).toMatch(FROM_FILE);
      }
    });

    const MERGE_KEEPS = "come from the file; in merge mode, pick-list entries you added since the backup are kept.";
    const BOTH_KEEP = "come from the file; pick-list entries you added since the backup are kept.";
    const MERGE = "Merge writes every record in the file over any current record with the same id.";
    const DELETES = "Replace also deletes current records the file does not contain.";
    const ALL = "Replace everything";
    const LISTS = "Replace the lists in this file";
    /** Chooses to replace, which must be called this, and presses Restore. Gives the question, which must be called the same. */
    const askToReplace = async (choice: string) => {
      const choices = within(screen.getByRole("radiogroup", { name: "Restore mode" })).getAllByRole("radio");
      expect(choices.map((radio) => radio.closest("label")!.textContent!.trim())).toEqual(["Merge into current data", choice]);
      fireEvent.click(choices[1]);
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
      return screen.findByRole("alertdialog", { name: `${choice}?` });
    };
    it.each([
      [["assets", "answers"], "Assets and answers are not in this file, so a restore leaves yours as they are.", "1 companies, 1 contacts, 0 interviews, 0 prep", LISTS, "Replace also deletes current applications, companies, contacts, interviews and prep items that the file does not contain.", "Settings and profile", "application, company, contact, interview and prep item"],
      [["contacts"], "Contacts are not in this file, so a restore leaves yours as they are.", "1 companies, 1 assets, 1 answers, 0 interviews, 0 prep", LISTS, "Replace also deletes current applications, companies, assets, answers, interviews and prep items that the file does not contain.", "Settings and profile", "application, company, asset, answer, interview and prep item"],
      [["profile"], "The profile is not in this file, so a restore leaves yours as it is.", "1 companies, 1 contacts, 1 assets, 1 answers, 0 interviews, 0 prep", ALL, DELETES, "Settings", "record"],
      [["contacts", "assets", "answers", "profile"], NOTE, "1 companies, 0 interviews, 0 prep", LISTS, "Replace also deletes current applications, companies, interviews and prep items that the file does not contain.", "Settings", "application, company, interview and prep item"],
    ])("says of a file without %j what stays, and counts nothing of it although it is there", async (leftOut, note, counted, choice, deletes, fromFile, goes) => {
      await open("#/settings");
      const said = await pick({ ...buildBackup({ ...parts, ...theirs }, NOW), leftOut });
      expect(said).toContain(`file.json: 0 applications, ${counted}. Exported 2026-09-11.${note}`);
      expect(said).toContain(`${MERGE} ${deletes} ${fromFile} ${BOTH_KEEP}Restore`);
      expect((await askToReplace(choice)).textContent).toContain(`Every current ${goes} is deleted, then the backup is written.`);
    });

    it.each([
      ["a full backup", undefined],
      ["a file without something that the app does not know", ["letters"]],
    ])("says of %s what it said before", async (_, leftOut) => {
      await open("#/settings");
      const said = await pick({ ...buildBackup({ ...parts, ...theirs }, NOW), leftOut });
      expect(said).toBe("file.json: 0 applications, 1 companies, 1 contacts, 1 assets, 1 answers, 0 interviews, 0 prep. Exported 2026-09-11. Merge into current data Replace everything"
        + `${MERGE} ${DELETES} Settings and profile ${MERGE_KEEPS}Restore`);
      const paragraphs = [...screen.getByText(/^file\.json: /).parentElement!.querySelectorAll("p")];
      expect(paragraphs.map((p) => p.textContent!.split(" ")[0])).toEqual(["file.json:", "Merge"]);
      expect((await askToReplace(ALL)).textContent).toContain("Every current record is deleted, then the backup is written.");
    });

    it("a restore leaves the profile and the contacts of the owner where it replaces the rest", async () => {
      const db = await open("#/settings", async (d) => {
        await d.doc("profile/main").set({ ...defaultProfile(NOW), name: "Noor Haddad" } as unknown as Record<string, unknown>);
        const settings = defaultSettings("America/Toronto", NOW);
        settings.pickLists.contactRelationships.push({ id: "mentor", label: "Mentor" });
        await d.doc("settings/main").set(settings as unknown as Record<string, unknown>);
        await d.doc("contacts/ct_1").set(buildContact({ name: "Noor Haddad", relationshipId: "mentor" }, "ct_1", NOW) as unknown as Record<string, unknown>);
        await d.doc("companies/co_old").set(buildCompany({ name: "Fernway" }, "co_old", NOW) as unknown as Record<string, unknown>);
      });
      // The file holds a contact all the same, with the id of the owner's.
      await pick({ ...buildBackup({ ...parts, canEdit: false }, NOW), contacts: [buildContact({ name: "Tidewater desk", relationshipId: "peer" }, "ct_1", NOW)] });
      const dialog = await askToReplace(LISTS);
      expect(dialog.textContent).toContain("Every current application, company, interview and prep item is deleted, then the backup is written.");
      fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "REPLACE" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Replace" }));
      await waitFor(async () => expect((await db.doc("companies/co_imp").get()).exists).toBe(true));
      expect((await db.doc("companies/co_old").get()).exists).toBe(false);
      expect((await db.doc("profile/main").get()).data()?.name).toBe("Noor Haddad");
      expect((await db.doc("contacts/ct_1").get()).data()).toMatchObject({ name: "Noor Haddad", relationshipId: "mentor" });
      expect(((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists.contactRelationships.map((r) => r.id)).toContain("mentor");
    });
  });

  it("counts settings, profile and record writes -- not just document creates -- in the quota toast", async () => {
    const inner = createFakeDb();
    let thrown = false;
    const db: ReturnType<typeof createFakeDb> = {
      ...inner,
      doc: (path: string) => {
        const ref = inner.doc(path);
        if (path.startsWith("applications/") && !thrown) {
          thrown = true;
          return { ...ref, set: async () => { throw { code: "quota_exceeded" }; } };
        }
        return ref;
      },
    };
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    window.location.hash = "#/settings";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    await screen.findByRole("heading", { name: "Settings" });

    const backup = buildBackup(
      {
        settings: defaultSettings("America/Toronto", NOW),
        profile: defaultProfile(NOW),
        applications: { app_1: buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW) },
        companies: { co_1: buildCompany({ name: "Shopify" }, "co_1", NOW) },
        contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {},
      },
      NOW,
    );
    fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [new File([JSON.stringify(backup)], "good.json", { type: "application/json" })] } });
    await screen.findByText(/good\.json/);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByText("Storage is full: wrote 3 of 4 documents before stopping.")).toBeTruthy();
  });

  it("reports a restore that stopped on an error with the counts so far", async () => {
    const db = await open("#/settings");
    const realDoc = db.doc.bind(db);
    db.doc = ((path: string) => {
      const ref = realDoc(path);
      return path.startsWith("applications/") ? { ...ref, set: async () => { throw { code: "invalid_argument", message: "bad" }; } } : ref;
    }) as typeof db.doc;
    const backup = buildBackup({ settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW), applications: { app_1: buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW) }, companies: { co_1: buildCompany({ name: "Imported Co" }, "co_1", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, NOW);
    fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [new File([JSON.stringify(backup)], "good.json", { type: "application/json" })] } });
    await screen.findByText(/good\.json/);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect((await screen.findByText(/Restore stopped after 3 of 4 documents/)).textContent).toMatch(/invalid/i);
  });

  describe("a box in the pick list table", () => {
    const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
    const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
    const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((r) => setTimeout(r, 0)); });
    /** With `late`, the storage itself has not answered for that list yet. */
    async function show(late?: CollectionName) {
      const db = createFakeDb();
      const settings = defaultSettings("America/Toronto", NOW);
      const write = (s: Settings) => db.doc("settings/main").set(s as unknown as Record<string, unknown>);
      await write(settings);
      await db.doc("profile/main").set(defaultProfile(NOW) as unknown as Record<string, unknown>);
      const slow = heldDb(db);
      const waiting = late && withLateList(slow.db, late);
      window.location.hash = "#/settings";
      render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(waiting?.db ?? slow.db) }} />);
      await screen.findByRole("heading", { name: "Settings" });
      const arrive = async () => { await waiting?.arrive(); };
      const stored = async () => (await db.doc("settings/main").get()).data() as unknown as Settings;
      const lists = async () => (await stored()).pickLists;
      const status = async (id: string) => (await lists()).statuses.find((s) => s.id === id);
      return { db, slow, settings, write, stored, lists, status, arrive };
    }
    const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: "button" }));
    const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);
    /** What the page says about its saves beside the boxes: "Saved", or "Failed, retry". */
    const indicators = () => [...document.querySelectorAll(".save-indicator")].map((s) => s.textContent).join("");
    const showing = () => screen.getByLabelText<HTMLSelectElement>("List").value;
    const place = () => screen.queryByLabelText<HTMLSelectElement>("Where it belongs");
    /** What stands in the row for a new entry. */
    const adding = () => [showing(), box("New entry").value, place()?.selectedOptions[0].text];
    const placeProblem = () => screen.queryByRole("alert", { name: "New entry place problem" })?.textContent;
    const choose = (text: string) => type("Where it belongs", [...(place()?.options ?? [])].find((o) => o.text === text)?.value ?? "not offered");
    /** Types in a box, leaves it, and lets that save fail. */
    const failing = async (slow: Awaited<ReturnType<typeof show>>["slow"], label: string, value: string) => {
      type(label, value);
      fireEvent.blur(box(label));
      await act(() => slow.release(false));
      expect(box(label).value).toBe(value);
    };
    const confirm = (word: string, button: string) => {
      const dialog = screen.getByRole("alertdialog");
      fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: word } });
      return act(async () => { fireEvent.click(within(dialog).getByText(button, { selector: "button" })); });
    };
    const reset = () => { press("Reset settings to defaults"); return confirm("RESET", "Reset"); };

    it("keeps a label that could not be saved, also after another page was open, and tries it again", async () => {
      const { slow, status } = await show();
      type("Label saved", "Bookmarked");
      fireEvent.blur(box("Label saved"));
      await go("#/");
      await go("#/settings");
      expect(box("Label saved").value).toBe("Bookmarked");
      await act(() => slow.release(false));
      expect(box("Label saved").value).toBe("Bookmarked");
      fireEvent.blur(box("Label saved"));
      await act(slow.release);
      expect((await status("saved"))?.label).toBe("Bookmarked");
    });

    it("saves a label still being typed when another list or page takes the box away", async () => {
      const { slow, lists } = await show();
      const labels = async () => { const { statuses, roundTypes } = await lists(); return [statuses, roundTypes].map((list) => list.find((e) => e.id === "final")?.label); };
      type("Label final", "Last round");
      fireEvent.change(screen.getByLabelText("List"), { target: { value: "roundTypes" } });
      expect(box("Label final").value).toBe("Final");
      await act(slow.release);
      expect(await labels()).toEqual(["Last round", "Final"]);
      type("Label final", "The last one");
      await go("#/");
      await act(slow.release);
      expect(await labels()).toEqual(["Last round", "The last one"]);
    });

    it("keeps a label being typed when the entry is changed elsewhere", async () => {
      const { settings, write } = await show();
      type("Label saved", "Bookmarked");
      const statuses = settings.pickLists.statuses.map((s) => (s.id === "saved" ? { ...s, label: "Found" } : s));
      await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
      expect(box("Label saved").value).toBe("Bookmarked");
    });

    it("does not take an empty rank for 0", async () => {
      const { slow, settings, status } = await show();
      const rank = settings.pickLists.statuses.find((s) => s.id === "applied")?.stageRank;
      expect(rank).toBeGreaterThan(0);
      type("Rank applied", "");
      fireEvent.blur(box("Rank applied"));
      await act(slow.release);
      expect((await status("applied"))?.stageRank).toBe(rank);
      expect(screen.getByText("Not saved yet.")).toBeTruthy();
      type("Rank applied", "7");
      fireEvent.blur(box("Rank applied"));
      await act(slow.release);
      expect((await status("applied"))?.stageRank).toBe(7);
    });

    it("forgets what was not saved once the settings have been reset, so that leaving does not undo it", async () => {
      const { slow, stored, status } = await show();
      await failing(slow, "Desire weight", "0.9");
      await failing(slow, "Rank applied", "7");
      type("Label applied", "Offer");
      fireEvent.blur(box("Label applied"));
      expect(toasts().at(-1)).toMatch(/already exists/);
      type("New entry", "Take-home");
      type("Currency code", "usd");
      const before = toasts().length;
      await reset();
      type("Follow-up cadence (days)", "10");
      await act(slow.release);
      expect(["Desire weight", "Rank applied", "Label applied", "New entry", "Currency code"].map((label) => box(label).value)).toEqual(["0.4", "3", "Applied", "", ""]);
      expect(screen.queryByText("Not saved yet.")).toBeNull();
      await go("#/");
      await act(slow.release);
      expect((await stored()).priorityWeights.desire).toBe(0.4);
      // Typed after the person had confirmed, so it is newer than the reset.
      expect((await stored()).followUpCadenceDays).toBe(10);
      expect(await status("applied")).toMatchObject({ label: "Applied", stageRank: 3 });
      expect(toasts()).toHaveLength(before);
    });

    describe("a reset of a tracker with stages of its own", () => {
      const call = { id: "phone-call", label: "Phone call", group: "open" as const, stageRank: 3.5 };
      const moves = (...ways: [string, string, string][]) => ({ activity: ways.map(([day, from, to]) => ({ at: `2026-09-${day}T15:00:00.000Z`, type: "status" as const, from, to })) });
      const job = (id: string, statusId: string, extra: object = {}) => buildApplication({ companyId: "co_1", title: id, countryId: "CA", channelId: "linkedin", statusId, ...extra }, id, NOW);
      const own = (settings: Settings): Settings => ({ ...settings, displayCurrency: "EUR", pickLists: { ...settings.pickLists, statuses: [...settings.pickLists.statuses, call, { ...call, id: "unused", label: "Unused" }], channels: [{ id: "fair", label: "Fair" }] } });
      const button = () => screen.getByText<HTMLButtonElement>("Reset settings to defaults", { selector: "button" });

      it("says before that what records use stays, and keeps it, with every job at its stage and its day of applying", async () => {
        const { db, slow, settings, stored, write } = await show();
        const jobs = [job("app_1", "phone-call", moves(["03", "saved", "applied"], ["08", "applied", "phone-call"])), job("app_2", "applied", { channelId: "fair" })];
        for (const one of jobs) await act(() => db.doc(`applications/${one.id}`).set(one as unknown as Record<string, unknown>));
        await act(() => write({ ...own(settings), leftByAnImport: 5 } as Settings));
        press("Reset settings to defaults");
        expect(screen.getByRole("alertdialog").querySelector("p")?.textContent).toBe("Pick lists, weights, rates and cadence return to defaults. Entries of your own that a record uses stay in their lists. Your records are untouched.");
        await confirm("RESET", "Reset");
        await act(slow.release);
        const { updatedAt: _at, ...now } = await stored();
        const { updatedAt: _was, ...usual } = settings;
        const statuses = [...usual.pickLists.statuses];
        statuses.splice(3, 0, call);
        expect(now).toEqual({ ...usual, pickLists: { ...usual.pickLists, statuses, channels: [...usual.pickLists.channels, { id: "fair", label: "Fair" }] } });
        expect(appliedOn(jobs[0], await stored())).toEqual({ day: "2026-09-03", about: false });
        await go("#/applications/app_1");
        expect(box("Application status").value).toBe("phone-call");
      });

      it("keeps a stage that another window has begun to use before the reset was written", async () => {
        const { db, slow, settings, write, status } = await show();
        await act(() => write(own(settings)));
        type("Color saved", "amber"); // a save that is still on its way
        await reset();
        await act(() => db.doc("applications/app_1").set(job("app_1", "phone-call") as unknown as Record<string, unknown>));
        for (let n = 0; n < 2; n++) await act(slow.release);
        expect([await status("phone-call"), await status("unused"), (await status("saved"))?.color]).toEqual([call, undefined, "gray"]);
      });

      it("keeps a stage that another window has added and begun to use while the question was open", async () => {
        const { db, slow, settings, write, status } = await show();
        press("Reset settings to defaults");
        await act(() => write(own(settings)));
        await act(() => db.doc("applications/app_1").set(job("app_1", "phone-call") as unknown as Record<string, unknown>));
        await confirm("RESET", "Reset");
        await act(slow.release);
        expect([await status("phone-call"), await status("unused")]).toEqual([call, undefined]);
      });

      it("works, and the list of countries is shown, with a company that has no sponsorship and a profile without amounts and permits", async () => {
        const { db, slow, settings, stored, write } = await show();
        const { sponsorship: _none, ...company } = buildCompany({ name: "Fernway" }, "co_1", NOW);
        await act(() => db.doc("companies/co_1").set(company as unknown as Record<string, unknown>));
        await act(() => db.doc("profile/main").set({ ...defaultProfile(NOW), salaryExpectations: null, workAuth: null } as unknown as Record<string, unknown>));
        await act(() => write(own(settings)));
        type("List", "countries");
        // The profile has a row for each of them all the same: a part that is missing is as in a new tracker.
        expect(["CA", "US", "KR"].map((id) => box(`Delete ${id}`).disabled)).toEqual([true, true, true]);
        await reset();
        await act(slow.release);
        expect([toasts(), (await stored()).pickLists]).toEqual([[], settings.pickLists]);
      });

      it("waits until the storage itself has answered for every list", async () => {
        const { slow, settings, stored, write, arrive } = await show("prep");
        await act(() => write(own(settings)));
        expect([button().disabled, button().title]).toEqual([true, "Not all records have arrived yet."]);
        await arrive();
        expect([button().disabled, button().title]).toEqual([false, ""]);
        await reset();
        await act(slow.release);
        expect((await stored()).pickLists).toEqual(settings.pickLists);
      });
    });

    it("does not undo a reset that is still on its way when the page is left", async () => {
      const { slow, stored } = await show();
      await failing(slow, "Desire weight", "0.9");
      await reset();
      type("Display currency", "eur");
      await go("#/");
      await act(slow.release);
      await act(slow.release);
      await act(slow.release);
      expect(await stored()).toMatchObject({ displayCurrency: "EUR", priorityWeights: { desire: 0.4 } });
    });

    it("does not undo a reset or a full restore with an older save that fails once the page was left and opened again", async () => {
      const { slow, settings, stored, status } = await show();
      const finished = (label: string, value: string) => { type(label, value); fireEvent.blur(box(label)); };
      const awayAndBack = async () => { await go("#/prep"); await go("#/settings"); };
      finished("Desire weight", "0.9");
      finished("Label applied", "Sent off");
      await reset();
      await awayAndBack();
      expect(["Desire weight", "Label applied"].map((label) => box(label).value)).toEqual(["0.9", "Sent off"]);
      for (const ok of [false, false, true]) await act(() => slow.release(ok));
      expect(["Desire weight", "Label applied"].map((label) => box(label).value)).toEqual(["0.4", "Applied"]);
      await awayAndBack();

      finished("Display currency", "eur");
      const backup = buildBackup({ settings, profile: defaultProfile(NOW), applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, NOW);
      fireEvent.change(box("Restore from backup"), { target: { files: [new File([JSON.stringify(backup)], "good.json", { type: "application/json" })] } });
      await screen.findByText(/good\.json/);
      fireEvent.click(box("Replace everything"));
      press("Restore");
      await confirm("REPLACE", "Replace");
      await awayAndBack();
      await act(() => slow.release(false));
      await act(slow.release);
      await act(slow.release);
      expect(box("Display currency").value).toBe("CAD");
      await go("#/prep");
      await act(slow.release);
      expect(await stored()).toMatchObject({ displayCurrency: "CAD", priorityWeights: { desire: 0.4 } });
      expect(await status("applied")).toMatchObject({ label: "Applied" });
    });

    it("keeps what was not saved when the reset fails, and saves what was finished meanwhile", async () => {
      const { slow, stored } = await show();
      await failing(slow, "Desire weight", "0.9");
      type("New entry", "Take-home");
      await reset();
      type("Display currency", "eur");
      fireEvent.blur(box("Display currency"));
      await act(() => slow.release(false));
      expect(["Desire weight", "New entry", "Display currency"].map((label) => box(label).value)).toEqual(["0.9", "Take-home", "eur"]);
      await act(slow.release);
      expect((await stored()).displayCurrency).toBe("EUR");
      await go("#/");
      await act(slow.release);
      expect((await stored()).priorityWeights.desire).toBe(0.9);
    });

    it("forgets what was not saved of all that a full restore has replaced, and of nothing else", async () => {
      const { db, slow, settings, stored } = await show();
      const app = (id: string) => buildApplication({ companyId: "co_1", title: id, countryId: "CA", channelId: "linkedin", statusId: "applied" }, id, NOW);
      const phones = (value: string) => ({ ...defaultProfile(NOW), phones: [{ label: "CA", value }] });
      const put = (path: string, doc: object) => act(() => db.doc(path).set(doc as Record<string, unknown>));
      const note = async (id: string, text?: string) => {
        await go(`#/applications/${id}`);
        fireEvent.click(screen.getByText("Activity", { selector: "[role=tab]" }));
        if (text) type("New note", text);
        return box("New note").value;
      };
      for (const id of ["app_1", "app_2"]) await put(`applications/${id}`, app(id));
      await put("profile/main", phones("111"));
      await note("app_1", "half a note");
      await go("#/contacts");
      type("New contact name", "Robin Vale");
      await go("#/profile");
      type("Phone numbers 1 Number", "222");
      await put("profile/main", phones("333"));
      expect(document.body.textContent).toContain('Not saved: "222"');
      await go("#/settings");
      await failing(slow, "Display currency", "eur");

      const backup = buildBackup({ settings, profile: phones("111"), applications: { app_1: app("app_1") }, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, NOW);
      fireEvent.change(box("Restore from backup"), { target: { files: [new File([JSON.stringify(backup)], "good.json", { type: "application/json" })] } });
      await screen.findByText(/good\.json/);
      fireEvent.click(box("Replace everything"));
      press("Restore");
      await confirm("REPLACE", "Replace");
      await go("#/");
      for (let i = 0; i < 4; i++) await act(slow.release);
      expect(toasts().at(-1)).toBe("Restored 3 documents and deleted 1.");
      await act(slow.release);
      expect((await stored()).displayCurrency).toBe("CAD");
      await go("#/profile");
      expect(document.body.textContent).not.toContain("Not saved");
      expect(await note("app_1")).toBe("");
      await go("#/contacts");
      expect(box("New contact name").value).toBe("Robin Vale");
    });

    it("brings a new entry that could not be saved back with its own list", async () => {
      const { slow, lists } = await show();
      const list = (name: string) => fireEvent.change(screen.getByLabelText("List"), { target: { value: name } });
      type("New entry", "Take-home");
      choose("After Screening");
      press("Add");
      list("countries");
      await act(() => slow.release(false));
      expect(adding()).toEqual(["statuses", "Take-home", "After Screening"]);
      press("Add");
      expect(showing()).toBe("statuses");
      await act(slow.release);
      const labels = async () => { const { statuses, countries } = await lists(); return [statuses, countries].map((its) => its.some((e) => e.label === "Take-home")); };
      expect(await labels()).toEqual([true, false]);
      expect(adding()).toEqual(["statuses", "", "Choose a place"]);
      // Someone who changes the list themselves means the entry for that one.
      type("New entry", "Japan");
      list("countries");
      expect([showing(), box("New entry").value]).toEqual(["countries", "Japan"]);
      press("Add");
      await act(() => slow.release(false));
      expect([showing(), box("New entry").value]).toEqual(["countries", "Japan"]);
      press("Add");
      await act(slow.release);
      expect((await lists()).countries.at(-1)?.label).toBe("Japan");
      expect(showing()).toBe("countries");
    });

    it("asks where a new stage belongs before it adds one", async () => {
      const { slow, settings, lists } = await show();
      expect([...document.querySelectorAll(".toolbar .field-label")].map((l) => l.textContent)).toEqual(["List", "New entry", "Where it belongs"]);
      expect(adding()).toEqual(["statuses", "", "Choose a place"]);
      type("New entry", "Referral asked");
      press("Add");
      await act(slow.release);
      expect(placeProblem()).toBe("Choose where this stage belongs.");
      expect(adding()).toEqual(["statuses", "Referral asked", "Choose a place"]);
      expect((await lists()).statuses).toEqual(settings.pickLists.statuses);
      choose("After Preparing");
      expect(placeProblem()).toBeUndefined();
      press("Add");
      await act(slow.release);
      const statuses = (await lists()).statuses;
      expect(statuses[2]).toEqual({ id: "referral-asked", label: "Referral asked", color: "gray", group: "open", stageRank: 2.5 });
      expect(statuses.filter((s) => s.id !== "referral-asked")).toEqual(settings.pickLists.statuses);
      expect(adding()).toEqual(["statuses", "", "Choose a place"]);
    });

    it("adds two stages after the same one before the first is saved, each with its own id and rank", async () => {
      const { slow, settings, lists } = await show();
      // Both labels give the same id, so the second needs the list with the first in it for that too.
      for (const label of ["Phone call", "Phone-call"]) {
        type("New entry", label);
        choose("After Preparing");
        press("Add");
      }
      await act(slow.release);
      await act(slow.release);
      const statuses = (await lists()).statuses;
      expect(statuses.slice(1, 5).map((s) => [s.id, s.label, s.stageRank])).toEqual([
        ["preparing", "Preparing", 2], ["phone-call-2", "Phone-call", 2.25], ["phone-call", "Phone call", 2.5], ["applied", "Applied", 3],
      ]);
      expect(statuses.filter((s) => !s.id.startsWith("phone-call"))).toEqual(settings.pickLists.statuses);
      expect(toasts()).toEqual([]);
    });

    it("asks for a place, and explains the rank, only in the list of stages", async () => {
      const { slow, lists } = await show();
      const hint = "Rank puts the open and the won stages in order. Lost ones stand as this list has them. A job at Applied or a later stage counts as applied to.";
      expect(screen.getByText(hint)).toBeTruthy();
      type("New entry", "Job fair");
      press("Add");
      fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
      expect([place(), screen.queryByText(hint), screen.queryByRole("alert")]).toEqual([null, null, null]);
      press("Add");
      await act(slow.release);
      expect((await lists()).channels.at(-1)).toEqual({ id: "job-fair", label: "Job fair", color: "gray" });
    });

    it("adds no stage after one that was deleted meanwhile", async () => {
      const { slow, lists } = await show();
      type("New entry", "Referral asked");
      choose("After Preparing");
      fireEvent.click(screen.getByLabelText("Delete preparing"));
      press("Add");
      await act(slow.release);
      await act(slow.release);
      expect(toasts()).toEqual(['"Referral asked" was not saved: the stage it was to follow is gone or no longer open. Choose another place.']);
      expect(indicators()).toBe("");
      expect(adding()).toEqual(["statuses", "Referral asked", "Choose a place"]);
      expect((await lists()).statuses.map((s) => s.id).slice(0, 3)).toEqual(["saved", "applied", "screening"]);
      press("Add");
      expect([placeProblem(), toasts().length]).toEqual(["Choose where this stage belongs.", 1]);
      choose("After Saved");
      press("Add");
      await act(slow.release);
      expect((await lists()).statuses.slice(0, 3).map((s) => [s.id, s.stageRank])).toEqual([["saved", 1], ["referral-asked", 2], ["applied", 3]]);
    });

    it("keeps a place that was chosen before the label, but not unseen behind another list", async () => {
      const { slow } = await show();
      choose("Before Saved");
      type("New entry", "Found");
      type("New entry", "");
      expect(adding()).toEqual(["statuses", "", "Before Saved"]);
      type("New entry", "Found");
      press("Add");
      choose("After Offer");
      fireEvent.change(screen.getByLabelText("List"), { target: { value: "countries" } });
      await act(() => slow.release(false));
      expect(adding()).toEqual(["statuses", "Found", "Before Saved"]);
    });

    it("brings a label that could not be saved back with its own place, also when the place for the next stage was chosen meanwhile", async () => {
      const { slow, status } = await show();
      type("New entry", "Coffee chat");
      choose("After Applied");
      press("Add");
      expect(adding()).toEqual(["statuses", "", "Choose a place"]);
      choose("After Offer");
      expect(adding()).toEqual(["statuses", "", "After Offer"]);
      await act(() => slow.release(false));
      expect(adding()).toEqual(["statuses", "Coffee chat", "After Applied"]);
      type("New entry", "Coffee");
      type("New entry", "Coffee chat");
      press("Add");
      // The place for the next one was not lost.
      expect(adding()).toEqual(["statuses", "", "After Offer"]);
      await act(slow.release);
      type("New entry", "Second call");
      press("Add");
      expect(adding()).toEqual(["statuses", "", "Choose a place"]);
      await act(slow.release);
      expect([(await status("coffee-chat"))?.stageRank, (await status("second-call"))?.stageRank]).toEqual([3.5, 8.5]);
    });

    it("keeps the place of a label that came back while the label is typed anew", async () => {
      const { slow } = await show();
      type("New entry", "Coffee chat");
      choose("After Applied");
      press("Add");
      choose("After Offer");
      await act(() => slow.release(false));
      type("New entry", "");
      expect(adding()).toEqual(["statuses", "", "After Applied"]);
      type("New entry", "Coffee");
      expect(adding()).toEqual(["statuses", "Coffee", "After Applied"]);
    });

    it("adds a stage after one whose label is missing or a number", async () => {
      const { slow, settings, write, status } = await show();
      const odd = [{ id: "phoned", group: "open", stageRank: 3.5 }, { id: "five", label: 5, group: "open", stageRank: 3.6 }] as never[];
      await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses: [...settings.pickLists.statuses, ...odd] } }));
      expect([box("Label phoned").value, box("Label five").value]).toEqual(["phoned", "5"]);
      expect([...(place()?.options ?? [])].map((o) => o.text).slice(4, 7)).toEqual(["After Applied", "After phoned", "After 5"]);
      type("New entry", "Coffee chat");
      choose("After 5");
      press("Add");
      await act(slow.release);
      expect((await status("coffee-chat"))?.stageRank).toBe(3.8);
      type("New entry", "5");
      press("Add");
      expect(screen.getByRole("alert", { name: "New entry label problem" }).textContent).toBe('An entry labelled "5" already exists in this list.');
    });

    it("lets a stage keep its rank in another group, and gives a lost one its first, from the list as it stands when it is saved", async () => {
      const { slow, status } = await show();
      const put = (id: string, group: string) => type(`Group ${id}`, group);
      put("ghosted", "open");
      put("withdrawn", "open");
      put("rejected", "won");
      put("preparing", "lost");
      for (let n = 0; n < 4; n++) await act(slow.release);
      const now = await Promise.all(["ghosted", "withdrawn", "rejected", "preparing"].map(status));
      expect(now.map((s) => [s?.group, s?.stageRank])).toEqual([["open", 9.5], ["open", 9.75], ["won", 10], ["lost", 2]]);
      expect(toasts()).toEqual([]);
    });

    describe("whether the jobs that get further went through a stage", () => {
      const name = (id: string) => `Jobs that get further ${id}`;
      const choice = (id: string) => screen.queryByLabelText<HTMLSelectElement>(name(id));
      const offeredAt = (ids: string[]) => ids.filter((id) => choice(id));

      it("can be said of each open one after Applied, and of no other", async () => {
        const { settings, write } = await show(), ids = settings.pickLists.statuses.map(({ id }) => id);
        expect(offeredAt(ids)).toEqual(["screening", "oa", "interviewing", "final", "offer", "negotiating"]);
        expect(choice("oa")!.closest("table")?.className).toBe("table wide");
        expect([...choice("screening")!.options].map(({ value, text }) => [value, text])).toEqual([["", "Not set"], ["every", "Always went through it"], ["some", "Went through it only if they were here"]]);
        expect([choice("screening")!.value, screen.getAllByRole("columnheader").map((th) => th.textContent)]).toEqual(["", ["Label", "Color", "Group", "Rank", "Jobs that get further", "Archived", "Order", ""]]);
        // Nothing comes after Applied where that is not open, and an archived one is still open.
        const applied = (parts: object) => act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => (s.id === "applied" ? { ...s, ...parts } : s)) } }));
        await applied({ group: "lost" });
        expect(offeredAt(ids)).toEqual([]);
        await applied({ archived: true, stageRank: 6 });
        expect(offeredAt(ids)).toEqual(["interviewing", "final", "offer", "negotiating"]);
        fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
        expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Label", "Color", "Archived", "Order", ""]);
        // The one column more is why only in this list nothing breaks, see app.css.
        expect(screen.getByLabelText("Label linkedin").closest("table")?.className).toBe("table");
      });

      it("stands in a line of its own below its stage where the table has no room for its column, and the name of that stage stays in sight", async () => {
        media(OWN_LINE);
        const { slow, settings, status } = await show(), heads = () => screen.getAllByRole("columnheader").map((th) => th.textContent);
        const usual = ["Label", "Color", "Group", "Rank", "Archived", "Order", ""], ids = settings.pickLists.statuses.map(({ id }) => id), later = ["screening", "oa", "interviewing", "final", "offer", "negotiating"];
        const lines = () => [...choice("oa")!.closest("tbody")!.rows].map((row) => row.querySelector("input, select")?.getAttribute("aria-label"));
        expect([heads(), offeredAt(ids)]).toEqual([usual, later]);
        expect(lines()).toEqual(ids.flatMap((id) => (later.includes(id) ? [`Label ${id}`, name(id)] : [`Label ${id}`])));
        // One cell under all the headings, with the words that its column has elsewhere.
        const cell = choice("oa")!.closest("td")!;
        expect([cell.colSpan, cell.parentElement!.childElementCount, choice("oa")!.closest("label")?.firstElementChild?.textContent]).toEqual([usual.length, 1, "Jobs that get further"]);
        type(name("oa"), "some");
        await act(slow.release);
        expect([choice("oa")!.value, (await status("oa"))?.through]).toEqual(["some", "some"]);
        // A stage before Applied has none, and what is typed in the row of the stage stays there.
        const rank = box("Rank oa"), typed = "2.5";
        type("Rank oa", typed);
        fireEvent.blur(rank);
        await act(slow.release);
        expect([choice("oa"), box("Rank oa") === rank, rank.value]).toEqual([null, true, typed]);
        media();
        expect([heads().includes("Jobs that get further"), choice("final")!.closest("tr") === box("Label final").closest("tr")]).toEqual([true, true]);
        fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
        media(OWN_LINE);
        expect(heads()).toEqual(["Label", "Color", "Archived", "Order", ""]);
      });

      it("keeps the focus, and the page where it is, when the window comes to the width at which it changes its place", async () => {
        await show();
        const queries = [[], [OWN_LINE]], focused = vi.spyOn(HTMLElement.prototype, "focus");
        onTestFinished(() => focused.mockRestore());
        for (const [from, to] of [queries, [...queries].reverse()]) {
          media(...from);
          const before = choice("oa")!;
          act(() => before.focus());
          focused.mockClear();
          media(...to);
          expect([before.isConnected, document.activeElement, focused.mock.calls]).toEqual([false, choice("oa"), [[{ preventScroll: true }]]]);
          // Any other box stays the same one, and nothing takes the focus from it.
          for (const label of ["Rank oa", "Label screening"]) { act(() => box(label).focus()); media(...from); expect(document.activeElement).toBe(box(label)); media(...to); expect(document.activeElement).toBe(box(label)); }
          act(() => box("Label screening").blur());
          media(...from);
          expect(document.activeElement).toBe(document.body);
        }
      });

      it.each([["beside the other boxes", []], ["in its own line", [OWN_LINE]]])("leaves the focus in the box of the rank by which it goes and comes back, %s", async (_, queries) => {
        media(...queries);
        const { slow } = await show(), rank = box("Rank oa");
        act(() => rank.focus());
        for (const [typed, isThere] of [["2.5", false], ["5", true]] as const) {
          type("Rank oa", typed); fireEvent.keyDown(rank, { key: "Enter" });
          await act(slow.release);
          expect([!!choice("oa"), rank.isConnected, document.activeElement]).toEqual([isThere, true, rank]);
        }
      });

      it("is stored with the stage, and no longer once it is not set", async () => {
        const { slow, settings, status, lists } = await show(), usual = settings.pickLists.statuses;
        for (const said of ["every", "some"]) {
          type(name("oa"), said);
          expect(choice("oa")!.value).toBe(said);
          await act(slow.release);
          expect([choice("oa")!.value, await status("oa")]).toEqual([said, { ...usual.find((s) => s.id === "oa"), through: said }]);
        }
        type(name("oa"), "");
        await act(slow.release);
        expect([choice("oa")!.value, Object.keys((await status("oa"))!).includes("through"), (await lists()).statuses, toasts()]).toEqual(["", false, usual, []]);
      });

      it("stays with a stage that goes to another group or before Applied, and shows again when it is back", async () => {
        const { slow, status } = await show();
        type(name("screening"), "some");
        await act(slow.release);
        const put = async (label: string, value: string) => { type(label, value); fireEvent.blur(box(label)); await act(slow.release); return [choice("screening")?.value, (await status("screening"))?.through]; };
        expect([await put("Group screening", "won"), await put("Group screening", "lost"), await put("Group screening", "open")]).toEqual([[undefined, "some"], [undefined, "some"], ["some", "some"]]);
        expect([await put("Rank screening", "2.5"), await put("Rank screening", "4")]).toEqual([[undefined, "some"], ["some", "some"]]);
      });

      it("shows as not set what is stored in another word", async () => {
        const { settings, write } = await show();
        await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => ({ ...s, through: "always" as never })) } }));
        expect([choice("oa")!.value, choice("oa")!.options.length]).toEqual(["", 3]);
      });

      it("goes back and says so when it could not be saved", async () => {
        const { slow, status } = await show();
        type(name("oa"), "every");
        await act(() => slow.release(false));
        expect([choice("oa")!.value, (await status("oa"))?.through, toasts()]).toEqual(["", undefined, [expect.stringMatching(/^Jobs that get further oa was not saved\./)]]);
      });

      it("says which one was not saved when its stage has been removed meanwhile", async () => {
        const { slow, status } = await show();
        fireEvent.click(screen.getByLabelText("Delete final"));
        type(name("final"), "some");
        for (let n = 0; n < 2; n++) await act(slow.release);
        expect([toasts(), await status("final")]).toEqual([["Jobs that get further final was not saved: its entry has been removed from the list."], undefined]);
      });

      it("cannot be changed where nothing can be saved", async () => {
        window.location.hash = "#/settings";
        render(<App capabilities={absentCapabilities()} />);
        await screen.findByRole("heading", { name: "Settings" });
        expect([choice("oa")!.disabled, choice("saved")]).toEqual([true, null]);
      });
    });

    it("changes no day of applying when the group of a stage in use is set to won by mistake and back", async () => {
      const { db, slow, settings, write, stored, lists } = await show();
      // As the published version adds a stage: the last in the list, with the next rank.
      const statuses = [...settings.pickLists.statuses, { id: "panel", label: "Panel interview", color: "gray" as const, group: "open" as const, stageRank: 10 }];
      await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
      const activity = [["saved", "applied", "03"], ["applied", "screening", "08"], ["screening", "panel", "09"]].map(([from, to, day]) => ({ at: `2026-09-${day}T15:00:00.000Z`, type: "status" as const, from, to }));
      const job = buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "panel", activity }, "app_1", NOW);
      await act(() => db.doc("applications/app_1").set(job as unknown as Record<string, unknown>));
      const put = async (id: string, group: string) => { type(`Group ${id}`, group); await act(slow.release); return [box(`Group ${id}`).value, appliedOn(job, await stored())]; };
      const exact = { day: "2026-09-03", about: false };
      for (const id of ["applied", "screening", "panel"]) expect([id, await put(id, "won"), await put(id, "open")]).toEqual([id, ["won", exact], ["open", exact]]);
      expect((await lists()).statuses).toEqual(statuses);
    });

    it("puts a stage that was set to lost or won by mistake back where it stood, so that no job there counts as applied to", async () => {
      const { slow, settings, stored, lists } = await show();
      const put = async (id: string, group: string) => { type(`Group ${id}`, group); await act(slow.release); };
      const saved = buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved" }, "app_1", NOW);
      for (const way of [["lost", "open"], ["lost", "won", "open"]]) {
        for (const group of way) await put("saved", group);
        expect([box("Group saved").value, box("Rank saved").value]).toEqual(["open", "1"]);
        expect(kanbanColumns([saved], await stored(), false)[0]).toMatchObject({ status: { id: "saved" }, apps: [{ id: "app_1" }] });
        expect([appliedOn(saved, await stored()), (await lists()).statuses]).toEqual([null, settings.pickLists.statuses]);
      }
      expect(toasts()).toEqual([]);
    });

    it("counts no job at a stage that was lost while another one was added in its place", async () => {
      const { db, slow, lists } = await show();
      const put = async (group: string) => { type("Group screening", group); await act(slow.release); };
      await put("lost");
      type("New entry", "Phone call");
      choose("After Applied");
      press("Add");
      await act(slow.release);
      await put("open");
      expect((await lists()).statuses.slice(2, 5).map((s) => [s.id, s.group, s.stageRank])).toEqual([["applied", "open", 3], ["phone-call", "open", 3.5], ["screening", "open", 4]]);
      for (const id of ["app_1", "app_2", "app_3"]) {
        const job = buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "phone-call" }, id, NOW);
        await act(() => db.doc(`applications/${id}`).set(job as unknown as Record<string, unknown>));
      }
      await go("#/");
      const counts = within(screen.getByRole("region", { name: "Applications by stage" })).getAllByRole("link", { name: /got this far/ }).map((link) => link.getAttribute("aria-label"));
      expect(counts.slice(2, 5)).toEqual(["Applied, 0 now, 3 got this far", "Phone call, 3 now, 3 got this far", "Screening, 0 now, 0 got this far"]);
    });

    it("offers a stage no way back to open once a job is at it as a won one, where that job would no longer count as applied to", async () => {
      const { db, slow, status } = await show();
      const options = (id: string) => [...screen.getByLabelText<HTMLSelectElement>(`Group ${id}`).options].map((o) => o.value);
      for (const id of ["preparing", "screening"]) for (const group of ["lost", "won"]) { type(`Group ${id}`, group); await act(slow.release); }
      expect(["preparing", "screening"].map(options)).toEqual(Array(2).fill(["open", "won", "lost"]));
      const job = (id: string, statusId: string) => buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId }, id, NOW) as unknown as Record<string, unknown>;
      type("Color saved", "amber"); // a save that is still on its way
      type("Group preparing", "open");
      await act(() => db.doc("applications/app_1").set(job("app_1", "preparing")));
      await act(() => db.doc("applications/app_2").set(job("app_2", "screening")));
      for (let n = 0; n < 2; n++) await act(slow.release);
      expect(toasts()).toEqual(['"Preparing" was not changed: a job is or was at this stage.']);
      expect(["preparing", "screening"].map(options)).toEqual([["won"], ["open", "won"]]);
      expect([(await status("preparing"))?.group, (await status("screening"))?.group]).toEqual(["won", "won"]);
    });

    it("brings Applied back from lost with its own rank in a tracker without jobs", async () => {
      const { slow, settings, lists } = await show();
      type("Group applied", "lost");
      await act(slow.release);
      expect([box("Group applied").value, box("Rank applied").value]).toEqual(["lost", "3"]);
      type("Group applied", "open");
      await act(slow.release);
      expect((await lists()).statuses).toEqual(settings.pickLists.statuses);
    });

    describe("a lost Applied", () => {
      const moves = [["saved", "applied", "03"], ["applied", "screening", "08"]].map(([from, to, day]) => ({ at: `2026-09-${day}T15:00:00.000Z`, type: "status" as const, from, to }));
      const jobs: [string, object, object][] = [
        ["at Saved with an applied date", { statusId: "saved", appliedAt: "2026-12-20" }, { day: "2026-12-20", about: false }],
        ["at Applied", { statusId: "applied" }, { day: "2026-09-10", about: true }],
        ["at Screening whose activity names Applied", { statusId: "screening", activity: moves }, { day: "2026-09-03", about: false }],
      ];
      const options = (id: string) => [...screen.getByLabelText<HTMLSelectElement>(`Group ${id}`).options].map((o) => o.value);
      /** With that job, and another one at a second lost stage. */
      async function lost(extra: object) {
        const page = await show();
        const job = (id: string, its: object) => buildApplication({ companyId: "co_1", title: id, countryId: "CA", channelId: "linkedin", statusId: "saved", ...its }, id, NOW);
        const one = job("app_1", extra);
        for (const each of [one, job("app_2", { statusId: "preparing" })]) await act(() => page.db.doc(`applications/${each.id}`).set(each as unknown as Record<string, unknown>));
        const statuses = page.settings.pickLists.statuses.map((s) => (["applied", "preparing"].includes(s.id) ? { ...s, group: "lost" as const } : s));
        await act(() => page.write({ ...page.settings, pickLists: { ...page.settings.pickLists, statuses } }));
        const after = async () => {
          const groups = await Promise.all(["applied", "preparing"].map(page.status));
          await go("#/");
          const stages = within(screen.getByRole("region", { name: "Applications by stage" })).getAllByRole("link", { name: /got this far/ });
          const counts = stages.map((stage) => stage.getAttribute("aria-label")?.replace(/, \d+ now/, ""));
          return [groups.map((s) => [s?.group, s?.stageRank]), appliedOn(one, await page.stored()), counts.filter((count) => /^(Applied|Preparing)/.test(count ?? "")), toasts()];
        };
        return { ...page, after };
      }
      const back = (day: object) => [[["open", 3], ["lost", 2]], day, ["Applied, 1 got this far"], []];

      it.each(jobs)("can be set back to open with a job %s, which then counts as applied to", async (_, extra, day) => {
        const { slow, after } = await lost(extra);
        expect(["applied", "preparing"].map(options)).toEqual([["open", "lost"], ["lost"]]);
        type("Group applied", "open");
        await act(slow.release);
        expect(["applied", "preparing"].map(options)).toEqual([["open", "won"], ["lost"]]);
        expect(await after()).toEqual(back(day));
      });

      it.each(jobs)("is opened by a reset with a job %s, and no other lost stage in use is", async (_, extra, day) => {
        const { slow, after } = await lost(extra);
        await reset();
        await act(slow.release);
        expect(await after()).toEqual(back(day));
      });

      it("can be set back to open before all records have arrived", async () => {
        const { slow, settings, write, status } = await show("prep");
        const statuses = settings.pickLists.statuses.map((s) => (["applied", "preparing"].includes(s.id) ? { ...s, group: "lost" as const } : s));
        await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
        expect(["applied", "preparing"].map(options)).toEqual([["open", "lost"], ["lost"]]);
        type("Group applied", "open");
        await act(slow.release);
        expect([toasts(), (await status("applied"))?.group]).toEqual([[], "open"]);
      });
    });

    it.each<[string, () => void, more?: string]>([
      ["Color ghosted", () => type("Color ghosted", "blue")],
      ["Group ghosted", () => type("Group ghosted", "open")],
      // Its box has gone with the entry, so the message has the number too.
      ["Rank ghosted", () => { type("Rank ghosted", "5"); fireEvent.blur(box("Rank ghosted")); }, ' What you typed in "Rank ghosted": "5".CopyDismiss'],
      ["Archive ghosted", () => fireEvent.click(box("Archive ghosted"))],
    ])("says which field was not saved when its entry has been removed meanwhile: %s", async (name, change, more = "") => {
      const { slow, status } = await show();
      fireEvent.click(screen.getByLabelText("Delete ghosted"));
      change();
      await act(slow.release);
      await act(slow.release);
      expect(toasts()).toEqual([`${name} was not saved: its entry has been removed from the list.${more}`]);
      expect(await status("ghosted")).toBeUndefined();
    });

    describe("whether an entry is in use", () => {
      const job = (extra: object = {}) => buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied", ...extra }, "app_1", NOW) as unknown as Record<string, unknown>;
      const deleting = () => screen.getAllByText<HTMLButtonElement>("Delete", { selector: "button" });
      const group = (id: string) => { const its = screen.getByLabelText<HTMLSelectElement>(`Group ${id}`); return [[...its.options].map((o) => o.value), its.title]; };
      const NOT_YET = "Not all records have arrived yet.";

      it.each<CollectionName>(["applications", "prep"])("is not known before the storage itself has answered for every list, here %s", async (late) => {
        const { db, arrive } = await show(late);
        await act(() => db.doc("interviews/iv_1").set({ id: "iv_1", roundTypeId: "final" }));
        const lists = ["channels", "roundTypes", "statuses"];
        const look = (list: string) => { type("List", list); return deleting().map((b) => [b.disabled, b.title]); };
        for (const list of lists) expect(new Set(look(list).map(String))).toEqual(new Set([`true,${NOT_YET}`]));
        expect(["preparing", "accepted", "ghosted"].map(group)).toEqual([[["open"], NOT_YET], [["open", "won"], NOT_YET], [["lost"], NOT_YET]]);
        await arrive();
        expect(lists.map((list) => look(list).filter(([off]) => off).length)).toEqual([0, 1, 1]); // Applied stays off
        expect(["preparing", "ghosted"].map(group)).toEqual([[["open", "won", "lost"], ""], [["open", "won", "lost"], ""]]);
      });

      it("holds back nothing else before the records have arrived", async () => {
        const { slow, status } = await show("applications");
        type("Label ghosted", "Never answered");
        fireEvent.blur(box("Label ghosted"));
        type("Color ghosted", "amber");
        fireEvent.click(box("Archive ghosted"));
        type("Group screening", "won");
        type("New entry", "Coffee chat");
        choose("After Applied");
        press("Add");
        for (let n = 0; n < 5; n++) await act(slow.release);
        expect(await status("ghosted")).toMatchObject({ label: "Never answered", color: "amber", archived: true, group: "lost" });
        expect([(await status("screening"))?.group, (await status("coffee-chat"))?.stageRank]).toEqual(["won", 3.5]);
        expect(toasts()).toEqual([]);
      });

      it.each<[string, PickListName, string, () => void, object, string]>([
        ["deletes no stage", "statuses", "ghosted", () => fireEvent.click(box("Delete ghosted")), { statusId: "ghosted" }, '"Ghosted" was not deleted: a job is or was at this stage. Archive it instead.'],
        ["takes no stage out of the lost ones", "statuses", "ghosted", () => type("Group ghosted", "open"), { statusId: "ghosted" }, '"Ghosted" was not changed: a job is or was at this stage.'],
        ["sets no stage before Applied to won", "statuses", "preparing", () => type("Group preparing", "won"), { statusId: "preparing" }, '"Preparing" was not changed: a job is or was at this stage.'],
        ["sets no stage to lost", "statuses", "preparing", () => type("Group preparing", "lost"), { statusId: "preparing" }, '"Preparing" was not changed: a job is or was at this stage.'],
        ["does not set Applied to lost", "statuses", "applied", () => type("Group applied", "lost"), { statusId: "saved", appliedAt: "2026-12-20" }, '"Applied" was not changed: a job is or was at this stage, or has an applied date.'],
        ["deletes no stage that the activity names", "statuses", "preparing", () => fireEvent.click(box("Delete preparing")), { activity: [{ at: NOW, type: "status", from: "preparing", to: "applied" }] }, '"Preparing" was not deleted: a job is or was at this stage. Archive it instead.'],
        ["deletes no entry of another list", "channels", "referral", () => fireEvent.click(box("Delete referral")), { channelId: "referral" }, '"Referral" was not deleted: a record uses it now.'],
      ])("is looked at again as the change is written, and %s that another window has begun to use", async (_, name, id, ask, use, says) => {
        const { db, slow, settings, lists } = await show();
        type("List", name);
        type(name === "channels" ? "Color linkedin" : "Color saved", "amber"); // a save that is still on its way
        ask();
        await act(() => db.doc("applications/app_1").set(job(use)));
        expect(toasts()).toEqual([]);
        await act(slow.release);
        await act(slow.release);
        expect(toasts()).toEqual([says]);
        expect(indicators()).toBe("");
        const entry = (all: Settings["pickLists"]) => all[name].find((e) => e.id === id);
        expect(entry(await lists())).toEqual(entry(settings.pickLists));
        expect(box(`Delete ${id}`).disabled).toBe(true);
      });

      it("says nothing when an entry is deleted that another window has deleted already", async () => {
        const { slow, settings, write, status } = await show();
        type("Color saved", "amber"); // a save that is still on its way
        fireEvent.click(box("Delete ghosted"));
        const statuses = settings.pickLists.statuses.filter((s) => s.id !== "ghosted");
        await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
        for (let n = 0; n < 2; n++) await act(slow.release);
        expect([toasts(), await status("ghosted")]).toEqual([[], undefined]);
      });

      it.each([undefined, "", "  "])("names an entry by its id when its label is %j", async (label) => {
        const { db, slow, settings, write, status } = await show();
        const statuses = settings.pickLists.statuses.map(({ label: was, ...s }) => ({ ...s, ...(s.id !== "ghosted" ? { label: was } : label === undefined ? {} : { label }) }));
        await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses: statuses as Settings["pickLists"]["statuses"] } }));
        type("Color saved", "amber"); // a save that is still on its way
        fireEvent.click(box("Delete ghosted"));
        await act(() => db.doc("applications/app_1").set(job({ statusId: "ghosted" })));
        for (let n = 0; n < 2; n++) await act(slow.release);
        expect([toasts(), (await status("ghosted"))?.id]).toEqual([['"ghosted" was not deleted: a job is or was at this stage. Archive it instead.'], "ghosted"]);
      });

      it("lets a stage after Applied that another window has begun to use go from open to won", async () => {
        const { db, slow, status } = await show();
        type("Color saved", "amber");
        type("Group screening", "won");
        await act(() => db.doc("applications/app_1").set(job({ statusId: "screening" })));
        await act(slow.release);
        await act(slow.release);
        expect([toasts(), (await status("screening"))?.group]).toEqual([[], "won"]);
      });

      it.each<[string, CollectionName | undefined, object[], string]>([
        ["a job is at it", undefined, [job({ statusId: "screening" })], '"Screening" was not changed: a job is or was at this stage.'],
        ["not all records have arrived", "prep", [], '"Screening" was not changed: not all records have arrived yet.'],
      ])("goes by the group a stage has as the change is written, where another window has set it to lost and %s", async (_, late, jobs, says) => {
        const { db, slow, settings, write, status } = await show(late);
        type("Color saved", "amber"); // a save that is still on its way, and fails
        type("Group screening", "won");
        for (const one of jobs) await act(() => db.doc("applications/app_1").set(one as Record<string, unknown>));
        const statuses = settings.pickLists.statuses.map((s) => (s.id === "screening" ? { ...s, group: "lost" as const } : s));
        await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
        await act(() => slow.release(false));
        await act(slow.release);
        expect([toasts().slice(1), (await status("screening"))?.group]).toEqual([[says], "lost"]);
      });
    });

    it("looks for the entries in use once for what is stored, and not with each key", async () => {
      const { db } = await show();
      const job = (id: string, statusId: string) => act(() => db.doc(`applications/${id}`).set(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId }, id, NOW) as unknown as Record<string, unknown>));
      const canDelete = (id: string) => !(screen.getByLabelText(`Delete ${id}`) as HTMLButtonElement).disabled;
      await job("app_1", "saved");
      expect([canDelete("saved"), canDelete("ghosted")]).toEqual([false, true]);
      const looked = vi.mocked(referencedPickIds);
      looked.mockClear();
      for (const text of ["C", "Co", "Cof", "Coffee chat"]) type("New entry", text);
      choose("After Applied");
      type("Label saved", "Found");
      expect(looked).not.toHaveBeenCalled();
      await job("app_2", "ghosted");
      expect([looked.mock.calls.length, canDelete("ghosted")]).toEqual([1, false]);
      fireEvent.change(screen.getByLabelText("List"), { target: { value: "channels" } });
      expect([looked.mock.calls.length, canDelete("linkedin"), canDelete("referral")]).toEqual([2, false, true]);
    });

    it("says that a label was not saved when its entry has been removed elsewhere", async () => {
      const { slow, settings, write, status } = await show();
      type("Label ghosted", "Never answered");
      const statuses = settings.pickLists.statuses.filter((s) => s.id !== "ghosted");
      await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
      await act(slow.release);
      // The box has gone with its entry, so the text is in the message, with Copy.
      expect(toasts()).toEqual(['"Never answered" was not saved: its entry has been removed from the list.CopyDismiss']);
      expect(indicators()).toBe("");
      expect(await status("ghosted")).toBeUndefined();
    });

    it("says nothing about a label that was not saved when its entry is deleted here", async () => {
      const { slow, status } = await show();
      await failing(slow, "Label ghosted", "Never answered");
      const before = toasts().length;
      fireEvent.click(screen.getByLabelText("Delete ghosted"));
      await act(slow.release);
      await act(slow.release);
      expect(await status("ghosted")).toBeUndefined();
      expect(toasts()).toHaveLength(before);
    });
  });

  it("refuses a pick-list label that already exists in the list", async () => {
    const db = await open("#/settings");
    fireEvent.change(screen.getByLabelText("New entry"), { target: { value: "  applied " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("alert", { name: "New entry label problem" })).textContent).toMatch(/already exists/);
    const before = ((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists.statuses.length;
    expect(before).toBe(defaultSettings("America/Toronto", NOW).pickLists.statuses.length);
    const rename = screen.getByLabelText("Label saved") as HTMLInputElement;
    fireEvent.change(rename, { target: { value: "Applied" } });
    fireEvent.blur(rename);
    expect(await screen.findByText(/already exists/)).toBeTruthy();
    // Like any text that could not be saved, it stays in its box to be put right.
    expect(rename.value).toBe("Applied");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    expect(((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists.statuses.find((x) => x.id === "saved")?.label).toBe("Saved");
  });
});
