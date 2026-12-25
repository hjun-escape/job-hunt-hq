/** Wraps a fake db so `set`/`delete` resolve at once while the real write waits for `flush()` -- the
 * platform confirms a write before its subscription echoes it, without any timer. */
export function gatedDb(db: DB): { db: DB; flush: () => Promise<void> } {
  const queued: (() => Promise<void>)[] = [];
  const wrapped = {
    ...db,
    doc: (path: string) => {
      const real = db.doc(path);
      return {
        ...real,
        set: (body: Record<string, unknown>) => { queued.push(() => real.set(body)); return Promise.resolve(); },
        delete: () => { queued.push(() => real.delete()); return Promise.resolve(); },
      };
    },
  } as unknown as DB;
  return { db: wrapped, flush: async () => { while (queued.length) await (queued.shift() as () => Promise<void>)(); } };
}

/** Wraps a fake db so each `set` waits for its own `release()`, oldest first: a slow save whose end
 * the test decides. */
export function heldDb(db: DB): { db: DB; release: () => Promise<void> } {
  const waiting: (() => void)[] = [];
  const wrapped = {
    ...db,
    doc: (path: string) => {
      const real = db.doc(path);
      return { ...real, set: (body: Record<string, unknown>) => new Promise<void>((resolve) => { waiting.push(resolve); }).then(() => real.set(body)) };
    },
  } as unknown as DB;
  // A write reaches `set` a few promise steps after the edit that asked for it, and lands a few after it is let go.
  const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  return { db: wrapped, release: async () => { await settle(); waiting.shift()?.(); await settle(); } };
}
