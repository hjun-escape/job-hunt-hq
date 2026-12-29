import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { browserTimeZone, defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { MIGRATIONS } from "../../src/domain/migrate";
import type { Profile, Settings } from "../../src/domain/types";
import { createStore, type Store } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { READ_LIMIT_MS, Repository, RepoError, stripUndefined } from "../../src/store/repository";
import { rowKeys, withKeys } from "../../src/store/rowKeys";
import { deafDb, OWN_WRITES, type OwnWrites } from "./deafDb";
import { gatedDb } from "./gatedDb";
import { watchedDb } from "./watchedDb";

const NOW = "2026-09-11T00:00:00.000Z";

async function boot() {
  const db = createFakeDb();
  const store = createStore();
  const h = startSync(db, store, { homeTz: "UTC", now: () => NOW });
  await h.ready;
  return { db, store, repo: new Repository(db, store, () => NOW), h };
}

describe("stripUndefined", () => {
  it("drops undefined keys recursively", () => {
    expect(stripUndefined({ a: 1, b: undefined, c: { d: undefined, e: "x" } })).toEqual({ a: 1, c: { e: "x" } });
  });
});

describe("Repository", () => {
  it("createCompany writes a document the store mirrors", async () => {
    const { repo, store } = await boot();
    const co = await repo.createCompany({ name: "Shopify" });
    expect(co.id).toMatch(/^co_/);
    expect(store.getState().companies[co.id]?.name).toBe("Shopify");
  });

  it("createApplication takes maxStageRank from its status", async () => {
    const { repo } = await boot();
    const app = await repo.createApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied" });
    expect(app.maxStageRank).toBe(3);
    expect(app.createdAt).toBe(NOW);
  });

  it("createApplication ignores a caller-supplied maxStageRank", async () => {
    const { repo } = await boot();
    const app = await repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 9 });
    expect(app.maxStageRank).toBe(3);
  });

  it("does not take the rank of a lost stage, neither for a new application nor for one that is moved there", async () => {
    const { repo } = await boot();
    await repo.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, statuses: [...cur.pickLists.statuses, { id: "not-a-fit", label: "Not a fit", group: "lost", stageRank: 10 }] } }));
    const input = { companyId: "co_1", title: "x", countryId: "CA", channelId: "company-site" };
    const added = await repo.createApplication({ ...input, statusId: "not-a-fit" });
    const moved = await repo.changeStatus((await repo.createApplication({ ...input, statusId: "saved" })).id, "not-a-fit");
    expect([added.maxStageRank, moved.maxStageRank]).toEqual([0, 1]);
  });

  it("createApplication rejects an unknown status", async () => {
    const { repo } = await boot();
    await expect(repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "nope" })).rejects.toBeInstanceOf(RepoError);
  });

  it("update merges a patch, stamps updatedAt, and clears keys set to undefined", async () => {
    const { repo, db } = await boot();
    const app = await repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved", city: "Toronto" });
    await repo.update("applications", app.id, { city: undefined, title: "New title" });
    const stored = (await db.doc(`applications/${app.id}`).get()).data();
    expect(stored).not.toHaveProperty("city");
    expect(stored?.title).toBe("New title");
    expect(stored?.updatedAt).toBe(NOW);
  });

  it("update of a missing record throws not_found", async () => {
    const { repo } = await boot();
    await expect(repo.update("companies", "co_missing", { name: "x" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("changeStatus appends activity, closes and reopens", async () => {
    const { repo, store } = await boot();
    const app = await repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied" });
    await repo.changeStatus(app.id, "interviewing", "phone screen booked");
    let cur = store.getState().applications[app.id];
    expect(cur.statusId).toBe("interviewing");
    expect(cur.maxStageRank).toBe(6);
    expect(cur.activity.at(-1)).toMatchObject({ type: "status", from: "applied", to: "interviewing", text: "phone screen booked" });
    await repo.changeStatus(app.id, "rejected");
    cur = store.getState().applications[app.id];
    expect(cur.closedAt).toBe(NOW);
    await repo.changeStatus(app.id, "applied");
    cur = store.getState().applications[app.id];
    expect(cur.closedAt).toBeUndefined();
    expect(cur.activity).toHaveLength(3);
  });

  it("logActivity appends a note", async () => {
    const { repo, store } = await boot();
    const app = await repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved" });
    await repo.logActivity(app.id, { type: "note", text: "emailed recruiter" });
    expect(store.getState().applications[app.id].activity).toEqual([{ at: NOW, type: "note", text: "emailed recruiter" }]);
  });

  it("remove deletes the record", async () => {
    const { repo, store } = await boot();
    const co = await repo.createCompany({ name: "Gone" });
    await repo.remove("companies", co.id);
    expect(store.getState().companies[co.id]).toBeUndefined();
  });

  it("saveSettings and saveProfile replace the singletons", async () => {
    const { repo, store } = await boot();
    await repo.saveSettings({ ...store.getState().settings!, displayCurrency: "KRW" });
    expect(store.getState().settings?.displayCurrency).toBe("KRW");
    await repo.saveProfile({ ...store.getState().profile!, name: "Ada" });
    expect(store.getState().profile?.name).toBe("Ada");
  });

  it("saveProfile echoes into the store so a follow-up save built from the store keeps the first change", async () => {
    const { db, store } = await boot();
    const base = store.getState().profile!;
    // Like the real platform, the write confirms before the subscription echoes it back: gate the
    // real write behind flush() instead of a fake wall-clock delay to reproduce that lag.
    const { db: slow, flush } = gatedDb(db);
    const slowRepo = new Repository(slow, store, () => NOW);
    await slowRepo.saveProfile({ ...base, name: "Ada" });
    await slowRepo.saveProfile({ ...store.getState().profile!, email: "me@example.com" });
    await flush();
    expect(store.getState().profile).toMatchObject({ name: "Ada", email: "me@example.com" });
    expect((await db.doc("profile/main").get()).data()).toMatchObject({ name: "Ada", email: "me@example.com" });
  });

  it("saveSettings echoes into the store so a follow-up save built from the store keeps the first change", async () => {
    const { db, store } = await boot();
    const base = store.getState().settings!;
    const { db: slow, flush } = gatedDb(db);
    const slowRepo = new Repository(slow, store, () => NOW);
    await slowRepo.saveSettings({ ...base, displayCurrency: "KRW" });
    await slowRepo.saveSettings({ ...store.getState().settings!, followUpCadenceDays: 14 });
    await flush();
    expect(store.getState().settings).toMatchObject({ displayCurrency: "KRW", followUpCadenceDays: 14 });
    expect((await db.doc("settings/main").get()).data()).toMatchObject({ displayCurrency: "KRW", followUpCadenceDays: 14 });
  });

  it("a read-only repository rejects writes with code read_only", async () => {
    const repo = new Repository(null, createStore());
    expect(repo.readOnly).toBe(true);
    await expect(repo.createCompany({ name: "x" })).rejects.toMatchObject({ code: "read_only" });
  });

  it("retries once on a transient unavailable error", async () => {
    const db = createFakeDb();
    let calls = 0;
    const flaky = {
      ...db,
      doc: (path: string) => {
        const real = db.doc(path);
        return { ...real, set: async (body: Record<string, unknown>) => { calls++; if (calls === 1) throw { code: "unavailable", message: "blip" }; return real.set(body); } };
      },
    } as unknown as DB;
    const store = createStore();
    const repo = new Repository(flaky, store, () => NOW);
    await repo.create("companies", buildCompany({ name: "Retry" }, "co_r", NOW));
    expect(calls).toBe(2);
    expect((await db.doc("companies/co_r").get()).exists).toBe(true);
  });

  it("wraps a permanent error in RepoError with user text", async () => {
    const db = createFakeDb();
    const full = { ...db, doc: (path: string) => ({ ...db.doc(path), set: async () => { throw { code: "quota_exceeded", message: "cap" }; } }) } as unknown as DB;
    const repo = new Repository(full, createStore(), () => NOW);
    await expect(repo.create("companies", buildCompany({ name: "x" }, "co_x", NOW))).rejects.toMatchObject({ code: "quota_exceeded", message: expect.stringMatching(/full/i) });
  });

  it("serializes concurrent updates to the same document so a slow echo can't drop the first write", async () => {
    const { repo, db, store } = await boot();
    const app = await repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved" });

    // The real platform confirms a write before its own subscription echoes it back into the
    // store -- unlike the fake, which notifies synchronously inside `set`. Gate the real write
    // behind flush() to reproduce that lag deterministically.
    const { db: slow, flush } = gatedDb(db);
    const slowRepo = new Repository(slow, store, () => NOW);

    const p1 = slowRepo.update("applications", app.id, { city: "A" });
    const p2 = slowRepo.update("applications", app.id, { team: "B" });
    await Promise.all([p1, p2]);
    await flush();

    const stored = (await db.doc(`applications/${app.id}`).get()).data();
    expect(stored?.city).toBe("A");
    expect(stored?.team).toBe("B");
  });

  it("creates the five record types with prefixed ids and factory defaults", async () => {
    const { repo, store } = await boot();
    const contact = await repo.createContact({ name: "Dana", relationshipId: "recruiter" });
    const asset = await repo.createAsset({ kindId: "resume", name: "Backend resume" });
    const answer = await repo.createAnswer({ kindId: "answer", title: "Why us" });
    const app = await repo.createApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved" });
    const interview = await repo.createInterview({ applicationId: app.id, roundTypeId: "coding" });
    const prep = await repo.createPrep({ kindId: "coding", title: "Two Sum" });
    expect(contact.id).toMatch(/^ct_/); expect(contact.notes).toBe("");
    expect(asset.id).toMatch(/^as_/); expect(asset.version).toBe("v1");
    expect(answer.id).toMatch(/^an_/); expect(answer.language).toBe("en");
    expect(interview.id).toMatch(/^iv_/); expect(interview.outcome).toBe("pending");
    expect(prep.id).toMatch(/^pr_/); expect(prep.attempts).toBe(0);
    const s = store.getState();
    expect(s.contacts[contact.id] && s.assets[asset.id] && s.answers[answer.id] && s.interviews[interview.id] && s.prep[prep.id]).toBeTruthy();
  });

  it("createInterview rejects an unknown application", async () => {
    const { repo } = await boot();
    await expect(repo.createInterview({ applicationId: "app_missing", roundTypeId: "coding" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("readOnly reflects a store that was marked read-only after a terminal error", async () => {
    const { repo, store } = await boot();
    expect(repo.readOnly).toBe(false);
    store.setState({ readOnly: true });
    expect(repo.readOnly).toBe(true);
  });

  it("modify reads the document at write time so un-awaited nested patches both land", async () => {
    const { repo, store } = await boot();
    const c = await repo.createContact({ name: "Prof", relationshipId: "reference" });
    const p1 = repo.modify("contacts", c.id, (cur) => ({ reference: { ...(cur.reference ?? { usedInApplicationIds: [] }), consentAt: "2026-09-01" } }));
    const p2 = repo.modify("contacts", c.id, (cur) => ({ reference: { ...(cur.reference ?? { usedInApplicationIds: [] }), usedInApplicationIds: ["app_1"] } }));
    await Promise.all([p1, p2]);
    expect(store.getState().contacts[c.id].reference).toEqual({ consentAt: "2026-09-01", usedInApplicationIds: ["app_1"] });
  });

  it("modifyProfile reads the singleton at write time so two un-awaited saves both land", async () => {
    const { db, store } = await boot();
    const base = store.getState().profile!;
    // Same lag as the saveProfile echo test above: gate the real write behind flush() so the
    // document only reflects it once we let it through.
    const { db: slow, flush } = gatedDb(db);
    const slowRepo = new Repository(slow, store, () => NOW);
    const p1 = slowRepo.modifyProfile(() => ({ name: "Ada" }));
    const p2 = slowRepo.modifyProfile(() => ({ email: "me@example.com" }));
    await Promise.all([p1, p2]);
    await flush();
    expect(store.getState().profile).toMatchObject({ name: "Ada", email: "me@example.com" });
    expect((await db.doc("profile/main").get()).data()).toMatchObject({ name: "Ada", email: "me@example.com" });
    expect(base.name).not.toBe("Ada");
  });

  it("modifySettings reads the singleton at write time so two un-awaited saves both land", async () => {
    const { db, store } = await boot();
    const base = store.getState().settings!;
    const { db: slow, flush } = gatedDb(db);
    const slowRepo = new Repository(slow, store, () => NOW);
    const p1 = slowRepo.modifySettings(() => ({ displayCurrency: "KRW" }));
    const p2 = slowRepo.modifySettings(() => ({ followUpCadenceDays: 14 }));
    await Promise.all([p1, p2]);
    await flush();
    expect(store.getState().settings).toMatchObject({ displayCurrency: "KRW", followUpCadenceDays: 14 });
    expect((await db.doc("settings/main").get()).data()).toMatchObject({ displayCurrency: "KRW", followUpCadenceDays: 14 });
    expect(base.displayCurrency).not.toBe("KRW");
  });

  it("modifyProfile reports not_ready, like every other profile/settings read, while the profile is not loaded yet", async () => {
    const db = createFakeDb();
    const store = createStore(); // profile/settings default to null before sync ever runs
    const repo = new Repository(db, store, () => NOW);
    await expect(repo.modifyProfile(() => ({ name: "x" }))).rejects.toMatchObject({ code: "not_ready" });
  });

  it("modifySettings reports not_ready, like requireSettings, while settings are not loaded yet", async () => {
    const db = createFakeDb();
    const store = createStore();
    const repo = new Repository(db, store, () => NOW);
    await expect(repo.modifySettings(() => ({ displayCurrency: "KRW" }))).rejects.toMatchObject({ code: "not_ready" });
  });

  it("remove is serialized on the document path and echoes the deletion into the store", async () => {
    const { repo, db, store } = await boot();
    const co = await repo.createCompany({ name: "Gone soon" });
    const { db: slow, flush } = gatedDb(db);
    const slowRepo = new Repository(slow, store, () => NOW);
    await slowRepo.remove("companies", co.id);
    expect(store.getState().companies[co.id]).toBeUndefined();
    await expect(slowRepo.update("companies", co.id, { name: "x" })).rejects.toMatchObject({ code: "not_found" });
    await flush();
    expect((await db.doc(`companies/${co.id}`).get()).exists).toBe(false);
  });

  it("says in the store what it is about to save or to delete, and then how that went, before the page shows it", async () => {
    const { db, store, repo } = await boot();
    const said: unknown[] = [];
    store.onWrite(({ list, id, ...write }) => said.push([list, id, write, store.getState().companies[id]?.name]));
    const co = buildCompany({ name: "Fernway" }, "co_1", NOW);
    await repo.create("companies", co);
    await repo.update("companies", "co_1", { name: "Fernway Books" });
    const refused = async () => { throw { code: "quota_exceeded", message: "" }; };
    const full = new Repository({ ...db, doc: (path: string) => ({ ...db.doc(path), set: refused, delete: refused }) } as unknown as DB, store, () => NOW);
    await expect(full.update("companies", "co_1", { name: "Fernway Press" })).rejects.toMatchObject({ code: "quota_exceeded" });
    await expect(full.remove("companies", "co_1")).rejects.toMatchObject({ code: "quota_exceeded" });
    await repo.remove("companies", "co_1");
    const books = { ...co, name: "Fernway Books" }, press = { ...co, name: "Fernway Press" };
    // The storage shows what it takes before it answers.
    expect(said).toEqual([
      ["companies", "co_1", { step: "saving", body: co }, undefined],
      ["companies", "co_1", { step: "saved", body: co }, "Fernway"],
      ["companies", "co_1", { step: "saving", body: books }, "Fernway"],
      ["companies", "co_1", { step: "saved", body: books, read: [co] }, "Fernway Books"],
      ["companies", "co_1", { step: "saving", body: press }, "Fernway Books"],
      ["companies", "co_1", { step: "refused", body: press }, "Fernway Books"],
      ["companies", "co_1", { step: "deleting" }, "Fernway Books"],
      ["companies", "co_1", { step: "kept" }, "Fernway Books"],
      ["companies", "co_1", { step: "deleting" }, "Fernway Books"],
      ["companies", "co_1", { step: "deleted" }, undefined],
    ]);
  });

  it("remembers which records the page saw go: from the start of a deletion, or once a change found them missing, and until they are kept or saved again", async () => {
    const { db, store, repo } = await boot();
    const ends: ((ok: boolean) => void)[] = [];
    const slow = new Repository({ ...db, doc: (path: string) => {
      const ref = db.doc(path);
      return { ...ref, delete: async () => { if (!(await new Promise<boolean>((end) => { ends.push(end); }))) throw { code: "quota_exceeded", message: "" }; await ref.delete(); } };
    } } as unknown as DB, store, () => NOW);
    const gone = () => { const { companies, ...rest } = store.getState().gone; return [[...companies], Object.values(rest).reduce((n, ids) => n + ids.size, 0)]; };
    const co = buildCompany({ name: "Fernway" }, "co_1", NOW), before = store.getState().gone;
    await repo.create("companies", co);
    // Nothing was gone, so nothing is told.
    expect([gone(), store.getState().gone === before]).toEqual([[[], 0], true]);
    const refused = slow.remove("companies", "co_1").catch((e: RepoError) => e.code);
    await vi.waitFor(() => expect(ends).toHaveLength(1));
    let told = 0;
    store.subscribe(() => { told++; });
    expect([gone(), store.getState().companies.co_1.name]).toEqual([[["co_1"], 0], "Fernway"]);
    ends[0](false);
    expect([await refused, gone(), told]).toEqual(["quota_exceeded", [[], 0], 1]);
    const done = slow.remove("companies", "co_1");
    await vi.waitFor(() => expect(ends).toHaveLength(2));
    ends[1](true);
    await done;
    expect([gone(), store.getState().companies]).toEqual([[["co_1"], 0], {}]);
    await repo.create("companies", co);
    expect(gone()).toEqual([[], 0]);
    // Another window deletes it, and this page has not heard of that.
    const page = createStore({ ...store.getState(), companies: { co_1: co } });
    await db.doc("companies/co_1").delete();
    await expect(new Repository(db, page, () => NOW).update("companies", "co_1", { hq: "Toronto" })).rejects.toMatchObject({ code: "not_found" });
    expect([[...page.getState().gone.companies], page.getState().companies]).toEqual([["co_1"], {}]);
  });

  it("counts a record as gone also while a save of it is on its way or refused, until one was stored", () => {
    const store = createStore(), body = buildCompany({ name: "Fernway" }, "co_1", NOW), of = { list: "companies", id: "co_1" } as const;
    const isGone = () => store.getState().gone.companies.has("co_1");
    store.wrote({ ...of, step: "deleted" });
    expect((["saving", "refused", "saved"] as const).map((step) => { store.wrote({ ...of, step, body }); return isGone(); })).toEqual([true, true, false]);
    store.wrote({ ...of, step: "saving", body });
    expect(isGone()).toBe(false);
  });

  it("rejects writes with read_only once the store is marked read-only", async () => {
    const { repo, store } = await boot();
    store.setState({ readOnly: true });
    await expect(repo.createCompany({ name: "x" })).rejects.toMatchObject({ code: "read_only" });
  });
});

describe("who may change the tracker", () => {
  const company = buildCompany({ name: "Fernway" }, "co_1", NOW);
  const application = buildApplication({ companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved" }, "app_1", NOW);
  const settings = defaultSettings("UTC", NOW);
  const profile = defaultProfile(NOW);

  /** They change nothing. */
  const READS = ["readOnly", "get"];
  /** Parts of the methods below. `write` and `writeProfile` end in `send`, which asks `requireDb`, and `change` ends in `write`, by
   * way of `changeInTurn`. `pageOf`, `readStored`, `readFresh` and `latest` only read. `ask` runs what it is handed, and `apply` works
   * out what is to be stored. `changedByUs` only compares. `show` and `drop` only change what the page shows. `restore` only says that
   * the steps it is handed run, and each of them is one of the methods below. */
  const PARTS = ["constructor", "requireDb", "requireSettings", "requireProfile", "guard", "serialize", "pageOf", "ask", "apply", "send", "readStored", "readFresh", "latest", "change", "changeInTurn", "show", "drop", "writeProfile", "restore", "changedByUs"];
  /** Every other method, with a call that changes something. */
  const WRITES: Record<string, (repo: Repository) => Promise<unknown>> = {
    write: (repo) => repo["write"]("companies", company),
    create: (repo) => repo.create("companies", company),
    update: (repo) => repo.update("companies", "co_1", { name: "Oakline" }),
    modify: (repo) => repo.modify("companies", "co_1", () => ({ name: "Oakline" })),
    remove: (repo) => repo.remove("companies", "co_1"),
    saveSettings: (repo) => repo.saveSettings(settings),
    modifySettings: (repo) => repo.modifySettings(() => ({ followUpCadenceDays: 3 })),
    saveProfile: (repo) => repo.saveProfile(profile),
    modifyProfile: (repo) => repo.modifyProfile(() => ({ name: "Noor Haddad" })),
    createCompany: (repo) => repo.createCompany({ name: "Oakline" }),
    createApplication: (repo) => repo.createApplication({ companyId: "co_1", title: "Data Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved" }),
    createContact: (repo) => repo.createContact({ name: "Noor Haddad", relationshipId: "recruiter" }),
    createAsset: (repo) => repo.createAsset({ kindId: "resume", name: "Backend resume" }),
    createAnswer: (repo) => repo.createAnswer({ kindId: "answer", title: "Why us" }),
    createInterview: (repo) => repo.createInterview({ applicationId: "app_1", roundTypeId: "coding" }),
    createPrep: (repo) => repo.createPrep({ kindId: "coding", title: "Two Sum" }),
    changeStatus: (repo) => repo.changeStatus("app_1", "applied"),
    logActivity: (repo) => repo.logActivity("app_1", { type: "note", text: "Called back" }),
    quick: (repo) => repo.quick("applications", "app_1", ["title"], (app) => ({ ...app, title: "Data Engineer" })),
    undoQuick: (repo) => repo.undoQuick("applications", "app_1", { fields: { title: { from: "Data Engineer", to: "Backend Engineer" } } }),
  };

  const open = (state: { canEdit?: boolean; readOnly?: boolean } = {}) => {
    const real = createFakeDb(), { db, asked } = watchedDb(real);
    real._load({ "companies/co_1": { ...company }, "applications/app_1": { ...application } }); // a change needs the record it is put on
    const store = createStore({ ready: true, settings, profile, companies: { co_1: company }, applications: { app_1: application }, ...state });
    return { repo: new Repository(db, store, () => NOW), store, asked };
  };

  it("knows of every method whether it writes", () => {
    expect(Object.getOwnPropertyNames(Repository.prototype).sort()).toEqual([...READS, ...PARTS, ...Object.keys(WRITES)].sort());
  });

  // `save = async () => ...` in the class body is a method too, but one that stands on the object itself.
  it("has no method outside the prototype, where the list above would miss it", () => {
    expect(Reflect.ownKeys(new Repository(null, createStore())).map(String).sort()).toEqual(["db", "now", "onTheWay", "own", "pressed", "store", "writeChains"]);
  });

  it("is read-only for a viewer, and not for an editor", () => {
    expect(open({ canEdit: false }).repo.readOnly).toBe(true);
    expect(open({ canEdit: true }).repo.readOnly).toBe(false);
    expect(open().repo.readOnly).toBe(false);
  });

  it.each(Object.entries(WRITES))("%s writes for an editor, and is refused to a viewer", async (_name, call) => {
    const editor = open();
    await call(editor.repo);
    expect(editor.asked).toHaveLength(1);

    const viewer = open({ canEdit: false });
    const before = viewer.store.getState();
    const refused = await call(viewer.repo).then(() => null, (e: unknown) => e);
    expect(refused).toBeInstanceOf(RepoError);
    expect(refused).toMatchObject({ code: "read_only", message: "Only the owner and Editors of this tracker can change it.", reason: "Only the owner and Editors of this tracker can change it." });
    expect(viewer.asked).toEqual([]);
    expect(viewer.store.getState()).toBe(before);
  });

  it.each([["an editor", true], ["a viewer", false]])("tells %s about storage when that is what failed", async (_who, canEdit) => {
    const { repo, asked } = open({ canEdit, readOnly: true });
    await expect(repo.createCompany({ name: "Oakline" })).rejects.toMatchObject({ code: "read_only", message: "Storage is unavailable in this view, so changes cannot be saved.", reason: "Storage is unavailable in this view." });
    expect(asked).toEqual([]);
  });
});

describe("a change starts from what the storage holds", () => {
  const [SETTINGS, PROFILE] = ["settings/main", "profile/main"];
  const FAIR = { id: "job-fair", label: "Job fair" }, TRAINEE = { id: "trainee", label: "Trainee" };
  const [CA, KR] = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }];
  type Body = Record<string, unknown>;
  const put = (db: DB, path: string, body: object) => db.doc(path).set(body as Body);
  const usual = defaultSettings(browserTimeZone(), NOW), blank = defaultProfile(NOW);
  const adding = (list: "levels" | "channels", entry: { id: string; label: string }) => (cur: Settings): Partial<Settings> => ({ pickLists: { ...cur.pickLists, [list]: [...cur.pickLists[list], entry] } });

  /** One storage and two windows. A shows the old copy of its browser, which lacks a channel and a phone number that the
   * storage holds, and hears only what the test says, and in the way of `own` what it writes itself. B is a window that has them. */
  async function windows(deaf: string[] = [SETTINGS, PROFILE], own?: OwnWrites) {
    const real = createFakeDb();
    await put(real, SETTINGS, { ...usual, ...adding("channels", FAIR)(usual) });
    await put(real, PROFILE, { ...blank, phones: [KR] });
    const a = deafDb(real, deaf, own), store = createStore(), other = createStore({ settings: usual, profile: blank });
    startSync(a.db, store, { homeTz: browserTimeZone(), now: () => NOW });
    const old = () => { a.copy(SETTINGS, usual); a.copy(PROFILE, blank); };
    if (deaf.includes(SETTINGS)) old();
    const stored = <T extends object>(path: string) => real._dump()[path] as unknown as T;
    return { real, a, old, store, repo: new Repository(a.db, store, () => NOW), b: new Repository(real, other, () => NOW), stored };
  }
  type Windows = Awaited<ReturnType<typeof windows>>;

  /** The same questions to both documents: the one, what A changes, and what B adds. */
  interface Of { path: string; what: string; fields: (Partial<Settings> | Partial<Profile>)[]; change(repo: Repository, fields: object): Promise<unknown>; seen(repo: Repository): Promise<unknown>; add(b: Repository): Promise<unknown>; added(w: Windows): string[]; page(store: Store): unknown }
  const OF: Of[] = [
    {
      path: SETTINGS, what: "settings", fields: [{ followUpCadenceDays: 21 }, { displayCurrency: "KRW" }],
      change: (repo, fields) => repo.modifySettings(() => fields), add: (b) => b.modifySettings(adding("levels", TRAINEE)), page: (store) => store.getState().settings,
      seen: async (repo) => { let seen: unknown; await repo.modifySettings((cur) => { seen = cur; return {}; }); return seen; },
      added: ({ stored }) => { const { channels, levels } = stored<Settings>(SETTINGS).pickLists; return [channels.at(-1)!.id, levels.at(-1)!.id]; },
    },
    {
      path: PROFILE, what: "profile", fields: [{ name: "Noor Haddad" }, { email: "noor@example.com" }],
      change: (repo, fields) => repo.modifyProfile(() => fields), add: (b) => b.modifyProfile((cur) => ({ phones: [...cur.phones, CA] })), page: (store) => store.getState().profile,
      seen: async (repo) => { let seen: unknown; await repo.modifyProfile((cur) => { seen = cur; return {}; }); return seen; },
      added: ({ stored }) => stored<Profile>(PROFILE).phones.map(({ label }) => label),
    },
  ];
  const ALL: Record<string, string[]> = { settings: ["job-fair", "trainee"], profile: ["KR", "CA"] };
  const orders = <T,>(of: T[]): T[][] => (of.length ? of.flatMap((first, i) => orders(of.filter((_, at) => at !== i)).map((rest) => [first, ...rest])) : [[]]);

  describe.each(OF)("$what", ({ path, what, fields, change, add, added, page, seen }) => {
    const [one, two] = fields;

    it("keeps what another window has added, which this one has not heard of", async () => {
      const w = await windows();
      await add(w.b);
      await change(w.repo, one);
      expect([added(w), w.stored(path)]).toEqual([ALL[what], page(w.store)]);
      expect(w.stored(path)).toMatchObject(one);
      expect(w.a.asked).toEqual([`get ${path}`, `set ${path}`]);
    });

    it("keeps it whatever comes first: the old copy, the answer of the storage, the entry of the other window, or two changes here", async () => {
      const steps: Record<string, (w: Windows) => unknown> = {
        copy: (w) => w.old(), answer: (w) => w.a.hear(path), added: (w) => add(w.b), one: (w) => change(w.repo, one), two: (w) => change(w.repo, two),
      };
      const tried = orders(Object.keys(steps));
      for (const order of tried) {
        const w = await windows();
        for (const step of order) await steps[step](w);
        expect([order, added(w), w.stored(path)]).toEqual([order, ALL[what], { ...w.stored<Body>(path), ...one, ...two }]);
      }
      expect(tried).toHaveLength(120);
    });

    it("keeps both of two changes that are made at once, the second on top of the first", async () => {
      const w = await windows();
      await add(w.b);
      await Promise.all([change(w.repo, one), change(w.repo, two)]);
      expect([added(w), w.stored(path)]).toEqual([ALL[what], { ...w.stored<Body>(path), ...one, ...two }]);
      expect(w.a.asked).toEqual([`get ${path}`, `set ${path}`, `get ${path}`, `set ${path}`]);
    });

    it("is given to a change as the page has it, that same object, when the storage holds the same", async () => {
      const w = await windows();
      await w.a.hear(path);
      const shown = page(w.store);
      expect(await seen(w.repo)).toBe(shown);
    });

    it.each([["has none", undefined], ["has an empty one", {}]])("is given to a change as the page has it when the storage %s", async (_, body) => {
      const w = await windows(), shown = page(w.store);
      await w.real.doc(path).delete();
      if (body) await put(w.real, path, body);
      expect(await seen(w.repo)).toBe(shown);
      await change(w.repo, one);
      expect(w.stored(path)).toEqual({ ...(shown as Body), ...one });
    });

    it.each<[string, Parameters<Windows["a"]["fail"]>]>([
      ["is refused", ["revoked"]], ["is one too many", ["resource_exhausted"]], ["fails twice", ["unavailable", "unavailable"]], ["is answered from the browser's own copy", ["cache"]], ["fails, and then is answered from there", ["unavailable", "cache"]],
    ])("stays as it is, here and in the storage, when the read %s", async (_, faults) => {
      const w = await windows(), before = [w.stored(path), w.store.getState()];
      w.a.fail(...faults);
      const refused = await change(w.repo, one).then(() => null, (e: unknown) => e);
      expect(refused).toBeInstanceOf(RepoError);
      expect(refused).toMatchObject({ code: "not_ready", message: `The ${what} could not be read just now, so nothing was changed. Try again.`, reason: `The ${what} could not be read just now. Try again.` });
      expect([w.stored(path), w.store.getState()]).toEqual(before);
      expect(w.a.asked).toEqual(faults.map(() => `get ${path}`));
      await change(w.repo, one);
      expect(w.stored(path)).toMatchObject(one);
    });

    it("is read once more after a passing fault", async () => {
      const w = await windows();
      w.a.fail("unavailable");
      await change(w.repo, one);
      expect([w.a.asked, w.stored(path)]).toEqual([[`get ${path}`, `get ${path}`, `set ${path}`], page(w.store)]);
    });

    it.each<[string, object, DbErrorCode | null]>([["fails", { readOnly: true }, null], ["fails, and the read with it", { readOnly: true }, "revoked"], ["stops being this person's to change", { canEdit: false }, null]])("is not written when the tracker %s in the middle of the read", async (_, state, code) => {
      const w = await windows(), before = w.stored(path);
      w.a.fail(() => { w.store.setState(state); if (code) throw { code, message: "" }; });
      await expect(change(w.repo, one)).rejects.toMatchObject({ code: "read_only" });
      expect([w.stored(path), w.a.asked]).toEqual([before, [`get ${path}`]]);
    });

    describe("when the page hears something while the answer of the read is on its way", () => {
      const [READ, WRITE] = [`get ${path}`, `set ${path}`];

      it("keeps what another window has added, and reads again for it", async () => {
        const w = await windows();
        w.a.meanwhile(async () => { await add(w.b); await w.a.hear(path); });
        await change(w.repo, one);
        expect([added(w), w.stored(path)]).toEqual([ALL[what], page(w.store)]);
        expect(w.stored(path)).toMatchObject(one);
        expect(w.a.asked).toEqual([READ, READ, WRITE]);
      });

      it("keeps what is new in the storage and has not been heard of either", async () => {
        const w = await windows();
        w.a.meanwhile(async () => { await w.a.hear(path); await add(w.b); w.a.copy(path, { ...(page(w.store) as Body), ...two }); });
        await change(w.repo, one);
        expect([added(w), w.stored(path), w.a.asked]).toEqual([ALL[what], { ...w.stored<Body>(path), ...one }, [READ, READ, WRITE]]);
        expect(w.stored(path)).not.toMatchObject(two); // the page heard that from its browser, and the storage never had it
      });

      it("does not bring back what was there for a moment, though the page looks as before", async () => {
        const w = await windows();
        await w.a.hear(path);
        const before = w.stored<Body>(path);
        await add(w.b);
        w.a.meanwhile(async () => { await put(w.real, path, before); await w.a.hear(path); });
        await change(w.repo, one);
        expect(w.stored(path)).toEqual({ ...before, ...one });
      });

      it("reads only once when that is what was read, and gives the change that object of the page", async () => {
        const w = await windows();
        let heard: unknown;
        w.a.meanwhile(async () => { await w.a.hear(path); heard = page(w.store); });
        expect(await seen(w.repo)).toBe(heard);
        expect([added(w)[0], w.a.asked]).toEqual([ALL[what][0], [READ, WRITE]]);
      });

      it("reads three times at most, and then goes on from the last answer", async () => {
        const w = await windows();
        const more = (n: number) => async () => { await put(w.real, path, { ...w.stored<Body>(path), n }); await w.a.hear(path); };
        w.a.meanwhile(...[1, 2, 3, 4, 5].map(more));
        await change(w.repo, one);
        expect([w.stored(path), w.a.asked]).toEqual([{ ...w.stored<Body>(path), ...one, n: 2 }, [READ, READ, READ, WRITE]]);
      });

      it("stays as it is by then when it cannot be read again", async () => {
        const w = await windows();
        w.a.meanwhile(async () => { await add(w.b); await w.a.hear(path); });
        w.a.fail(() => {}, "revoked");
        await expect(change(w.repo, one)).rejects.toMatchObject({ code: "not_ready" });
        expect([added(w), w.stored(path), w.a.asked]).toEqual([ALL[what], page(w.store), [READ, READ]]);
      });
    });
  });

  it("gives the settings to a change as they come in: moved to the new version, and whole", async () => {
    const { real, a, repo, store } = await windows();
    const odd = { followUpCadenceDays: 3, fxRates: [], pickLists: { ...usual.pickLists, levels: 5, channels: [null, { id: "fair" }] } };
    MIGRATIONS.push({ to: 1, apply: (s) => ({ ...s, followUpCadenceDays: s.followUpCadenceDays * 7 }) });
    try {
      await put(real, SETTINGS, odd);
      let seen: unknown;
      await repo.modifySettings((cur) => { seen = cur; return { displayCurrency: "KRW" }; });
      await put(real, SETTINGS, odd);
      await a.hear(SETTINGS);
      expect(seen).toEqual(store.getState().settings);
      expect(seen).toMatchObject({ schemaVersion: 1, homeTz: browserTimeZone(), followUpCadenceDays: 21, fxRates: {}, pickLists: { levels: usual.pickLists.levels, channels: [{ id: "fair", label: "fair" }] } });
    } finally {
      MIGRATIONS.pop();
    }
  });

  it("gives the profile to a change as it comes in, whole", async () => {
    const { real, repo, stored } = await windows();
    await put(real, PROFILE, { name: "Noor", phones: "647 555 0100", links: null });
    await repo.modifyProfile((cur) => ({ links: [...cur.links, { label: "GitHub", url: "u" }] }));
    expect(stored(PROFILE)).toEqual({ ...blank, name: "Noor", phones: ["647 555 0100"], links: [{ label: "GitHub", url: "u" }] });
  });

  describe("the rows of the profile", () => {
    const phones = (store: Store) => store.getState().profile!.phones;
    const keyOf = (store: Store, label: string) => rowKeys(phones(store))[phones(store).findIndex((phone) => phone.label === label)];
    /** Another window puts a row above. It writes past this page, which knows only the rows that it has sent itself. */
    const above = (real: DB, row = CA) => put(real, PROFILE, { ...blank, phones: [row, KR] });
    /** What a page saves when somebody leaves a box in that row. */
    const typed = (key: number, value: string) => (cur: Profile): Partial<Profile> => ({ phones: withKeys(cur.phones.map((row, i) => (rowKeys(cur.phones)[i] === key ? { ...row, value } : row)), rowKeys(cur.phones)) });

    it("take a text that was typed into one of them, also when another window has put one above it", async () => {
      const { real, a, store, repo, stored } = await windows();
      await a.hear(PROFILE);
      const key = keyOf(store, "KR");
      await above(real);
      await repo.modifyProfile(typed(key, "22"));
      expect(stored<Profile>(PROFILE).phones).toEqual([CA, { label: "KR", value: "22" }]);
      expect(keyOf(store, "KR")).toBe(key);
      await a.hear(PROFILE);
      expect([keyOf(store, "KR"), phones(store)]).toEqual([key, [CA, { label: "KR", value: "22" }]]);
    });

    it("take it as well when the page hears of that row while the answer of the read is on its way", async () => {
      const { real, a, store, repo, stored } = await windows();
      await a.hear(PROFILE);
      const key = keyOf(store, "KR"), us = { label: "US", value: "4" };
      a.meanwhile(async () => { await above(real, us); await a.hear(PROFILE); });
      await repo.modifyProfile(typed(key, "22"));
      expect([stored<Profile>(PROFILE).phones, keyOf(store, "KR")]).toEqual([[us, { label: "KR", value: "22" }], key]);
    });

    it("are the same ones when the page has shown such a save and takes it back", async () => {
      const { real, a, store, stored } = await windows();
      await a.hear(PROFILE);
      // A number that no test before this one has sent: what a page has sent is remembered for as long as it is open.
      const key = keyOf(store, "KR"), keys: number[] = [], us = { label: "US", value: "3" };
      await above(real, us);
      // The view shows the change of this page at once, and what the storage holds again when it is refused.
      const set = async (body: Body) => {
        a.copy(PROFILE, body);
        keys.push(keyOf(store, "KR"));
        await a.hear(PROFILE);
        throw { code: "invalid_argument", message: "" };
      };
      const refusing = new Repository({ ...a.db, doc: (path: string) => ({ ...a.db.doc(path), set }) } as DB, store, () => NOW);
      await expect(refusing.modifyProfile(typed(key, "22"))).rejects.toMatchObject({ code: "invalid_argument" });
      expect([keys, keyOf(store, "KR"), phones(store), stored<Profile>(PROFILE).phones]).toEqual([[key], key, [us, KR], [us, KR]]);
    });

    it("are the same ones when a read was ahead of the news of several saves of this page", async () => {
      const { a, store, repo, stored } = await windows(), saves: Profile[] = [];
      await a.hear(PROFILE);
      const key = keyOf(store, "KR");
      for (const value of ["41", "42", "43", "44"]) {
        await repo.modifyProfile(typed(key, value));
        saves.push(stored<Profile>(PROFILE));
      }
      a.copy(PROFILE, saves[0]);
      expect([keyOf(store, "KR"), phones(store)]).toEqual([key, saves[0].phones]);
      await repo.modifyProfile(() => ({ name: "Noor" })); // this reads the last save already
      expect(stored<Profile>(PROFILE)).toMatchObject({ name: "Noor", phones: saves[3].phones });
      for (const late of saves.slice(1)) {
        a.copy(PROFILE, late);
        expect([keyOf(store, "KR"), phones(store)]).toEqual([key, late.phones]);
      }
    });
  });

  describe("a record", () => {
    const job = (fields: object = {}) => ({ ...buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "saved" }, "app_1", NOW), ...fields });
    const company = (fields: object = {}) => ({ ...buildCompany({ name: "Fernway" }, "co_1", NOW), ...fields });
    const JOB = "applications/app_1", COMPANY = "companies/co_1", GONE = { code: "not_found", message: "This is no longer in the storage, or you may no longer see it, so the change was not saved.", reason: "This is no longer in the storage, or you may no longer see it." };
    /** What was changed elsewhere since the page last heard of these records. The clock of that device is ahead. */
    const LATER = "2026-12-31T00:00:00.000Z", newer = job({ city: "Toronto", notes: "Called back", updatedAt: LATER }), CITY = { city: "Toronto", notes: "Called back" };
    const NEWS = { applications: newer, companies: company({ hq: "Oslo", notes: "Bakes at night", updatedAt: LATER }) }, OLD = { applications: job(), companies: company() };
    const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    /** How the lists of A have come in: what the page has heard, and what it says of the list then. Each shows the old records. */
    type Stand = [says: string, hear: (w: Windows) => Promise<void>, fromCopy: boolean, fromServer: boolean];
    const LISTS = ["applications", "companies"] as const;
    const copies = (w: Windows) => { for (const list of LISTS) w.a.copy(list, OLD[list]); };
    const ONLY_COPY: Stand = ["whose list is only the browser's own copy", async (w) => copies(w), true, false];
    const STANDS: Stand[] = [
      ONLY_COPY,
      ["whose list has arrived long ago", async (w) => {
        for (const list of LISTS) { await put(w.real, `${list}/${OLD[list].id}`, OLD[list]); await w.a.hear(list); }
      }, false, true],
      // Nobody can say then that the list is only a copy.
      ["whose list first was empty in the browser's own copy, and then filled", async (w) => {
        for (const list of LISTS) w.a.copy(list);
        await settle();
        copies(w);
      }, false, false],
    ];
    /** A shows the old records, and the storage holds the newer ones, of which A has not heard. */
    async function page([, hear, fromCopy, fromServer]: Stand = ONLY_COPY) {
      const w = await windows([...LISTS]);
      await hear(w);
      await settle();
      for (const list of LISTS) {
        await put(w.real, `${list}/${NEWS[list].id}`, NEWS[list]);
        expect([w.store.getState()[list], w.store.getState().fromCopy[list], w.store.getState().fromServer[list], w.store.getState().ready]).toEqual([{ [OLD[list].id]: OLD[list] }, fromCopy, fromServer, true]);
      }
      return w;
    }
    const CHANGES: [string, (repo: Repository) => Promise<unknown>, object, typeof JOB | typeof COMPANY][] = [
      ["update", (repo) => repo.update("applications", "app_1", { title: "Head baker" }), { ...CITY, title: "Head baker" }, JOB],
      ["modify", (repo) => repo.modify("applications", "app_1", (cur) => ({ notes: `${cur.notes}, twice` }), { replace: ["notes"] }), { ...CITY, notes: "Called back, twice" }, JOB],
      ["changeStatus", (repo) => repo.changeStatus("app_1", "applied"), { ...CITY, statusId: "applied", maxStageRank: 3 }, JOB],
      ["logActivity", (repo) => repo.logActivity("app_1", { type: "note", text: "Wrote" }), { ...CITY, activity: [{ at: NOW, type: "note", text: "Wrote" }] }, JOB],
      ["update of a company", (repo) => repo.update("companies", "co_1", { size: "20" }), { hq: "Oslo", notes: "Bakes at night", size: "20" }, COMPANY],
      ["modify of a company", (repo) => repo.modify("companies", "co_1", (cur) => ({ notes: `${cur.notes}, and by day` }), { replace: ["notes"] }), { hq: "Oslo", notes: "Bakes at night, and by day" }, COMPANY],
    ];
    const listOf = (path: string) => path.split("/")[0] as (typeof LISTS)[number];
    const inPage = (store: Store, path: string) => (store.getState()[listOf(path)] as Record<string, unknown>)[path.split("/")[1]];

    describe.each(STANDS)("%s", (...stand) => {
      it.each(CHANGES)("%s puts its change on what the storage holds, which it reads once", async (_, change, is, path) => {
        const { a, repo, store, stored } = await page(stand);
        await change(repo);
        expect(stored(path)).toMatchObject(is);
        expect([inPage(store, path), a.asked]).toEqual([stored(path), [`get ${path}`, `set ${path}`]]);
      });

      it.each(CHANGES)("%s does not make one again that is gone, and the page does not show it any more", async (_, change, _is, path) => {
        const { real, a, repo, store } = await page(stand);
        await real.doc(path).delete();
        await expect(change(repo)).rejects.toMatchObject(GONE);
        expect(inPage(store, path)).toBeUndefined();
        await put(real, path, {}); // a lease on a missing document may leave this behind
        await expect(change(repo)).rejects.toMatchObject(GONE);
        expect([real._dump()[path], a.asked]).toEqual([{}, [`get ${path}`, `get ${path}`]]);
        // What the browser still has of it says nothing. The storage itself does.
        a.copy(listOf(path), OLD[listOf(path)]);
        expect(inPage(store, path)).toBeUndefined();
        await put(real, path, NEWS[listOf(path)]);
        await a.hear(listOf(path));
        expect(inPage(store, path)).toEqual(NEWS[listOf(path)]);
      });

      it.each(CHANGES)("%s puts its change on what the page has heard of while the answer of the read was on its way", async (_, change, is, path) => {
        const { real, a, repo, store, stored } = await page(stand), list = listOf(path);
        await put(real, path, OLD[list]);
        // The storage gives what the page shows, and then the page hears of something else.
        a.meanwhile(async () => { await put(real, path, NEWS[list]); await a.hear(list); });
        await change(repo);
        expect(stored(path)).toMatchObject(is);
        expect([inPage(store, path), a.asked]).toEqual([stored(path), [`get ${path}`, `get ${path}`, `set ${path}`]]);
      });

      it.each(CHANGES)("%s puts its change on what the page has, where another window has put that back while the answer of the read was on its way", async (_, change, _is, path) => {
        const { real, a, repo, store, stored } = await page(stand), list = listOf(path);
        // The storage gives something newer, and then the page hears once more of what it shows already.
        a.meanwhile(async () => { await put(real, path, OLD[list]); await a.hear(list); });
        await change(repo);
        const { city, hq, notes } = stored<{ city?: string; hq?: string; notes: string }>(path);
        expect([city, hq, notes.includes("Called back") || notes.includes("Bakes")]).toEqual([undefined, undefined, false]);
        expect([inPage(store, path), a.asked]).toEqual([stored(path), [`get ${path}`, `get ${path}`, `set ${path}`]]);
      });

      it.each(CHANGES)("%s does not make one again that the page has dropped by then", async (_, change, _is, path) => {
        const { real, a, repo, store } = await page(stand);
        a.meanwhile(async () => { await real.doc(path).delete(); await a.hear(listOf(path)); });
        await expect(change(repo)).rejects.toMatchObject(GONE);
        expect([real._dump()[path], store.getState()[listOf(path)], a.asked]).toEqual([undefined, {}, [`get ${path}`, `get ${path}`]]);
      });

      it.each<[string, Parameters<Windows["a"]["fail"]>]>([["fails", ["revoked"]], ["is answered from the browser's own copy", ["cache"]]])("stays as it is when the read %s", async (_, faults) => {
        const { a, repo, store, stored } = await page(stand), before = store.getState();
        a.fail(...faults);
        await expect(repo.update("applications", "app_1", { title: "Head baker" })).rejects.toMatchObject({ code: "not_ready", message: "The record could not be read just now, so nothing was changed. Try again." });
        expect([stored(JOB), store.getState(), a.asked]).toEqual([newer, before, [`get ${JOB}`]]);
      });

      it("keeps both of two changes that are made at once", async () => {
        const { repo, stored } = await page(stand);
        await Promise.all([repo.update("applications", "app_1", { title: "Head baker" }), repo.modify("applications", "app_1", ({ notes }) => ({ notes: `${notes}, twice` }), { replace: ["notes"] })]);
        expect(stored(JOB)).toMatchObject({ city: "Toronto", title: "Head baker", notes: "Called back, twice" });
      });

      it("comes in whole, and is the page's own object where the storage holds the same", async () => {
        const { real, repo, store } = await page(stand), seen: unknown[] = [];
        const look = () => repo.modify("applications", "app_1", (cur) => { seen.push(cur); return {}; });
        await put(real, JOB, { title: 5, tags: "baker" });
        await look();
        expect(seen[0]).toMatchObject({ id: "app_1", title: "5", tags: ["baker"], notes: "" });
        const shown = store.getState().applications.app_1;
        await look();
        expect(seen[1]).toBe(shown);
      });

      it("does not come back as it was read, when the browser's own copy has got that by then", async () => {
        const { a, repo, store } = await page(stand);
        await repo.update("applications", "app_1", { title: "Head baker" });
        a.copy("applications", newer);
        expect(store.getState().applications.app_1).toMatchObject({ title: "Head baker", city: "Toronto" });
        await a.hear("applications");
        expect(store.getState().applications.app_1).toMatchObject({ title: "Head baker", city: "Toronto" });
      });

      it("nor as the first of two reads had it, or the second", async () => {
        const { real, a, repo, store } = await page(stand), last = job({ city: "Lima", updatedAt: LATER });
        a.meanwhile(async () => { await put(real, JOB, job({ city: "Oslo" })); await a.hear("applications"); await put(real, JOB, last); });
        await repo.update("applications", "app_1", { title: "Head baker" });
        for (const read of [newer, last]) {
          a.copy("applications", read);
          expect(store.getState().applications.app_1).toMatchObject({ title: "Head baker", city: "Lima" });
        }
      });

      it("shows what was read when the change has nothing to do any more, and writes nothing", async () => {
        const { real, a, repo, store, stored } = await page(stand), applied = job({ city: "Toronto", statusId: "applied", updatedAt: LATER });
        await put(real, JOB, applied);
        expect(await repo.changeStatus("app_1", "applied")).toEqual(applied);
        expect([stored(JOB), store.getState().applications.app_1, a.asked]).toEqual([applied, applied, [`get ${JOB}`]]);
        // The browser's own copy may still have the old one. What the storage has given stands against that.
        a.copy("applications", job());
        expect(store.getState().applications.app_1).toEqual(applied);
        // News of what the storage holds by then counts, though its time is an earlier one.
        await put(real, JOB, job({ city: "Lima" }));
        await a.hear("applications");
        expect(store.getState().applications.app_1).toMatchObject({ city: "Lima", statusId: "saved" });
      });
    });

    // One reading for each is enough: what this page does itself in the same list is no news, in whatever way the storage shows it.
    describe.each(OWN_WRITES.slice(0, 2))("that is being created, where the page sees its own writes %s,", (own) => {
      it("takes a change that is asked for meanwhile, and shows and stores both", async () => {
        const { a, repo, store, stored } = await windows([...LISTS], own);
        a.late("applications");
        const made = repo.create("applications", job());
        expect(inPage(store, JOB)).toEqual(job()); // so somebody can change it, though the storage does not have it yet
        const changes = [repo.update("applications", "app_1", { title: "Head baker" }), repo.changeStatus("app_1", "applied")];
        await Promise.all([made, ...changes]);
        expect(stored(JOB)).toMatchObject({ title: "Head baker", statusId: "applied" });
        expect([inPage(store, JOB), a.asked]).toEqual([stored(JOB), [`set ${JOB}`, `get ${JOB}`, `set ${JOB}`, `get ${JOB}`, `set ${JOB}`]]);
      });

      it("does not come back with a change that is asked for meanwhile when its creation is refused", async () => {
        const { real, a, repo, store } = await windows([...LISTS], own);
        a.late("applications");
        a.refuse(JOB);
        const made = expect(repo.create("applications", job())).rejects.toMatchObject({ code: "resource_exhausted" });
        const change = expect(repo.update("applications", "app_1", { title: "Head baker" })).rejects.toMatchObject(GONE);
        await Promise.all([made, change]);
        expect([real._dump()[JOB], inPage(store, JOB), a.asked]).toEqual([undefined, undefined, [`set ${JOB}`, `get ${JOB}`]]);
      });
    });

    describe.each(OWN_WRITES)("when many of one list are changed at once, the page is behind the storage on all of them, and it sees its own writes %s", (own) => {
      const path = (n: number) => `applications/app_${n}`, listed = (count: number) => Array.from({ length: count }, (_, n) => n);
      const nth = (n: number, fields: object = {}) => ({ ...job({ ...fields, title: `Baker ${n}` }), id: `app_${n}` });
      /** The storage answers one after another, the first job last, so that others are saved while a reading is on its way. `during`:
       * what happens while a reading of the first job is on its way, by the number of that reading. `deleted`: this page deletes so many
       * other jobs meanwhile, one after another. `refused`: the storage takes no change of these. */
      async function many(count: number, { during = () => {}, deleted = 0, refused = [] }: { during?: (reading: number, w: Windows) => unknown; deleted?: number; refused?: number[] } = {}) {
        const w = await windows(["applications"], own), others = listed(deleted).map((n) => count + n);
        for (const n of [...listed(count), ...others]) await put(w.real, path(n), nth(n));
        await w.a.hear("applications");
        for (const n of listed(count)) await put(w.real, path(n), nth(n, { city: "Oslo", updatedAt: LATER }));
        w.a.refuse(...refused.map(path));
        let first = 0;
        const doc = (at: string) => {
          const ref = w.a.db.doc(at), n = Number(at.split("_")[1]);
          return { ...ref, get: async () => {
            const answer = await ref.get();
            for (let turn = n; turn < count; turn++) await settle();
            if (n === 0) await during(++first, w);
            return answer;
          }, delete: async () => {
            for (let turn = count; turn < n; turn++) await settle();
            return ref.delete();
          } };
        };
        const repo = new Repository({ ...w.a.db, doc } as DB, w.store, () => NOW);
        const removing = others.map((n) => repo.remove("applications", `app_${n}`));
        const saved = await Promise.allSettled(listed(count).map((n) => repo.update("applications", `app_${n}`, { notes: "Wrote" })));
        await Promise.all(removing);
        expect([listed(count).filter((n) => saved[n].status === "rejected"), Object.keys(w.store.getState().applications)]).toEqual([refused, expect.arrayContaining(listed(count).map((n) => `app_${n}`))]);
        expect(others.filter((n) => w.stored(path(n)) ?? w.store.getState().applications[`app_${n}`])).toEqual([]);
        const readings = (n: number) => w.a.asked.filter((asked) => asked === `get ${path(n)}`).length;
        return { w, readings: listed(count).map(readings), held: listed(count).map((n) => { const { city, notes } = w.stored<{ city: string; notes: string }>(path(n)); return [city, notes]; }) };
      }

      it.each<[string, number, { deleted?: number; refused?: number[] }]>([
        ["20", 20, {}], ["10 beside 10 others that it deletes", 10, { deleted: 10 }], ["10 beside 20 others that it deletes", 10, { deleted: 20 }],
        ["20, of which the storage refuses 5", 20, { refused: [1, 5, 9, 13, 17] }],
      ])("reads each of %s once", async (_, count, beside) => {
        const { readings, held } = await many(count, beside);
        expect([readings, held]).toEqual([Array(count).fill(1), listed(count).map((n) => ["Oslo", beside.refused?.includes(n) ? "" : "Wrote"])]);
      });

      it.each([0, 10])("reads one once more for what another window saves during its last reading, and keeps that, beside %i others that it deletes", async (deleted) => {
        const last = (await many(5, { deleted })).readings[0];
        const { readings, held, w } = await many(5, { deleted, during: async (reading, { real, a }) => {
          if (reading !== last) return;
          await put(real, path(0), nth(0, { city: "Lima", updatedAt: LATER }));
          await a.hear("applications");
        } });
        expect([held, readings[0]]).toEqual([[["Lima", "Wrote"], ...Array(4).fill(["Oslo", "Wrote"])], last + 1]);
        expect(w.store.getState().applications.app_0).toMatchObject({ city: "Lima", notes: "Wrote" });
      });

      it("keeps what another window has put back as the page has it while a save of another job is on its way", async () => {
        const { real, a, repo, stored } = await windows(["applications"], own);
        a.late("applications", nth(0));
        await put(real, path(0), nth(0, { city: "Oslo", updatedAt: LATER }));
        let other: Promise<unknown> = Promise.resolve();
        a.meanwhile(async () => {
          await put(real, path(0), nth(0));
          other = repo.create("applications", nth(1));
          a.late("applications", nth(0)); // this answer names no change
        });
        await repo.update("applications", "app_0", { notes: "Wrote" });
        await other;
        expect(stored(path(0))).toEqual(nth(0, { notes: "Wrote", updatedAt: NOW }));
      });
    });

    it("is read twice, and not a third time, when its list comes in once more as the page has it", async () => {
      const { a, repo, stored } = await page();
      a.meanwhile(async () => a.late("applications", OLD.applications));
      await repo.update("applications", "app_1", { title: "Head baker" });
      expect([a.asked, stored(JOB)]).toEqual([[`get ${JOB}`, `get ${JOB}`, `set ${JOB}`], { ...newer, title: "Head baker", updatedAt: NOW }]);
    });

    it("is read once when only the list of another kind comes in while the answer of the read is on its way", async () => {
      const { a, repo, store, stored } = await page(), before = store.getState().heard;
      a.meanwhile(() => a.hear("companies"));
      await repo.update("applications", "app_1", { title: "Head baker" });
      expect(store.getState().heard).toEqual({ ...before, companies: before.companies + 1 });
      expect([a.asked, stored(JOB)]).toEqual([[`get ${JOB}`, `set ${JOB}`], { ...newer, title: "Head baker", updatedAt: NOW }]);
    });

    it("keeps what a restore has put there while the answer of the read was on its way", async () => {
      const { a, repo, stored } = await page(), restored = job({ city: "Lima", notes: "From the backup" });
      a.meanwhile(() => repo.create("applications", restored));
      await repo.update("applications", "app_1", { title: "Head baker" });
      expect([stored(JOB), a.asked]).toEqual([{ ...restored, title: "Head baker", updatedAt: NOW }, [`get ${JOB}`, `set ${JOB}`, `get ${JOB}`, `set ${JOB}`]]);
    });

    it("is not touched when the change has nothing to do and the page shows what the storage holds", async () => {
      const { a, repo, store } = await page();
      await a.hear("applications");
      const before = store.getState();
      expect(await repo.changeStatus("app_1", "saved")).toBe(before.applications.app_1);
      expect([store.getState(), a.asked]).toEqual([before, [`get ${JOB}`]]);
      expect(store.getState()).toBe(before);
    });

    it("is read as well when it was added here before anything of its list came in", async () => {
      const { a, repo, stored } = await windows(["applications"]);
      await settle();
      await repo.create("applications", job());
      await repo.update("applications", "app_1", { title: "Head baker" });
      expect([a.asked, stored(JOB)]).toEqual([[`set ${JOB}`, `get ${JOB}`, `set ${JOB}`], job({ title: "Head baker" })]);
    });

    it("bears the time of its change, also when another device was ahead", async () => {
      const { a, store, stored } = await page(), times = ["2026-12-26T10:00:00.000Z", "2026-12-26T11:00:00.000Z"], repo = new Repository(a.db, store, () => times.shift() as string);
      const at = () => [stored<{ updatedAt: string }>(JOB).updatedAt, store.getState().applications.app_1.updatedAt];
      await repo.modify("applications", "app_1", ({ notes }) => ({ notes: `${notes}, twice` }), { replace: ["notes"] });
      expect(at()).toEqual(Array(2).fill("2026-12-26T10:00:00.000Z"));
      await repo.modify("applications", "app_1", () => ({}));
      expect(at()).toEqual(Array(2).fill("2026-12-26T11:00:00.000Z"));
    });
  });

  /** A connection that is gone can leave a question without any answer. */
  describe("a read that never answers", () => {
    const JOB = "applications/app_1", job = () => buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "saved" }, "app_1", NOW);
    const READS: [what: string, path: string, change: (repo: Repository) => Promise<unknown>, rest: (repo: Repository) => Promise<unknown>][] = [
      ["settings", SETTINGS, (repo) => repo.modifySettings(() => ({ followUpCadenceDays: 21 })), (repo) => repo.saveSettings({ ...usual, displayCurrency: "KRW" })],
      ["profile", PROFILE, (repo) => repo.modifyProfile(() => ({ name: "Noor Haddad" })), (repo) => repo.saveProfile({ ...blank, noticePeriod: "Two weeks" })],
      ["record", JOB, (repo) => repo.update("applications", "app_1", { title: "Head baker" }), (repo) => repo.remove("applications", "app_1")],
    ];
    /** Lets everything run that only waits for promises. */
    const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
    /** A question to the storage whose answer the test gives. */
    function open() {
      let answer: (as: unknown) => void = () => {}, refuse: (e: unknown) => void = () => {};
      const waiting = new Promise((done, not) => { answer = done; refuse = not; });
      return { waiting, answer, refuse };
    }
    async function page() {
      const w = await windows([SETTINGS, PROFILE, "applications"]);
      await put(w.real, JOB, job());
      await w.a.hear("applications");
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      return w;
    }
    const unhandled = vi.fn();
    beforeEach(() => { unhandled.mockClear(); process.on("unhandledRejection", unhandled); });
    afterEach(() => { vi.useRealTimers(); process.off("unhandledRejection", unhandled); });

    it.each(READS)("is given up after ten seconds, like one that fails, and the next change goes on: %s", async (what, path, change) => {
      const { a, repo, stored, store } = await page(), held = () => [stored(path), store.getState()], before = held(), { waiting } = open(), said: unknown[] = [];
      a.fail(() => waiting);
      let then: unknown;
      const first = change(repo).catch((e: unknown) => { said.push(e); then = held(); }), second = change(repo).then(() => { said.push("saved"); });
      await settle();
      vi.advanceTimersByTime(READ_LIMIT_MS - 1);
      await settle();
      expect([READ_LIMIT_MS, said, a.asked]).toEqual([10_000, [], [`get ${path}`]]);
      vi.advanceTimersByTime(1);
      await first;
      expect(said[0]).toBeInstanceOf(RepoError);
      expect(said[0]).toMatchObject({ code: "not_ready", message: `The ${what} could not be read just now, so nothing was changed. Try again.` });
      expect(then).toEqual(before);
      await second;
      expect([said[1], a.asked, vi.getTimerCount()]).toEqual(["saved", [`get ${path}`, `get ${path}`, `set ${path}`], 0]);
    });

    it.each(READS)("holds neither a save of the whole nor a deletion up for longer: %s", async (_, path, change, rest) => {
      const { a, repo, stored } = await page(), { waiting } = open();
      a.fail(() => waiting);
      const first = change(repo).catch(() => "refused"), next = rest(repo);
      await settle();
      vi.advanceTimersByTime(READ_LIMIT_MS);
      expect([await first, await next]).toEqual(["refused", undefined]);
      expect(stored(path)).toEqual(path === JOB ? undefined : expect.objectContaining(path === SETTINGS ? { displayCurrency: "KRW" } : { noticePeriod: "Two weeks" }));
    });

    it.each(READS)("changes nothing and is no fault when it answers after that, whatever the answer is: %s", async (_, path, change) => {
      for (const late of ["an answer", "a refusal", "a passing fault"]) {
        const { a, repo, stored, store } = await page(), { waiting, answer, refuse } = open(), before = stored(path);
        a.fail(() => waiting);
        const first = change(repo).catch((e: RepoError) => e.code);
        await settle();
        vi.advanceTimersByTime(READ_LIMIT_MS);
        expect(await first).toBe("not_ready");
        const shown = store.getState();
        if (late === "an answer") answer(undefined);
        else refuse({ code: late === "a refusal" ? "revoked" : "unavailable", message: "" });
        await settle();
        await vi.runAllTimersAsync();
        vi.useRealTimers();
        await new Promise((resolve) => { setTimeout(resolve, 5); }); // a rejection that nobody has handled is told of only then
        expect([late, stored(path), store.getState() === shown, unhandled.mock.calls]).toEqual([late, before, true, []]);
        expect(a.asked).not.toContain(`set ${path}`);
      }
    });
  });
});
