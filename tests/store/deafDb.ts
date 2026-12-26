type Body = Record<string, unknown>;
/** What happens to a read instead: this code, an answer from the browser's own copy, or something else first. */
type Fault = DbErrorCode | "cache" | (() => void | Promise<void>);

/** Wraps a fake db so that its page hears of these documents only when the test says so, as when another window has just
 * saved and the news is still on its way. What the page reads and writes is the storage's own. `asked` has every read of a
 * document and every write, in their order. */
export function deafDb(real: DB, deaf: string[]) {
  const hears = new Map<string, (answer: DocumentSnapshot) => void>(), said = new Map<string, DocumentSnapshot>();
  const asked: string[] = [];
  let faults: Fault[] = [];

  const doc = (path: string) => {
    const ref = real.doc(path);
    const get = async () => {
      asked.push(`get ${path}`);
      const answer = await ref.get(), fault = faults.shift();
      if (typeof fault === "function") await fault();
      else if (fault && fault !== "cache") throw { code: fault, message: "" };
      return fault === "cache" ? { ...answer, metadata: { fromCache: true, hasPendingWrites: false } } : answer;
    };
    const set = async (body: Body) => { asked.push(`set ${path}`); await ref.set(body); };
    const onSnapshot = (next: (answer: DocumentSnapshot) => void) => {
      hears.set(path, next);
      const last = said.get(path);
      if (last) queueMicrotask(() => next(last));
      return () => {};
    };
    return { ...ref, get, set, ...(deaf.includes(path) ? { onSnapshot } : {}) };
  };
  const say = (path: string, body: Body | undefined, fromCache: boolean) => {
    const answer: DocumentSnapshot = { id: "main", exists: body !== undefined, data: () => body, metadata: { fromCache, hasPendingWrites: false } };
    said.set(path, answer);
    hears.get(path)?.(answer);
  };
  return {
    db: { ...real, doc } as unknown as DB,
    asked,
    /** The page hears what the storage holds by now. */
    hear: async (path: string) => say(path, (await real.doc(path).get()).data(), false),
    /** The page gets this from the browser's own copy, also when it only listens later. */
    copy: (path: string, body: object) => say(path, structuredClone(body) as Body, true),
    /** The next reads go like this, one after another. What a function does comes after the storage has answered. */
    fail: (...next: Fault[]) => { faults = next; },
  };
}
