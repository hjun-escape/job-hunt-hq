import { describe, it, expect } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { planRestore, validateBackup } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { COLLECTIONS, type Application, type CollectionName, type Company, type PickListName, type Settings } from "../../src/domain/types";
import { whole, wholeSettings } from "../../src/domain/whole";
import { Repository } from "../../src/store/repository";
import { runRestore } from "../../src/store/restore";
import { createStore } from "../../src/store/store";
import { startSync, type SyncOptions } from "../../src/store/sync";
import { FULL, ODD } from "../domain/full";
import { gapDb, listAnswer, shown } from "./gapDb";
import { watchedDb } from "./watchedDb";

const NOW = "2026-12-25T12:00:00.000Z";
type Body = Record<string, unknown>;
const landed = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

/** Records of every list as an import can leave them: one for each odd value, which stands in every field, also in the id. */
const ODD_DOCS: Record<string, Body> = Object.fromEntries(COLLECTIONS.flatMap((list) => ODD.map(([value], n) =>
  [`${list}/odd_${n}`, JSON.parse(JSON.stringify(Object.fromEntries(Object.keys(FULL[list]).map((field) => [field, value])))) as Body] as const)));
const named = (path: string, body: Body): Body => ({ ...body, id: path.split("/")[1] });
const wholeOnes = (list: CollectionName): Body =>
  Object.fromEntries(Object.entries(ODD_DOCS).filter(([path]) => path.startsWith(`${list}/`)).map(([path, body]) => { const id = path.split("/")[1]; return [id, whole(list, id, body)]; }));

/** The page with these records in the storage, and every change that it asks for. */
async function boot(docs: Record<string, Body>, wrap: (db: DB) => DB = (db) => db, opts: Partial<SyncOptions> = {}) {
  const real = createFakeDb();
  real._load(structuredClone({ "settings/main": { ...defaultSettings("America/Toronto", NOW) } as Body, "profile/main": { ...defaultProfile(NOW) } as Body, ...docs }));
  const { db, asked } = watchedDb(wrap(real));
  const store = createStore();
  const sync = startSync(db, store, { homeTz: "America/Toronto", now: () => NOW, ...opts });
  await sync.ready;
  return { real, asked, store, repo: new Repository(db, store, () => NOW), lists: () => { const s = store.getState(); return Object.fromEntries(COLLECTIONS.map((list) => [list, s[list]])); } };
}
const everyList = Object.fromEntries(COLLECTIONS.map((list) => [list, wholeOnes(list)]));

describe("records come in whole", () => {
  it("in an answer of the storage, which keeps them as they are", async () => {
    const { real, asked, lists } = await boot(ODD_DOCS);
    await landed();
    expect(lists()).toEqual(everyList);
    for (const [path, body] of Object.entries(ODD_DOCS)) expect(real._dump()[path]).toEqual(body);
    expect(asked).toEqual([]);
  });

  it("from the browser's own copy", async () => {
    const docs = Object.fromEntries(Object.entries(ODD_DOCS).map(([path, body]) => [path, named(path, body)]));
    const { store, lists } = await boot(docs, (real) => {
      const gap = gapDb(real);
      gap.lose();
      return gap.db;
    });
    expect([store.getState().fromServer.companies, lists()]).toEqual([false, everyList]);
  });

  it("in a write, for the storage as well as for the page", async () => {
    const { real, store, repo } = await boot({});
    for (const [path, body] of Object.entries(ODD_DOCS)) {
      const [list, id] = path.split("/") as [CollectionName, string];
      const saved = await repo.create(list, { ...body, id } as never), is = whole(list, id, body);
      expect([saved, store.getState()[list][id], (await real.doc(path).get()).data()]).toEqual([is, is, is]);
    }
    await repo.update("companies", "odd_0", { name: 2026, cities: "Toronto" } as unknown as Partial<Company>);
    expect((await real.doc("companies/odd_0").get()).data()).toMatchObject({ name: "2026", cities: ["Toronto"], updatedAt: NOW });
  });

  it("in a backup that is taken back", async () => {
    const docs = (list: CollectionName) => Object.entries(ODD_DOCS).filter(([path]) => path.startsWith(`${list}/`)).map(([path, body]) => named(path, body));
    const file = validateBackup({
      app: "job-hunt-hq", schemaVersion: 1, exportedAt: NOW, settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW),
      ...Object.fromEntries(COLLECTIONS.map((list) => [list, docs(list)])),
    });
    if (!file.ok) throw new Error(file.problems.join("\n"));
    const { real, store, repo } = await boot({});
    const steps = planRestore(file.backup, store.getState(), "merge", { now: NOW });
    expect(await runRestore(repo, steps)).toEqual({ written: steps.length, deleted: 0, total: steps.length });
    for (const list of COLLECTIONS) for (const [id, record] of Object.entries(store.getState()[list])) {
      expect(whole(list, id, record)).toBe(record);
      expect((await real.doc(`${list}/${id}`).get()).data()).toEqual(record);
    }
    expect(Object.keys(store.getState().companies)).toHaveLength(ODD.length);
  });
});

describe("the settings come in whole", () => {
  const usual = defaultSettings("America/Toronto", NOW), LISTS = Object.keys(usual.pickLists) as PickListName[];
  const PATH = "settings/main", OWN = [{ id: "own", label: "Own" }];
  const odd = { ...usual, homeTz: 5, displayCurrency: null, fxRates: [], priorityWeights: "high", followUpCadenceDays: "7 days", pickLists: { ...Object.fromEntries(LISTS.map((name) => [name, 5])), channels: [null, { id: "fair" }, ...OWN] } } as unknown as Body;
  const made = { ...usual, pickLists: { ...usual.pickLists, channels: [{ id: "fair", label: "fair" }, ...OWN] } };

  it.each([["an editor", true], ["a viewer", false]])("for %s, while the storage keeps them as they are", async (_who, canEdit) => {
    const { real, asked, store } = await boot({ [PATH]: odd }, undefined, { canEdit });
    await landed();
    expect([store.getState().settings, real._dump()[PATH], asked]).toEqual([made, odd, []]);
  });

  it("as that same object where nothing is odd, or every part of the page would be drawn again", async () => {
    let given: unknown;
    const { store } = await boot({}, (db) => ({ ...db, doc: (path: string) => (path !== PATH ? db.doc(path) : {
      ...db.doc(path), onSnapshot: (next: (snap: DocumentSnapshot) => void, fail: (e: DbError) => void) => db.doc(path).onSnapshot((snap) => { given = snap.data(); next({ ...snap, exists: snap.exists, data: () => given as Body }); }, fail),
    }) }) as DB);
    expect(store.getState().settings).toBe(given);
  });

  it("and the next change of them stores the whole ones", async () => {
    const { real, repo } = await boot({ [PATH]: odd });
    await repo.modifySettings(() => ({ followUpCadenceDays: 9 }));
    expect(real._dump()[PATH]).toEqual({ ...made, followUpCadenceDays: 9 });
  });

  it.each(["Asia/Seoul", "America/Toronto", "UTC"])("and takes %s for a home that cannot be read, as the page shows it, wherever the computer stands", async (homeTz) => {
    const { real, store, repo } = await boot({ [PATH]: odd }, undefined, { homeTz });
    expect(store.getState().settings?.homeTz).toBe(homeTz);
    await repo.modifySettings(() => ({ followUpCadenceDays: 9 }));
    expect([store.getState().settings, real._dump()[PATH]].map((one) => (one as Settings).homeTz)).toEqual([homeTz, homeTz]);
  });

  it("with the numbers and the ids that are missing in the storage, which the next change of something else stores", async () => {
    const texts = { ...usual, fxRates: { USD: "1.36", KRW: " 0.001 ", EUR: "1,36" }, priorityWeights: { ...usual.priorityWeights, desire: "0.8" }, followUpCadenceDays: "10", pickLists: { ...usual.pickLists, channels: ["LinkedIn", "Referral", "LinkedIn"], levels: "Trainee" } } as unknown as Body;
    const is = { ...usual, fxRates: { USD: 1.36, KRW: 0.001 }, priorityWeights: { ...usual.priorityWeights, desire: 0.8 }, followUpCadenceDays: 10,
      pickLists: { ...usual.pickLists, channels: [{ id: "linkedin", label: "LinkedIn" }, { id: "referral", label: "Referral" }, { id: "linkedin-2", label: "LinkedIn" }], levels: [...usual.pickLists.levels, { id: "trainee", label: "Trainee" }] } };
    const { real, asked, store, repo } = await boot({ [PATH]: texts });
    for (let n = 0; n < 2; n++) {
      expect([store.getState().settings, real._dump()[PATH], asked]).toEqual([is, texts, []]);
      await real.doc(PATH).set(texts); // it arrives once more
      await landed();
    }
    await repo.modifySettings(({ pickLists }) => ({ pickLists: { ...pickLists, channels: pickLists.channels.filter(({ id }) => id !== "linkedin") } }));
    expect(real._dump()[PATH]).toEqual({ ...is, pickLists: { ...is.pickLists, channels: is.pickLists.channels.slice(1) } });
    expect(store.getState().settings).toEqual(real._dump()[PATH]);
  });

  it("but a list that another window stores later stands, on the page and in the next change here", async () => {
    const { levels: _none, ...pickLists } = usual.pickLists;
    const { real, store, repo } = await boot({ [PATH]: { ...usual, pickLists } as unknown as Body });
    expect(store.getState().settings?.pickLists.levels).toEqual(usual.pickLists.levels);
    await real.doc(PATH).set({ ...usual, pickLists: { ...pickLists, levels: OWN } } as unknown as Body);
    await landed();
    expect(store.getState().settings?.pickLists.levels).toEqual(OWN);
    await repo.modifySettings(() => ({ followUpCadenceDays: 9 }));
    expect((real._dump()[PATH].pickLists as Body).levels).toEqual(OWN);
  });

  it("and what another window stores without a list of one's own has the usual one, on the page and in the next change here", async () => {
    const { followUpCadenceDays: _seven, ...rest } = usual, { levels: _none, ...pickLists } = usual.pickLists;
    const { real, store, repo } = await boot({ [PATH]: { ...usual, followUpCadenceDays: 21, pickLists: { ...pickLists, levels: OWN } } as unknown as Body });
    expect([store.getState().settings?.followUpCadenceDays, store.getState().settings?.pickLists.levels]).toEqual([21, OWN]);
    await real.doc(PATH).set({ ...rest, pickLists } as unknown as Body);
    await landed();
    expect(store.getState().settings).toEqual(usual);
    await repo.modifySettings(() => ({ displayCurrency: "USD" }));
    expect(real._dump()[PATH]).toEqual({ ...usual, displayCurrency: "USD" });
  });

  describe.each([["left out", undefined], ["null", null], ["a word", "first"], ["the text 1", "1"]])("where the number of their version is %s", (_, schemaVersion) => {
    const own = { ...usual, followUpCadenceDays: 21, pickLists: { ...usual.pickLists, channels: [...usual.pickLists.channels, { id: "job-fair", label: "Job fair" }] } };
    const stored = JSON.parse(JSON.stringify({ ...own, schemaVersion })) as Body;

    it.each([["an editor", true], ["a viewer", false]])("with all that they hold for %s, while the storage keeps them as they are", async (_who, canEdit) => {
      const { real, asked, store } = await boot({ [PATH]: stored }, undefined, { canEdit });
      await landed();
      expect([store.getState().settings, real._dump()[PATH], asked]).toEqual([own, stored, []]);
    });

    it("from the browser's own copy", async () => {
      const { store } = await boot({}, (db) => ({ ...db, doc: (path: string) => (path !== PATH ? db.doc(path) : {
        ...db.doc(path), onSnapshot: (next: (snap: DocumentSnapshot) => void) => { next(shown({ ...stored, id: "main" }, true)); return () => {}; },
      }) }) as DB);
      expect(store.getState().settings).toEqual({ ...own, id: "main" });
    });

    it("and the next change of them stores the number", async () => {
      const { real, repo } = await boot({ [PATH]: stored });
      await repo.modifySettings(() => ({ displayCurrency: "USD" }));
      expect(real._dump()[PATH]).toEqual({ ...own, displayCurrency: "USD" });
    });

    it.each([["an editor", true], ["a viewer", false]])("for %s after the migrations to come after that version, which is the oldest where none can be read", async (_who, canEdit) => {
      const migrations = [{ to: 1, apply: (s: Settings) => ({ ...s, followUpCadenceDays: s.followUpCadenceDays + 1 }) }], runs = schemaVersion !== "1";
      const { real, asked, store } = await boot({ [PATH]: stored }, undefined, { canEdit, migrations });
      await landed();
      await landed();
      const made = runs ? { ...own, followUpCadenceDays: 22 } : own;
      expect(store.getState().settings).toEqual(made);
      expect([real._dump()[PATH], asked]).toEqual(runs && canEdit ? [made, [`lease ${PATH}`, `set ${PATH}`]] : [stored, []]);
    });
  });

  it("after a migration, which sees what is stored and writes no more than its own change", async () => {
    const seen: unknown[] = [];
    const migrations = [{ to: 1, apply: (s: Settings) => { seen.push(s.pickLists.levels); return { ...s, followUpCadenceDays: 9 }; } }];
    const { real, store } = await boot({ [PATH]: { ...odd, schemaVersion: 0 } }, undefined, { migrations });
    await landed();
    await landed();
    expect(new Set(seen)).toEqual(new Set([5]));
    expect(real._dump()[PATH]).toEqual({ ...odd, followUpCadenceDays: 9 });
    expect(store.getState().settings).toEqual({ ...made, followUpCadenceDays: 9 });
    expect(wholeSettings(store.getState().settings as Settings, usual)).toBe(store.getState().settings);
  });
});

describe("a list with an odd record in it", () => {
  const odd = { id: "co_odd", name: 5, cities: "Toronto", sources: ["https://example.com/a"], updatedAt: "2026-12-01T12:00:00.000Z" };
  const fernway = { id: "co_1", name: "Fernway", notes: null, updatedAt: "2026-12-01T12:00:00.000Z" };

  /** The companies, which say only what they are told here. */
  async function told(...first: Body[]) {
    let next!: (answer: QuerySnapshot) => void, seen: DocumentSnapshot[] = [];
    const tell = (fromCache: boolean, ...list: Body[]) => {
      const docs = list.map((body) => shown(structuredClone(body), fromCache)), answer = listAnswer(docs, seen, fromCache);
      seen = docs;
      next(answer);
    };
    const answers: { toDelete?: () => Promise<void> } = {};
    const page = await boot(Object.fromEntries(first.map((body) => [`companies/${body.id as string}`, body])), (real) => ({
      doc: (path: string) => { const ref = real.doc(path); return { ...ref, delete: () => (answers.toDelete ?? ref.delete)() }; },
      collection: (name: string) => (name === "companies" ? { ...real.collection(name), onSnapshot: (n: typeof next) => { next = n; tell(false, ...first); return () => {}; } } : real.collection(name)),
    } as unknown as DB));
    const names = () => Object.values(page.store.getState().companies).map(({ name, notes }) => [name, notes]);
    return { ...page, answers, tell, names, stored: async (id: string) => (await page.real.doc(`companies/${id}`).get()).data() as Body };
  }

  it.each([["the storage", false], ["the browser's own copy", true]])("changes nothing when %s only repeats what the page has saved", async (_, fromCache) => {
    const { store, repo, tell, stored, asked } = await told(fernway, odd);
    await repo.update("companies", "co_1", { notes: "Called" });
    const { companies } = store.getState();
    tell(fromCache, await stored("co_1"), odd);
    expect(store.getState().companies).toEqual(companies);
    tell(fromCache, odd, await stored("co_1"));
    expect(store.getState().companies).toEqual(companies);
    await landed();
    expect([asked, await stored("co_odd")]).toEqual([["set companies/co_1"], odd]);
  });

  it("does not take the odd record as it was before a change for a newer one", async () => {
    const { repo, tell, names, stored } = await told(fernway, odd);
    await repo.update("companies", "co_odd", { notes: "Called", updatedAt: odd.updatedAt });
    for (let n = 0; n < 2; n++) {
      tell(true, fernway, odd); // the copy is behind
      expect(names()).toEqual([["Fernway", ""], ["5", "Called"]]);
    }
    await repo.update("companies", "co_odd", { interviewProcess: "Two calls" });
    expect(await stored("co_odd")).toMatchObject({ name: "5", cities: ["Toronto"], sources: [{ label: "", url: "https://example.com/a" }], notes: "Called", interviewProcess: "Two calls" });
    tell(false, fernway, odd); // what the storage itself says counts
    expect(names()).toEqual([["Fernway", ""], ["5", ""]]);
  });

  it("puts the odd record back as it was when the storage refuses to delete it", async () => {
    const { store, repo, tell, names, answers } = await told(fernway, odd);
    answers.toDelete = async () => { tell(false, fernway); throw { code: "invalid_argument", message: "" }; };
    const before = store.getState().companies;
    await expect(repo.remove("companies", "co_odd")).rejects.toMatchObject({ code: "invalid_argument" });
    expect([names(), store.getState().companies]).toEqual([[["Fernway", ""], ["5", ""]], before]);
  });

  it("writes nothing of the odd record when the one beside it moves", async () => {
    const jobs = { "applications/app_1": { ...FULL.applications } as Body, "applications/app_odd": { id: "app_odd", activity: "Called", tags: 5 } };
    const { real, repo, asked, store } = await boot(jobs);
    await repo.changeStatus("app_1", "applied");
    await repo.logActivity("app_1", { type: "note", text: "Wrote" });
    expect([asked, real._dump()["applications/app_odd"]]).toEqual([["set applications/app_1", "set applications/app_1"], jobs["applications/app_odd"]]);
    expect(store.getState().applications.app_odd).toMatchObject({ title: "", tags: ["5"] } satisfies Partial<Application>);
  });
});
