import { describe, it, expect } from "vitest";
import { createFakeDb, viewerMay, type DbRule } from "../../src/capabilities/fakeDb";

const tick = () => new Promise<void>((r) => queueMicrotask(r));

describe("path grammar", () => {
  const db = createFakeDb();
  it("rejects odd document paths and even collection paths", () => {
    expect(() => db.doc("tasks")).toThrow(TypeError);
    expect(() => db.collection("tasks/t1")).toThrow(TypeError);
    expect(() => db.doc("tasks/../t1")).toThrow(TypeError);
  });
  it("accepts nested paths", () => {
    expect(db.doc("boards/b1/columns/c2").path).toBe("boards/b1/columns/c2");
    expect(db.collection("boards/b1/columns").path).toBe("boards/b1/columns");
  });
});

describe("documents", () => {
  it("set/get/delete round-trip; missing docs read as not existing", async () => {
    const db = createFakeDb();
    const ref = db.doc("tasks/t1");
    expect((await ref.get()).exists).toBe(false);
    await ref.set({ title: "a", tags: ["x"] });
    const snap = await ref.get();
    expect(snap.exists).toBe(true);
    expect(snap.id).toBe("t1");
    expect(snap.data()).toEqual({ title: "a", tags: ["x"] });
    expect(Object.isFrozen(snap.data())).toBe(true);
    await ref.delete();
    expect((await ref.get()).exists).toBe(false);
  });

  it("update merges nested objects, replaces arrays, and requires existence", async () => {
    const db = createFakeDb();
    const ref = db.doc("tasks/t1");
    await expect(ref.update({ a: 1 })).rejects.toMatchObject({ code: "invalid_argument" });
    await ref.set({ nested: { a: 1, b: 2 }, list: [1, 2] });
    await ref.update({ nested: { b: 3 }, list: [9] });
    expect((await ref.get()).data()).toEqual({ nested: { a: 1, b: 3 }, list: [9] });
  });

  it("set rejects non-object bodies", async () => {
    const db = createFakeDb();
    await expect(db.doc("tasks/t1").set([] as unknown as Record<string, unknown>)).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("onSnapshot fires initially and on every change until unsubscribed", async () => {
    const db = createFakeDb();
    const seen: boolean[] = [];
    const off = db.doc("tasks/t1").onSnapshot((s) => seen.push(s.exists));
    await tick();
    await db.doc("tasks/t1").set({ x: 1 });
    off();
    await db.doc("tasks/t1").set({ x: 2 });
    expect(seen).toEqual([false, true]);
  });

  it("get on unchanged document returns the same snapshot object", async () => {
    const db = createFakeDb();
    const ref = db.doc("tasks/t1");
    await ref.set({ x: 1 });
    const snap1 = await ref.get();
    const snap2 = await ref.get();
    expect(snap1).toBe(snap2);
  });
});

describe("collections and queries", () => {
  async function seeded() {
    const db = createFakeDb();
    await db.doc("apps/a1").set({ title: "b", rank: 2, tags: ["ca"] });
    await db.doc("apps/a2").set({ title: "a", rank: 5, tags: ["us", "ca"] });
    await db.doc("apps/a3").set({ title: "c", tags: [] });
    await db.doc("other/o1").set({ title: "z" });
    return db;
  }

  it("lists direct children ordered by id", async () => {
    const db = await seeded();
    const snap = await db.collection("apps").get();
    expect(snap.docs.map((d) => d.id)).toEqual(["a1", "a2", "a3"]);
    expect(snap.size).toBe(3);
  });

  it("filters with where operators", async () => {
    const db = await seeded();
    expect((await db.collection("apps").where("rank", ">=", 3).get()).docs.map((d) => d.id)).toEqual(["a2"]);
    expect((await db.collection("apps").where("tags", "array-contains", "ca").get()).docs.map((d) => d.id)).toEqual(["a1", "a2"]);
    expect((await db.collection("apps").where("title", "in", ["a", "c"]).get()).docs.map((d) => d.id)).toEqual(["a2", "a3"]);
    expect((await db.collection("apps").where("rank", "==", 2).get()).docs.map((d) => d.id)).toEqual(["a1"]);
  });

  it("orders with missing fields last and applies limit", async () => {
    const db = await seeded();
    expect((await db.collection("apps").orderBy("rank", "desc").get()).docs.map((d) => d.id)).toEqual(["a2", "a1", "a3"]);
    expect((await db.collection("apps").orderBy("title").limit(2).get()).docs.map((d) => d.id)).toEqual(["a2", "a1"]);
  });

  it("add mints an id and doc() without id mints one too", async () => {
    const db = createFakeDb();
    const ref = await db.collection("apps").add({ title: "n" });
    expect(ref.path.startsWith("apps/")).toBe(true);
    expect((await ref.get()).exists).toBe(true);
    expect(db.collection("apps").doc().id.length).toBeGreaterThan(4);
  });

  it("onSnapshot reports added, modified and removed changes", async () => {
    const db = await seeded();
    const events: string[][] = [];
    const off = db.collection("apps").onSnapshot((snap) => events.push(snap.docChanges().map((c) => `${c.type}:${c.doc.id}`)));
    await tick();
    await db.doc("apps/a1").set({ title: "b2" });
    await db.doc("apps/a3").delete();
    off();
    expect(events[0]).toEqual(["added:a1", "added:a2", "added:a3"]);
    expect(events[1]).toEqual(["modified:a1"]);
    expect(events[2]).toEqual(["removed:a3"]);
  });

  it("keeps the same snapshot object for documents that did not change", async () => {
    const db = await seeded();
    const deliveries: DocumentSnapshot[][] = [];
    const off = db.collection("apps").onSnapshot((snap) => deliveries.push(snap.docs));
    await tick();
    await db.doc("apps/a1").set({ title: "changed" });
    off();
    const [first, second] = deliveries;
    const byId = (list: DocumentSnapshot[], id: string) => list.find((d) => d.id === id)!;
    expect(byId(second, "a1")).not.toBe(byId(first, "a1"));
    expect(byId(second, "a2")).toBe(byId(first, "a2"));
    expect(byId(second, "a3")).toBe(byId(first, "a3"));
    expect(byId(second, "a2").data()).toBe(byId(first, "a2").data());
  });
});

describe("acquire", () => {
  it("grants the first holder, refuses a second while live, renews the same holder", async () => {
    const db = createFakeDb();
    const ref = db.doc("settings/main");
    const a = await ref.acquire({ holder: "A", ttlMs: 5000 });
    expect(a.acquired).toBe(true);
    const b = await ref.acquire({ holder: "B", ttlMs: 5000 });
    expect(b.acquired).toBe(false);
    expect(b.expiresAt).toBeDefined();
    const again = await ref.acquire({ holder: "A", ttlMs: 5000 });
    expect(again.acquired).toBe(true);
    expect((await ref.get()).exists).toBe(false);
  });
});

describe("what the rules let a viewer do at a path", () => {
  const may = (rules: DbRule[], path: string) => {
    const { read, write } = viewerMay(rules, path);
    return [read ? "reads" : "", write ? "writes" : ""].filter(Boolean).join(" and ") || "nothing";
  };
  const ROOT: DbRule = { path: "", read: "view", write: "admin" };
  const CLOSED: DbRule = { path: "contacts", read: "admin", write: "admin" };
  it.each<[string, DbRule[], string, string]>([
    ["reads and writes without a rule", [], "tasks/t1", "reads and writes"],
    ["reads and writes where no rule fits", [CLOSED], "tasks/t1", "reads and writes"],
    ["is judged by the rule for the root everywhere", [ROOT], "tasks/t1/notes/n1", "reads"],
    ["is judged by a deeper rule there and below", [ROOT, CLOSED], "contacts/ct_1/notes/n1", "nothing"],
    ["is judged by the deepest rule in whatever order they stand", [CLOSED, ROOT], "contacts/ct_1", "nothing"],
    ["may do more at a deeper rule that is looser", [ROOT, CLOSED, { path: "contacts/open", read: "view", write: "interact" }], "contacts/open", "reads and writes"],
    ["is not judged by a rule for a path that only starts with the same letters", [ROOT, CLOSED], "contacts2/x", "reads"],
    ["is not judged by a rule for what lies below", [ROOT, { path: "contacts/ct_1", read: "admin", write: "admin" }], "contacts/ct_2", "reads"],
    ["gets what a rule leaves out from the next one above", [ROOT, { path: "tasks", read: "interact" }], "tasks/t1", "reads"],
    ["does not write what may not be read", [{ path: "tasks", read: "admin" }], "tasks/t1", "nothing"],
    ["does not write at a level nobody knows", [{ path: "tasks", read: "view", write: "editor" }], "tasks/t1", "reads"],
    ["does not read at a level nobody knows", [{ path: "tasks", read: "editor", write: "interact" }], "tasks/t1", "nothing"],
    ["is below the owner", [{ path: "tasks", read: "owner", write: "owner" }], "tasks/t1", "nothing"],
  ])("%s", (_what, rules, path, can) => {
    expect(may(rules, path)).toBe(can);
  });
});

describe("a db with rules, as a viewer gets it", () => {
  const REFUSED = { code: "invalid_argument" };
  const DOCS = {
    "tasks/t1": { title: "a", rank: 1 }, "tasks/t2": { title: "b", rank: 2 }, "tasks/t3": { title: "c", rank: 3 },
    "contacts/ct_1": { name: "Noor Haddad" }, "contacts/open": { name: "Everyone" },
  };
  const RULES: DbRule[] = [
    { path: "", read: "view", write: "admin" }, { path: "contacts", read: "admin", write: "admin" },
    { path: "contacts/open", read: "view", write: "interact" }, { path: "tasks/t1", read: "admin", write: "admin" },
  ];
  const opened = (rules?: DbRule[]) => {
    const db = createFakeDb({ rules });
    db._load(DOCS);
    return db;
  };

  it("shows a document that may not be read as one that is not there", async () => {
    const db = opened(RULES);
    const [hidden, missing] = [await db.doc("contacts/ct_1").get(), await db.doc("contacts/ct_9").get()];
    expect([hidden.exists, hidden.data()]).toEqual([false, undefined]);
    expect([missing.exists, missing.data()]).toEqual([false, undefined]);
    expect((await db.doc("tasks/t2").get()).data()).toEqual({ title: "b", rank: 2 });
    const seen: boolean[] = [];
    db.doc("contacts/ct_1").onSnapshot((s) => seen.push(s.exists));
    await tick();
    expect(seen).toEqual([false]);
  });

  it("leaves out of a list what may not be read, before it counts", async () => {
    const db = opened(RULES);
    const ids = (snap: QuerySnapshot) => [snap.size, ...snap.docs.map((d) => d.id)];
    expect(ids(await db.collection("contacts").get())).toEqual([1, "open"]);
    expect(ids(await db.collection("tasks").orderBy("rank").limit(2).get())).toEqual([2, "t2", "t3"]);
    expect(ids(await db.collection("tasks").where("title", "==", "a").get())).toEqual([0]);
    const lists: string[][] = [];
    db.collection("contacts").onSnapshot((s) => lists.push(s.docChanges().map((c) => c.doc.id)));
    await tick();
    expect(lists).toEqual([["open"]]);
  });

  it("refuses every write where the viewer may not write, and keeps what was there", async () => {
    const db = opened(RULES);
    for (const path of ["tasks/t2", "tasks/t1", "tasks/new", "contacts/ct_1", "tasks/t2/notes/n1"]) {
      const ref = db.doc(path);
      await expect(ref.set({ title: "x" }), path).rejects.toMatchObject(REFUSED);
      await expect(ref.update({ title: "x" }), path).rejects.toMatchObject(REFUSED);
      await expect(ref.delete(), path).rejects.toMatchObject(REFUSED);
      await expect(ref.acquire({ holder: "A", data: { title: "x" } }), path).rejects.toMatchObject(REFUSED);
    }
    await expect(db.collection("tasks").add({ title: "x" })).rejects.toMatchObject(REFUSED);
    await expect(db.doc("tasks/t2").collection("notes").add({ title: "x" })).rejects.toMatchObject(REFUSED);
    expect(db._dump()).toEqual(DOCS);
  });

  it("takes a write where the viewer may write", async () => {
    const db = opened(RULES);
    await db.doc("contacts/open").update({ name: "All" });
    expect(db._dump()["contacts/open"]).toEqual({ name: "All" });
    expect(await db.doc("contacts/open").acquire({ holder: "A" })).toMatchObject({ acquired: true });
  });

  it("holds nothing back without rules", async () => {
    const db = opened();
    expect((await db.collection("contacts").get()).size).toBe(2);
    await db.doc("contacts/ct_1").delete();
    expect(Object.keys(db._dump())).not.toContain("contacts/ct_1");
  });
});

describe("persistence", () => {
  it("reloads documents from the provided storage", async () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const db1 = createFakeDb({ persistKey: "t", storage });
    await db1.doc("apps/a1").set({ title: "persisted" });
    const db2 = createFakeDb({ persistKey: "t", storage });
    expect((await db2.doc("apps/a1").get()).data()).toEqual({ title: "persisted" });
    expect(db2._dump()).toEqual({ "apps/a1": { title: "persisted" } });
  });

  it("_load replaces everything and notifies listeners", async () => {
    const db = createFakeDb();
    const seen: number[] = [];
    db.collection("apps").onSnapshot((s) => seen.push(s.size));
    await tick();
    db._load({ "apps/x": { title: "x" }, "apps/y": { title: "y" } });
    expect(seen).toEqual([0, 2]);
    db._reset();
    expect(seen).toEqual([0, 2, 0]);
  });
});
