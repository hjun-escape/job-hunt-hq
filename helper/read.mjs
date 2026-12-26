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

/** How many signs go through visibleText at once. It throws on more than four million marks in a row. */
const PIECE = 1_000_000;

/**
 * A field as `visibleText` gives it, however long it is. A piece ends before a space, where nothing is cut that belongs
 * together. Only a million signs without a space are cut in their middle, and at worst an emoji there falls apart.
 * @param {unknown} value
 */
function seen(value) {
  let rest = textOf(value);
  let before = "";
  while (rest.length > PIECE) {
    const space = rest.lastIndexOf(" ", PIECE);
    const end = space > 0 ? space : PIECE;
    before += visibleText(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return visibleText(before + rest);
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
  return tidy(withoutPictures(seen(value)));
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

/** The data of a picture ends at the next ], or before the first space when the ] is missing. */
const PICTURE = String.raw`\[data:image/(?:\]|[^\s\]]+\]?)`;
const PICTURES = new RegExp(String.raw`(?:(?<=\n)\n)?${PICTURE}|\n${PICTURE}(?=\n)`, "g");

/**
 * A pasted picture stands in the text as its data, hundreds of thousands of letters long. It is taken out with one
 * line break before it, except where that would make one word of two lines.
 * @param {string} text
 */
function withoutPictures(text) {
  return text.replace(PICTURES, "");
}

// ---- HTML ----

const ENTITIES = new Map(
  Object.entries({
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "\u2013", mdash: "\u2014",
    lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", bull: "\u2022", middot: "\u00b7",
    hellip: "\u2026", trade: "\u2122", reg: "\u00ae", copy: "\u00a9", euro: "\u20ac", pound: "\u00a3",
  }),
);

/** What browsers show for the numbers 128 to 159. A space stands where they have no sign. */
const WINDOWS_1252 =
  "\u20ac \u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152 \u017d " +
  " \u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153 \u017e\u0178";

/** Reads each entity once. One we do not know stays as it is. @param {string} text */
function decode(text) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (written, decimal, hex, name) => {
    if (name) return ENTITIES.get(name) ?? written;
    const number = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
    if (number >= 128 && number <= 159) return WINDOWS_1252[number - 128].trim();
    const isLetter = number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff);
    return isLetter ? String.fromCodePoint(number) : written;
  });
}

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

/** What stands inside is not text. The pattern finds its end. */
const NOT_TEXT = new Map([
  ["script", /<\/script[\s/>]/gi],
  ["style", /<\/style[\s/>]/gi],
]);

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

  const tags = /<(!--|\/?[a-z][^\s/>]*|[!?/])/gi;
  let at = 0;
  for (;;) {
    tags.lastIndex = at;
    const tag = tags.exec(html);
    line += decode(html.slice(at, tag?.index));
    if (!tag) break;

    const end = endOfTag(tag[1], html, tags.lastIndex);
    if (end < 0) break;
    at = end + 1;

    const closes = tag[1].startsWith("/");
    const name = tag[1].slice(closes ? 1 : 0).toLowerCase();
    if (name === "br" || LINE_BREAKS.has(name)) write();
    if (name === "br") lineBreaks += 1;
    lineBreaks = Math.max(lineBreaks, LINE_BREAKS.get(name) ?? 0);
    if (name === "li") point = !closes;
    if (closes && (name === "ul" || name === "ol")) point = false;

    const inside = closes ? undefined : NOT_TEXT.get(name);
    if (inside) {
      inside.lastIndex = at;
      const close = inside.exec(html);
      if (!close) break;
      at = close.index;
    }
  }
  write();
  return tidy(withoutPictures(out.join("").replace(/ {2,}/g, " ")));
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
  // The end of the tag, or one attribute: up to the quote of its value, or as a whole when it has none.
  const next = /[\s/]*(?:(>)|[^\s/>][^\s/>=]*(?:\s*=\s*(?:(["'])|[^\s>]*))?)/y;
  next.lastIndex = from;
  for (;;) {
    const found = next.exec(html);
    if (!found) return -1;
    const [, end, quote] = found;
    if (end) return next.lastIndex - 1;
    if (!quote) continue;
    const close = html.indexOf(quote, next.lastIndex);
    if (close < 0) return -1;
    next.lastIndex = close + 1;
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
