import { readFileSync } from "node:fs";
import { describe, it, expect, afterEach, vi } from "vitest";
import { createCapabilities, DEV_PERSIST_KEY } from "../../src/capabilities/resolve";

describe("createCapabilities", () => {
  afterEach(() => {
    delete (window as unknown as { claude?: unknown }).claude;
  });

  it("uses window.claude.use when present", async () => {
    const calls: string[] = [];
    (window as unknown as { claude: unknown }).claude = { use: async (name: string) => { calls.push(name); return name === "db" ? { marker: "real" } : null; } };
    const caps = createCapabilities();
    expect(await caps.db).toEqual({ marker: "real" });
    expect(await caps.sample).toBeNull();
    expect(calls.sort()).toEqual(["assets", "db", "downloads", "sample", "user"]);
  });

  it("lets the dev page preview what a viewer who cannot edit sees", async () => {
    expect(await (await createCapabilities().user)!.canEdit()).toBe(true);
    window.history.replaceState(null, "", "/dev.html?viewer");
    try {
      expect(await (await createCapabilities().user)!.canEdit()).toBe(false);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("gives a file store on the dev page, and none to a viewer, as the platform does", async () => {
    expect(await createCapabilities().assets).not.toBeNull();
    window.history.replaceState(null, "", "/dev.html?viewer");
    try {
      expect(await createCapabilities().assets).toBeNull();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  describe("dev.html?viewer", () => {
    const RECORDS = {
      "applications/app_1": { title: "Backend Engineer" }, "contacts/ct_1": { name: "Noor Haddad" },
      "assets/as_1": { name: "Backend resume" }, "answers/an_1": { title: "Why us" }, "profile/main": { note: "Private" },
    };
    const HIDDEN = Object.keys(RECORDS).filter((path) => !path.startsWith("applications/"));
    /** The database of the preview at this address, with the records that `dev.html` stored. */
    const preview = async (create = createCapabilities, address = "/dev.html?viewer") => {
      localStorage.setItem(DEV_PERSIST_KEY, JSON.stringify(RECORDS));
      window.history.replaceState(null, "", address);
      return (await create().db)!;
    };
    /** The same with other rules in capabilities.json. */
    const withRules = async (change: (rules: { path: string }[]) => { path: string }[]) => {
      const { db } = JSON.parse(readFileSync("capabilities.json", "utf8")) as { db: { rules: { path: string }[] } };
      vi.resetModules();
      vi.doMock("../../capabilities.json", () => ({ db: { rules: change(db.rules) } }));
      return preview((await import("../../src/capabilities/resolve")).createCapabilities);
    };
    const stored = () => Object.keys(JSON.parse(localStorage.getItem(DEV_PERSIST_KEY)!) as object);
    const found = async (db: DB) => {
      const there: string[] = [];
      for (const path of Object.keys(RECORDS)) {
        const [list] = path.split("/");
        const listed = (await db.collection(list).get()).size === 1;
        expect((await db.doc(path).get()).exists, path).toBe(listed);
        if (listed) there.push(path);
      }
      return there;
    };
    afterEach(() => {
      vi.doUnmock("../../capabilities.json");
      vi.doUnmock("../../src/capabilities/fakeDb");
      vi.resetModules();
      window.history.replaceState(null, "", "/");
      localStorage.clear();
    });

    it("hands out what the rules let a viewer read, and takes no write", async () => {
      const db = await preview();
      expect(await found(db)).toEqual(["applications/app_1"]);
      for (const path of Object.keys(RECORDS)) await expect(db.doc(path).update({ title: "x" }), path).rejects.toMatchObject({ code: "invalid_argument" });
      await expect(db.collection("applications").add({ title: "x" })).rejects.toMatchObject({ code: "invalid_argument" });
      expect(JSON.parse(localStorage.getItem(DEV_PERSIST_KEY)!)).toEqual(RECORDS);
    });

    it("lets the write through when the rule for the root is missing, as the platform would", async () => {
      const db = await withRules((rules) => rules.filter((rule) => rule.path !== ""));
      expect(await found(db)).toEqual(["applications/app_1"]);
      await db.doc("applications/app_1").update({ title: "x" });
      await db.doc("applications/app_2").set({ title: "y" });
      expect((await db.doc("applications/app_1").get()).data()).toEqual({ title: "x" });
      await expect(db.doc("contacts/ct_1").delete()).rejects.toMatchObject({ code: "invalid_argument" });
      // Nothing that is hidden from the viewer is lost with it.
      expect(stored().sort()).toEqual([...Object.keys(RECORDS), "applications/app_2"].sort());
    });

    it("shows a private list whose rule is missing", async () => {
      for (const path of HIDDEN) {
        const db = await withRules((rules) => rules.filter((rule) => rule.path !== path.split("/")[0]));
        expect((await found(db)).sort()).toEqual(["applications/app_1", path].sort());
      }
    });

    it("is the only address with rules: dev.html hands out everything and takes every write", async () => {
      const db = await preview(createCapabilities, "/dev.html");
      expect(await found(db)).toEqual(Object.keys(RECORDS));
      await db.doc("contacts/ct_1").delete();
      expect(stored()).not.toContain("contacts/ct_1");
    });

    it("is nothing to the page that is online, which gets the platform's own abilities", async () => {
      const real = { db: { marker: "db" }, user: { canEdit: async () => true } };
      (window as unknown as { claude: unknown }).claude = { use: async (name: string) => (real as Record<string, unknown>)[name] ?? null };
      const createFakeDb = vi.fn();
      vi.resetModules();
      vi.doMock("../../src/capabilities/fakeDb", () => ({ createFakeDb }));
      const { createCapabilities: create } = await import("../../src/capabilities/resolve");
      expect(await preview(create)).toBe(real.db);
      expect(await create().user).toBe(real.user);
      expect(createFakeDb).not.toHaveBeenCalled();
    });
  });

  it("falls back to a persistent fake db and anchor downloads without window.claude", async () => {
    const caps = createCapabilities();
    const db = await caps.db;
    expect(db).not.toBeNull();
    expect(typeof db!.doc("a/b").set).toBe("function");
    expect(await caps.downloads).not.toBeNull();
    expect(await caps.assets).not.toBeNull();
    expect(typeof (await caps.sample)).toBe("function");
  });
});
