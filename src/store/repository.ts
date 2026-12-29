import { describeDbError, errorCode, isTransient } from "../capabilities/errors";
import type { DbLike } from "../capabilities/types";
import { changeOf, takeBack, type FieldChange } from "../domain/changes";
import { browserTimeZone, defaultProfile, defaultSettings } from "../domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep, type NewAnswer, type NewApplication, type NewAsset, type NewCompany, type NewContact, type NewInterview, type NewPrep } from "../domain/factories";
import { ID_PREFIX, newId, nowIso } from "../domain/ids";
import { sameJson } from "../domain/json";
import { migrateSettings } from "../domain/migrate";
import { appendActivity, applyStatusChange, findStatus, rankReached } from "../domain/status";
import { COLLECTIONS, type ActivityEntry, type Answer, type Application, type AssetDoc, type CollectionName, type Company, type Contact, type EntityMap, type Interview, type PrepItem, type Profile, type Settings } from "../domain/types";
import { changedFields, replacesUnseen, seenDuring, withChange } from "../domain/unseen";
import { whole, wholeProfile, wholeSettings } from "../domain/whole";
import { adoptDocument, sendRows } from "./rowKeys";
import type { Store, StoreState } from "./store";
import { hasContent, PROFILE_PATH, SETTINGS_PATH } from "./sync";

export class RepoError extends Error {
  /** The message without the part that says that nothing was saved: for one that names first what was not. */
  readonly reason: string;
  /** `cause`: the refusal behind this one, where it has a code of its own. `reason`: only where the message has more. */
  constructor(public readonly code: string, message: string, options?: { cause?: unknown; reason?: string }) {
    super(message, options);
    this.name = "RepoError";
    this.reason = options?.reason ?? message;
  }
}

/** The record is not the one that a button, or its Undo, was pressed for. Somebody else was faster, or the person themselves, with a
 * change that this page has saved only since. */
const changedMeanwhile = (byUs: boolean) => (byUs
  ? new RepoError("changed", "You changed this a moment ago, so nothing was changed here. Look at it and press again.", { reason: "You changed this a moment ago. Look at it and press again." })
  : new RepoError("changed", "This was changed somewhere else in the meantime, so nothing was changed here.", { reason: "This was changed somewhere else in the meantime." }));

/** `replace`: what a change may go over although the page has not shown it. `true` is everything, where the person was asked before
 * or the change itself looks whether it still fits.
 * Else the fields that the change works out from what the storage holds, so that nobody has looked at them. */
export interface ChangeOptions<T> { replace?: true | readonly (keyof T & string)[] }

/** A change that waits for its turn or is being made. */
interface Asked {
  path: string;
  /** What the person had seen when they asked for it. Until it is its turn, this is what the page had then. */
  seen: object;
  /** Those of the same document that were on their way by then. */
  before: Asked[];
  /** What it changes, once that is known. */
  change?: { held: object; next: object };
  /** The refusal, where this is the change that it began with. */
  refusal?: RepoError;
}

/** These fields of a document, also those that it does not have. */
const only = (doc: object, fields: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(fields.map((name) => [name, Object.hasOwn(doc, name) ? (doc as Record<string, unknown>)[name] : undefined]));

/** How often one change reads at most, while the page keeps hearing something else. */
const MOST_READS = 3;

/** How long a change waits for one reading. The changes after it wait too, so one that never answers must not hold them for ever. */
export const READ_LIMIT_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** What `answer` gives, or nothing when that takes longer than this. A later answer, or a later refusal, goes nowhere. */
async function within<T>(ms: number, answer: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([answer, new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/** JSON has no `undefined`; a full `set` must not carry such keys, so drop them recursively. */
export function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function toRepoError(e: unknown): RepoError {
  if (e instanceof RepoError) return e;
  return new RepoError(errorCode(e) ?? "unknown", describeDbError(e), { reason: describeDbError(e, true) });
}

export class Repository {
  /** One promise chain per document path, so a read-modify-write never reads a copy of the
   * store that is stale because an earlier write to the same document is still in flight. */
  private readonly writeChains = new Map<string, Promise<unknown>>();
  /** The changes of each document that have not ended, the oldest first. */
  private readonly onTheWay = new Map<string, Asked[]>();
  /** What this window has stored last in each field, as far as the person knows. It is more than one thing where the answer was a
   * fault, since the storage can hold it or not. */
  private readonly own = new Map<string, Map<string, unknown[]>>();
  /** The last press of each button of a record, by its path and by the fields it changes: the record before and after it. */
  private readonly pressed = new Map<string, { before: object; after: object; change: FieldChange }>();

  constructor(
    private readonly db: DbLike | null,
    private readonly store: Store,
    private readonly now: () => string = nowIso,
  ) {}

  /** Nothing can be changed here: no database in this view, storage that failed, or somebody who may only look.
   * Ask this before offering a change. The store's own `readOnly` is about storage alone. */
  get readOnly(): boolean {
    const { readOnly, canEdit } = this.store.getState();
    return this.db === null || readOnly || !canEdit;
  }

  private requireDb(): DbLike {
    const { readOnly, canEdit } = this.store.getState();
    if (!this.db || readOnly) throw toRepoError({ code: "read_only" });
    if (!canEdit) throw new RepoError("read_only", "Only the owner and Editors of this tracker can change it.");
    return this.db;
  }

  private requireSettings(): Settings {
    const s = this.store.getState().settings;
    if (!s) throw new RepoError("not_ready", "Settings are not loaded yet.");
    return s;
  }

  private requireProfile(): Profile {
    const p = this.store.getState().profile;
    if (!p) throw new RepoError("not_ready", "Profile is not loaded yet.");
    return p;
  }

  /** Asks the storage, and once more after a passing fault. A second try sends the same document again, on purpose also when
   * somebody else has saved in between: the first one may have landed although its answer was a fault, and what lies there then
   * can be that same document. */
  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof RepoError) throw e;
      if (isTransient(e)) {
        await sleep(200 + Math.random() * 300);
        try {
          return await fn();
        } catch (e2) {
          throw toRepoError(e2);
        }
      }
      throw toRepoError(e);
    }
  }

  /** Runs `fn` after every earlier write queued for `path` has settled -- the real platform
   * confirms a write before its subscription echoes it back, so a caller that reads the
   * store right after a sibling write's promise resolves can otherwise still see stale data. */
  private serialize<T>(path: string, fn: () => Promise<T>): Promise<T> {
    const prior = this.writeChains.get(path) ?? Promise.resolve();
    const result = prior.then(fn, fn);
    this.writeChains.set(path, result.catch(() => undefined));
    return result;
  }

  /** What the page has of this document, or had when it was `page`. */
  private pageOf(path: string, page = this.store.getState()): object {
    const { settings, profile } = page, [list, id] = path.split("/");
    return (path === SETTINGS_PATH ? settings : path === PROFILE_PATH ? profile : (page[list as CollectionName] as Record<string, object>)[id]) ?? {};
  }

  /** `serialize` for a change that somebody asks for now, going by what they see. That is what the page has, except where an earlier
   * change is on its way, see `seenDuring`. One that ended before it could read anything may have been of any field. A box that
   * says what it has shown them, see `knowing` in the store, knows better than either. */
  private ask<T>(path: string, fn: (asked: Asked) => Promise<T>): Promise<T> {
    const known = this.store.known(), isTold = known !== this.store.getState();
    const before = this.onTheWay.get(path) ?? [], asked: Asked = { path, seen: this.pageOf(path, known), before };
    this.onTheWay.set(path, [...before, asked]);
    return this.serialize(path, async () => {
      if (!isTold) asked.seen = before.reduce((now, { seen, change }) => (change ? seenDuring(seen, now, change.held, change.next) : seen), asked.seen);
      try {
        return await fn(asked);
      } finally {
        asked.before = []; // else a long row of changes would keep all of them
        const others = this.onTheWay.get(path)!.filter((other) => other !== asked);
        if (others.length > 0) this.onTheWay.set(path, others);
        else this.onTheWay.delete(path);
      }
    });
  }

  /** What `fn` makes of `held`, which the storage holds. It is refused where that goes over something that the person has not seen,
   * see `replacesUnseen`. Changes that were asked for before anybody could hear of a refusal are refused with the same one, so that
   * the person is told once. `show` puts `held` on the page: then they see it, and can ask for the same again. A change that throws
   * because it finds nothing left to do shows it too. */
  private apply<T extends object>(asked: Asked, held: T, fn: (held: T) => T, show: () => void, replace: ChangeOptions<T>["replace"] = []): T {
    asked.change = { held, next: held };
    try {
      const next = fn(held), own = this.own.get(asked.path);
      asked.change = { held, next };
      const unseen = replace !== true && changedFields(held, next).some((name) => {
        const [was, is, would] = [asked.seen, held, next].map((doc) => only(doc, [name])), mine = own?.get(name) ?? [was[name]];
        return !(replace as readonly string[]).includes(name) && mine.every((value) => replacesUnseen(was, is, would, { [name]: value }));
      });
      if (!unseen) return next;
      const told = asked.before.find(({ refusal }) => refusal)?.refusal;
      throw told ?? (asked.refusal = new RepoError("changed_elsewhere", "This was changed elsewhere in the meantime. Nothing was saved, and you now see what is stored.",
        { reason: "This was changed elsewhere in the meantime, and you now see what is stored." }));
    } catch (e) {
      if (this.pageOf(asked.path) !== held) show();
      throw e;
    }
  }

  /** Puts a document into the storage. All that this changes there is this window's own from then on. After a fault it can have
   * landed or not, and the page can have shown it for a moment, so then it is one thing more that the person knows. */
  private async send(path: string, next: object, held: object = this.pageOf(path), seen: object = held): Promise<void> {
    const db = this.requireDb(), own = this.own.get(path) ?? new Map<string, unknown[]>();
    const knows = changedFields(held, next).map((name) => {
      const [was, is, would] = [seen, held, next].map((doc) => only(doc, [name])[name]), known = [was, ...(own.get(name) ?? [])];
      return { name, known, now: withChange(known, is, would) };
    });
    this.own.set(path, own);
    try {
      await this.guard(() => db.doc(path).set(next as Record<string, unknown>));
    } catch (e) {
      for (const { name, known, now } of knows) own.set(name, [...known, now]);
      throw e;
    }
    for (const { name, now } of knows) own.set(name, [now]);
  }

  /** What the storage itself holds here, for a change that is about to be put on it: the page can have an old copy, and one of
   * the browser is no answer. No answer in time is none either. Nothing for a document that is missing or has nothing in it. */
  private async readStored(path: string, what: "settings" | "profile" | "record"): Promise<Record<string, unknown> | undefined> {
    const db = this.requireDb();
    let answer: DocumentSnapshot | undefined, cause: unknown;
    try {
      answer = await within(READ_LIMIT_MS, this.guard(() => db.doc(path).get()));
    } catch (e) {
      cause = e;
    }
    this.requireDb(); // the tracker can have become read-only meanwhile
    if (!answer || answer.metadata.fromCache) throw new RepoError("not_ready", `The ${what} could not be read just now, so nothing was changed. Try again.`, { cause, reason: `The ${what} could not be read just now. Try again.` });
    return hasContent(answer) ? answer.data() : undefined;
  }

  /** What the storage holds, as `comeIn` makes it when it arrives, and what the page has by then. The page can hear of something
   * newer while an answer is on its way. When it has heard anything meanwhile, and not what the answer holds, nobody can
   * tell which of the two is newer, so the storage is asked again. After MOST_READS the last answer counts, because late news of
   * the saves of this page looks the same. So news that comes in during that last reading, and that its answer does not hold, is
   * lost to the save that follows. `found`: all that the answers held, the last one at the end.
   *
   * It has heard something when what it has of the document is another object, or `heard` says something else. For a record that is
   * the number of times that its list has brought news, and for the settings that of their answers: both stay the same object where
   * somebody has put them back as the page has them, see `startSync`. What this page saves or deletes in the list, or is refused there,
   * counts as nothing, also when the list shows it. That gives something up: a record that another window changes and puts back just as
   * this page has it is not noticed when that comes in together with the page's own echo, or without a change from a deletion of this
   * page until nothing of this page is on its way any more. Such a change is then put on what was read before that, and what the other
   * window has put back is lost. */
  private async readFresh<T, P extends T | undefined>(path: string, what: "settings" | "profile" | "record", page: () => P, comeIn: (stored: object) => T, heard: () => number = () => 0): Promise<{ held?: T; shown: P; found: T[] }> {
    const found: T[] = [];
    for (let before = page(), count = heard(), reads = 1; ; reads++) {
      const stored = await this.readStored(path, what), held = stored && comeIn(stored), shown = page(), now = heard();
      if (held) found.push(held);
      if ((shown === before && now === count) || sameJson(held, shown) || reads === MOST_READS) return { held, shown, found };
      [before, count] = [shown, now];
    }
  }

  /** The settings or the profile that a change is put on: what the storage holds. It is the page's own object where that holds the
   * same, or where the storage has none. `adopt` hears of any other one. Nothing is read before the page has any. */
  private async latest<T extends Settings | Profile>(path: string, what: "settings" | "profile", page: () => T, comeIn: (stored: object) => T, adopt?: (shown: T, held: T) => void): Promise<T> {
    const { held, shown } = await this.readFresh(path, what, page, comeIn, () => (what === "settings" ? this.store.getState().heard.settings : 0));
    if (!held || sameJson(held, shown)) return shown;
    adopt?.(shown, held);
    return held;
  }

  /** Every record is written whole, so that the storage, the sync and the page hold it in the same form. `read`: all that was
   * found in the storage just before, if anybody looked. */
  private async write<K extends CollectionName>(collection: K, doc: EntityMap[K], read?: EntityMap[K][], held?: EntityMap[K], seen?: object): Promise<EntityMap[K]> {
    const clean = whole(collection, doc.id, stripUndefined(doc)), write = { list: collection, id: doc.id, body: clean };
    this.store.wrote({ ...write, step: "saving" });
    try {
      await this.send(`${collection}/${doc.id}`, clean, held, seen);
    } catch (e) {
      this.store.wrote({ ...write, step: "refused" });
      throw e;
    }
    // We put it into the store ourselves instead of waiting for the subscription: on the real platform that echo
    // arrives asynchronously, and until then every page would show the record as it was.
    this.show(collection, clean, read);
    return clean;
  }

  /** The page shows this record from now on, which is what the storage holds. `read`: what was found there before. */
  private show<K extends CollectionName>(collection: K, doc: EntityMap[K], read?: EntityMap[K][]): void {
    this.store.wrote({ list: collection, id: doc.id, step: "saved", body: doc, read });
    const current = this.store.getState()[collection] as Record<string, EntityMap[K]>;
    this.store.setState({ [collection]: { ...current, [doc.id]: doc } } as unknown as Partial<StoreState>);
  }

  /** The page does not show this record any more: the storage has none. */
  private drop(collection: CollectionName, id: string): void {
    this.own.delete(`${collection}/${id}`);
    this.store.wrote({ list: collection, id, step: "deleted" });
    const { [id]: _gone, ...rest } = this.store.getState()[collection] as Record<string, unknown>;
    this.store.setState({ [collection]: rest } as unknown as Partial<StoreState>);
  }

  get<K extends CollectionName>(collection: K, id: string): EntityMap[K] | undefined {
    return (this.store.getState()[collection] as Record<string, EntityMap[K]>)[id];
  }

  /** Begins at once. Whoever reads the storage, or changes this record, waits for it as for every other write of this page. */
  async create<K extends CollectionName>(collection: K, doc: EntityMap[K]): Promise<EntityMap[K]> {
    const path = `${collection}/${doc.id}`, made = this.write(collection, doc);
    this.writeChains.set(path, Promise.allSettled([this.writeChains.get(path), made]));
    return made;
  }

  /** Puts a change on a record, inside its write chain. The record is stored whole, so the change goes on top of what the storage
   * holds: a page that was asleep or lost its connection has not heard of everything, and would put an old copy back. This costs a
   * reading before every save, and the page does not wait for it: a box that is left shows its text at once. `fn` gives back the
   * same object when there is nothing to change. Then nothing is written, and the page shows what was read. The same goes for a
   * change that `apply` refuses. A record that is gone is not made again: it goes from the page too. */
  private change<K extends CollectionName>(collection: K, id: string, fn: (current: EntityMap[K]) => EntityMap[K], options?: ChangeOptions<EntityMap[K]>): Promise<EntityMap[K]> {
    return this.ask(`${collection}/${id}`, (asked) => this.changeInTurn(asked, collection, id, fn, options));
  }

  /** `change` for one whose turn it is. */
  private async changeInTurn<K extends CollectionName>(asked: Asked, collection: K, id: string, fn: (current: EntityMap[K]) => EntityMap[K], { replace }: ChangeOptions<EntityMap[K]> = {}): Promise<EntityMap[K]> {
    const { held, shown, found } = await this.readFresh(asked.path, "record", () => this.get(collection, id), (stored) => whole(collection, id, stored), () => this.store.getState().heard[collection]);
    if (!held) {
      this.drop(collection, id);
      throw new RepoError("not_found", "This is no longer in the storage, or you may no longer see it, so the change was not saved.", { reason: "This is no longer in the storage, or you may no longer see it." });
    }
    const current = shown && sameJson(held, shown) ? shown : held, show = () => this.show(collection, current, found);
    const next = this.apply(asked, current, fn, show, replace);
    if (next !== current) return this.write(collection, next, found, current, asked.seen);
    if (current !== shown) show();
    return current;
  }

  async update<K extends CollectionName>(collection: K, id: string, patch: Partial<EntityMap[K]>, options?: ChangeOptions<EntityMap[K]>): Promise<EntityMap[K]> {
    return this.change(collection, id, (current) => ({ ...current, ...patch, updatedAt: this.now() }), options);
  }

  /** Read-modify-write inside the per-document chain: `fn` sees the document as it is at write
   * time, so a nested-object patch built while an earlier write is still in flight never
   * clobbers the sibling field that write just set. Use it whenever a patch spreads a nested object. */
  async modify<K extends CollectionName>(collection: K, id: string, fn: (current: EntityMap[K]) => Partial<EntityMap[K]>, options?: ChangeOptions<EntityMap[K]>): Promise<EntityMap[K]> {
    return this.change(collection, id, (current) => ({ ...current, ...fn(current), updatedAt: this.now() }), options);
  }

  async remove(collection: CollectionName, id: string): Promise<void> {
    const db = this.requireDb();
    await this.serialize(`${collection}/${id}`, async () => {
      this.store.wrote({ list: collection, id, step: "deleting" });
      try {
        await this.guard(() => db.doc(`${collection}/${id}`).delete());
      } catch (e) {
        this.store.wrote({ list: collection, id, step: "kept" });
        throw e;
      }
      this.drop(collection, id);
    });
  }

  async saveSettings(settings: Settings): Promise<void> {
    this.requireDb();
    await this.serialize(SETTINGS_PATH, async () => {
      const next = stripUndefined({ ...settings, updatedAt: this.now() });
      await this.send(SETTINGS_PATH, next);
      this.store.setState({ settings: next });
    });
  }

  /** Read-modify-write the settings singleton inside its own write chain: `fn` sees what the storage holds. See modifyProfile.
   * `{ replace: true }` is for whoever asked the person before. */
  async modifySettings(fn: (current: Settings) => Partial<Settings>, { replace }: ChangeOptions<Settings> = {}): Promise<Settings> {
    this.requireDb();
    return this.ask(SETTINGS_PATH, async (asked) => {
      const current = await this.latest(SETTINGS_PATH, "settings", () => this.requireSettings(),
        // A home that cannot be read is the one that the page shows, which may have been opened in another zone.
        (stored) => wholeSettings(migrateSettings(stored as Settings), defaultSettings(this.store.getState().settings?.homeTz ?? browserTimeZone(), this.now())));
      const next = this.apply(asked, current, (held) => stripUndefined({ ...held, ...fn(held), updatedAt: this.now() }), () => this.store.setState({ settings: current }), replace);
      await this.send(SETTINGS_PATH, next, current, asked.seen);
      this.store.setState({ settings: next });
      return next;
    });
  }

  async saveProfile(profile: Profile): Promise<void> {
    this.requireDb();
    await this.serialize(PROFILE_PATH, () => this.writeProfile(this.store.getState().profile, { ...profile, updatedAt: this.now() }));
  }

  /** `replaced`: what the storage goes back to when this is refused. */
  private async writeProfile(replaced: Profile | null, profile: Profile, seen?: object): Promise<Profile> {
    const next = stripUndefined(profile);
    sendRows(replaced, profile, next);
    await this.send(PROFILE_PATH, next, replaced ?? undefined, seen);
    this.store.setState({ profile: next });
    return next;
  }

  /** Read-modify-write the singleton inside its own write chain -- like `modify`, but for the
   * one-per-app profile/settings documents. They are stored whole, so `fn` sees the document as the
   * storage holds it at write time: whatever another window has saved in it stays, also when the page
   * has not heard of it, or hears of it only during the reading, and two un-awaited calls (each patching a
   * different field) both land. In the same field, `apply` keeps it. What can be lost is what another window
   * saves in the moment between the last reading and the writing: this page has not heard of it by then, or
   * heard of it during the last of the three readings. */
  async modifyProfile(fn: (current: Profile) => Partial<Profile>): Promise<Profile> {
    this.requireDb();
    return this.ask(PROFILE_PATH, async (asked) => {
      const current = await this.latest(PROFILE_PATH, "profile", () => this.requireProfile(), (stored) => wholeProfile(stored, defaultProfile(this.now())),
        (shown, held) => adoptDocument(shown, held, "read"));
      const next = this.apply(asked, current, (held) => ({ ...held, ...fn(held), updatedAt: this.now() }), () => this.store.setState({ profile: current }));
      return this.writeProfile(current, next, asked.seen);
    });
  }

  /** Runs the writes of a restore. `restoring` of the store says so until they are done or have stopped. `brings`: the paths of the
   * records that it writes. One of these that the page saw go before is gone no longer: it is on its way back. */
  async restore<T>(brings: ReadonlySet<string>, run: () => Promise<T>): Promise<T> {
    const gone = { ...this.store.getState().gone };
    for (const list of COLLECTIONS) gone[list] = new Set([...gone[list]].filter((id) => !brings.has(`${list}/${id}`)));
    this.store.setState({ restoring: true, gone });
    try {
      return await run();
    } finally {
      this.store.setState({ restoring: false });
    }
  }

  async createCompany(input: NewCompany): Promise<Company> {
    return this.create("companies", buildCompany(input, newId(ID_PREFIX.companies), this.now()));
  }

  async createApplication(input: NewApplication): Promise<Application> {
    const status = findStatus(this.requireSettings(), input.statusId);
    if (!status) throw new RepoError("invalid", `Unknown status ${input.statusId}.`);
    const doc = buildApplication({ ...input, maxStageRank: rankReached(status) }, newId(ID_PREFIX.applications), this.now());
    return this.create("applications", doc);
  }

  async createContact(input: NewContact): Promise<Contact> {
    return this.create("contacts", buildContact(input, newId(ID_PREFIX.contacts), this.now()));
  }

  async createAsset(input: NewAsset): Promise<AssetDoc> {
    return this.create("assets", buildAsset(input, newId(ID_PREFIX.assets), this.now()));
  }

  async createAnswer(input: NewAnswer): Promise<Answer> {
    return this.create("answers", buildAnswer(input, newId(ID_PREFIX.answers), this.now()));
  }

  async createInterview(input: NewInterview): Promise<Interview> {
    if (!this.get("applications", input.applicationId)) throw new RepoError("not_found", `No application ${input.applicationId}.`);
    return this.create("interviews", buildInterview(input, newId(ID_PREFIX.interviews), this.now()));
  }

  async createPrep(input: NewPrep): Promise<PrepItem> {
    return this.create("prep", buildPrep(input, newId(ID_PREFIX.prep), this.now()));
  }

  async changeStatus(appId: string, statusId: string, note?: string): Promise<Application> {
    return this.change("applications", appId, (app) => {
      const status = findStatus(this.requireSettings(), statusId);
      if (!status) throw new RepoError("invalid", `Unknown status ${statusId}.`);
      return applyStatusChange(app, status, this.now(), note);
    }, { replace: ["closedReasonId", "activity"] });
  }

  async logActivity(appId: string, entry: Omit<ActivityEntry, "at">): Promise<Application> {
    return this.change("applications", appId, (app) => appendActivity(app, entry, this.now()), { replace: ["activity"] });
  }

  /** Whether these fields hold what this window has put there itself, as far as they are no longer as they `were`. */
  private changedByUs(path: string, were: object, are: object, names: readonly string[]): boolean {
    const [was, is] = [were, are].map((doc) => only(doc, names)), own = this.own.get(path);
    const changed = names.filter((name) => !sameJson(was[name], is[name]));
    return changed.length > 0 && changed.every((name) => own?.get(name)?.some((value) => sameJson(value, is[name])));
  }

  /** One press of a button as one write. `act` gets the record as it is by then, and answers with what becomes of it, or
   * null when it is no longer the one the person saw, so nothing else has to ask that. `fields` are those that `act` changes.
   * The answer is what `undoQuick` needs.
   *
   * On a slow connection somebody can leave the page and come back before a press is saved. The button stands there again then, and they
   * press it once more. Where the first press has done all of it, the second one gets the answer of the first and writes nothing. */
  async quick<K extends "applications" | "contacts">(
    collection: K, id: string, fields: readonly (keyof EntityMap[K])[],
    act: (current: EntityMap[K], settings: Settings, now: string) => EntityMap[K] | null,
  ): Promise<FieldChange> {
    const path = `${collection}/${id}`, press = `${path} ${fields.join()}`, seen = this.pageOf(path), names = fields as readonly string[];
    let change!: FieldChange;
    await this.change(collection, id, (current) => {
      const doIt = (record: EntityMap[K]) => act(record, this.requireSettings(), this.now()), next = doIt(current);
      if (!next) {
        const last = this.pressed.get(press);
        if (!last || !doIt(last.before as EntityMap[K]) || !sameJson(only(last.after, names), only(current, names))) throw changedMeanwhile(this.changedByUs(path, seen, current, names));
        change = last.change;
        return current;
      }
      // Before the write: if this threw after it, the page would say "Not saved" about a record that is. And a write whose answer is a
      // fault can have landed.
      change = changeOf(current, next, [...fields]);
      this.pressed.set(press, { before: current, after: next, change });
      return next;
    }, { replace: true });
    return change;
  }

  /** Takes back what `quick` changed and nothing else. If any of it was changed again since, all of it stays. If all of it is
   * back already, by hand or by an Undo before this one, there is nothing to write, and that is no error.
   *
   * `change` can be the answer of a `quick` for this record that is still on its way. The Undo has its turn behind it then, and ahead
   * of all that is asked for later, which is newer. Where that `quick` was refused, there is nothing to take back either. */
  async undoQuick(collection: "applications" | "contacts", id: string, change: FieldChange | Promise<FieldChange>): Promise<void> {
    await this.ask(`${collection}/${id}`, async (asked) => {
      const made = await Promise.resolve(change).catch(() => null);
      if (!made) return;
      await this.changeInTurn(asked, collection, id, (current) => {
        const { next, kept } = takeBack(current, made);
        if (kept.length > 0) {
          const left = { ...made.beside, ...Object.fromEntries(Object.entries(made.fields).map(([name, { to }]) => [name, to])) };
          throw changedMeanwhile(this.changedByUs(`${collection}/${id}`, left, current, Object.keys(left)));
        }
        return next === current ? current : { ...next, updatedAt: this.now() };
      }, { replace: true });
      for (const [press, last] of this.pressed) if (last.change === made) this.pressed.delete(press); // it is no longer done
    });
  }
}
