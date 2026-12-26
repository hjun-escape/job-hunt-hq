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
 * @typedef {{ title: string, company?: string, board: string, places: string[], countries: (string | null)[],
 *             closesAt?: string, text: string, textCut?: true }} Post
 */
/**
 * One job of a list, without its text. `places` and `countries` are those of its Post. `postedAt` is when it came out,
 * with the board's own offset. `ownPage` is its address on the company's own site, which only Greenhouse gives.
 * @typedef {{ id: string, title: string, places: string[], countries: (string | null)[],
 *             postedAt?: string, closesAt?: string, ownPage?: string }} ListedJob
 */
/** `text` is made only for a post. It is most of what a board sends. */
/** @typedef {{ title: unknown, company?: unknown, postedAt: unknown, closesAt?: unknown, page?: unknown, text: () => string }} Fields */
/** One place as a board gives it. @typedef {{ name: unknown, country?: unknown }} Place */
/**
 * What `oneLine` made of each short text of a list. Jobs share their places, and one board can name the same place
 * a million times.
 * @typedef {Map<string, string>} Known
 */

const LONGEST_LINE = 300;
const LONGEST_COUNTRY = 100;
const LONGEST_TEXT = 50_000;
const MOST_PLACES = 50;
/** A list of places is read up to here, because it can hold the same one a million times. */
const MOST_LISTED = 1_000;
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
    // Not `updated_at`, which changes with every edit.
    postedAt: job.first_published,
    closesAt: job.application_deadline,
    page: job.absolute_url,
    // The HTML is escaped once as a whole.
    text: () => htmlToText(decode(textOf(job.content))),
  }),
  ashby: (job) => ({
    title: job.title,
    postedAt: job.publishedAt,
    text: () => plainText(job.descriptionPlain),
  }),
  lever: (job) => ({
    title: job.text,
    postedAt: isoTime(job.createdAt),
    text: () =>
      joined("\n\n", [
        plainText(job.descriptionPlain),
        ...listOf(job.lists).map((list) => joined("\n", [oneLine(list?.text), htmlToText(textOf(list?.content))])),
        plainText(job.additionalPlain),
      ]),
  }),
};

/** Where each board names a job's places. The job's own one comes first. @type {Record<Site, (job: any, known: Known) => Place[]>} */
const PLACES = {
  greenhouse: (job) => [{ name: job.location?.name }],
  ashby: (job, known) =>
    [job, ...listOf(job.secondaryLocations).slice(0, MOST_LISTED)].map((place) => ({
      name: place?.location,
      country: countryLine(place?.address?.postalAddress?.addressCountry, known) || place?.address?.addressCountry,
    })),
  lever: (job, known) => {
    const listed = listOf(job.categories?.allLocations).slice(0, MOST_LISTED);
    // The list holds the job's own place once more. Without an own place the first one listed takes its part.
    const [own, ...others] = [job.categories?.location, ...listed].map((name) => shortLine(name, known)).filter(Boolean);
    // The one country that Lever names is that of the job's own place.
    return [{ name: own, country: job.country }, ...others.filter((name) => name !== own).map((name) => ({ name }))];
  },
};

/**
 * The places of a job, and for each one what the board says of its country, as in a Post. A place without a name goes
 * by its country. Two places are the same only when name and country are.
 * @param {Site} site
 * @param {any} job as the board gives it
 * @param {Known} [known]
 * @returns {{ places: string[], countries: (string | null)[] }}
 */
function placesOf(site, job, known = new Map()) {
  /** @type {Map<string, { place: string, country: string | null }>} */
  const found = new Map();
  for (const { name, country: said } of PLACES[site](job, known)) {
    const country = countryLine(said, known) || null;
    const place = shortLine(name, known) || country;
    if (place) found.set(`${place}\n${country ?? ""}`, { place, country });
    if (found.size === MOST_PLACES) break;
  }
  const all = [...found.values()];
  return { places: all.map(({ place }) => place), countries: all.map(({ country }) => country) };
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
  const closesAt = momentOf(fields.closesAt);
  const text = fields.text();
  return {
    title,
    ...(company && { company }),
    board,
    ...placesOf(site, data),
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
 * for closed when it is missing on a whole list. So a job without a title or an id, or one that stands there twice,
 * counts, and the list is not whole. Neither is one of Greenhouse that says another number, nor one that was cut.
 * @param {Site} site
 * @param {unknown} data
 * @returns {{ count: number, complete: boolean, company?: string, jobs: ListedJob[] } | null}
 */
export function readList(site, data) {
  const listed = jobsIn(site, data)?.filter(isListed);
  if (!listed) return null;
  const newestFirst = listed
    .slice(0, MOST_JOBS)
    .map((job) => {
      const fields = FIELDS[site](job ?? {});
      const postedAt = momentOf(fields.postedAt);
      const time = postedAt ? Date.parse(postedAt) : -Number.MAX_VALUE; // Nobody knows how old it is, so it stands last.
      return { job, fields, postedAt, time };
    })
    .sort((a, b) => b.time - a.time);

  /** @type {Known} */
  const known = new Map();
  let company = "";
  /** @type {Map<string, ListedJob>} */
  const jobs = new Map();
  for (const { job, fields, postedAt } of newestFirst) {
    if (known.size > MOST_LINES) break;
    company ||= shortLine(fields.company, known);
    const id = idOf(site, job);
    const title = shortLine(fields.title, known);
    if (!id || !title || jobs.has(id)) continue;
    const closesAt = momentOf(fields.closesAt);
    const ownPage = ownPageOf(fields.page);
    jobs.set(id, {
      id,
      title,
      ...placesOf(site, job, known),
      ...(postedAt && { postedAt }),
      ...(closesAt && { closesAt }),
      ...(ownPage && { ownPage }),
    });
  }
  const count = listed.length;
  const complete = jobs.size === count && (site !== "greenhouse" || /** @type {any} */ (data).meta?.total === count);
  return { count, complete, ...(company && { company }), jobs: [...jobs.values()] };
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
  // Date.parse takes February 30 for March 2.
  return new Date(`${day}T00:00Z`).toISOString().startsWith(day) ? text : "";
}

/** Milliseconds since 1970 as text, or "" when they are no time. @param {unknown} value */
function isoTime(value) {
  const time = new Date(typeof value === "number" ? value : NaN);
  return Number.isNaN(time.getTime()) ? "" : time.toISOString();
}

// ---- Plain text ----

/** A field as `visibleText` gives it. A long list has many that are missing, and they cost nothing. @param {unknown} value */
function seen(value) {
  const text = textOf(value);
  return text && visibleText(text);
}

/** The text of a field in one line, without what nobody can see. @param {unknown} value */
export function oneLine(value) {
  return seen(value).split(/\s+/).join(" ").trim();
}

/**
 * As `oneLine`, but a text that is known costs next to nothing. A long one is never known: to look up many very long
 * ones of the same length would take longer than to clean them.
 * @param {unknown} value
 * @param {Known} [known]
 */
function knownLine(value, known) {
  const text = textOf(value);
  if (!known || text.length > LONGEST_LINE) return oneLine(text);
  let line = known.get(text);
  if (line === undefined) known.set(text, (line = oneLine(text)));
  return line;
}

/** @param {unknown} value @param {Known} [known] */
function shortLine(value, known) {
  return startOfLine(knownLine(value, known), LONGEST_LINE);
}

/** @param {unknown} value @param {Known} [known] */
function countryLine(value, known) {
  return startOfLine(knownLine(value, known), LONGEST_COUNTRY);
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

/** The others that we read. The last four show nothing, like shy, and are here so that `visibleText` can judge them. */
const LONG_NAMES = Object.entries({
  apos: "'", ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  bull: "\u2022", hellip: "\u2026", trade: "\u2122", euro: "\u20ac",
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

/** A sign written as a number, with a name that needs its semicolon, or with one that does not. */
const WRITTEN_SIGN = new RegExp(
  `&(?:#(?:(\\d+)|[xX]([\\da-fA-F]+));?` +
    `|(${[...LONG_NAMES.map(([name]) => name), ...NOT_READ].join("|")});|(${SHORT_NAMES.join("|")});?)`,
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
 * Styles are not looked at: words that a page hides with them stay. The tracker shows the person the same text that
 * Claude gets, so nothing is hidden there.
 */
const NOT_DRAWN = new Map(
  "script style title iframe noscript noembed noframes"
    .split(" ")
    .map((name) => [name, new RegExp(`</${name}[${GAP}/>]`, "gi")]),
);

const DRAWINGS = new Set(["svg", "math"]);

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

  // How many of these are open here, because they may stand in each other. A page draws nothing of a template, and only
  // in a drawing can a tag such as <title/> end itself.
  let templates = 0;
  let drawings = 0;

  let at = 0;
  for (;;) {
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    if (!templates) line += decode(html.slice(at, tag?.index));
    if (!tag) break;

    const end = endOfTag(tag[1], html, TAG.lastIndex);
    if (end < 0) break;
    at = end + 1;

    const closes = tag[1].startsWith("/");
    const name = tag[1].slice(closes ? 1 : 0).toLowerCase();
    const opens = !closes && !(html[end - 1] === "/" && (drawings || DRAWINGS.has(name)));
    const step = opens ? 1 : closes ? -1 : 0;
    if (name === "template") templates = Math.max(0, templates + step);
    if (DRAWINGS.has(name)) drawings = Math.max(0, drawings + step);
    if (!templates) {
      if (name === "br" || LINE_BREAKS.has(name)) write();
      if (name === "br") lineBreaks += 1;
      lineBreaks = Math.max(lineBreaks, LINE_BREAKS.get(name) ?? 0);
      if (name === "li") point = !closes;
      if (closes && (name === "ul" || name === "ol")) point = false;
    }

    const inside = opens ? NOT_DRAWN.get(name) : undefined;
    if (inside) {
      inside.lastIndex = at;
      const close = inside.exec(html);
      if (!close) break;
      at = close.index;
    }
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
