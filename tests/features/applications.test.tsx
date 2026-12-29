import { afterEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { DateTime } from "luxon";
import { makeDeadline } from "../../src/domain/dates";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { loadColumnPrefs, saveColumnPrefs } from "../../src/features/applications/columnPrefs";
import { gapDb } from "../store/gapDb";

const NOW = "2026-09-11T00:00:00.000Z";

async function open(hash: string, seed?: (db: ReturnType<typeof createFakeDb>) => Promise<void>) {
  const db = createFakeDb();
  await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
  if (seed) await seed(db);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
  await screen.findByRole("heading", { name: "Applications" });
  return db;
}

describe("Applications", () => {
  it("shows the final navigation order", async () => {
    await open("#/applications");
    const nav = screen.getByRole("navigation", { name: "Main" });
    const labels = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
    expect(labels).toEqual(["Dashboard", "Applications", "Companies", "Contacts", "Interviews", "Assets", "Answers", "Prep", "Profile", "Settings"]);
  });

  it("quick-adds an application, creating the company, and opens it", async () => {
    const db = await open("#/applications");
    fireEvent.click(screen.getByRole("button", { name: "Add job" }));
    fireEvent.change(await screen.findByLabelText("Role title"), { target: { value: "Backend Engineer" } });
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Shopify" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(async () => expect((await db.collection("applications").get()).size).toBe(1));
    expect((await db.collection("companies").get()).docs[0].data()?.name).toBe("Shopify");
    expect(window.location.hash).toMatch(/^#\/applications\/app_/);
    expect((await screen.findAllByText("Backend Engineer")).length).toBeGreaterThan(0);
  });

  it("creates the company on the second try when the storage refused it during a gap in the connection", async () => {
    const real = createFakeDb();
    await real.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    const { db, asked, lose, refuse } = gapDb(real);
    window.location.hash = "#/applications";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add job" }));
    fireEvent.change(await screen.findByLabelText("Role title"), { target: { value: "Backend Engineer" } });
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Fernway" } });
    act(lose);
    refuse("quota_exceeded");
    asked.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await screen.findByText(/^Storage is full\./);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Create" }).disabled).toBe(false));
    refuse(null);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(async () => expect((await real.collection("applications").get()).size).toBe(1));
    expect(asked.map((path) => path.split("/")[0])).toEqual(["companies", "companies", "applications"]);
    const companies = (await real.collection("companies").get()).docs.map((d) => d.data());
    expect(companies.map((c) => c?.name)).toEqual(["Fernway"]);
    expect((await real.collection("applications").get()).docs[0].data()?.companyId).toBe(companies[0]?.id);
  });

  it("opens a row from the keyboard", async () => {
    const db = await open("#/applications");
    await act(async () => {
      await db.doc("companies/co_1").set({ id: "co_1", name: "Shopify", cities: [], techStack: [], sponsorship: {}, interviewProcess: "", sources: [], notes: "", createdAt: NOW, updatedAt: NOW });
      await db.doc("applications/app_1").set({ id: "app_1", companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "applied", tier: null, desire: null, fit: null, likelihood: null, needsSponsorship: null, sponsorshipOffered: null, answerIds: [], tags: [], notes: "", activity: [], maxStageRank: 3, createdAt: NOW, updatedAt: NOW });
    });
    const row = (await screen.findByText("Backend Engineer")).closest("tr") as HTMLTableRowElement;
    row.focus();
    fireEvent.keyDown(row, { key: "Enter" });
    expect(window.location.hash).toBe("#/applications/app_1");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("filters rows by text", async () => {
    const db = await open("#/applications");
    await act(async () => {
      await db.doc("companies/co_1").set({ id: "co_1", name: "Shopify", cities: [], techStack: [], sponsorship: {}, interviewProcess: "", sources: [], notes: "", createdAt: NOW, updatedAt: NOW });
      await db.doc("applications/app_1").set({ id: "app_1", companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "applied", tier: null, desire: null, fit: null, likelihood: null, needsSponsorship: null, sponsorshipOffered: null, answerIds: [], tags: [], notes: "", activity: [], maxStageRank: 3, createdAt: NOW, updatedAt: NOW });
    });
    expect((await screen.findAllByText("Backend Engineer")).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "zzz" } });
    expect(await screen.findByText(/No applications match/)).toBeTruthy();
  });

  it("blocks quick-add when every open status is archived", async () => {
    const db = createFakeDb();
    const s = defaultSettings("America/Toronto", NOW);
    s.pickLists.statuses = s.pickLists.statuses.map((st) => (st.group === "open" ? { ...st, archived: true } : st));
    await db.doc("settings/main").set(s as unknown as Record<string, unknown>);
    window.location.hash = "#/applications";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    await screen.findByRole("heading", { name: "Applications" });
    fireEvent.click(screen.getByRole("button", { name: "Add job" }));
    expect(await screen.findByText(/no open status/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("filters by sponsorship and by tag", async () => {
    await open("#/applications", async (db) => {
      await db.doc("companies/co_1").set(buildCompany({ name: "Shopify" }, "co_1", NOW) as unknown as Record<string, unknown>);
      await db.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "Needs visa", countryId: "CA", channelId: "linkedin", statusId: "applied", needsSponsorship: true, tags: ["remote"] }, "app_1", NOW) as unknown as Record<string, unknown>);
      await db.doc("applications/app_2").set(buildApplication({ companyId: "co_1", title: "No visa", countryId: "CA", channelId: "linkedin", statusId: "applied", needsSponsorship: false }, "app_2", NOW) as unknown as Record<string, unknown>);
    });
    await screen.findByText("Needs visa");
    fireEvent.change(screen.getByLabelText("Filter by sponsorship"), { target: { value: "needs" } });
    expect(screen.queryByText("No visa")).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter by sponsorship"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Filter by tag"), { target: { value: "remote" } });
    expect(screen.getByText("Needs visa")).toBeTruthy();
    expect(screen.queryByText("No visa")).toBeNull();
  });

  it("hides a column from the chooser and remembers the choice", async () => {
    localStorage.clear();
    await open("#/applications");
    expect(screen.getByRole("button", { name: "Channel" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show Channel column" }));
    expect(screen.queryByRole("button", { name: "Channel" })).toBeNull();
    expect(loadColumnPrefs()).not.toContain("channel");
    expect((screen.getByRole("checkbox", { name: "Show Company column" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("closes the chooser with Escape, with a press beside it and when the focus goes elsewhere, and leaves the focus with somebody", async () => {
    localStorage.clear();
    await open("#/applications");
    const button = screen.getByRole("button", { name: "Columns" }), tick = () => screen.getByRole("checkbox", { name: "Show Channel column" }), isOpen = () => screen.queryByRole("group", { name: "Visible columns" }) !== null;
    fireEvent.click(button); act(() => tick().focus()); fireEvent.pointerDown(tick());
    expect(isOpen()).toBe(true);
    fireEvent.keyDown(tick(), { key: "Escape" });
    expect([isOpen(), button.getAttribute("aria-expanded"), document.activeElement]).toEqual([false, "false", button]);
    fireEvent.click(button); fireEvent.pointerDown(screen.getByRole("main"));
    expect(isOpen()).toBe(false);
    const other = screen.getByLabelText("Filter by tag");
    fireEvent.click(button); act(() => tick().focus()); act(() => other.focus());
    expect(isOpen()).toBe(false);
  });

  it("falls back to sorting by company when the sorted column is hidden", async () => {
    localStorage.clear();
    await open("#/applications");
    // The page sorts by Deadline (ascending) by default.
    expect(screen.getByRole("columnheader", { name: /Deadline/ }).getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show Deadline column" }));
    expect(screen.getByRole("columnheader", { name: /Company/ }).getAttribute("aria-sort")).toBe("ascending");
  });

  it("sorts the column Status as the board does, whatever is stored as the rank of a stage", async () => {
    localStorage.clear();
    const stages = [["s0", "open", 1], ["s1", "open", "soon"], ["s2", "open", "2"], ["s3", "open"], ["s4", "open", 10], ["won", "won", 1], ["lost", "lost", 0]]
      .map(([id, group, stageRank]) => ({ id, label: `Stage ${id}`, group, ...(stageRank === undefined ? {} : { stageRank }) }));
    // Two jobs at each stage, and one at a stage that is gone, in no order.
    const at = ["s3", "lost", "s1", "s4", "gone", "s2", "s1", "won", "s0", "s3", "lost", "s2", "won", "s4", "s0"];
    await open("#/applications", async (db) => {
      const settings = defaultSettings("America/Toronto", NOW);
      await db.doc("settings/main").set({ ...settings, pickLists: { ...settings.pickLists, statuses: stages } });
      for (const [i, statusId] of at.entries()) await db.doc(`applications/app_${i}`).set(buildApplication({ companyId: "co_1", title: `Job ${i}`, countryId: "CA", channelId: "linkedin", statusId }, `app_${i}`, NOW) as unknown as Record<string, unknown>);
    });
    fireEvent.click(screen.getByLabelText("Include closed"));
    const head = () => screen.getByRole("columnheader", { name: /Status/ });
    const rows = () => [...head().closest("table")!.querySelectorAll("tbody tr")].map((row) => row.querySelectorAll("td")[[...head().parentElement!.children].indexOf(head())].textContent);
    const twice = (...ids: string[]) => ids.flatMap((id) => [`Stage ${id}`, `Stage ${id}`]);
    fireEvent.click(within(head()).getByRole("button"));
    // A stage without a rank that can be read has its place in the list.
    expect([head().getAttribute("aria-sort"), rows()]).toEqual(["ascending", [...twice("s0", "s1", "s2", "s3", "s4", "won", "lost"), "gone"]]);
    fireEvent.click(within(head()).getByRole("button"));
    expect([head().getAttribute("aria-sort"), rows()]).toEqual(["descending", [...twice("lost", "won", "s4", "s3", "s2", "s1", "s0"), "gone"]]);
    fireEvent.click(screen.getByRole("button", { name: "Board view" }));
    await screen.findByRole("region", { name: "Stage s0" });
    expect(screen.getAllByRole("region").map((column) => column.getAttribute("aria-label")).filter((name) => name?.startsWith("Stage"))).toEqual(["s0", "s1", "s2", "s3", "s4", "won", "lost"].map((id) => `Stage ${id}`));
  });

  it.each([["America/Toronto", "2026-12-19"], ["Pacific/Auckland", "2026-12-20"]])("shows a day without a time as that day in the column Updated, at home in %s", async (homeTz, atTwo) => {
    localStorage.clear();
    const updated: Record<string, unknown> = { day: "2026-12-20", noon: "2026-12-20T12:00:00.000Z", two: "2026-12-20T02:00:00.000Z", words: "last week", none: undefined };
    await open("#/applications", async (db) => {
      await db.doc("settings/main").set(defaultSettings(homeTz, NOW) as unknown as Record<string, unknown>);
      for (const [title, updatedAt] of Object.entries(updated)) await db.doc(`applications/${title}`).set({ ...buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "saved" }, title, NOW), updatedAt });
    });
    const cell = (title: string) => screen.getByText(title, { selector: "td" }).closest("tr")!.lastElementChild!.textContent;
    expect(Object.keys(updated).map(cell)).toEqual(["2026-12-20", "2026-12-20", atTwo, "last week", "—"]);
  });

  it("board view groups cards by status and moves them by drop or by the move select", async () => {
    const db = await open("#/applications?view=board", async (d) => {
      await d.doc("companies/co_1").set(buildCompany({ name: "Shopify" }, "co_1", NOW) as unknown as Record<string, unknown>);
      await d.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "Backend", countryId: "CA", channelId: "linkedin", statusId: "saved", maxStageRank: 1 }, "app_1", NOW) as unknown as Record<string, unknown>);
    });
    const saved = await screen.findByRole("region", { name: "Saved" });
    expect(within(saved).getByText("Backend")).toBeTruthy();
    fireEvent.drop(screen.getByRole("region", { name: "Applied" }), { dataTransfer: { getData: () => "app_1" } });
    await waitFor(async () => expect((await db.doc("applications/app_1").get()).data()?.statusId).toBe("applied"));
    expect(within(screen.getByRole("region", { name: "Applied" })).getByText("Backend")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Move Shopify · Backend to"), { target: { value: "interviewing" } });
    await waitFor(async () => expect((await db.doc("applications/app_1").get()).data()?.maxStageRank).toBe(6));
    fireEvent.click(within(screen.getByRole("region", { name: "Interviewing" })).getByText("Backend"));
    expect(window.location.hash).toBe("#/applications/app_1?view=board");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("shows jobs whose stage is gone in a last column of the board, from which they can go to a stage and to which nothing can", async () => {
    const db = await open("#/applications?view=board", async (d) => {
      const job = (id: string, title: string, statusId?: string) => d.doc(`applications/${id}`).set({ ...buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "saved" }, id, NOW), statusId });
      await d.doc("companies/co_1").set(buildCompany({ name: "Fernway" }, "co_1", NOW) as unknown as Record<string, unknown>);
      await job("app_1", "Baker", "trial-day");
      await job("app_2", "Miller");
      await job("app_3", "Cook", "saved");
    });
    const column = (name: string) => within(screen.getByRole("region", { name }));
    const statusOf = async (id: string) => (await db.doc(`applications/${id}`).get()).data()?.statusId;
    const drop = (name: string, id: string) => fireEvent.drop(screen.getByRole("region", { name }), { dataTransfer: { getData: () => id } });
    await screen.findByText("Baker");
    expect(screen.getAllByRole("region").at(-1)?.getAttribute("aria-label")).toBe("Unknown status");
    expect(column("Unknown status").getAllByRole("combobox").map((select) => (select as HTMLSelectElement).selectedOptions[0].text)).toEqual(["trial-day", "—"]);
    expect(column("Saved").queryByRole("option", { name: "trial-day" })).toBeNull();

    // A browser lets go of a card only over a place that takes it, and says so by holding the event.
    expect(["Unknown status", "Applied"].map((name) => fireEvent.dragOver(screen.getByRole("region", { name })))).toEqual([true, false]);
    drop("Unknown status", "app_3");
    fireEvent.change(screen.getByLabelText("Move Fernway · Baker to"), { target: { value: "saved" } });
    await waitFor(async () => expect(await statusOf("app_1")).toBe("saved"));
    drop("Applied", "app_2");
    await waitFor(async () => expect(await statusOf("app_2")).toBe("applied"));
    expect(await statusOf("app_3")).toBe("saved");
    expect(document.querySelector(".toast")).toBeNull();
    expect(screen.queryByRole("region", { name: "Unknown status" })).toBeNull();
  });

  it("switches between table and board views from the toolbar", async () => {
    await open("#/applications");
    expect(screen.getByRole("button", { name: "Board view" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Board view" }));
    expect(window.location.hash).toBe("#/applications?view=board");
    expect(await screen.findByRole("region", { name: "Saved" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Table view" }));
    expect(window.location.hash).toBe("#/applications");
  });

  it("keeps focus on a card moved with the select", async () => {
    await open("#/applications?view=board", async (d) => {
      await d.doc("companies/co_1").set(buildCompany({ name: "Shopify" }, "co_1", NOW) as unknown as Record<string, unknown>);
      await d.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "Backend", countryId: "CA", channelId: "linkedin", statusId: "saved", maxStageRank: 1 }, "app_1", NOW) as unknown as Record<string, unknown>);
    });
    await screen.findByRole("region", { name: "Saved" });
    fireEvent.change(screen.getByLabelText("Move Shopify · Backend to"), { target: { value: "applied" } });
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Applied" })).getByText("Backend")).toBeTruthy());
    await waitFor(() => expect(document.activeElement?.id).toBe("kanban-card-app_1"));
  });

  it("names duplicate-label columns with the status id", async () => {
    const db = createFakeDb();
    const s = defaultSettings("America/Toronto", NOW);
    s.pickLists.statuses = s.pickLists.statuses.map((st) => (st.id === "preparing" ? { ...st, label: "Saved" } : st));
    await db.doc("settings/main").set(s as unknown as Record<string, unknown>);
    window.location.hash = "#/applications?view=board";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    expect(await screen.findByRole("region", { name: "Saved" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Saved (preparing)" })).toBeTruthy();
  });

  it("starts sorted by company when the deadline column is hidden by a saved preference", async () => {
    localStorage.clear();
    saveColumnPrefs(["company", "title", "status"]);
    await open("#/applications");
    expect(screen.getByRole("columnheader", { name: /Company/ }).getAttribute("aria-sort")).toBe("ascending");
    localStorage.clear();
  });
});

describe("a deadline that is long past", () => {
  it.each(["table", "board"])("has a red chip in the %s, also where the home time zone does not exist", async (view) => {
    localStorage.clear();
    await open(view === "board" ? "#/applications?view=board" : "#/applications", async (db) => {
      await db.doc("settings/main").set(defaultSettings("KST", NOW) as unknown as Record<string, unknown>);
      const job = (id: string, extra: object) => db.doc(`applications/${id}`).set(buildApplication({ companyId: "co_1", title: `Job ${id}`, countryId: "CA", channelId: "linkedin", statusId: "saved", ...extra }, id, NOW) as unknown as Record<string, unknown>);
      await job("past", { deadline: makeDeadline("2020-01-10", "America/Toronto", true), nextAction: "Ask again", nextActionDue: "2020-01-09" });
      await job("far", { deadline: makeDeadline("2099-01-10", "America/Toronto", true) });
    });
    await screen.findByText("Job past");
    const chip = (id: string, day: string) => within(screen.getByText(`Job ${id}`).closest<HTMLElement>("tr, article")!).getByText(day, { exact: false }).className;
    expect([chip("past", "2020-01-10"), chip("far", "2099-01-10")]).toEqual(["chip chip-red", "chip chip-gray"]);
    if (view === "table") expect(chip("past", "2020-01-09")).toBe("chip chip-red");
  });
});

/** An import can leave out the time of a deadline. */
describe("a deadline that is stored as a day alone", () => {
  afterEach(() => { vi.useRealTimers(); });
  const TZ = "America/Toronto";
  const DAYS = Array.from({ length: 11 }, (_, n) => `2026-12-${17 + n}`);
  const TIMES = ["00:30", "09:00", "23:30"];
  const put = (db: ReturnType<typeof createFakeDb>, id: string, deadline: unknown) =>
    db.doc(`applications/${id}`).set(buildApplication({ companyId: "co_1", title: `Job ${id}`, countryId: "CA", channelId: "linkedin", statusId: "saved", deadline } as never, id, NOW) as unknown as Record<string, unknown>);

  // By the calendar at home: in Seoul and in UTC, the 25th in Toronto ends on the 26th.
  const colors = (gray: number, amber: number, red: number) => [...Array(gray).fill("gray"), ...Array(amber).fill("amber"), ...Array(red).fill("red")].map((color) => `chip chip-${color}`);
  it.each([
    [TZ, "table", colors(2, 5, 4)], [TZ, "board", colors(2, 5, 4)],
    ["Asia/Seoul", "table", colors(3, 5, 3)], ["Asia/Seoul", "board", colors(3, 5, 3)],
    ["UTC", "table", colors(3, 5, 3)], ["UTC", "board", colors(3, 5, 3)],
  ])("has the color of the one that the tracker makes of that day, at home in %s, in the %s", async (homeTz, view, wanted) => {
    localStorage.clear();
    const clock = (day: string, time: string) => vi.setSystemTime(DateTime.fromISO(`${day}T${time}`, { zone: homeTz }).toMillis());
    vi.useFakeTimers({ toFake: ["Date"] });
    clock(DAYS[0], TIMES[0]);
    await open(view === "board" ? "#/applications?view=board" : "#/applications", async (db) => {
      await db.doc("settings/main").set(defaultSettings(homeTz, NOW) as unknown as Record<string, unknown>);
      await put(db, "bare", { at: "2026-12-25", tz: TZ, dateOnly: true });
      await put(db, "unmarked", { at: "2026-12-25", tz: TZ, dateOnly: false });
      await put(db, "made", makeDeadline("2026-12-25", TZ, true));
    });
    await screen.findByText("Job made");
    const chip = (id: string) => within(screen.getByText(`Job ${id}`).closest<HTMLElement>("tr, article")!).getByText("2026-12-25 (Fri)").className;
    for (const time of TIMES) {
      const seen = DAYS.map((day) => {
        clock(day, time);
        fireEvent.click(screen.getByLabelText("Include closed")); // so that the page is drawn again
        return ["made", "bare", "unmarked"].map(chip);
      });
      expect([time, ...seen]).toEqual([time, ...wanted.map((color) => [color, color, color])]);
    }
  });

  it("stands behind the times of that day in the column, and one that nobody can read where its text stands", async () => {
    localStorage.clear();
    await open("#/applications", async (db) => {
      const at = (local: string) => makeDeadline(local, TZ, false);
      for (const [id, deadline] of Object.entries({
        none: undefined, next: at("2026-12-26T00:30"), day: { at: "2026-12-25", tz: "KST", dateOnly: false }, words: { at: "TBD", tz: TZ, dateOnly: true },
        eve: at("2026-12-24T20:00"), us: { at: "12/25/2026", tz: TZ, dateOnly: true }, text: "2026-12-25", morning: at("2026-12-25T09:00"), evening: at("2026-12-25T20:00"),
      })) await put(db, id, deadline);
    });
    await screen.findByText("Job none");
    // The zone of the one without a time does not exist, so its day is the one at home.
    const head = screen.getByRole("columnheader", { name: /Deadline/ });
    const rows = () => within(head.closest("table")!).getAllByText(/^Job /).map((cell) => cell.textContent?.slice(4));
    expect([head.getAttribute("aria-sort"), rows()]).toEqual(["ascending", ["us", "text", "eve", "morning", "evening", "day", "next", "words", "none"]]);
    fireEvent.click(within(head).getByRole("button"));
    expect([head.getAttribute("aria-sort"), rows()]).toEqual(["descending", ["words", "next", "day", "evening", "morning", "eve", "text", "us", "none"]]);
  });

  it("stands behind a time of that day also where it holds one itself, in the column and on the dashboard", async () => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"], now: DateTime.fromISO("2026-12-28T09:00", { zone: TZ }).toMillis() });
    await open("#/applications", async (db) => {
      await put(db, "a-midnight", { at: "2026-12-30T00:00:00", tz: TZ, dateOnly: true });
      await put(db, "b-bare", { at: "2026-12-30", tz: TZ });
      await put(db, "c-made", makeDeadline("2026-12-30", TZ, true));
      await put(db, "d-ten", { at: "2026-12-30T10:00:00", tz: TZ, dateOnly: false });
    });
    await screen.findByText("Job a-midnight");
    const ORDER = ["d-ten", "a-midnight", "b-bare", "c-made"], DAY = "2026-12-30 (Wed)", WORDS = [`${DAY} 10:00 EST`, DAY, DAY, DAY];
    const jobs = (inside: Element) => within(inside as HTMLElement).getAllByText(/Job [a-d]-/).map((cell) => cell.textContent?.split(" ").at(-1));
    const words = (inside: Element) => [...inside.querySelectorAll(".chip")].map((chip) => chip.textContent).filter((text) => text?.startsWith("2026-"));
    const table = screen.getByRole("columnheader", { name: /Deadline/ }).closest("table")!;
    expect([jobs(table), words(table)]).toEqual([ORDER, WORDS]);
    window.location.hash = "#/";
    const next = await screen.findByRole("region", { name: "Due next" }), today = screen.getByRole("region", { name: "Due today" });
    // Nothing is due today, so the first of them stands there.
    expect([...jobs(today), ...jobs(next)]).toEqual(ORDER);
    expect([today, next].map((part) => [...part.querySelectorAll(".d-lead, .d-key, .d-note")].map((el) => el.textContent))).toEqual([["Next, Wed, Dec 30", "Closes at 10:00"], ["Wed, Dec 30", "Wed, Dec 30", "Wed, Dec 30"]]);
  });

  it.each(["2026-12-30T00:00:00", "2026-12-29T15:00:00Z"])("is that day in its own zone in the drawer too, where it holds a time itself: %s", async (at) => {
    localStorage.clear();
    const db = await open("#/applications/marked", async (db) => { await put(db, "marked", { at, tz: "Asia/Seoul", dateOnly: true }); });
    const box = await screen.findByLabelText<HTMLInputElement>("Deadline date"), zone = screen.getByLabelText<HTMLSelectElement>("Deadline timezone");
    const shows = () => [box.value, zone.value, screen.getByLabelText<HTMLInputElement>("Date only").checked, box.closest(".field")?.querySelector(".field-hint")?.textContent];
    expect(shows()).toEqual(["2026-12-30", "Asia/Seoul", true, "2026-12-30 (Wed)"]);
    fireEvent.change(zone, { target: { value: TZ } });
    await waitFor(async () => expect((await db.doc("applications/marked").get()).data()?.deadline).toEqual(makeDeadline("2026-12-30", TZ, true)));
    expect(shows()).toEqual(["2026-12-30", TZ, true, "2026-12-30 (Wed)"]);
  });

  it("stands behind a time of that day that is written with an offset, and one moment written in two ways stays as it came in", async () => {
    localStorage.clear();
    await open("#/applications", async (db) => {
      await put(db, "a-day", { at: "2026-12-25", tz: TZ, dateOnly: true });
      await put(db, "b-seoul", { at: "2026-12-26T09:00:00+09:00", tz: "Asia/Seoul", dateOnly: false });
      await put(db, "c-utc", { at: "2026-12-26T00:00:00.000Z", tz: TZ, dateOnly: false });
      // No date to anybody, so it stands where its text does.
      await put(db, "d-number", { at: 20261225, tz: TZ, dateOnly: true });
    });
    await screen.findByText("Job a-day");
    const head = screen.getByRole("columnheader", { name: /Deadline/ });
    const rows = () => within(head.closest("table")!).getAllByText(/^Job /).map((cell) => cell.textContent?.slice(4));
    expect(rows()).toEqual(["b-seoul", "c-utc", "a-day", "d-number"]);
    fireEvent.click(within(head).getByRole("button"));
    expect(rows()).toEqual(["d-number", "a-day", "b-seoul", "c-utc"]);
  });
});
