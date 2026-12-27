// The command line of the company lookup. It prints one JSON object, for a success and for an error.
// Other programs load this file and call `answer`: then nothing is printed.
// Node must be able to read this file before it can say that it is too old, so it uses no `?.`, no `??` and
// no top-level await, and it loads the other modules of the skill only after checking the version. The names of
// Node's own modules have no `node:` in front, because the first versions of Node 14 cannot import those.

import { realpathSync } from "fs";
import { fileURLToPath } from "url";

/** @typedef {import("./data.mjs").Fetch} Fetch */

const BASE_URL = "https://hjun-escape.github.io/job-hunt-hq/data/v1/";

const USAGE = [
  "lookup.mjs find <name or domain>",
  "lookup.mjs company <id> [<id>...] [--role <role>] [--place <place>]   (1 to 5 ids)",
  "lookup.mjs who --role <role> --place <place>",
  "lookup.mjs terms [<text>]",
].join("\n");

const FLAGS = { find: [], company: ["role", "place"], who: ["role", "place"], terms: [] };

const MAX_IDS = 5;
const MAX_PLACES = 5;
const MAX_ROWS = 20;
const MAX_MATCHES = 10;
const MAX_METROS = 5;
// Each of several ranked lists is cut to this, to keep the output short.
const MAX_PER_LIST = 15;

const PROFILE_LEFT_OUT =
  "The profile is left out when several companies are looked up. Look this company up alone for its interview " +
  "process, application rules and reapply waits.";

const NOT_SPONSOR =
  "This does not mean the company does not sponsor: it may file under another legal name, have too few filings, " +
  "or use a route the data does not cover. Many Canadian work permits need no LMIA.";

// An id comes from find, so a missing file says something about the saved copies and nothing about the company.
const NOT_CHECKED =
  "The data has no file for these ids, so they could not be checked. This does not mean the company does not " +
  "sponsor. If find gave an id, the saved copies are out of step, because they come from two weekly builds. " +
  "Try again after a day, when they are renewed. Otherwise get the id from find.";

const PAY_NOTE =
  "Pay is the rate offered on US filings, made yearly. When a filing offered a range, it is the lower end.";

const PROGRAM_COUNTRY = { lca: "US", perm: "US", lmia: "CA" };
const COUNTRY_PROGRAM = { US: "lca", CA: "lmia" };
const COUNTRY_NAME = { US: "the United States", CA: "Canada" };

const countryOf = (placeId) => (/^(US|cbsa)/.test(placeId) ? "US" : "CA");

/** A failure to report as JSON. Exit code 2 means the command was wrong, 1 that the lookup failed. */
class Failure extends Error {
  constructor(exitCode, error, message, details) {
    super(message);
    this.exitCode = exitCode;
    this.body = Object.assign({ error, message }, details);
  }
}

const usageError = (message) => new Failure(2, "usage", message, { usage: USAGE });

/** @param {unknown} command */
function checkCommand(command) {
  if (!command || typeof command !== "string") throw usageError("No command given.");
  if (!Object.prototype.hasOwnProperty.call(FLAGS, command)) throw usageError(`Unknown command: ${command}`);
}

/** The request on the command line, for `checkedRequest` to look at. @param {string[]} args */
function parse(args) {
  const command = args[0];
  checkCommand(command);
  const words = [];
  const flags = {};
  for (let i = 1; i < args.length; i++) {
    if (!args[i].startsWith("--")) {
      words.push(args[i]);
      continue;
    }
    const name = args[i].slice(2);
    const value = args[++i];
    if (!FLAGS[command].includes(name)) throw usageError(`${command} has no option --${name}.`);
    if (name in flags) throw usageError(`--${name} is given twice.`);
    if (!value || value.startsWith("--")) throw usageError(`--${name} needs a value.`);
    flags[name] = value;
  }
  return { command, words, role: flags.role, place: flags.place };
}

/** A copy of the request, if it is complete. Another program can hand in anything, so each kind is checked too. */
function checkedRequest(asked) {
  const { command, words: given, role, place } = Object(asked);
  checkCommand(command);
  // The copy fills the holes of a list, which `every` would skip.
  const words = Array.isArray(given) && [...given];
  if (!words || !words.every((word) => typeof word === "string")) throw usageError("The words must be a list of text.");
  for (const [name, value] of Object.entries({ role, place })) {
    if (value === undefined) continue;
    if (!FLAGS[command].includes(name)) throw usageError(`${command} has no option --${name}.`);
    if (!value || typeof value !== "string") throw usageError(`--${name} needs a value.`);
  }

  if (command === "find" && !words.join("").trim()) throw usageError("find needs a name or a domain.");
  if (command === "company" && (!words.length || words.length > MAX_IDS)) {
    throw usageError(`company needs 1 to ${MAX_IDS} ids.`);
  }
  if (command === "who") {
    if (words.length) throw usageError("who takes only --role and --place. Quote a value of several words.");
    if (!role || !place) throw usageError("who needs both --role and --place.");
  }
  return { command, words, role, place };
}

/** Notes which files a result was made from, and how old the oldest of them is. */
function provenance() {
  const sources = new Set();
  let savedAt = Infinity;
  let stale = false;
  return {
    add(file, urls) {
      for (const url of urls || [file.url]) sources.add(url);
      savedAt = Math.min(savedAt, file.savedAt);
      stale = stale || file.stale;
    },
    result: () => ({ sources: [...sources], savedAt: new Date(savedAt).toISOString(), stale }),
  };
}

/** The general caveat and those of the programs the result has figures or lists for. */
function caveatsFor(meta, programs) {
  const caveats = { general: meta.caveats.general };
  for (const program of ["lca", "perm", "lmia"]) {
    if (programs.includes(program)) caveats[program] = meta.caveats[program];
  }
  return caveats;
}

/** The one role the text means. */
function roleFor(lib, meta, text) {
  const matches = lib.resolveTerm(meta.roles, lib.ROLE_ALIASES, text);
  if (matches.length === 1) return matches[0];
  const near = matches.length ? Object.fromEntries(matches.map((t) => [t.id, t.label])) : meta.roles;
  throw new Failure(2, "unknown-role", `"${text}" does not name one role. Use one of the labels or ids.`, {
    closest: lib.closest(near, text),
    usage: USAGE,
  });
}

/** The places the text means: 1 to 5 of them. */
function placesFor(lib, meta, text) {
  const matches = lib.resolveTerm(meta.places, lib.PLACE_ALIASES, text);
  if (matches.length > 1 && lib.hasTwoMeanings(text)) {
    const labels = matches.map((t) => t.label).join(" or ");
    throw new Failure(2, "unknown-place", `"${text}" can mean ${labels}. Use the full name of the one meant.`, {
      closest: matches,
      usage: USAGE,
    });
  }
  if (matches.length && matches.length <= MAX_PLACES) return matches;
  const near = matches.length ? Object.fromEntries(matches.map((t) => [t.id, t.label])) : meta.places;
  const message = matches.length
    ? `"${text}" matches ${matches.length} places. Name one of them more fully.`
    : `"${text}" is not a place in the data.`;
  throw new Failure(2, "unknown-place", message, { closest: lib.closest(near, text), usage: USAGE });
}

async function find(context, { words }) {
  const { lib, meta, store, baseUrl, used } = context;
  const query = words.join(" ");
  const index = await readIndex(store);
  const found = lib.search(index.entries, query, Infinity);
  const matches = found.slice(0, MAX_MATCHES);
  // The files that hold the matches. The index is filed by the first letter of the main name.
  const shards = new Set(matches.map((m) => lib.normalize(m.name).charAt(0)).map((c) => (/[A-Z]/.test(c) ? c : "0")));
  used.add(
    index,
    [...shards].sort().map((shard) => `${baseUrl}index/${shard}.json`),
  );
  return {
    caveats: caveatsFor(meta, []),
    query,
    matches,
    ...(found.length > matches.length ? { moreMatches: found.length - matches.length } : {}),
    ...(matches.length
      ? {
          headlineNote:
            "headline adds US filings and Canadian positions of the latest complete years. It is for sorting only: " +
            "do not quote it.",
        }
      : { note: `No employer in the data matches this text. ${NOT_SPONSOR}` }),
  };
}

async function readIndex(store) {
  try {
    return await store.index();
  } catch (error) {
    // A missing index file is a failed lookup, never a company with no filings.
    if (error.name === "NotFound") throw new Failure(1, "unavailable", error.message);
    throw error;
  }
}

/** A file that may not exist, asked for by the caller: null when the site has no such file. */
async function optional(file) {
  try {
    return await file;
  } catch (error) {
    if (error.name === "NotFound") return null;
    throw error;
  }
}

/** Pay statistics with their count and unit named. */
function payOut({ n, p25, median, p75 }) {
  return { filings: n, p25, median, p75, unit: "USD per year" };
}

/** One row of a breakdown; `unit` is "filings" or "positions". */
function rowOut({ n, pay, ...row }, unit) {
  return { ...row, [unit]: n, ...(pay ? { pay: payOut(pay) } : {}) };
}

const atLeastOut = (unit) => (unit === "filings" ? "atLeastFilings" : "atLeastPositions");

function filteredOut(lib, meta, { atLeast, rows }, want, program, maxRows) {
  const unit = program === "lmia" ? "positions" : "filings";
  const covers = PROGRAM_COUNTRY[program];
  const shown = rows.slice(0, maxRows).map((row) => ({ ...rowOut(row, unit), ...lib.partialPlace(row.place) }));
  const notes = [];
  const placeTooLow = want.place && lib.countsTooLow(want.place.id, meta);
  if (want.place && countryOf(want.place.id) !== covers) {
    notes.push(
      `This program covers only ${COUNTRY_NAME[covers]}, so it cannot have rows for a place in ` +
        `${COUNTRY_NAME[countryOf(want.place.id)]}.`,
    );
  } else if (!rows.length) {
    notes.push(
      placeTooLow
        ? `No rows match. This does not mean zero. ${lib.TOO_LOW}`
        : "No rows match. Small counts are left out of the breakdown, so this does not mean zero.",
    );
  }
  if (shown.some((row) => lib.countsTooLow(row.place, meta))) notes.push(lib.TOO_LOW);
  if (shown.some((row) => row.leftoverOnly)) {
    notes.push(
      `Rows marked leftoverOnly hold ${lib.LEFT_OVER}. They are not totals for the state or province, ` +
        "and the data does not say where in it they are.",
    );
  }
  if (shown.some((row) => row.role === "all")) {
    notes.push('"Other roles" holds roles too small to list on their own.');
  }
  if (shown.some((row) => row.noRegionGiven)) {
    const region = covers === "US" ? "state" : "province";
    notes.push(
      `Rows marked noRegionGiven cover only ${unit} the source lists without a ${region}. ` +
        "They are not a total for the country.",
    );
  }
  if (rows.some((row) => row.partlyOutside)) {
    notes.push(
      "Rows marked partlyOutside are in a metro area that crosses the border of the place asked for. " +
        `They are not counted in ${atLeastOut(unit)}.`,
    );
  }
  return {
    ...(want.role ? { role: want.role } : {}),
    ...(want.place ? { place: want.place } : {}),
    ...(atLeast === undefined ? {} : { [atLeastOut(unit)]: atLeast }),
    rows: shown,
    moreRows: rows.length - shown.length,
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

/**
 * The latest complete year; `filtered` holds one result per place asked for. A year without figures has nothing
 * to filter, so `wanted` (whether a role or place was asked for) adds that to its note.
 */
function latestOut(lib, meta, latest, filtered, unit, wanted) {
  const { year, headline, tooFew, noBlock, pay, topRoles, topPlaces, positionsOnFilings } = latest;
  const unfiltered = wanted
    ? " The role or place filter could not be applied for this year. That is not the same as none found."
    : "";
  if (!Number.isFinite(year)) {
    return { noBlock, note: "The data has no complete year for this program yet. See partial and history." };
  }
  if (noBlock) {
    const note = "The data has nothing for this employer in this year. This does not mean there were none.";
    return { year, noBlock, note: note + unfiltered };
  }
  if (tooFew) {
    const what = unit === "filings" ? "filings" : "filings (approved LMIAs)";
    return { year, tooFew, note: `Fewer than 3 ${what} in this year.${unfiltered}` };
  }
  const top = (list) => list.map(({ atLeast, ...item }) => ({ ...item, [atLeastOut(unit)]: atLeast }));
  return {
    year,
    [unit]: headline,
    ...(positionsOnFilings ? { positionsOnFilings } : {}),
    ...(pay ? { pay: payOut(pay) } : {}),
    topRoles: top(topRoles),
    topPlaces: top(topPlaces),
    ...(topPlaces.some((place) => lib.countsTooLow(place.id, meta)) ? { note: lib.TOO_LOW } : {}),
    ...(filtered.length ? { filtered } : {}),
  };
}

const throughKey = (unit) => (unit === "filings" ? "throughFiscalMonth" : "throughQuarter");

/** A year in the history or the part year. */
function yearOut({ headline, through, ...year }, unit) {
  return {
    ...year,
    ...(headline === undefined ? {} : { [unit]: headline }),
    ...(through === undefined ? {} : { [throughKey(unit)]: through }),
  };
}

/** A trend compares the employer's own last two years, so a full one can end before the `latest` complete year. */
function trendOut(trend, unit, latest) {
  if (!trend) return trend;
  const { change, through, ...rest } = trend;
  const old = trend.period === "full" && trend.to < latest;
  return {
    ...rest,
    changePercent: Math.round(change * 1000) / 10,
    ...(through === undefined ? {} : { [throughKey(unit)]: through }),
    ...(old
      ? {
          note:
            `This trend ends in ${trend.to}. The data has nothing for this employer in ${latest}, ` +
            `so it does not show whether ${unit} are rising or falling now.`,
        }
      : {}),
  };
}

/**
 * One employer, summarised once for each place asked for, with every count named by its unit. `among` is how many
 * companies were asked for: with several, each gets fewer rows and no profile, because Claude Code shows only a
 * short preview of an output over about 30,000 characters.
 */
function companyOut(lib, meta, file, role, places, among) {
  const share = among * Math.max(1, places.length);
  const maxRows = among > 1 ? Math.max(1, Math.floor(MAX_ROWS / share)) : MAX_ROWS;
  const wants = places.length ? places.map((place) => ({ role, place })) : role ? [{ role }] : [];
  const summarize = (want) =>
    lib.summarize(file, meta, { role: want.role && want.role.id, place: want.place && want.place.id });
  const summaries = wants.map(summarize);
  // Everything but the filtered rows is the same whatever was asked for.
  const { programs, trends, caveats, profile, ...about } = summaries[0] || summarize({});

  const programsOut = {};
  const trendsOut = {};
  for (const [name, program] of Object.entries(programs)) {
    const unit = name === "lmia" ? "positions" : "filings";
    const filtered = summaries.flatMap((summary, i) => {
      const found = summary.programs[name].latestComplete.filtered;
      return found ? [filteredOut(lib, meta, found, wants[i], name, maxRows)] : [];
    });
    programsOut[name] = {
      latestComplete: latestOut(lib, meta, program.latestComplete, filtered, unit, wants.length > 0),
      ...(program.partial ? { partial: yearOut(program.partial, unit) } : {}),
      history: program.history.map((year) => yearOut(year, unit)),
    };
    const pair = trends[name];
    const latest = program.latestComplete.year;
    if (pair) trendsOut[name] = { full: trendOut(pair.full, unit, latest), ytd: trendOut(pair.ytd, unit, latest) };
  }

  return {
    ...about,
    ...(profile ? (among > 1 ? { profileNote: PROFILE_LEFT_OUT } : { profile }) : {}),
    programs: programsOut,
    trends: trendsOut,
    ...(Object.keys(programsOut).length ? {} : { note: `No filings were found for this employer. ${NOT_SPONSOR}` }),
  };
}

/** The file of one employer, or null when there is none. */
async function employerFile(store, id, path, used) {
  const file = await optional(store.get(path));
  if (!file) return null;
  // A profiled company has its own file; the others share a file keyed by id.
  const data = path.startsWith("companies/") ? file.data : file.data[id];
  if (!data) return null;
  used.add(file);
  return data;
}

async function company(context, { ids, role, place }) {
  const { lib, meta, store, used } = context;
  const wantedRole = role === undefined ? undefined : roleFor(lib, meta, role);
  const wantedPlaces = place === undefined ? [] : placesFor(lib, meta, place);

  const companies = [];
  const missing = [];
  const programs = [];
  for (const [id, path] of ids) {
    const file = await employerFile(store, id, path, used);
    if (!file) {
      missing.push(id);
      continue;
    }
    const summary = companyOut(lib, meta, file, wantedRole, wantedPlaces, ids.length);
    programs.push(...Object.keys(summary.programs));
    companies.push(summary);
  }
  if (!companies.length) throw new Failure(1, "not-found", NOT_CHECKED, { missing });
  const hasPay = companies.some((c) => Object.values(c.programs).some((program) => program.latestComplete.pay));
  return {
    caveats: caveatsFor(meta, programs),
    ...(hasPay ? { payNote: PAY_NOTE } : {}),
    companies,
    missing,
    ...(missing.length ? { missingNote: NOT_CHECKED } : {}),
  };
}

/** A heading for a list that holds only part of its place, whose name alone would read as the whole of it. */
function headingOf(lib, { id, label }, country) {
  const { leftoverOnly, noRegionGiven } = lib.partialPlace(id);
  if (leftoverOnly) {
    return `${label}: left over (outside the metro areas, not matched to one, or too small to list under one)`;
  }
  return noRegionGiven ? `${label}: no ${country === "US" ? "state" : "province"} given` : undefined;
}

/** The ranked list of one place, with its count named. A metro area listed for a region says which: `within`. */
function rankedOut(lib, meta, reverseFile, country, place, within) {
  const { employers, note, ...list } = lib.rank(reverseFile, meta, place.id);
  const unit = country === "US" ? "filings" : "positions";
  const heading = headingOf(lib, list.place, country);
  const notes = note ? [note] : [];
  if (place.partlyOutside) {
    notes.push(
      `This metro area crosses the border of ${within.label}. ` +
        `The figures are for the whole metro area, not for the part in ${within.label}.`,
    );
  }
  if (!employers.length) {
    notes.push("No employers are listed for this place. This does not mean that no one sponsors there.");
  }
  if (lib.countsTooLow(place.id, meta)) {
    notes.push(`${lib.TOO_LOW} Employers can be missing from this list or ranked too low.`);
  }
  return {
    ...(heading ? { heading } : {}),
    country,
    ...list,
    ...(within ? { within } : {}),
    ...(place.partlyOutside ? { partlyOutside: true } : {}),
    employers: employers.map(({ n, ...employer }) => ({ ...employer, [unit]: n })),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

/** A ranked list cut to its first employers, saying how many it left out. */
function shortened(list) {
  const more = list.employers.length - MAX_PER_LIST;
  return more > 0 ? { ...list, employers: list.employers.slice(0, MAX_PER_LIST), moreEmployers: more } : list;
}

/** Says which metro areas were left out: how many, and the names of the first few. */
function metrosNote(labels, regions) {
  const names = labels.slice(0, MAX_METROS);
  const rest = labels.length - names.length;
  return (
    `Only the largest metro areas are shown. Others in ${regions.join(" and ")} with a list for this role ` +
    `(${labels.length}): ${names.join("; ")}${rest ? `; and ${rest} more` : ""}.`
  );
}

async function who(context, { role, place }) {
  const { lib, meta, store, used } = context;
  const wantedRole = roleFor(lib, meta, role);
  const wantedPlaces = placesFor(lib, meta, place);
  const reverseFiles = new Map();
  for (const country of new Set(wantedPlaces.map((p) => countryOf(p.id)))) {
    const file = await optional(store.get(`reverse/${country.toLowerCase()}/${wantedRole.id}.json`));
    if (file) used.add(file);
    reverseFiles.set(country, file && file.data);
  }

  const lists = [];
  const notes = [];
  const listed = new Set();
  const left = new Map();
  const cutRegions = [];
  const add = (list) => {
    if (!listed.has(list.place.id)) lists.push(list);
    listed.add(list.place.id);
  };
  for (const wanted of wantedPlaces) {
    const country = countryOf(wanted.id);
    const reverseFile = reverseFiles.get(country);
    if (!reverseFile) {
      const note =
        `The dataset has no ranked list for ${wantedRole.label} in ${COUNTRY_NAME[country]}. ` +
        "This does not mean that no one sponsors the role there.";
      add({ country, place: wanted, employers: [], note });
      continue;
    }
    // The list of a state, province or country is only a part of it, so its metro areas are listed beside it.
    const metros = /^(cbsa|cma):/.test(wanted.id) ? [] : lib.metrosIn(wanted.id, meta, reverseFile);
    // An empty list under a country's name would read as the country's ranking.
    if (wanted.id === country && !reverseFile.places[country] && metros.length) {
      notes.push(
        `The data has no country-wide ranking for ${COUNTRY_NAME[country]}. ` +
          "The metro lists shown are only the largest areas, and they do not add up to the country.",
      );
    } else {
      add(rankedOut(lib, meta, reverseFile, country, wanted));
    }
    for (const metro of metros.slice(0, MAX_METROS)) add(rankedOut(lib, meta, reverseFile, country, metro, wanted));
    for (const { id } of metros.slice(MAX_METROS)) left.set(id, meta.places[id] || id);
    if (metros.length > MAX_METROS) cutRegions.push(COUNTRY_NAME[wanted.id] || wanted.label);
  }
  // Two regions can share a metro area, so one left out for the first may be shown for the second.
  for (const id of listed) left.delete(id);
  if (left.size) notes.push(metrosNote([...left.values()], cutRegions));
  return {
    caveats: caveatsFor(
      meta,
      [...reverseFiles.keys()].map((country) => COUNTRY_PROGRAM[country]),
    ),
    role: wantedRole,
    lists: lists.length > 1 ? lists.map(shortened) : lists,
    ...(left.size ? { moreMetroAreas: left.size } : {}),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

async function terms(context, { words }) {
  const { lib, meta } = context;
  const caveats = caveatsFor(meta, []);
  const text = words.join(" ");
  if (!text) {
    const places = Object.entries(meta.places).map(([id, label]) => ({ id, label }));
    const regions = places.filter((p) => !/^(cbsa|cma):/.test(p.id));
    return {
      caveats,
      roles: Object.entries(meta.roles).map(([id, label]) => ({ id, label })),
      regions,
      metroAreaCount: places.length - regions.length,
      note: "To find a metro area, run terms with its name.",
    };
  }
  const roles = lib.resolveTerm(meta.roles, lib.ROLE_ALIASES, text);
  const places = lib.resolveTerm(meta.places, lib.PLACE_ALIASES, text);
  if (roles.length || places.length) return { caveats, text, roles, places };
  const near = { roles: lib.closest(meta.roles, text), places: lib.closest(meta.places, text) };
  return { caveats, text, roles, places, closest: near };
}

const COMMANDS = { find, company, who, terms };

/**
 * One lookup without the command line. It prints nothing and leaves the exit code alone.
 * @param {{ command: "find" | "company" | "who" | "terms", words: string[], role?: string, place?: string }} asked
 * @param {{ baseUrl?: string, fetch?: Fetch, dir?: string, now?: () => number, signal?: AbortSignal }} [options]
 *   What is left out is the published data, the usual folder for copies, and Node's own fetch and clock. `signal` stops
 *   the lookup before its next file. A request under way is for `fetch` to stop.
 * @returns {Promise<any>} the object the command prints. It rejects as the command fails: see `failureOf`.
 */
export async function answer(asked, options = {}) {
  const request = checkedRequest(asked);
  const lib = await import("./lib.mjs");
  const data = await import("./data.mjs");

  // Ids are checked before anything is downloaded.
  if (request.command === "company") {
    request.ids = [...new Set(request.words)].map((id) => {
      try {
        return [id, data.pathFor(id)];
      } catch (error) {
        throw usageError(`${error.message}. Get ids from find.`);
      }
    });
  }

  let baseUrl = options.baseUrl || BASE_URL;
  if (!baseUrl.endsWith("/")) baseUrl += "/";
  const store = data.createStore({
    baseUrl,
    dir: options.dir || data.defaultDir(),
    fetch: options.fetch || fetch,
    now: options.now || Date.now,
    signal: options.signal,
  });
  const used = provenance();

  const metaFile = await optional(store.meta());
  if (!metaFile) throw new Failure(1, "unavailable", `The site has no ${baseUrl}meta.json.`);
  const meta = metaFile.data;
  if (meta.schemaVersion !== 1) {
    throw new Failure(1, "update-plugin", "The data format has changed. Update the job-hunt-hq plugin.");
  }
  used.add(metaFile);

  const result = await COMMANDS[request.command]({ lib, meta, store, baseUrl, used }, request);
  return { command: request.command, builtAt: meta.builtAt, years: meta.years, ...result, ...used.result() };
}

/**
 * What the command does with an error: the exit code it sets and the object it prints.
 * @param {any} error what `answer` rejected with
 * @returns {{ exitCode: 1 | 2, body: { error: string, message: string, [detail: string]: any } }}
 */
export function failureOf(error) {
  if (error instanceof Failure) return { exitCode: error.exitCode, body: error.body };
  const name = error.name === "Unavailable" ? "unavailable" : "unexpected";
  return { exitCode: 1, body: { error: name, message: error.message } };
}

async function run(args) {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 18) {
    throw new Failure(1, "node-version", `This needs Node 18 or later. This is Node ${process.versions.node}.`);
  }
  return answer(parse(args), { baseUrl: process.env.JHH_DATA_URL });
}

const print = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

/** Whether this file is the program that was started, also through a link, or only loaded by another program. */
function isStarted() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    // Node was started without a file, or the first argument is no file.
    return false;
  }
}

if (isStarted()) {
  run(process.argv.slice(2)).then(print, (error) => {
    const { exitCode, body } = failureOf(error);
    // process.exitCode rather than process.exit(), so that piped output is never cut short.
    process.exitCode = exitCode;
    print(body);
  });
}
