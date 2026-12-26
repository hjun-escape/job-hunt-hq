import { describe, it, expect } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { createStore } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { Repository, RepoError, stripUndefined } from "../../src/store/repository";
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
  /** Parts of the methods below. `writeProfile` is handed the database, which only `requireDb` gives. */
  const PARTS = ["constructor", "requireDb", "requireSettings", "guard", "serialize", "writeProfile"];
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
  };

  const open = (state: { canEdit?: boolean; readOnly?: boolean } = {}) => {
    const { db, asked } = watchedDb(createFakeDb());
    const store = createStore({ ready: true, settings, profile, companies: { co_1: company }, applications: { app_1: application }, ...state });
    return { repo: new Repository(db, store, () => NOW), store, asked };
  };

  it("knows of every method whether it writes", () => {
    expect(Object.getOwnPropertyNames(Repository.prototype).sort()).toEqual([...READS, ...PARTS, ...Object.keys(WRITES)].sort());
  });

  // `save = async () => ...` in the class body is a method too, but one that stands on the object itself.
  it("has no method outside the prototype, where the list above would miss it", () => {
    expect(Reflect.ownKeys(new Repository(null, createStore())).map(String).sort()).toEqual(["db", "now", "store", "writeChains"]);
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
    expect(refused).toMatchObject({ code: "read_only", message: "Only the owner and Editors of this tracker can change it." });
    expect(viewer.asked).toEqual([]);
    expect(viewer.store.getState()).toBe(before);
  });

  it.each([["an editor", true], ["a viewer", false]])("tells %s about storage when that is what failed", async (_who, canEdit) => {
    const { repo, asked } = open({ canEdit, readOnly: true });
    await expect(repo.createCompany({ name: "Oakline" })).rejects.toMatchObject({ code: "read_only", message: "Storage is unavailable in this view, so changes cannot be saved." });
    expect(asked).toEqual([]);
  });
});
