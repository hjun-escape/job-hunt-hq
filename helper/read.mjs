// @ts-check
// One post as a job board gives it, turned into plain fields.
// The answer is written by strangers. A person reads it, Claude may read it, and the page fills a form with it.
// So a field of the wrong kind counts as missing, and nothing goes over the same text again and again: a post made
// of a million < must not keep the helper busy.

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
/** @typedef {{ title: unknown, company?: unknown, closesAt?: unknown, text: string }} Fields */
/** One place as a board gives it. @typedef {{ name: unknown, country?: unknown }} Place */

const LONGEST_LINE = 300;
const LONGEST_COUNTRY = 100;
const LONGEST_TEXT = 50_000;
const MOST_PLACES = 50;
/** A list of places is read up to here, because it can hold the same one a million times. */
const MOST_LISTED = 1_000;

/** What each board calls its fields, seen in real answers. @type {Record<Site, (job: any) => Fields>} */
const FIELDS = {
  greenhouse: (job) => ({
    title: job.title,
    company: job.company_name,
    closesAt: job.application_deadline,
    // The HTML is escaped once as a whole.
    text: htmlToText(decode(textOf(job.content))),
  }),
  ashby: (job) => ({
    title: job.title,
    text: plainText(job.descriptionPlain),
  }),
  lever: (job) => ({
    title: job.text,
    text: joined("\n\n", [
      plainText(job.descriptionPlain),
      ...listOf(job.lists).map((list) => joined("\n", [oneLine(list?.text), htmlToText(textOf(list?.content))])),
      plainText(job.additionalPlain),
    ]),
  }),
};

/** Where each board names a job's places. The job's own one comes first. @type {Record<Site, (job: any) => Place[]>} */
const PLACES = {
  greenhouse: (job) => [{ name: job.location?.name }],
  ashby: (job) =>
    [job, ...listOf(job.secondaryLocations).slice(0, MOST_LISTED)].map((place) => ({
      name: place?.location,
      country: countryLine(place?.address?.postalAddress?.addressCountry) || place?.address?.addressCountry,
    })),
  lever: (job) => {
    const listed = listOf(job.categories?.allLocations).slice(0, MOST_LISTED);
    // The list holds the job's own place once more. Without an own place the first one listed takes its part.
    const [own, ...others] = [job.categories?.location, ...listed].map(shortLine).filter(Boolean);
    // The one country that Lever names is that of the job's own place.
    return [{ name: own, country: job.country }, ...others.filter((name) => name !== own).map((name) => ({ name }))];
  },
};

/**
 * The places of a job, and for each one what the board says of its country, as in a Post. A place without a name goes
 * by its country. Two places are the same only when name and country are.
 * @param {Site} site
 * @param {any} job as the board gives it
 * @returns {{ places: string[], countries: (string | null)[] }}
 */
function placesOf(site, job) {
  /** @type {Map<string, { place: string, country: string | null }>} */
  const found = new Map();
  for (const { name, country: said } of PLACES[site](job)) {
    const country = countryLine(said) || null;
    const place = shortLine(name) || country;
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
  const closesAt = textOf(fields.closesAt);
  return {
    title,
    ...(company && { company }),
    board,
    ...placesOf(site, data),
    ...(isMoment(closesAt) && { closesAt }),
    text: cut(fields.text, LONGEST_TEXT),
    ...(fields.text.length > LONGEST_TEXT && { textCut: true }),
  };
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

/** A day with its time and offset. @param {string} text */
function isMoment(text) {
  const [, day] = /^(\d{4}-\d\d-\d\d)T\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)$/.exec(text) ?? [];
  if (!day || Number.isNaN(Date.parse(text))) return false;
  // Date.parse takes February 30 for March 2.
  return new Date(`${day}T00:00Z`).toISOString().startsWith(day);
}

// ---- Plain text ----

/** A field as `visibleText` gives it. @param {unknown} value */
function seen(value) {
  return visibleText(textOf(value));
}

/** The text of a field in one line, without what nobody can see. @param {unknown} value */
export function oneLine(value) {
  return seen(value).split(/\s+/).join(" ").trim();
}

/** @param {unknown} value */
function shortLine(value) {
  return cut(oneLine(value), LONGEST_LINE);
}

/** @param {unknown} value */
function countryLine(value) {
  return cut(oneLine(value), LONGEST_COUNTRY);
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
