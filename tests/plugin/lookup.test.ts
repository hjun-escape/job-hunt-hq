// @vitest-environment node
import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeName } from "../../pipeline/normalize/names";

const SCRIPT = fileURLToPath(new URL("../../plugin/skills/company-lookup/scripts/lookup.mjs", import.meta.url));
const sample = (name: string): any => JSON.parse(readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8"));
const META = sample("meta.json");

/** The samples, laid out as the published site lays them out. */
function site(): Map<string, unknown> {
  const files = new Map<string, unknown>([
    ["meta.json", META],
    ["companies/databricks.com.json", sample("databricks.json")],
    ["companies/cohere.com.json", sample("cohere.json")],
    ["reverse/us/software-engineer.json", sample("swe-us.json")],
    ["reverse/ca/software-engineer.json", sample("swe-ca.json")],
  ]);
  for (const [id, employer] of Object.entries(sample("citadel.json"))) {
    const path = `employers/${id.slice(0, 2)}/${id.slice(3, 6)}.json`;
    files.set(path, { ...(files.get(path) as object), [id]: employer });
  }
  const shards = ["0", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  for (const shard of shards) files.set(`index/${shard}.json`, []);
  for (const entry of sample("index.json")) {
    const first = normalizeName(entry.name).charAt(0);
    (files.get(`index/${/^[A-Z]$/.test(first) ? first : "0"}.json`) as unknown[]).push(entry);
  }
  return files;
}

let server: Server;
let base: string;
let files: Map<string, unknown>;
let requests: string[];
let failing: boolean;
let tmp: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = request.url!.replace(/^\/v1\//, "");
    requests.push(path);
    const found = !failing && files.has(path);
    response.writeHead(failing ? 500 : found ? 200 : 404, { "content-type": "application/json" });
    response.end(found ? JSON.stringify(files.get(path)) : "{}");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`;
});

afterAll(() => new Promise<void>((done) => void server.close(() => done())));

beforeEach(async () => {
  files = site();
  requests = [];
  failing = false;
  tmp = await mkdtemp(join(tmpdir(), "jhh-lookup-test-"));
});

afterEach(() => rm(tmp, { recursive: true, force: true }));

/** Runs the script as a user would, without blocking the server in this process. */
function lookup(args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: any; text: string }> {
  return new Promise((done, fail) => {
    execFile(
      process.execPath,
      [SCRIPT, ...args],
      { env: { ...process.env, TMPDIR: tmp, JHH_DATA_URL: base, ...env }, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (stderr) return fail(new Error(stderr));
        try {
          done({ code: error ? Number(error.code) : 0, out: JSON.parse(stdout), text: stdout });
        } catch {
          fail(new Error(`Not one JSON object: ${stdout}`));
        }
      },
    );
  });
}

/** A successful run's output. */
async function ok(...args: string[]) {
  const { code, out } = await lookup(args);
  expect(out.error).toBeUndefined();
  expect(code).toBe(0);
  return out;
}

const ids = (list: { id: string }[]) => list.map((item) => item.id);

describe("every result", () => {
  it.each([
    ["find", "databricks"],
    ["company", "databricks.com"],
    ["who", "--role", "software engineer", "--place", "nyc"],
    ["terms"],
  ])("says what it is, how old the data is and where it came from: %s", async (...args) => {
    const out = await ok(...args);
    expect(out).toMatchObject({ command: args[0], builtAt: META.builtAt, years: META.years, stale: false });
    expect(out.caveats.general).toBe(META.caveats.general);
    expect(Date.parse(out.savedAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(out.sources).toContain(`${base}meta.json`);
    for (const url of out.sources) expect(files.has(url.slice(base.length))).toBe(true);
  });

  it("is printed as one line of JSON", async () => {
    const { text } = await lookup(["find", "databricks"]);
    expect(text).toBe(`${JSON.stringify(JSON.parse(text))}\n`);
  });

  it("adds a missing trailing slash to JHH_DATA_URL", async () => {
    const { out } = await lookup(["terms"], { JHH_DATA_URL: base.slice(0, -1) });
    expect(out.sources).toEqual([`${base}meta.json`]);
  });
});

describe("find", () => {
  it("lists matches and says the headline is only for sorting", async () => {
    const out = await ok("find", "citadel", "securities");
    expect(out.matches[0]).toMatchObject({ id: "us-6c9c431df6", headline: 183, match: "prefix", countries: ["US"] });
    expect(out.headlineNote).toMatch(/sorting only/);
    expect(out.sources).toContain(`${base}index/C.json`);
  });

  it("says how many further matches it left out", async () => {
    const entry = (i: number) => ({ id: `us-${String(i).padStart(10, "0")}`, name: `Example Bank ${i}`, c: ["US"], h: i });
    files.set("index/E.json", Array.from({ length: 13 }, (_, i) => entry(i)));
    const out = await ok("find", "example bank");
    expect(out.matches).toHaveLength(10);
    expect(out.moreMatches).toBe(3);
    expect(await ok("find", "citadel")).not.toHaveProperty("moreMatches");
    expect(await ok("find", "zzqxv")).not.toHaveProperty("moreMatches");
  });

  it("does not turn no match into does not sponsor", async () => {
    const out = await ok("find", "zzqxv");
    expect(out.matches).toEqual([]);
    expect(out.note).toMatch(/^No employer in the data matches this text\. This does not mean.*does not sponsor/);
  });

  it("fails when part of the index is missing, rather than report no match", async () => {
    files.delete("index/Q.json");
    const { code, out } = await lookup(["find", "databricks"]);
    expect(code).toBe(1);
    expect(out.error).toBe("unavailable");
  });
});

describe("company", () => {
  it("summarises one employer with every count named by its unit", async () => {
    const out = await ok("company", "databricks.com");
    const [databricks] = out.companies;
    const { lca, lmia } = databricks.programs;
    expect(lca.latestComplete).toMatchObject({ year: 2026, filings: 650, pay: { median: 164000, unit: "USD per year" } });
    expect(lca.latestComplete.pay.filings).toBeGreaterThan(0);
    expect(lca.latestComplete.positionsOnFilings.newHires).toBe(3934);
    expect(lca.latestComplete.topRoles[0].atLeastFilings).toBeGreaterThan(0);
    expect(lca.history.map((h: any) => h.filings)).toEqual([305, 379, 650]);
    expect(lmia.partial).toEqual({ year: 2026, positions: 3, throughQuarter: expect.any(Number) });
    expect(databricks.trends.lca.full).toEqual({ from: 2025, to: 2026, period: "full", changePercent: 71.5 });
    expect(databricks.profile.id).toBe("databricks.com");
    expect(out.caveats).toEqual(META.caveats);
    expect(out.sources).toContain(`${base}companies/databricks.com.json`);
    expect(out.missing).toEqual([]);
  });

  it("never prints an unnamed count", async () => {
    const { text } = await lookup(["company", "databricks.com", "cohere.com", "--role", "swe", "--place", "usa"]);
    for (const key of ["headline", "atLeast", "n", "change"]) expect(text).not.toContain(`"${key}":`);
  });

  it("keeps several employers apart", async () => {
    const out = await ok("company", "databricks.com", "cohere.com", "us-6c9c431df6");
    expect(ids(out.companies)).toEqual(["databricks.com", "cohere.com", "us-6c9c431df6"]);
    expect(out.companies[0].programs.lca.latestComplete.filings).toBe(650);
    expect(out.companies[1].programs.lca.latestComplete.filings).toBe(15);
    expect(out.companies[1].programs.lmia.latestComplete).toMatchObject({ year: 2025, positions: 8 });
    expect(out.companies[1].programs.lmia.partial).toMatchObject({ positions: 4, throughQuarter: 2 });
    expect(out.sources).toContain(`${base}employers/us/6c9.json`);
  });

  it("says when a year has too few filings instead of giving a figure", async () => {
    const out = await ok("company", "cohere.com");
    const { perm } = out.companies[0].programs;
    expect(perm.latestComplete).not.toHaveProperty("filings");
    expect(perm.latestComplete).toMatchObject({ noBlock: true, note: expect.stringMatching(/does not mean/) });
    expect(perm.history).toEqual([{ year: 2025, tooFew: true }]);
  });

  it("counts a US part year in fiscal months, in its figures and its trend", async () => {
    const file = sample("cohere.json");
    const total = { role: "all", place: "all", filings: 7 };
    file.sponsorship.lca.push({ year: 2027, partial: true, through: 3, total, cells: [] });
    file.sponsorship.trends.lca = { full: null, ytd: { from: 2026, to: 2027, period: "ytd", through: 3, change: -0.5 } };
    files.set("companies/cohere.com.json", file);
    files.set("meta.json", { ...META, years: { ...META.years, lca: { ...META.years.lca, partial: { year: 2027, through: 1 } } } });

    const [cohere] = (await ok("company", "cohere.com")).companies;
    expect(cohere.programs.lca.partial).toEqual({ year: 2027, filings: 7, throughFiscalMonth: 3 });
    expect(cohere.trends.lca.ytd).toEqual({ from: 2026, to: 2027, period: "ytd", changePercent: -50, throughFiscalMonth: 3 });
  });

  it.each(["lca", "perm", "lmia"])("still answers while %s has no complete year", async (name) => {
    files.set("meta.json", { ...META, years: { ...META.years, [name]: { complete: [] } } });

    for (const filter of [[], ["--role", "swe"]]) {
      const [{ programs }] = (await ok("company", "databricks.com", ...filter)).companies;
      expect(programs[name].latestComplete).toEqual({ noBlock: true, note: expect.stringMatching(/no complete year for this program yet/) });
      expect(programs[name].history.length).toBeGreaterThan(0);
      for (const other of ["lca", "perm", "lmia"].filter((program) => program !== name)) {
        expect(programs[other].latestComplete.year).toBe(META.years[other].complete.at(-1));
      }
    }
  });

  it("says when a full trend ends before the latest complete year", async () => {
    const file = sample("cohere.json");
    file.sponsorship.lca = file.sponsorship.lca.filter((b: any) => b.year !== 2026);
    file.sponsorship.trends.lca = { full: { from: 2024, to: 2025, period: "full", change: 0.175 }, ytd: null };
    files.set("companies/cohere.com.json", file);

    const [cohere, databricks] = (await ok("company", "cohere.com", "databricks.com")).companies;
    expect(cohere.programs.lca.latestComplete).toMatchObject({ year: 2026, noBlock: true });
    expect(cohere.trends.lca.full).toEqual({
      from: 2024,
      to: 2025,
      period: "full",
      changePercent: 17.5,
      note:
        "This trend ends in 2025. The data has nothing for this employer in 2026, so it does not show whether " +
        "filings are rising or falling now.",
    });
    expect(databricks.trends.lca.full).not.toHaveProperty("note");
  });

  it("says that pay is the lower end of an offered range, when it gives pay", async () => {
    expect((await ok("company", "databricks.com")).payNote).toMatch(/offered.*US filings.*lower end/);
    const file = sample("cohere.json");
    delete file.sponsorship.lca;
    delete file.sponsorship.perm;
    files.set("companies/cohere.com.json", file);
    expect(await ok("company", "cohere.com")).not.toHaveProperty("payNote");
  });

  it("says when a year without figures could not be filtered", async () => {
    const file = sample("cohere.json");
    file.sponsorship.lca = [{ year: 2026, partial: false, tooFew: true }];
    files.set("companies/cohere.com.json", file);
    const year = async (...filter: string[]) => {
      const { lca, perm } = (await ok("company", "cohere.com", ...filter)).companies[0].programs;
      return [lca.latestComplete, perm.latestComplete];
    };
    const [tooFew, noBlock] = await year("--role", "swe");
    expect(tooFew).toMatchObject({ tooFew: true, note: expect.stringMatching(/Fewer than 3 filings/) });
    expect(noBlock).toMatchObject({ noBlock: true, note: expect.stringMatching(/does not mean there were none/) });
    for (const latest of [tooFew, noBlock]) {
      expect(latest).not.toHaveProperty("filtered");
      expect(latest.note).toMatch(/role or place.*could not be applied.*not.*none found/);
    }
    for (const latest of await year()) expect(latest.note).not.toMatch(/could not be applied/);
  });

  it("names ids it has no file for", async () => {
    const out = await ok("company", "databricks.com", "toss.im", "us-0000000000");
    expect(ids(out.companies)).toEqual(["databricks.com"]);
    expect(out.missing).toEqual(["toss.im", "us-0000000000"]);
    expect(out.missingNote).toMatch(/does not mean.*does not sponsor/);
  });

  it("says the saved copies are out of step when find gave an id that a newer build no longer has", async () => {
    const OUT_OF_STEP = /could not be checked.*If find gave an id, the saved copies are out of step.*[Tt]ry again/;
    const [{ id }] = (await ok("find", "citadel securities")).matches;
    const other = `${id.slice(0, 6)}0000000`;
    files.set(`employers/us/${id.slice(3, 6)}.json`, { [other]: { id: other, name: "OAKLINE LLC", sponsorship: { trends: {} } } });
    expect((await ok("find", "citadel securities")).matches[0].id).toBe(id);

    const { code, out } = await lookup(["company", id]);
    expect(code).toBe(1);
    expect(out).toMatchObject({ error: "not-found", missing: [id] });
    expect(out.message).toMatch(OUT_OF_STEP);
    expect(out.message).not.toMatch(/file under another legal name|too few filings/);
    expect((await ok("company", "databricks.com", id)).missingNote).toMatch(OUT_OF_STEP);
  });

  it("reports not-found when it has no file for any id", async () => {
    const { code, out } = await lookup(["company", "toss.im"]);
    expect(code).toBe(1);
    expect(out).toMatchObject({ error: "not-found", missing: ["toss.im"] });
    expect(out.message).toMatch(/does not mean/);
  });

  it("filters by role and labels what it filtered by", async () => {
    const out = await ok("company", "databricks.com", "--role", "software engineer");
    const [filtered] = out.companies[0].programs.lca.latestComplete.filtered;
    expect(filtered).toMatchObject({
      role: { id: "software-engineer", label: "Software engineer" },
      atLeastFilings: 337,
      moreRows: 0,
    });
    expect(filtered.rows[0].filings).toBeGreaterThanOrEqual(filtered.rows.at(-1).filings);
  });

  it("gives each of several places its own result", async () => {
    const out = await ok("company", "databricks.com", "--role", "swe", "--place", "bay area");
    const { filtered } = out.companies[0].programs.lca.latestComplete;
    expect(filtered.map((f: any) => f.place.id)).toEqual(["cbsa:41860", "cbsa:41940"]);
    for (const one of filtered) {
      expect(one.rows.every((row: any) => row.place === one.place.id)).toBe(true);
      expect(one.atLeastFilings).toBe(one.rows.reduce((sum: number, row: any) => sum + row.filings, 0) || undefined);
    }
  });

  it("caps the rows, counting all of them first", async () => {
    const all = sample("databricks.json").sponsorship.lca.find((b: any) => b.year === 2026).cells;
    const out = await ok("company", "databricks.com", "--place", "usa");
    const [filtered] = out.companies[0].programs.lca.latestComplete.filtered;
    expect(filtered.rows).toHaveLength(20);
    expect(filtered.moreRows).toBe(all.length - 20);
    expect(filtered.atLeastFilings).toBe(all.reduce((sum: number, c: any) => sum + c.filings, 0));
  });

  it("says an empty filter result is not zero", async () => {
    const out = await ok("company", "databricks.com", "--role", "nurse");
    const [filtered] = out.companies[0].programs.lca.latestComplete.filtered;
    expect(filtered.rows).toEqual([]);
    expect(filtered).not.toHaveProperty("atLeastFilings");
    expect(filtered.note).toMatch(/not.*zero/);
  });

  it("explains rows of a metro area that crosses the border of the place", async () => {
    const out = await ok("company", "databricks.com", "--place", "new york");
    const [filtered] = out.companies[0].programs.lca.latestComplete.filtered;
    expect(filtered.rows.some((row: any) => row.partlyOutside)).toBe(true);
    expect(filtered.note).toMatch(/partlyOutside/);
  });

  it("marks state rows as holding only what is left over", async () => {
    const out = await ok("company", "databricks.com", "--place", "California");
    const [filtered] = out.companies[0].programs.lca.latestComplete.filtered;
    const state = filtered.rows.filter((row: any) => row.place === "US-CA");
    expect(state.length).toBeGreaterThan(0);
    for (const row of state) expect(row.leftoverOnly).toBe(true);
    for (const row of filtered.rows.filter((r: any) => r.place.startsWith("cbsa:"))) {
      expect(row).not.toHaveProperty("leftoverOnly");
    }
    expect(filtered.note).toMatch(
      /leftoverOnly.*outside the metro areas or not matched to one.*too small to list under their own metro area.*not totals.*not say where/,
    );
    expect(filtered.rows.some((row: any) => row.roleLabel === "Other roles")).toBe(true);
    expect(filtered.note).toMatch(/"Other roles".*too small to list on their own/);
  });

  it("marks country rows as having no state given", async () => {
    const file = sample("databricks.json");
    const block = file.sponsorship.lca.find((b: any) => b.year === 2026);
    block.cells.push({ role: "software-engineer", place: "US", filings: 9000 });
    files.set("companies/databricks.com.json", file);

    const out = await ok("company", "databricks.com", "--place", "usa");
    const { topPlaces, filtered } = out.companies[0].programs.lca.latestComplete;
    expect(topPlaces[0]).toMatchObject({ id: "US", noRegionGiven: true });
    expect(filtered[0].rows[0]).toMatchObject({ place: "US", noRegionGiven: true });
    expect(filtered[0].rows[0]).not.toHaveProperty("leftoverOnly");
    expect(filtered[0].note).toMatch(/noRegionGiven.*without a state.*not a total/);
  });

  it.each([
    ["databricks.com", "toronto", "lca", "the United States", "Canada"],
    ["cohere.com", "nyc", "lmia", "Canada", "the United States"],
  ])("says why %s has no rows for %s in its %s program", async (id, place, program, covers, other) => {
    const out = await ok("company", id, "--place", place);
    const [filtered] = out.companies[0].programs[program].latestComplete.filtered;
    expect(filtered.rows).toEqual([]);
    expect(filtered.note).toBe(
      `This program covers only ${covers}, so it cannot have rows for a place in ${other}.`,
    );
  });
});

describe("a comparison of several companies", () => {
  // Claude Code shows a longer output only as a short preview.
  const TOO_LONG = 30_000;
  const PLACES = ["cbsa:41860", "cbsa:41940"];
  const companyIds = ["a", "b", "c", "d", "e"].map((name) => `${name}.example`);

  /** Five profiled companies, each with 11 names, three programs and a row for every role in both metro areas. */
  function fiveLarge() {
    const file = sample("databricks.json");
    const pay = { n: 1000, p25: 151000, median: 181000, p75: 211000 };
    file.legalNames = Array.from({ length: 11 }, (_, i) => `Example Development Center Number ${i}, Inc.`);
    for (const program of ["lca", "perm"]) {
      const block = file.sponsorship[program].find((b: any) => b.year === 2026);
      block.cells = Object.keys(META.roles).flatMap((role, i) =>
        PLACES.map((place) => ({ role, place, filings: 1000 + i, pay })),
      );
    }
    for (const id of companyIds) files.set(`companies/${id}.json`, { ...file, profile: { ...file.profile, id } });
    return file;
  }

  it("stays short enough to be shown whole, and says what it left out", async () => {
    const file = fiveLarge();
    const { out, text } = await lookup(["company", ...companyIds, "--place", "bay area"]);
    expect(text.length).toBeLessThan(TOO_LONG);
    expect(ids(out.companies)).toEqual(companyIds);
    for (const company of out.companies) {
      expect(company.legalNames).toEqual(file.legalNames);
      expect(Object.keys(company.programs)).toEqual(["lca", "perm", "lmia"]);
      for (const program of ["lca", "perm"]) {
        const { latestComplete, history } = company.programs[program];
        const blocks = file.sponsorship[program];
        const block = blocks.find((b: any) => b.year === 2026);
        expect(history.map((h: any) => [h.year, h.filings])).toEqual(blocks.map((b: any) => [b.year, b.total.filings]));
        expect(latestComplete.filings).toBe(block.total.filings);
        expect(latestComplete.filtered.map((f: any) => f.place.id)).toEqual(PLACES);
        for (const { place, atLeastFilings, rows, moreRows } of latestComplete.filtered) {
          const all = block.cells.filter((c: any) => c.place === place.id);
          expect(rows.length).toBeGreaterThan(0);
          expect(rows.length + moreRows).toBe(all.length);
          expect(atLeastFilings).toBe(all.reduce((sum: number, c: any) => sum + c.filings, 0));
        }
      }
    }
  });

  it("leaves out each profile, and says to look that company up alone", async () => {
    const { companies } = await ok("company", "databricks.com", "cohere.com", "us-6c9c431df6");
    for (const company of companies) expect(company).not.toHaveProperty("profile");
    for (const company of companies.slice(0, 2)) {
      expect(company.profileNote).toMatch(/left out.*Look this company up alone.*interview process.*application rules/);
    }
    expect(companies[2]).not.toHaveProperty("profileNote");
  });

  it("shows more rows the fewer companies there are, and up to 20 for one", async () => {
    fiveLarge();
    const shown = async (n: number) => {
      const { companies } = await ok("company", ...companyIds.slice(0, n), "--place", "San Jose");
      return companies[0].programs.lca.latestComplete.filtered[0].rows.length;
    };
    expect([await shown(1), await shown(2), await shown(5)]).toEqual([20, 10, 4]);
  });

  it("gives one company its profile, also when its id is given twice", async () => {
    const [company] = (await ok("company", "databricks.com", "databricks.com")).companies;
    expect(company.profile.id).toBe("databricks.com");
    expect(company).not.toHaveProperty("profileNote");
  });
});

describe("metro areas in Connecticut", () => {
  const TOO_LOW = /metro areas in Connecticut are too low.*only at state level.*cannot be compared between years/;
  const BRIDGEPORT = "cbsa:14860";

  /** Databricks with some LCA filings in Connecticut, and none there in PERM. */
  function withConnecticut() {
    const file = sample("databricks.json");
    const { cells } = file.sponsorship.lca.find((b: any) => b.year === 2026);
    cells.push({ role: "software-engineer", place: BRIDGEPORT, filings: 500 }, { role: "all", place: "US-CT", filings: 400 });
    files.set("companies/databricks.com.json", file);
  }
  const latest = async (...filter: string[]) => {
    const { lca, perm, lmia } = (await ok("company", "databricks.com", ...filter)).companies[0].programs;
    return { lca: lca.latestComplete, perm: perm.latestComplete, lmia: lmia.latestComplete };
  };

  it("says that a company's figures there are too low, and does not blame small counts", async () => {
    withConnecticut();
    const { lca, perm } = await latest("--place", "Bridgeport");
    expect(lca.filtered[0].atLeastFilings).toBe(500);
    expect(lca.filtered[0].note).toMatch(TOO_LOW);
    expect(perm.filtered[0].rows).toEqual([]);
    expect(perm.filtered[0].note).toMatch(/^No rows match\. This does not mean zero\./);
    expect(perm.filtered[0].note).toMatch(TOO_LOW);
    for (const { filtered } of [lca, perm]) expect(filtered[0].note).not.toMatch(/small counts/i);
  });

  it.each([[["--place", "Connecticut"]], [["--place", "usa"]], [["--role", "swe"]]])(
    "says so for rows reached through %j",
    async (filter) => {
      withConnecticut();
      const { lca } = await latest(...filter);
      expect(lca.filtered[0].rows.map((row: any) => row.place)).toContain(BRIDGEPORT);
      expect(lca.filtered[0].note).toMatch(TOO_LOW);
    },
  );

  it("says so for the top places", async () => {
    withConnecticut();
    const { lca, perm } = await latest();
    expect(lca.topPlaces[0].id).toBe(BRIDGEPORT);
    expect(lca.note).toMatch(TOO_LOW);
    expect(perm).not.toHaveProperty("note");
  });

  it("does not say so elsewhere, or for a program that does not cover the place", async () => {
    const { lca } = await latest("--place", "Seattle");
    expect(lca.filtered[0]).not.toHaveProperty("note");
    expect(lca).not.toHaveProperty("note");
    const { lmia } = (await ok("company", "cohere.com", "--place", "Bridgeport")).companies[0].programs;
    expect(lmia.latestComplete.filtered[0].note).toMatch(/^This program covers only Canada[^.]*\.$/);
  });

  it("says so for a ranked list, also one with no employers", async () => {
    const [empty] = (await ok("who", "--role", "swe", "--place", "Bridgeport")).lists;
    expect(empty.employers).toEqual([]);
    expect(empty.note).toMatch(/does not mean that no one sponsors there/);
    expect(empty.note).toMatch(TOO_LOW);

    const file = sample("swe-us.json");
    file.places[BRIDGEPORT] = [{ id: "amazon.com", name: "Amazon", n: 9 }];
    files.set("reverse/us/software-engineer.json", file);
    await rm(tmp, { recursive: true });
    const [list] = (await ok("who", "--role", "swe", "--place", "Bridgeport")).lists;
    expect(list.employers).toHaveLength(1);
    expect(list.note).toMatch(TOO_LOW);
    expect(list.note).toMatch(/Employers can be missing.*or ranked too low/);
  });

  it("says so for the metro lists of a state and of the country, and only for those in Connecticut", async () => {
    const file = sample("swe-us.json");
    file.places[BRIDGEPORT] = [{ id: "amazon.com", name: "Amazon", n: 90000 }];
    files.set("reverse/us/software-engineer.json", file);
    for (const place of ["Connecticut", "usa"]) {
      const { lists } = await ok("who", "--role", "swe", "--place", place);
      const there = lists.filter((l: any) => l.place.id === BRIDGEPORT);
      expect(there).toHaveLength(1);
      expect(there[0].note).toMatch(TOO_LOW);
      for (const list of lists.filter((l: any) => l !== there[0])) expect(list.note ?? "").not.toMatch(TOO_LOW);
    }
  });
});

describe("who", () => {
  it("ranks employers for a role in a place", async () => {
    const out = await ok("who", "--role", "swe", "--place", "nyc");
    expect(out.role).toEqual({ id: "software-engineer", label: "Software engineer" });
    expect(out.lists).toHaveLength(1);
    expect(out.lists[0]).toMatchObject({
      country: "US",
      year: 2026,
      capped: true,
      place: { id: "cbsa:35620" },
    });
    expect(out.lists[0].employers[0]).toEqual({ id: "amazon.com", name: "Amazon", filings: 617 });
    expect(out.lists[0].employers).toHaveLength(50);
    expect(out.lists[0]).not.toHaveProperty("moreEmployers");
    expect(out.caveats).toEqual({ general: META.caveats.general, lca: META.caveats.lca });
    expect(out.sources).toContain(`${base}reverse/us/software-engineer.json`);
  });

  it("gives each of several places its own list", async () => {
    const out = await ok("who", "--role", "swe", "--place", "bay area");
    expect(out.lists.map((l: any) => l.place.id)).toEqual(["cbsa:41860", "cbsa:41940"]);
    expect(out.lists[0].employers[0]).toEqual({ id: "meta.com", name: "Meta", filings: 1525 });
    expect(out.lists[1].employers[0]).toEqual({ id: "google.com", name: "Google", filings: 3738 });
  });

  it("adds a separate list for each main metro area of a state", async () => {
    const out = await ok("who", "--role", "software engineer", "--place", "California");
    const [state, ...metros] = out.lists;
    expect(state.place).toEqual({ id: "US-CA", label: "California" });
    expect(state.note).toMatch(/not a total/);
    expect(metros).toHaveLength(5);
    for (const metro of metros) expect(metro.within).toEqual(state.place);
    expect(metros.map((l: any) => l.place.id)).toEqual(expect.arrayContaining(["cbsa:41860", "cbsa:41940"]));
  });

  it("heads a list that is only part of its place with words that say so, and leaves the label alone", async () => {
    const file = sample("swe-us.json");
    file.places.US = [{ id: "amazon.com", name: "Amazon", n: 5 }];
    files.set("reverse/us/software-engineer.json", file);

    for (const [place, id, label, heading] of [
      [
        "California", "US-CA", "California",
        "California: left over (outside the metro areas, not matched to one, or too small to list under one)",
      ],
      ["canada", "CA", "Canada", "Canada: no province given"],
      ["usa", "US", "United States", "United States: no state given"],
    ]) {
      const [own, ...metros] = (await ok("who", "--role", "swe", "--place", place)).lists;
      expect(own).toMatchObject({ place: { id, label }, heading });
      expect(metros).toHaveLength(5);
      for (const metro of metros) expect(metro).not.toHaveProperty("heading");
    }
  });

  it("shortens each list when there are several, and says how many were left out", async () => {
    const out = await ok("who", "--role", "swe", "--place", "California");
    const published = sample("swe-us.json").places;
    for (const list of out.lists) {
      const all = published[list.place.id].length;
      expect(list.employers).toHaveLength(Math.min(all, 15));
      expect(list.moreEmployers).toBe(all > 15 ? all - 15 : undefined);
      expect(list.capped).toBe(all >= 50);
    }
  });

  it("says how many metro areas of the place it left out, and names some", async () => {
    const canada = await ok("who", "--role", "swe", "--place", "canada");
    const metros = Object.keys(sample("swe-ca.json").places).filter((id) => id.startsWith("cma:"));
    expect(canada.lists.filter((l: any) => l.within)).toHaveLength(5);
    expect(canada.moreMetroAreas).toBe(metros.length - 5);
    expect(canada.note).toMatch(/Only the largest metro areas are shown.*Canada.*\(6\): .*Kitchener - Cambridge - Waterloo;.*and 1 more/);

    const ontario = await ok("who", "--role", "swe", "--place", "Ontario");
    expect(ontario.lists.filter((l: any) => l.within)).toHaveLength(5);
    expect(ontario).not.toHaveProperty("moreMetroAreas");
    expect(ontario).not.toHaveProperty("note");
    expect(await ok("who", "--role", "swe", "--place", "nyc")).not.toHaveProperty("moreMetroAreas");
  });

  it("marks a metro list that is only partly in the place asked for", async () => {
    const { lists } = await ok("who", "--role", "swe", "--place", "Ontario");
    const ottawa = lists.find((l: any) => l.place.id === "cma:505");
    expect(ottawa).toMatchObject({ partlyOutside: true, within: { id: "CA-ON" } });
    expect(ottawa.note).toBe(
      "This metro area crosses the border of Ontario. The figures are for the whole metro area, not for the part in Ontario.",
    );
    for (const list of lists.filter((l: any) => l !== ottawa)) expect(list).not.toHaveProperty("partlyOutside");

    const [direct] = (await ok("who", "--role", "swe", "--place", "Ottawa")).lists;
    expect(direct.place.id).toBe("cma:505");
    expect(direct).not.toHaveProperty("partlyOutside");
  });

  it("keeps a country's own list but says it is not a country total", async () => {
    const out = await ok("who", "--role", "swe", "--place", "canada");
    const [country, ...metros] = out.lists;
    expect(country.place).toEqual({ id: "CA", label: "Canada" });
    expect(country.note).toBe(
      "This covers only positions the source lists without a province. It is not a total for Canada.",
    );
    expect(metros.length).toBeGreaterThan(0);
    expect(out.note).not.toMatch(/no country-wide ranking/);
  });

  it("leaves out an empty country list and says the metro lists are not the country", async () => {
    const out = await ok("who", "--role", "swe", "--place", "usa");
    expect(out.lists.map((l: any) => l.place.id)).not.toContain("US");
    expect(out.lists).toHaveLength(5);
    for (const list of out.lists) expect(list.within.id).toBe("US");
    expect(out.note).toMatch(/no country-wide ranking.*United States.*largest areas.*do not add up/);
    expect(out.note).toMatch(/Others in the United States with a list for this role/);
  });

  it("loads each country's file, and counts positions in Canada", async () => {
    const out = await ok("who", "--role", "swe", "--place", "Ontario");
    expect(out.lists[0]).toMatchObject({ country: "CA", year: 2025, place: { id: "CA-ON" }, employers: [] });
    expect(out.lists[0].note).toMatch(/not a total.*does not mean/);
    expect(out.lists[1].employers[0]).toHaveProperty("positions");
    expect(out.lists[1].employers[0]).not.toHaveProperty("filings");
    expect(out.caveats).toEqual({ general: META.caveats.general, lmia: META.caveats.lmia });
    expect(requests).not.toContain("reverse/us/software-engineer.json");
  });

  it("treats a role with no ranked list in a country as an empty list", async () => {
    const out = await ok("who", "--role", "product manager", "--place", "Toronto");
    expect(out.lists).toEqual([
      expect.objectContaining({ country: "CA", place: { id: "cma:535", label: "Toronto" }, employers: [] }),
    ]);
    expect(out.lists[0].note).toMatch(/no ranked list.*Product manager.*Canada/);
    expect(out.sources).toEqual([`${base}meta.json`]);
  });
});

describe("terms", () => {
  it("lists every role and region, and counts the metro areas", async () => {
    const out = await ok("terms");
    const places = Object.keys(META.places);
    const metros = places.filter((id) => /^(cbsa|cma):/.test(id));
    expect(out.roles).toHaveLength(Object.keys(META.roles).length);
    expect(out.regions).toHaveLength(places.length - metros.length);
    expect(out.metroAreaCount).toBe(metros.length);
  });

  it("matches text against roles and places", async () => {
    const out = await ok("terms", "bay", "area");
    expect(ids(out.places)).toEqual(["cbsa:41860", "cbsa:41940"]);
    expect(out.roles).toEqual([]);
    expect(out).not.toHaveProperty("closest");
  });

  it("offers the closest ones when nothing matches", async () => {
    const out = await ok("terms", "sofware engineer");
    expect(out.roles).toEqual([]);
    expect(out.closest.roles[0].id).toBe("software-engineer");
  });
});

describe("mistakes in the command", () => {
  it.each([
    [],
    ["hire", "databricks"],
    ["find"],
    ["company"],
    ["company", "a.com", "b.com", "c.com", "d.com", "e.com", "f.com"],
    ["company", "databricks.com", "--role"],
    ["company", "databricks.com", "--role", "--place", "nyc"],
    ["company", "databricks.com", "--pay", "1"],
    ["company", "databricks.com", "--role", "swe", "--role", "pm"],
    ["company", "../meta"],
    ["company", "https://databricks.com"],
    ["who", "--role", "swe"],
    ["who", "--place", "nyc"],
    ["who", "swe", "--role", "swe", "--place", "nyc"],
    ["find", "databricks", "--place", "nyc"],
  ])("exit 2 with the usage, before any request: %j", async (...args) => {
    const { code, out } = await lookup(args);
    expect(code).toBe(2);
    expect(out.error).toBe("usage");
    expect(out.usage).toContain("company <id>");
    expect(requests).toEqual([]);
  });

  it.each([[""], ["  "], [" ", "\t"]])("exits 2 for a name of only spaces, before any request: %j", async (...words) => {
    const { code, out } = await lookup(["find", ...words]);
    expect(code).toBe(2);
    expect(out).toMatchObject({ error: "usage", message: "find needs a name or a domain." });
    expect(requests).toEqual([]);
  });

  it.each([
    ["sofware engineer", "software-engineer"],
    ["engineer", "software-engineer"],
  ])("offers the closest roles for %s", async (role, expected) => {
    const { code, out } = await lookup(["company", "databricks.com", "--role", role]);
    expect(code).toBe(2);
    expect(out.error).toBe("unknown-role");
    expect(out.closest.length).toBeLessThanOrEqual(5);
    if (role === "sofware engineer") expect(out.closest[0].id).toBe(expected);
    else expect(out.closest.every((t: any) => /engineer/i.test(t.label))).toBe(true);
  });

  it.each([
    ["company", "--role", "unknown-role"],
    ["company", "--place", "unknown-place"],
  ])("treats an inherited key as any unknown word: %s %s", async (command, flag, error) => {
    const { code, out } = await lookup([command, "databricks.com", flag, "constructor"]);
    expect(code).toBe(2);
    expect(out.error).toBe(error);
  });

  it("finds no term for an inherited key", async () => {
    expect(await ok("terms", "constructor")).toMatchObject({ roles: [], places: [] });
  });

  it.each([
    ["CA", ["Canada", "California"]],
    ["la", ["Los Angeles-Long Beach-Anaheim, CA", "Louisiana"]],
    ["CA.", ["Canada", "California"]],
    [" CA ", ["Canada", "California"]],
    ["LA.", ["Los Angeles-Long Beach-Anaheim, CA", "Louisiana"]],
  ])("asks which place is meant by %s", async (code, choices) => {
    for (const args of [["who", "--role", "swe"], ["company", "databricks.com"]]) {
      const { code: exit, out } = await lookup([...args, "--place", code]);
      expect(exit).toBe(2);
      expect(out.error).toBe("unknown-place");
      expect(out.message).toContain(`"${code}" can mean ${choices[0]} or ${choices[1]}`);
      expect(out.closest.map((place: any) => place.label)).toEqual(choices);
    }
    expect((await ok("terms", code)).places.map((place: any) => place.label)).toEqual(choices);
  });

  it("takes the code of a state or province", async () => {
    const [list] = (await ok("who", "--role", "swe", "--place", "NY")).lists;
    expect(list.place).toEqual({ id: "US-NY", label: "New York" });
  });

  it.each([["Califronia"], ["new"]])("offers the closest places for %s", async (place) => {
    const { code, out } = await lookup(["who", "--role", "swe", "--place", place]);
    expect(code).toBe(2);
    expect(out.error).toBe("unknown-place");
    expect(out.closest.length).toBeGreaterThan(0);
    expect(out.closest.length).toBeLessThanOrEqual(5);
  });
});

describe("when the data cannot be read", () => {
  it("asks for a plugin update when the format has changed", async () => {
    files.set("meta.json", { schemaVersion: 2 }); // Nothing else of it is known.
    const { code, out } = await lookup(["find", "databricks"]);
    expect(code).toBe(1);
    expect(out.error).toBe("update-plugin");
    expect(out.message).toMatch(/update the job-hunt-hq plugin/i);
  });

  it.each(["500", "404"])("reports unavailable when meta.json answers %s and there is no copy", async (status) => {
    if (status === "500") failing = true;
    else files.delete("meta.json");
    const { code, out } = await lookup(["company", "databricks.com"]);
    expect(code).toBe(1);
    expect(out.error).toBe("unavailable");
  });

  it("reports unavailable when the server is down and there is no copy", async () => {
    const { code, out } = await lookup(["company", "databricks.com"], { JHH_DATA_URL: "http://127.0.0.1:1/v1/" });
    expect(code).toBe(1);
    expect(out.error).toBe("unavailable");
  });

  it("uses an old copy when the server fails, and says how old it is", async () => {
    await ok("company", "databricks.com");
    const old = Date.now() - 48 * 60 * 60 * 1000;
    for (const entry of await readdir(tmp, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const copy = JSON.parse(await readFile(path, "utf8"));
      await writeFile(path, JSON.stringify({ ...copy, savedAt: old }));
    }
    failing = true;
    const out = await ok("company", "databricks.com");
    expect(out).toMatchObject({ stale: true, savedAt: new Date(old).toISOString() });
  });

  it("is not kept from the data for a day by one meta.json of the wrong form", async () => {
    files.set("meta.json", []);
    const { code, out } = await lookup(["company", "databricks.com"]);
    expect(code).toBe(1);
    expect(out.error).toBe("unavailable");
    files.set("meta.json", META);
    expect(await ok("company", "databricks.com")).toMatchObject({ stale: false });
  });

  it("tells an old Node what it needs", async () => {
    const pretend = 'Object.defineProperty(process,"versions",{value:{node:"16.20.0"}})';
    const { code, out } = await lookup(["terms"], { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(pretend)}` });
    expect(code).toBe(1);
    expect(out.error).toBe("node-version");
    expect(out.message).toMatch(/18/);
    expect(requests).toEqual([]);
  });
});

describe("as a module", () => {
  const from = () => ({ baseUrl: base, dir: tmp });

  it("gives another program what the command prints", async () => {
    const { answer } = await import(SCRIPT);
    for (const args of [["find", "databricks"], ["company", "databricks.com"]]) {
      const { savedAt, ...printed } = await ok(...args);
      expect(await answer({ command: args[0], words: args.slice(1) }, from())).toMatchObject(printed);
    }
  });

  it("takes the role and the place as the command takes its options", async () => {
    const { answer } = await import(SCRIPT);
    const wanted = { role: "swe", place: "nyc" };
    const options = ["--role", "swe", "--place", "nyc"];
    for (const [command, ...words] of [["who"], ["company", "databricks.com"]]) {
      const { savedAt, ...printed } = await ok(command, ...words, ...options);
      expect(await answer({ command, words, ...wanted }, from())).toMatchObject(printed);
    }
  });

  it("checks a request that did not come through the command line, before any download", async () => {
    const { answer, failureOf } = await import(SCRIPT);
    for (const asked of [
      { command: "constructor", words: [] },
      { command: "find", words: [] },
      { command: "find", words: ["  "] },
      { command: "company", words: [] },
      { command: "company", words: ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"] },
      { command: "company", words: ["../meta"] },
      { command: "who", words: [], role: "swe" },
      { command: "who", words: ["swe"], role: "swe", place: "nyc" },
      { command: "find", words: ["databricks"], place: "nyc" },
      { command: "company", words: ["databricks.com"], role: "" },
    ]) {
      const failure = await answer(asked, from()).then(() => null, failureOf);
      expect(failure).toMatchObject({ exitCode: 2, body: { error: "usage" } });
    }
    expect(requests).toEqual([]);
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["a text", "find"],
    ["no command", { words: ["x"] }],
    ["a command in a list", { command: ["find"], words: ["x"] }],
    ["a command that is a symbol", { command: Symbol("find"), words: ["x"] }],
    ["no words", { command: "find" }],
    ["words that are a text", { command: "find", words: "x" }],
    ["words that only look like a list", { command: "find", words: { length: 1, 0: "x" } }],
    ["a word that is a number", { command: "find", words: [1] }],
    ["a word that is null", { command: "terms", words: [null] }],
    ["a word that is missing", { command: "find", words: Array(1) }],
    ["an id in a list", { command: "company", words: [["databricks.com"]] }],
    ["a role that is a number", { command: "company", words: ["databricks.com"], role: 5 }],
    ["a role that is null", { command: "who", words: [], role: null, place: "nyc" }],
    ["a place in a list", { command: "who", words: [], role: "swe", place: ["nyc"] }],
  ])("refuses a request of the wrong kind as usage: %s", async (_, asked) => {
    const { answer, failureOf } = await import(SCRIPT);
    const failure = await answer(asked, from()).then(() => null, failureOf);
    expect(failure).toMatchObject({ exitCode: 2, body: { error: "usage", message: expect.any(String) } });
    expect(requests).toEqual([]);
  });

  it("names a failed lookup and an unexpected error as the command does", async () => {
    const { answer, failureOf } = await import(SCRIPT);
    const missing = await answer({ command: "company", words: ["example.com"] }, from()).then(() => null, failureOf);
    expect(missing).toMatchObject({ exitCode: 1, body: { error: "not-found", missing: ["example.com"] } });
    failing = true;
    const failed = await answer({ command: "find", words: ["x"] }, { baseUrl: base, dir: join(tmp, "empty") })
      .then(() => null, failureOf);
    expect(failed).toEqual({
      exitCode: 1,
      body: { error: "unavailable", message: `Could not download ${base}meta.json` },
    });
    expect(failureOf(new TypeError("oops"))).toEqual({ exitCode: 1, body: { error: "unexpected", message: "oops" } });
  });

  it("answers several calls at once without mixing them, printing or setting the exit code", async () => {
    // Cleared before the first call, so that no call can set it unseen.
    process.exitCode = undefined;
    const { answer, failureOf } = await import(SCRIPT);
    const calls = [
      { command: "company", words: ["databricks.com"] },
      { command: "company", words: ["cohere.com"] },
      { command: "company", words: ["../meta"] },
      { command: "find", words: ["  "] },
      { command: "find", words: ["citadel"] },
      { command: "who", words: [], role: "swe", place: "nyc" },
      { command: "terms", words: [] },
    ];
    const now = () => Date.UTC(2031, 0, 2);
    const run = (asked: unknown, dir: string) => answer(asked, { baseUrl: base, dir: join(tmp, dir), now }).catch(failureOf);
    const alone: unknown[] = [];
    for (const [i, asked] of calls.entries()) alone.push(await run(asked, `alone-${i}`));

    const print = vi.spyOn(process.stdout, "write");
    let printed: unknown[];
    let together: any[];
    try {
      together = await Promise.all(calls.map((asked) => run(asked, "together")));
      printed = [...print.mock.calls];
    } finally {
      print.mockRestore();
    }
    expect(together).toEqual(alone);
    expect(together[0]).toMatchObject({ savedAt: "2031-01-02T00:00:00.000Z", stale: false });
    expect(together[0].sources).toEqual([`${base}meta.json`, `${base}companies/databricks.com.json`]);
    expect(printed).toEqual([]);
    expect(process.exitCode).toBeUndefined();
  });

  it("does not listen to JHH_DATA_URL", async () => {
    const { answer } = await import(SCRIPT);
    const asked: string[] = [];
    const fetch = async (url: string) => (asked.push(url), new Response("{}", { status: 404 }));
    process.env.JHH_DATA_URL = base;
    try {
      await answer({ command: "find", words: ["x"] }, { dir: tmp, fetch }).catch(() => {});
    } finally {
      delete process.env.JHH_DATA_URL;
    }
    expect(asked).toEqual(["https://hjun-escape.github.io/job-hunt-hq/data/v1/meta.json"]);
  });

  it("still prints when it is started through a linked folder", async () => {
    const link = join(tmp, "linked");
    await symlink(dirname(SCRIPT), link);
    for (const options of [[], ["--preserve-symlinks-main"]]) {
      const { stdout } = spawnSync(process.execPath, [...options, join(link, "lookup.mjs")], { encoding: "utf8" });
      expect(JSON.parse(stdout).error).toBe("usage");
    }
  });

  it.each([[[]], [["no-such-file"]]])("does nothing when a program started with %j loads it", (args) => {
    const load = `await import(${JSON.stringify(pathToFileURL(SCRIPT).href)})`;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", load, ...args], { encoding: "utf8" });
    expect(run).toMatchObject({ status: 0, stdout: "", stderr: "" });
  });
});
