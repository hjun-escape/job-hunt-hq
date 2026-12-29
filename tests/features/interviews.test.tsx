import { afterEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { makeZoned } from "../../src/domain/dates";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { formatSlot } from "../../src/domain/interviews";
import { Repository } from "../../src/store/repository";
import type { Interview } from "../../src/domain/types";

const NOW = "2026-09-11T00:00:00.000Z";
type Db = ReturnType<typeof createFakeDb>;
const put = (db: Db, path: string, doc: object) => db.doc(path).set(doc as unknown as Record<string, unknown>);

async function open(hash: string, seed?: (db: Db) => Promise<void>) {
  const db = createFakeDb();
  await put(db, "settings/main", defaultSettings("America/Toronto", NOW));
  await put(db, "companies/co_1", buildCompany({ name: "Shopify" }, "co_1", NOW));
  await put(db, "applications/app_1", buildApplication({ companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "interviewing", maxStageRank: 6 }, "app_1", NOW));
  if (seed) await seed(db);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
  await screen.findByRole("heading", { name: "Interviews" });
  return db;
}

describe("Interviews", () => {
  it("adds a round for an application from the toolbar", async () => {
    const db = await open("#/interviews");
    fireEvent.change(screen.getByLabelText("New round application"), { target: { value: "app_1" } });
    fireEvent.change(screen.getByLabelText("New round type"), { target: { value: "system-design" } });
    fireEvent.click(screen.getByRole("button", { name: "Add round" }));
    await screen.findByRole("dialog");
    await waitFor(async () => expect((await db.collection("interviews").get()).size).toBe(1));
    const iv = (await db.collection("interviews").get()).docs[0].data() as unknown as Interview;
    expect(iv).toMatchObject({ applicationId: "app_1", roundTypeId: "system-design", outcome: "pending" });
    expect(window.location.hash).toMatch(/^#\/interviews\/iv_/);
  });

  it("schedules in Seoul time, picks interviewers, and manages the checklist", async () => {
    const db = await open("#/interviews/iv_1", async (d) => {
      await put(d, "contacts/ct_1", buildContact({ name: "Dana Kim", relationshipId: "interviewer", companyId: "co_1" }, "ct_1", NOW));
      await put(d, "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW));
    });
    await screen.findByRole("dialog");
    const stored = async () => (await db.doc("interviews/iv_1").get()).data() as unknown as Interview;
    fireEvent.change(screen.getByLabelText("Scheduled timezone"), { target: { value: "Asia/Seoul" } });
    fireEvent.change(screen.getByLabelText("Scheduled date and time"), { target: { value: "2026-10-01T14:00" } });
    await waitFor(async () => expect((await stored()).scheduledAt).toEqual({ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" }));
    fireEvent.click(screen.getByRole("button", { name: "Dana Kim" }));
    await waitFor(async () => expect((await stored()).interviewerContactIds).toEqual(["ct_1"]));
    fireEvent.change(screen.getByLabelText("New checklist item"), { target: { value: "Review consistent hashing" } });
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    await waitFor(async () => expect((await stored()).prepChecklist.map((c) => c.text)).toEqual(["Review consistent hashing"]));
    fireEvent.click(screen.getByLabelText("Review consistent hashing"));
    await waitFor(async () => expect((await stored()).prepChecklist[0].done).toBe(true));
    fireEvent.change(screen.getByLabelText("Outcome"), { target: { value: "passed" } });
    await waitFor(async () => expect((await stored()).outcome).toBe("passed"));
  });

  it("shows rounds under their week bucket and deletes after confirmation", async () => {
    const db = await open("#/interviews", async (d) => {
      await put(d, "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW));
    });
    expect(await screen.findByRole("heading", { name: "Not scheduled" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Coding interview/ }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Delete round" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await db.doc("interviews/iv_1").get()).exists).toBe(false));
  });

  it("defaults the new round's type to the first non-archived entry", async () => {
    const s = defaultSettings("America/Toronto", NOW);
    s.pickLists.roundTypes = s.pickLists.roundTypes.map((r, i) => (i === 0 ? { ...r, archived: true } : r));
    const db = await open("#/interviews", async (d) => { await put(d, "settings/main", s); });
    fireEvent.change(screen.getByLabelText("New round application"), { target: { value: "app_1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add round" }));
    await screen.findByRole("dialog");
    await waitFor(async () => expect((await db.collection("interviews").get()).size).toBe(1));
    const openTypes = s.pickLists.roundTypes.filter((r) => !r.archived);
    const added = (await db.collection("interviews").get()).docs[0].data() as unknown as Interview;
    expect(added.roundTypeId).toBe(openTypes[0].id);
  });

  it("puts a round that has a day and no time behind the times of that day, in all rounds and on the tab of its application", async () => {
    await open("#/interviews", async (d) => {
      const tz = "America/Toronto";
      // One type for each round, by which it is found again. Those with a time are 20:00 on Dec 24, 09:00 and 20:00 on Dec 25,
      // and 00:30 on Dec 26. The zone of the one without a time does not exist, so its day is the one at home.
      for (const [roundTypeId, scheduledAt] of Object.entries({
        final: { at: "2026-12-25", tz: "KST" }, coding: { at: "2026-12-25T01:00:00.000Z", tz }, "system-design": { at: "2026-12-25T14:00:00.000Z", tz }, onsite: { at: "2026-12-26T01:00:00.000Z", tz }, oa: { at: "2026-12-26T05:30:00.000Z", tz },
        behavioral: { at: "12/01/2026", tz }, "hiring-manager": "2026-12-25", "recruiter-screen": undefined,
      })) await put(d, `interviews/${roundTypeId}`, buildInterview({ applicationId: "app_1", roundTypeId, scheduledAt } as never, roundTypeId, NOW));
    });
    const when = screen.getByRole("columnheader", { name: /When/ });
    const rows = () => [...when.closest("table")!.querySelectorAll("tbody tr")].map((row) => row.querySelector("td")?.textContent);
    const day = "2026-12-25 (Fri)", eve = "2026-12-24 (Thu) 20:00 EST", morning = `${day} 09:00 EST`, evening = `${day} 20:00 EST`, after = "2026-12-26 (Sat) 00:30 EST";
    // What nobody can read stands where its text does, also a day without a zone.
    expect([when.getAttribute("aria-sort"), rows()]).toEqual(["ascending", ["12/01/2026", "2026-12-25", eve, morning, evening, day, after, "Not scheduled"]]);
    fireEvent.click(within(when).getByRole("button"));
    expect([when.getAttribute("aria-sort"), rows()]).toEqual(["descending", [after, day, evening, morning, eve, "2026-12-25", "12/01/2026", "Not scheduled"]]);
    window.location.hash = "#/applications/app_1";
    fireEvent.click(await screen.findByRole("tab", { name: "Interviews" }));
    const links = await screen.findAllByRole("link", { name: "Open round" });
    expect(links.map((a) => a.getAttribute("href")?.split("/")[2])).toEqual(["coding", "system-design", "onsite", "final", "oa", "behavioral", "hiring-manager", "recruiter-screen"]);
  });

  it("orders rounds by the moment in the column When and on the tab of their application, however it is written", async () => {
    const tz = "America/Toronto";
    // The same moment twice, 19:00 on Dec 25 in Toronto, then that day without a time.
    const written = { day: { at: "2026-12-25", tz }, seoul: { at: "2026-12-26T09:00:00+09:00", tz: "Asia/Seoul" }, utc: { at: "2026-12-26T00:00:00.000Z", tz } };
    await open("#/interviews", async (d) => {
      for (const [id, scheduledAt] of Object.entries(written)) await put(d, `interviews/${id}`, buildInterview({ applicationId: "app_1", roundTypeId: { day: "final", seoul: "coding", utc: "onsite" }[id]!, scheduledAt }, id, NOW));
    });
    const when = screen.getByRole("columnheader", { name: /When/ });
    const rows = () => [...when.closest("table")!.querySelectorAll("tbody tr")].map((row) => row.querySelectorAll("td")[2].textContent);
    expect(rows()).toEqual(["Coding interview", "Onsite loop", "Final"]);
    fireEvent.click(within(when).getByRole("button"));
    expect(rows()).toEqual(["Final", "Coding interview", "Onsite loop"]);
    window.location.hash = "#/applications/app_1";
    fireEvent.click(await screen.findByRole("tab", { name: "Interviews" }));
    expect((await screen.findAllByRole("link", { name: "Open round" })).map((a) => a.getAttribute("href")?.split("/")[2])).toEqual(["seoul", "utc", "day"]);
  });

  describe("a round that has a day and no time", () => {
    afterEach(() => { vi.useRealTimers(); });
    const tz = "America/Toronto", DAY = "2026-12-25 (Fri)";
    const settle = () => act(() => new Promise((done) => { setTimeout(done, 0); }));
    const boxes = () => [screen.getByLabelText("Scheduled date and time"), screen.getByLabelText("Scheduled timezone")] as [HTMLInputElement, HTMLSelectElement];
    /** The heading that the round stands under, and what it says there. */
    const slot = () => { const when = document.querySelector(".slot-when"); return [when?.closest(".section")?.querySelector("h2")?.textContent, when?.textContent]; };
    async function show(scheduledAt: object = { at: "2026-12-25", tz }) {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime("2026-12-25T14:00:00.000Z"); // 09:00 on that day
      const db = await open("#/interviews/iv_1", async (d) => { await put(d, "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt } as never, "iv_1", NOW)); });
      await screen.findByRole("dialog");
      return { db, stored: async () => (await db.doc("interviews/iv_1").get()).data() as unknown as Interview };
    }

    it("is not changed by being opened, tabbed through and left", async () => {
      const { stored } = await show();
      const before = await stored();
      const [box, zone] = boxes();
      expect([box.value, zone.value, box.closest(".field")?.querySelector(".field-hint")?.textContent]).toEqual(["", tz, `${DAY}, no time given`]);
      for (const one of [box, zone]) { act(() => one.focus()); act(() => one.blur()); }
      window.location.hash = "#/interviews";
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await settle();
      expect(await stored()).toEqual(before);
      expect(before.updatedAt).toBe(NOW);
    });

    it("stays under its day and without a time in another zone, until somebody types one or clears it", async () => {
      const { stored } = await show();
      expect(slot()).toEqual(["Today", DAY]);
      fireEvent.change(boxes()[1], { target: { value: "America/Vancouver" } });
      await waitFor(async () => expect((await stored()).scheduledAt).toEqual({ at: "2026-12-25", tz: "America/Vancouver" }));
      expect([slot(), boxes()[0].value]).toEqual([["Today", DAY], ""]);
      fireEvent.change(boxes()[0], { target: { value: "2026-12-25T10:00" } });
      const scheduledAt = makeZoned("2026-12-25T10:00", "America/Vancouver");
      await waitFor(async () => expect((await stored()).scheduledAt).toEqual(scheduledAt));
      expect(slot()).toEqual(["Today", formatSlot(scheduledAt, tz)]);
    });

    it.each(["2026-12-25T00:00:00", "2026-12-25T05:00:00Z"])("is that also where it is only marked so, and loses the mark with a zone that is picked: %s", async (at) => {
      const { stored } = await show({ at, tz, dateOnly: true });
      const [box] = boxes();
      expect([slot(), box.value, box.closest(".field")?.querySelector(".field-hint")?.textContent]).toEqual([["Today", DAY], "", `${DAY}, no time given`]);
      fireEvent.change(boxes()[1], { target: { value: "America/Vancouver" } });
      await waitFor(async () => expect((await stored()).scheduledAt).toEqual({ at: "2026-12-25", tz: "America/Vancouver" }));
      expect([slot(), boxes()[0].value]).toEqual([["Today", DAY], ""]);
    });

    it("loses its day with Clear", async () => {
      const { stored } = await show();
      fireEvent.click(screen.getByRole("button", { name: "Clear" }));
      await waitFor(async () => expect((await stored()).scheduledAt).toBeUndefined());
      expect(slot()).toEqual(["Not scheduled", "Not scheduled"]);
    });
  });

  it("computes a checklist addition from the current record, not the one it rendered", async () => {
    const modifySpy = vi.spyOn(Repository.prototype, "modify");
    try {
      const db = await open("#/interviews/iv_1", async (d) => {
        await put(d, "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW));
      });
      await screen.findByRole("dialog");
      fireEvent.change(screen.getByLabelText("New checklist item"), { target: { value: "Review consistent hashing" } });
      fireEvent.click(screen.getByRole("button", { name: "Add item" }));
      const call = modifySpy.mock.calls.find(([collection, docId]) => collection === "interviews" && docId === "iv_1");
      expect(call).toBeTruthy();
      expect(typeof call?.[2]).toBe("function");
      await waitFor(async () => {
        const iv = (await db.doc("interviews/iv_1").get()).data() as unknown as Interview;
        expect(iv.prepChecklist.map((c) => c.text)).toEqual(["Review consistent hashing"]);
      });
    } finally {
      modifySpy.mockRestore();
    }
  });
});
