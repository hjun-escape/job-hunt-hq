// @vitest-environment node
import { spawnSync } from "node:child_process";
import { getEventListeners } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCompany } from "../../helper/company.mjs";
import { createTools } from "../../helper/tools.mjs";
import { createWeb, type Web } from "../../helper/web.mjs";
import * as data from "../../plugin/skills/company-lookup/scripts/data.mjs";
import * as lookup from "../../plugin/skills/company-lookup/scripts/lookup.mjs";

const DATASET = "https://hjun-escape.github.io/job-hunt-hq/data/v1/";
const HOUR = 3_600_000;
const sample = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../plugin/samples/${name}`, import.meta.url), "utf8"));
const META = sample("meta.json");
const INDEX: { name: string }[] = sample("index.json");

/** What stands at each path of the public data. A number is a status, null a refused connection. */
type Files = Record<string, unknown>;
const FILES: Files = {
  "meta.json": META,
  "companies/databricks.com.json": sample("databricks.json"),
  ...Object.fromEntries(
    ["0", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => [
      `index/${letter}.json`,
      INDEX.filter(({ name }) => name.startsWith(letter)),
    ]),
  ),
  "helper.json": { version: "0.2.0" },
};

let tmp: string;
let clock: number;
/** The address of every request, in order. */
let requests: string[];
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "jhh-company-test-"));
  clock = Date.UTC(2026, 11, 25, 12);
  requests = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tmp, { recursive: true, force: true });
});

const now = () => clock;
/** The door to the network, without a network. Files that `more` does not name are as in FILES. */
const webWith = (more: Files): Web => async (url) => {
  requests.push(url);
  await new Promise(setImmediate); // so that requests can overlap
  const files: Files = { ...FILES, ...more };
  const path = url.slice(DATASET.length);
  const file = !url.startsWith(DATASET) ? null : path in files ? files[path] : 404;
  if (file === null) throw new TypeError("fetch failed");
  return typeof file === "number" ? new Response("{}", { status: file }) : new Response(JSON.stringify(file));
};
/** Each has a folder of its own, so that none finds what another has saved. */
const companyWith = (more: Files = {}, options: Partial<Parameters<typeof createCompany>[0]> = {}) =>
  createCompany({ lookup, data, web: webWith(more), now, dir: mkdtempSync(join(tmp, "copies-")), ...options });
const REFUSED_CONNECTIONS = Object.fromEntries(Object.keys(FILES).map((path) => [path, null]));
/** A request that is over only when its signal says so. */
const never: Web = (_, init) =>
  new Promise((_resolve, reject) => {
    const { signal } = init!;
    if (signal!.aborted) reject(signal!.reason);
    signal!.addEventListener("abort", () => reject(signal!.reason));
  });
/** The time limits of this length, to be ended by hand. All others are real. */
function limitsOf(length: number) {
  const real = AbortSignal.timeout.bind(AbortSignal);
  const limits: AbortController[] = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    if (ms !== length) return real(ms);
    limits.push(new AbortController());
    return limits.at(-1)!.signal;
  });
  return limits;
}
const unsure = (why: string) => ({ outcome: "could-not-check", why });

/** The lookup's own words for its command line and for the plugin. The person who asks the helper has neither. */
const WORDS_OF_THE_PLUGIN = /\bfind\b|plugin|headline|lookup\.mjs|usage/i;

describe("a name", () => {
  it("gives candidates without the figure that is only for sorting", async () => {
    const found = await companyWith().byName("databricks");
    expect(found).toEqual({
      outcome: "found",
      candidates: [{ id: "databricks.com", name: expect.any(String), also: [], countries: ["CA", "US"], match: "exact" }],
      more: 0,
      builtAt: META.builtAt,
      stale: false,
      sources: [`${DATASET}meta.json`, `${DATASET}index/D.json`],
    });
    expect(JSON.stringify(found)).not.toMatch(WORDS_OF_THE_PLUGIN);
  });

  it("says how many more there are", async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({ id: `us-00000000${10 + i}`, name: `Oakline ${i}`, c: ["US"], h: i }));
    const found = await companyWith({ "index/O.json": twelve }).byName("oakline");
    expect(found.candidates).toHaveLength(10);
    expect(found.more).toBe(2);
  });

  it("that nobody has is not taken for a no", async () => {
    const found = await companyWith().byName("Tidewater");
    expect(found).toEqual({
      outcome: "none",
      note: expect.stringContaining("does not mean"),
      builtAt: META.builtAt,
      stale: false,
      sources: [`${DATASET}meta.json`],
    });
    expect(JSON.stringify(found)).not.toMatch(WORDS_OF_THE_PLUGIN);
  });

  it("is not sent", async () => {
    await companyWith().byName("Tidewater & Sons");
    expect(requests).toHaveLength(28); // meta.json and the whole index, whatever the name is
    for (const url of requests) expect(url).toMatch(/\/(meta|index\/[0A-Z])\.json$/);
  });

  it("is searched for one at a time, also after one that failed", async () => {
    let [running, most] = [0, 0];
    const answer: typeof lookup.answer = async (...args) => {
      most = Math.max(most, ++running);
      try {
        if (args[0].words[0] === "a") throw new Error("this one fails");
        return await lookup.answer(...args);
      } finally {
        running--;
      }
    };
    const company = companyWith({}, { lookup: { ...lookup, answer } });
    const found = await Promise.allSettled(["a", "databricks", "c"].map((name) => company.byName(name)));
    expect(most).toBe(1);
    expect(found).toMatchObject([
      { status: "rejected", reason: { message: "this one fails" } },
      { value: { outcome: "found" } },
      { value: { outcome: "found" } },
    ]);
  });
});

describe("a name in line", () => {
  /** The lookup with the names that it was really asked for, in order. No two may be under way at the same time. */
  function listening() {
    const started: string[] = [];
    let isBusy = false;
    const answer: typeof lookup.answer = async (...args) => {
      expect(isBusy).toBe(false);
      isBusy = true;
      started.push(args[0].words[0]);
      return lookup.answer(...args).finally(() => (isBusy = false));
    };
    return { started, lookup: { ...lookup, answer } };
  }

  it("starts at once when everybody before it has given up, also on a network that hangs", async () => {
    let hangs = true;
    const answers = webWith({});
    const web: Web = (url, init) => (hangs ? (requests.push(url), never(url, init)) : answers(url, init));
    const { started, lookup: heard } = listening();
    const company = companyWith({}, { web, lookup: heard });
    const names = ["Oakline", "Fernway", "Tidewater", "Sable Media", "Clover Legal", "Noru Bank", "Sample Bank"];
    const callers = names.map(() => new AbortController());
    const before = Promise.allSettled(names.map((name, i) => company.byName(name, callers[i].signal)));
    const last = company.byName("databricks", new AbortController().signal);
    await vi.waitFor(() => expect(requests).toEqual([`${DATASET}meta.json`]), 10_000);
    hangs = false;
    for (const caller of callers) caller.abort();
    // Before the 20 seconds of the hanging request are over: see the limit of this test.
    expect(await last).toMatchObject({ outcome: "found", candidates: [{ id: "databricks.com" }] });
    expect(started).toEqual(["Oakline", "databricks"]);
    expect(await before).toEqual(callers.map((caller) => ({ status: "rejected", reason: caller.signal.reason })));
  }, 15_000);

  it("is told after 90 seconds that there was no time, and is never searched for", async () => {
    const waits = limitsOf(90_000);
    let hangs = true;
    const answers = webWith({});
    const web: Web = (url, init) => (hangs ? never(url, init) : answers(url, init));
    const { started, lookup: heard } = listening();
    const company = companyWith({}, { web, lookup: heard });
    const caller = new AbortController();
    const first = company.byName("Oakline", caller.signal);
    const second = company.byName("Fernway");
    const third = company.byName("databricks");
    await vi.waitFor(() => expect(started).toEqual(["Oakline"]), 10_000);
    expect(waits).toHaveLength(3);
    waits[1].abort();
    expect(await second).toEqual(unsure("no-time")); // while the first one still hangs
    hangs = false;
    caller.abort();
    await expect(first).rejects.toBe(caller.signal.reason);
    expect(await third).toMatchObject({ outcome: "found" });
    expect(started).toEqual(["Oakline", "databricks"]);
  }, 15_000);

  it("is searched for to its end once its turn has come, however long that takes", async () => {
    const waits = limitsOf(90_000);
    const answers = webWith({});
    const web: Web = async (url, init) => {
      waits[0].abort();
      return answers(url, init);
    };
    expect(await companyWith({}, { web }).byName("databricks")).toMatchObject({ outcome: "found" });
  });
});

describe("a caller who gives up", () => {
  const ways: [string, (company: ReturnType<typeof createCompany>, signal: AbortSignal) => Promise<unknown>][] = [
    ["a name", (company, signal) => company.byName("databricks", signal)],
    ["an id", (company, signal) => company.byId("databricks.com", signal)],
  ];

  it.each(ways)("ends the requests for %s", async (_, ask) => {
    const caller = new AbortController();
    const web: Web = (url, init) => (requests.push(url), never(url, init));
    const asked = ask(companyWith({}, { web }), caller.signal);
    await vi.waitFor(() => expect(requests).toHaveLength(1), 10_000);
    caller.abort();
    await expect(asked).rejects.toBe(caller.signal.reason);
  }, 15_000);

  it("stops the search between two files of the index, also when all copies are on the disk", async () => {
    const dir = join(tmp, "one");
    await companyWith({}, { dir }).byName("databricks");
    requests = [];
    const caller = new AbortController();
    const reason = new Error("enough");
    // The store looks at the clock once for each copy: that of meta.json, and those of the 27 files.
    let looks = 0;
    const counting = () => {
      if (++looks === 5) caller.abort(reason);
      return clock;
    };
    const asked = companyWith({}, { dir, now: counting }).byName("databricks", caller.signal);
    await expect(asked).rejects.toBe(reason);
    expect(looks).toBeLessThan(10);
    expect(requests).toEqual([]);
  });

  it.each(ways)("before the start causes no request for %s", async (_, ask) => {
    const signal = AbortSignal.abort();
    await expect(ask(companyWith(), signal)).rejects.toBe(signal.reason);
    expect(requests).toEqual([]);
  });

  it.each(ways)("does not take away the time limit of each request for %s", async (_, ask) => {
    const limits = limitsOf(20_000);
    const asked = ask(companyWith({}, { web: never }), new AbortController().signal);
    await vi.waitFor(() => expect(limits).toHaveLength(1), 10_000);
    limits[0].abort(new DOMException("x", "TimeoutError"));
    expect(await asked).toEqual(unsure("no-answer"));
  }, 15_000);
});

describe("the time limit of a request", () => {
  // Node holds the sources of AbortSignal.any weakly. Where it cleans away a limit that nobody holds, that never rings.
  it.each([["alone", undefined], ["beside the caller's signal", new AbortController().signal]])("is held until it is over, %s", async (_, signal) => {
    const limits = limitsOf(20_000);
    const asked = companyWith({}, { web: never }).byId("databricks.com", signal);
    await vi.waitFor(() => expect(limits).toHaveLength(1), 10_000);
    expect(getEventListeners(limits[0].signal, "abort").length).toBeGreaterThan(0);
    if (signal) expect(getEventListeners(signal, "abort")).toEqual([]);
    limits[0].abort(new DOMException("x", "TimeoutError"));
    expect(await asked).toEqual(unsure("no-answer"));
  }, 15_000);

  it("ends it also after memory was cleaned", () => {
    const at = (path: string) => JSON.stringify(new URL(path, import.meta.url).href);
    const program = `
      import { createCompany } from ${at("../../helper/company.mjs")};
      import * as data from ${at("../../plugin/skills/company-lookup/scripts/data.mjs")};
      import * as lookup from ${at("../../plugin/skills/company-lookup/scripts/lookup.mjs")};
      // The 20 seconds of a request, in half a second.
      const real = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = (ms) => real(ms === 20_000 ? 500 : ms);
      let isAsked;
      const underWay = new Promise((resolve) => (isAsked = resolve));
      const web = (_, { signal }) => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        isAsked();
      });
      const caller = new AbortController();
      const company = createCompany({ lookup, data, web, now: Date.now, dir: ${JSON.stringify(join(tmp, "one"))} });
      const asked = company.byId("databricks.com", caller.signal);
      await underWay;
      for (let i = 0; i < 5; i++) {
        await new Promise(setImmediate);
        gc();
      }
      const late = new Promise((resolve) => setTimeout(resolve, 10_000, "still waiting"));
      console.log(JSON.stringify(await Promise.race([asked, late])), caller.signal.aborted);
      process.exit();
    `;
    const args = ["--expose-gc", "--input-type=module", "--eval", program];
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 20_000 });
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: `${JSON.stringify(unsure("no-answer"))} false\n`, stderr: "" });
  }, 30_000);
});

describe("an id", () => {
  it("is answered while a name hangs", async () => {
    const answers = webWith({});
    const web: Web = (url, init) => (url.includes("/index/") ? (requests.push(url), never(url, init)) : answers(url, init));
    const company = companyWith({}, { web });
    const caller = new AbortController();
    const hanging = company.byName("databricks", caller.signal);
    await vi.waitFor(() => expect(requests).toHaveLength(28), 10_000);
    expect(await company.byId("databricks.com")).toMatchObject({ outcome: "found", company: { id: "databricks.com" } });
    caller.abort();
    await expect(hanging).rejects.toBe(caller.signal.reason);
  }, 15_000);

  it("gives one record with its caveats, sources and date", async () => {
    const { company, ...found } = await companyWith().byId("databricks.com");
    expect(company).toMatchObject({ id: "databricks.com", programs: { lca: { latestComplete: { year: 2026 } } } });
    expect(found).toEqual({
      outcome: "found",
      caveats: META.caveats,
      payNote: expect.stringContaining("made yearly"),
      years: META.years,
      builtAt: META.builtAt,
      stale: false,
      sources: [`${DATASET}meta.json`, `${DATASET}companies/databricks.com.json`],
    });
    expect(JSON.stringify({ company, found })).not.toMatch(WORDS_OF_THE_PLUGIN);
  });

  it("without a file could not be checked", async () => {
    expect(await companyWith().byId("us-0000000000")).toEqual({ outcome: "could-not-check", why: "no-file" });
  });

  it.each(["../meta", "..", "Oakline", "us-1", ""])("of no known form is refused without a request: %j", async (id) => {
    expect(await companyWith().byId(id)).toEqual({ outcome: "refused" });
    expect(requests).toEqual([]);
  });
});

describe("both", () => {
  const says = async (company: ReturnType<typeof createCompany>) => [
    await company.byName("databricks"),
    await company.byId("databricks.com"),
  ];

  it("say when the data could not be reached", async () => {
    const both = [unsure("no-answer"), unsure("no-answer")];
    expect(await says(companyWith(REFUSED_CONNECTIONS))).toEqual(both);
    for (const answer of [404, 500, [], {}, "a page", null]) {
      expect(await says(companyWith({ "meta.json": answer }))).toEqual(both);
    }
    for (const answer of [404, 500, {}, null]) {
      expect(await companyWith({ "index/Q.json": answer }).byName("databricks")).toEqual(unsure("no-answer"));
    }
  });

  it.each<[string, Web]>([
    ["a connection that breaks off", async () => new Response(new ReadableStream({ pull: (body) => body.error(new TypeError("terminated")) }))],
    ["a request that takes too long", async () => Promise.reject(new DOMException("x", "TimeoutError"))],
    ["a page in place of a file", async () => new Response("<html>Sign in</html>")],
  ])("take %s for no answer", async (_, web) => {
    expect(await says(companyWith({}, { web }))).toEqual([unsure("no-answer"), unsure("no-answer")]);
  });

  it("are not kept from the data for a day by one wrong answer", async () => {
    const dir = join(tmp, "one");
    expect(await says(companyWith({ "meta.json": [] }, { dir }))).toEqual([unsure("no-answer"), unsure("no-answer")]);
    expect(await says(companyWith({}, { dir }))).toMatchObject([{ outcome: "found", stale: false }, { outcome: "found", stale: false }]);
    clock += 48 * HOUR;
    expect(await says(companyWith({ "meta.json": [] }, { dir }))).toMatchObject([{ outcome: "found", stale: true }, { outcome: "found", stale: true }]);
  });

  it("are not kept from the data for a day by a saved copy that cannot be used", async () => {
    const entry = { id: "databricks.com", name: "Databricks", c: ["US"], h: 5 };
    for (const [path, wrongs] of [
      ["companies/databricks.com.json", [{}, { error: "x" }]],
      ["index/D.json", [[null], [{}], [entry, {}]]],
    ] as [string, unknown[]][]) {
      for (const wrong of wrongs) {
        const dir = mkdtempSync(join(tmp, "copies-"));
        await says(companyWith({}, { dir }));
        const [folder] = readdirSync(dir);
        writeFileSync(join(dir, folder, path), JSON.stringify({ savedAt: clock, data: wrong }));
        const found = [{ outcome: "found", stale: false }, { outcome: "found", stale: false }];
        expect(await says(companyWith({}, { dir }))).toMatchObject(found);
      }
    }
  });

  it.each<[string, Files]>([
    ["has not the form of its file", { "companies/databricks.com.json": { error: "x" }, "index/D.json": [{ error: "x" }] }],
    ["has only the version of the data", { "meta.json": { schemaVersion: 1 } }],
    ["is the file of another company", { "companies/databricks.com.json": sample("cohere.json"), "index/D.json": null }],
  ])("keep the good copy when an answer %s", async (_, wrong) => {
    const dir = join(tmp, "one");
    await says(companyWith({}, { dir }));
    clock += 25 * HOUR;
    const old = [{ outcome: "found", stale: true }, { outcome: "found", stale: true, company: { id: "databricks.com" } }];
    expect(await says(companyWith(wrong, { dir }))).toMatchObject(old);
    expect(await says(companyWith(REFUSED_CONNECTIONS, { dir }))).toMatchObject(old);
    // The next ones ask again, on the same day.
    expect(await says(companyWith({}, { dir }))).toMatchObject([{ outcome: "found", stale: false }, { outcome: "found", stale: false }]);
    expect(await says(companyWith(wrong))).toEqual([unsure("no-answer"), unsure("no-answer")]);
  });

  it("say when the data has a new form", async () => {
    const tooOld = unsure("helper-too-old");
    expect(await says(companyWith({ "meta.json": { ...META, schemaVersion: 2 } }))).toEqual([tooOld, tooOld]);
  });

  it("say that an old copy is old, and when it was saved", async () => {
    const dir = join(tmp, "one");
    const savedAt = new Date(clock).toISOString();
    const before = await says(companyWith({}, { dir }));
    clock += 48 * HOUR;
    const after = await says(companyWith(REFUSED_CONNECTIONS, { dir }));
    expect(after).toEqual(before.map((found) => ({ ...found, stale: true, savedAt })));
  });

  it("do not say when they were asked before, because any page can ask", async () => {
    const dir = join(tmp, "one");
    await says(companyWith({}, { dir }));
    // As after some hours of use: meta.json was read anew, and the file of the employer was not.
    clock += 20 * HOUR;
    const [folder] = readdirSync(dir);
    rmSync(join(dir, folder, "meta.json"));
    requests = [];
    const later = await says(companyWith({}, { dir }));
    expect(requests).toEqual([`${DATASET}meta.json`]); // The rest are copies.
    expect(later).toEqual(await says(companyWith()));
    expect(JSON.stringify(later)).not.toContain("savedAt");
  });

  it("touch no folder before the first lookup", async () => {
    const used: string[] = [];
    const defaultDir = () => (used.push("made"), join(tmp, "default"));
    const company = createCompany({ lookup, data: { ...data, defaultDir }, web: webWith({}), now });
    expect(await company.newest()).toBeUndefined(); // This is what status asks.
    expect(used).toEqual([]);
    expect(await company.byId("databricks.com")).toMatchObject({ outcome: "found" });
    expect(used).toEqual(["made"]);
  });
});

describe("a fault of the helper itself", () => {
  let logged: string[];
  /** Every look for the newest version. The tools wait for none, but a test must not end before its own are over. */
  let looks: Promise<void>[];
  beforeEach(() => void ([logged, looks] = [[], []]));
  afterEach(async () => void (await Promise.all(looks)));
  const refreshing = (company: ReturnType<typeof createCompany>): typeof company.refreshNewest => (note) => {
    looks.push(company.refreshNewest(note));
    return looks.at(-1)!;
  };
  /** The folder with copies of everything, two days old. */
  async function withOldCopies() {
    const dir = join(tmp, "one");
    const company = companyWith({}, { dir });
    await company.byName("databricks");
    await company.byId("databricks.com");
    await company.refreshNewest();
    clock += 48 * HOUR;
    return dir;
  }
  /** The tools as the app asks them: every call has the signal of its caller. */
  const toolsOn = (company: ReturnType<typeof createCompany>) => {
    const tools = createTools({
      version: "0.1.0",
      company: { ...company, refreshNewest: refreshing(company) },
      jobs: {} as any,
      on: { ashby: true, greenhouse: true, lever: true },
      log: (line) => logged.push(line),
    });
    return {
      call: (name: string, args: object, signal = new AbortController().signal) => tools.call(name, args, signal),
    };
  };

  const door = createWeb({ version: "0.1.0", now, fetch: async () => Promise.reject(new Error("This is never asked.")) });
  /** What goes wrong at the first request, and the note on it. */
  const FAULTS: [string, Web, RegExp][] = [
    ["an address that the door refuses", (_, init) => door("https://oakline.example/", init), /^company failed: NotAllowed at web\.mjs:\d+$/],
    [
      "a clock that is called without its object",
      async () => {
        const { now } = performance;
        return new Response(String(now()));
      },
      /^company failed: TypeError at /,
    ],
    ["a slip in the code", async () => Promise.reject(new TypeError("x is not a function")), /^company failed: TypeError at /],
  ];

  const FAILED = { isError: true, structuredContent: { outcome: "failed" } };
  const BOTH = [{ name: "databricks" }, { id: "databricks.com" }];

  it.each(FAULTS)("is an answer of its own and one note, for a name and for an id: %s", async (_, web, note) => {
    for (const args of BOTH) {
      logged = [];
      expect(await toolsOn(companyWith({}, { web })).call("company", args)).toMatchObject(FAILED);
      await Promise.all(looks); // They fail in the same way and leave no second note.
      expect(logged).toEqual([expect.stringMatching(note)]);
    }
  });

  it.each(FAULTS)("is noted too when old copies are given in place of the data: %s", async (_, web, note) => {
    const dir = await withOldCopies();
    for (const args of BOTH) {
      logged = [];
      const result = await toolsOn(companyWith({}, { dir, web })).call("company", args);
      expect(result.structuredContent).toMatchObject({ outcome: "found", stale: true });
      await Promise.all(looks);
      expect(logged).toEqual([expect.stringMatching(note)]);
    }
  });

  it("is noted too when the answer speaks of another file, which could not be reached", async () => {
    const works = webWith({ "index/A.json": null });
    const web: Web = async (url, init) => {
      if (url.endsWith("/Q.json")) throw new RangeError("Maximum call stack size exceeded");
      return works(url, init);
    };
    const result = await toolsOn(companyWith({}, { web })).call("company", { name: "databricks" });
    expect(result.structuredContent).toEqual(unsure("no-answer"));
    expect(logged).toEqual([expect.stringMatching(/^company failed: RangeError at /)]);
  });

  it.each(FAULTS)("does not hold up the next name in line: %s", async (_, broken, note) => {
    let isFirst = true;
    const works = webWith({});
    const web: Web = (url, init) => {
      if (!isFirst) return works(url, init);
      isFirst = false;
      return broken(url, init);
    };
    const tools = toolsOn(companyWith({}, { web }));
    const results = await Promise.all(["Oakline", "databricks"].map((name) => tools.call("company", { name })));
    expect(results).toMatchObject([FAILED, { structuredContent: { outcome: "found" } }]);
    expect(logged).toEqual([expect.stringMatching(note)]);
  });

  it("is one too when the lookup throws it", async () => {
    const answer: typeof lookup.answer = async (...args) => {
      if (args[0].words[0] === "databricks") return lookup.answer(...args);
      throw new TypeError("x is undefined");
    };
    const tools = toolsOn(companyWith({}, { lookup: { ...lookup, answer } }));
    const asked = [{ name: "Oakline" }, { id: "oakline.example" }, { name: "databricks" }];
    const results = await Promise.all(asked.map((args) => tools.call("company", args)));
    expect(results.map((result) => result.structuredContent.outcome)).toEqual(["failed", "failed", "found"]);
    expect(logged).toEqual(Array(2).fill(expect.stringMatching(/^company failed: TypeError at /)));
  });

  it("is one too in one of the many files of a search", async () => {
    const works = webWith({});
    const web: Web = async (url, init) => {
      if (url.endsWith("/Q.json")) throw new RangeError("Maximum call stack size exceeded");
      return works(url, init);
    };
    expect(await toolsOn(companyWith({}, { web })).call("company", { name: "databricks" })).toMatchObject({
      structuredContent: { outcome: "failed" },
    });
    expect(logged).toEqual([expect.stringMatching(/^company failed: RangeError at /)]);
  });

  it("is what a data file reads as that has the right form and is wrong further inside", async () => {
    const wrong = { ...sample("databricks.json"), sponsorship: { lca: "x", trends: {} } };
    await expect(companyWith({ "companies/databricks.com.json": wrong }).byId("databricks.com")).rejects.toThrow(TypeError);
  });

  it("is not what a broken connection or a caller who gave up is, with old copies and without", async () => {
    const cut = toolsOn(companyWith(REFUSED_CONNECTIONS));
    const cutWithCopies = toolsOn(companyWith(REFUSED_CONNECTIONS, { dir: await withOldCopies() }));
    for (const args of BOTH) {
      expect((await cut.call("company", args)).structuredContent).toEqual(unsure("no-answer"));
      expect((await cutWithCopies.call("company", args)).structuredContent).toMatchObject({ outcome: "found", stale: true });
      await toolsOn(companyWith()).call("company", args, AbortSignal.abort());
    }
    await Promise.all(looks);
    expect(logged).toEqual([]);
  });

  describe("in the look for the newest version", () => {
    const slip = () => {
      throw new TypeError("x is not a function");
    };
    /** Only the look for the newest version goes wrong. */
    const WRONG: [string, Partial<Parameters<typeof createCompany>[0]>][] = [
      ["in a request", { web: async (url, init) => (url.endsWith("/helper.json") ? slip() : webWith({})(url, init)) }],
      ["in the store", { data: { ...data, createStore: slip } }],
    ];

    it.each(WRONG)("is noted, and the lookup is answered as ever: %s", async (_, options) => {
      for (const dir of [join(tmp, "none"), await withOldCopies()]) {
        logged = [];
        const result = await toolsOn(companyWith({}, { ...options, dir })).call("company", { id: "databricks.com" });
        await Promise.all(looks);
        expect(result.structuredContent).toMatchObject({ outcome: "found", stale: false });
        expect(logged).toEqual([expect.stringMatching(/^the look for the newest version failed: TypeError at /)]);
      }
    });

    it("is noted although the caller has given up by then", async () => {
      await toolsOn(companyWith({}, WRONG[1][1])).call("company", { id: "databricks.com" }, AbortSignal.abort());
      await Promise.all(looks);
      expect(logged).toEqual([expect.stringMatching(/^the look for the newest version failed: TypeError at /)]);
    });

    it("is noted when status reads the copy, and status is answered as ever", async () => {
      const tools = toolsOn(companyWith({}, WRONG[1][1]));
      await tools.call("company", { id: "databricks.com" });
      await Promise.all(looks);
      logged = [];
      expect((await tools.call("status", {})).structuredContent).toMatchObject({ outcome: "ok" });
      expect(logged).toEqual([expect.stringMatching(/^status failed: TypeError at /)]);
    });

    it.each([[404], [500], [null], [[]], [{}]])("is not that the site answers %j", async (answer) => {
      const tools = toolsOn(companyWith({ "helper.json": answer }));
      await tools.call("company", { id: "databricks.com" });
      await Promise.all(looks);
      expect((await tools.call("status", {})).structuredContent).not.toHaveProperty("newest");
      expect(logged).toEqual([]);
    });
  });

  it("is not an id of no known form, for which nobody is asked", async () => {
    const result = await toolsOn(companyWith()).call("company", { id: ".." });
    expect(result.structuredContent).toEqual({ outcome: "refused" });
    expect(looks).toEqual([]);
    expect(requests).toEqual([]);
    expect(logged).toEqual([]);
  });
});

describe("the newest version", () => {
  it("is known only after a lookup has read it", async () => {
    const company = companyWith();
    expect(await company.newest()).toBeUndefined();
    expect(requests).toEqual([]);
    await company.refreshNewest();
    expect(await company.newest()).toEqual({ version: "0.2.0", readAt: new Date(clock).toISOString() });
    expect(requests).toEqual([`${DATASET}helper.json`]);
  });

  it("is still known to the next helper, with the time it was read, and nobody is asked for it", async () => {
    const dir = join(tmp, "one");
    await companyWith({}, { dir }).refreshNewest();
    const readAt = new Date(clock).toISOString();
    clock += 48 * HOUR;
    const next = companyWith({}, { dir });
    expect(await next.newest()).toBeUndefined(); // No lookup has run in this one.
    await next.byId("databricks.com");
    requests = [];
    expect(await next.newest()).toEqual({ version: "0.2.0", readAt });
    expect(requests).toEqual([]);
  });

  it.each([
    [{ version: "9; rm" }],
    [{ version: "v1.0.0" }],
    [{ version: "rm 1.0.0" }],
    [{ version: "1.0" }],
    [{ version: "1.0.0\n" }],
    [{ version: 1 }],
    [{ version: ["1.0.0"] }],
    [{}],
    [[]],
    ["1.0.0"],
  ])("does not count when the file holds %j", async (file) => {
    const company = companyWith({ "helper.json": file });
    await expect(company.refreshNewest()).resolves.toBeUndefined();
    expect(await company.newest()).toBeUndefined();
  });

  it("is still known when the site later answers with something else", async () => {
    const dir = join(tmp, "one");
    await companyWith({}, { dir }).refreshNewest();
    const newest = { version: "0.2.0", readAt: new Date(clock).toISOString() };
    clock += 25 * HOUR;
    const next = companyWith({ "helper.json": { version: "1.0" } }, { dir });
    await next.refreshNewest();
    expect(await next.newest()).toEqual(newest);
    // The next helper asks again, on the same day.
    const third = companyWith({ "helper.json": { version: "0.3.0" } }, { dir });
    await third.refreshNewest();
    expect(await third.newest()).toEqual({ version: "0.3.0", readAt: new Date(clock).toISOString() });
  });

  it.each([[404], [500], [null], [{ version: "1.0" }]])("is asked for at most once an hour when the answer is %j", async (answer) => {
    const company = companyWith({ "helper.json": answer });
    await Promise.all([company.refreshNewest(), company.refreshNewest()]);
    await company.refreshNewest();
    expect(requests).toHaveLength(1);
    clock += HOUR;
    await expect(company.refreshNewest()).resolves.toBeUndefined();
    expect(requests).toHaveLength(2);
    expect(await company.newest()).toBeUndefined();
  });

  it("is looked for without a rejection when the clock throws, and that is noted", async () => {
    const broken = new TypeError("x is not a function");
    const now = () => {
      throw broken;
    };
    const notes: unknown[] = [];
    await expect(companyWith({}, { now }).refreshNewest((fault) => notes.push(fault))).resolves.toBeUndefined();
    expect(notes).toEqual([broken]);
    expect(requests).toEqual([]);
    await expect(companyWith({}, { now }).refreshNewest()).resolves.toBeUndefined();
  });

  it("is asked for again after the clock was set back", async () => {
    const company = companyWith({ "helper.json": 404 });
    await company.refreshNewest();
    clock -= 1000 * HOUR;
    await company.refreshNewest();
    expect(requests).toHaveLength(2);
  });

  it("is asked for again once its copy is a day old", async () => {
    const company = companyWith();
    await company.refreshNewest();
    clock += 23 * HOUR;
    await company.refreshNewest();
    expect(requests).toHaveLength(1);
    clock += HOUR;
    await company.refreshNewest();
    expect(requests).toHaveLength(2);
  });
});
