// @ts-check
// One post or one list as a job board gives it, turned into plain fields.
// The answer is written by strangers. A person reads it, Claude may read it, and the page fills a form with it.
// So a field of the wrong kind counts as missing, and nothing goes over the same text again and again: a post made
// of a million < must not keep the helper busy.

import { isId } from "./boards.mjs";
import { visibleText } from "./visible.mjs";

/** @import { Site } from "./boards.mjs" */
/**
 * `board` is the name in the link, not the company's. `closesAt` keeps the board's own offset. `textCut` says that the
 * post goes on.
 * `countries` has one entry for each of the `places`: what the board itself says of its country, in the board's own
 * words, a name or a code, and null when it says nothing. Nobody has judged it: the place may say something else.
 * `placesCut` says that `places` is not all: one was cut, or others are left out. Then the page asks for the country,
 * also when those that are here name only one.
 * @typedef {{ title: string, company?: string, board: string, places: string[], countries: (string | null)[],
 *             placesCut?: true, closesAt?: string, text: string, textCut?: true }} Post
 */
/**
 * One job of a list, without its text. `places`, `countries` and `placesCut` are those of its Post. `postedAt` is when
 * it came out, with the board's own offset. `ownPage` is its address on the company's own site, which only Greenhouse
 * gives.
 * @typedef {{ id: string, title: string, places: string[], countries: (string | null)[], placesCut?: true,
 *             postedAt?: string, closesAt?: string, ownPage?: string }} ListedJob
 */
/** `text` is made only for a post. It is most of what a board sends. */
/** @typedef {{ title: unknown, company?: unknown, closesAt?: unknown, page?: unknown, text: () => string }} Fields */
/** One place as a board gives it, each text as one line that nobody has cut. @typedef {{ name: string, country: string }} Place */
/**
 * A field as one line. As the name of a place it has "; " for each line break, because that stands between two places.
 * @typedef {{ line: string, place: string }} Lines
 */
/**
 * What `linesOf` made of each short text of a list. Jobs share their places, and one board can name the same place
 * a million times.
 * @typedef {Map<string, Lines>} Known
 */

const LONGEST_LINE = 300;
const LONGEST_COUNTRY = 100;
const LONGEST_TEXT = 50_000;
const MOST_PLACES = 50;
/** A list of places is read up to here, because it can hold the same one a million times. */
const MOST_LISTED = 1_000;
/** A sign that a person sees as one can have several parts. None in use is longer than this. */
const LONGEST_SIGN = 40;
/** A list of jobs is read up to here. A big board has several thousand. One made to hang the helper can have millions. */
const MOST_JOBS = 50_000;
/**
 * And up to this many different lines: titles, places and countries. A big board has some ten thousand. To clean one
 * takes a while even when it is short, and a list made for it can have millions.
 */
const MOST_LINES = 100_000;
const LONGEST_ADDRESS = 2_000;

/** What each board calls its fields, seen in real answers. @type {Record<Site, (job: any) => Fields>} */
const FIELDS = {
  greenhouse: (job) => ({
    title: job.title,
    company: job.company_name,
    closesAt: job.application_deadline,
    page: job.absolute_url,
    // The HTML is escaped once as a whole.
    text: () => htmlToText(decode(textOf(job.content))),
  }),
  ashby: (job) => ({
    title: job.title,
    text: () => plainText(job.descriptionPlain),
  }),
  lever: (job) => ({
    title: job.text,
    text: () =>
      joined("\n\n", [
        plainText(job.descriptionPlain),
        ...listOf(job.lists).map((list) => joined("\n", [oneLine(list?.text), htmlToText(textOf(list?.content))])),
        plainText(job.additionalPlain),
      ]),
  }),
};

/** When a job came out, or "" when its board does not say. @type {Record<Site, (job: any) => string>} */
const POSTED = {
  // Not `updated_at`, which changes with every edit.
  greenhouse: (job) => momentOf(job?.first_published),
  ashby: (job) => momentOf(job?.publishedAt),
  lever: (job) => isoTime(job?.createdAt),
};

/** Where each board names a job's places. The job's own one comes first. @type {Record<Site, (job: any, known: Known) => Iterable<Place>>} */
const PLACES = {
  *greenhouse(job, known) {
    yield { name: placeLine(job.location?.name, known), country: "" };
  },
  *ashby(job, known) {
    /** @param {any} at @returns {Place} */
    const place = (at) => ({
      name: placeLine(at?.location, known),
      country: wholeLine(at?.address?.postalAddress?.addressCountry, known) || wholeLine(at?.address?.addressCountry, known),
    });
    yield place(job);
    for (const at of listOf(job.secondaryLocations)) yield place(at);
  },
  *lever(job, known) {
    const { location, allLocations } = job.categories ?? {};
    const listed = listOf(allLocations);
    // The list holds the job's own place once more. Without an own place the first one listed takes its part.
    const own = [location, ...listed.slice(0, MOST_LISTED)].find((name) => placeLine(name, known));
    const name = placeLine(own, known);
    // The one country that Lever names is that of the job's own place.
    yield { name, country: wholeLine(job.country, known) };
    for (const other of listed) {
      const place = placeLine(other, known);
      yield { name: place === name ? "" : place, country: "" };
    }
  },
};

/**
 * The places of a job, and for each one what the board says of its country, as in a Post. A place without a name goes
 * by its country. Two places are the same only when name and country are. `isCut` says that one of them was cut, or
 * that others are left out.
 * @param {Site} site
 * @param {any} job as the board gives it
 * @param {Known} [known]
 * @returns {{ places: string[], countries: (string | null)[], isCut: boolean }}
 */
function placesOf(site, job, known = new Map()) {
  /** @type {Map<string, { place: string, country: string | null }>} */
  const found = new Map();
  let isCut = false;
  let at = 0;
  for (const { name, country: said } of PLACES[site](job, known)) {
    // Behind the last entry that is read it only counts whether another place stands there.
    const isRead = at++ <= MOST_LISTED;
    if (!isRead && (isCut || known.size > MOST_LINES)) {
      isCut = true;
      break;
    }
    const country = startOfLine(said, LONGEST_COUNTRY) || null;
    const place = startOfPlace(name) || country;
    if (!place) continue;
    // Also when what is left of it equals another place: then that one stands for both.
    if (name ? name.length > LONGEST_LINE : said.length > LONGEST_COUNTRY) isCut = true;
    const key = `${place}\n${country ?? ""}`;
    if (found.has(key)) continue;
    if (!isRead || found.size === MOST_PLACES) {
      isCut = true;
      break;
    }
    found.set(key, { place, country });
  }
  const all = [...found.values()];
  return { places: all.map(({ place }) => place), countries: all.map(({ country }) => country), isCut };
}

/**
 * The post in a board's answer, or null when it has no title: then it is not a post.
 * @param {Site} site
 * @param {unknown} data the job as the board gives it
 * @param {string} board the name for people. It is not decoded here.
 * @returns {Post | null}
 */
export function readPost(site, data, board) {
  if (typeof data !== "object" || data === null) return null;
  const fields = FIELDS[site](data);
  const title = shortLine(fields.title);
  if (!title) return null;

  const company = shortLine(fields.company);
  const { places, countries, isCut } = placesOf(site, data);
  const closesAt = momentOf(fields.closesAt);
  const text = fields.text();
  return {
    title,
    ...(company && { company }),
    board,
    places,
    countries,
    ...(isCut && { placesCut: true }),
    ...(closesAt && { closesAt }),
    text: cut(text, LONGEST_TEXT),
    ...(text.length > LONGEST_TEXT && { textCut: true }),
  };
}

/**
 * The jobs in a board's answer as they came, or null when it is no list of that service.
 * @param {Site} site
 * @param {any} data
 * @returns {any[] | null}
 */
export function jobsIn(site, data) {
  const jobs = site === "lever" ? data : data?.jobs;
  return Array.isArray(jobs) ? jobs : null;
}

/** Whether the company lists this job. Ashby also gives those that are open only for who has their link. @param {any} job */
export function isListed(job) {
  return job?.isListed !== false;
}

/** A job's id as `readLink` gives it, or "" when it has none of this service. @param {Site} site @param {any} job */
export function idOf(site, job) {
  const written = job?.id;
  // Greenhouse gives numbers.
  const id = typeof written === "number" || typeof written === "string" ? String(written).trim().toLowerCase() : "";
  return isId(site, id) ? id : "";
}

/**
 * The jobs that a board lists, the newest first, without the posts' texts, or null when the answer is no list.
 * `count` is how many the board lists. `complete` is true only when each of them stands in `jobs`: a person takes a job
 * for closed when it is missing on a whole list. It is false
 * - when a job has no title or no id, because then it is left out;
 * - when the list was cut, to its newest jobs;
 * - on Greenhouse, when its total is another number, or when it gives a job twice: the total counts it twice, so
 *   another job is missing. The others name no total. There a job that stands twice is given once, and that is all.
 *
 * Lever can cut a list without a word, and then `complete` is true all the same. So before a job on Lever counts as
 * gone, `still_open` is asked for it.
 * @param {Site} site
 * @param {unknown} data
 * @returns {{ count: number, complete: boolean, company?: string, jobs: ListedJob[] } | null}
 */
export function readList(site, data) {
  const listed = jobsIn(site, data)?.filter(isListed);
  if (!listed) return null;
  const count = listed.length;
  let isWhole = count <= MOST_JOBS;
  /** @type {Known} */
  const known = new Map();
  let company = "";
  /** @type {Map<string, ListedJob>} */
  const jobs = new Map();
  for (const job of newestOf(site, listed)) {
    if (known.size > MOST_LINES) {
      isWhole = false;
      break;
    }
    const fields = FIELDS[site](job ?? {});
    company ||= shortLine(fields.company, known);
    const id = idOf(site, job);
    const title = shortLine(fields.title, known);
    if (!id || !title) isWhole = false;
    if (!id || !title || jobs.has(id)) continue;
    const { places, countries, isCut } = placesOf(site, job, known);
    const postedAt = POSTED[site](job);
    const closesAt = momentOf(fields.closesAt);
    const ownPage = ownPageOf(fields.page);
    jobs.set(id, {
      id,
      title,
      places,
      countries,
      ...(isCut && { placesCut: true }),
      ...(postedAt && { postedAt }),
      ...(closesAt && { closesAt }),
      ...(ownPage && { ownPage }),
    });
  }
  const isTotal = site !== "greenhouse" || (jobs.size === count && /** @type {any} */ (data).meta?.total === count);
  return { count, complete: isWhole && isTotal, ...(company && { company }), jobs: [...jobs.values()] };
}

/**
 * The newest jobs of a list, as many as are read. Those without a date stand behind them, in the order of the board:
 * nobody knows how old they are.
 * @param {Site} site
 * @param {any[]} listed
 * @returns {any[]}
 */
function newestOf(site, listed) {
  const dated = [];
  const others = [];
  for (const job of listed) {
    // Lever's date is a number already. To write each one as text first would take longer than all the rest.
    const time = site === "lever" ? timeOf(job?.createdAt) : Date.parse(POSTED[site](job));
    if (!Number.isNaN(time)) dated.push({ job, time });
    else if (others.length < MOST_JOBS) others.push(job);
  }
  dated.sort((a, b) => b.time - a.time);
  return [...dated.slice(0, MOST_JOBS).map(({ job }) => job), ...others].slice(0, MOST_JOBS);
}

/**
 * The address of a job on the company's own site, as a browser writes it: then no sign in it is hidden.
 * @param {unknown} value
 */
function ownPageOf(value) {
  const written = textOf(value);
  if (written.length > LONGEST_ADDRESS || !URL.canParse(written)) return "";
  const { protocol, hostname, href } = new URL(written);
  const isOwn = /^https?:$/.test(protocol) && !/(^|\.)greenhouse\.io\.?$/.test(hostname);
  return isOwn && href.length <= LONGEST_ADDRESS ? href : "";
}

/** @param {unknown} value */
function textOf(value) {
  return typeof value === "string" ? value : "";
}

/** @param {unknown} value @returns {any[]} */
function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/** The parts that are not empty. @param {string} between @param {string[]} parts */
function joined(between, parts) {
  return parts.filter(Boolean).join(between);
}

/** A day with its time and offset, as it is written, or "" when the field says none. @param {unknown} value */
function momentOf(value) {
  const text = textOf(value);
  const [, day] = /^(\d{4}-\d\d-\d\d)T\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)$/.exec(text) ?? [];
  if (!day || Number.isNaN(Date.parse(text))) return "";
  // Date.parse takes February 30 for March 2. Every month has the days up to 28.
  return Number(day.slice(-2)) <= 28 || new Date(`${day}T00:00Z`).toISOString().startsWith(day) ? text : "";
}

const FIRST_TIME = Date.parse("0000-01-01T00:00:00.000Z");
const LAST_TIME = Date.parse("9999-12-31T23:59:59.999Z");

/** Milliseconds since 1970, or NaN when the field says no time in a year of four digits. @param {unknown} value */
function timeOf(value) {
  return typeof value === "number" && value >= FIRST_TIME && value <= LAST_TIME ? value : NaN;
}

/** The same as text, or "". @param {unknown} value */
function isoTime(value) {
  const time = timeOf(value);
  return Number.isNaN(time) ? "" : new Date(time).toISOString();
}

// ---- Plain text ----

/** A field as `visibleText` gives it. @param {unknown} value */
function seen(value) {
  return visibleText(textOf(value));
}

/** The text of a field in one line, without what nobody can see. @param {unknown} value */
export function oneLine(value) {
  return withoutBreaks(seen(value));
}

/** @param {string} text */
function withoutBreaks(text) {
  return text.split(/\s+/).join(" ").trim();
}

/** The lines of a field that is missing. A long list has many of them. @type {Lines} */
const NOTHING = { line: "", place: "" };

/**
 * A field as one line. A text that is known costs next to nothing. A long one is never known: to look up many very long
 * ones of the same length would take longer than to clean them.
 * @param {unknown} value
 * @param {Known} [known]
 * @returns {Lines}
 */
function linesOf(value, known) {
  const text = textOf(value);
  if (!text) return NOTHING;
  const isShort = text.length <= LONGEST_LINE;
  const before = isShort ? known?.get(text) : undefined;
  if (before) return before;
  const clean = seen(text);
  const line = withoutBreaks(clean);
  const lines = { line, place: clean.includes("\n") ? placesInOneLine(clean) : line };
  if (isShort) known?.set(text, lines);
  return lines;
}

/** A comma or a semicolon at a line break parts the two places as well, and one sign is enough. @param {string} text */
function placesInOneLine(text) {
  const places = text.split("\n").map((line) => {
    const place = line.trim();
    return place.endsWith(",") || place.endsWith(";") ? place.slice(0, -1).trimEnd() : place;
  });
  return withoutBreaks(joined("; ", places));
}

/** @param {unknown} value @param {Known} [known] */
function wholeLine(value, known) {
  return linesOf(value, known).line;
}

/** @param {unknown} value @param {Known} [known] */
function placeLine(value, known) {
  return linesOf(value, known).place;
}

/** @param {unknown} value @param {Known} [known] */
function shortLine(value, known) {
  return startOfLine(wholeLine(value, known), LONGEST_LINE);
}

const SEEN_SIGNS = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The name of a place. One that is cut ends before a sign of several parts, such as a flag or a family. @param {string} name */
function startOfPlace(name) {
  if (name.length <= LONGEST_LINE) return name;
  // The sign that stands at the cut. What it is hangs on the signs before it: of many flags in a row, two letters each
  // make one. One without end is cut like any text, or a name of nothing else would be lost.
  const { index = LONGEST_LINE } = SEEN_SIGNS.segment(name.slice(0, LONGEST_LINE + 2)).containing(LONGEST_LINE) ?? {};
  return cut(name, LONGEST_LINE - index > LONGEST_SIGN ? LONGEST_LINE : index);
}

/** A line that is not cut needs no second look, and a list has thousands of them. @param {string} line @param {number} longest */
function startOfLine(line, longest) {
  return line.length > longest ? cut(line, longest) : line;
}

/**
 * The start of a text that has been through `seen`. It is looked at once more, because a sign that joined two others
 * shows nothing when the second one is cut off, and marks stand in one row when a picture between them is gone.
 * @param {string} text
 * @param {number} longest
 */
function cut(text, longest) {
  return visibleText(text.slice(0, longest)).trimEnd();
}

/** @param {unknown} value */
function plainText(value) {
  return withoutPictures(seen(value));
}

/** Lines without spaces around them, and never more than one empty line in a row. @param {string} text */
function tidy(text) {
  /** @type {string[]} */
  const lines = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line || lines.at(-1)) lines.push(line);
  }
  return lines.join("\n").trimEnd();
}

const PICTURE = "[data:image/";
const SPACE_OR_BRACKET = /[\s[\]]/g;
const NOT_DATA = /[^a-z\d+/=]/gi;

/** No word is as long as this. Programs that part the data of a picture into lines do so after 64 signs or more. */
const LONG_LINE = 40;

/**
 * The text as `tidy` gives it, without its pictures. A pasted picture stands in it as its data, hundreds of thousands
 * of letters long. It is taken out with one line break before it, except where that would make one word of two lines.
 * @param {string} text one that has been through `seen`
 */
function withoutPictures(text) {
  const all = tidy(text);
  if (!all.includes(PICTURE)) return all;
  const kept = [];
  let at = 0;
  for (;;) {
    const start = all.indexOf(PICTURE, at);
    if (start < 0) break;
    const end = endOfPicture(all, start + PICTURE.length);
    // \0 holds the place of a picture. `seen` leaves none in a text.
    kept.push(all.slice(at, start), end < 0 ? PICTURE : "\0");
    at = end < 0 ? start + PICTURE.length : end;
  }
  kept.push(all.slice(at));
  return tidy(kept.join("").replace(/(?<=\n)\n\0|\n\0[\0 ]*(?=\n)|\0/g, ""));
}

/**
 * Where a picture ends, or -1 when it has no data. That is behind its ], which can stand some lines further on as long
 * as these lines hold nothing but data. Without a ] it is the first sign that is no data.
 * @param {string} text
 * @param {number} from where its data begins
 */
function endOfPicture(text, from) {
  let lineEnd = placeOf(SPACE_OR_BRACKET, text, from);
  if (text[lineEnd] === "]") return lineEnd + 1;
  if (lineEnd === from) return -1;

  // In another form than base64 the data has other signs too, and ends at the first space.
  const base64 = /;base64,/i.exec(text.slice(from, lineEnd));
  let end = base64 ? placeOf(NOT_DATA, text, from + base64.index + base64[0].length) : lineEnd;
  if (end < lineEnd) return end;

  // As long as no ] has come, a line of letters can also be a word of the post, such as "Requirements".
  let sure = true;
  while (text[lineEnd] === "\n") {
    const start = lineEnd + 1;
    lineEnd = placeOf(NOT_DATA, text, start);
    if (text[lineEnd] === "]") return lineEnd + 1;
    if (lineEnd === start) break;
    const isWhole = lineEnd === text.length || text[lineEnd] === "\n";
    sure &&= lineEnd - start >= LONG_LINE || (isWhole && text[lineEnd - 1] === "=");
    if (sure) end = lineEnd;
  }
  return end;
}

/**
 * Where the pattern finds something next, or the end of the text.
 * @param {RegExp} pattern
 * @param {string} text
 * @param {number} from
 */
function placeOf(pattern, text, from) {
  pattern.lastIndex = from;
  return pattern.exec(text)?.index ?? text.length;
}

// ---- HTML ----

/** The names that browsers also read without their semicolon: these four and those of the signs 160 to 255, in order. */
const SHORT_NAMES = (
  "amp lt gt quot nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 " +
  "acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig " +
  "Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave " +
  "Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave " +
  "iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
).split(" ");

/** Browsers know six of them in capitals too. */
const CAPITAL_NAMES = ["AMP", "LT", "GT", "QUOT", "COPY", "REG"];

/** The others that we read. The last four show nothing, like shy, and are here so that `visibleText` can judge them. */
const LONG_NAMES = Object.entries({
  apos: "'", ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  bdquo: "\u201e", sbquo: "\u201a", bull: "\u2022", hellip: "\u2026", trade: "\u2122", euro: "\u20ac",
  ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", minus: "\u2212", le: "\u2264", ge: "\u2265", infin: "\u221e",
  larr: "\u2190", rarr: "\u2192", check: "\u2713", oelig: "\u0153", OElig: "\u0152", scaron: "\u0161", Scaron: "\u0160",
  zwj: "\u200d", zwnj: "\u200c", lrm: "\u200e", rlm: "\u200f",
});

/** All other names of HTML that begin like a short one. They stay as they are written: &notin; is not &not and "in;". */
const NOT_READ = (
  "centerdot copysr divideontimes gtcc gtcir gtdot gtlPar gtquest gtrapprox gtrarr gtrdot gtreqless gtreqqless gtrless gtrsim " +
  "ltcc ltcir ltdot lthree ltimes ltlarr ltquest ltrPar ltri ltrie ltrif notin notinE notindot notinva notinvb notinvc notni " +
  "notniva notnivb notnivc parallel timesb timesbar timesd"
).split(" ");

/** @type {Map<string, string>} */
const SIGNS = new Map([
  ...SHORT_NAMES.map((name, i) => /** @type {const} */ ([name, i < 4 ? '&<>"'[i] : String.fromCharCode(160 + i - 4)])),
  ...LONG_NAMES,
]);
for (const name of CAPITAL_NAMES) SIGNS.set(name, SIGNS.get(name.toLowerCase()) ?? "");

/** A sign written as a number, with a name that needs its semicolon, or with one that does not. */
const WRITTEN_SIGN = new RegExp(
  `&(?:#(?:(\\d+)|[xX]([\\da-fA-F]+));?` +
    `|(${[...LONG_NAMES.map(([name]) => name), ...NOT_READ].join("|")});|(${[...SHORT_NAMES, ...CAPITAL_NAMES].join("|")});?)`,
  "g",
);

/** What browsers show for the numbers 128 to 159. A space stands where they have no sign. */
const WINDOWS_1252 =
  "\u20ac \u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152 \u017d " +
  " \u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153 \u017e\u0178";

/** Reads each sign once, as browsers do. One that we do not know stays as it is written. @param {string} text */
function decode(text) {
  return text.replace(WRITTEN_SIGN, (written, decimal, hex, long, short) => {
    const name = long ?? short;
    if (name) return SIGNS.get(name) ?? written;
    const number = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
    if (number >= 128 && number <= 159) return WINDOWS_1252[number - 128].trim();
    const isLetter = number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff);
    return isLetter ? String.fromCodePoint(number) : written;
  });
}

/** What parts two attributes, or ends the name of a tag. A no-break space does neither, though \s finds it. */
const GAP = String.raw` \t\n\f\r`;

/** The start of a tag or a comment. */
const TAG = new RegExp(String.raw`<(!--|/?[a-z][^${GAP}/>]*|[!?/])`, "gi");

/** The end of a tag, or one attribute: up to the quote of its value, or as a whole when it has none. */
const ATTRIBUTE = new RegExp(
  String.raw`[${GAP}/]*(?:(>)|[^${GAP}/>][^${GAP}/>=]*(?:[${GAP}]*=[${GAP}]*(?:(["'])|[^${GAP}>]*))?)`,
  "y",
);

/** How many line breaks stand before and after each of these. All other tags stand within a line. */
const LINE_BREAKS = new Map([
  ..."p h1 h2 h3 h4 h5 h6 ul ol div".split(" ").map((name) => /** @type {const} */ ([name, 2])),
  ...(
    "li address article aside blockquote caption center dd details dl dt fieldset figcaption figure footer form header " +
    "hr legend main nav pre section summary table tbody td tfoot th thead tr"
  )
    .split(" ")
    .map((name) => /** @type {const} */ ([name, 1])),
]);

/**
 * What a page never draws, beside `template`. No tag counts inside but the one that ends it, which the pattern finds.
 * Within a drawing that is not so: there they hold tags like any other. See `createNesting`.
 * Styles are not looked at: words that a page hides with them stay. The tracker shows the person the same text that
 * Claude gets, so nothing is hidden there.
 */
const NOT_DRAWN = new Map(
  "script style title iframe noscript noembed noframes"
    .split(" ")
    .map((name) => [name, new RegExp(`</${name}[${GAP}/>]`, "gi")]),
);

const DRAWINGS = new Set(["svg", "math"]);

/** What holds a piece of page within each of these. @type {Record<string, Set<string>>} */
const PAGES_WITHIN = {
  svg: new Set(["title", "desc", "foreignobject"]),
  math: new Set(["mi", "mo", "mn", "ms", "mtext"]),
};

/**
 * The tags that never stand in a drawing, so that they end one that is still open: the list of the HTML standard,
 * without `font`, which does so only with some attributes.
 */
const ENDS_DRAWING = new Set(
  (
    "b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol " +
    "p pre ruby s small span strong strike sub sup table tt u ul var"
  ).split(" "),
);

/**
 * Where one of these ends, a drawing in it that was never closed ends too, as in `<section><svg></section>`.
 * What a `template` behind such a drawing holds is still shown when an inline tag or a table cell ended the drawing, as
 * in `<b><svg></b>`, or when an earlier tag did not stand in order. No real post has shown one.
 */
const BLOCKS = new Set(
  (
    "address article aside blockquote center dd details dir div dl dt fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 " +
    "header hgroup li listing main menu nav ol pre section summary table ul"
  ).split(" "),
);

/** The points of a list also end without an end tag: with the list, and where another one of these starts. */
const POINTS = new Map([
  ["li", new Set(["li"])],
  ["dd", new Set(["dd", "dt"])],
  ["dt", new Set(["dd", "dt"])],
]);

/** Within these, or behind them, a browser reads the tags of blocks in ways of their own. */
const OWN_WAYS = new Set("applet button dialog marquee object plaintext search select textarea xmp".split(" "));

/**
 * Follows which drawings, and which parts that are not drawn, are open at a place in the HTML, as a browser does. An
 * end tag also ends what is still open within its own part. Each part comes and goes once, and none is looked for that
 * is not there, so the work stays in proportion to the tags.
 */
function createNesting() {
  /**
   * What is open from the outermost drawing or template on. `isPage` says that HTML stands in it and no part of a
   * drawing. `drawing` is the name of the one that it belongs to: a math within an svg is a part of the svg. `page`
   * and `template` are where the innermost piece of page and the innermost template of the page stand here, or -1.
   * @type {{ name: string, isPage: boolean, isHidden: boolean, drawing: string, page: number, template: number }[]}
   */
  const open = [];
  /** Where in `open` those of each name stand. @type {Map<string, number[]>} */
  const places = new Map();
  /** The blocks around all that. What stands in a table, up to the next table, is left out. @type {string[]} */
  const blocks = [];
  let hidden = 0;
  /**
   * Whether every tag so far stood where it should. A browser repairs all others by many rules, so from then on it is
   * not sure what is open, and an end tag only ends what surely started under its name.
   */
  let isInOrder = true;

  const inPage = () => open.at(-1)?.isPage ?? true;

  function leave() {
    const part = open.pop();
    if (!part) return;
    places.get(part.name)?.pop();
    if (part.isHidden) hidden--;
  }

  /** @param {number} at a place in `open` */
  function leaveFrom(at) {
    while (open.length > at) leave();
  }

  /** @param {string} name of a start tag */
  function startBlock(name) {
    const last = blocks.at(-1) ?? "";
    if (last === "table" && name !== "table") return;
    const ended = POINTS.get(name);
    if (ended?.has(last)) blocks.pop();
    else if (ended && (last === "div" || last === "address")) isInOrder = false;
    if (/^h\d/.test(name) && /^h\d/.test(last)) isInOrder = false;
    blocks.push(name);
  }

  /** @param {string} name of an end tag */
  function endBlock(name) {
    const last = blocks.at(-1) ?? "";
    if (last === "table" && name !== "table") return;
    if (name !== last && POINTS.has(last)) blocks.pop();
    if (blocks.pop() === name) leaveFrom(0);
    else isInOrder = false;
  }

  return {
    inPage,
    /** Whether a page draws nothing here. */
    isHidden: () => hidden > 0,

    /** Ends the drawings that are open here, up to a piece of page that holds them. */
    endDrawing() {
      while (!inPage()) leave();
    },

    /** @param {string} name of a start tag that does not end itself */
    enter(name) {
      const last = open.at(-1);
      const around = last?.isPage ? undefined : last?.drawing;
      const isTemplate = name === "template";
      if (around === undefined && !isTemplate && !DRAWINGS.has(name)) {
        if (OWN_WAYS.has(name)) isInOrder = false;
        if (isInOrder && !open.length && BLOCKS.has(name)) startBlock(name);
        return;
      }
      const isHidden = isTemplate || (around !== undefined && NOT_DRAWN.has(name));
      const isPage = around === undefined ? isTemplate : PAGES_WITHIN[around].has(name);
      const at = open.length;
      open.push({
        name,
        isPage,
        isHidden,
        drawing: around ?? name,
        page: isPage ? at : (last?.page ?? -1),
        template: isPage && isTemplate ? at : (last?.template ?? -1),
      });
      const same = places.get(name);
      if (same) same.push(at);
      else places.set(name, [at]);
      if (isHidden) hidden++;
    },

    /** @param {string} name of an end tag */
    end(name) {
      const at = places.get(name)?.at(-1) ?? -1;
      const { page, template } = open.at(-1) ?? { page: -1, template: -1 };
      if (at < 0) {
        if (isInOrder && page < 0 && BLOCKS.has(name)) endBlock(name);
        return;
      }
      if (page > at && template !== at) {
        // Within a template of the page, no end tag of another name ends what stands around it.
        if (isInOrder && template > at) return;
        isInOrder = false;
        if (!open[at].isPage && !open[at].isHidden && !DRAWINGS.has(name)) return;
      }
      leaveFrom(at);
    },
  };
}

/**
 * The text of a piece of HTML as a page shows it, with "- " before the points of a list.
 * It walks through the HTML once. As in a browser, a tag that never ends hides what follows.
 * @param {string} html
 */
export function htmlToText(html) {
  /** @type {string[]} */
  const out = [];
  // Both wait for the next text, so that empty tags leave nothing and "- " stands on the line of its text.
  let lineBreaks = 0;
  let point = false;

  // What stands between two line breaks is looked at as a whole: the parts of an emoji may stand in several tags.
  let line = "";

  const write = () => {
    const text = seen(line).replace(/[ \t\n\u00a0]+/g, " ");
    line = "";
    if (!text) return;
    if (text !== " ") {
      out.push("\n".repeat(lineBreaks), point ? "- " : "");
      [lineBreaks, point] = [0, false];
    }
    if (!lineBreaks) out.push(text);
  };

  const nesting = createNesting();
  let at = 0;
  for (;;) {
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    if (!nesting.isHidden()) line += decode(html.slice(at, tag?.index));
    if (!tag) break;

    const end = endOfTag(tag[1], html, TAG.lastIndex);
    if (end < 0) break;
    at = end + 1;

    const closes = tag[1].startsWith("/");
    const name = tag[1].slice(closes ? 1 : 0).toLowerCase();
    if (closes ? name === "p" || name === "br" : ENDS_DRAWING.has(name)) nesting.endDrawing();
    // Only a drawing, and what stands in one, can end itself, as in <title/>.
    const opens = !closes && !(html[end - 1] === "/" && (DRAWINGS.has(name) || !nesting.inPage()));
    const itsEnd = opens && nesting.inPage() ? NOT_DRAWN.get(name) : undefined;
    if (itsEnd) {
      itsEnd.lastIndex = at;
      const last = itsEnd.test(html) ? endOfAttributes(html, itsEnd.lastIndex - 1) : -1;
      if (last < 0) break;
      at = last + 1;
      continue;
    }
    if (opens) nesting.enter(name);
    if (closes) nesting.end(name);

    if (nesting.isHidden()) continue;
    if (name === "br" || LINE_BREAKS.has(name)) write();
    if (name === "br") lineBreaks += 1;
    lineBreaks = Math.max(lineBreaks, LINE_BREAKS.get(name) ?? 0);
    if (name === "li") point = !closes;
    if (closes && (name === "ul" || name === "ol")) point = false;
  }
  write();
  return withoutPictures(out.join("").replace(/ {2,}/g, " "));
}

/**
 * Where the last > of a tag or a comment stands, or -1.
 * @param {string} tag what stands behind its <
 * @param {string} html
 * @param {number} from the first sign behind that
 */
function endOfTag(tag, html, from) {
  if (tag === "!--") return endOfComment(html, from);
  // <!doctype> and <?xml> have no attributes.
  return /[a-z]/i.test(tag) ? endOfAttributes(html, from) : html.indexOf(">", from);
}

/** A quote opens a value only right behind the = of an attribute, and a > in it is no end. @param {string} html @param {number} from */
function endOfAttributes(html, from) {
  ATTRIBUTE.lastIndex = from;
  for (;;) {
    const found = ATTRIBUTE.exec(html);
    if (!found) return -1;
    const [, end, quote] = found;
    if (end) return ATTRIBUTE.lastIndex - 1;
    if (!quote) continue;
    const close = html.indexOf(quote, ATTRIBUTE.lastIndex);
    if (close < 0) return -1;
    ATTRIBUTE.lastIndex = close + 1;
  }
}

/** A comment ends at --> or --!>, and "<!-->" and "<!--->" are whole ones. @param {string} html @param {number} from */
function endOfComment(html, from) {
  for (const end of [/-?>/y, /--!?>/g]) {
    end.lastIndex = from;
    if (end.test(html)) return end.lastIndex - 1;
  }
  return -1;
}
