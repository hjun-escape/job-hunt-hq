import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { absentCapabilities, type Capabilities } from "../../src/capabilities/types";
import { buildBackup } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { Repository } from "../../src/store/repository";
import type { Settings } from "../../src/domain/types";
import { heldDb } from "../store/gatedDb";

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

describe("SettingsPage", () => {
  it("saves a cadence change on blur", async () => {
    const db = await open("#/settings");
    const input = screen.getByLabelText("Follow-up cadence (days)");
    fireEvent.change(input, { target: { value: "10" } });
    fireEvent.blur(input);
    await waitFor(async () => expect((await db.doc("settings/main").get()).data()?.followUpCadenceDays).toBe(10), { timeout: 3000 });
  });

  it("adds an exchange rate", async () => {
    const db = await open("#/settings");
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "usd" } });
    fireEvent.change(screen.getByLabelText("Rate"), { target: { value: "1.36" } });
    fireEvent.click(screen.getByRole("button", { name: "Add rate" }));
    await waitFor(async () => expect(((await db.doc("settings/main").get()).data() as unknown as Settings).fxRates.USD).toBe(1.36));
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
    await screen.findByRole("heading", { name: "Backup and restore" });
    expect(screen.queryByRole("button", { name: "Download backup (JSON)" })).toBeNull();
    expect(screen.getByText(/Downloads are not available in this view/)).toBeTruthy();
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
    async function show() {
      const db = createFakeDb();
      const settings = defaultSettings("America/Toronto", NOW);
      const write = (s: Settings) => db.doc("settings/main").set(s as unknown as Record<string, unknown>);
      await write(settings);
      await db.doc("profile/main").set(defaultProfile(NOW) as unknown as Record<string, unknown>);
      const slow = heldDb(db);
      window.location.hash = "#/settings";
      render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(slow.db) }} />);
      await screen.findByRole("heading", { name: "Settings" });
      const lists = async () => ((await db.doc("settings/main").get()).data() as unknown as Settings).pickLists;
      const status = async (id: string) => (await lists()).statuses.find((s) => s.id === id);
      return { slow, settings, write, lists, status };
    }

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
