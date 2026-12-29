import { afterEach, describe, it, expect, vi } from "vitest";
import { createFakeDb, type FakeDb } from "../../src/capabilities/fakeDb";
import { defaultSettings } from "../../src/domain/defaults";
import { buildCompany, buildContact } from "../../src/domain/factories";
import { COLLECTIONS, type CollectionName, type Company, type Settings } from "../../src/domain/types";
import { Repository } from "../../src/store/repository";
import { arrived, asFarAsKnown, createStore, mayCallEmpty, maySayNone, moreMayCome, whenEmpty, whenNone, type Store, type StoreState } from "../../src/store/store";
import { retryOnce, startSync, type SyncHandle } from "../../src/store/sync";
import { newKey, ownGone, removing } from "../../src/store/rowKeys";
import { gapDb, listAnswer, shown } from "./gapDb";
import { watchedDb } from "./watchedDb";

const NOW = "2026-09-11T00:00:00.000Z";
/** What the sync writes on its own is on its way, or done, by then. */
const landed = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
/** Waits until the tracker is ready, and says after 5 seconds what has not come. Without that, a test says only that it took too long. */
async function allHere({ ready }: SyncHandle, store: Store): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => {
      const state = store.getState();
      const missing = [...COLLECTIONS.filter((name) => !arrived(state, name)), ...(["settings", "profile"] as const).filter((name) => !state[name])];
      fail(new Error(missing.length > 0 ? `Not here after 5 seconds: ${missing.join(", ")}.` : "All is here after 5 seconds, and the tracker does not say that it is ready."));
    }, 5000);
  });
  try {
    await Promise.race([ready, late]);
  } finally {
    clearTimeout(timer);
  }
}

describe("the wait for the lists", () => {
  /** A storage that never answers for these. */
  function silentDb(...silent: string[]) {
    const real = createFakeDb(), onSnapshot = () => () => {};
    return {
      doc: (path: string) => (silent.includes(path) ? { ...real.doc(path), onSnapshot } : real.doc(path)),
      collection: (name: string) => (silent.includes(name) ? { ...real.collection(name), onSnapshot } : real.collection(name)),
    } as unknown as FakeDb;
  }
  afterEach(() => { vi.useRealTimers(); });

  it.each<[string, string[], string]>([
    ["the lists", ["prep", "companies"], "Not here after 5 seconds: companies, prep."], ["the settings and the profile", ["settings/main", "profile/main"], "Not here after 5 seconds: settings, profile."],
  ])("ends after 5 seconds and names what has not come: %s", async (_, silent, says) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const store = createStore(), sync = startSync(silentDb(...silent), store, { homeTz: "UTC", now: () => NOW }), said: string[] = [];
    void allHere(sync, store).catch((e: Error) => { said.push(e.message); });
    await vi.advanceTimersByTimeAsync(4999);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(said).toEqual([says]);
    sync.stop();
  });

  it("says so where all has come, and leaves no timer behind where the tracker is ready", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const store = createStore(), sync = startSync(createFakeDb(), store, { homeTz: "UTC", now: () => NOW });
    const here = allHere(sync, store);
    await vi.advanceTimersByTimeAsync(1000);
    expect(vi.getTimerCount()).toBe(0); // before the wait, or this test would take too long itself where a list never comes
    await here;
    const never = expect(allHere({ ...sync, ready: new Promise(() => {}) }, store)).rejects.toThrow("All is here after 5 seconds, and the tracker does not say that it is ready.");
    await vi.advanceTimersByTimeAsync(5000);
    await never;
    sync.stop();
  });
});

describe("startSync", () => {
  it("seeds settings and profile on an empty store and becomes ready", async () => {
    const db = createFakeDb();
    const store = createStore();
    const h = startSync(db, store, { homeTz: "Asia/Seoul", now: () => NOW });
    await allHere(h, store);
    const s = store.getState();
    expect(s.ready).toBe(true);
    expect(s.readOnly).toBe(false);
    expect(s.settings?.homeTz).toBe("Asia/Seoul");
    expect(s.settings?.pickLists.statuses).toHaveLength(13);
    expect(s.profile?.workAuth.KR).toBeDefined();
    expect((await db.doc("settings/main").get()).exists).toBe(true);
    expect((await db.doc("profile/main").get()).exists).toBe(true);
    h.stop();
  });

  it("forgets the rows that were on their way when it stops", async () => {
    const store = createStore(), h = startSync(createFakeDb(), store, { homeTz: "UTC", now: () => NOW });
    await allHere(h, store);
    removing.add(newKey());
    ownGone.add(newKey());
    h.stop();
    expect([removing.size, ownGone.size]).toEqual([0, 0]);
  });

  it("keeps defaults in memory for a viewer who cannot edit, without writing them", async () => {
    // A path hidden by an access rule reads exactly like a missing document, so a viewer below
    // Editor sees profile/main as absent. Seeding it would be refused and flip the page read-only.
    const { db, asked } = watchedDb(createFakeDb(), { refuse: true });
    const store = createStore();
    const onError = vi.fn();
    const h = startSync(db, store, { homeTz: "Asia/Seoul", now: () => NOW, canEdit: false, onError });
    await allHere(h, store);
    const s = store.getState();
    expect(s.ready).toBe(true);
    expect(s.readOnly).toBe(false);
    expect(s.settings?.homeTz).toBe("Asia/Seoul");
    expect(s.profile?.workAuth.KR).toBeDefined();
    await landed();
    expect(asked).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
    h.stop();
  });

  it.each([[true], [false]])("knows when the storage itself has answered for the settings and the profile, also that it has none (may edit: %s)", async (canEdit) => {
    const store = createStore();
    expect(store.getState().settledOnServer).toEqual({ settings: false, profile: false });
    const h = startSync(createFakeDb(), store, { homeTz: "Asia/Seoul", now: () => NOW, canEdit });
    await allHere(h, store);
    expect(store.getState().settledOnServer).toEqual({ settings: true, profile: true });
    h.stop();
  });

  it("knows which of the settings and the profile came from the browser's own copy, and does not take what it has written itself for that", async () => {
    const db = createFakeDb(), store = createStore(), hears = new Map<string, (answer: unknown) => void>();
    const deaf = { ...db, doc: (path: string) => ({ ...db.doc(path), onSnapshot: (next: (answer: unknown) => void) => { hears.set(path, next); return () => {}; } }) } as unknown as DB;
    const h = startSync(deaf, store, { homeTz: "UTC", now: () => NOW });
    const known = () => { const { heldByCopy, settledOnServer } = store.getState(); return [heldByCopy, settledOnServer]; }, each = (settings: boolean, profile: boolean) => ({ settings, profile });
    expect(known()).toEqual([each(false, false), each(false, false)]);
    hears.get("settings/main")!(shown({ ...defaultSettings("UTC", NOW) }, true));
    expect(known()).toEqual([each(true, false), each(false, false)]);
    // The storage says that it has no profile. The page writes the usual one and sees that at once, before the storage has it.
    hears.get("profile/main")!({ id: "main", exists: false, data: () => undefined, metadata: { fromCache: false, hasPendingWrites: false } });
    await landed();
    hears.get("profile/main")!(shown((await db.doc("profile/main").get()).data()!, true, true));
    expect([store.getState().profile?.workAuth.KR, ...known()]).toEqual([expect.anything(), each(true, false), each(false, false)]);
    hears.get("settings/main")!(shown({ ...defaultSettings("UTC", NOW) }, false));
    expect(known()).toEqual([each(true, false), each(true, false)]);
    h.stop();
  });

  it.each([
    ["a viewer", false, []],
    ["an editor", true, ["lease settings/main", "set settings/main"]],
  ])("shows %s settings of an older version as the new one has them, and writes them only for an editor", async (_who, canEdit, writes) => {
    const real = createFakeDb();
    await real.doc("settings/main").set({ ...defaultSettings("UTC", NOW), schemaVersion: 0, followUpCadenceDays: 3 } as unknown as Record<string, unknown>);
    await real.doc("profile/main").set({ name: "Noor Haddad" });
    const { db, asked } = watchedDb(real, { refuse: !canEdit });
    const store = createStore();
    const onError = vi.fn();
    const h = startSync(db, store, { homeTz: "UTC", now: () => NOW, canEdit, onError, migrations: [{ to: 1, apply: (s: Settings) => ({ ...s, followUpCadenceDays: 9 }) }] });
    await allHere(h, store);
    await landed();
    expect(store.getState().settings).toMatchObject({ schemaVersion: 1, followUpCadenceDays: 9 });
    expect(store.getState().readOnly).toBe(false);
    expect(asked).toEqual(writes);
    expect(onError).not.toHaveBeenCalled();
    h.stop();
  });

  it("keeps existing settings and mirrors collection changes live", async () => {
    const db = createFakeDb();
    await db.doc("settings/main").set({ ...defaultSettings("UTC", NOW), homeTz: "America/Toronto" } as unknown as Record<string, unknown>);
    const store = createStore();
    const h = startSync(db, store, { homeTz: "Asia/Seoul", now: () => NOW });
    await allHere(h, store);
    expect(store.getState().settings?.homeTz).toBe("America/Toronto");
    await db.doc("companies/co_1").set({ id: "co_1", name: "Shopify" });
    expect(store.getState().companies.co_1?.name).toBe("Shopify");
    await db.doc("companies/co_1").delete();
    expect(store.getState().companies.co_1).toBeUndefined();
    h.stop();
    await db.doc("companies/co_2").set({ id: "co_2", name: "After stop" });
    expect(store.getState().companies.co_2).toBeUndefined();
  });

  it("keeps the object of the settings while an answer holds the same, since what is worked out for a job is kept by that", async () => {
    const db = createFakeDb(), store = createStore(), now = () => store.getState().settings;
    const put = (settings: object) => db.doc("settings/main").set(structuredClone(settings) as Record<string, unknown>);
    await put({ ...defaultSettings("UTC", NOW), fxRates: { USD: "1.36" } });
    const h = startSync(db, store, { homeTz: "UTC", now: () => NOW });
    await allHere(h, store);
    const first = now();
    await put({ ...defaultSettings("UTC", NOW), fxRates: { USD: 1.36 } });
    expect([now() === first, now()?.fxRates]).toEqual([true, { USD: 1.36 }]);
    await new Repository(db, store, () => NOW).modifySettings(() => ({ displayCurrency: "KRW" }));
    const second = now();
    expect([second === first, second?.displayCurrency]).toEqual([false, "KRW"]);
    await put(second as Settings);
    expect(now()).toBe(second);
    await put({ ...second, displayCurrency: "EUR" });
    expect([now() === second, now()?.displayCurrency]).toEqual([false, "EUR"]);
    h.stop();
  });

  it.each([["a number", 20261220], ["an object", { seconds: 1 }], ["null", null], ["missing", undefined]])("keeps a stored profile whose updatedAt is %s", async (_name, updatedAt) => {
    // Written by hand or by a tool, so other parts can be missing too.
    const db = createFakeDb();
    const written = { name: "Hana Test", phones: [{ label: "CA", value: "1" }], ...(updatedAt === undefined ? {} : { updatedAt }) };
    await db.doc("profile/main").set(written);
    const store = createStore();
    const h = startSync(db, store, { homeTz: "UTC", now: () => NOW });
    await allHere(h, store);
    expect(store.getState().profile).toMatchObject({ name: "Hana Test", phones: [{ label: "CA", value: "1" }], links: [], sensitiveNote: "" });
    expect((await db.doc("profile/main").get()).data()).toEqual(written);
    h.stop();
  });

  it("seeds a profile and settings that have nothing in them", async () => {
    // Asking for a lease on a missing document may leave an empty one behind.
    const db = createFakeDb();
    await db.doc("profile/main").set({});
    await db.doc("settings/main").set({});
    const store = createStore();
    const h = startSync(db, store, { homeTz: "UTC", now: () => NOW });
    await allHere(h, store);
    expect((await db.doc("profile/main").get()).data()).toEqual(store.getState().profile);
    expect(store.getState().profile).toMatchObject({ name: "", phones: [], updatedAt: NOW });
    expect([(await db.doc("settings/main").get()).data(), store.getState().settings]).toEqual([defaultSettings("UTC", NOW), defaultSettings("UTC", NOW)]);
    h.stop();
  });

  // Neither says its version or when it was changed, as a tool or a person can write them.
  it.each<[string, Record<string, unknown>]>([
    ["settings/main", { homeTz: "Asia/Seoul", followUpCadenceDays: 21, pickLists: { channels: [{ id: "job-fair", label: "Job fair" }] } }], ["profile/main", { name: "Noor Haddad", phones: [{ label: "KR", value: "2" }] }],
  ])("leaves %s as another window writes it between the lease and the second look of this one", async (path, written) => {
    const real = createFakeDb();
    const { db, asked } = watchedDb({ ...real, doc: (at: string) => {
      const ref = real.doc(at);
      return at !== path ? ref : { ...ref, acquire: async (lease: Parameters<typeof ref.acquire>[0]) => { const answer = await ref.acquire(lease); await ref.set(written); return answer; } };
    } });
    const store = createStore();
    const h = startSync(db, store, { homeTz: "UTC", now: () => NOW });
    await allHere(h, store);
    await landed();
    expect([real._dump()[path], asked.filter((what) => what.endsWith(path))]).toEqual([written, [`lease ${path}`]]);
    expect(store.getState()[path === "profile/main" ? "profile" : "settings"]).toMatchObject(written);
    h.stop();
  });

  it("marks the store read-only on a terminal subscription error", async () => {
    const db = createFakeDb();
    const broken = {
      ...db,
      collection: (path: string) => {
        const real = db.collection(path);
        return { ...real, onSnapshot: (_next: unknown, error?: (e: DbError) => void) => { error?.({ code: "revoked", message: "gone" }); return () => {}; } } as unknown as CollectionReference;
      },
    } as unknown as DB;
    const store = createStore();
    const errors: string[] = [];
    const h = startSync(broken, store, { homeTz: "UTC", onError: (e) => errors.push(e.code) });
    await allHere(h, store);
    expect(store.getState().readOnly).toBe(true);
    expect(errors).toContain("revoked");
    // Finding 1: fail() must be idempotent (one transition, one onError call) and must
    // seed settings/profile even though every collection subscription died before delivering data.
    expect(errors).toHaveLength(1);
    expect(store.getState().settings).not.toBeNull();
    expect(store.getState().profile).not.toBeNull();
    h.stop();
  });

  it("re-subscribes once after a terminated collection listener, then mirrors data normally", async () => {
    const db = createFakeDb();
    await db.doc("applications/app_1").set({ id: "app_1", title: "SWE" });
    let calls = 0;
    const flaky = {
      ...db,
      collection: (path: string) => {
        const real = db.collection(path);
        if (path !== "applications") return real;
        return {
          ...real,
          onSnapshot: (next: (s: QuerySnapshot) => void, error?: (e: DbError) => void) => {
            calls++;
            if (calls === 1) {
              queueMicrotask(() => error?.({ code: "revoked", message: "boom" }));
              return () => {};
            }
            return real.onSnapshot(next, error);
          },
        } as unknown as CollectionReference;
      },
    } as unknown as DB;
    const store = createStore();
    const errors: string[] = [];
    const h = startSync(flaky, store, { homeTz: "UTC", onError: (e) => errors.push(e.code) });
    await allHere(h, store);
    expect(store.getState().ready).toBe(true);
    expect(store.getState().readOnly).toBe(false);
    expect(store.getState().applications.app_1?.title).toBe("SWE");
    expect(errors).toHaveLength(0);
    expect(calls).toBe(2);
    h.stop();
  });

  it("gives up and fails after a second terminated collection listener", async () => {
    const db = createFakeDb();
    const flaky = {
      ...db,
      collection: (path: string) => {
        const real = db.collection(path);
        if (path !== "applications") return real;
        return {
          ...real,
          onSnapshot: (_next: unknown, error?: (e: DbError) => void) => {
            queueMicrotask(() => error?.({ code: "revoked", message: "boom" }));
            return () => {};
          },
        } as unknown as CollectionReference;
      },
    } as unknown as DB;
    const store = createStore();
    const errors: string[] = [];
    const h = startSync(flaky, store, { homeTz: "UTC", onError: (e) => errors.push(e.code) });
    await allHere(h, store);
    expect(store.getState().readOnly).toBe(true);
    expect(errors).toEqual(["revoked"]);
    h.stop();
  });

  it.each([0, "0", null, undefined])("writes a settings migration once even when two syncs start on the same document, whose version is %j", async (schemaVersion) => {
    const db = createFakeDb();
    const s = defaultSettings("America/Toronto", NOW);
    await db.doc("settings/main").set({ ...s, schemaVersion } as unknown as Record<string, unknown>);
    const bump = [{ to: 1, apply: (x: Settings) => ({ ...x, followUpCadenceDays: x.followUpCadenceDays + 1 }) }];
    const stores = [createStore(), createStore()], syncs = stores.map((store) => startSync(db, store, { homeTz: "America/Toronto", now: () => NOW, migrations: bump }));
    await Promise.all(syncs.map((sync, n) => allHere(sync, stores[n])));
    await vi.waitFor(async () => expect(((await db.doc("settings/main").get()).data() as unknown as Settings).schemaVersion).toBe(1));
    const stored = (await db.doc("settings/main").get()).data() as unknown as Settings;
    expect(stored.schemaVersion).toBe(1);
    expect(stored.followUpCadenceDays).toBe(8);
    syncs.forEach((sync) => sync.stop());
  });

  it("does not seed defaults from a cache-only miss, only from a definitive one", async () => {
    const db = createFakeDb();
    let acquires = 0;
    const cacheMiss: DocumentSnapshot = { id: "main", exists: false, data: () => undefined, metadata: { fromCache: true, hasPendingWrites: false } };
    const wrapped = {
      ...db,
      doc: (path: string) => {
        const real = db.doc(path);
        if (path !== "settings/main") return real;
        return {
          ...real,
          acquire: async (o: AcquireOptions) => { acquires++; return real.acquire(o); },
          onSnapshot: (next: (s: DocumentSnapshot) => void, error?: (e: DbError) => void) => { next(cacheMiss); return real.onSnapshot(next, error); },
        };
      },
    } as unknown as DB;
    const store = createStore();
    const handle = startSync(wrapped, store, { homeTz: "America/Toronto", now: () => NOW });
    await allHere(handle, store);
    expect(acquires).toBe(1); // the definitive miss seeded; the cache-only miss did not
    expect(store.getState().settings?.schemaVersion).toBeTypeOf("number");
    handle.stop();
  });

  it("shows the banner when storage only ever delivers cache-only misses", async () => {
    const db = createFakeDb();
    const cacheMiss: DocumentSnapshot = { id: "main", exists: false, data: () => undefined, metadata: { fromCache: true, hasPendingWrites: false } };
    const wrapped = {
      ...db,
      doc: (path: string) => {
        const real = db.doc(path);
        if (path !== "settings/main") return real;
        return { ...real, onSnapshot: (next: (s: DocumentSnapshot) => void) => { next(cacheMiss); return () => {}; } };
      },
    } as unknown as DB;
    const fired: (() => void)[] = [];
    const store = createStore();
    const errors: string[] = [];
    const handle = startSync(wrapped, store, { homeTz: "America/Toronto", now: () => NOW, onError: (e) => errors.push(e.code), timer: (fn) => { fired.push(fn); return () => { fired.splice(fired.indexOf(fn), 1); }; } });
    expect(store.getState().ready).toBe(false);
    fired[0]?.();
    await allHere(handle, store);
    expect(store.getState()).toMatchObject({ ready: true, readOnly: true });
    expect(store.getState().settings?.schemaVersion).toBeTypeOf("number");
    expect(errors).toEqual(["unavailable"]);
    handle.stop();
  });

  it("cancels the definitive-snapshot timer once a real snapshot arrives", async () => {
    const db = createFakeDb();
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    const cacheMiss: DocumentSnapshot = { id: "main", exists: false, data: () => undefined, metadata: { fromCache: true, hasPendingWrites: false } };
    const wrapped = {
      ...db,
      doc: (path: string) => {
        const real = db.doc(path);
        if (path !== "settings/main") return real;
        return { ...real, onSnapshot: (next: (s: DocumentSnapshot) => void, error?: (e: DbError) => void) => { next(cacheMiss); return real.onSnapshot(next, error); } };
      },
    } as unknown as DB;
    let cancelled = 0;
    const store = createStore();
    const handle = startSync(wrapped, store, { homeTz: "America/Toronto", now: () => NOW, timer: () => () => { cancelled++; } });
    await allHere(handle, store);
    expect(cancelled).toBe(1); // one timer armed by the cache miss on settings, cleared by the definitive snapshot
    expect(store.getState().readOnly).toBe(false);
    handle.stop();
  });

  it("keeps the page writable when a migration write fails", async () => {
    const db = createFakeDb();
    await db.doc("settings/main").set({ ...defaultSettings("America/Toronto", NOW), schemaVersion: 0 } as unknown as Record<string, unknown>);
    const broken = { ...db, doc: (path: string) => { const real = db.doc(path); return path === "settings/main" ? { ...real, acquire: async () => { throw { code: "unavailable", message: "lease down" }; } } : real; } } as unknown as DB;
    const errors: string[] = [];
    const store = createStore();
    const handle = startSync(broken, store, { homeTz: "America/Toronto", now: () => NOW, onError: (e) => errors.push(e.code), migrations: [{ to: 1, apply: (s: Settings) => s }] });
    await allHere(handle, store);
    await vi.waitFor(() => expect(errors).toEqual(["unavailable"]));
    expect(store.getState().readOnly).toBe(false);
    expect(store.getState().settings?.schemaVersion).toBe(1);
    handle.stop();
  });

  it("a cache-only hit after a cache-only miss settles the watchdog", async () => {
    const db = createFakeDb();
    const stored = { ...defaultSettings("America/Toronto", NOW), schemaVersion: 0 } as unknown as Record<string, unknown>;
    await db.doc("settings/main").set(stored);
    const cacheMiss: DocumentSnapshot = { id: "main", exists: false, data: () => undefined, metadata: { fromCache: true, hasPendingWrites: false } };
    const cacheHit: DocumentSnapshot = { id: "main", exists: true, data: () => stored, metadata: { fromCache: true, hasPendingWrites: false } };
    const wrapped = {
      ...db,
      doc: (path: string) => {
        const real = db.doc(path);
        if (path !== "settings/main") return real;
        return {
          ...real,
          onSnapshot: (next: (s: DocumentSnapshot) => void) => {
            next(cacheMiss);
            next(cacheHit);
            return () => {};
          },
        };
      },
    } as unknown as DB;
    const armed: (() => void)[] = [];
    let cancelled = 0;
    const store = createStore();
    const handle = startSync(wrapped, store, {
      homeTz: "America/Toronto",
      now: () => NOW,
      timer: (fn) => { armed.push(fn); return () => { cancelled++; }; },
    });
    await allHere(handle, store);
    expect(store.getState().ready).toBe(true);
    expect(store.getState().readOnly).toBe(false);
    expect(armed).toHaveLength(1); // armed once by the cache-only miss
    expect(cancelled).toBe(1); // settled once by the cache-only hit that followed, never by a definitive snapshot
    handle.stop();
  });

  it("populates the store and becomes ready from a cache-only hit, deferring the migration write", async () => {
    const db = createFakeDb();
    const stored = { ...defaultSettings("America/Toronto", NOW), schemaVersion: 0 } as unknown as Record<string, unknown>;
    await db.doc("settings/main").set(stored);
    const cacheHit: DocumentSnapshot = { id: "main", exists: true, data: () => stored, metadata: { fromCache: true, hasPendingWrites: false } };
    const wrapped = {
      ...db,
      doc: (path: string) => {
        const real = db.doc(path);
        if (path !== "settings/main") return real;
        return { ...real, onSnapshot: (next: (s: DocumentSnapshot) => void) => { next(cacheHit); return () => {}; } };
      },
    } as unknown as DB;
    let armed = 0;
    const store = createStore();
    const handle = startSync(wrapped, store, {
      homeTz: "America/Toronto",
      now: () => NOW,
      migrations: [{ to: 1, apply: (s: Settings) => ({ ...s, followUpCadenceDays: 9 }) }],
      timer: () => { armed++; return () => {}; },
    });
    await allHere(handle, store);
    expect(store.getState().settings?.followUpCadenceDays).toBe(9);
    expect(store.getState().readOnly).toBe(false);
    expect(((await db.doc("settings/main").get()).data() as unknown as Settings).schemaVersion).toBe(0);
    expect(armed).toBe(0);
    handle.stop();
  });
});

describe("a list that sends nothing at all", () => {
  /** A storage that is silent for some paths until `speak`, and the timers of the page. */
  async function boot(...silent: string[]) {
    const real = createFakeDb(), waiting = new Map<string, () => void>(), timers: { fn: () => void; ms: number }[] = [];
    await real.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    await real.doc("profile/main").set({ name: "Noor Haddad" });
    await real.doc("companies/co_1").set({ id: "co_1", name: "Fernway" });
    const mute = <T extends { onSnapshot: unknown }>(path: string, ref: T): T => (!silent.includes(path) ? ref : {
      ...ref, onSnapshot: (...args: unknown[]) => { waiting.set(path, () => (ref.onSnapshot as (...all: unknown[]) => void)(...args)); return () => {}; },
    });
    const db = { doc: (path: string) => mute(path, real.doc(path)), collection: (name: string) => mute(name, real.collection(name)) } as unknown as DB;
    const store = createStore(), errors: string[] = [];
    const handle = startSync(db, store, { homeTz: "America/Toronto", now: () => NOW, onError: (e) => errors.push(e.code), timer: (fn, ms) => { const one = { fn, ms }; timers.push(one); return () => { timers.splice(timers.indexOf(one), 1); }; } });
    const settle = () => new Promise<void>((done) => { setTimeout(done, 0); });
    await settle();
    return { store, errors, timers, handle, speak: async (path: string) => { waiting.get(path)!(); await settle(); }, seen: () => { const { ready, readOnly, fromServer } = store.getState(); return [ready, readOnly, COLLECTIONS.filter((name) => !fromServer[name])]; } };
  }
  const ring = (timers: { fn: () => void }[]) => { const [{ fn }] = timers.splice(0, 1); fn(); };

  it("keeps the page closed for 15 seconds, and then the page opens without it and takes it in once it comes", async () => {
    const { store, errors, timers, handle, speak, seen } = await boot("companies", "prep");
    expect([seen(), timers.map(({ ms }) => ms)]).toEqual([[false, false, ["companies", "prep"]], [15_000]]);
    ring(timers); await handle.ready;
    expect([seen(), store.getState().companies, errors]).toEqual([[true, false, ["companies", "prep"]], {}, []]);
    await speak("companies");
    expect([seen(), Object.keys(store.getState().companies), timers.length]).toEqual([[true, false, ["prep"]], ["co_1"], 0]);
  });
  it("leaves no timer behind once all lists are there, or the page is left", async () => {
    const one = await boot("prep"); await one.speak("prep");
    expect([one.seen(), one.timers.length]).toEqual([[true, false, []], 0]);
    const other = await boot("prep"); other.handle.stop();
    expect(other.timers.length).toBe(0);
  });
  it("opens nothing before the settings and the profile are there", async () => {
    const { timers, speak, seen } = await boot("settings/main", "prep");
    expect([seen()[0], timers.length]).toEqual([false, 0]);
    await speak("settings/main"); expect([seen()[0], timers.length]).toEqual([false, 1]);
    ring(timers); expect(seen()).toEqual([true, false, ["prep"]]);
  });
});

describe("retryOnce", () => {
  it("re-attaches once when the listener errors synchronously and stop() tears down the live listener", () => {
    const events: string[] = [];
    let calls = 0;
    const attach = (onError: (e: DbError) => void) => {
      const n = ++calls;
      if (n === 1) onError({ code: "revoked", message: "" });
      return () => { events.push(`unsub${n}`); };
    };
    const stop = retryOnce(attach, { isStopped: () => false, fail: () => events.push("fail") });
    expect(calls).toBe(2);
    expect(events).toEqual(["unsub1"]);
    stop();
    expect(events).toEqual(["unsub1", "unsub2"]);
  });
  it("gives up through fail() on the second error, synchronous or not", () => {
    const events: string[] = [];
    const attach = (onError: (e: DbError) => void) => { onError({ code: "revoked", message: "" }); return () => { events.push("unsub"); }; };
    retryOnce(attach, { isStopped: () => false, fail: (e) => events.push(`fail:${e.code}`) });
    expect(events).toEqual(["unsub", "fail:revoked"]);
  });
  it("ignores errors after stop", () => {
    let stopped = false;
    let handler: ((e: DbError) => void) | null = null;
    const events: string[] = [];
    const stop = retryOnce((onError) => { handler = onError; return () => {}; }, { isStopped: () => stopped, fail: () => events.push("fail") });
    stop();
    stopped = true;
    handler!({ code: "revoked", message: "" });
    expect(events).toEqual([]);
  });
});

describe("a list that has not arrived", () => {
  /** A storage where the test answers for one collection. Its first answer comes from the cache, and with null
   * for `cached` there is none yet. The subscription of the collection `dead` fails at once. */
  async function slow(name: CollectionName, seed: Record<string, object> = {}, cached: object[] | null = [], dead?: CollectionName) {
    const real = createFakeDb();
    const store = createStore();
    const timers = new Set<() => void>();
    for (const [path, body] of Object.entries({ "settings/main": defaultSettings("America/Toronto", NOW), "profile/main": { name: "Ada" }, ...seed })) await real.doc(path).set(body as Record<string, unknown>);
    let next!: (snap: object) => void;
    let fail!: (e: object) => void;
    let seen: DocumentSnapshot[] = [];
    const say = (fromCache: boolean, docs: DocumentSnapshot[], isDeleting = false) => {
      const answer = listAnswer(docs, seen, fromCache, isDeleting);
      seen = docs;
      next(answer);
    };
    const tell = (fromCache: boolean, ...list: object[]) => say(fromCache, list.map((body) => shown(body, fromCache)));
    const held = {
      ...real.collection(name),
      onSnapshot: (n: typeof next, f: typeof fail) => {
        next = n;
        fail = f;
        seen = [];
        if (cached) tell(true, ...cached);
        return () => {};
      },
    };
    const refused = { onSnapshot: (_next: unknown, f: typeof fail) => { f({ code: "revoked", message: "" }); return () => {}; } };
    const db = { ...real, collection: (n: string) => (n === name ? held : n === dead ? refused : real.collection(n)) } as unknown as FakeDb;
    startSync(db, store, { homeTz: "America/Toronto", now: () => NOW, timer: (fn) => { timers.add(fn); return () => { timers.delete(fn); }; } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return {
      db,
      store,
      /** Ready, read-only, and the lists that have not arrived. */
      state: () => { const s = store.getState(); return [s.ready, s.readOnly, COLLECTIONS.filter((c) => !arrived(s, c))]; },
      tell,
      /** The view as it was, with a write of this page that the storage has not confirmed, or with what is there after one. */
      tellOwn: (fromCache: boolean, body: { id: string; name: string; notes?: string }, isWaiting = true) => say(fromCache, [...seen.filter((d) => d.id !== body.id), shown(body, fromCache, isWaiting)]),
      /** The view as it was, where this record is unconfirmed no more, and a deletion of this page still is. */
      tellConfirmed: (id: string) => say(false, seen.map((d) => (d.id === id ? shown(d.data() as object, false) : d)), true),
      /** The view as it was, without these, which this page has deleted. The storage has not confirmed all of that. */
      tellGone: (...ids: string[]) => say(false, seen.filter((d) => !ids.includes(d.id)), true),
      refuse: () => fail({ code: "permission_denied", message: "" }),
      runOut: () => { [...timers].forEach((fn) => fn()); },
    };
  }
  const fernway = { id: "co_1", name: "Fernway" };
  const oakline = { id: "co_2", name: "Oakline" };

  it("knows of no list before anything answered", () => {
    const state = createStore().getState();
    expect(COLLECTIONS.filter((c) => arrived(state, c))).toEqual([]);
    expect([Object.keys(state.fromServer), Object.keys(state.fromCopy)]).toEqual([COLLECTIONS, COLLECTIONS]);
    expect(state.heard).toEqual(Object.fromEntries([...COLLECTIONS, "settings"].map((c) => [c, 0])));
  });

  it("holds nothing back, makes nothing read-only however long it takes, and arrives with the first real answer", async () => {
    const { state, tell, runOut } = await slow("interviews");
    expect(state()).toEqual([true, false, ["interviews"]]);
    runOut();
    expect(state()).toEqual([true, false, ["interviews"]]);
    tell(false);
    expect(state()).toEqual([true, false, []]);
    tell(true);
    expect(state()).toEqual([true, false, []]);
  });

  it("counts as arrived when the cache has records of it", async () => {
    const { store, tell } = await slow("companies", {}, [fernway]);
    const known = () => { const s = store.getState(); return [arrived(s, "companies"), s.fromCopy.companies, s.fromServer.companies, Object.keys(s.companies)]; };
    expect(known()).toEqual([true, true, false, ["co_1"]]);
    tell(false);
    expect(known()).toEqual([true, true, true, []]);
  });

  it("can be called empty once it has arrived, but one that lost its last record here only once the storage has answered", async () => {
    const { db, store, tell } = await slow("companies", {}, [fernway]), repo = new Repository(db, store);
    const says = () => [whenEmpty(store.getState(), "companies", "None yet."), mayCallEmpty(store.getState(), "companies")];
    const NOT_YET = ["The companies have not arrived yet.", false];
    expect(says()).toEqual(["None yet.", true]);
    await repo.remove("companies", "co_1");
    expect([Object.keys(store.getState().companies), arrived(store.getState(), "companies"), says()]).toEqual([[], true, NOT_YET]);
    await repo.create("companies", buildCompany({ name: "Oakline" }, "co_2", NOW));
    expect(says()).toEqual(["None yet.", true]);
    await repo.remove("companies", "co_2");
    store.setState({ readOnly: true });
    expect(says()).toEqual(["The companies could not be loaded.", false]);
    tell(false);
    expect(says()).toEqual(["None yet.", true]);
  });

  it("lets nobody say that something is not in it before the storage has answered for each list that they look in, nor while a restore runs", async () => {
    const { store, tell } = await slow("companies", {}, [fernway]);
    const none = () => { const s = store.getState(); return [maySayNone(s, "companies"), maySayNone(s, "contacts", "companies"), maySayNone(s, "contacts", "answers")]; };
    // The copy has a company, which is not all of them.
    expect([none(), mayCallEmpty(store.getState(), "companies")]).toEqual([[false, false, true], true]);
    tell(false);
    expect(none()).toEqual([true, true, true]);
    store.setState({ restoring: true });
    expect(none()).toEqual([false, false, false]);
    store.setState({ restoring: false });
    expect(none()).toEqual([true, true, true]);
  });

  it("is not called empty while a restore runs, whoever has answered and whatever is in it", async () => {
    const { store, tell } = await slow("companies", {}, [fernway]);
    const says = () => { const s = store.getState(); return [mayCallEmpty(s, "companies"), mayCallEmpty(s, "contacts"), whenEmpty(s, "contacts", "None yet."), whenEmpty(s, "contacts", "None yet.", "people")]; };
    const RUNS = [false, false, "A restore is running. The contacts show here as they come back.", "A restore is running. The people show here as they come back."];
    expect(says()).toEqual([true, true, "None yet.", "None yet."]);
    store.setState({ restoring: true });
    expect(says()).toEqual(RUNS);
    tell(false, fernway);
    expect(says()).toEqual(RUNS);
    store.setState({ restoring: false });
    expect(says()).toEqual([true, true, "None yet.", "None yet."]);
  });

  it("says that more may come: of the list where that has nothing, and of what matches where it has records", async () => {
    const { store, tell } = await slow("companies");
    const more = () => { const s = store.getState(); return [moreMayCome(s, "companies"), moreMayCome(s, "contacts"), moreMayCome(s, "contacts", "companies")]; };
    // Without a contact there is none, whatever a search has to look in.
    expect(more()).toEqual(["The companies have not arrived yet.", "", ""]);
    tell(true, fernway);
    store.setState({ contacts: { c_1: buildContact({ name: "Noor Haddad", relationshipId: "peer" }, "c_1", NOW) } });
    const SO_FAR = "No matches so far. Not all records have arrived yet.";
    expect(more()).toEqual([SO_FAR, "", SO_FAR]);
    store.setState({ restoring: true });
    expect([more(), moreMayCome(store.getState(), "answers")]).toEqual([[SO_FAR, SO_FAR, SO_FAR], "A restore is running. The answers show here as they come back."]);
    store.setState({ restoring: false });
    tell(false, fernway);
    expect(more()).toEqual(["", "", ""]);
  });

  it("lets a page that looks for something in it say that there is nothing only as far as the storage has said so", async () => {
    const NONE = "No bakery here.", SO_FAR = "No bakery here so far.", LOST = "No bakery here in what could be loaded.";
    /** What a page says before the answer, once the storage has failed, and while a restore runs. */
    const said = (store: Store, say: (state: StoreState) => string) => [{}, { readOnly: true }, { restoring: true }].map((patch) => say({ ...store.getState(), ...patch }));
    const inPlace = (state: StoreState) => whenNone(state, "companies", NONE, { called: "bakeries" }), beside = (state: StoreState) => whenNone(state, "contacts", NONE, { others: ["companies"] });
    const alone = (state: StoreState) => asFarAsKnown(state, NONE, "contacts", "companies"), other = (state: StoreState) => asFarAsKnown(state, NONE, "contacts");
    const BACK = "A restore is running. The bakeries show here as they come back.", CONTACTS = "A restore is running. The contacts show here as they come back.";
    // Without a record it is the list itself that is missing.
    const empty = await slow("companies");
    expect(said(empty.store, inPlace)).toEqual(["The bakeries have not arrived yet.", "The bakeries could not be loaded.", BACK]);
    expect([alone, beside, other].map((say) => said(empty.store, say))).toEqual([[SO_FAR, LOST, SO_FAR], [SO_FAR, LOST, CONTACTS], [NONE, NONE, SO_FAR]]);
    const { store, tell } = await slow("companies", {}, [fernway]);
    expect(said(store, inPlace)).toEqual([SO_FAR, "The latest companies could not be loaded.", BACK]);
    expect([alone, beside, other].map((say) => said(store, say))).toEqual([[SO_FAR, LOST, SO_FAR], [SO_FAR, LOST, CONTACTS], [NONE, NONE, SO_FAR]]);
    tell(false, fernway);
    expect([inPlace, alone, beside].map((say) => said(store, say))).toEqual([[NONE, NONE, BACK], [NONE, NONE, SO_FAR], [NONE, NONE, CONTACTS]]);
  });

  it("has a record whose deletion is refused at every moment either in it or among those that went", async () => {
    const { db, store, tell } = await slow("companies", { "companies/co_1": fernway }, [fernway]);
    const seen = new Set<string>();
    store.subscribe(() => { const s = store.getState(); seen.add([!!s.companies.co_1 && "here", s.gone.companies.has("co_1") && "gone"].filter(Boolean).join(" and ")); });
    // On the platform the view leaves the record out before the deletion is done.
    const refusing = { ...db, doc: (path: string) => ({ ...db.doc(path), delete: async () => { tell(true); throw { code: "quota_exceeded", message: "" }; } }) } as unknown as FakeDb;
    await expect(new Repository(refusing, store).remove("companies", "co_1")).rejects.toMatchObject({ code: "quota_exceeded" });
    expect([[...seen], store.getState().companies.co_1.name, store.getState().gone.companies.size]).toEqual([["here and gone", "gone", "here"], "Fernway", 0]);
  });

  it("is not called empty while its copy was empty too, also when something was added here", async () => {
    const { db, store, tell } = await slow("companies");
    const says = () => whenEmpty(store.getState(), "companies", "None yet.");
    expect(says()).toBe("The companies have not arrived yet.");
    await new Repository(db, store).createCompany({ name: "Oakline" });
    expect(says()).toBe("The companies have not arrived yet.");
    tell(false);
    expect(says()).toBe("None yet.");
  });

  it("counts the cached records of the list that the tracker waited for last", async () => {
    const { state, tell } = await slow("companies", {}, null);
    expect(state()).toEqual([false, false, ["companies"]]);
    tell(true, fernway);
    expect(state()).toEqual([true, false, []]);
  });

  it("says so in the same step as it shows the records", async () => {
    const { store, tell } = await slow("companies");
    const seen: unknown[] = [];
    store.subscribe(() => { const s = store.getState(); seen.push([Object.keys(s.companies), arrived(s, "companies")]); });
    tell(false, fernway);
    expect(seen).toEqual([[["co_1"], true]]);
  });

  it("counts how often it has come in, in the same step as it shows the records, whoever has answered and also when nothing is new, and not for an own unconfirmed write", async () => {
    const { store, tell, tellOwn } = await slow("companies");
    const seen: unknown[] = [], before = store.getState().heard;
    store.subscribe(() => { const { companies, heard } = store.getState(); seen.push([Object.keys(companies), heard.companies - before.companies]); });
    tell(false, fernway);
    tell(false, fernway);
    tell(true, fernway);
    tellOwn(false, oakline);
    expect(seen).toEqual([[["co_1"], 1], [["co_1"], 2], [["co_1"], 3], [["co_1", "co_2"], 3]]);
    expect(store.getState().heard).toEqual({ ...before, companies: before.companies + 3 });
  });

  describe("counts, of what comes in,", () => {
    const media = { ...oakline, name: "Oakline Media" } as unknown as Company, books = { ...fernway, name: "Fernway Books" };
    /** The page has both companies. `heard`: how often the list has brought news since. */
    async function both() {
      const list = await slow("companies"), { db, store, tell } = list;
      tell(false, fernway, oakline);
      const { companies: before } = store.getState().heard;
      return { ...list, repo: new Repository(db, store), heard: () => store.getState().heard.companies - before };
    }
    /** The repository on a storage where `meanwhile` happens before it answers a write, and which then refuses that, with a code. */
    const saving = ({ db, store }: Awaited<ReturnType<typeof both>>, meanwhile: () => void, refusal?: DbErrorCode) => {
      const write = async () => { meanwhile(); if (refusal) throw { code: refusal, message: "" }; };
      return new Repository({ ...db, doc: (path: string) => ({ ...db.doc(path), set: write, delete: write }) } as unknown as FakeDb, store);
    };

    it.each<[string, (list: Awaited<ReturnType<typeof both>>) => Promise<unknown>]>([
      ["that it shows unconfirmed, and then confirmed as a change", async (list) => {
        await saving(list, () => list.tellOwn(false, media)).create("companies", media);
        list.tell(false, fernway, { ...media });
      }],
      ["that it shows unconfirmed, and then confirmed without a change", async (list) => {
        await saving(list, () => list.tellOwn(false, media)).create("companies", media);
        list.tell(false, fernway, media);
      }],
      ["that it shows only confirmed, before the storage has answered", (list) => saving(list, () => list.tell(false, fernway, { ...media })).create("companies", media)],
      ["that it shows only confirmed, some time later", async (list) => { await list.repo.create("companies", media); list.tell(false, fernway, { ...media }); }],
      ["that it shows from the browser's own copy", async (list) => { await list.repo.create("companies", media); list.tell(true, fernway, { ...media }); }],
      ["of which it shows only the last", async (list) => { for (const name of ["Oakline", "Oakline Press"]) await list.repo.create("companies", { ...media, name }); await list.repo.create("companies", media); list.tell(false, fernway, { ...media }); }],
      ["that is a deletion, which it shows unconfirmed, and then confirmed without a change", async (list) => {
        await saving(list, () => list.tellGone("co_2")).remove("companies", "co_2");
        list.tell(false, fernway);
      }],
      ["that is a deletion, which it shows only confirmed, before the storage has answered", (list) => saving(list, () => list.tell(false, fernway)).remove("companies", "co_2")],
      ["that is a deletion, some time later", async (list) => { await list.repo.remove("companies", "co_2"); list.tell(false, fernway); }],
      ["in two records at once", async (list) => { await Promise.all([list.repo.create("companies", media), list.repo.remove("companies", "co_1")]); list.tell(false, { ...media }); }],
    ])("nothing for a write of this page %s", async (_, write) => {
      const list = await both();
      await write(list);
      expect(list.heard()).toBe(0);
      // The same once more is news: another window may have put it back, and nobody can tell.
      list.tell(false, ...Object.values(list.store.getState().companies));
      expect(list.heard()).toBe(1);
    });

    it("one for an answer with a write of this page and one of another window", async () => {
      const list = await both();
      await saving(list, () => list.tellOwn(false, media)).create("companies", media);
      expect(list.heard()).toBe(0);
      list.tell(false, books, { ...media });
      expect([list.heard(), Object.values(list.store.getState().companies).map(({ name }) => name)]).toEqual([1, ["Fernway Books", "Oakline Media"]]);
    });

    it("nothing for two deletions and a save, whichever the storage confirms first, and one for an answer after all of them", async () => {
      const list = await both(), clover = { ...media, id: "co_3", name: "Clover Legal" }, heard = [];
      await saving(list, () => list.tellOwn(false, clover)).create("companies", clover);
      await Promise.all([saving(list, () => list.tellGone("co_2")).remove("companies", "co_2"), saving(list, () => list.tellGone("co_1")).remove("companies", "co_1")]);
      list.tellGone(); // one of them is confirmed
      heard.push(list.heard());
      list.tellConfirmed("co_3");
      heard.push(list.heard());
      for (let n = 0; n < 2; n++) { list.tell(false, clover); heard.push(list.heard()); }
      expect(heard).toEqual([0, 0, 0, 1]);
    });

    const REFUSED: [string, show: (list: Awaited<ReturnType<typeof both>>) => void, write: (repo: Repository) => Promise<unknown>][] = [
      ["a save", (list) => list.tellOwn(false, media), (repo) => repo.create("companies", media)],
      ["a save of something new", (list) => list.tellOwn(false, { ...media, id: "co_3" }), (repo) => repo.create("companies", { ...media, id: "co_3" })],
      ["a deletion", (list) => list.tellGone("co_2"), (repo) => repo.remove("companies", "co_2")],
    ];
    it.each(REFUSED)("nothing for %s that is refused, whether the list is as it was before the storage has answered or after that, also when the echo of one or two other saves comes in between, and one for every answer from then on", async (_, show, write) => {
      const clover = { ...media, id: "co_4", name: "Clover Legal" }, sable = { ...media, id: "co_5", name: "Sable Media" };
      for (const isFirst of [true, false]) for (const others of [[], [clover], [clover, sable]]) {
        const list = await both();
        for (const other of others) await saving(list, () => list.tellOwn(false, other)).create("companies", other);
        // While the other saves come in, the view still shows what this page has asked for: it leaves out a record that is to be deleted.
        const back = () => { for (const { id } of others) list.tellConfirmed(id); list.tell(false, fernway, oakline, ...others); };
        await expect(write(saving(list, () => { show(list); if (isFirst) back(); }, "quota_exceeded"))).rejects.toMatchObject({ code: "quota_exceeded" });
        if (!isFirst) back();
        const heard = [list.heard()];
        list.tell(false, fernway, oakline, ...others);
        expect([isFirst, ...heard, list.heard(), Object.values(list.store.getState().companies).map(({ name }) => name)]).toEqual([isFirst, 0, 1, ["Fernway", "Oakline", ...others.map(({ name }) => name)]]);
      }
    });

    it("one for an answer without a change after a deletion was refused, also while a save is still on its way", async () => {
      const list = await both(), clover = { ...media, id: "co_3" };
      await saving(list, () => list.tellOwn(false, clover)).create("companies", clover);
      await expect(saving(list, () => { list.tellGone("co_2"); list.tellOwn(false, oakline, false); }, "quota_exceeded").remove("companies", "co_2")).rejects.toMatchObject({ code: "quota_exceeded" });
      expect(list.heard()).toBe(0);
      list.tellOwn(false, clover); // the same object, so no change
      expect(list.heard()).toBe(1);
    });

    it.each(REFUSED)("one when %s is refused and another window has changed another record", async (_, show, write) => {
      const list = await both();
      await expect(write(saving(list, () => { show(list); list.tell(false, books, oakline); }, "quota_exceeded"))).rejects.toMatchObject({ code: "quota_exceeded" });
      expect(list.heard()).toBe(1);
    });

    it.each<[string, object[]]>([["changed", [fernway, { ...oakline, notes: "Called" }]], ["deleted", [fernway]]])("one for a record that another window has %s while a save of it was on its way", async (_, then) => {
      const list = await both();
      await expect(saving(list, () => list.tellOwn(false, media), "quota_exceeded").create("companies", media)).rejects.toMatchObject({ code: "quota_exceeded" });
      list.tell(false, ...then);
      expect(list.heard()).toBe(1);
    });

    it.each<[string, boolean]>([["the browser's own copy", true], ["the storage", false]])("one for the first answer of a subscription that begins again after it failed, from %s, and nothing for the one that then shows a save from before that confirmed", async (_, fromCache) => {
      const { db, store, tell, refuse } = await slow("companies", {}, null);
      tell(false, fernway, oakline);
      const { companies: before } = store.getState().heard, heard = () => store.getState().heard.companies - before;
      await new Repository(db, store).create("companies", media);
      refuse();
      tell(fromCache, fernway, oakline); // each record is new to this subscription, and nobody can tell what was missed
      expect(heard()).toBe(1);
      tell(false, fernway, { ...media });
      expect(heard()).toBe(1);
      tell(false, fernway, { ...media });
      expect(heard()).toBe(2);
    });

    it.each<[string, (list: Awaited<ReturnType<typeof both>>) => Promise<unknown>, object[]]>([
      ["a save that was refused", (list) => saving(list, () => {}, "quota_exceeded").create("companies", media), [fernway, media]],
      ["a deletion that was refused", (list) => saving(list, () => {}, "quota_exceeded").remove("companies", "co_2"), [fernway]],
    ])("one for the same from another window as %s", async (_, write, then) => {
      const list = await both();
      await expect(write(list)).rejects.toMatchObject({ code: "quota_exceeded" });
      list.tell(false, ...then);
      expect(list.heard()).toBe(1);
    });

    it("one for a save that was refused while the one before it is still on its way into the list, and none for that", async () => {
      const list = await both(), press = { ...media, name: "Oakline Press" };
      await list.repo.create("companies", media);
      await expect(saving(list, () => {}, "quota_exceeded").create("companies", press)).rejects.toMatchObject({ code: "quota_exceeded" });
      list.tell(false, fernway, { ...media });
      expect(list.heard()).toBe(0);
      list.tell(false, fernway, press);
      expect(list.heard()).toBe(1);
    });

    it.each<[string, object[], object[]]>([["saved", [fernway, media], [fernway, oakline]], ["deleted", [fernway], [fernway, oakline]]])("each time that another window does again what this page has %s, once that has come in", async (what, done, before) => {
      const list = await both();
      await (what === "saved" ? list.repo.create("companies", media) : list.repo.remove("companies", "co_2"));
      list.tell(false, ...done);
      expect(list.heard()).toBe(0);
      list.tell(false, ...before);
      list.tell(false, ...done);
      expect(list.heard()).toBe(2);
    });

    it("also what another window does again after a write of this page was confirmed without a change", async () => {
      const list = await both();
      await saving(list, () => list.tellOwn(false, media)).create("companies", media);
      list.tell(false, fernway, media);
      list.tell(false, fernway, oakline);
      list.tell(false, fernway, { ...media });
      expect(list.heard()).toBe(2);
    });

    it.each<[string, (list: Awaited<ReturnType<typeof both>>, meanwhile: () => void) => Promise<unknown>, object[]]>([
      ["save", (list, meanwhile) => saving(list, () => { list.tellOwn(false, media); meanwhile(); }).create("companies", media), [fernway, media]],
      ["deletion", (list, meanwhile) => saving(list, () => { list.tellGone("co_2"); meanwhile(); }).remove("companies", "co_2"), [fernway]],
    ])("one for every answer without a change that follows the one in which a %s of this page is unconfirmed no more, whether the storage has answered that by then or not", async (_, write, then) => {
      for (const isFirst of [true, false]) {
        const list = await both(), heard: number[] = [];
        // The same objects each time, so that no answer names a change: only the first of them says something of this page's write.
        const more = () => { heard.push(list.heard()); for (let n = 0; n < 3; n++) { list.tell(false, ...then); heard.push(list.heard()); } };
        await write(list, () => { if (isFirst) more(); });
        if (!isFirst) more();
        expect([isFirst, heard]).toEqual([isFirst, [0, 0, 1, 2]]);
      }
    });

    it("one for an answer without a change while a save of this page is still on its way, and none for its end", async () => {
      const list = await both();
      await saving(list, () => list.tellOwn(false, media)).create("companies", media);
      list.tellOwn(false, media); // another window may have put something back
      expect(list.heard()).toBe(1);
      list.tell(false, fernway, media);
      expect(list.heard()).toBe(1);
    });

    it("one for what another window stores after the last write of this page was shown, also where this page had stored the same before that", async () => {
      const list = await both(), press = { ...media, name: "Oakline Press" };
      for (const body of [media, press, media]) await list.repo.create("companies", body);
      list.tell(false, fernway, { ...media });
      expect(list.heard()).toBe(0);
      list.tell(false, fernway, press);
      expect(list.heard()).toBe(1);
    });

    it("one for another record while a deletion is on its way and the list still has that one, and none for the deletion", async () => {
      const list = await both();
      await saving(list, () => list.tell(false, books, oakline)).remove("companies", "co_2");
      expect(list.heard()).toBe(1);
      list.tell(false, books);
      expect(list.heard()).toBe(1);
    });

    it("one for a deletion by another window, and for any change of a record that this page has saved", async () => {
      const list = await both();
      await list.repo.create("companies", media);
      list.tell(false, fernway, { ...media, notes: "Called" });
      expect(list.heard()).toBe(1);
      list.tell(false, fernway);
      expect(list.heard()).toBe(2);
    });
  });

  it("counts nothing that this page does itself", async () => {
    const { db, store, tell } = await slow("companies"), repo = new Repository(db, store);
    tell(false, fernway);
    const { heard } = store.getState();
    store.wrote({ list: "companies", id: "co_1", step: "deleting" });
    tell(false); // the view leaves it out before the storage has answered
    const names = () => Object.values(store.getState().companies).map(({ name }) => name);
    store.wrote({ list: "companies", id: "co_1", step: "kept" });
    expect(names()).toEqual(["Fernway"]);
    const { id } = await repo.createCompany({ name: "Oakline" });
    await repo.update("companies", id, { size: "20" });
    expect(names()).toEqual(["Fernway", "Oakline"]);
    await repo.remove("companies", id);
    expect([names(), store.getState().heard]).toEqual([["Fernway"], heard]);
  });

  it("does not take a job that was added here for the whole list", async () => {
    const { db, store, state, tell } = await slow("applications");
    const made = await new Repository(db, store).createApplication({ companyId: "co_1", title: "Data Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved" });
    expect([Object.keys(store.getState().applications), state()]).toEqual([[made.id], [true, false, ["applications"]]]);
    tell(true, made);
    expect(state()).toEqual([true, false, ["applications"]]);
    tell(false, made);
    expect(state()).toEqual([true, false, []]);
  });

  it("leaves a tracker writable whose prep list is empty in the cache", async () => {
    const { db, store, state, runOut } = await slow("prep", { "applications/app_1": { id: "app_1", title: "Data Engineer" } });
    runOut();
    const made = await new Repository(db, store).createCompany({ name: "Fernway" });
    expect([state(), store.getState().applications.app_1?.title, store.getState().companies[made.id]?.name]).toEqual([[true, false, ["prep"]], "Data Engineer", "Fernway"]);
  });

  it("stays away after its subscription failed, and the others do not", async () => {
    const { state, refuse } = await slow("contacts");
    refuse();
    refuse();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state()).toEqual([true, true, ["contacts"]]);
  });

  it("stays known when its subscription ends, begins again and fails", async () => {
    const { state, tell, refuse } = await slow("companies", {}, [fernway]);
    tell(false, fernway);
    refuse();
    expect(state()).toEqual([true, false, []]);
    refuse();
    expect(state()).toEqual([true, true, []]);
  });

  it("keeps its records when its subscription begins again with an empty answer from the cache, until the storage answers", async () => {
    const { store, tell, refuse } = await slow("companies");
    const shown = () => { const s = store.getState(); return [Object.keys(s.companies), arrived(s, "companies")]; };
    tell(false, fernway);
    refuse(); // it begins again, and the cache answers with nothing
    expect(shown()).toEqual([["co_1"], true]);
    tell(true);
    expect(shown()).toEqual([["co_1"], true]);
    tell(false);
    expect(shown()).toEqual([[], true]);
  });

  it("keeps the records that an answer from the cache leaves out, and takes the ones that are in it", async () => {
    const { store, tell, refuse } = await slow("companies");
    const names = () => Object.values(store.getState().companies).map((c) => c.name);
    tell(false, fernway, oakline);
    refuse(); // it begins again
    tell(true, { id: "co_2", name: "Oakline Media" }); // the first page of a longer list
    expect(names()).toEqual(["Fernway", "Oakline Media"]);
    tell(false, { id: "co_2", name: "Oakline Media" });
    expect(names()).toEqual(["Oakline Media"]);
  });

  it("takes away what a subscription showed and then reports as gone, also from the cache", async () => {
    const { store, tell, refuse } = await slow("companies");
    const ids = () => Object.keys(store.getState().companies);
    tell(false, fernway, oakline);
    tell(true, fernway);
    expect(ids()).toEqual(["co_1"]);
    refuse(); // it begins again with nothing, which says nothing about Fernway
    expect(ids()).toEqual(["co_1"]);
  });

  it.each<[string, boolean]>([["with a connection", false], ["during a gap", true]])("drops an unconfirmed record that was shown %s when the subscription begins again without it", async (_, fromCache) => {
    const { store, tell, tellOwn, refuse } = await slow("companies");
    const ids = () => Object.keys(store.getState().companies);
    tell(false, fernway);
    tellOwn(fromCache, oakline);
    tellOwn(fromCache, oakline); // still on its way
    expect(ids()).toEqual(["co_1", "co_2"]);
    refuse();
    expect(ids()).toEqual(["co_1"]);
  });

  it("puts a known record back as it was when its unconfirmed change is gone after the subscription began again", async () => {
    const { store, tell, tellOwn, refuse } = await slow("companies");
    const names = () => Object.values(store.getState().companies).map((c) => c.name);
    tell(false, fernway);
    tellOwn(true, { id: "co_1", name: "Fernway Books" });
    tellOwn(true, { id: "co_1", name: "Fernway Press" });
    expect(names()).toEqual(["Fernway Press"]);
    refuse();
    expect(names()).toEqual(["Fernway"]);
  });

  it.each<[string, (list: Awaited<ReturnType<typeof slow>>) => void]>([
    ["the same subscription leaves it out", ({ tell }) => tell(true, fernway)],
    ["the subscription begins again without it", ({ refuse }) => refuse()],
    ["the view shows it confirmed and the subscription begins again without it", ({ tell, refuse }) => { tell(true, fernway, oakline); refuse(); }],
  ])("keeps a record that was saved here when %s, until the storage answers", async (_, leaveOut) => {
    const list = await slow("companies");
    const ids = () => Object.keys(list.store.getState().companies);
    list.tell(false, fernway);
    list.tellOwn(true, oakline);
    await new Repository(list.db, list.store).create("companies", oakline as Company);
    leaveOut(list);
    expect(ids()).toEqual(["co_1", "co_2"]);
    list.tell(false, fernway);
    expect(ids()).toEqual(["co_1"]);
  });

  it.each<[string, (list: Awaited<ReturnType<typeof slow>>) => void]>([
    ["leaves it out", ({ tell }) => tell(true, fernway)],
    ["begins again without it", ({ refuse }) => refuse()],
  ])("keeps a record that was saved here when more answers still show it unconfirmed and the next one %s", async (_, leaveOut) => {
    for (const more of [1, 3]) {
      const list = await slow("companies");
      const names = () => Object.values(list.store.getState().companies).map((c) => c.name);
      list.tell(false, fernway);
      list.tellOwn(true, oakline);
      await new Repository(list.db, list.store).create("companies", oakline as Company);
      for (let n = 0; n < more; n++) list.tellOwn(true, { ...oakline });
      expect(names()).toEqual(["Fernway", "Oakline"]);
      leaveOut(list);
      list.tell(true, fernway);
      expect(names()).toEqual(["Fernway", "Oakline"]);
      list.tell(false, fernway);
      expect(names()).toEqual(["Fernway"]);
    }
  });

  it("puts a record back as it was saved here when a later change of it is refused, however long the view shows it unconfirmed", async () => {
    const { db, store, tell, tellOwn } = await slow("companies");
    const names = () => Object.values(store.getState().companies).map((c) => c.name);
    tell(false, fernway);
    tellOwn(true, { id: "co_1", name: "Fernway Books" });
    await new Repository(db, store).create("companies", { id: "co_1", name: "Fernway Books" } as Company);
    tellOwn(true, { id: "co_1", name: "Fernway Books" });
    tellOwn(true, { id: "co_1", name: "Fernway Press" }); // and this one is refused
    expect(names()).toEqual(["Fernway Press"]);
    tell(true);
    expect(names()).toEqual(["Fernway Books"]);
  });

  /** The names on the page, and the note of Fernway. A record comes in whole, so one without a note holds an empty one. */
  const onPage = (store: Awaited<ReturnType<typeof slow>>["store"]) => {
    const { companies } = store.getState();
    return [Object.values(companies).map((c) => c.name), companies.co_1?.notes || undefined];
  };
  const called = { ...fernway, notes: "Called", updatedAt: "2026-09-12T10:00:00.000Z" };

  it("keeps a record that was saved here when a later change of it is refused after the view had left it out", async () => {
    const { db, store, tell, tellOwn } = await slow("companies"), repo = new Repository(db, store);
    tell(false, fernway);
    tellOwn(true, oakline);
    await repo.create("companies", oakline as Company);
    tell(true, fernway); // the copy does not have Oakline yet
    for (let n = 0; n < 2; n++) {
      tellOwn(true, { ...oakline, name: "Oakline Media" });
      expect(onPage(store)[0]).toEqual(["Fernway", "Oakline Media"]);
      tell(true, fernway); // refused
      expect(onPage(store)[0]).toEqual(["Fernway", "Oakline"]);
    }
    expect(await repo.update("companies", "co_2", { name: "Oakline Press" })).toMatchObject({ name: "Oakline Press" });
    for (const fromCache of [false, true]) { // the storage itself says that it is gone, and so it stays gone
      tell(fromCache, fernway);
      expect(onPage(store)[0]).toEqual(["Fernway"]);
    }
  });

  it("keeps a known record that the subscription has not shown since it began again when a change of it is refused", async () => {
    const { store, tell, tellOwn, refuse } = await slow("companies");
    tell(false, fernway, oakline);
    refuse(); // it begins again, and the cache answers with nothing
    for (const name of ["Fernway Books", "Fernway Press"]) tellOwn(true, { id: "co_1", name });
    tell(true);
    expect(onPage(store)[0]).toEqual(["Fernway", "Oakline"]);
    // Once it has shown the record confirmed, it can say that it is gone.
    tell(true, fernway);
    tellOwn(true, { id: "co_1", name: "Fernway Books" });
    tell(true);
    expect(onPage(store)[0]).toEqual(["Oakline"]);
  });

  it.each<[string, (list: Awaited<ReturnType<typeof slow>>) => void]>([
    ["at once", () => {}],
    ["after more answers with the change unconfirmed", ({ tellOwn }) => { tellOwn(true, { ...called }); tellOwn(true, { ...called }); }],
    ["after the subscription began again", ({ refuse }) => refuse()],
    ["after a later change was refused", ({ tellOwn }) => tellOwn(true, { ...called, notes: "Called twice" })],
  ])("keeps a change that was saved here when the cache answers without it %s, and the next change keeps it too", async (_, first) => {
    const list = await slow("companies"), { db, store, tell, tellOwn } = list, repo = new Repository(db, store);
    tell(false, fernway);
    tellOwn(true, called);
    await repo.create("companies", called as Company);
    first(list);
    for (let n = 0; n < 3; n++) {
      tell(true, { name: "Fernway", id: "co_1" }); // as it was before, from a copy that is behind
      expect(onPage(store)).toEqual([["Fernway"], "Called"]);
    }
    await repo.update("companies", "co_1", { name: "Fernway Books" });
    expect((await db.doc("companies/co_1").get()).data()).toMatchObject({ name: "Fernway Books", notes: "Called" });
    // Neither what was there first nor the change before the last one comes back.
    for (const behind of [fernway, called]) {
      tell(true, behind);
      expect(onPage(store)).toEqual([["Fernway Books"], "Called"]);
    }
    tell(false, fernway); // what the storage itself says counts
    expect(onPage(store)).toEqual([["Fernway"], undefined]);
    tell(true, called);
    expect(onPage(store)).toEqual([["Fernway"], "Called"]);
  });

  it("keeps a change that was saved here when no answer has shown it, and when the copy is from before all that this page knows", async () => {
    const { db, store, tell, refuse } = await slow("companies"), repo = new Repository(db, store, () => called.updatedAt);
    const met = { ...fernway, notes: "Met", updatedAt: "2026-09-11T10:00:00.000Z" };
    await db.doc("companies/co_1").set(met);
    tell(false, met);
    await repo.update("companies", "co_1", { notes: "Called" });
    refuse();
    tell(true, { ...fernway, notes: "New", updatedAt: "2026-09-10T10:00:00.000Z" });
    expect(onPage(store)).toEqual([["Fernway"], "Called"]);
  });

  it("takes a newer record from the cache than the one that was saved here", async () => {
    const { db, store, tell, tellOwn } = await slow("companies");
    tell(false, fernway);
    tellOwn(true, called);
    await new Repository(db, store).create("companies", called as Company);
    tell(true, { ...fernway, notes: "Met", updatedAt: "2026-09-12T11:00:00.000Z" });
    expect(onPage(store)).toEqual([["Fernway"], "Met"]);
  });

  it.each<[string, (list: Awaited<ReturnType<typeof slow>>, save: () => Promise<unknown>) => Promise<void>]>([
    ["after the repository has heard of it", async ({ tell }, save) => { await save(); tell(true, { ...called }); }],
    ["before the repository has heard of it", async ({ tell }, save) => { tell(true, { ...called }); await save(); }],
    ["by the storage itself", async ({ tell }, save) => { await save(); tell(false, { ...called }); }],
  ])("takes whatever the cache says of a record once its change was shown confirmed %s", async (_, confirm) => {
    for (const later of [[fernway], []]) {
      const list = await slow("companies");
      list.tell(false, fernway);
      list.tellOwn(true, called);
      await confirm(list, () => new Repository(list.db, list.store).create("companies", called as Company));
      expect(onPage(list.store)).toEqual([["Fernway"], "Called"]);
      list.tell(true, ...later);
      expect(onPage(list.store)).toEqual([later.map((c) => c.name), undefined]);
    }
  });

  it("takes a record that was put back past the repository to what stood there before", async () => {
    const { db, store, tell, tellOwn } = await slow("companies");
    tell(false, fernway);
    await new Repository(db, store).create("companies", called as Company);
    tell(true, fernway);
    expect(onPage(store)).toEqual([["Fernway"], "Called"]);
    tellOwn(true, { ...fernway });
    tell(true, { ...fernway });
    expect(onPage(store)).toEqual([["Fernway"], undefined]);
  });

  it.each<[string, object[]]>([["still has it", [fernway, oakline]], ["says that it is gone, and it comes back later", [oakline]]])("does not bring back a record that was deleted here when the cache has it, until the storage %s", async (_, list) => {
    const { db, store, tell, refuse } = await slow("companies");
    const names = () => onPage(store)[0];
    tell(false, fernway, oakline);
    await new Repository(db, store).remove("companies", "co_1");
    tell(true, fernway, oakline);
    expect(names()).toEqual(["Oakline"]);
    refuse(); // it begins again
    tell(true, called, oakline); // as it was some time before that
    expect(names()).toEqual(["Oakline"]);
    tell(false, ...list);
    expect(names()).toEqual(list.map((c) => (c as typeof fernway).name));
    tell(true, fernway, oakline);
    expect([...names()!].sort()).toEqual(["Fernway", "Oakline"]);
  });

  /** The repository, where `meanwhile` happens after a deletion was asked for and before the storage has answered. With a
   * code, the storage refuses it. */
  function deleting({ db, store }: Awaited<ReturnType<typeof slow>>, meanwhile: () => void, refusal?: DbErrorCode) {
    const doc = (path: string) => {
      const ref = db.doc(path);
      return { ...ref, delete: async () => { meanwhile(); if (refusal) throw { code: refusal, message: "" }; await ref.delete(); } };
    };
    return new Repository({ ...db, doc } as unknown as FakeDb, store);
  }

  it.each<[string, boolean]>([["with a connection", false], ["during a gap", true]])("does not bring back a record that the view left out before its deletion was done, %s, when the cache answers from behind", async (_, fromCache) => {
    const list = await slow("companies"), { store, tell, refuse } = list, names = () => onPage(store)[0];
    tell(false, fernway, oakline);
    const repo = deleting(list, () => tell(fromCache, oakline));
    await repo.remove("companies", "co_1");
    expect(names()).toEqual(["Oakline"]);
    tell(true, fernway, oakline);
    expect(names()).toEqual(["Oakline"]);
    await expect(repo.update("companies", "co_1", { notes: "Called" })).rejects.toMatchObject({ code: "not_found" });
    refuse(); // it begins again
    tell(true, called, oakline);
    expect(names()).toEqual(["Oakline"]);
    tell(false, fernway, oakline); // what the storage itself says counts
    expect(names()).toEqual(["Fernway", "Oakline"]);
  });

  it.each<[string, (list: Awaited<ReturnType<typeof slow>>) => void]>([
    ["is told nothing", () => {}],
    ["has shown both", ({ tellOwn, tell }) => { tellOwn(true, oakline); tell(true, fernway); }],
  ])("does not keep a record that was added and deleted here in one gap when the view %s", async (_, shows) => {
    const list = await slow("companies"), { store, tell } = list, names = () => onPage(store)[0];
    tell(false, fernway);
    const repo = deleting(list, () => shows(list));
    await repo.create("companies", oakline as Company);
    await repo.remove("companies", "co_2");
    for (const docs of [[fernway, oakline], [fernway]]) {
      tell(true, ...docs);
      expect(names()).toEqual(["Fernway"]);
    }
  });

  it("shows a record as gone as soon as its deletion begins, also one that was saved here and that no answer has shown confirmed", async () => {
    const list = await slow("companies"), { store, tell, tellOwn } = list, names = () => onPage(store)[0];
    tell(false, fernway);
    tellOwn(true, oakline);
    const seen: unknown[] = [];
    const repo = deleting(list, () => { tell(true, fernway); seen.push(names()); });
    await repo.create("companies", oakline as Company);
    expect(names()).toEqual(["Fernway", "Oakline"]);
    await repo.remove("companies", "co_2");
    expect([seen, names()]).toEqual([[["Fernway"]], ["Fernway"]]);
  });

  it.each<[string, (list: Awaited<ReturnType<typeof slow>>) => void, after?: (list: Awaited<ReturnType<typeof slow>>) => void]>([
    ["is told nothing", () => {}],
    ["leaves it out and says no more", ({ tell }) => tell(true, oakline)],
    ["leaves it out, with a connection, and says no more", ({ tell }) => tell(false, oakline)],
    ["leaves it out and then shows it as it was before", ({ tell }) => { tell(true, oakline); tell(true, fernway, oakline); }],
    ["begins again in between", ({ refuse }) => refuse()],
    ["leaves it out, and does so once more after that", ({ tellGone }) => tellGone("co_1"), ({ tellGone }) => tellGone()],
  ])("leaves a record as it was saved here when its deletion is refused and the view %s", async (_, view, after) => {
    const list = await slow("companies"), { db, store, tell } = list;
    tell(false, fernway, oakline);
    await new Repository(db, store).create("companies", called as Company);
    await expect(deleting(list, () => view(list), "quota_exceeded").remove("companies", "co_1")).rejects.toMatchObject({ code: "quota_exceeded" });
    const there = () => [[...onPage(store)[0] ?? []].sort(), onPage(store)[1]];
    expect(there()).toEqual([["Fernway", "Oakline"], "Called"]);
    after?.(list);
    for (const docs of [[fernway, oakline], [oakline, fernway]]) {
      tell(true, ...docs); // a copy that is behind
      expect(there()).toEqual([["Fernway", "Oakline"], "Called"]);
    }
    await deleting(list, () => {}).remove("companies", "co_1");
    tell(true, fernway, oakline);
    expect(there()).toEqual([["Oakline"], undefined]);
  });

  it("does not bring back a record whose deletion was refused here when another window has deleted it since, nothing of this page is on its way any more, and the cache answers", async () => {
    const list = await slow("companies"), { store, tell, tellGone } = list;
    tell(false, fernway, oakline);
    await expect(deleting(list, () => tellGone("co_1"), "quota_exceeded").remove("companies", "co_1")).rejects.toMatchObject({ code: "quota_exceeded" });
    // Nothing of this page is on its way any more, so the storage itself says here that the record is gone.
    for (const fromCache of [false, true]) {
      tell(fromCache, oakline);
      expect([fromCache, onPage(store)[0]]).toEqual([fromCache, ["Oakline"]]);
    }
  });

  it("keeps a newer edit that it shows unconfirmed when the deletion of that record is refused", async () => {
    const list = await slow("companies"), { store, tell, tellOwn } = list;
    tell(false, called);
    const editing = () => tellOwn(true, { ...called, notes: "Called twice" });
    await expect(deleting(list, editing, "quota_exceeded").remove("companies", "co_1")).rejects.toMatchObject({ code: "quota_exceeded" });
    expect(onPage(store)).toEqual([["Fernway"], "Called twice"]);
  });

  it("takes a record that comes back from this page after it was deleted here, and not an older copy of it", async () => {
    const list = await slow("companies"), { store, tell } = list;
    tell(false, fernway);
    const repo = deleting(list, () => tell(true));
    await repo.remove("companies", "co_1");
    await repo.create("companies", called as Company); // as Undo does
    tell(true, fernway);
    expect(onPage(store)).toEqual([["Fernway"], "Called"]);
    tell(true, called);
    expect(onPage(store)).toEqual([["Fernway"], "Called"]);
  });

  it("lets a known record go that the same subscription leaves out while a change of it is not saved", async () => {
    const { store, tell, tellOwn } = await slow("companies");
    tell(false, fernway, oakline);
    for (const name of ["Fernway Books", "Fernway Press"]) tellOwn(true, { id: "co_1", name });
    tell(true, oakline); // another window has deleted it
    expect(Object.keys(store.getState().companies)).toEqual(["co_2"]);
  });

  it("lets a record that was saved here go when it was deleted here, or when the view showed it confirmed before it left it out", async () => {
    for (const gone of ["here", "elsewhere"]) {
      const { db, store, tell, tellOwn } = await slow("companies"), repo = new Repository(db, store);
      const ids = () => Object.keys(store.getState().companies);
      tell(false, fernway);
      tellOwn(true, oakline);
      await repo.create("companies", oakline as Company);
      tellOwn(true, { ...oakline });
      if (gone === "here") await repo.remove("companies", "co_2");
      else tell(true, fernway, oakline);
      tell(true, fernway);
      expect([gone, ids()]).toEqual([gone, ["co_1"]]);
      tell(true, fernway);
      expect([gone, ids()]).toEqual([gone, ["co_1"]]);
    }
  });

  // What is worked out for each job is kept by its object, see `oncePerJob`.
  it("keeps the object of each record in which nothing has changed, whoever answers", async () => {
    const { store, tell } = await slow("companies"), now = () => { const { co_1, co_2 } = store.getState().companies; return [co_1, co_2]; };
    tell(false, fernway, oakline);
    const [one, two] = now();
    for (const fromCache of [false, true]) {
      tell(fromCache, { name: "Fernway", id: "co_1" }, { ...oakline });
      expect(now().map((record, n) => record === [one, two][n])).toEqual([true, true]);
    }
    tell(false, { ...fernway }, { ...oakline, name: "Oakline Media" });
    expect([now()[0] === one, now()[1].name]).toEqual([true, "Oakline Media"]);
  });

  it("keeps the object also of a record that the page has saved here, or that it goes back to", async () => {
    const { db, store, tell, tellOwn, refuse } = await slow("companies"), now = () => store.getState().companies.co_1;
    tell(false, fernway);
    await new Repository(db, store).create("companies", called as Company);
    const saved = now();
    tellOwn(true, { ...called });
    tell(false, { ...called });
    expect([now().notes, now() === saved]).toEqual(["Called", true]);
    refuse(); // it begins again with nothing, so the page has what is known
    expect([now().notes, now() === saved]).toEqual(["Called", true]);
  });

  it("does not show a company that was saved here among the contacts when those come in again from the cache", async () => {
    const { db, store, tell } = await slow("contacts"), noor = { id: "ct_1", name: "Noor Haddad" };
    tell(false, noor);
    await new Repository(db, store).create("companies", fernway as unknown as Company);
    tell(true, noor);
    expect([Object.keys(store.getState().contacts), Object.keys(store.getState().companies)]).toEqual([["ct_1"], ["co_1"]]);
  });

  it("counts the cached records of a list that answers after another one has failed", async () => {
    const { store, state, tell } = await slow("interviews", {}, null, "contacts");
    expect(state()).toEqual([true, true, ["contacts", "interviews"]]);
    tell(true);
    expect(state()).toEqual([true, true, ["contacts", "interviews"]]);
    tell(true, { id: "iv_1" });
    expect(state()).toEqual([true, true, ["contacts"]]);
    expect([store.getState().fromCopy.interviews, store.getState().fromServer.interviews]).toEqual([true, false]);
  });

  it("does not take a job that was added here for the browser's own copy after a list has failed either", async () => {
    const { db, store, state, tell, refuse } = await slow("applications");
    const made = await new Repository(db, store).createApplication({ companyId: "co_1", title: "Data Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved" });
    refuse();
    refuse();
    tell(true, made);
    expect(state()).toEqual([true, true, ["applications"]]);
  });

  it.each<[string, CollectionName | undefined]>([["in a tracker that works", undefined], ["after another list has failed", "contacts"]])("leaves the marks alone when a list it knows answers again, %s", async (_, dead) => {
    const { store, tell } = await slow("companies", {}, [fernway], dead);
    tell(false, fernway);
    const { fromServer, fromCopy } = store.getState();
    for (let n = 0; n < 5; n++) {
      tell(false, fernway);
      tell(true, fernway);
    }
    expect([fromServer.companies, fromCopy.companies]).toEqual([true, true]);
    expect(store.getState().fromServer).toBe(fromServer);
    expect(store.getState().fromCopy).toBe(fromCopy);
  });

  it("keeps every list of a filled copy known while the storage never answers", () => {
    const real = createFakeDb();
    const store = createStore();
    const metadata = { fromCache: true, hasPendingWrites: false };
    const stored: Record<string, object> = { "settings/main": defaultSettings("America/Toronto", NOW), "profile/main": { name: "Ada" } };
    const lists = {} as Record<CollectionName, { tell: (...ids: string[]) => void; refuse: () => void }>;
    const db = {
      ...real,
      doc: (path: string) => ({ ...real.doc(path), onSnapshot: (next: (snap: object) => void) => { next({ id: "main", exists: true, data: () => stored[path], metadata }); return () => {}; } }),
      collection: (name: CollectionName) => ({
        ...real.collection(name),
        onSnapshot: (next: (snap: object) => void, error: (e: object) => void) => {
          let seen: DocumentSnapshot[] = [];
          lists[name] = {
            tell: (...ids) => {
              const docs = ids.map((id) => shown({ id }, true));
              next(listAnswer(docs, seen, true));
              seen = docs;
            },
            refuse: () => error({ code: "revoked", message: "" }),
          };
          return () => {};
        },
      }),
    } as unknown as FakeDb;
    const handle = startSync(db, store, { homeTz: "America/Toronto", now: () => NOW });
    const state = () => { const s = store.getState(); return { ready: s.ready, readOnly: s.readOnly, missing: COLLECTIONS.filter((c) => !arrived(s, c)), fromCopy: s.fromCopy, fromServer: s.fromServer }; };
    const each = (value: boolean) => Object.fromEntries(COLLECTIONS.map((c) => [c, value]));
    const known = { missing: [], fromCopy: each(true), fromServer: each(false) };

    for (const name of COLLECTIONS) if (name !== "prep") lists[name].tell(`${name}_1`);
    const allButPrep = { ready: false, readOnly: false, missing: ["prep"], fromCopy: { ...each(true), prep: false }, fromServer: each(false) };
    expect(state()).toEqual(allButPrep);
    lists.companies.tell(); // an empty answer from the copy, while the tracker still waits for prep
    expect(state()).toEqual(allButPrep);
    lists.prep.tell("prep_1");
    expect(state()).toEqual({ ready: true, readOnly: false, ...known });
    lists.companies.tell(); // and one after that
    expect(state()).toEqual({ ready: true, readOnly: false, ...known });
    lists.contacts.refuse();
    expect(state()).toEqual({ ready: true, readOnly: false, ...known });
    lists.contacts.refuse();
    expect(state()).toEqual({ ready: true, readOnly: true, ...known });
    handle.stop();
  });

  it("still arrives after another list made the tracker read-only", async () => {
    const { state, tell } = await slow("interviews", {}, [], "contacts");
    expect(state()).toEqual([true, true, ["contacts", "interviews"]]);
    tell(false);
    expect(state()).toEqual([true, true, ["contacts"]]);
  });
});

describe("a gap in the connection", () => {
  /** A tracker with the company Fernway that has just lost its connection. `views` has each change of the names on the page since. */
  async function inGap() {
    const real = createFakeDb();
    for (const [path, body] of Object.entries({ "settings/main": defaultSettings("America/Toronto", NOW), "profile/main": { name: "Ada" }, "companies/co_1": { id: "co_1", name: "Fernway" } })) await real.doc(path).set(body as unknown as Record<string, unknown>);
    const storage = gapDb(real);
    const store = createStore();
    await allHere(startSync(storage.db, store, { homeTz: "America/Toronto", now: () => NOW }), store);
    storage.lose();
    const names = () => Object.values(store.getState().companies).map((c) => c.name);
    const views: string[][] = [];
    store.subscribe(() => { if (`${names()}` !== `${views.at(-1) ?? ["Fernway"]}`) views.push(names()); });
    return { ...storage, real, names, views, repo: new Repository(storage.db, store) };
  }

  it("does not keep a new record whose save failed, so a second try leaves no twin", async () => {
    const { repo, refuse, back, names, views } = await inGap();
    refuse("unavailable"); // the repository tries twice each time
    for (let n = 0; n < 2; n++) {
      await expect(repo.createCompany({ name: "Oakline" })).rejects.toThrow("Storage is temporarily unavailable. Try again.");
      expect(names()).toEqual(["Fernway"]);
    }
    expect(views).toEqual(Array(4).fill([["Fernway", "Oakline"], ["Fernway"]]).flat());
    refuse(null);
    await repo.createCompany({ name: "Oakline" });
    expect(names().sort()).toEqual(["Fernway", "Oakline"]);
    back();
    expect(names().sort()).toEqual(["Fernway", "Oakline"]);
  });

  it("shows a record that is deleted here as gone at once, and again when the storage refuses that", async () => {
    const { repo, refuse, names, views } = await inGap();
    refuse("quota_exceeded");
    await expect(repo.remove("companies", "co_1")).rejects.toThrow("Storage is full.");
    expect(views).toEqual([[], ["Fernway"]]);
    refuse(null);
    await repo.remove("companies", "co_1");
    expect(names()).toEqual([]);
  });

  it("puts a record back as it was when its change is refused", async () => {
    const { repo, refuse, views } = await inGap();
    refuse("quota_exceeded");
    await expect(repo.update("companies", "co_1", { name: "Fernway Books" })).rejects.toThrow("Storage is full.");
    expect(views).toEqual([["Fernway Books"], ["Fernway"]]);
  });

  it("takes away what another window deleted once the view leaves it out", async () => {
    const { real, names } = await inGap();
    await real.doc("companies/co_1").delete();
    expect(names()).toEqual([]);
  });
});
