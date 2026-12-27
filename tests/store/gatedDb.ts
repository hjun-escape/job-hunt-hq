/** Wraps a fake db so `set`/`delete` resolve at once while the real write waits for `flush()` -- the
 * platform confirms a write before its subscription echoes it, without any timer. Whoever reads the
 * document gets what was confirmed: only the subscription is behind. */
export function gatedDb(db: DB): { db: DB; flush: () => Promise<void> } {
  const queued: (() => Promise<void>)[] = [];
  const confirmed = new Map<string, Record<string, unknown> | undefined>(); // undefined: deleted
  const wrapped = {
    ...db,
    doc: (path: string) => {
      const real = db.doc(path);
      return {
        ...real,
        get: async () => {
          const answer = await real.get(), body = confirmed.get(path);
          return confirmed.has(path) ? { ...answer, exists: !!body, data: () => body } : answer;
        },
        set: (body: Record<string, unknown>) => { confirmed.set(path, body); queued.push(() => real.set(body)); return Promise.resolve(); },
        delete: () => { confirmed.set(path, undefined); queued.push(() => real.delete()); return Promise.resolve(); },
      };
    },
  } as unknown as DB;
  return { db: wrapped, flush: async () => { while (queued.length) await (queued.shift() as () => Promise<void>)(); confirmed.clear(); } };
}

/** Wraps a fake db so each `set` waits for its own `release()`, oldest first: a slow save whose end
 * the test decides. `release(false)` makes it fail. With `atOnce` the page sees its own write before
 * that, as on the platform, and sees it go again when the save fails. */
export function heldDb(db: DB, atOnce = false): { db: DB; release: (ok?: boolean) => Promise<void> } {
  const waiting: ((ok: boolean) => void)[] = [];
  const wrapped = {
    ...db,
    doc: (path: string) => {
      const real = db.doc(path);
      const set = async (body: Record<string, unknown>) => {
        const before = await real.get();
        if (atOnce) await real.set(body);
        const mine = await real.get();
        const ok = await new Promise<boolean>((resolve) => { waiting.push(resolve); });
        if (ok) return real.set(body);
        if (atOnce && (await real.get()) === mine) await real.set(before.data() as Record<string, unknown>);
        throw { code: "invalid_argument", message: "" };
      };
      return { ...real, set };
    },
  } as unknown as DB;
  // A write reaches `set` a few promise steps after the edit that asked for it, and lands a few after it is let go.
  const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  return { db: wrapped, release: async (ok = true) => { await settle(); waiting.shift()?.(ok); await settle(); } };
}

/** Wraps a fake db whose storage is there until `fail()`: then every list is lost for good, as when the platform
 * takes back the access to it. */
export function failingDb(db: DB): { db: DB; fail: () => void } {
  const lost: ((e: DbError) => void)[] = [];
  const collection = (path: string): CollectionReference => {
    const real = db.collection(path);
    return { ...real, onSnapshot: (next, error) => { if (error) lost.push(error); return real.onSnapshot(next, error); } };
  };
  // The app subscribes once more to each before it gives up, and that one is lost too.
  return { db: { doc: db.doc, collection }, fail: () => { for (let i = 0; i < lost.length; i++) lost[i]({ code: "revoked", message: "" }); } };
}
