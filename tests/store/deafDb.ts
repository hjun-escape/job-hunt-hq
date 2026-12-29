import { sameJson } from "../../src/domain/json";
import { listAnswer, shown } from "./gapDb";

type Body = Record<string, unknown>;
/** How a page sees what it writes itself in a list. The contract says that this shows at once, unconfirmed, and leaves open whether
 * an answer names it as a change once more when it is confirmed. A deletion that is confirmed changes nothing in either of these. The
 * other two are for a storage that does it another way. */
export type OwnWrites = "unconfirmed, and confirmed as a change" | "unconfirmed, and confirmed without a change" | "only confirmed, ahead of the answer to the write" | "never";
export const OWN_WRITES: OwnWrites[] = ["unconfirmed, and confirmed as a change", "unconfirmed, and confirmed without a change", "only confirmed, ahead of the answer to the write", "never"];

/** What happens to a read instead: this code, an answer from the browser's own copy, or something else first. The read waits
 * for a promise that this gives, also for ever. */
type Fault = DbErrorCode | "cache" | (() => unknown);

const settle = () => new Promise<void>((done) => { setTimeout(done, 0); });

/** Wraps a fake db so that its page hears of these documents and lists only when the test says so, as when another
 * window has just saved and the news is still on its way. What the page reads and writes is the storage's own.
 * `asked` has every read of a document and every write, in their order. `own`: how it sees its own writes in those lists. */
export function deafDb(real: DB, deaf: string[], own: OwnWrites = "never") {
  const hears = new Map<string, (answer: never) => void>(), said = new Map<string, never>(), seen = new Map<string, DocumentSnapshot[]>();
  /** What the page has heard of each, and what it has written in the lists and is not confirmed. Undefined: a deletion. */
  const heard = new Map<string, Body[]>(), waiting = new Map<string, Body | undefined>();
  const asked: string[] = [], refused = new Set<string>();
  let faults: Fault[] = [], news: (() => Promise<unknown>)[] = [];

  const listen = (path: string) => (next: (answer: never) => void) => {
    hears.set(path, next);
    const last = said.get(path);
    if (last) queueMicrotask(() => next(last));
    return () => {};
  };
  const doc = (path: string) => {
    const ref = real.doc(path);
    const get = async () => {
      asked.push(`get ${path}`);
      const fault = faults.shift();
      if (typeof fault === "function") await fault();
      else if (fault && fault !== "cache") throw { code: fault, message: "" };
      const answer = await ref.get();
      await news.shift()?.();
      return fault === "cache" ? { ...answer, metadata: { fromCache: true, hasPendingWrites: false } } : answer;
    };
    /** Without a body it is a deletion. */
    const write = async (body?: Body) => {
      asked.push(`${body ? "set" : "delete"} ${path}`);
      const list = path.split("/")[0], isRefused = refused.has(path), copy = structuredClone(body), isSeen = own !== "never" && deaf.includes(list);
      if (isSeen && own !== "only confirmed, ahead of the answer to the write") {
        waiting.set(path, copy);
        tell(list, false);
      }
      if (isSeen) await settle();
      if (!isRefused) await (copy ? ref.set(copy) : ref.delete());
      if (isSeen) {
        if (!isRefused) heard.set(list, [...(heard.get(list) ?? []).filter(({ id }) => id !== ref.id), ...(copy ? [copy] : [])]);
        // What was refused goes from the view again, if it was there.
        if (waiting.delete(path) || !isRefused) tell(list, false);
        await settle();
      }
      if (isRefused) throw { code: "resource_exhausted", message: "" };
    };
    return { ...ref, get, set: write, delete: () => write(), ...(deaf.includes(path) ? { onSnapshot: listen(path) } : {}) };
  };
  const collection = (path: string) => ({ ...real.collection(path), ...(deaf.includes(path) ? { onSnapshot: listen(path) } : {}) });
  /** The answers of a list name as a change only what is another one than in the answer before. */
  const tell = (path: string, fromCache: boolean) => {
    const before = seen.get(path) ?? [], written = [...waiting].filter(([at]) => at.startsWith(`${path}/`)).map(([, body]) => body), mine = written.filter((body) => body !== undefined);
    const docs = [...(heard.get(path) ?? []).filter(({ id }) => !waiting.has(`${path}/${id}`)), ...mine].map((body) => {
      const isWaiting = mine.includes(body), old = before.find(({ id }) => id === body.id), was = old?.data();
      const isSame = !path.includes("/") && sameJson(was, body) && (own !== "unconfirmed, and confirmed as a change" || old?.metadata.hasPendingWrites === isWaiting);
      return shown(was && isSame ? was : structuredClone(body), fromCache, isWaiting);
    });
    seen.set(path, docs);
    const none = { id: "main", exists: false, data: () => undefined, metadata: { fromCache, hasPendingWrites: false } };
    const answer = (path.includes("/") ? docs[0] ?? none : listAnswer(docs, before, fromCache, written.length > mine.length)) as never;
    said.set(path, answer);
    hears.get(path)?.(answer);
  };
  const say = (path: string, bodies: Body[], fromCache: boolean) => {
    heard.set(path, structuredClone(bodies));
    tell(path, fromCache);
  };
  return {
    db: { doc, collection } as unknown as DB,
    asked,
    /** The page hears what the storage holds by now. */
    hear: async (path: string) => {
      const answers = path.includes("/") ? [await real.doc(path).get()] : (await real.collection(path).get()).docs;
      say(path, answers.map((answer) => answer.data()).filter((body) => body !== undefined), false);
    },
    /** The page hears this from the storage only now, though the storage may have gone on since. */
    late: (path: string, ...bodies: object[]) => say(path, bodies as Body[], false),
    /** The page gets this from the browser's own copy, also when it only listens later. */
    copy: (path: string, ...bodies: object[]) => say(path, bodies as Body[], true),
    /** The next reads go like this, one after another. */
    fail: (...next: Fault[]) => { faults = next; },
    /** The storage has given the next answers when these happen, one for each, and the page gets the answer only after that. */
    meanwhile: (...next: (() => Promise<unknown>)[]) => { news = next; },
    /** From now on every write of these is refused. */
    refuse: (...paths: string[]) => { for (const path of paths) refused.add(path); },
  };
}
