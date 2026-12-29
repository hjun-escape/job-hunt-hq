import type { DbLike } from "../capabilities/types";
import { defaultProfile, defaultSettings } from "../domain/defaults";
import { nowIso } from "../domain/ids";
import { sameJson } from "../domain/json";
import { migrateSettings, versionOf, type Migration } from "../domain/migrate";
import { COLLECTIONS, type Settings } from "../domain/types";
import { whole, wholeProfile, wholeSettings } from "../domain/whole";
import { adoptDocument, forgetRows } from "./rowKeys";
import type { Store, StoreState } from "./store";

export interface SyncOptions {
  homeTz: string;
  now?: () => string;
  onError?: (e: DbError) => void;
  migrations?: Migration[];
  /** Spec §9: how long a singleton subscription may deliver only cache-only misses before the
   * banner shows instead of "Connecting…" forever. Once both are there, it is also how long the page
   * waits for a list that sends nothing before it opens without it. Default 15000ms. */
  definitiveTimeoutMs?: number;
  /** Injectable timer for the definitive-snapshot watchdog; defaults to setTimeout/clearTimeout.
   * Tests pass a synchronous fake so the timeout path is deterministic. */
  timer?: (fn: () => void, ms: number) => () => void;
  /** Whether this viewer is an Editor or the owner. Below that every write is refused, so the sync writes
   * nothing: default singletons and settings moved to a new version stay in memory. (A path hidden by an
   * access rule reads like a missing document.) Default true. */
  canEdit?: boolean;
}
export interface SyncHandle {
  stop(): void;
  ready: Promise<void>;
}

export const SETTINGS_PATH = "settings/main";
export const PROFILE_PATH = "profile/main";

export interface RetryOptions {
  isStopped: () => boolean;
  fail: (e: DbError) => void;
}

/** Spec §9: re-subscribe a terminated listener once, then give up via `fail`. Safe when `attach`
 * invokes the error callback synchronously (the first attempt's unsubscribe is still torn down and
 * `current` always points at the live listener). */
export function retryOnce(attach: (onError: (e: DbError) => void) => Unsubscribe, opts: RetryOptions): Unsubscribe {
  let current: Unsubscribe | null = null;
  let attempted = false;
  let retryRequested = false;
  const onError = (e: DbError) => {
    if (opts.isStopped()) return;
    if (attempted) {
      opts.fail(e);
      return;
    }
    attempted = true;
    if (current) {
      current();
      current = attach(onError);
    } else {
      retryRequested = true; // errored inside the first attach(): re-attach below, once it returns
    }
  };
  const first = attach(onError);
  if (retryRequested) {
    first();
    current = attach(onError);
  } else {
    current = first;
  }
  return () => current?.();
}

/** An empty document counts as missing: taking a lease on a missing one may create it. Anything in it is
 * someone's settings or profile, though, whatever else is wrong with it, and must never be replaced by the defaults. */
export function hasContent(snap: DocumentSnapshot): boolean {
  return snap.exists && Object.keys(snap.data() ?? {}).length > 0;
}

/** A record as this page has saved it, without `body` when it was deleted, and all that stood there before. */
interface Saved { body?: unknown; replaced: unknown[] }

/** Whether a record from the cache is older than what this page has saved: it stood there before, or its time is an
 * earlier one. The first does not go by the clock, since the one of another device can be ahead. A later change from a
 * device whose clock is behind is taken for an older one, and waits until the storage itself answers. A deletion has no
 * time, so nothing from the cache counts as newer. */
function isOlder(record: unknown, { body, replaced }: Saved): boolean {
  const time = (one: unknown) => { const at = (one as { updatedAt?: unknown }).updatedAt; return typeof at === "string" ? Date.parse(at) : NaN; };
  return !body || replaced.some((one) => sameJson(one, record)) || time(record) < time(body);
}

/** What this page has sent of each record of a list, the last one at the end. Undefined: a deletion. When it comes in, it is no news,
 * see `heard` in the store. It is kept until an answer shows it confirmed or the storage refuses it: after that, the same comes from
 * somebody else. A save that has failed can have landed all the same, and then it counts as news, which costs no more than a reading. */
function sentWrites() {
  const sent = new Map<string, unknown[]>();
  const put = (id: string, all: unknown[]) => { if (all.length > 0) sent.set(id, all); else sent.delete(id); };
  return {
    ids: () => [...sent.keys()],
    add(id: string, body?: unknown): void { put(id, [...(sent.get(id) ?? []), body]); },
    refused(id: string, body?: unknown): void {
      const all = sent.get(id) ?? [], at = all.lastIndexOf(body);
      put(id, all.filter((_, i) => i !== at));
    },
    /** An answer shows this confirmed, or the record gone. Says whether that is from this page. What it had sent before that is done
     * with too: an answer can leave out what stood there for a moment. */
    confirmed(id: string, body?: unknown): boolean {
      const all = sent.get(id) ?? [], at = all.map((one) => sameJson(one, body)).lastIndexOf(true);
      put(id, all.slice(at + 1));
      return at >= 0;
    },
  };
}

/** The name of the limit for the lists, among those of the settings and the profile. */
const LISTS = "lists";

/** Subscribe the store to every collection plus the two singletons; seed defaults once when missing. */
export function startSync(db: DbLike, store: Store, opts: SyncOptions): SyncHandle {
  const now = opts.now ?? nowIso;
  const timer = opts.timer ?? ((fn: () => void, ms: number) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); });
  const timeoutMs = opts.definitiveTimeoutMs ?? 15000;
  const canEdit = opts.canEdit ?? true;
  const unsubs: Unsubscribe[] = [];
  const pending = new Set<string>([...COLLECTIONS, "settings", "profile"]);
  let stopped = false;
  let failed = false;
  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  /** Whether the page has opened, and not by a failure. */
  let isOpen = false;
  const open = () => {
    if (stopped || store.getState().ready) return;
    settleDefinitive(LISTS);
    isOpen = true;
    store.setState({ ready: true });
    resolveReady();
  };
  /** A list that sends nothing at all, not even an empty answer of the browser's own copy, does not keep the others from the person for
   * ever: the page opens without it, and says of it that it has not arrived. It has to have the settings and the profile. */
  const markReady = (key: string) => {
    pending.delete(key);
    if (pending.size === 0) open();
    else if (!pending.has("settings") && !pending.has("profile") && !store.getState().ready) arm(LISTS, open);
  };
  /** Terminal for the whole sync: at most one transition and one `onError` call, no matter
   * how many of the nine subscriptions hit a terminal error. If settings/profile never made
   * it out of a listener before this fires, seed in-memory defaults so every page's
   * `useSettings()`/`useProfile()` still has something to render instead of throwing. */
  const fail = (e: DbError) => {
    if (stopped || failed) return;
    failed = true;
    for (const cancel of definitive.values()) cancel();
    definitive.clear();
    opts.onError?.(e);
    const s = store.getState();
    store.setState({
      readOnly: true,
      ready: true,
      settings: s.settings ?? defaultSettings(opts.homeTz, now()),
      profile: s.profile ?? defaultProfile(now()),
    });
    resolveReady();
  };

  /** Spec §9: a cache-only miss should be followed by a definitive snapshot; if none arrives, show the banner instead of "Connecting…" forever. */
  const definitive = new Map<string, () => void>();
  const arm = (key: string, then: () => void) => {
    if (definitive.has(key)) return;
    definitive.set(key, timer(() => { definitive.delete(key); then(); }, timeoutMs));
  };
  const armDefinitive = (key: string) => arm(key, () => fail({ code: "unavailable", message: "Storage never became definitive." }));
  const settleDefinitive = (key: string) => { definitive.get(key)?.(); definitive.delete(key); };
  /** What the page then holds of the settings or the profile is what the storage has, or its lack of it, or else what the browser's own
   * copy has. What the page has written itself, such as the defaults, comes from no copy. */
  const heardFrom = (key: "settings" | "profile", { metadata: { fromCache, hasPendingWrites } }: DocumentSnapshot): Partial<StoreState> => {
    const { settledOnServer, heldByCopy } = store.getState();
    if (!fromCache) return settledOnServer[key] ? {} : { settledOnServer: { ...settledOnServer, [key]: true } };
    return hasPendingWrites || heldByCopy[key] ? {} : { heldByCopy: { ...heldByCopy, [key]: true } };
  };

  async function seed(path: string, build: () => Record<string, unknown>): Promise<void> {
    const ref = db.doc(path);
    const lease = await ref.acquire({ holder: `seed-${Math.random().toString(36).slice(2)}`, ttlMs: 5000 });
    if (!lease.acquired) return;
    const snap = await ref.get();
    if (!hasContent(snap)) await ref.set(build());
  }

  /** Spec §2: a migration runs once, guarded by a lease on settings/main; the loser waits for the winner's write to arrive. */
  async function migrateWithLease(targetVersion: number): Promise<void> {
    const ref = db.doc(SETTINGS_PATH);
    const lease = await ref.acquire({ holder: `migrate-${Math.random().toString(36).slice(2)}`, ttlMs: 5000 });
    if (!lease.acquired) return;
    const fresh = await ref.get();
    const data = fresh.data() as unknown as Settings;
    if (!hasContent(fresh) || versionOf(data) >= targetVersion) return;
    await ref.set(migrateSettings(data, opts.migrations) as unknown as Record<string, unknown>);
  }

  unsubs.push(
    retryOnce(
      (onError) =>
        db.doc(SETTINGS_PATH).onSnapshot((snap) => {
          if (stopped) return;
          // A cache-only miss is not proof the document is absent; the definitive snapshot follows on
          // its own -- arm the watchdog instead of seeding.
          if (!hasContent(snap)) {
            if (snap.metadata.fromCache) { armDefinitive("settings"); return; }
            settleDefinitive("settings");
            if (!canEdit) { store.setState({ settings: defaultSettings(opts.homeTz, now()), ...heardFrom("settings", snap) }); markReady("settings"); return; }
            void seed(SETTINGS_PATH, () => defaultSettings(opts.homeTz, now()) as unknown as Record<string, unknown>).catch(fail);
            return;
          }
          // A cache-only hit is real data (an offline viewer's own cache), so populate the store,
          // mark ready, and settle the watchdog on it just like a definitive hit -- the page has
          // data, so the "never became definitive" banner must not fire. The migration write stays
          // gated on a definitive snapshot, though: writing from a cache-only read risks writing
          // back stale data before the definitive one arrives.
          settleDefinitive("settings");
          const raw = snap.data() as unknown as Settings;
          const migrated = migrateSettings(raw, opts.migrations);
          // Only on the page, so that somebody who may only look has whole settings too, and looking writes nothing. They stay the
          // page's own object while nothing in them has changed, since what is worked out by them is kept by that, see `stageRules`.
          const { settings: mine, heard } = store.getState(), settings = wholeSettings(migrated, defaultSettings(opts.homeTz, now()));
          store.setState({ settings: sameJson(settings, mine) ? mine : settings, heard: { ...heard, settings: heard.settings + 1 }, ...heardFrom("settings", snap) });
          // The store already holds the migrated settings; a failed write just means the next page
          // load retries the migration, so report it without flipping the page read-only. A viewer
          // below Editor leaves the writing to the next editor who opens the page.
          if (canEdit && !snap.metadata.fromCache && migrated !== raw) void migrateWithLease(migrated.schemaVersion).catch((e) => opts.onError?.(e as DbError));
          markReady("settings");
        }, onError),
      { isStopped: () => stopped, fail },
    ),
  );

  unsubs.push(
    retryOnce(
      (onError) =>
        db.doc(PROFILE_PATH).onSnapshot((snap) => {
          if (stopped) return;
          if (!hasContent(snap)) {
            if (snap.metadata.fromCache) { armDefinitive("profile"); return; }
            settleDefinitive("profile");
            if (!canEdit) { store.setState({ profile: defaultProfile(now()), ...heardFrom("profile", snap) }); markReady("profile"); return; }
            void seed(PROFILE_PATH, () => defaultProfile(now()) as unknown as Record<string, unknown>).catch(fail);
            return;
          }
          settleDefinitive("profile");
          const profile = wholeProfile(snap.data(), defaultProfile(now()));
          adoptDocument(store.getState().profile, profile);
          store.setState({ profile, ...heardFrom("profile", snap) });
          markReady("profile");
        }, onError),
      { isStopped: () => stopped, fail },
    ),
  );

  for (const name of COLLECTIONS) {
    /** The list without the writes of this page that are still on their way. */
    const known: Record<string, unknown> = { ...store.getState()[name] };
    /** What this page has saved. An answer from the cache can be older than that: whether the storage ever gives one is not
     * known, and its contract does not rule it out. An entry goes when the storage itself answers with the record confirmed, or
     * without it, except while the view still leaves it out after a deletion of this page. It goes too when the cache shows the
     * record confirmed, as it was saved or newer. Like the list above it outlives a subscription that begins again. */
    const saved = new Map<string, Saved>();
    /** The records whose deletion is on its way. The view leaves them out before the storage has answered, so an answer
     * without one of them says nothing about it: it goes from the page, and all that is known of it stays as it was. */
    const going = new Set<string>();
    const sent = sentWrites();
    unsubs.push(store.onWrite((write) => {
      if (write.list !== name) return;
      const { id } = write, was = known[id];
      const hold = (body?: unknown, read: unknown[] = []) => saved.set(id, { body, replaced: [...(saved.get(id)?.replaced ?? []), was, ...read] });
      if (write.step === "saving") {
        sent.add(id, write.body);
      } else if (write.step === "refused") {
        sent.refused(id, write.body);
      } else if (write.step === "saved") {
        if (sameJson(write.body, was)) return; // an answer has shown it confirmed already
        hold(write.body, write.read);
        known[id] = write.body;
      } else if (write.step === "deleting") {
        sent.add(id);
        going.add(id);
      } else if (write.step === "deleted") {
        going.delete(id);
        hold();
        delete known[id];
      } else {
        sent.refused(id);
        going.delete(id);
        const page: Record<string, unknown> = store.getState()[name];
        if (was && !page[id]) store.setState({ [name]: { ...page, [id]: was } });
      }
    }));
    unsubs.push(
      retryOnce(
        (onError) => {
          /** The records that this subscription has shown confirmed. It can say only of those that they are gone. */
          let seen = new Set<string>();
          /** What its last answer has shown of this page unconfirmed: these records, and that these are gone. */
          let waiting = new Set<string>(), leaving = new Set<string>();
          return db.collection(name).onSnapshot((snap) => {
            if (stopped) return;
            const before = store.getState();
            const page: Record<string, unknown> = before[name];
            const { fromCache } = snap.metadata;
            const map: Record<string, unknown> = {};
            /** The records of which this answer shows what this page has written itself. */
            const written = new Set<string>();
            for (const d of snap.docs) {
              // Whole at once: what this page has saved is so too, and the comparisons go by content. A record in which nothing has
              // changed stays the page's own object, since what is worked out for a record is kept by that, see `oncePerJob`.
              const answer = whole(name, d.id, d.data()), mine = page[d.id], body = sameJson(answer, mine) ? mine : answer, own = saved.get(d.id);
              // What this page has saved or deleted was on its way, and the record is as it was before that: the storage has refused it.
              const isBack = (waiting.has(d.id) || leaving.has(d.id)) && sameJson(answer, known[d.id]);
              if (d.metadata.hasPendingWrites || sent.confirmed(d.id, answer) || isBack) written.add(d.id);
              if (!d.metadata.hasPendingWrites) {
                if (fromCache && own && body !== mine && isOlder(body, own)) continue;
                known[d.id] = body;
                saved.delete(d.id);
              }
              map[d.id] = body;
            }
            // The cache can be empty or hold only a part, also when a subscription begins again, so a known record that
            // it leaves out stays, unless this subscription has shown it. A write that was refused was never known.
            const here = new Set(snap.docs.map((d) => d.id));
            for (const id of waiting) if (!known[id]) written.add(id); // it was new: refused too, or still on its way
            // The view can still leave a record out when its deletion was refused already. Until it has the record back, or nothing of this
            // page is on its way any more, that says as little about it as while the deletion is `going`. So a record that another window
            // deletes in that time can come back from the browser's own copy, until the storage answers while nothing of this page is on its
            // way any more: nothing in the answer tells the two cases apart.
            const stillLeaving = new Set(snap.metadata.hasPendingWrites ? [...leaving, ...going].filter((id) => !here.has(id)) : []);
            for (const id of new Set([...Object.keys(known), ...saved.keys()])) {
              if (here.has(id) || going.has(id) || stillLeaving.has(id)) continue;
              if (!fromCache) saved.delete(id);
              if ((!fromCache || seen.has(id)) && !saved.has(id)) delete known[id];
            }
            seen = new Set(snap.docs.filter((d) => !d.metadata.hasPendingWrites || seen.has(d.id)).map((d) => d.id));
            const put = fromCache ? { ...known, ...map } : map;
            for (const id of going) if (!here.has(id)) delete put[id];
            for (const id of sent.ids()) if (!here.has(id) && sent.confirmed(id)) written.add(id);
            // The contract does not say whether a write is a change once more when it is confirmed. Where it is none, all that tells of it
            // is that a record is unconfirmed no more. A deletion that is confirmed changes nothing, and only the answer as a whole says that
            // something is still on its way. So from a deletion until nothing is, an answer without a change can be the end of one.
            const changes = snap.docChanges(), unconfirmed = new Set(snap.docs.filter((d) => d.metadata.hasPendingWrites).map((d) => d.id));
            const isOwn = changes.length > 0 ? changes.every(({ doc }) => written.has(doc.id)) : leaving.size > 0 || [...waiting].some((id) => !unconfirmed.has(id));
            waiting = unconfirmed;
            leaving = stillLeaving;
            const patch: Partial<StoreState> = { [name]: put, ...(isOwn ? {} : { heard: { ...before.heard, [name]: before.heard[name] + 1 } }) };
            // Cached records are the browser's own copy until the page opens: nobody can write before that, nor ever if a list
            // fails first. Afterwards the cache also shows what was added on this page.
            const mark = !fromCache ? "fromServer" : snap.docs.length > 0 && pending.size > 0 && !isOpen ? "fromCopy" : null;
            if (mark && !before[mark][name]) patch[mark] = { ...before[mark], [name]: true }; // a known list stays known
            store.setState(patch);
            markReady(name);
          }, onError);
        },
        { isStopped: () => stopped, fail },
      ),
    );
  }

  return {
    stop() {
      stopped = true;
      unsubs.forEach((u) => u());
      for (const cancel of definitive.values()) cancel();
      definitive.clear();
      forgetRows();
    },
    ready,
  };
}
