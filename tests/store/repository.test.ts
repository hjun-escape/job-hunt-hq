import { describe, it, expect, vi } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { MIGRATIONS } from "../../src/domain/migrate";
import type { Profile, Settings } from "../../src/domain/types";
import { createStore, type Store } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { Repository, RepoError, stripUndefined } from "../../src/store/repository";
import { rowKeys, withKeys } from "../../src/store/rowKeys";
import { deafDb } from "./deafDb";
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
  /** Parts of the methods below. `writeProfile` is handed the database, which only `requireDb` gives. `readStored` and `latest`
   * only read. */
  const PARTS = ["constructor", "requireDb", "requireSettings", "requireProfile", "guard", "serialize", "readStored", "latest", "writeProfile"];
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

describe("a change of the settings or the profile starts from what the storage holds", () => {
  const [SETTINGS, PROFILE] = ["settings/main", "profile/main"];
  const FAIR = { id: "job-fair", label: "Job fair" }, TRAINEE = { id: "trainee", label: "Trainee" };
  const [CA, KR] = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }];
  type Body = Record<string, unknown>;
  const put = (db: DB, path: string, body: object) => db.doc(path).set(body as Body);
  const usual = defaultSettings("America/Toronto", NOW), blank = defaultProfile(NOW);
  const adding = (list: "levels" | "channels", entry: { id: string; label: string }) => (cur: Settings): Partial<Settings> => ({ pickLists: { ...cur.pickLists, [list]: [...cur.pickLists[list], entry] } });

  /** One storage and two windows. A shows the old copy of its browser, which lacks a channel and a phone number that the
   * storage holds, and hears only what the test says. B is a window that has them. */
  async function windows() {
    const real = createFakeDb();
    await put(real, SETTINGS, { ...usual, ...adding("channels", FAIR)(usual) });
    await put(real, PROFILE, { ...blank, phones: [KR] });
    const a = deafDb(real, [SETTINGS, PROFILE]), store = createStore(), other = createStore({ settings: usual, profile: blank });
    startSync(a.db, store, { homeTz: "America/Toronto", now: () => NOW });
    const old = () => { a.copy(SETTINGS, usual); a.copy(PROFILE, blank); };
    old();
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

    it("keeps what the page hears of while it reads, and reads once more for it", async () => {
      const w = await windows();
      w.a.fail(async () => { await add(w.b); await w.a.hear(path); });
      await change(w.repo, one);
      expect([added(w), w.stored(path)]).toEqual([ALL[what], page(w.store)]);
      expect(w.a.asked).toEqual([`get ${path}`, `get ${path}`, `set ${path}`]);
    });

    it("does not read for ever when another window saves something with every read", async () => {
      const w = await windows();
      w.a.fail(...[1, 2, 3, 4, 5].map((n) => async () => { await put(w.real, path, { ...w.stored<Body>(path), updatedAt: `2026-10-0${n}T00:00:00.000Z` }); await w.a.hear(path); }));
      await change(w.repo, one);
      expect(w.stored(path)).toEqual(page(w.store));
      expect(w.a.asked).toEqual([...Array.from({ length: 3 }, () => `get ${path}`), `set ${path}`]);
    });

    it("gives a read that never answers up after ten seconds, so that the next change goes through", async () => {
      const w = await windows(), before = w.stored(path);
      w.a.fail(() => new Promise<void>(() => {}));
      vi.useFakeTimers();
      try {
        const first = change(w.repo, one).catch((e: unknown) => e), next = change(w.repo, two);
        await vi.advanceTimersByTimeAsync(9_999);
        expect([w.stored(path), w.a.asked]).toEqual([before, [`get ${path}`]]);
        await vi.advanceTimersByTimeAsync(1);
        expect(await first).toMatchObject({ code: "not_ready", message: `The ${what} could not be read just now, so nothing was changed. Try again.` });
        await next;
        expect([w.stored(path), vi.getTimerCount()]).toEqual([{ ...(before as Body), ...two, updatedAt: NOW }, 0]);
      } finally { vi.useRealTimers(); }
    });

    it("is not read before the page has any", async () => {
      const w = await windows(), none = new Repository(w.a.db, createStore(), () => NOW);
      await expect(change(none, one)).rejects.toMatchObject({ code: "not_ready", message: expect.stringMatching(/is not loaded yet|are not loaded yet/) });
      expect(w.a.asked).toEqual([]);
    });

    it("is given to a change as the page has it, that same object, when the storage holds the same", async () => {
      const w = await windows();
      await w.a.hear(path);
      const shown = page(w.store);
      expect(await seen(w.repo)).toBe(shown);
    });

    it.each([["has none", undefined], ["has an empty one", {}]])("is given to a change as the page has it when the storage %s", async (_, body) => {
      const w = await windows();
      await w.a.hear(path);
      const shown = page(w.store);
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
      expect(refused).toMatchObject({ code: "not_ready", message: `The ${what} could not be read just now, so nothing was changed. Try again.` });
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
  });

  it("gives the settings to a change as they come in, moved to the new version", async () => {
    const { real, a, repo, store } = await windows(), older = { ...usual, schemaVersion: 0, followUpCadenceDays: 3 };
    MIGRATIONS.push({ to: 1, apply: (s) => ({ ...s, followUpCadenceDays: s.followUpCadenceDays * 7 }) });
    try {
      await put(real, SETTINGS, older);
      let seen: unknown;
      await repo.modifySettings((cur) => { seen = cur; return { displayCurrency: "KRW" }; });
      await put(real, SETTINGS, older);
      await a.hear(SETTINGS);
      expect(seen).toEqual(store.getState().settings);
      expect(seen).toMatchObject({ schemaVersion: 1, followUpCadenceDays: 21 });
    } finally {
      MIGRATIONS.pop();
    }
  });

  it("gives the profile to a change as it comes in, with every part that the pages count on", async () => {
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

    it("stay the same ones through many quick saves that a slow storage shows one after another later", async () => {
      const real = createFakeDb(), store = createStore();
      await put(real, SETTINGS, usual);
      await put(real, PROFILE, { ...blank, phones: [{ label: "KR", value: "" }, { label: "JP", value: "" }] });
      const slow = gatedDb(real);
      await startSync(slow.db, store, { homeTz: "America/Toronto", now: () => NOW }).ready;
      const repo = new Repository(slow.db, store, () => NOW), its = [...rowKeys(phones(store))], seen: unknown[] = [];
      const texts = ["7", "70", "701", "7012", "70123", "701234"];
      for (const text of texts) await repo.modifyProfile(typed(its[0], text));
      const stop = store.subscribe(() => seen.push([phones(store)[0].value, ...rowKeys(phones(store))]));
      await slow.flush();
      stop();
      expect(seen).toEqual(texts.map((text) => [text, ...its]));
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
  });
});
