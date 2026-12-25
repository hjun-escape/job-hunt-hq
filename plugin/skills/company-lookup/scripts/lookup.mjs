// The command line of the company lookup. It prints one JSON object, for a success and for an error.
// Node must be able to read this file before it can say that it is too old, so it uses no `?.`, no `??` and
// no top-level await, and it loads the other modules only after checking the version.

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
// Each of several ranked lists is cut to this, to keep the output short.
const MAX_PER_LIST = 15;

const NOT_SPONSOR =
  "This does not mean the company does not sponsor: it may file under another legal name, have too few filings, " +
  "or use a route the data does not cover. Many Canadian work permits need no LMIA.";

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

/** @param {string[]} args */
function parse(args) {
  const command = args[0];
  if (!Object.prototype.hasOwnProperty.call(FLAGS, command)) {
    throw usageError(command ? `Unknown command: ${command}` : "No command given.");
  }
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

  if (command === "find" && !words.length) throw usageError("find needs a name or a domain.");
  if (command === "company" && (!words.length || words.length > MAX_IDS)) {
    throw usageError(`company needs 1 to ${MAX_IDS} ids.`);
  }
  if (command === "who") {
    if (words.length) throw usageError("who takes only --role and --place. Quote a value of several words.");
    if (!flags.role || !flags.place) throw usageError("who needs both --role and --place.");
  }
  return { command, words, role: flags.role, place: flags.place };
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
  const matches = lib.search(index.entries, query);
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
    ...(matches.length
      ? {
          headlineNote:
            "headline adds US filings and Canadian positions of the latest complete years. It is for sorting only: " +
            "do not quote it.",
        }
      : { note: `No filings were found under this name. ${NOT_SPONSOR}` }),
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

/** A file that may not exist: null when the site has no such file. */
async function optional(store, path) {
  try {
    return await store.get(path);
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

function filteredOut(lib, { atLeast, rows }, want, program) {
  const unit = program === "lmia" ? "positions" : "filings";
  const covers = PROGRAM_COUNTRY[program];
  const shown = rows.slice(0, MAX_ROWS).map((row) => ({ ...rowOut(row, unit), ...lib.partialPlace(row.place) }));
  const notes = [];
  if (want.place && countryOf(want.place.id) !== covers) {
    notes.push(
      `This program covers only ${COUNTRY_NAME[covers]}, so it cannot have rows for a place in ` +
        `${COUNTRY_NAME[countryOf(want.place.id)]}.`,
    );
  } else if (!rows.length) {
    notes.push("No rows match. Small counts are left out of the breakdown, so this does not mean zero.");
  }
  if (shown.some((row) => row.outsideListedAreas)) {
    notes.push(
      "Rows marked outsideListedAreas cover only worksites outside the listed metro areas. " +
        "They are not totals for the state or province.",
    );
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
    moreRows: Math.max(0, rows.length - MAX_ROWS),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

/** The latest complete year; `filtered` holds one result per place asked for. */
function latestOut({ year, headline, tooFew, noBlock, pay, topRoles, topPlaces, ...rest }, filtered, unit) {
  if (noBlock) {
    const note = "The data has nothing for this employer in this year. This does not mean there were none.";
    return { year, noBlock, note };
  }
  if (tooFew) {
    const what = unit === "filings" ? "filings" : "filings (approved LMIAs)";
    return { year, tooFew, note: `Fewer than 3 ${what} in this year.` };
  }
  const top = (list) => list.map(({ atLeast, ...item }) => ({ ...item, [atLeastOut(unit)]: atLeast }));
  return {
    year,
    [unit]: headline,
    ...(rest.positionsOnFilings ? { positionsOnFilings: rest.positionsOnFilings } : {}),
    ...(pay ? { pay: payOut(pay) } : {}),
    topRoles: top(topRoles),
    topPlaces: top(topPlaces),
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

function trendOut(trend, unit) {
  if (!trend) return trend;
  const { change, through, ...rest } = trend;
  return {
    ...rest,
    changePercent: Math.round(change * 1000) / 10,
    ...(through === undefined ? {} : { [throughKey(unit)]: through }),
  };
}

/** One employer, summarised once for each place asked for, with every count named by its unit. */
function companyOut(lib, meta, file, role, places) {
  const wants = places.length ? places.map((place) => ({ role, place })) : role ? [{ role }] : [];
  const summarize = (want) =>
    lib.summarize(file, meta, { role: want.role && want.role.id, place: want.place && want.place.id });
  const summaries = wants.map(summarize);
  // Everything but the filtered rows is the same whatever was asked for.
  const { programs, trends, caveats, ...about } = summaries[0] || summarize({});

  const programsOut = {};
  const trendsOut = {};
  for (const [name, program] of Object.entries(programs)) {
    const unit = name === "lmia" ? "positions" : "filings";
    const filtered = summaries.flatMap((summary, i) => {
      const found = summary.programs[name].latestComplete.filtered;
      return found ? [filteredOut(lib, found, wants[i], name)] : [];
    });
    programsOut[name] = {
      latestComplete: latestOut(program.latestComplete, filtered, unit),
      ...(program.partial ? { partial: yearOut(program.partial, unit) } : {}),
      history: program.history.map((year) => yearOut(year, unit)),
    };
    const pair = trends[name];
    if (pair) trendsOut[name] = { full: trendOut(pair.full, unit), ytd: trendOut(pair.ytd, unit) };
  }

  return {
    ...about,
    programs: programsOut,
    trends: trendsOut,
    ...(Object.keys(programsOut).length ? {} : { note: `No filings were found for this employer. ${NOT_SPONSOR}` }),
  };
}

/** The file of one employer, or null when there is none. */
async function employerFile(store, id, path, used) {
  const file = await optional(store, path);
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
    const summary = companyOut(lib, meta, file, wantedRole, wantedPlaces);
    programs.push(...Object.keys(summary.programs));
    companies.push(summary);
  }
  const missingNote = `The data has no file for these ids. ${NOT_SPONSOR}`;
  if (!companies.length) throw new Failure(1, "not-found", missingNote, { missing });
  return {
    caveats: caveatsFor(meta, programs),
    companies,
    missing,
    ...(missing.length ? { missingNote } : {}),
  };
}

/** The ranked list of one place, with its count named. */
function rankedOut(lib, meta, reverseFile, country, place, within) {
  const { employers, note, ...list } = lib.rank(reverseFile, meta, place.id);
  const unit = country === "US" ? "filings" : "positions";
  const notes = note ? [note] : [];
  if (!employers.length) {
    notes.push("No employers are listed for this place. This does not mean that no one sponsors there.");
  }
  return {
    country,
    ...list,
    ...(within ? { within } : {}),
    employers: employers.map(({ n, ...employer }) => ({ ...employer, [unit]: n })),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

/** A ranked list cut to its first employers, saying how many it left out. */
function shortened(list) {
  const more = list.employers.length - MAX_PER_LIST;
  return more > 0 ? { ...list, employers: list.employers.slice(0, MAX_PER_LIST), moreEmployers: more } : list;
}

async function who(context, { role, place }) {
  const { lib, meta, store, used } = context;
  const wantedRole = roleFor(lib, meta, role);
  const wantedPlaces = placesFor(lib, meta, place);
  const reverseFiles = new Map();
  for (const country of new Set(wantedPlaces.map((p) => countryOf(p.id)))) {
    const file = await optional(store, `reverse/${country.toLowerCase()}/${wantedRole.id}.json`);
    if (file) used.add(file);
    reverseFiles.set(country, file && file.data);
  }

  const lists = [];
  const notes = [];
  const listed = new Set();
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
    // A state, province or country holds only leftovers, so its metro areas are listed beside it.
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
    for (const id of metros) add(rankedOut(lib, meta, reverseFile, country, { id }, wanted));
  }
  return {
    caveats: caveatsFor(
      meta,
      [...reverseFiles.keys()].map((country) => COUNTRY_PROGRAM[country]),
    ),
    role: wantedRole,
    lists: lists.length > 1 ? lists.map(shortened) : lists,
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

async function run(args) {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 18) {
    throw new Failure(1, "node-version", `This needs Node 18 or later. This is Node ${process.versions.node}.`);
  }
  const request = parse(args);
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

  let baseUrl = process.env.JHH_DATA_URL || BASE_URL;
  if (!baseUrl.endsWith("/")) baseUrl += "/";
  const store = data.createStore({ baseUrl, dir: data.defaultDir(), fetch, now: Date.now });
  const used = provenance();

  const metaFile = await optional(store, "meta.json");
  if (!metaFile) throw new Failure(1, "unavailable", `The site has no ${baseUrl}meta.json.`);
  const meta = metaFile.data;
  if (meta.schemaVersion !== 1) {
    throw new Failure(1, "update-plugin", "The data format has changed. Update the job-hunt-hq plugin.");
  }
  used.add(metaFile);

  const result = await COMMANDS[request.command]({ lib, meta, store, baseUrl, used }, request);
  return { command: request.command, builtAt: meta.builtAt, years: meta.years, ...result, ...used.result() };
}

const print = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

run(process.argv.slice(2)).then(print, (error) => {
  // process.exitCode rather than process.exit(), so that piped output is never cut short.
  if (error instanceof Failure) {
    process.exitCode = error.exitCode;
    print(error.body);
  } else {
    process.exitCode = 1;
    print({ error: error.name === "Unavailable" ? "unavailable" : "unexpected", message: error.message });
  }
});
