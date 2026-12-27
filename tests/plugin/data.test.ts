// @vitest-environment node
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadId, NotFound, Unavailable, createStore, defaultDir, pathFor } from "../../plugin/skills/company-lookup/scripts/data.mjs";

const BASE = "https://data.test/v1/";
const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 25);
const SHARDS = ["0", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

let tmp: string;
let dir: string;
let time: number;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "jhh-data-test-"));
  dir = join(tmp, "copies");
  time = T0;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(tmp, { recursive: true, force: true });
});

const json = (value: unknown) => new Response(JSON.stringify(value));
const serve = (value: unknown) => vi.fn(async (_url: string, _init?: RequestInit) => json(value));
const offline = () =>
  vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => {
    throw new TypeError("fetch failed");
  });
/** Answers every index shard with one entry named after it; `bad` names shards that get another answer. */
const shards = (bad: Record<string, () => Response> = {}) =>
  vi.fn(async (url: string) => {
    const name = url.slice(`${BASE}index/`.length, -".json".length);
    return bad[name]?.() ?? json([entry(name)]);
  });

/** An entry of the index with all that the lookup reads of it. */
const entry = (id: string) => ({ id, name: `Oakline ${id}`, c: ["US"], h: 5 });

const store = (fetch: (url: string, init?: RequestInit) => Promise<Response>, at = dir, baseUrl = BASE) =>
  createStore({ baseUrl, dir: at, fetch, now: () => time });

/** Every file under a folder, as full paths. */
async function files(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

describe("pathFor", () => {
  it("maps a profiled company's domain to its file", () => {
    expect(pathFor("stripe.com")).toBe("companies/stripe.com.json");
    expect(pathFor("toss.im")).toBe("companies/toss.im.json");
  });

  it("maps an employer id to the shard named by its first three characters", () => {
    expect(pathFor("us-6c9c431df6")).toBe("employers/us/6c9.json");
    expect(pathFor("ca-42da700760")).toBe("employers/ca/42d.json");
  });

  it.each([
    "",
    "../meta",
    "..",
    "https://x.com/a",
    "us-123",
    "us-6C9C431DF6",
    "us-6c9c431df6a",
    "mx-6c9c431df6",
    "Stripe.com",
    "stripe",
    "stripe..com",
    ".stripe.com",
    "stripe.com.",
    "stripe.com/a",
    "stripe.com\n",
    "a/../b.com",
    "a\\b.com",
    "%2e%2e.com",
    "stripe.com?x=1",
  ])("rejects %j", (id) => {
    expect(() => pathFor(id)).toThrow(BadId);
  });
});

describe("get", () => {
  it("downloads a file and reports where and when it came from", async () => {
    const fetch = serve({ a: 1 });
    await expect(store(fetch).get("meta.json")).resolves.toEqual({
      data: { a: 1 },
      url: `${BASE}meta.json`,
      savedAt: T0,
      stale: false,
    });
    expect(fetch.mock.calls[0][0]).toBe(`${BASE}meta.json`);
  });

  it("gives each request 20 seconds", async () => {
    const signal = new AbortController().signal;
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    const fetch = serve({});
    await store(fetch).get("meta.json");
    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(fetch.mock.calls[0][1]?.signal).toBe(signal);
  });

  it("uses the saved copy for 24 hours, then asks again", async () => {
    await store(serve({ v: 1 })).get("meta.json");
    const fetch = serve({ v: 2 });

    time = T0 + 24 * HOUR - 1;
    await expect(store(fetch).get("meta.json")).resolves.toMatchObject({ data: { v: 1 }, savedAt: T0, stale: false });
    expect(fetch).not.toHaveBeenCalled();

    time = T0 + 24 * HOUR;
    await expect(store(fetch).get("meta.json")).resolves.toMatchObject({ data: { v: 2 }, savedAt: time, stale: false });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not treat a copy saved in the future as fresh", async () => {
    await store(serve({ v: 1 })).get("meta.json");
    time = T0 - HOUR;
    await expect(store(serve({ v: 2 })).get("meta.json")).resolves.toMatchObject({ data: { v: 2 } });
  });

  it.each([
    ["a network error", offline()],
    ["a 500", async () => new Response("{}", { status: 500 })],
    ["a 429", async () => new Response("{}", { status: 429 })],
    ["a page that is not JSON", async () => new Response("<html>Sign in</html>")],
    ["a body cut short", async () => new Response('{"v":')],
  ])("falls back to an old copy after %s", async (_name, fetch) => {
    await store(serve({ v: 1 })).get("meta.json");
    time = T0 + 25 * HOUR;
    await expect(store(fetch).get("meta.json")).resolves.toMatchObject({ data: { v: 1 }, savedAt: T0, stale: true });
  });

  it.each([
    ["a network error", offline()],
    ["a 503", async () => new Response("", { status: 503 })],
    ["a page that is not JSON", async () => new Response("<html></html>")],
  ])("throws Unavailable after %s with no copy", async (_name, fetch) => {
    await expect(store(fetch).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
  });

  it("throws NotFound on a 404, even with an old copy", async () => {
    const gone = async () => new Response("", { status: 404 });
    await expect(store(gone).get("meta.json")).rejects.toBeInstanceOf(NotFound);

    await store(serve({ v: 1 })).get("meta.json");
    time = T0 + 25 * HOUR;
    await expect(store(gone).get("meta.json")).rejects.toBeInstanceOf(NotFound);
  });

  it.each([
    ["half written", '{"savedAt":1,"data":{"v"'],
    ["empty", ""],
    ["null", "null"],
    ["without a time", '{"data":{"v":0}}'],
    ["without data", `{"savedAt":${T0}}`],
  ])("ignores a saved file that is %s and downloads again", async (_name, content) => {
    await store(serve({ v: 1 })).get("meta.json");
    const [saved] = await files(dir);
    await writeFile(saved, content);

    await expect(store(offline()).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
    await expect(store(serve({ v: 2 })).get("meta.json")).resolves.toMatchObject({ data: { v: 2 }, stale: false });
    await expect(store(offline()).get("meta.json")).resolves.toMatchObject({ data: { v: 2 } });
  });

  it("never serves one base URL the copies of another", async () => {
    await store(serve({ v: "test server" }), dir, "http://localhost:1/").get("meta.json");
    await expect(store(offline()).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
  });

  it("leaves one whole copy when two stores save the same file at once", async () => {
    const one = { v: "a".repeat(2_000_000) };
    const two = { v: "b".repeat(1_000_000) };
    await Promise.all([store(serve(one)).get("meta.json"), store(serve(two)).get("meta.json")]);

    const saved = await files(dir);
    expect(saved).toHaveLength(1);
    expect([one, two]).toContainEqual(JSON.parse(await readFile(saved[0], "utf8")).data);
  });

  it("removes its part file when the copy cannot be put in place", async () => {
    await store(serve({ v: 1 })).get("meta.json");
    const [saved] = await files(dir);
    await rm(saved);
    await mkdir(join(saved, "in-the-way"), { recursive: true });

    await expect(store(serve({ v: 2 })).get("meta.json")).resolves.toMatchObject({ data: { v: 2 } });
    expect(await files(dir)).toEqual([]);
  });
});

describe("an answer of the wrong form", () => {
  const COMPANY = { profile: { id: "oakline.example", name: "Oakline" }, legalNames: [] };
  const EMPLOYER = { id: "us-6c9c431df6", name: "OAKLINE LLC", countries: ["US"] };
  /** A right answer at each path. */
  const RIGHT: [string, unknown][] = [
    ["companies/oakline.example.json", COMPANY],
    ["employers/us/6c9.json", { [EMPLOYER.id]: EMPLOYER }],
    ["helper.json", { v: 1 }],
  ];
  const NO_OBJECTS = [[], [{ v: 1 }], "Sign in", "", 5, true, null];

  /** What the store does with an answer that it must not believe, at a path whose right answer is `right`. */
  async function isRefused(get: (from: ReturnType<typeof store>) => Promise<unknown>, wrong: unknown, right: unknown) {
    await expect(get(store(serve(wrong)))).rejects.toBeInstanceOf(Unavailable);
    expect(await files(tmp)).toEqual([]);
    // The next one asks again, on the same day.
    await expect(get(store(serve(right)))).resolves.toMatchObject({ data: right, savedAt: T0, stale: false });
    time = T0 + 25 * HOUR;
    await expect(get(store(serve(wrong)))).resolves.toMatchObject({ data: right, savedAt: T0, stale: true });
    // A version of this store that believed everything has saved such an answer.
    const [saved] = await files(dir);
    await writeFile(saved, JSON.stringify({ savedAt: time, data: wrong }));
    await expect(get(store(serve(right)))).resolves.toMatchObject({ data: right, savedAt: time, stale: false });
  }

  it.each(NO_OBJECTS.map((wrong) => [wrong]))("is neither given nor saved when it is no object: %j", async (wrong) => {
    for (const [path, right] of RIGHT) {
      time = T0;
      await isRefused((from) => from.get(path), wrong, right);
      await rm(dir, { recursive: true });
    }
  });

  const NO_COMPANIES = [{}, { error: "x" }, { profile: null }, { profile: {} }, { profile: { id: "oakline.example" } }];
  const WRONG_NAMES = [{ name: "Oakline" }, { id: 5, name: "Oakline" }, { id: "oakline.example", name: ["Oakline"] }];
  it.each([...NO_COMPANIES, ...WRONG_NAMES.map((profile) => ({ profile })), COMPANY.profile].map((wrong) => [wrong]))(
    "is neither given nor saved as a company without an id and a name: %j",
    async (wrong) => {
      await isRefused((from) => from.get("companies/oakline.example.json"), wrong, COMPANY);
    },
  );

  const { id } = EMPLOYER;
  it.each([
    [{}],
    [{ error: "x" }],
    [{ [id]: null }],
    [{ [id]: {} }],
    [{ [id]: { id } }],
    [{ [id]: { id, name: 5 } }],
    [{ [id]: { name: "OAKLINE LLC" } }],
    [{ [id]: EMPLOYER, "us-6c90000000": "x" }],
    [EMPLOYER],
  ])("is neither given nor saved as a file of employers when one has no id and name, or none is there: %j", async (wrong) => {
    await isRefused((from) => from.get("employers/us/6c9.json"), wrong, { [id]: EMPLOYER });
  });

  it.each([...NO_OBJECTS, {}, { v: 1 }, { schemaVersion: "1" }, { schemaVersion: null }, { schemaVersion: [1] }].map((wrong) => [wrong]))(
    "is neither given nor saved as meta.json when it does not say its version: %j",
    async (wrong) => {
      await isRefused((from) => from.meta(), wrong, { schemaVersion: 1 });
    },
  );

  const LISTED = entry("us-6c9c431df6");
  /** The entry with one part changed, or taken out. */
  const but = (part: object) => [LISTED, { ...LISTED, ...part }];
  it.each(
    [
      ...[{}, { message: "moved" }, "x", null, [null], [{}], ["x"], [[]], [LISTED, null]],
      ...["id", "name", "c", "h"].map((name) => but({ [name]: undefined })),
      ...[{ id: 5 }, { name: null }, { c: "US" }, { c: [5] }, { h: "5" }, { also: "OAKLINE" }, { also: [null] }, { p: 5 }].map(but),
    ].map((wrong) => [wrong]),
  )("is neither given nor saved as a part of the index: %j", async (wrong) => {
    await isRefused((from) => from.get("index/Q.json"), wrong, [LISTED, { ...LISTED, also: ["OAKLINE"], p: "oakline.example" }]);
  });

  it("is not a part of the index without an entry, nor one with more than the lookup reads", async () => {
    for (const right of [[], [{ ...LISTED, later: { v: 2 } }]]) {
      await expect(store(serve(right)).get("index/Q.json")).resolves.toMatchObject({ data: right });
      await rm(dir, { recursive: true });
    }
  });

  it("is told from a request that failed: only that one has a cause", async () => {
    const failure = async (fetch: () => Promise<Response>) => store(fetch).get("helper.json").catch((error) => error);
    const cause = new TypeError("fetch failed");
    expect(await failure(async () => Promise.reject(cause))).toHaveProperty("cause", cause);
    expect((await failure(async () => new Response("<html>"))).cause).toBeInstanceOf(SyntaxError);
    for (const answer of [json([]), new Response("{}", { status: 500 })]) {
      const error = await failure(async () => answer);
      expect(error).toMatchObject({ name: "Unavailable", message: `Could not download ${BASE}helper.json` });
      expect(error).not.toHaveProperty("cause");
    }
  });
});

describe("meta", () => {
  it("gives meta.json as get does, also one of a newer form", async () => {
    const fetch = serve({ schemaVersion: 2 });
    const file = { data: { schemaVersion: 2 }, url: `${BASE}meta.json`, savedAt: T0, stale: false };
    await expect(store(fetch).meta()).resolves.toEqual(file);
    await expect(store(offline()).meta()).resolves.toEqual(file);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([`${BASE}meta.json`]);
  });

  it("throws NotFound on a 404", async () => {
    await expect(store(async () => new Response("", { status: 404 })).meta()).rejects.toBeInstanceOf(NotFound);
  });
});

describe("an unusable folder", () => {
  it("still answers when the folder is a file", async () => {
    await writeFile(dir, "not a folder");
    await expect(store(serve({ v: 1 })).get("meta.json")).resolves.toMatchObject({ data: { v: 1 }, stale: false });
    await expect(store(offline()).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
    expect(await readFile(dir, "utf8")).toBe("not a folder");
  });

  it("neither writes to nor reads from a symlink", async () => {
    const target = join(tmp, "target");
    await mkdir(target);
    await symlink(target, dir);

    await expect(store(serve({ v: 1 })).get("meta.json")).resolves.toMatchObject({ data: { v: 1 } });
    expect(await readdir(target)).toEqual([]);

    await store(serve({ v: "planted" }), target).get("meta.json");
    await expect(store(offline(), dir).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
    await expect(store(offline(), `${dir}/`).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
  });

  it("neither writes to nor reads from another user's folder", async () => {
    await store(serve({ v: 1 })).get("meta.json");
    const [saved] = await files(dir);
    const before = await readFile(saved, "utf8");
    const uid = process.getuid!();
    vi.spyOn(process as Required<Pick<NodeJS.Process, "getuid">>, "getuid").mockReturnValue(uid + 1);

    await expect(store(offline()).get("meta.json")).rejects.toBeInstanceOf(Unavailable);
    await expect(store(serve({ v: 2 })).get("meta.json")).resolves.toMatchObject({ data: { v: 2 } });
    expect(await readFile(saved, "utf8")).toBe(before);
  });

  it("saves as usual where there is no getuid, as on Windows", async () => {
    const proc = process as { getuid?: () => number };
    const getuid = proc.getuid;
    proc.getuid = undefined;
    try {
      await store(serve({ v: 1 })).get("meta.json");
      await expect(store(offline()).get("meta.json")).resolves.toMatchObject({ data: { v: 1 } });
      expect(() => defaultDir()).not.toThrow();
    } finally {
      proc.getuid = getuid;
    }
  });
});

describe("index", () => {
  it("joins the 27 files", async () => {
    const fetch = shards();
    const { entries, savedAt, stale } = await store(fetch).index();
    expect(entries).toEqual(SHARDS.map(entry));
    expect(fetch.mock.calls.map(([url]) => url).sort()).toEqual(SHARDS.map((s) => `${BASE}index/${s}.json`));
    expect({ savedAt, stale }).toEqual({ savedAt: T0, stale: false });
  });

  it.each([
    [404, NotFound],
    [500, Unavailable],
  ])("throws rather than leave out a file that answers %i", async (status, error) => {
    const fetch = shards({ Q: () => new Response("", { status }) });
    await expect(store(fetch).index()).rejects.toBeInstanceOf(error);
  });

  it("does not take a file that is not a list", async () => {
    const fetch = shards({ Q: () => json({ message: "moved" }) });
    await expect(store(fetch).index()).rejects.toBeInstanceOf(Unavailable);
  });

  it("gives the oldest time, and is stale if any file is", async () => {
    await store(shards()).get("index/Q.json");
    time = T0 + HOUR;
    await expect(store(shards()).index()).resolves.toMatchObject({ savedAt: T0, stale: false });

    time = T0 + 24 * HOUR;
    const index = await store(shards({ Q: () => new Response("", { status: 500 }) })).index();
    expect(index).toMatchObject({ savedAt: T0, stale: true });
    expect(index.entries).toHaveLength(27);
  });

  /** What a file holds in a later version of the dataset. */
  const later = (id: string) => ({ ...entry(id), name: `Fernway ${id}` });
  const renewed = () => shards(Object.fromEntries(SHARDS.map((s) => [s, () => json([later(s)])])));

  it("asks for all 27 files again once the copies are a day old, and gives the new entries", async () => {
    await store(shards()).index();
    const fetch = renewed();

    time = T0 + 24 * HOUR - 1;
    await expect(store(fetch).index()).resolves.toEqual({ entries: SHARDS.map(entry), savedAt: T0, stale: false });
    expect(fetch).not.toHaveBeenCalled();

    time = T0 + 25 * HOUR;
    const index = { entries: SHARDS.map(later), savedAt: time, stale: false };
    await expect(store(fetch).index()).resolves.toEqual(index);
    expect(fetch.mock.calls.map(([url]) => url).sort()).toEqual(SHARDS.map((s) => `${BASE}index/${s}.json`));
    // They were saved too, so the next search asks for nothing.
    await expect(store(offline()).index()).resolves.toEqual(index);
  });

  it("asks only for the file whose copy is a day old", async () => {
    await store(shards()).get("index/Q.json");
    time = T0 + HOUR;
    await store(shards()).index();

    time = T0 + 24 * HOUR;
    const fetch = renewed();
    const entries = SHARDS.map((s) => (s === "Q" ? later(s) : entry(s)));
    await expect(store(fetch).index()).resolves.toEqual({ entries, savedAt: T0 + HOUR, stale: false });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([`${BASE}index/Q.json`]);
  });
});

describe("a caller who gives up", () => {
  const reason = new Error("enough");
  /** The store of a caller who gives up when the clock is looked at for the nth time: once for each saved copy. */
  function givingUpAt(nth: number, giveUp: (caller: AbortController) => void) {
    const caller = new AbortController();
    let looks = 0;
    const now = () => {
      if (++looks === nth) giveUp(caller);
      return time;
    };
    const fetch = shards();
    return { from: createStore({ baseUrl: BASE, dir, fetch, now, signal: caller.signal }), looks: () => looks, fetch };
  }

  it.each<[string, (caller: AbortController) => void]>([
    ["at once", (caller) => caller.abort(reason)],
    ["soon after", (caller) => setImmediate(() => caller.abort(reason))],
  ])("stops the index between two files, also when all copies are on the disk: %s", async (_, giveUp) => {
    await store(shards()).index();
    const { from, looks, fetch } = givingUpAt(5, giveUp);
    await expect(from.index()).rejects.toBe(reason);
    expect(looks()).toBeLessThan(10);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(looks()).toBeLessThan(10); // Nothing goes on behind it.
    expect(fetch).not.toHaveBeenCalled();
  });

  it("before the start gets nothing, and nobody is asked", async () => {
    await store(shards()).get("index/Q.json");
    const fetch = shards();
    const from = createStore({ baseUrl: BASE, dir, fetch, now: () => time, signal: AbortSignal.abort(reason) });
    for (const asked of [from.get("index/Q.json"), from.get("index/A.json"), from.meta(), from.index()]) {
      await expect(asked).rejects.toBe(reason);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("while a file is asked for gets no old copy of it", async () => {
    await store(serve({ v: 1 })).get("helper.json");
    time = T0 + 25 * HOUR;
    const caller = new AbortController();
    const fetch = async () => {
      caller.abort(reason);
      throw reason;
    };
    const from = createStore({ baseUrl: BASE, dir, fetch, now: () => time, signal: caller.signal });
    await expect(from.get("helper.json")).rejects.toBe(reason);
  });
});

describe("defaultDir", () => {
  it("makes a folder for this user alone under the temporary folder", async () => {
    vi.stubEnv("TMPDIR", tmp);
    const made = defaultDir();
    expect(made).toBe(join(tmp, `job-hunt-hq-${process.getuid!()}`));
    expect((await stat(made)).mode & 0o777).toBe(0o700);
    expect(defaultDir()).toBe(made);
  });

  it("does not throw when the folder cannot be made", async () => {
    const blocked = join(tmp, "file");
    await writeFile(blocked, "");
    vi.stubEnv("TMPDIR", blocked);
    expect(() => defaultDir()).not.toThrow();
    expect((await lstat(blocked)).isFile()).toBe(true);
  });
});
