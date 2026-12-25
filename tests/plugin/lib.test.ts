// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { normalizeName } from "../../pipeline/normalize/names";
import { CompanyFile, EmployerFile, IndexEntry, Meta, ReverseFile } from "../../pipeline/schema/published";
import {
  PLACE_ALIASES,
  ROLE_ALIASES,
  closest,
  countsTooLow,
  hasTwoMeanings,
  metrosIn,
  normalize,
  rank,
  resolveTerm,
  search,
  summarize,
} from "../../plugin/skills/company-lookup/scripts/lib.mjs";

const sample = (name: string): unknown => JSON.parse(readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8"));
const index = z.array(IndexEntry).parse(sample("index.json"));
const meta = Meta.parse(sample("meta.json"));
const databricks = CompanyFile.parse(sample("databricks.json"));
const cohere = CompanyFile.parse(sample("cohere.json"));
const citadel = z.record(z.string(), EmployerFile).parse(sample("citadel.json"));
const sweUs = ReverseFile.parse(sample("swe-us.json"));
const sweCa = ReverseFile.parse(sample("swe-ca.json"));

const ids = (matches: { id: string }[]) => matches.map((m) => m.id);

describe("normalize", () => {
  it("agrees with the pipeline's normalizeName on every sample name", () => {
    const names = index.flatMap((e) => [e.name, ...(e.also ?? [])]);
    names.push("Databricks, Inc.", "The A & B Co., L.L.C.", "First Bank, N.A.", "Société Générale", "Ltd");
    for (const name of names) expect(normalize(name)).toBe(normalizeName(name));
  });
});

describe("search", () => {
  it("puts a domain match first", () => {
    expect(search(index, "stripe.com")[0]).toMatchObject({ id: "stripe.com", match: "domain" });
    expect(search(index, "https://www.stripe.com/jobs")[0]).toMatchObject({ id: "stripe.com", match: "domain" });
  });

  it("returns the public shape of a match", () => {
    expect(search(index, "databricks")[0]).toEqual({
      id: "databricks.com", name: "Databricks", also: [], countries: ["CA", "US"], headline: 650, match: "exact",
    });
  });

  it("searches other names, and breaks ties by the larger headline", () => {
    const found = search(index, "tiktok");
    expect(ids(found)).toEqual(expect.arrayContaining(["us-484e870aad", "us-12701b7055"]));
    expect(ids(found).slice(0, 2)).toEqual(["us-484e870aad", "us-12701b7055"]);
    expect(found[2]).toMatchObject({ id: "us-fac5f36a0f", match: "prefix" });
    expect(ids(search(index, "stripe"))).toEqual(["stripe.com", "ca-42da700760"]);
  });

  it("finds names in Hangul and with accents", () => {
    expect(search(index, "비바리퍼블리카")[0].id).toBe("toss.im");
    expect(search(index, "Société Générale")[0].id).toBe("us-7667024664");
  });

  it("ranks names that start with the words above names that only contain them", () => {
    const found = search(index, "citadel");
    expect(found.length).toBeGreaterThanOrEqual(3);
    expect(found.map((m) => m.match)).toEqual(["exact", "prefix", "prefix", "prefix", "contains"]);
    expect(found[0].name).toBe("The Citadel");
    expect(search(index, "jpmorgan")[0].id).toBe("us-a8660c0c0d");
    expect(search(index, "citadel", 2)).toHaveLength(2);
  });

  describe("when the words are split differently", () => {
    const us = (id: string, name: string, h: number, also?: string[]) => ({ id, name, c: ["US" as const], h, also });
    // Live entries of the data built 2026-12-21.
    const employers = z.array(IndexEntry).parse([
      us("us-35ab217e05", "WH AR Dental PLLC", 0, ["Walmart Health"]),
      us("ca-732a6290f0", "Walmart Canada", 0),
      us("us-2f211b554a", "WAL-MART ASSOCIATES, INC.", 2788),
      us("us-79e4875814", "Open Text Inc.", 14),
      us("openai.com", "OpenAI", 307),
      us("us-b23d0689eb", "Mobile Hub Inc.", 0, ["Boostmobile"]),
      us("us-a004200eb2", "T-Mobile USA, Inc.", 453),
      us("us-4784d5450e", "H-E-B, LP", 44),
      us("us-aa21d7f356", "The RAND Corporation", 9),
      us("ca-5223792d37", "R&A Kukielka Farms Ltd.", 128),
      us("ca-1d697fee1e", "R&L Beauregard inc.", 59),
      us("us-7ad565e00e", "HP Inc.", 217),
      us("us-84d2d98a77", "H P WU DESIGN & ASSOCIATES INC", 0),
    ]);
    const found = (query: string) => search(employers, query).map((m) => [m.name, m.match]);

    it("joins the first words of a name, and lists it with the names that start with the words", () => {
      expect(found("Walmart")).toEqual([
        ["WAL-MART ASSOCIATES, INC.", "prefix"],
        ["WH AR Dental PLLC", "prefix"],
        ["Walmart Canada", "prefix"],
      ]);
      expect(found("OpenText")).toEqual([["Open Text Inc.", "prefix"]]);
      expect(found("TMobile")[0]).toEqual(["T-Mobile USA, Inc.", "prefix"]);
    });

    it("finds a one-word name from a spaced query", () => {
      expect(found("Open AI")).toEqual([["OpenAI", "prefix"]]);
    });

    it("keeps a name spelled the same way first", () => {
      const spaced = us("us-0000000001", "Open AI LLC", 0);
      expect(search([...employers, spaced], "Open AI").map((m) => [m.name, m.match])).toEqual([
        ["Open AI LLC", "exact"],
        ["OpenAI", "prefix"],
      ]);
    });

    it("joins initials only when they are the whole name, and never an ampersand", () => {
      expect(found("HEB")).toEqual([["H-E-B, LP", "prefix"]]);
      expect(found("HP")).toEqual([["HP Inc.", "exact"]]);
      expect(found("Rand")).toEqual([["The RAND Corporation", "exact"]]);
    });

    it("never puts a joined name above one spelled as asked that has filings", () => {
      const links = [us("us-9558296617", "i-Link Solutions, Inc.", 101), us("us-177925a6b8", "iLink Systems, Inc.", 31)];
      const empty = us("us-0000000002", "iLink Bakery LLC", 0);
      expect(search([...links, empty], "iLink").map((m) => m.name)).toEqual([
        "iLink Systems, Inc.", "i-Link Solutions, Inc.", "iLink Bakery LLC",
      ]);
    });

    it.each(["meta", "data", "uber", "land"])("does not join part of a word: %s", (query) => {
      const others = ["Met Analytics Inc", "Da Tamura LLC", "U Berlin LLC", "La Ndiaye LLC", "L&D Farms Ltd"];
      expect(search(others.map((name, i) => us(`us-000000000${i}`, name, 5)), query)).toEqual([]);
    });
  });

  it("returns nothing for an unknown or empty name", () => {
    expect(search(index, "zzqx")).toEqual([]);
    expect(search(index, " ., ")).toEqual([]);
  });
});

describe("resolveTerm", () => {
  it("turns everyday words into known ids", () => {
    expect(resolveTerm(meta.places, PLACE_ALIASES, "bay area").map((t) => t.id)).toEqual(["cbsa:41860", "cbsa:41940"]);
    expect(resolveTerm(meta.roles, ROLE_ALIASES, "backend")[0].id).toBe("software-engineer");
    expect(resolveTerm(meta.roles, ROLE_ALIASES, "Software Engineer")[0].id).toBe("software-engineer");
    expect(resolveTerm(meta.places, PLACE_ALIASES, "California")).toEqual([{ id: "US-CA", label: "California" }]);
    expect(resolveTerm(meta.places, PLACE_ALIASES, "montreal")[0].id).toBe("cma:462");
    expect(resolveTerm(meta.places, PLACE_ALIASES, "seattle")[0].id).toBe("cbsa:42660");
  });

  it.each([
    ["VT", "US-VT"], ["AK", "US-AK"], ["NY", "US-NY"], ["wa", "US-WA"], ["BC", "CA-BC"], ["QC", "CA-QC"], ["ON", "CA-ON"],
    ["US", "US"], ["DC", "cbsa:47900"], ["SF", "cbsa:41860"],
  ])("reads the code %s as one place", (code, id) => {
    const akron = { ...meta.places, "cbsa:10420": "Akron, OH", "cbsa:15540": "Burlington-South Burlington, VT" };
    expect(ids(resolveTerm(akron, PLACE_ALIASES, code))).toEqual([id]);
  });

  it("knows every state and province by its code", () => {
    const regions = Object.keys(meta.places).filter((id) => /^(US|CA)-/.test(id));
    const others = regions.filter((id) => ids(resolveTerm(meta.places, PLACE_ALIASES, id.slice(3)))[0] !== id);
    // CA and LA have two meanings, and DC means the metro area.
    expect(others.sort()).toEqual(["US-CA", "US-DC", "US-LA"]);
  });

  it("gives both meanings of a code that has two", () => {
    expect(resolveTerm(meta.places, PLACE_ALIASES, "CA").map((t) => t.label)).toEqual(["Canada", "California"]);
    expect(ids(resolveTerm(meta.places, PLACE_ALIASES, "la"))).toEqual(["cbsa:31080", "US-LA"]);
    expect(["CA", " la ", "NY", "bay area", "constructor"].map(hasTwoMeanings)).toEqual([true, true, false, false, false]);
  });

  it.each([["CA.", "CA"], ["ca", "CA"], [" CA ", "CA"], ["LA.", "LA"]])("sees two meanings in %j, as in %j", (text, code) => {
    expect(resolveTerm(meta.places, PLACE_ALIASES, text)).toEqual(resolveTerm(meta.places, PLACE_ALIASES, code));
    expect(hasTwoMeanings(text)).toBe(true);
  });

  it("returns nothing for an unknown word", () => {
    expect(resolveTerm(meta.roles, ROLE_ALIASES, "astronaut")).toEqual([]);
    expect(resolveTerm(meta.places, PLACE_ALIASES, "")).toEqual([]);
  });

  it("only offers ids the labels hold", () => {
    expect(resolveTerm({}, PLACE_ALIASES, "bay area")).toEqual([]);
  });
});

describe("inherited keys as text", () => {
  it.each(["constructor", "toString", "valueOf"])("resolves %s to nothing instead of crashing", (text) => {
    expect(resolveTerm(meta.roles, ROLE_ALIASES, text)).toEqual([]);
    expect(resolveTerm(meta.places, PLACE_ALIASES, text)).toEqual([]);
  });
});

describe("places that cover only part of what they name", () => {
  it("marks a country in topPlaces as rows with no region given, not as leftovers of metro areas", () => {
    const file = structuredClone(databricks);
    const block = file.sponsorship.lca!.find((b) => b.year === 2026)!;
    if ("tooFew" in block) throw new Error("sample changed");
    block.cells.push({ role: "all", place: "US", filings: 9000 }, { role: "all", place: "US-WY", filings: 8000 });
    const [country, state] = summarize(file, meta, {}).programs.lca!.latestComplete.topPlaces;
    expect(country).toEqual({ id: "US", label: "United States", atLeast: 9000, noRegionGiven: true });
    expect(state).toEqual({ id: "US-WY", label: "Wyoming", atLeast: 8000, leftoverOnly: true });
  });

  it("notes that a country's ranked list holds only what the source gives no region for", () => {
    const { note } = rank(sweCa, meta, "CA");
    expect(note).toBe(
      "This covers only positions the source lists without a province. It is not a total for Canada.",
    );
    expect(rank(sweUs, meta, "US").note).toMatch(/only filings the source lists without a state/);
  });
});

describe("metro areas whose figures are too low", () => {
  it("is every one in Connecticut, also one that crosses its border", () => {
    const places = {
      ...meta.places, "cbsa:25540": "Hartford-West Hartford-East Hartford, CT", "cbsa:99999": "Example, MA-CT",
    };
    const low = Object.keys(places).filter((id) => countsTooLow(id, { ...meta, places }));
    expect(low.sort()).toEqual(["cbsa:14860", "cbsa:25540", "cbsa:99999"]);
  });
});

describe("closest", () => {
  it("offers the right role for a typo", () => {
    expect(closest(meta.roles, "sofware engineer")[0]).toEqual({ id: "software-engineer", label: "Software engineer" });
  });

  it("compares with part of a long label", () => {
    expect(ids(closest(meta.places, "Fransisco"))).toContain("cbsa:41860");
  });

  it("returns at most n, and nothing for text unlike every label", () => {
    expect(closest(meta.roles, "engineer", 3)).toHaveLength(3);
    expect(closest(meta.roles, "zzqxv")).toEqual([]);
    expect(closest(meta.roles, "  ")).toEqual([]);
  });
});

describe("summarize", () => {
  it("reports the latest complete year with its published figures", () => {
    const lca = summarize(databricks, meta, {}).programs.lca!.latestComplete;
    expect(lca).toMatchObject({ year: 2026, headline: 650, pay: { median: 164000 } });
    expect(lca.positionsOnFilings).toEqual({ workers: 15995, newHires: 3934, changeEmployer: 4210, continuing: 7854 });
    expect(lca.filtered).toBeUndefined();
  });

  it("sums breakdown rows into at-least figures for the top roles and places", () => {
    const lca = summarize(databricks, meta, {}).programs.lca!.latestComplete;
    expect(lca.topRoles).toHaveLength(5);
    expect(lca.topRoles[0]).toEqual({ id: "software-engineer", label: "Software engineer", atLeast: 337 });
    expect(lca.topPlaces[0]).toEqual({ id: "cbsa:41860", label: "San Francisco-Oakland-Fremont, CA", atLeast: 170 });
    expect(lca.topPlaces.find((p) => p.id === "US-CA")).toBeUndefined();
  });

  it("marks a state entry in the top places as only what is left over", () => {
    const perm = summarize(databricks, meta, {}).programs.perm!.latestComplete;
    expect(perm.topPlaces.find((p) => p.id === "US-CA")).toEqual({
      id: "US-CA", label: "California", atLeast: 7, leftoverOnly: true,
    });
  });

  it("filters by role, keeping each row's own pay and combining none", () => {
    const filtered = summarize(databricks, meta, { role: "software-engineer" }).programs.lca!.latestComplete.filtered!;
    expect(filtered).toMatchObject({ atLeast: 337 });
    expect(filtered).not.toHaveProperty("pay");
    expect(filtered.rows).toHaveLength(4);
    expect(filtered.rows[0]).toMatchObject({ place: "cbsa:41860", n: 111, pay: { median: 181000 } });
  });

  it("filters by metro area, and by role and place together", () => {
    const at = (filter: { role?: string; place?: string }) =>
      summarize(databricks, meta, filter).programs.lca!.latestComplete.filtered!;
    expect(at({ place: "cbsa:41860" }).atLeast).toBe(170);
    expect(at({ role: "software-engineer", place: "cbsa:41940" })).toMatchObject({ atLeast: 103, rows: [{ n: 103 }] });
  });

  it("counts a state's own metro areas, and shows but does not count one that crosses its border", () => {
    const at = (place: string) => summarize(databricks, meta, { place }).programs.lca!.latestComplete.filtered!;
    expect(at("US-CA").atLeast).toBe(15 + 4 + 170 + 135);
    const newYork = at("US-NY");
    expect(newYork.atLeast).toBe(5);
    expect(newYork.rows.find((r) => r.place === "cbsa:35620")).toMatchObject({ partlyOutside: true });
  });

  it("lists Ottawa-Gatineau for both of its provinces, counting it in neither", () => {
    const cell = (role: string, place: string, positions: number) => ({ role, place, lmias: positions, positions });
    const gatineau: typeof cohere = {
      ...cohere,
      sponsorship: {
        lmia: [{
          year: 2025, partial: false, total: cell("all", "all", 9),
          cells: [cell("software-engineer", "cma:505", 5), cell("all", "CA-QC", 4)],
        }],
        trends: {},
      },
    };
    const at = (place: string) => summarize(gatineau, meta, { place }).programs.lmia!.latestComplete.filtered!;
    const ottawa = { place: "cma:505", n: 5, partlyOutside: true };
    expect(at("CA-QC")).toMatchObject({ atLeast: 4, rows: [ottawa, { place: "CA-QC", n: 4 }] });
    expect(at("CA-ON")).toMatchObject({ rows: [ottawa] });
    expect(at("CA-ON")).not.toHaveProperty("atLeast");
  });

  it("gives no figure, not zero, when no row matches", () => {
    const lca = summarize(databricks, meta, { role: "nurse" }).programs.lca!.latestComplete;
    expect(lca.filtered).toEqual({ rows: [] });
  });

  it("keeps a part year apart from the latest complete year", () => {
    const lmia = summarize(cohere, meta, {}).programs.lmia!;
    expect(lmia).toMatchObject({
      latestComplete: { year: 2025, headline: 8 }, partial: { year: 2026, headline: 4, through: 2 },
    });
    expect(lmia.history).toEqual([
      { year: 2023, headline: 5 },
      { year: 2025, headline: 8 },
      { year: 2026, headline: 4, partial: true },
    ]);
  });

  it("says when the latest complete year has no block, without falling back to an older year", () => {
    const lmia = summarize(databricks, meta, {}).programs.lmia!;
    expect(lmia.latestComplete).toEqual({ year: 2025, noBlock: true, topRoles: [], topPlaces: [] });
    expect(lmia.history).toContainEqual({ year: 2023, tooFew: true });
  });

  it("reports too few filings as too few, with no headline", () => {
    const tiny: typeof databricks = {
      ...databricks,
      sponsorship: { lca: [{ year: 2026, partial: false, tooFew: true }], trends: {} },
    };
    const lca = summarize(tiny, meta, { role: "software-engineer" }).programs.lca!;
    expect(lca.latestComplete).toEqual({ year: 2026, tooFew: true, topRoles: [], topPlaces: [] });
    expect(lca.history).toEqual([{ year: 2026, tooFew: true }]);
  });

  it("names a profiled company and passes its trends, profile and caveats on", () => {
    const summary = summarize(databricks, meta, {});
    expect(summary).toMatchObject({ id: "databricks.com", name: "Databricks", legalNames: databricks.legalNames });
    expect(summary.trends).toEqual(databricks.sponsorship.trends);
    expect(summary.profile?.applicationRules).toEqual(databricks.profile.applicationRules);
    expect(summary.profile).not.toHaveProperty("entities");
    expect(summary.caveats).toEqual(meta.caveats);
  });

  it("summarises an employer without a profile, with only the programs and caveats it has", () => {
    const file = citadel["us-6c9c431df6"];
    const summary = summarize(file, meta, {});
    expect(summary).toMatchObject({ id: "us-6c9c431df6", name: file.name });
    // Trade names and typing errors are among them, so they are not called legal names.
    expect(summary).toMatchObject({ namesOnFilings: [file.name, ...(file.also ?? [])] });
    expect(summary).not.toHaveProperty("legalNames");
    expect(summary.profile).toBeUndefined();
    expect(Object.keys(summary.programs)).toEqual(["lca", "perm"].filter((p) => p in file.sponsorship));
    expect(summary.caveats).not.toHaveProperty("lmia");
  });
});

describe("rank", () => {
  it("lists the published ranking for one place", () => {
    const ranked = rank(sweUs, meta, "cbsa:35620");
    expect(ranked.employers[0]).toEqual({ id: "amazon.com", name: "Amazon", n: 617 });
    expect(ranked).toMatchObject({
      year: 2026, capped: true, place: { id: "cbsa:35620", label: "New York-Newark-Jersey City, NY-NJ" },
    });
    expect(ranked.note).toBeUndefined();
  });

  it("warns that a region entry is not a total", () => {
    for (const region of ["CA-QC", "CA"]) expect(rank(sweCa, meta, region).note).toMatch(/not a total/);
    expect(rank(sweUs, meta, "US-CA").note).toMatch(/not a total/);
  });

  it("says what a state's list is left over from, and that it does not say where in the state", () => {
    expect(rank(sweUs, meta, "US-CA").note).toBe(
      "This covers only what is left over: worksites outside the metro areas or not matched to one, plus counts " +
        "too small to list under their own metro area. It is not a total for California, and the data does not say " +
        "where in California they are.",
    );
  });

  it("gives an empty list for a place with no entry", () => {
    expect(rank(sweCa, meta, "cma:999")).toMatchObject({ employers: [], capped: false });
  });
});

describe("metrosIn", () => {
  it("lists every metro area of a state that has a ranking, largest first", () => {
    const metros = metrosIn("US-CA", meta, sweUs);
    expect(ids(metros).slice(0, 5)).toEqual(["cbsa:41940", "cbsa:41860", "cbsa:31080", "cbsa:41740", "cbsa:40900"]);
    expect(metros).toHaveLength(Object.keys(sweUs.places).filter((id) => / CA$/.test(meta.places[id])).length);
    expect(metros.every((m) => !("partlyOutside" in m))).toBe(true);
  });

  it("counts a metro area that crosses a border in both states, and marks it as partly outside", () => {
    expect(metrosIn("US-OR", meta, sweUs)).toEqual([{ id: "cbsa:38900", partlyOutside: true }]);
    expect(metrosIn("US-WA", meta, sweUs)).toContainEqual({ id: "cbsa:38900", partlyOutside: true });
  });

  it("places Canadian metro areas by the first digit of their code", () => {
    expect(metrosIn("CA-QC", meta, sweCa)).toEqual([
      { id: "cma:462" }, { id: "cma:505", partlyOutside: true }, { id: "cma:421" },
    ]);
    expect(metrosIn("CA-BC", meta, sweCa)[0]).toEqual({ id: "cma:933" });
    expect(metrosIn("CA-YT", meta, sweCa)).toEqual([]);
  });

  it("offers each of the four border metro areas in both of its provinces", () => {
    const borders = { "cma:330": ["CA-NB", "CA-QC"], "cma:502": ["CA-ON", "CA-QC"], "cma:505": ["CA-ON", "CA-QC"], "cma:840": ["CA-AB", "CA-SK"] };
    for (const [id, provinces] of Object.entries(borders)) {
      const only = { ...sweCa, places: { [id]: [{ id: "amazon.com", name: "Amazon", n: 3 }] } };
      for (const province of provinces) expect(metrosIn(province, meta, only)).toEqual([{ id, partlyOutside: true }]);
    }
  });

  it("takes every metro area of a country, none of them partly outside", () => {
    expect(ids(metrosIn("CA", meta, sweCa)).slice(0, 3)).toEqual(["cma:933", "cma:462", "cma:535"]);
    const metros = metrosIn("US", meta, sweUs);
    expect(metros).toHaveLength(Object.keys(sweUs.places).filter((id) => id.startsWith("cbsa:")).length);
    expect(metros.every((m) => !("partlyOutside" in m))).toBe(true);
  });
});
