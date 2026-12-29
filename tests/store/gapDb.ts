/** One record of a list, as a subscription shows it. `mine`: this page wrote it, and the storage has not confirmed it. */
export function shown(body: object, fromCache: boolean, mine = false): DocumentSnapshot {
  return { id: (body as { id: string }).id, exists: true, data: () => body as Record<string, unknown>, metadata: { fromCache, hasPendingWrites: mine } };
}

/** An answer of a list. Its changes are those since `seen`, the answer before it in the same subscription. `isDeleting`: it leaves
 * out a record whose deletion by this page the storage has not confirmed. Only the answer as a whole says so. */
export function listAnswer(docs: DocumentSnapshot[], seen: DocumentSnapshot[], fromCache: boolean, isDeleting = false): QuerySnapshot {
  const at = (list: DocumentSnapshot[], id: string) => list.findIndex((d) => d.id === id);
  const changes: DocumentChange[] = [];
  for (const doc of docs) {
    const oldIndex = at(seen, doc.id);
    if (oldIndex < 0 || seen[oldIndex]?.data() !== doc.data()) changes.push({ type: oldIndex < 0 ? "added" : "modified", doc, oldIndex, newIndex: at(docs, doc.id) });
  }
  for (const doc of seen) if (at(docs, doc.id) < 0) changes.push({ type: "removed", doc, oldIndex: at(seen, doc.id), newIndex: -1 });
  return { docs, size: docs.length, empty: docs.length === 0, docChanges: () => changes, metadata: { fromCache, hasPendingWrites: isDeleting || docs.some((d) => d.metadata.hasPendingWrites) } };
}

/** Wraps a fake db so that its connection can go and come back, as src/types/claude/db.d.ts describes it: in the gap
 * the lists answer from the cache, a write of this page shows at once and unconfirmed, and what the storage refuses
 * goes from the view again. `asked` has the path of every write, also of those that were refused. */
export function gapDb(real: DB) {
  const mine = new Map<string, Record<string, unknown> | null>(); // null: deleted here
  const views = new Set<() => void>();
  const asked: string[] = [];
  let gap = false;
  let refusal: DbErrorCode | null = null;
  const show = () => views.forEach((view) => view());

  const write = async (path: string, body: Record<string, unknown> | null, save: () => Promise<void>) => {
    asked.push(path);
    mine.set(path, structuredClone(body));
    show();
    await Promise.resolve();
    mine.delete(path);
    if (!refusal) return save();
    show();
    throw { code: refusal, message: "" };
  };
  const collection = (name: string) => ({
    ...real.collection(name),
    onSnapshot: (next: (snap: QuerySnapshot) => void) => {
      let stored: DocumentSnapshot[] | null = null;
      let seen: DocumentSnapshot[] = [];
      const view = () => {
        if (!stored) return;
        const own = [...mine].filter(([path]) => path.startsWith(`${name}/`));
        const docs = stored.filter((d) => !mine.has(`${name}/${d.id}`)).map((d) => shown(d.data() as object, gap));
        for (const [, body] of own) if (body) docs.push(shown(body, gap, true));
        const answer = listAnswer(docs, seen, gap, own.some(([, body]) => !body));
        seen = docs;
        next(answer);
      };
      views.add(view);
      const stop = real.collection(name).onSnapshot((snap) => { stored = snap.docs; view(); });
      return () => { views.delete(view); stop(); };
    },
  });
  const doc = (path: string) => {
    const ref = real.doc(path);
    return { ...ref, set: (body: Record<string, unknown>) => write(path, body, () => ref.set(body)), delete: () => write(path, null, () => ref.delete()) };
  };
  return {
    db: { ...real, doc, collection } as unknown as DB,
    asked,
    lose: () => { gap = true; show(); },
    back: () => { gap = false; show(); },
    /** From now on every write is refused with this code, or saved with null. */
    refuse: (code: DbErrorCode | null) => { refusal = code; },
  };
}
