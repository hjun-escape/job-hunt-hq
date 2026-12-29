import { describe, it, expect, vi } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { buildBackup, planRestore } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { Repository } from "../../src/store/repository";
import { runRestore } from "../../src/store/restore";
import { createStore } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { deafDb } from "./deafDb";

const NOW = "2026-09-14T00:00:00.000Z";
async function boot(wrap?: (db: DB) => DB) {
  const db = createFakeDb();
  await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
  const store = createStore();
  const handle = startSync(db, store, { homeTz: "America/Toronto", now: () => NOW });
  await handle.ready;
  return { db, store, repo: new Repository(wrap ? wrap(db) : db, store, () => NOW) };
}
const backup = () => buildBackup({
  settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW),
  applications: { app_1: buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 3 }, "app_1", NOW) },
  companies: { co_1: buildCompany({ name: "Shopify" }, "co_1", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {},
}, NOW);

describe("runRestore", () => {
  it("applies every step in order and reports progress", async () => {
    const { db, store, repo } = await boot();
    const steps = planRestore(backup(), store.getState(), "merge");
    const progress: number[] = [];
    const r = await runRestore(repo, steps, { onProgress: (p) => progress.push(p.done) });
    expect(r).toEqual({ written: 4, deleted: 0, total: 4 });
    expect(progress).toEqual([1, 2, 3, 4]);
    expect((await db.doc("applications/app_1").get()).exists).toBe(true);
    expect(store.getState().companies.co_1?.name).toBe("Shopify");
  });

  it("backs off on resource_exhausted and continues", async () => {
    let failures = 2;
    const { repo, db } = await boot((real) => ({
      ...real,
      doc: (path: string) => {
        const ref = real.doc(path);
        return { ...ref, set: async (body: Record<string, unknown>) => { if (path.startsWith("companies/") && failures-- > 0) throw { code: "resource_exhausted", message: "slow down" }; return ref.set(body); } };
      },
    }) as unknown as DB);
    const wait = vi.fn(async () => {});
    const r = await runRestore(repo, planRestore(backup(), { applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, "merge"), { wait });
    expect(r.written).toBe(4);
    expect(wait).toHaveBeenCalledTimes(2);
    expect((await db.doc("companies/co_1").get()).exists).toBe(true);
  });

  it("stops on quota_exceeded and reports how far it got", async () => {
    const { repo } = await boot((real) => ({
      ...real,
      doc: (path: string) => {
        const ref = real.doc(path);
        return { ...ref, set: async (body: Record<string, unknown>) => { if (path.startsWith("applications/")) throw { code: "quota_exceeded", message: "full" }; return ref.set(body); } };
      },
    }) as unknown as DB);
    const r = await runRestore(repo, planRestore(backup(), { applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, "merge"), { wait: async () => {} });
    expect(r).toMatchObject({ written: 3, stopped: "quota_exceeded", total: 4 });
  });

  it("deletes what a replace plan says to delete", async () => {
    const { repo, db, store } = await boot();
    await repo.createCompany({ name: "Old" });
    const oldId = Object.keys(store.getState().companies)[0];
    const r = await runRestore(repo, planRestore(backup(), store.getState(), "replace"), { wait: async () => {} });
    expect(r.deleted).toBe(1);
    expect((await db.doc(`companies/${oldId}`).get()).exists).toBe(false);
  });

  it.each([["done", undefined], ["stopped by a full storage", "quota_exceeded"], ["stopped by an error", "invalid_argument"]])("says for as long as it runs that the lists are neither the old ones nor the new ones, until it is %s", async (_, code) => {
    const { repo, store } = await boot((real) => ({
      ...real,
      doc: (path: string) => {
        const ref = real.doc(path);
        return { ...ref, set: async (body: Record<string, unknown>) => { if (code && path.startsWith("applications/")) throw { code, message: "" }; return ref.set(body); } };
      },
    }) as unknown as DB);
    const said: boolean[] = [store.getState().restoring];
    const running = runRestore(repo, planRestore(backup(), store.getState(), "merge"), { onProgress: () => said.push(store.getState().restoring) });
    said.push(store.getState().restoring);
    const { written } = await running;
    said.push(store.getState().restoring);
    expect(said).toEqual([false, true, ...Array<boolean>(written).fill(true), false]);
  });

  it("takes what it brings for gone no longer, though the page saw it go before, and nothing else", async () => {
    const { store, repo } = await boot();
    const gone = () => (["applications", "companies"] as const).map((list) => [...store.getState().gone[list]]);
    const oakline = buildCompany({ name: "Oakline" }, "co_2", NOW);
    await repo.create("companies", oakline);
    for (const id of ["co_1", "co_2"]) await repo.remove("companies", id);
    await repo.remove("applications", "app_1");
    expect(gone()).toEqual([["app_1"], ["co_1", "co_2"]]);
    const running = runRestore(repo, planRestore(backup(), store.getState(), "merge"));
    expect(gone()).toEqual([[], ["co_2"]]);
    await running;
    expect([gone(), Object.keys(store.getState().companies)]).toEqual([[[], ["co_2"]], ["co_1"]]);
    // One that it deletes is gone.
    await repo.create("companies", oakline);
    await runRestore(repo, planRestore(backup(), store.getState(), "replace"));
    expect(gone()).toEqual([[], ["co_2"]]);
  });

  it("stops with counts and a message on a non-retryable error instead of throwing", async () => {
    const { repo } = await boot((real) => ({
      ...real,
      doc: (path: string) => {
        const ref = real.doc(path);
        return { ...ref, set: async (body: Record<string, unknown>) => { if (path.startsWith("applications/")) throw { code: "invalid_argument", message: "bad" }; return ref.set(body); } };
      },
    }) as unknown as DB);
    const r = await runRestore(repo, planRestore(backup(), { applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} }, "merge"), { wait: async () => {} });
    expect(r).toMatchObject({ written: 3, stopped: "error", total: 4 });
    expect(r.error).toMatch(/invalid/i);
  });
});

describe("the settings of a restore", () => {
  const PATH = "settings/main", MEET = { id: "meetup", label: "Meetup" }, FAIR = { id: "job-fair", label: "Job fair" }, NEWS = { id: "newsletter", label: "Newsletter" };
  const having = (...more: { id: string; label: string }[]) => { const settings = defaultSettings("America/Toronto", NOW); settings.pickLists.channels.push(...more); return settings; };
  const USUAL = having().pickLists.channels.map(({ id }) => id);

  /** The page shows the old copy of its browser with Meetup, which is gone from the storage. That one holds Job fair, which
   * the page has not heard of. */
  async function late() {
    const real = createFakeDb();
    await real.doc(PATH).set({ ...having(FAIR), theme: "dark" } as unknown as Record<string, unknown>);
    const a = deafDb(real, [PATH]), store = createStore();
    a.copy(PATH, having(MEET));
    await startSync(a.db, store, { homeTz: "America/Toronto", now: () => NOW }).ready;
    const file = { ...backup(), settings: { ...having(NEWS), followUpCadenceDays: 21 } };
    const stored = () => real._dump()[PATH] as unknown as ReturnType<typeof having>;
    return { real, a, store, repo: new Repository(a.db, store, () => NOW), file, stored, channels: () => stored().pickLists.channels.map(({ id }) => id) };
  }

  it.each<[string, "merge" | "replace", string[] | undefined]>([["a merge", "merge", undefined], ["a replacing file that leaves something out", "replace", ["contacts"]]])("join the lists of %s with those that the storage holds as they are written", async (_, mode, leftOut) => {
    const { real, store, repo, file, stored, channels } = await late();
    const steps = planRestore({ ...file, leftOut }, store.getState(), mode, { now: NOW });
    // Another window adds an entry between the question and the write.
    await real.doc(PATH).set({ ...stored(), pickLists: { ...stored().pickLists, levels: [{ id: "trainee", label: "Trainee" }] } } as unknown as Record<string, unknown>);
    expect(await runRestore(repo, steps)).toMatchObject({ written: steps.length, total: steps.length });
    expect(channels()).toEqual([...USUAL, "newsletter", "job-fair"]);
    expect(stored().pickLists.levels.at(-1)).toEqual({ id: "trainee", label: "Trainee" });
    expect([stored().followUpCadenceDays, store.getState().settings]).toEqual([21, stored()]);
  });

  it("are those of a replacing file with everything, as it has them, and nothing is read for them", async () => {
    const { a, store, repo, file, stored } = await late();
    await runRestore(repo, planRestore(file, store.getState(), "replace", { now: NOW }));
    expect([stored(), a.asked.filter((what) => what.endsWith(PATH))]).toEqual([file.settings, [`set ${PATH}`]]);
  });

  it("wait and are tried again when their read is one too many, like every write", async () => {
    const { a, store, repo, file, channels } = await late(), wait = vi.fn(async () => {});
    a.fail("resource_exhausted", "resource_exhausted");
    const steps = planRestore(file, store.getState(), "merge", { now: NOW });
    expect(await runRestore(repo, steps, { wait })).toEqual({ written: steps.length, deleted: 0, total: steps.length });
    expect([wait.mock.calls, channels()]).toEqual([[[500], [1000]], [...USUAL, "newsletter", "job-fair"]]);
  });

  it("stop the restore before anything is written when they cannot be read", async () => {
    const { real, a, store, repo, file } = await late(), before = real._dump(), wait = vi.fn(async () => {});
    a.fail("cache");
    const steps = planRestore(file, store.getState(), "merge", { now: NOW });
    expect(await runRestore(repo, steps, { wait })).toEqual({ written: 0, deleted: 0, total: steps.length, stopped: "error", error: "The settings could not be read just now, so nothing was changed. Try again." });
    expect([real._dump(), wait.mock.calls]).toEqual([before, []]);
  });
});
