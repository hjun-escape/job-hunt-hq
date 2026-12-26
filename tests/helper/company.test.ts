// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCompany } from "../../helper/company.mjs";
import type { Web } from "../../helper/web.mjs";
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
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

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
      savedAt: new Date(clock).toISOString(),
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
      savedAt: expect.any(String),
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
    const found = await Promise.all(["a", "databricks", "c"].map((name) => company.byName(name)));
    expect(most).toBe(1);
    expect(found.map((each) => each.outcome)).toEqual(["could-not-check", "found", "found"]);
  });
});

describe("an id", () => {
  it("gives one record with its caveats, sources and date", async () => {
    const { company, ...found } = await companyWith().byId("databricks.com");
    expect(company).toMatchObject({ id: "databricks.com", programs: { lca: { latestComplete: { year: 2026 } } } });
    expect(found).toEqual({
      outcome: "found",
      caveats: META.caveats,
      payNote: expect.stringContaining("made yearly"),
      years: META.years,
      builtAt: META.builtAt,
      savedAt: new Date(clock).toISOString(),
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
    const unsure = { outcome: "could-not-check", why: "no-answer" };
    expect(await says(companyWith(REFUSED_CONNECTIONS))).toEqual([unsure, unsure]);
    expect(await says(companyWith({ "meta.json": 404 }))).toEqual([unsure, unsure]);
    expect(await says(companyWith({ "meta.json": { schemaVersion: 1 } }))).toEqual([unsure, unsure]);
    for (const missing of [404, null]) {
      expect(await companyWith({ "index/Q.json": missing }).byName("databricks")).toEqual(unsure);
    }
  });

  it("say when the data has a new form", async () => {
    const tooOld = { outcome: "could-not-check", why: "helper-too-old" };
    expect(await says(companyWith({ "meta.json": { ...META, schemaVersion: 2 } }))).toEqual([tooOld, tooOld]);
  });

  it("say that an old copy is old", async () => {
    const dir = join(tmp, "one");
    const before = await companyWith({}, { dir }).byId("databricks.com");
    clock += 48 * HOUR;
    const after = await companyWith(REFUSED_CONNECTIONS, { dir }).byId("databricks.com");
    expect(after).toEqual({ ...before, stale: true });
  });

  it("touch no folder before the first lookup", async () => {
    const used: string[] = [];
    const defaultDir = () => (used.push("made"), join(tmp, "default"));
    const company = createCompany({ lookup, data: { ...data, defaultDir }, web: webWith({}), now });
    expect(used).toEqual([]);
    expect(await company.byId("databricks.com")).toMatchObject({ outcome: "found" });
    expect(used).toEqual(["made"]);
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
    requests = [];
    expect(await companyWith({}, { dir }).newest()).toEqual({ version: "0.2.0", readAt });
    expect(requests).toEqual([]);
  });

  it.each([
    [{ version: "9; rm" }],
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

  it.each([[404], [500], [null]])("is asked for at most once an hour when the answer is %j", async (answer) => {
    const company = companyWith({ "helper.json": answer });
    await Promise.all([company.refreshNewest(), company.refreshNewest()]);
    await company.refreshNewest();
    expect(requests).toHaveLength(1);
    clock += HOUR;
    await expect(company.refreshNewest()).resolves.toBeUndefined();
    expect(requests).toHaveLength(2);
    expect(await company.newest()).toBeUndefined();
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
