/** Wraps a fake db and notes every change and every lease that is asked for, such as "set companies/co_1".
 * With `refuse` it turns each of them down, as the platform does for somebody who may only look. */
export function watchedDb(db: DB, { refuse = false } = {}): { db: DB; asked: string[] } {
  const asked: string[] = [];
  const note = <A extends unknown[], R>(what: string, path: string, go: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    asked.push(`${what} ${path}`);
    if (refuse) throw { code: "invalid_argument", message: "" };
    return go(...args);
  };
  const doc = (real: DocumentReference): DocumentReference => ({
    ...real,
    set: note("set", real.path, real.set),
    update: note("update", real.path, real.update),
    delete: note("delete", real.path, real.delete),
    acquire: note("lease", real.path, real.acquire),
    collection: (path) => collection(real.collection(path)),
  });
  const collection = (real: CollectionReference): CollectionReference => ({
    ...real,
    doc: (id) => doc(real.doc(id)),
    add: note("add", real.path, real.add),
  });
  return { db: { doc: (path) => doc(db.doc(path)), collection: (path) => collection(db.collection(path)) }, asked };
}
