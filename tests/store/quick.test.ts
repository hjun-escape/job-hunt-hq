import { describe, it, expect, vi } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { STAGE_FIELDS, STEP_FIELDS } from "../../src/domain/changes";
import { defaultProfile } from "../../src/domain/defaults";
import { finishStep, markApplied, markContacted } from "../../src/domain/quickActions";
import type { Application } from "../../src/domain/types";
import { Repository } from "../../src/store/repository";
import { createStore } from "../../src/store/store";
import { PROFILE_PATH, SETTINGS_PATH, startSync } from "../../src/store/sync";
import { app, person, settings, step } from "../domain/made";
import { deafDb } from "./deafDb";
import { heldDb } from "./gatedDb";

const NOW = "2026-12-25T14:00:00.000Z";
const sable = app("Sable Media", "saved", step("Tailor resume", "2026-12-17"));
const noor = person("Noor Haddad", "2026-11-22");

/** A tracker that holds the settings, a profile, one job and one person, so that opening it writes nothing. `set` counts what
 * reaches the storage from then on. `slow` can stand between the page and that storage. */
async function boot(record: Application = sable, now = () => NOW, slow = (db: DB) => db) {
  const real = createFakeDb();
  real._load({ [SETTINGS_PATH]: { ...settings }, [PROFILE_PATH]: { ...defaultProfile(NOW) }, [`applications/${sable.id}`]: { ...record }, [`contacts/${noor.id}`]: { ...noor } });
  const set = vi.fn();
  const db = slow({
    ...real,
    doc: (path: string) => {
      const ref = real.doc(path);
      return { ...ref, set: (body: Record<string, unknown>) => { set(path); return ref.set(body); } };
    },
  } as unknown as DB);
  const store = createStore();
  await startSync(db, store, { homeTz: settings.homeTz, now: () => NOW }).ready;
  set.mockClear();
  const stored = async (path = `applications/${sable.id}`) => (await real.doc(path).get()).data() as unknown as Application & { lastContactedAt?: string };
  return { real, repo: new Repository(db, store, now), set, stored };
}

const apply = (repo: Repository) => repo.quick("applications", sable.id, STAGE_FIELDS, markApplied);
const GONE = { code: "not_found", message: "This is no longer in the storage, or you may no longer see it, so the change was not saved." };
const finish = (repo: Repository) => repo.quick("applications", sable.id, STEP_FIELDS, (a, _settings, now) => finishStep(a, { text: "Tailor resume", due: "2026-12-17" }, now));

it("writes once for an action and once for its Undo", async () => {
  const { repo, set, stored } = await boot();
  const change = await apply(repo);
  expect([set.mock.calls.length, await stored()]).toMatchObject([1, { statusId: "applied", appliedAt: "2026-12-25", nextAction: "Tailor resume" }]);
  await repo.undoQuick("applications", sable.id, change);
  expect([set.mock.calls.length, await stored()]).toEqual([2, { ...sable, updatedAt: NOW }]);
});
it("does the same for a contact", async () => {
  const { repo, set, stored } = await boot();
  const change = await repo.quick("contacts", noor.id, ["lastContactedAt"], (c, set, now) => markContacted(c, "2026-11-22", set, now));
  expect((await stored(`contacts/${noor.id}`)).lastContactedAt).toBe("2026-12-25");
  await repo.undoQuick("contacts", noor.id, change);
  expect([set.mock.calls.length, (await stored(`contacts/${noor.id}`)).lastContactedAt]).toEqual([2, "2026-11-22"]);
});
it.each([["3rd"], [undefined]])("mends a highest stage stored as %j, and Undo puts it back", async (maxStageRank) => {
  const { repo, stored } = await boot({ ...sable, maxStageRank: maxStageRank as never });
  const change = await apply(repo);
  expect((await stored()).maxStageRank).toBe(3);
  await repo.undoQuick("applications", sable.id, change);
  expect((await stored()).maxStageRank).toBe(maxStageRank);
});
it("keeps a text that stands in place of the activity, through the action and its Undo", async () => {
  const { repo, set, stored } = await boot({ ...sable, activity: "Called Noor Haddad" as never });
  const change = await apply(repo);
  expect([set.mock.calls.length, (await stored()).statusId, change.activity?.entry.type]).toEqual([1, "applied", "status"]);
  await repo.undoQuick("applications", sable.id, change);
  expect([(await stored()).statusId, JSON.stringify((await stored()).activity)]).toEqual(["saved", expect.stringContaining("Called Noor Haddad")]);
});
it("clears the mark for an unknown day in storage, and Undo sets it again", async () => {
  const { repo, stored } = await boot({ ...sable, appliedDayUnknown: true });
  const change = await apply(repo);
  expect("appliedDayUnknown" in (await stored())).toBe(false);
  await repo.undoQuick("applications", sable.id, change);
  expect((await stored()).appliedDayUnknown).toBe(true);
});
it("keeps the second of two actions sent together when the first is undone", async () => {
  const { repo, stored } = await boot();
  const [first] = await Promise.all([apply(repo), finish(repo)]);
  const { statusId, appliedAt, nextAction, activity } = await stored();
  expect([statusId, appliedAt, nextAction, activity]).toMatchObject(["applied", "2026-12-25", undefined, [{ to: "applied" }, { text: "Done: Tailor resume, due 2026-12-17" }]]);
  await repo.undoQuick("applications", sable.id, first);
  expect(await stored()).toMatchObject({ statusId: "saved", activity: [{ text: "Done: Tailor resume, due 2026-12-17" }] });
  expect((await stored()).nextAction).toBeUndefined();
});
it("lets an action, and an Undo, wait for the save before it", async () => {
  let held!: ReturnType<typeof heldDb>;
  const { repo, stored } = await boot(sable, () => NOW, (db) => (held = heldDb(db)).db);
  const first = apply(repo), second = finish(repo);
  await held.release();
  const undone = repo.undoQuick("applications", sable.id, await first);
  for (let i = 0; i < 2; i++) await held.release();
  await Promise.all([second, undone]);
  expect(await stored()).toMatchObject({ statusId: "saved", activity: [{ text: "Done: Tailor resume, due 2026-12-17" }] });
  expect((await stored()).nextAction).toBeUndefined();
});
it("gives an Undo its place right behind its action, also while that is still being saved, and ahead of what is asked for next", async () => {
  let held!: ReturnType<typeof heldDb>;
  const { repo, stored } = await boot(sable, () => NOW, (db) => (held = heldDb(db)).db);
  const pressed = apply(repo), undone = repo.undoQuick("applications", sable.id, pressed), chosen = repo.changeStatus(sable.id, "applied");
  for (let i = 0; i < 3; i++) await held.release();
  await Promise.all([pressed, undone, chosen]);
  expect(await stored()).toEqual({ ...sable, statusId: "applied", maxStageRank: 3, activity: [{ at: NOW, type: "status", from: "saved", to: "applied" }], updatedAt: NOW });
});
it("lets an Undo end well, and writes nothing, where its action was refused", async () => {
  const { real, repo, set, stored } = await boot();
  const both = () => { const pressed = apply(repo); return Promise.allSettled([pressed, repo.undoQuick("applications", sable.id, pressed)]); };
  set.mockImplementationOnce(() => { throw { code: "invalid_argument", message: "" }; });
  expect(await both()).toMatchObject([{ status: "rejected", reason: { code: "invalid_argument" } }, { status: "fulfilled" }]);
  expect([set.mock.calls.length, await stored()]).toEqual([1, sable]);
  await real.doc(`applications/${sable.id}`).delete();
  expect(await both()).toMatchObject([{ status: "rejected", reason: GONE }, { status: "fulfilled" }]);
});
it("lets a press, and an Undo, wait for the notes that were typed just before it", async () => {
  let held!: ReturnType<typeof heldDb>;
  const { repo, stored } = await boot(sable, () => NOW, (db) => (held = heldDb(db)).db);
  /** What was typed is sent as its box is left, which is right before the press. */
  const type = (notes: string) => repo.update("applications", sable.id, { notes });
  const [typed, pressed] = [type("Ask about the team"), apply(repo)];
  for (let i = 0; i < 2; i++) await held.release();
  await typed;
  const change = await pressed;
  expect(await stored()).toMatchObject({ statusId: "applied", notes: "Ask about the team" });
  const more = [type("Ask about the pay"), repo.undoQuick("applications", sable.id, change)];
  for (let i = 0; i < 2; i++) await held.release();
  await Promise.all(more);
  expect(await stored()).toMatchObject({ statusId: "saved", notes: "Ask about the pay" });
});
it("writes nothing for an Undo when the step was typed in again, and ends well", async () => {
  const { repo, set, stored } = await boot();
  const change = await finish(repo);
  for (const typed of [{ nextAction: "Tailor resume" }, { nextActionDue: "2026-12-17" }]) await repo.modify("applications", sable.id, () => typed);
  const before = await stored();
  set.mockClear();
  await expect(repo.undoQuick("applications", sable.id, change)).resolves.toBeUndefined();
  expect([set.mock.calls.length, await stored()]).toEqual([0, before]);
});
it("writes once for two Undos of one press sent together", async () => {
  const { repo, set, stored } = await boot();
  const change = await apply(repo);
  set.mockClear();
  await Promise.all([repo.undoQuick("applications", sable.id, change), repo.undoQuick("applications", sable.id, change)]);
  expect([set.mock.calls.length, await stored()]).toEqual([1, { ...sable, updatedAt: NOW }]);
});
const ELSEWHERE = { code: "changed", message: "This was changed somewhere else in the meantime, so nothing was changed here.", reason: "This was changed somewhere else in the meantime." };
const BY_YOU = { code: "changed", message: "You changed this a moment ago, so nothing was changed here. Look at it and press again.", reason: "You changed this a moment ago. Look at it and press again." };
it("writes nothing over a newer change, and says whose it is", async () => {
  const { real, repo, set, stored } = await boot();
  const change = await apply(repo);
  await repo.changeStatus(sable.id, "screening");
  await expect(repo.undoQuick("applications", sable.id, change)).rejects.toMatchObject(BY_YOU);
  await real.doc(`applications/${sable.id}`).set({ ...(await stored()), statusId: "final" });
  for (const late of [() => repo.undoQuick("applications", sable.id, change), () => apply(repo)]) await expect(late()).rejects.toMatchObject(ELSEWHERE);
  expect([set.mock.calls.length, (await stored()).statusId]).toEqual([2, "final"]);
});
describe("a press on a button that stands there again before the press before it is saved", () => {
  const contact = (repo: Repository) => repo.quick("contacts", noor.id, ["lastContactedAt"], (c, set, now) => markContacted(c, "2026-11-22", set, now));
  it("writes nothing, gets the answer of the first one, and can be taken back", async () => {
    const { repo, set, stored } = await boot();
    for (const [press, list, id] of [[apply, "applications", sable.id], [finish, "applications", sable.id], [contact, "contacts", noor.id]] as const) {
      set.mockClear();
      const before = await stored(`${list}/${id}`), [first, second] = await Promise.all([press(repo), press(repo)]);
      expect([second, set.mock.calls.length]).toEqual([first, 1]);
      await repo.undoQuick(list, id, second);
      expect([set.mock.calls.length, { ...(await stored(`${list}/${id}`)), updatedAt: "" }]).toEqual([2, { ...before, updatedAt: "" }]);
    }
  });
  it("is told so where the first one has landed although the storage said that it had not", async () => {
    const { real, repo, set, stored } = await boot();
    set.mockImplementationOnce(() => { void real.doc(`applications/${sable.id}`).set({ ...sable, statusId: "applied", appliedAt: "2026-12-25", maxStageRank: 3 }); throw { code: "invalid_argument", message: "" }; });
    await expect(apply(repo)).rejects.toMatchObject({ code: "invalid_argument" });
    await repo.undoQuick("applications", sable.id, await apply(repo));
    expect([set.mock.calls.length, (await stored()).statusId]).toEqual([2, "saved"]);
  });
  it("is refused where the record holds anything else by then, or the first one was taken back and another window has done it", async () => {
    const { real, repo, stored } = await boot(), change = await apply(repo), applied = await stored();
    await real.doc(`applications/${sable.id}`).set({ ...applied, appliedAt: "2026-12-24" });
    await expect(apply(repo)).rejects.toMatchObject(ELSEWHERE);
    await real.doc(`applications/${sable.id}`).set({ ...applied });
    await repo.undoQuick("applications", sable.id, change);
    await real.doc(`applications/${sable.id}`).set({ ...applied });
    await expect(apply(repo)).rejects.toMatchObject(ELSEWHERE);
  });
});
describe("a press while a change of the same record is on its way", () => {
  /** Both asked for before either is saved. What the page shows is from before both. */
  const pressed = async (first: (repo: Repository, real: DB) => Promise<unknown>) => {
    const { real, repo, stored } = await boot(), before = first(repo, real), press = finish(repo).catch((e: unknown) => e);
    await before;
    return [await press, (await stored()).nextAction];
  };
  it("is refused as a change of the person's own where it is one of this page", async () => {
    expect(await pressed((repo) => repo.update("applications", sable.id, { nextActionDue: "2026-12-26" }))).toEqual([expect.objectContaining(BY_YOU), "Tailor resume"]);
  });
  it("is refused as one of somebody else where that has changed anything of it too", async () => {
    const theirs = (real: DB, body: object) => real.doc(`applications/${sable.id}`).set({ ...sable, ...body });
    expect(await pressed((_, real) => theirs(real, { nextActionDue: "2026-12-26" }))).toEqual([expect.objectContaining(ELSEWHERE), "Tailor resume"]);
    expect(await pressed(async (repo, real) => { await theirs(real, { nextAction: "Call" }); await repo.update("applications", sable.id, { nextActionDue: "2026-12-26" }); })).toEqual([expect.objectContaining(ELSEWHERE), "Call"]);
  });
  it("goes through where only something else was changed", async () => {
    expect(await pressed((repo) => repo.update("applications", sable.id, { notes: "Called" }))).toEqual([expect.objectContaining({ fields: expect.anything() }), undefined]);
  });
});
it("says of an Undo whose row was changed beside it whose change that is", async () => {
  const { real, repo, stored } = await boot({ ...sable, nextActionDue: undefined });
  const change = await repo.quick("applications", sable.id, STEP_FIELDS, (a, _settings, now) => finishStep(a, { text: "Tailor resume", due: "" }, now));
  await real.doc(`applications/${sable.id}`).set({ ...(await stored()), nextActionDue: "2026-12-30" });
  await expect(repo.undoQuick("applications", sable.id, change)).rejects.toMatchObject(ELSEWHERE);
  await repo.update("applications", sable.id, { nextActionDue: "2026-12-31" }, { replace: true });
  await expect(repo.undoQuick("applications", sable.id, change)).rejects.toMatchObject(BY_YOU);
});
it("takes the first of two actions back while the second is still being saved", async () => {
  const { repo, stored } = await boot();
  const first = await apply(repo);
  const second = finish(repo);
  await repo.undoQuick("applications", sable.id, first);
  expect(await stored()).toMatchObject({ statusId: "saved", activity: [{ text: "Done: Tailor resume, due 2026-12-17" }] });
  await repo.undoQuick("applications", sable.id, await second);
  expect(await stored()).toEqual({ ...sable, updatedAt: NOW });
});
it("gives the Undo a time of its own", async () => {
  const times = [NOW, "2026-12-25T14:00:05.000Z"];
  const { repo, stored } = await boot(sable, () => times.shift() as string);
  await repo.undoQuick("applications", sable.id, await apply(repo));
  expect(await stored()).toEqual({ ...sable, updatedAt: "2026-12-25T14:00:05.000Z" });
});
it("does not make a record again that is gone, and says so as every other change does", async () => {
  const { repo, set } = await boot();
  const change = await apply(repo);
  await repo.remove("applications", sable.id);
  set.mockClear();
  for (const late of [() => repo.undoQuick("applications", sable.id, change), () => apply(repo)]) await expect(late()).rejects.toMatchObject(GONE);
  expect(set).not.toHaveBeenCalled();
});
it("writes nothing when it cannot tell what the action changed", async () => {
  const { repo, set, stored } = await boot();
  const note = { at: NOW, type: "note" as const };
  await expect(repo.quick("applications", sable.id, STEP_FIELDS, (a) => ({ ...a, activity: [note, note] }))).rejects.toThrow("An action adds at most one entry to the activity.");
  expect([set.mock.calls.length, await stored()]).toEqual([0, sable]);
});
it("leaves the record as it was when the save fails, and can be pressed again", async () => {
  const { repo, set, stored } = await boot();
  const refuse = () => { throw { code: "invalid_argument", message: "" }; };
  set.mockImplementationOnce(refuse);
  await expect(apply(repo)).rejects.toMatchObject({ code: "invalid_argument" });
  expect([repo.get("applications", sable.id), await stored()]).toEqual([sable, sable]);
  const change = await apply(repo);
  set.mockImplementationOnce(refuse);
  await expect(repo.undoQuick("applications", sable.id, change)).rejects.toMatchObject({ code: "invalid_argument" });
  expect((await stored()).statusId).toBe("applied");
  await repo.undoQuick("applications", sable.id, change);
  expect(await stored()).toEqual({ ...sable, updatedAt: NOW });
});

describe("on a list that is only the browser's own old copy", () => {
  const JOB = `applications/${sable.id}`;
  /** The page shows `sable`, and the storage holds what another window has made of it since. */
  async function onCopy(held: Application) {
    const page = await boot(held, () => NOW, (db) => {
      const deaf = deafDb(db, ["applications"]);
      deaf.copy("applications", sable);
      return deaf.db;
    });
    expect(page.repo.get("applications", sable.id)).toEqual(sable);
    return { ...page, elsewhere: (body: Application) => page.real.doc(JOB).set({ ...body }) };
  }
  const called = { ...sable, notes: "Called back" };

  it("Mark applied keeps the notes that another window has written, and so does its Undo", async () => {
    const { repo, set, stored, elsewhere } = await onCopy(called);
    const change = await apply(repo);
    expect(await stored()).toMatchObject({ statusId: "applied", appliedAt: "2026-12-25", notes: "Called back" });
    await elsewhere({ ...(await stored()), notes: "Called back twice" });
    await repo.undoQuick("applications", sable.id, change);
    expect([set.mock.calls.length, await stored()]).toEqual([2, { ...sable, notes: "Called back twice", updatedAt: NOW }]);
  });
  it("a step that another window has replaced is not finished", async () => {
    const other = { ...sable, nextAction: "Write to the team lead" };
    const { repo, set, stored } = await onCopy(other);
    await expect(finish(repo)).rejects.toMatchObject(ELSEWHERE);
    expect([set.mock.calls.length, await stored()]).toEqual([0, other]);
  });
  it("an Undo changes nothing when another window has moved the job on", async () => {
    const { repo, set, stored, elsewhere } = await onCopy(called);
    const change = await apply(repo), on = { ...(await stored()), statusId: "screening" };
    await elsewhere(on);
    await expect(repo.undoQuick("applications", sable.id, change)).rejects.toMatchObject(ELSEWHERE);
    expect([set.mock.calls.length, await stored()]).toEqual([1, on]);
  });
  it("a record that is gone is not made again, neither by a press nor by its Undo", async () => {
    const { real, repo, set, stored } = await onCopy(called);
    const change = await apply(repo);
    await real.doc(JOB).delete();
    set.mockClear();
    for (const late of [() => repo.undoQuick("applications", sable.id, change), () => finish(repo)]) await expect(late()).rejects.toMatchObject(GONE);
    expect([set.mock.calls.length, await stored()]).toEqual([0, undefined]);
  });
  it("an Undo with nothing left to take back writes nothing", async () => {
    const { repo, set, stored, elsewhere } = await onCopy(called);
    const change = await apply(repo);
    await elsewhere(called);
    set.mockClear();
    await expect(repo.undoQuick("applications", sable.id, change)).resolves.toBeUndefined();
    expect([set.mock.calls.length, await stored()]).toEqual([0, called]);
  });
});
