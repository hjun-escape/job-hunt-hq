import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { absentCapabilities, type Capabilities } from "../../src/capabilities/types";
import { buildBackup } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact } from "../../src/domain/factories";
import { Repository } from "../../src/store/repository";
import type { Settings } from "../../src/domain/types";
import { deafDb } from "../store/deafDb";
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
      const stored = async () => (await db.doc("settings/main").get()).data() as unknown as Settings;
      const lists = async () => (await stored()).pickLists;
      const status = async (id: string) => (await lists()).statuses.find((s) => s.id === id);
      return { db, slow, settings, write, stored, lists, status };
    }
    const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: "button" }));
    const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);
    const showing = () => screen.getByLabelText<HTMLSelectElement>("List").value;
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
      press("Add");
      list("countries");
      await act(() => slow.release(false));
      expect([showing(), box("New entry").value]).toEqual(["statuses", "Take-home"]);
      press("Add");
      expect(showing()).toBe("statuses");
      await act(slow.release);
      const labels = async () => { const { statuses, countries } = await lists(); return [statuses, countries].map((its) => its.some((e) => e.label === "Take-home")); };
      expect(await labels()).toEqual([true, false]);
      expect([showing(), box("New entry").value]).toEqual(["statuses", ""]);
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

    it("says that a label was not saved when its entry has been removed elsewhere", async () => {
      const { slow, settings, write, status } = await show();
      type("Label ghosted", "Never answered");
      const statuses = settings.pickLists.statuses.filter((s) => s.id !== "ghosted");
      await act(() => write({ ...settings, pickLists: { ...settings.pickLists, statuses } }));
      await act(slow.release);
      expect(toasts()).toEqual(['"Never answered" was not saved: its entry has been removed from the list.']);
      expect(document.body.textContent).not.toContain("Saved");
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

  describe("while the page shows only the old copy of the browser", () => {
    const FAIR = { id: "job-fair", label: "Job fair" }, PATH = "settings/main";
    async function late() {
      const db = createFakeDb(), page = deafDb(db, [PATH]), settings = defaultSettings("America/Toronto", NOW);
      page.copy(PATH, settings);
      await db.doc(PATH).set({ ...settings, pickLists: { ...settings.pickLists, channels: [...settings.pickLists.channels, FAIR] } } as unknown as Record<string, unknown>);
      window.location.hash = "#/settings";
      render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(page.db) }} />);
      await screen.findByRole("heading", { name: "Settings" });
      return { page, stored: () => db._dump()[PATH] as unknown as Settings };
    }

    it("a change keeps an entry that another window has added, and says so when the settings cannot be read, with the text back in its box", async () => {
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

    it("so does a change of a list", async () => {
      const { stored } = await late();
      const box = screen.getByLabelText<HTMLInputElement>("Label saved");
      await act(async () => { fireEvent.change(box, { target: { value: "Interested" } }); fireEvent.blur(box); });
      await waitFor(() => expect([stored().pickLists.statuses.find(({ id }) => id === "saved")?.label, stored().pickLists.channels.at(-1)]).toEqual(["Interested", FAIR]));
      expect(box.value).toBe("Interested");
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
  });
});
