import { describe, it, expect } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { buildBackup, planRestore } from "../../src/domain/backup";
import { browserTimeZone, defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { updateEntry } from "../../src/domain/pickLists";
import { ACTIVITY_CAP } from "../../src/domain/status";
import type { Application, Company, Profile, Settings } from "../../src/domain/types";
import { Repository, RepoError } from "../../src/store/repository";
import { runRestore } from "../../src/store/restore";
import { createStore, type Store } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { deafDb } from "./deafDb";

// Two windows on one storage, of which A has not heard what B has done.

const NOW = "2026-09-11T00:00:00.000Z";
const [SETTINGS, PROFILE, JOB, COMPANY] = ["settings/main", "profile/main", "applications/app_1", "companies/co_1"];
const REFUSED = { code: "changed_elsewhere", message: "This was changed elsewhere in the meantime. Nothing was saved, and you now see what is stored.", reason: "This was changed elsewhere in the meantime, and you now see what is stored." };
const CA = { label: "CA", value: "1" };
const job = (fields: Partial<Application> = {}): Application => ({ ...buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW), ...fields });
const RECORDS: Record<string, object> = {
  [SETTINGS]: { ...defaultSettings(browserTimeZone(), NOW), fxRates: { USD: 1.3 } },
  [PROFILE]: { ...defaultProfile(NOW), phones: [CA], workAuth: { CA: { status: "Citizen", needsSponsorship: null, formSentence: "" } } },
  [JOB]: job({ comp: { min: 1, currency: "CAD", period: "year" }, tags: ["bread"] }),
  [COMPANY]: buildCompany({ name: "Fernway", sponsorship: { CA: { policy: "yes" } } }, "co_1", NOW),
};
/** Lets everything run that only waits for the storage. */
const settle = () => new Promise<void>((done) => { setTimeout(done, 5); });

async function windows(records: Record<string, object> = {}) {
  const real = createFakeDb(), all = { ...RECORDS, ...records };
  real._load(structuredClone(all) as Record<string, Record<string, unknown>>);
  const a = deafDb(real, [SETTINGS, PROFILE, "applications", "companies"]), store = createStore(), other = createStore();
  const homeTz = browserTimeZone();
  startSync(a.db, store, { homeTz, now: () => NOW });
  await startSync(real, other, { homeTz, now: () => NOW }).ready;
  const hears = async () => { for (const path of [SETTINGS, PROFILE, "applications", "companies"]) await a.hear(path); };
  await hears();
  await settle();
  const page = (path: string, of: Store = store): unknown => {
    const { settings, profile, applications, companies } = of.getState();
    return { [SETTINGS]: settings, [PROFILE]: profile, [JOB]: applications.app_1, [COMPANY]: companies.co_1 }[path];
  };
  return { real, a, store, page, hears, repo: new Repository(a.db, store, () => NOW), b: new Repository(real, other, () => NOW), stored: <T,>(path: string) => structuredClone(real._dump()[path]) as T };
}
type Change = (repo: Repository, to: string) => Promise<unknown>;
const patchJob = (repo: Repository, fn: (cur: Application) => Partial<Application>) => repo.modify("applications", "app_1", fn);

/** One field each, with what it says for a change to that word. */
const FIELDS: [what: string, path: string, change: Change, is: (doc: never) => unknown, words: [theirs: string, mine: string]][] = [
  ["a stage", JOB, (repo, to) => repo.changeStatus("app_1", to), (doc: Application) => doc.statusId, ["rejected", "screening"]],
  ["a title", JOB, (repo, to) => repo.update("applications", "app_1", { title: to }), (doc: Application) => doc.title, ["Miller", "Cook"]],
  ["a city, which nobody had", JOB, (repo, to) => repo.update("applications", "app_1", { city: to }), (doc: Application) => doc.city, ["Oslo", "Lima"]],
  ["an amount of the pay", JOB, (repo, to) => patchJob(repo, (cur) => ({ comp: { ...cur.comp!, min: Number(to) } })), (doc: Application) => `${doc.comp?.min}`, ["5", "6"]],
  ["a cadence", SETTINGS, (repo, to) => repo.modifySettings(() => ({ followUpCadenceDays: Number(to) })), (doc: Settings) => `${doc.followUpCadenceDays}`, ["21", "3"]],
  ["a rate", SETTINGS, (repo, to) => repo.modifySettings((cur) => ({ fxRates: { ...cur.fxRates, USD: Number(to) } })), (doc: Settings) => `${doc.fxRates.USD}`, ["1.4", "1.5"]],
  ["the name of an entry", SETTINGS, (repo, to) => repo.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, levels: updateEntry(cur.pickLists.levels, "senior", { label: to }) } })), (doc: Settings) => doc.pickLists.levels.find(({ id }) => id === "senior")?.label, ["Lead", "Head"]],
  ["a phone number", PROFILE, (repo, to) => repo.modifyProfile(() => ({ phones: [{ ...CA, value: to }] })), (doc: Profile) => doc.phones[0].value, ["22", "33"]],
  ["a name", PROFILE, (repo, to) => repo.modifyProfile(() => ({ name: to })), (doc: Profile) => doc.name, ["Noor", "Noor Haddad"]],
  ["a policy", COMPANY, (repo, to) => repo.modify("companies", "co_1", ({ sponsorship }) => ({ sponsorship: Object.assign({}, sponsorship, { CA: { ...sponsorship.CA, policy: to } }) })), (doc: Company) => doc.sponsorship.CA.policy, ["no", "unknown"]],
];

describe.each(FIELDS)("%s that another window has changed unheard", (_, path, change, is, [theirs, mine]) => {
  const now = (doc: unknown) => is(doc as never);

  it("is not replaced: nothing is written, the page shows what is stored, and the same change is saved after that", async () => {
    const { a, b, repo, page, stored } = await windows();
    await change(b, theirs);
    const before = stored(path);
    expect(now(page(path))).not.toBe(theirs);
    const refused = await change(repo, mine).then(() => null, (e: unknown) => e);
    expect(refused).toBeInstanceOf(RepoError);
    expect(refused).toMatchObject(REFUSED);
    expect([stored(path), a.asked]).toEqual([before, [`get ${path}`]]);
    expect(page(path)).toEqual(before);
    await change(repo, mine);
    expect([now(stored(path)), now(page(path)), a.asked]).toEqual([mine, mine, [`get ${path}`, `get ${path}`, `set ${path}`]]);
  });

  it("may be changed to the same", async () => {
    const { b, repo, page, stored } = await windows();
    await change(b, theirs);
    await change(repo, theirs);
    expect([now(stored(path)), now(page(path))]).toEqual([theirs, theirs]);
  });

  it("is replaced when the page has heard of it before the person asked", async () => {
    const { a, b, repo, stored, hears } = await windows();
    await change(b, theirs);
    await hears();
    await change(repo, mine);
    expect([now(stored(path)), a.asked.length]).toEqual([mine, 2]);
  });

  it("and not when the page hears of it only after that", async () => {
    const { a, b, repo, stored, hears } = await windows();
    a.meanwhile(async () => { await change(b, theirs); await hears(); });
    await expect(change(repo, mine)).rejects.toMatchObject(REFUSED);
    expect(now(stored(path))).toBe(theirs);
  });

  it("takes two quick changes of one window, also when the page shows the first or the old one again", async () => {
    const { a, repo, page, stored } = await windows(), old = stored<object>(path), list = path === JOB ? "applications" : path === COMPANY ? "companies" : path;
    await Promise.all([change(repo, theirs), change(repo, mine)]);
    expect(now(stored(path))).toBe(mine);
    const last = stored<object>(path);
    await change(repo, theirs);
    for (const [late, to] of [[last, mine], [old, theirs], [last, mine]] as const) {
      a.late(list, late);
      expect(page(path)).toEqual(late);
      await change(repo, to);
      expect(now(stored(path))).toBe(to);
    }
  });
});

// A box shows no news while somebody types in it. It tells the store which page they know.
describe.each(FIELDS)("%s that is as it was before on the page, which a box has kept from the person", (_, path, change, is, [one, two]) => {
  const now = (doc: unknown) => is(doc as never), list = path === JOB ? "applications" : path === COMPANY ? "companies" : path;

  it("is not replaced where another window has put it back, also not after an earlier change that could not read anything", async () => {
    const { real, a, repo, store, page, stored, hears } = await windows(), old = stored<Record<string, unknown>>(path);
    await change(repo, one);
    const shown = store.getState();
    await real.doc(path).set(old);
    await hears();
    a.fail("revoked");
    const earlier = change(repo, two).catch((e: unknown) => e), refused = store.knowing(shown, () => change(repo, two));
    expect(await earlier).toMatchObject({ code: "not_ready" });
    await expect(refused).rejects.toMatchObject(REFUSED);
    expect([stored(path), page(path)]).toEqual([old, old]);
    // Whoever has it before their eyes may replace it.
    await change(repo, two);
    expect(now(stored(path))).toBe(two);
  });

  it("is, where the news of it was only late", async () => {
    const { a, repo, store, page, stored } = await windows(), old = stored<object>(path);
    await change(repo, one);
    const shown = store.getState();
    a.late(list, old);
    expect(page(path)).toEqual(old);
    await store.knowing(shown, () => change(repo, two));
    expect(now(stored(path))).toBe(two);
  });
});

describe("what somebody knows of the page", () => {
  it("is what it has, except while they ask for what goes by an older one, also when that fails", () => {
    const store = createStore(), first = store.getState();
    store.setState({ ready: true });
    const then = store.getState(), known: unknown[] = [];
    store.setState({ restoring: true });
    store.knowing(first, () => {
      known.push(store.known());
      expect(() => store.knowing(then, () => { known.push(store.known()); throw new Error("no"); })).toThrow("no");
      known.push(store.known());
    });
    known.push(store.known());
    expect(known.map((page) => [first, then, store.getState()].indexOf(page as typeof first))).toEqual([0, 1, 0, 2]);
  });
});

describe("a change that nobody stands against", () => {
  it.each<[string, string, (b: Repository) => Promise<unknown>, (a: Repository) => Promise<unknown>, object]>([
    ["another field", JOB, (b) => b.update("applications", "app_1", { city: "Oslo" }), (a) => a.update("applications", "app_1", { title: "Cook" }), { city: "Oslo", title: "Cook" }],
    ["another stage and a note in the log", JOB, (b) => b.changeStatus("app_1", "rejected"), (a) => a.logActivity("app_1", { type: "note", text: "Called" }), { statusId: "rejected", activity: [{ type: "status" }, { type: "note", text: "Called" }] }],
    ["two notes in the log", JOB, (b) => b.logActivity("app_1", { type: "note", text: "Wrote" }), (a) => a.logActivity("app_1", { type: "note", text: "Called" }), { activity: [{ text: "Wrote" }, { text: "Called" }] }],
    ["the other amount of the pay", JOB, (b) => patchJob(b, (cur) => ({ comp: { ...cur.comp!, min: 5 } })), (a) => patchJob(a, (cur) => ({ comp: { ...cur.comp!, max: 9 } })), { comp: { min: 5, max: 9 } }],
    ["one more tag each", JOB, (b) => patchJob(b, ({ tags }) => ({ tags: [...tags, "rolls"] })), (a) => patchJob(a, ({ tags }) => ({ tags: [...tags, "cake"] })), { tags: ["bread", "rolls", "cake"] }],
    ["one more tag, and one that the page shows less", JOB, (b) => patchJob(b, ({ tags }) => ({ tags: [...tags, "rolls"] })), (a) => patchJob(a, ({ tags }) => ({ tags: tags.filter((tag) => tag !== "bread") })), { tags: ["rolls"] }],
  ])("is saved: %s", async (_, path, theirs, mine, is) => {
    const { b, repo, page, stored } = await windows();
    await theirs(b);
    await mine(repo);
    expect(stored(path)).toMatchObject(is);
    expect(page(path)).toEqual(stored(path));
  });

  it("is saved: an entry in a pick list each", async () => {
    const { b, repo, stored } = await windows(), add = (of: Repository, id: string) => of.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, levels: [...cur.pickLists.levels, { id, label: id }] } }));
    await add(b, "trainee");
    await add(repo, "lead");
    expect(stored<Settings>(SETTINGS).pickLists.levels.slice(-2).map(({ id }) => id)).toEqual(["trainee", "lead"]);
  });

  it("is saved when the page holds what is stored in another form", async () => {
    const { repo, stored } = await windows({ [JOB]: { ...job(), title: 5, tags: "bread" }, [PROFILE]: { name: "Noor", phones: CA } });
    await repo.update("applications", "app_1", { title: "Cook", tags: ["rolls"] });
    await repo.modifyProfile(() => ({ phones: [] }));
    expect([stored(JOB), stored(PROFILE)]).toMatchObject([{ title: "Cook", tags: ["rolls"] }, { name: "Noor", phones: [] }]);
  });
});

describe("what a change works out from what the storage holds", () => {
  it("does not keep a job from moving: the reason for closing it, and what the log has no more room for", async () => {
    const full = Array.from({ length: ACTIVITY_CAP }, (_, i) => ({ at: NOW, type: "note" as const, text: `${i}` }));
    const { b, repo, stored } = await windows({ [JOB]: job({ statusId: "rejected", activity: full.slice(1) }) });
    await b.update("applications", "app_1", { closedReasonId: "no-reply", activity: [{ at: "2026-01-01T00:00:00.000Z", type: "note", text: "Long ago" }, ...full.slice(1)] });
    await repo.changeStatus("app_1", "screening");
    const { statusId, closedReasonId, activity } = stored<Application>(JOB);
    expect([statusId, closedReasonId, activity.length, activity.at(-1)?.to]).toEqual(["screening", undefined, ACTIVITY_CAP, "screening"]);
  });

  it("does not keep a note out of a full log, where it takes the place of an older one", async () => {
    const full = Array.from({ length: ACTIVITY_CAP }, (_, i) => ({ at: NOW, type: "note" as const, text: `${i}` }));
    const { b, repo, stored } = await windows({ [JOB]: job({ activity: full.slice(1) }) });
    await b.update("applications", "app_1", { activity: [{ at: "2026-01-01T00:00:00.000Z", type: "note", text: "Long ago" }, ...full.slice(1)] });
    await repo.logActivity("app_1", { type: "note", text: "Called" });
    const { activity } = stored<Application>(JOB);
    expect([activity.length, activity[0].text, activity.at(-1)?.text]).toEqual([ACTIVITY_CAP, "1", "Called"]);
  });

  it("may go over anything in the fields that it names, and in no other", async () => {
    const { b, repo, stored } = await windows();
    await b.update("applications", "app_1", { notes: "Warm", city: "Oslo" });
    await repo.modify("applications", "app_1", ({ notes }) => ({ notes: `${notes}, and loud` }), { replace: ["notes"] });
    expect(stored(JOB)).toMatchObject({ notes: "Warm, and loud", city: "Oslo" });
    await b.update("applications", "app_1", { notes: "Cold", city: "Lima" });
    await expect(repo.update("applications", "app_1", { notes: "Hot", city: "Rome" }, { replace: ["notes"] })).rejects.toMatchObject(REFUSED);
    expect(stored(JOB)).toMatchObject({ notes: "Cold", city: "Lima" });
  });
});

describe("where the person was asked before", () => {
  const theirs = async (b: Repository) => { await b.modifySettings(() => ({ followUpCadenceDays: 21, displayCurrency: "KRW" })); await b.modifyProfile(() => ({ name: "Noor" })); await b.update("applications", "app_1", { title: "Miller" }); };
  const file = () => {
    const { settings, profile, ...lists } = { settings: { ...(RECORDS[SETTINGS] as Settings), followUpCadenceDays: 3 }, profile: { ...(RECORDS[PROFILE] as Profile), name: "Noor Haddad" }, applications: { app_1: job({ title: "Cook" }) }, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} };
    return buildBackup({ ...createStore().getState(), ...lists, settings, profile }, NOW);
  };

  it.each(["merge", "replace"] as const)("a backup goes over everything: %s", async (mode) => {
    const { b, repo, store, stored } = await windows();
    await theirs(b);
    expect((await runRestore(repo, planRestore(file(), store.getState(), mode))).stopped).toBeUndefined();
    expect([stored(SETTINGS), stored(PROFILE), stored(JOB)]).toMatchObject([{ followUpCadenceDays: 3, displayCurrency: "CAD" }, { name: "Noor Haddad" }, { title: "Cook" }]);
  });

  it("and so does a change that says so", async () => {
    const { b, repo, stored } = await windows();
    await theirs(b);
    await repo.modifySettings(() => ({ followUpCadenceDays: 3 }), { replace: true });
    expect(stored(SETTINGS)).toMatchObject({ followUpCadenceDays: 3, displayCurrency: "KRW" });
  });
});

const renamed = (repo: Repository, id: string, to: string) => repo.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, levels: updateEntry(cur.pickLists.levels, id, { label: to }) } }));
const levelOf = (doc: Settings, id: string) => doc.pickLists.levels.find((level) => level.id === id)?.label;
const inCanada = (repo: Repository, fields: object) => repo.modifyProfile(({ workAuth }) => ({ workAuth: { ...workAuth, CA: { ...workAuth.CA, ...fields } } }));
/** A title and a city in a job, and two things like them in the other kinds of document. `old`: what the title says at first. */
const TWO: [what: string, path: string, title: Change, city: Change, says: (doc: never) => unknown[], old: string][] = [
  ["a job", JOB, (repo, to) => repo.update("applications", "app_1", { title: to }), (repo, to) => repo.update("applications", "app_1", { city: to }), (doc: Application) => [doc.title, doc.city], "Baker"],
  ["the settings", SETTINGS, (repo, to) => renamed(repo, "senior", to), (repo, to) => renamed(repo, "junior", to), (doc: Settings) => [levelOf(doc, "senior"), levelOf(doc, "junior")], "Senior"],
  ["the profile", PROFILE, (repo, to) => inCanada(repo, { status: to }), (repo, to) => inCanada(repo, { notes: to }), (doc: Profile) => [doc.workAuth.CA.status, doc.workAuth.CA.notes], "Citizen"],
];

describe.each(TWO)("changes of %s that are asked for while another one is on its way", (_, path, title, city, says, old) => {
  const end = (change: Promise<unknown>) => change.then(() => "saved", (e: unknown) => e);
  /** The title and the city that are stored. */
  const words = (stored: <T>(path: string) => T) => says(stored(path) as never);
  const news = path === JOB ? "applications" : path;
  /** The first change waits for its answer, B changes the title, and the page hears of it before the second change. */
  async function between(fault?: DbErrorCode) {
    const w = await windows();
    let go = () => {};
    const waits = new Promise<void>((done) => { go = done; });
    w.a.fail(async () => { await waits; if (fault) throw { code: fault, message: "" }; });
    const first = end(title(w.repo, "Cook"));
    await settle();
    await title(w.b, "Miller");
    await w.a.hear(news);
    return { ...w, first, go };
  }

  it("do not go over news that the first one kept from its box, and one message is enough for all of them", async () => {
    const { a, repo, first, go, stored, page } = await between(), second = end(title(repo, "Chef")), other = end(city(repo, "Lima"));
    go();
    const [one, two] = [await first, await second];
    expect(one).toMatchObject(REFUSED);
    expect(two).toBe(one);
    expect([await other, words(stored)]).toEqual(["saved", ["Miller", "Lima"]]);
    expect(page(path)).toEqual(stored(path));
    // From then on the page has shown it.
    a.asked.length = 0;
    expect([await end(title(repo, "Chef")), words(stored)[0], a.asked]).toEqual(["saved", "Chef", [`get ${path}`, `set ${path}`]]);
  });

  it("nor when the first one fails for another reason", async () => {
    const { repo, first, go, stored } = await between("revoked"), second = end(title(repo, "Chef"));
    go();
    expect([await first, await second]).toMatchObject([{ code: "not_ready" }, REFUSED]);
    expect(words(stored)[0]).toBe("Miller");
  });

  it("nor when that one, too, was asked for after another one that is on its way", async () => {
    const { a, repo, first, go, stored } = await between();
    a.fail("revoked"); // for the second one, since the first one has asked already
    const [second, third] = [end(title(repo, "Chef")), end(title(repo, "Head chef"))];
    go();
    expect([await first, await second, await third]).toMatchObject([REFUSED, { code: "not_ready" }, REFUSED]);
    expect(words(stored)[0]).toBe("Miller");
  });

  it("know what the page has shown in other fields by then", async () => {
    const { a, b, repo, first, go, stored } = await between();
    await title(b, old);
    await city(b, "Oslo");
    await a.hear(news);
    const second = end(city(repo, "Lima"));
    go();
    expect([await first, await second, words(stored)]).toEqual(["saved", "saved", ["Cook", "Lima"]]);
  });

  it("do not take for this window's own what the first one has only kept", async () => {
    const { b, repo, stored } = await windows();
    await city(b, "Oslo");
    const [first, second] = [end(title(repo, "Cook")), end(city(repo, "Lima"))];
    expect([await first, await second]).toMatchObject(["saved", REFUSED]);
    expect(words(stored)).toEqual(["Cook", "Oslo"]);
  });

  it("know what the page shows once it has shown what is stored, also while an older one is still on its way", async () => {
    const { a, repo, first, go, stored } = await between();
    let goOn = () => {};
    a.fail(() => new Promise<void>((done) => { goOn = done; }));
    const second = end(city(repo, "Lima"));
    go();
    expect(await first).toMatchObject(REFUSED);
    await settle();
    const third = end(title(repo, "Chef"));
    goOn();
    expect([await second, await third, words(stored)]).toEqual(["saved", "saved", ["Chef", "Lima"]]);
  });

  it("leave nothing behind for the next one", async () => {
    const { b, repo, stored, hears } = await windows();
    await title(repo, "Cook");
    await title(b, "Miller");
    await hears();
    await title(repo, "Chef");
    expect(words(stored)[0]).toBe("Chef");
  });
});

describe("what another window has put beside a change that is on its way", () => {
  it.each<[string, Partial<Application>, (repo: Repository) => Promise<unknown>, (repo: Repository) => Promise<unknown>, object]>([
    ["in the same part", { comp: { min: 1, max: 9, currency: "CAD", period: "year" } }, (repo) => patchJob(repo, (cur) => ({ comp: { ...cur.comp!, min: 6 } })), (repo) => patchJob(repo, (cur) => ({ comp: { ...cur.comp!, max: 8 } })), { comp: { min: 6, max: 9 } }],
    ["in the same list", { tags: ["bread", "rolls"] }, (repo) => patchJob(repo, ({ tags }) => ({ tags: [...tags, "cake"] })), (repo) => patchJob(repo, () => ({ tags: ["bread"] })), { tags: ["bread", "rolls", "cake"] }],
  ])("is not taken for this window's own: %s", async (_, theirs, one, two, is) => {
    const { b, repo, stored } = await windows();
    await b.update("applications", "app_1", theirs);
    const [first, second] = [one(repo), two(repo).catch((e: unknown) => e)];
    await first;
    expect(await second).toMatchObject(REFUSED);
    expect(stored(JOB)).toMatchObject(is);
  });
});

describe("a window's own words", () => {
  const title = (repo: Repository, to: string) => repo.update("applications", "app_1", { title: to });

  it("are nobody else's when they have landed although the answer was a fault", async () => {
    const { real, a, store, stored } = await windows();
    const doc = (path: string) => ({ ...a.db.doc(path), set: async (body: Record<string, unknown>) => { await real.doc(path).set(body); if (["Cook", "Chef"].includes(body.title as string)) throw { code: "unavailable", message: "" }; } });
    const repo = new Repository({ ...a.db, doc } as DB, store, () => NOW);
    for (const to of ["Cook", "Chef"]) await expect(title(repo, to)).rejects.toMatchObject({ code: "unavailable" });
    expect([stored<Application>(JOB).title, store.getState().applications.app_1.title]).toEqual(["Chef", "Baker"]);
    await title(repo, "Head chef");
    expect(stored<Application>(JOB).title).toBe("Head chef");
  });

  it("are all that it knows after a fault: not what another window has put beside them", async () => {
    const { a, b, store, stored } = await windows();
    const doc = (path: string) => ({ ...a.db.doc(path), set: async () => { throw { code: "revoked", message: "" }; } });
    let broken = true;
    const db = { ...a.db, doc: (path: string) => (broken ? doc(path) : a.db.doc(path)) } as DB, repo = new Repository(db, store, () => NOW);
    await b.update("applications", "app_1", { city: "Oslo" });
    await expect(title(repo, "Cook")).rejects.toMatchObject({ code: "revoked" });
    broken = false;
    expect(store.getState().applications.app_1.city).toBeUndefined();
    await expect(repo.update("applications", "app_1", { city: "Lima" })).rejects.toMatchObject(REFUSED);
    await title(repo, "Cook");
    expect(stored(JOB)).toMatchObject({ city: "Oslo", title: "Cook" });
  });

  it("are what the page went on from, when it showed a save that then did not land", async () => {
    const { a, store, stored } = await windows();
    let broken = true;
    const doc = (path: string) => ({ ...a.db.doc(path), set: async (body: Record<string, unknown>) => { if (!broken) return a.db.doc(path).set(body); a.late("applications", body); throw { code: "revoked", message: "" }; } });
    const repo = new Repository({ ...a.db, doc } as DB, store, () => NOW);
    await expect(title(repo, "Cook")).rejects.toMatchObject({ code: "revoked" });
    broken = false;
    expect([store.getState().applications.app_1.title, stored<Application>(JOB).title]).toEqual(["Cook", "Baker"]);
    await title(repo, "Chef");
    expect(stored<Application>(JOB).title).toBe("Chef");
  });

  it("are forgotten with a record that was deleted here", async () => {
    const { a, b, repo } = await windows();
    await title(repo, "Cook");
    await repo.remove("applications", "app_1");
    await b.create("applications", job({ title: "Cook" }));
    a.late("applications", job({ title: "Baker" }));
    await expect(title(repo, "Chef")).rejects.toMatchObject(REFUSED);
  });
});

describe("a change that finds nothing left to do", () => {
  it.each<[string, string, (repo: Repository, fn: () => never) => Promise<unknown>]>([
    ["settings", SETTINGS, (repo, fn) => repo.modifySettings(fn)], ["profile", PROFILE, (repo, fn) => repo.modifyProfile(fn)], ["a record", JOB, (repo, fn) => repo.modify("applications", "app_1", fn)],
  ])("ends as it says, and the page shows what the storage holds: %s", async (_, path, change) => {
    const { a, b, repo, page, stored } = await windows(), why = new Error("The row is gone.");
    await Promise.all([b.modifySettings(() => ({ followUpCadenceDays: 21 })), b.modifyProfile(() => ({ name: "Noor" })), b.update("applications", "app_1", { city: "Oslo" })]);
    expect(page(path)).not.toEqual(stored(path));
    await expect(change(repo, () => { throw why; })).rejects.toBe(why);
    expect([page(path), a.asked]).toEqual([stored(path), [`get ${path}`]]);
  });
});
