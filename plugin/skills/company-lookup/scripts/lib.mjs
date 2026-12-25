// Search and summaries over the published dataset. Pure functions: no files, no network, no printing.
// The types are comments only; the plugin ships without the pipeline they point to.

/** @typedef {import("../../../../pipeline/schema/published").IndexEntry} IndexEntry */
/** @typedef {import("../../../../pipeline/schema/published").Meta} Meta */
/** @typedef {import("../../../../pipeline/schema/published").CompanyFile} CompanyFile */
/** @typedef {import("../../../../pipeline/schema/published").EmployerFile} EmployerFile */
/** @typedef {import("../../../../pipeline/schema/published").ReverseFile} ReverseFile */
/** @typedef {import("../../../../pipeline/schema/published").YearBlockUs} YearBlockUs */
/** @typedef {import("../../../../pipeline/schema/published").YearBlockCa} YearBlockCa */
/** @typedef {import("../../../../pipeline/schema/published").UsCell} UsCell */
/** @typedef {import("../../../../pipeline/schema/published").CaCell} CaCell */
/** @typedef {import("../../../../pipeline/schema/published").PayStats} PayStats */

/** @typedef {"lca" | "perm" | "lmia"} Program */
/** @typedef {{ id: string, label: string }} Term */

// A copy of normalizeName and its word list in pipeline/normalize/names.ts; a test keeps the two in step.
const CORPORATE_TOKENS = new Set([
  "INC", "INCORPORATED", "LLC", "LTD", "LIMITED", "LTEE", "CORP", "CORPORATION",
  "CO", "COMPANY", "LP", "LLP", "PLLC", "PC", "PA", "GMBH", "SA", "ULC",
  "NA", "PBC", "FSB", "PLC", "NV", "BV", "AG", "SE", "SPA", "SAS", "SARL", "KK", "PTY", "PTE",
  "AB", "OY", "SRL", "LTDA", "LLLP", "LC",
]);

/** @param {string} raw */
export function normalize(raw) {
  const text = raw
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/&/g, " AND ")
    .replace(/[.,'"]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ");
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens[0] === "THE" && tokens.length > 1) tokens.shift();
  while (tokens.length > 1) {
    const n = tokens.length;
    if (n > 3 && tokens[n - 3] === "L" && tokens[n - 2] === "L" && tokens[n - 1] === "C") {
      tokens.length = n - 3;
    } else if (n > 2 && tokens[n - 2] === "N" && tokens[n - 1] === "A") {
      tokens.length = n - 2;
    } else if (CORPORATE_TOKENS.has(tokens[n - 1])) {
      tokens.pop();
    } else {
      break;
    }
  }
  return tokens.join(" ");
}

// The kinds of match, best first. The second "prefix" is for names whose words are only split differently.
const MATCHES = /** @type {const} */ (["domain", "exact", "prefix", "prefix", "contains"]);

/** The host of a text that looks like a web address, else null. @param {string} text */
function domainOf(text) {
  const host = text.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0].replace(/^www\./, "");
  return /^[^\s.]+(\.[^\s.]+)+$/.test(host) ? host : null;
}

/**
 * Whether the first words of a known name, written as one, are this text: "WAL MART ASSOCIATES" for "WALMART".
 * Joined initials are often someone else's name ("H P WU DESIGN" for "HP"), so without a word of 3 letters they
 * must be the whole name. The AND of an ampersand is no such word: "R AND A FARMS" is not "RANDA".
 * @param {string} known a normalized name
 * @param {string} joined a normalized query without its spaces
 */
function startsJoined(known, joined) {
  const words = known.split(" ");
  let text = "";
  let hasWord = false;
  for (const [i, word] of words.entries()) {
    text += word;
    hasWord ||= word.length > 2 && word !== "AND";
    if (text.length >= joined.length) {
      return text === joined && (hasWord || (i === words.length - 1 && !words.includes("AND")));
    }
  }
  return false;
}

/**
 * Index entries matching a name or domain: best kind of match first, then the larger headline.
 * @param {IndexEntry[]} entries
 * @param {string} query
 */
export function search(entries, query, limit = 10) {
  const wanted = normalize(query);
  if (!wanted) return [];
  const joined = wanted.replaceAll(" ", "");
  const domain = domainOf(query);
  const found = [];
  for (const entry of entries) {
    let tier = MATCHES.length;
    if (domain && (entry.id === domain || entry.p === domain)) tier = 0;
    else {
      for (const name of [entry.name, ...(entry.also ?? [])]) {
        const known = normalize(name);
        if (known === wanted) tier = Math.min(tier, 1);
        else if (known.startsWith(`${wanted} `)) tier = Math.min(tier, 2);
        else if (startsJoined(known, joined)) tier = Math.min(tier, 3);
        else if (known.includes(wanted)) tier = Math.min(tier, 4);
      }
      // "Walmart Canada", with no headline, does not go before WAL-MART ASSOCIATES.
      if (tier === 2 && entry.h === 0) tier = 3;
    }
    if (tier < MATCHES.length) found.push({ entry, tier });
  }
  found.sort((a, b) => a.tier - b.tier || b.entry.h - a.entry.h);
  return found.slice(0, limit).map(({ entry, tier }) => ({
    id: entry.id,
    name: entry.name,
    also: entry.also ?? [],
    countries: entry.c,
    headline: entry.h,
    match: MATCHES[tier],
  }));
}

/** Everyday words for role ids. @type {Record<string, string[]>} */
export const ROLE_ALIASES = {
  ...Object.fromEntries(
    ["swe", "sde", "software developer", "developer", "backend", "back end", "fullstack", "full stack"]
      .map((word) => [word, ["software-engineer"]]),
  ),
  frontend: ["frontend-engineer"],
  "front end": ["frontend-engineer"],
  devops: ["devops-sre"],
  sre: ["devops-sre"],
  ml: ["ml-engineer"],
  "ai engineer": ["ml-engineer"],
  ios: ["mobile-engineer"],
  android: ["mobile-engineer"],
  qa: ["qa-engineer"],
  pm: ["product-manager"],
  tpm: ["program-manager"],
};

/** Codes that mean either of two places, so the person has to say which. @type {Record<string, string[]>} */
const TWO_MEANINGS = {
  ca: ["CA", "US-CA"],
  la: ["cbsa:31080", "US-LA"],
};

/** @param {string} text */
export const hasTwoMeanings = (text) => Object.hasOwn(TWO_MEANINGS, text.trim().toLowerCase());

/** Everyday words for place ids. @type {Record<string, string[]>} */
export const PLACE_ALIASES = {
  ...TWO_MEANINGS,
  "bay area": ["cbsa:41860", "cbsa:41940"],
  "sf bay area": ["cbsa:41860", "cbsa:41940"],
  "silicon valley": ["cbsa:41860", "cbsa:41940"],
  sf: ["cbsa:41860"],
  nyc: ["cbsa:35620"],
  "new york city": ["cbsa:35620"],
  dc: ["cbsa:47900"],
  "washington dc": ["cbsa:47900"],
  gta: ["cma:535"],
  usa: ["US"],
  america: ["US"],
};

/** @param {string} text */
const fold = (text) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The known ids a role or place word can mean: an alias, else the id, label or state or province code itself, else
 * every label holding a word that starts with it.
 * @param {Record<string, string>} labels
 * @param {Record<string, string[]>} aliases
 * @param {string} text
 * @returns {Term[]}
 */
export function resolveTerm(labels, aliases, text) {
  const wanted = fold(text);
  if (!wanted) return [];
  const term = (/** @type {string} */ id) => ({ id, label: labels[id] });
  const aliased = ((Object.hasOwn(aliases, wanted) && aliases[wanted]) || []).filter((id) => Object.hasOwn(labels, id));
  if (aliased.length) return aliased.map(term);
  const ids = Object.keys(labels);
  const codeOf = (/** @type {string} */ id) => (REGION_ID.test(id) ? fold(id.slice(3)) : "");
  const same = ids.filter((id) => [fold(id), fold(labels[id]), codeOf(id)].includes(wanted));
  if (same.length) return same.map(term);
  return ids.filter((id) => ` ${fold(labels[id])}`.includes(` ${wanted}`)).map(term);
}

/** How often each pair of neighbouring letters appears. @param {string} text */
function letterPairs(text) {
  /** @type {Map<string, number>} */
  const pairs = new Map();
  for (let i = 0; i < text.length - 1; i++) {
    const pair = text.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  return pairs;
}

/** From 0 (no letter pair in common) to 1 (the same pairs). @param {string} a @param {string} b */
function similarity(a, b) {
  const other = letterPairs(b);
  let shared = 0;
  for (const [pair, count] of letterPairs(a)) shared += Math.min(count, other.get(pair) ?? 0);
  return (2 * shared) / Math.max(1, a.length + b.length - 2);
}

// Below this, a label shares too little with the text to be worth offering.
const CLOSE_ENOUGH = 0.4;

/**
 * The labels spelt most like a text that may have a typo, best first.
 * @param {Record<string, string>} labels
 * @param {string} text
 * @returns {Term[]}
 */
export function closest(labels, text, n = 5) {
  const wanted = fold(text);
  if (!wanted) return [];
  const size = wanted.split(" ").length;
  const scored = Object.entries(labels).map(([id, label]) => {
    const words = fold(label).split(" ");
    // The whole label, and each run of as many words as the text has.
    const parts = [words.join(" "), ...words.map((_, i) => words.slice(i, i + size).join(" "))];
    return { id, label, score: Math.max(...parts.map((part) => similarity(wanted, part))) };
  });
  return scored
    .filter((term) => term.score >= CLOSE_ENOUGH)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(({ id, label }) => ({ id, label }));
}

// Census agglomerations and metro areas on a provincial border: their code gives only one of the two provinces.
/** @type {Record<string, string[]>} */
const BORDER_CMAS = {
  "cma:330": ["CA-NB", "CA-QC"], // Campbellton
  "cma:502": ["CA-ON", "CA-QC"], // Hawkesbury
  "cma:505": ["CA-ON", "CA-QC"], // Ottawa-Gatineau
  "cma:840": ["CA-AB", "CA-SK"], // Lloydminster
};
const PROVINCE_BY_DIGIT = ["NL", "PE", "NS", "NB", "QC", "ON", "MB", "SK", "AB", "BC"];
const REGION_ID = /^(US|CA)(-[A-Z]{2})?$/;

/**
 * The states or provinces a metro area belongs to, as region ids.
 * @param {string} id
 * @param {string} label
 */
function regionsOfMetro(id, label) {
  if (id.startsWith("cma:")) return BORDER_CMAS[id] ?? [`CA-${PROVINCE_BY_DIGIT[Number(id[4])]}`];
  const states = /, ([A-Z]{2}(?:-[A-Z]{2})*)$/.exec(label)?.[1].split("-") ?? [];
  return states.map((state) => `US-${state}`);
}

/**
 * Where a breakdown row's place lies against the place asked for: inside it, partly inside, or not at all.
 * @param {string} place
 * @param {string} wanted
 * @param {Meta} meta
 * @returns {"inside" | "partly" | null}
 */
function within(place, wanted, meta) {
  if (place === wanted) return "inside";
  if (!REGION_ID.test(wanted)) return null;
  const country = place.startsWith("cbsa:") ? "US" : place.startsWith("cma:") ? "CA" : place.slice(0, 2);
  if (wanted === country) return "inside";
  if (!/^(cbsa|cma):/.test(place)) return null;
  const regions = regionsOfMetro(place, meta.places[place] ?? "");
  if (!regions.includes(wanted)) return null;
  return regions.length > 1 ? "partly" : "inside";
}

/**
 * How figures filed under a region id cover only part of it. A state or province row holds what is left over:
 * worksites in no metro area or not matched to one, plus counts under 3 that rollUp (pipeline/aggregate/cells.ts)
 * moved up from a metro area. A country row holds only what the source gives no state or province for.
 * @param {string} id a place id
 * @returns {{ leftoverOnly?: true, noRegionGiven?: true }}
 */
export function partialPlace(id) {
  if (!REGION_ID.test(id)) return {};
  return id.includes("-") ? { leftoverOnly: true } : { noRegionGiven: true };
}

/** What to say with the figures of the places that `countsTooLow` is true for. */
export const TOO_LOW =
  "Figures for metro areas in Connecticut are too low, because many filings there could be placed only at state " +
  "level. They cannot be compared between years.";

/**
 * Whether a place is a metro area in Connecticut. A worksite there is matched to one only when the source names its
 * planning region: LCA files mostly do from the second quarter of fiscal 2026, PERM files rarely.
 * @param {string} id a place id
 * @param {Meta} meta
 */
export const countsTooLow = (id, meta) =>
  id.startsWith("cbsa:") && regionsOfMetro(id, meta.places[id] ?? "").includes("US-CT");

/** The headline figure of a row or total: filings in the US, approved positions in Canada. @param {UsCell | CaCell} c */
const countOf = (c) => ("filings" in c ? c.filings : c.positions);

/**
 * The largest sums of rows by role or by place.
 * @param {(UsCell | CaCell)[]} cells
 * @param {"role" | "place"} key
 * @param {Record<string, string>} labels
 */
function top(cells, key, labels) {
  /** @type {Map<string, number>} */
  const sums = new Map();
  for (const c of cells) {
    // Rows under "all" are the roles left over, not a role.
    if (key === "role" && c.role === "all") continue;
    sums.set(c[key], (sums.get(c[key]) ?? 0) + countOf(c));
  }
  return [...sums]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, atLeast]) => ({
      id,
      label: labels[id] ?? id,
      atLeast,
      ...(key === "place" ? partialPlace(id) : {}),
    }));
}

/**
 * The rows for a role, a place or both. `atLeast` adds the rows wholly inside the place: up to 2 filings are
 * left out of a breakdown, and a metro area that crosses a border is shown but not counted.
 * @param {(UsCell | CaCell)[]} cells
 * @param {{ role?: string, place?: string }} want
 * @param {Meta} meta
 */
function filterRows(cells, { role, place }, meta) {
  const rows = [];
  let atLeast = 0;
  for (const c of cells) {
    if (role && c.role !== role) continue;
    const where = place ? within(c.place, place, meta) : "inside";
    if (!where) continue;
    if (where === "inside") atLeast += countOf(c);
    rows.push({
      role: c.role,
      roleLabel: c.role === "all" ? "Other roles" : (meta.roles[c.role] ?? c.role),
      place: c.place,
      placeLabel: meta.places[c.place] ?? c.place,
      n: countOf(c),
      ...("pay" in c && c.pay ? { pay: c.pay } : {}),
      ...(where === "partly" ? { partlyOutside: true } : {}),
    });
  }
  rows.sort((a, b) => b.n - a.n);
  // No figure rather than 0: a row too small to publish is not the same as no filings.
  return atLeast ? { atLeast, rows } : { rows };
}

/** Worker positions listed on US filings. These are not people hired. @param {UsCell} total */
function positionsOf({ workers, newHires, changeEmployer, continuing }) {
  if (workers === undefined) return undefined;
  return {
    workers,
    ...(newHires === undefined ? {} : { newHires }),
    ...(changeEmployer === undefined ? {} : { changeEmployer }),
    ...(continuing === undefined ? {} : { continuing }),
  };
}

/**
 * @typedef {object} LatestYear
 * @property {number} year
 * @property {number} [headline]
 * @property {true} [tooFew] fewer than 3 filings
 * @property {true} [noBlock] the dataset has nothing for this employer in that year
 * @property {ReturnType<typeof positionsOf>} [positionsOnFilings]
 * @property {PayStats} [pay]
 * @property {ReturnType<typeof top>} topRoles
 * @property {ReturnType<typeof top>} topPlaces
 * @property {ReturnType<typeof filterRows>} [filtered]
 */

/**
 * @param {YearBlockUs | YearBlockCa | undefined} block
 * @param {number} year
 * @param {{ role?: string, place?: string }} want
 * @param {Meta} meta
 * @returns {LatestYear}
 */
function latestYear(block, year, want, meta) {
  if (!block) return { year, noBlock: true, topRoles: [], topPlaces: [] };
  if ("tooFew" in block) return { year, tooFew: true, topRoles: [], topPlaces: [] };
  const total = block.total;
  const positions = "filings" in total ? positionsOf(total) : undefined;
  return {
    year,
    headline: countOf(total),
    ...(positions ? { positionsOnFilings: positions } : {}),
    ...("pay" in total && total.pay ? { pay: total.pay } : {}),
    topRoles: top(block.cells, "role", meta.roles),
    topPlaces: top(block.cells, "place", meta.places),
    ...(want.role || want.place ? { filtered: filterRows(block.cells, want, meta) } : {}),
  };
}

/**
 * @param {(YearBlockUs | YearBlockCa)[]} blocks
 * @param {Meta["years"][Program]} years
 * @param {{ role?: string, place?: string }} want
 * @param {Meta} meta
 */
function program(blocks, years, want, meta) {
  const latest = Math.max(...years.complete);
  const part = blocks.find((b) => b.year === years.partial?.year);
  return {
    latestComplete: latestYear(blocks.find((b) => b.year === latest), latest, want, meta),
    ...(part
      ? {
          partial: {
            year: part.year,
            ...("tooFew" in part ? { tooFew: true } : { headline: countOf(part.total) }),
            through: part.through,
          },
        }
      : {}),
    history: blocks.map((b) => ({
      year: b.year,
      ...("tooFew" in b ? { tooFew: true } : { headline: countOf(b.total) }),
      ...(b.partial ? { partial: true } : {}),
    })),
  };
}

/**
 * One employer, from a company file (profiled) or an entry of an employer file.
 * @param {CompanyFile | EmployerFile} file
 * @param {Meta} meta
 * @param {{ role?: string, place?: string }} want role and place ids
 */
export function summarize(file, meta, want) {
  /** @type {Partial<Record<Program, ReturnType<typeof program>>>} */
  const programs = {};
  /** @type {{ general: string, lca?: string, perm?: string, lmia?: string }} */
  const caveats = { general: meta.caveats.general };
  for (const p of /** @type {const} */ (["lca", "perm", "lmia"])) {
    const blocks = file.sponsorship[p];
    if (!blocks) continue;
    programs[p] = program(blocks, meta.years[p], want, meta);
    caveats[p] = meta.caveats[p];
  }
  const shared = { programs, trends: file.sponsorship.trends, caveats };
  if ("profile" in file) {
    // The entities list is how filings are matched to the company, not something to tell an applicant.
    const { entities, ...profile } = file.profile;
    return { id: profile.id, name: profile.name, legalNames: file.legalNames, profile, ...shared };
  }
  // Not legal names: trade names and typing errors are among them.
  const namesOnFilings = [file.name, ...(file.also ?? [])];
  return { id: file.id, name: file.name, namesOnFilings, profile: undefined, ...shared };
}

/** What a state or province entry holds, in words. */
export const LEFT_OVER =
  "what is left over: worksites outside the metro areas or not matched to one, plus counts too small to list " +
  "under their own metro area";

/**
 * @param {"US" | "CA"} country
 * @param {string} regionId
 * @param {string} label
 */
function partialNote(country, regionId, label) {
  if (partialPlace(regionId).leftoverOnly) {
    return (
      `This covers only ${LEFT_OVER}. It is not a total for ${label}, ` +
      `and the data does not say where in ${label} they are.`
    );
  }
  const only =
    country === "US" ? "filings the source lists without a state" : "positions the source lists without a province";
  return `This covers only ${only}. It is not a total for ${label}.`;
}

/**
 * The published ranking of employers for one role in one place.
 * @param {ReverseFile} reverseFile
 * @param {Meta} meta
 * @param {string} placeId
 */
export function rank(reverseFile, meta, placeId) {
  const employers = reverseFile.places[placeId] ?? [];
  const label = meta.places[placeId] ?? placeId;
  return {
    year: reverseFile.year,
    place: { id: placeId, label },
    // The files stop at 50 employers a place.
    capped: employers.length >= 50,
    employers,
    ...(REGION_ID.test(placeId) ? { note: partialNote(reverseFile.country, placeId, label) } : {}),
  };
}

/**
 * The metro areas of a region that the ranking has entries for, the largest listed numbers first. One that
 * crosses the region's border is marked, because its ranking is for the whole metro area.
 * @param {string} regionId a state, province or country id
 * @param {Meta} meta
 * @param {ReverseFile} reverseFile
 * @returns {{ id: string, partlyOutside?: true }[]}
 */
export function metrosIn(regionId, meta, reverseFile) {
  const listed = (/** @type {string} */ id) => reverseFile.places[id].reduce((sum, e) => sum + e.n, 0);
  return Object.keys(reverseFile.places)
    .filter((id) => /^(cbsa|cma):/.test(id) && listed(id) > 0 && within(id, regionId, meta) !== null)
    .sort((a, b) => listed(b) - listed(a))
    .map((id) => (within(id, regionId, meta) === "partly" ? { id, partlyOutside: true } : { id }));
}
