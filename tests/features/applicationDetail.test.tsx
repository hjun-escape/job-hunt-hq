import { afterEach, describe, it, expect, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { appliedOn } from "../../src/domain/appliedOn";
import { dayAsInstant } from "../../src/domain/dates";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import type { AppPatch } from "../../src/features/applications/ApplicationDetail";
import { OverviewTab } from "../../src/features/applications/OverviewTab";
import { Repository } from "../../src/store/repository";
import { createStore } from "../../src/store/store";
import { AppContext } from "../../src/store/context";
import { ToastProvider } from "../../src/ui/Toast";
import type { Application } from "../../src/domain/types";
import { heldDb } from "../store/gatedDb";

const NOW = "2026-09-11T00:00:00.000Z";

/** With `held`, each save waits for `land`. */
async function open(extra: Partial<Application> = {}, held = false) {
  const db = createFakeDb();
  await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
  await db.doc("profile/main").set(defaultProfile(NOW) as unknown as Record<string, unknown>);
  await db.doc("companies/co_1").set(buildCompany({ name: "Shopify" }, "co_1", NOW) as unknown as Record<string, unknown>);
  await db.doc("applications/app_1").set(
    buildApplication({ companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 3, ...extra }, "app_1", NOW) as unknown as Record<string, unknown>,
  );
  const slow = heldDb(db);
  window.location.hash = "#/applications/app_1";
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(held ? slow.db : db) }} />);
  const dialog = await screen.findByRole("dialog");
  // The drawer can be in the DOM before its focus-on-open effect has run. Wait for that focus, or a
  // test that moves focus itself (the tab arrow-key test) can lose it to the effect landing later.
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  const stored = async () => (await db.doc("applications/app_1").get()).data() as unknown as Application | undefined;
  return { db, stored, land: (ok?: boolean) => act(() => slow.release(ok)) };
}

/** Opens the job on December 25. Only the date is made up: the page's own timers run. */
const openThen = (...how: Parameters<typeof open>) => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T14:00:00.000Z") }); return open(...how); };
afterEach(() => { vi.useRealTimers(); });

describe("ApplicationDetail", () => {
  it("changes status from the header and shows it in the activity tab", async () => {
    const { stored } = await open();
    fireEvent.change(screen.getByLabelText("Application status"), { target: { value: "interviewing" } });
    await waitFor(async () => expect((await stored())?.statusId).toBe("interviewing"));
    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(await screen.findByText(/Applied → Interviewing/)).toBeTruthy();
  });

  it("edits fields on the overview tab, including clearing one", async () => {
    const { stored } = await open();
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Senior Backend Engineer" } });
    fireEvent.blur(title);
    await waitFor(async () => expect((await stored())?.title).toBe("Senior Backend Engineer"));
    const city = screen.getByLabelText("City");
    fireEvent.change(city, { target: { value: "Toronto" } });
    fireEvent.blur(city);
    await waitFor(async () => expect((await stored())?.city).toBe("Toronto"));
    fireEvent.change(city, { target: { value: "" } });
    fireEvent.blur(city);
    await waitFor(async () => expect(await stored()).not.toHaveProperty("city"));
    fireEvent.click(screen.getByRole("button", { name: "Desire 4" }));
    await waitFor(async () => expect((await stored())?.desire).toBe(4));
  });

  it("sets a date-only deadline in the chosen zone", async () => {
    const { stored } = await open();
    fireEvent.change(screen.getByLabelText("Deadline timezone"), { target: { value: "Asia/Seoul" } });
    fireEvent.change(screen.getByLabelText("Deadline date"), { target: { value: "2026-10-01" } });
    await waitFor(async () => expect((await stored())?.deadline).toEqual({ at: "2026-10-01T14:59:59.999Z", tz: "Asia/Seoul", dateOnly: true }));
  });

  it("keeps the time of a deadline that does not say whether it is a day alone when only its zone is changed", async () => {
    const { stored } = await open({ deadline: { at: "2026-12-30T02:00:00", tz: "Asia/Seoul" } as Application["deadline"] });
    expect(screen.getByText("2026-12-29 (Tue) 12:00 EST · source 2026-12-30 (Wed) 02:00 GMT+9")).toBeTruthy();
    expect((screen.getByLabelText("Deadline date and time") as HTMLInputElement).value).toBe("2026-12-30T02:00");
    fireEvent.change(screen.getByLabelText("Deadline timezone"), { target: { value: "Europe/London" } });
    await waitFor(async () => expect((await stored())?.deadline).toEqual({ at: "2026-12-30T02:00:00.000Z", tz: "Europe/London", dateOnly: false }));
  });

  it("takes back that the day of applying is not known when that day is written", async () => {
    const { db, stored } = await open({ appliedDayUnknown: true });
    expect((await stored())?.appliedDayUnknown).toBe(true);
    const box = screen.getByLabelText("Applied on");
    fireEvent.change(box, { target: { value: "2026-09-05" } });
    fireEvent.blur(box);
    await waitFor(async () => expect((await stored())?.appliedAt).toBe("2026-09-05"));
    expect((await db.doc("applications/app_1").get()).data()).not.toHaveProperty("appliedDayUnknown");
  });

  it("says that the day of applying is not known when the box is emptied, but only on a job that still counts as applied to", async () => {
    const { db, stored } = await open({ appliedAt: "2026-09-05" });
    const write = (value: string) => {
      fireEvent.change(screen.getByLabelText("Applied on"), { target: { value } });
      fireEvent.blur(screen.getByLabelText("Applied on"));
    };
    const raw = async () => (await db.doc("applications/app_1").get()).data();
    write("");
    await waitFor(async () => expect(await stored()).toMatchObject({ statusId: "applied", appliedDayUnknown: true }));
    expect(await raw()).not.toHaveProperty("appliedAt");
    write("2026-09-06");
    await waitFor(async () => expect((await stored())?.appliedAt).toBe("2026-09-06"));
    expect(await raw()).not.toHaveProperty("appliedDayUnknown");
  });

  it.each<[string, string, object, object]>([
    ["stores no mark when the box is emptied and the move to Applied gives an exact day, which counts again", "applied", {}, { day: "2026-09-03", about: false }],
    ["stores the mark when the box is emptied on a job that went straight to Screening, whose day is only about right", "screening", { appliedDayUnknown: true }, { unknown: true }],
  ])("%s", async (_, statusId, mark, day) => {
    const { stored } = await open({ statusId, appliedAt: "2026-09-05", activity: [{ at: "2026-09-03T15:00:00.000Z", type: "status", from: "saved", to: statusId }] });
    const box = screen.getByLabelText("Applied on");
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    await waitFor(async () => expect(await stored()).not.toHaveProperty("appliedAt"));
    const { appliedDayUnknown, ...rest } = (await stored()) as Application;
    expect([appliedDayUnknown === undefined ? {} : { appliedDayUnknown }, appliedOn({ ...rest, appliedDayUnknown }, defaultSettings("America/Toronto", NOW))]).toEqual([mark, day]);
  });

  it("leaves neither a date nor the mark on a job at Saved whose box is emptied", async () => {
    const { db } = await open({ statusId: "saved", maxStageRank: 1, appliedAt: "2026-09-05" });
    const box = screen.getByLabelText("Applied on");
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    const raw = async () => (await db.doc("applications/app_1").get()).data();
    await waitFor(async () => expect(await raw()).not.toHaveProperty("appliedAt"));
    expect(await raw()).not.toHaveProperty("appliedDayUnknown");
  });

  it("leaves no mark when the box is emptied while the move to Saved is still on its way", async () => {
    const { db, stored, land } = await open({ appliedAt: "2026-09-05" }, true);
    fireEvent.change(screen.getByLabelText("Application status"), { target: { value: "saved" } });
    const box = screen.getByLabelText("Applied on");
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    expect(await stored()).toMatchObject({ statusId: "applied", appliedAt: "2026-09-05" });
    await land();
    expect(await stored()).toMatchObject({ statusId: "saved", appliedAt: "2026-09-05" });
    await land();
    const raw = (await db.doc("applications/app_1").get()).data();
    expect(raw).toMatchObject({ statusId: "saved" });
    expect(raw).not.toHaveProperty("appliedAt");
    expect(raw).not.toHaveProperty("appliedDayUnknown");
  });

  describe("what stands below the box for the day of applying", () => {
    const move = (day: string, to: string): Partial<Application> => ({ statusId: to, createdAt: "2025-11-20T15:00:00.000Z", activity: [{ at: `${day}T15:00:00.000Z`, type: "status", from: "saved", to }] });
    const below = () => screen.getByLabelText("Applied on").closest(".field")?.querySelector(".field-note")?.textContent;

    it.each<[string, Partial<Application>, string | undefined]>([
      ["the exact day of a move", move("2026-12-03", "applied"), "Counts as applied on Dec 3, from the activity."],
      ["that day also when it was marked as not known", { ...move("2026-12-03", "applied"), appliedDayUnknown: true }, "Counts as applied on Dec 3, from the activity."],
      ["a day of another year", move("2025-12-03", "applied"), "Counts as applied on Dec 3, 2025, from the activity."],
      ["a day that is about right", move("2026-12-03", "screening"), "Applied around Dec 3, from the activity."],
      ["a day at home", { statusId: "applied", createdAt: "2025-11-20T15:00:00.000Z", activity: [{ at: "2026-12-04T03:00:00.000Z", type: "status", from: "saved", to: "applied" }] }, "Counts as applied on Dec 3, from the activity."],
      ["the day of a move also when the job was added on that day", { ...move("2026-12-03", "applied"), createdAt: "2026-12-03T14:00:00.000Z" }, "Counts as applied on Dec 3, from the activity."],
      ["that day also when it is only about right", { ...move("2026-12-03", "screening"), createdAt: "2026-12-03T14:00:00.000Z" }, "Applied around Dec 3, from the activity."],
      ["the day the job was added, where it has no move", { createdAt: "2026-12-25T13:00:00.000Z" }, "Applied around Dec 25, the day this job was added."],
      ["the day the job was added, where its moves began later", { statusId: "screening", createdAt: "2026-12-20T15:00:00.000Z", activity: [{ at: "2026-12-22T15:00:00.000Z", type: "status", from: "applied", to: "screening" }] }, "Applied around Dec 20, the day this job was added."],
      ["the day of its first move, where that is before the job was added", { statusId: "screening", createdAt: "2026-12-20T15:00:00.000Z", activity: [{ at: "2026-12-15T15:00:00.000Z", type: "status", from: "applied", to: "screening" }] }, "Applied around Dec 15, from the activity."],
      ["that the day is not known", { ...move("2026-12-03", "screening"), appliedDayUnknown: true }, "Counts as applied. The day is not known."],
      ["nothing for a job that was never applied to", { statusId: "saved", maxStageRank: 1 }, undefined],
      ["nothing when the box holds the day", { ...move("2026-12-03", "applied"), appliedAt: "2026-12-05" }, undefined],
      ["a stored date that the box cannot show", { ...move("2026-12-03", "applied"), appliedAt: "12/05/2026" }, 'Stored as "12/05/2026", which this box cannot show.'],
    ])("is %s", async (_, extra, text) => {
      await openThen(extra);
      expect(below()).toBe(text);
    });

    it("goes when a date is typed and is back when the box is emptied", async () => {
      await openThen(move("2026-12-03", "applied"));
      const write = (value: string) => { fireEvent.change(screen.getByLabelText("Applied on"), { target: { value } }); fireEvent.blur(screen.getByLabelText("Applied on")); };
      write("2026-12-05");
      await waitFor(() => expect(below()).toBeUndefined());
      write("");
      await waitFor(() => expect(below()).toBe("Counts as applied on Dec 3, from the activity."));
    });

    it("gives way to a date that could not be saved", async () => {
      const { stored, land } = await openThen(move("2026-12-03", "applied"), true);
      const box = screen.getByLabelText<HTMLInputElement>("Applied on");
      fireEvent.change(box, { target: { value: "2026-12-05" } });
      fireEvent.blur(box);
      await land(false);
      expect([box.value, below(), (await stored())?.appliedAt]).toEqual(["2026-12-05", "Not saved yet.", undefined]);
    });

    it("reads today in the browser's zone when the home zone is one that does not exist", async () => {
      const { db } = await openThen(move("2026-12-03", "applied"));
      await act(() => db.doc("settings/main").set({ ...defaultSettings("KST", NOW) } as unknown as Record<string, unknown>));
      expect(below()).toBe("Counts as applied on Dec 3, from the activity.");
    });
  });

  it("logs a note and deletes after confirmation", async () => {
    const { stored } = await open();
    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
    fireEvent.change(screen.getByLabelText("New note"), { target: { value: "emailed recruiter" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(async () => expect((await stored())?.activity.at(-1)?.text).toBe("emailed recruiter"));
    fireEvent.click(screen.getByRole("button", { name: "Delete application" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(await stored()).toBeUndefined());
    expect(window.location.hash).toBe("#/applications");
  });

  it.each<[string, unknown, string[]]>([
    ["no list", undefined, []],
    ["a list with an entry that is null", [null, { type: "note", text: "Called" }], ["Called"]],
    ["a text in place of the list", "Called Noor Haddad", ["Thu, Sep 10 at 20:00 Called Noor Haddad"]],
    ["entries that are a bare text or hold no text", ["Wrote back", { at: 5, type: "note", text: { by: "Noor Haddad" } }, { type: "status", to: "applied", text: 7 }], ["→ Applied · 7", '5 {"by":"Noor Haddad"}', "Wrote back"]],
    ["entries of another shape, and some that hold nothing", [{ when: "Monday", what: "Called Noor Haddad" }, {}, { type: "note" }, { type: "status", from: "", to: null }, ""], ['{"when":"Monday","what":"Called Noor Haddad"}']],
    ["an entry that has a time but no text", [{ at: "2026-12-01T15:00:00.000Z", type: "note", what: "Called Noor Haddad" }, { at: "2026-12-02T15:00:00.000Z", type: "note" }], ["Wed, Dec 2 at 10:00", 'Tue, Dec 1 at 10:00 {"what":"Called Noor Haddad"}']],
    ["moves of which only the day is known, and a time that nobody can read", [{ at: "soon", type: "note", text: "Met" }, { at: dayAsInstant("2026-12-10"), type: "status", from: "saved", to: "applied" }, { at: dayAsInstant("2026-12-23"), type: "status", from: "applied", to: "rejected" }, { at: "2026-12-25T13:13:00.000Z", type: "note", text: "Called" }], ["today at 08:13 Called", "Wed, Dec 23 Applied → Rejected", "Thu, Dec 10 Saved → Applied", "soon Met"]],
  ])("opens the activity tab of a job with %s and shows what is there", async (_, activity, lines) => {
    await openThen({ activity: activity as never });
    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.queryAllByRole("listitem").map((line) => line.textContent?.trim())).toEqual(lines);
    expect(panel.queryAllByText(/No activity yet/)).toHaveLength(lines.length ? 0 : 1);
  });

  it.each<[string, string, unknown, string]>([
    ["late in the evening at home", "America/Toronto", "2026-12-23T04:50:22.000Z", "2026-12-22"],
    ["on a day without a time", "Pacific/Auckland", dayAsInstant("2026-12-23"), "2026-12-23"],
    ["at a time that nobody can read", "America/Toronto", "last week", "last week"],
    ["at no time that is stored", "America/Toronto", undefined, "—"],
  ])("shows of a job that was closed %s the same day on its tabs", async (_, homeTz, closedAt, day) => {
    const { db } = await openThen({ statusId: "rejected", closedAt: closedAt as string, activity: [{ at: closedAt as string, type: "status", from: "applied", to: "rejected" }] });
    await act(() => db.doc("settings/main").set(defaultSettings(homeTz, NOW) as unknown as Record<string, unknown>));
    expect(screen.getByText(/^Closed on/).textContent).toBe(`Closed on ${day}`);
    if (day.startsWith("2026")) {
      fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
      expect(screen.getByRole("listitem").textContent).toMatch(day === "2026-12-22" ? /^Tue, Dec 22 at 23:50 Applied/ : /^Wed, Dec 23 Applied/);
    }
  });

  it("keeps the job description placeholder current with the shipped AI features", async () => {
    await open();
    expect(screen.getByLabelText("Job description").getAttribute("placeholder")).toContain("Claude uses it");
  });

  it("keeps Overview field labels unique while the toolbar is visible", async () => {
    await open();
    expect(screen.getByLabelText("Country")).toBeTruthy();
    expect(screen.getByLabelText("Channel")).toBeTruthy();
    expect(screen.getByLabelText("Filter by country")).toBeTruthy();
    expect(screen.getByLabelText("Filter by status")).toBeTruthy();
  });

  it("computes a tag addition on the overview tab from the current record, not the one it rendered", async () => {
    const modifySpy = vi.spyOn(Repository.prototype, "modify");
    try {
      const { db } = await open();
      const tagsInput = screen.getByLabelText("Tags");
      fireEvent.change(tagsInput, { target: { value: "urgent" } });
      fireEvent.keyDown(tagsInput, { key: "Enter" });
      const call = modifySpy.mock.calls.find(([collection, docId]) => collection === "applications" && docId === "app_1");
      expect(call).toBeTruthy();
      expect(typeof call?.[2]).toBe("function");
      await waitFor(async () => {
        const a = (await db.doc("applications/app_1").get()).data() as unknown as Application;
        expect(a.tags).toEqual(["urgent"]);
      });
    } finally {
      modifySpy.mockRestore();
    }
  });

  it("takes no text once storage has become unavailable, on any of its tabs", async () => {
    const db = createFakeDb();
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    await db.doc("applications/app_1").set(
      buildApplication({ companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "rejected" }, "app_1", NOW) as unknown as Record<string, unknown>,
    );
    let end: (e: DbError) => void = () => {};
    const ending = {
      ...db,
      collection: (path: string) => {
        const real = db.collection(path);
        return { ...real, onSnapshot: (next: (s: QuerySnapshot) => void, error?: (e: DbError) => void) => { if (path === "contacts" && error) end = error; return real.onSnapshot(next, error); } };
      },
    } as unknown as DB;
    window.location.hash = "#/applications/app_1";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(ending) }} />);
    const dialog = await screen.findByRole("dialog");
    // As in `open`: the drawer takes the focus once.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    const panel = () => document.querySelector("[role=tabpanel]") as HTMLElement;
    const open = () => [...panel().querySelectorAll<HTMLInputElement>("input, textarea, select, .rating-dot")].filter((box) => !box.disabled && !box.readOnly).map((box) => box.labels?.[0]?.textContent ?? box.getAttribute("aria-label"));
    expect(open()).toContain("Team");
    const post = screen.getByLabelText<HTMLTextAreaElement>("Job description");
    act(() => post.focus());
    fireEvent.change(post, { target: { value: "ten minutes\u200b of typing" } });
    // Twice: the app subscribes once more before it gives up.
    act(() => { end({ code: "revoked", message: "gone" }); end({ code: "revoked", message: "gone" }); });
    expect(open()).toEqual([]);
    // The same box as before, with the cursor and what was typed still in it, to be copied.
    expect(screen.getByLabelText("Job description")).toBe(post);
    expect(document.activeElement).toBe(post);
    expect([post.value, post.disabled, post.placeholder]).toEqual(["ten minutes\u200b of typing", false, ""]);
    fireEvent.change(post, { target: { value: "something else" } });
    act(() => post.blur());
    expect(post.value).toBe("ten minutes of typing");
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    expect((await db.doc("applications/app_1").get()).data()).not.toHaveProperty("jobDescription");
    for (const tab of ["Activity", "Notes"]) {
      fireEvent.click(screen.getByText(tab, { selector: "[role=tab]" }));
      expect(panel().querySelectorAll("input, textarea")).toHaveLength(1);
      expect(open()).toEqual([]);
    }
    expect([...document.querySelectorAll(".toast")].map((toast) => toast.textContent)).toEqual(['What you typed in "Job description" was not saved: "ten minutes of typing".CopyDismiss']);
  });

  it("wires tabs to panels and moves between them with arrow keys", async () => {
    await open(); // the file's existing helper: seeds an application and opens its detail on the Overview tab
    const overview = screen.getByRole("tab", { name: "Overview" });
    const panel = screen.getByRole("tabpanel");
    expect(overview.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(overview.id);
    overview.focus();
    fireEvent.keyDown(overview, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Interviews" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Interviews" }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "End" });
    expect(screen.getByRole("tab", { name: "Notes" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("tabindex")).toBe("-1");
  });

  it("keeps the chosen tab in view where the line of tabs is moved sideways", async () => {
    // A line of 280 px with tabs of 90 px each. The ring around a tab needs 4 px beside it.
    const places = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const line = this.closest('[role="tablist"]'), n = this === line || !line ? 0 : [...line.children].indexOf(this);
      const left = this === line || !line ? 10 : 14 + 90 * n - line.scrollLeft, width = this === line ? 280 : 90;
      return { left, right: left + width, width } as DOMRect;
    });
    onTestFinished(() => places.mockRestore());
    const line = () => screen.getByRole("tablist");
    /** How far the chosen tab lies outside the line, on the left and on the right. */
    const outside = () => { const [box, one] = [line(), screen.getByRole("tab", { selected: true })].map((el) => el.getBoundingClientRect()); return [Math.max(0, box.left + 4 - one.left), Math.max(0, one.right + 4 - box.right)]; };
    const press = (name: string) => { fireEvent.click(screen.getByRole("tab", { name })); return [line().scrollLeft, outside()]; };
    await open();
    expect([line().scrollLeft, outside()]).toEqual([0, [0, 0]]);
    expect(press("Interviews")).toEqual([0, [0, 0]]); // it is in view already
    expect(press("Notes")).toEqual([178, [0, 0]]);
    expect(press("Activity")).toEqual([178, [0, 0]]);
    expect(press("Interviews")).toEqual([90, [0, 0]]);
    fireEvent.keyDown(screen.getByRole("tab", { name: "Interviews" }), { key: "End" });
    expect([line().scrollLeft, outside()]).toEqual([178, [0, 0]]);
    // Somebody moves it to see the others, and it stays there until a tab is chosen or the window changes.
    line().scrollLeft = 0;
    fireEvent.change(screen.getByLabelText("Tier"), { target: { value: "A" } });
    await waitFor(() => expect(document.querySelector(".save-indicator")!.textContent).toBe("Saved")); // the record is drawn again
    expect(line().scrollLeft).toBe(0);
    fireEvent(window, new Event("resize"));
    expect([line().scrollLeft, outside()]).toEqual([178, [0, 0]]);
    // The way back opens the record at the tab that was chosen there.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("tablist")).toBeNull());
    act(() => window.history.back());
    await screen.findByRole("tablist");
    expect([screen.getByRole("tab", { selected: true }).textContent, line().scrollLeft, outside()]).toEqual(["Notes", 178, [0, 0]]);
  });

  it("shows the save indicator after logging a note", async () => {
    await open();
    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
    fireEvent.change(screen.getByLabelText("New note"), { target: { value: "Emailed recruiter" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await within(screen.getByRole("tabpanel")).findByText("Saved")).toBeTruthy();
  });
});

describe("OverviewTab compensation patch", () => {
  it("computes the comp patch from the current record, not the one it rendered", async () => {
    const app = buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW);
    app.comp = { currency: "CAD", period: "year", note: "rendered note" };
    const settings = defaultSettings("America/Toronto", NOW);
    const store = createStore({
      ready: true,
      readOnly: false,
      settings,
      profile: null,
      applications: { [app.id]: app },
      companies: {},
      contacts: {},
      assets: {},
      answers: {},
      interviews: {},
      prep: {},
    });
    const repo = new Repository(null, store);
    const patch = vi.fn<(p: AppPatch) => Promise<boolean>>().mockResolvedValue(true);

    render(
      <AppContext.Provider value={{ store, repo, caps: absentCapabilities() }}>
        <ToastProvider>
          <OverviewTab app={app} patch={patch} />
        </ToastProvider>
      </AppContext.Provider>,
    );
    await act(async () => {});
    const min = screen.getByLabelText("Min");
    fireEvent.change(min, { target: { value: "100000" } });
    fireEvent.blur(min);

    expect(patch).toHaveBeenCalledTimes(1);
    const arg = patch.mock.calls[0][0];
    expect(typeof arg).toBe("function");

    // A sibling write landed between render and this commit: `cur.comp` now differs from the
    // `app.comp` this tab rendered. The patch must be built from `cur`, not from that stale render.
    const cur: Application = { ...app, comp: { currency: "USD", period: "month", note: "current note" } };
    const result = (arg as (c: Application) => Partial<Application>)(cur);
    expect(result.comp).toMatchObject({ currency: "USD", period: "month", note: "current note", min: 100000 });
  });
});
