// @ts-check
// One post as a job board gives it, turned into plain fields.
// The answer is written by strangers. A person reads it, Claude may read it, and the page fills a form with it.
// So a field of the wrong kind counts as missing, and nothing goes over the same text again and again: a post made
// of a million < must not keep the helper busy.

/** @import { Site } from "./boards.mjs" */
/**
 * `board` is the name in the link, not the company's. `country` is a two-letter code in capitals.
 * `closesAt` keeps the board's own offset. `textCut` says that the post goes on.
 * @typedef {{ title: string, company?: string, board: string, place?: string, country?: string,
 *             closesAt?: string, text: string, textCut?: true }} Post
 */
/** @typedef {{ name: unknown, country?: string }} Place */
/** @typedef {{ title: unknown, company?: unknown, places: Place[], closesAt?: unknown, text: string }} Fields */

const LONGEST_LINE = 300;
const LONGEST_TEXT = 50_000;

/** What each board calls its fields, seen in real answers. @type {Record<Site, (job: any) => Fields>} */
const FIELDS = {
  greenhouse: (job) => ({
    title: job.title,
    company: job.company_name,
    places: [{ name: job.location?.name, country: countryIn(job.location?.name) }],
    closesAt: job.application_deadline,
    // The HTML is escaped once as a whole.
    text: htmlToText(decode(textOf(job.content))),
  }),
  ashby: (job) => ({
    title: job.title,
    places: [job, ...listOf(job.secondaryLocations)].map((place) => ({
      name: place?.location,
      country: countryIn(place?.address?.postalAddress?.addressCountry || place?.address?.addressCountry),
    })),
    text: plainText(job.descriptionPlain),
  }),
  lever: (job) => ({
    title: job.text,
    places: leverPlaces(job),
    text: joined("\n\n", [
      plainText(job.descriptionPlain),
      ...listOf(job.lists).map((list) => joined("\n", [oneLine(list?.text), htmlToText(textOf(list?.content))])),
      plainText(job.additionalPlain),
    ]),
  }),
};

/** Lever names one country, and it is that of the first place. @param {any} job @returns {Place[]} */
function leverPlaces(job) {
  const all = listOf(job.categories?.allLocations);
  const names = all.some(oneLine) ? all : [job.categories?.location];
  const code = textOf(job.country).toUpperCase();
  return names.map((name, i) => ({ name, country: i === 0 && COUNTRIES.has(code) ? code : countryIn(name) }));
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
  const names = new Set(fields.places.map(({ name }) => oneLine(name)).filter(Boolean));
  const place = shortLine([...names].join("; "));
  const country = theOnly(fields.places.map((each) => each.country));
  const closesAt = textOf(fields.closesAt);
  const text = cut(fields.text, LONGEST_TEXT);
  return {
    title,
    ...(company && { company }),
    board,
    ...(place && { place }),
    ...(country && { country }),
    ...(isMoment(closesAt) && { closesAt }),
    text,
    ...(text !== fields.text && { textCut: true }),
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

/** The code that all of them are, or undefined. @param {(string | undefined)[]} codes */
function theOnly(codes) {
  return codes.every((code) => code === codes[0]) ? codes[0] : undefined;
}

/** A day with its time and offset. @param {string} text */
function isMoment(text) {
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,9})?)?(Z|[+-]\d\d:\d\d)$/.test(text) && !Number.isNaN(Date.parse(text));
}

// ---- Plain text ----

/**
 * What nobody can see but Claude would read: control characters except tabs and line breaks, direction marks and
 * the invisible tag letters. A half of a letter goes too, because two halves could become one of these.
 */
const HIDDEN = /[\0-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e007f}\p{Surrogate}]/gu;

/** The text without letters that nobody can see. Every line ends with \n. @param {string} text */
function visible(text) {
  return text.replace(/\r\n?/g, "\n").replace(HIDDEN, "");
}

/** @param {unknown} value */
function oneLine(value) {
  return visible(textOf(value)).split(/\s+/).join(" ").trim();
}

/** @param {unknown} value */
function shortLine(value) {
  return cut(oneLine(value), LONGEST_LINE);
}

/** @param {string} text @param {number} longest */
function cut(text, longest) {
  if (text.length <= longest) return text;
  const halfLetter = /[\ud800-\udbff]/.test(text[longest - 1]);
  return text.slice(0, halfLetter ? longest - 1 : longest).trimEnd();
}

/** @param {unknown} value */
function plainText(value) {
  return tidy(withoutPictures(visible(textOf(value))));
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

/**
 * A pasted picture stands in the text as its data, hundreds of thousands of letters long. It is taken out with one
 * line break before it, except where that would make one word of two lines.
 * @param {string} text
 */
function withoutPictures(text) {
  const kept = [];
  let at = 0;
  for (;;) {
    const start = text.indexOf(PICTURE, at);
    const end = start < 0 ? -1 : text.indexOf("]", start);
    if (end < 0) return kept.join("") + text.slice(at);
    const lineBreakToo = text[start - 1] === "\n" && (text[start - 2] === "\n" || text[end + 1] === "\n");
    kept.push(text.slice(at, lineBreakToo ? start - 1 : start));
    at = end + 1;
  }
}

// ---- HTML ----

const ENTITIES = new Map(
  Object.entries({
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "\u2013", mdash: "\u2014",
    lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", bull: "\u2022", middot: "\u00b7",
    hellip: "\u2026", trade: "\u2122", reg: "\u00ae", copy: "\u00a9", euro: "\u20ac", pound: "\u00a3",
  }),
);

/** Reads each entity once. One we do not know stays as it is. @param {string} text */
function decode(text) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (written, decimal, hex, name) => {
    if (name) return ENTITIES.get(name) ?? written;
    const number = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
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

  /** @param {string} piece */
  const write = (piece) => {
    const text = visible(decode(piece)).replace(/[ \t\n\f\u00a0]+/g, " ");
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
    write(html.slice(at, tag?.index));
    if (!tag) break;

    const end = tag[1] === "!--" ? endOfComment(html, tag.index) : endOfTag(html, tags.lastIndex);
    if (end < 0) break;
    at = end + 1;

    const closes = tag[1].startsWith("/");
    const name = tag[1].slice(closes ? 1 : 0).toLowerCase();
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
  return tidy(withoutPictures(out.join("").replace(/ {2,}/g, " ")));
}

/** Where the > of a tag stands, or -1. A > inside a quoted value is not its end. @param {string} html @param {number} from */
function endOfTag(html, from) {
  const signs = />|=\s*(["'])/g;
  signs.lastIndex = from;
  for (;;) {
    const sign = signs.exec(html);
    if (!sign) return -1;
    if (!sign[1]) return sign.index;
    const close = html.indexOf(sign[1], signs.lastIndex);
    if (close < 0) return -1;
    signs.lastIndex = close + 1;
  }
}

/** Where the last > of a comment stands, or -1. "<!-->" is a whole one. @param {string} html @param {number} from */
function endOfComment(html, from) {
  const end = html.indexOf("-->", from + 2);
  return end < 0 ? -1 : end + 2;
}

// ---- Countries ----

/** The two-letter codes of ISO 3166-1. */
const COUNTRIES = new Set(
  (
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
    "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
    "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
    "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
    "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
  ).split(" "),
);

/** Each country's code by its names in small letters. Georgia is not here, because it is a state more often. */
const CODES = codesByName();

function codesByName() {
  const names = new Intl.DisplayNames("en", { type: "region" });
  const codes = new Map([...COUNTRIES].map((code) => [String(names.of(code)).toLowerCase(), code]));
  codes.delete("georgia");
  const more = {
    US: ["usa", "us", "u.s.", "united states of america"],
    GB: ["uk", "u.k.", "great britain", "england", "scotland", "wales", "northern ireland"],
    KR: ["korea", "republic of korea"],
    CZ: ["czech republic"],
    TR: ["turkey"],
    AE: ["uae"],
    HK: ["hong kong"],
    MO: ["macau"],
    VN: ["vietnam"],
    NL: ["holland"],
  };
  for (const [code, all] of Object.entries(more)) for (const name of all) codes.set(name, code);
  return codes;
}

/**
 * More names that count against another country and are no answer themselves. ISO writes some countries in another way
 * than Intl, some have an older or a shorter name, and Kosovo has no code of ISO. Georgia is the state or the country,
 * so it goes with no other country than the United States.
 */
const MORE_NAMES = Object.entries({
  US: ["georgia"],
  BA: ["bosnia"],
  BQ: ["bonaire"],
  CD: ["congo"],
  CI: ["cote d'ivoire", "ivory coast"],
  CV: ["cabo verde"],
  LA: ["lao"],
  MM: ["myanmar", "burma"],
  MO: ["macao"],
  PN: ["pitcairn"],
  PS: ["palestine"],
  RU: ["russian federation"],
  SK: ["slovak republic"],
  SY: ["syrian arab republic"],
  SZ: ["swaziland"],
  TF: ["french southern territories"],
  TL: ["east timor"],
  VA: ["holy see"],
  VC: ["st. vincent"],
  VI: ["virgin islands"],
  VN: ["viet nam"],
  XK: ["kosovo"],
});

/** Places with the name of a country that lies elsewhere. They count as no country. */
const NO_COUNTRIES =
  "new mexico|new jersey|jersey city|new england|new south wales|panama city|south jordan|west jordan|" +
  "port of spain|fort-de-france";

/** Every name to look for within a place, written as `searchable` writes it. @type {Map<string, string | undefined>} */
const NAMES = new Map([
  ...[...CODES].map(([name, code]) => /** @type {const} */ ([searchable(name), code])),
  ...MORE_NAMES.flatMap(([code, names]) => names.map((name) => /** @type {const} */ ([searchable(name), code]))),
  ...NO_COUNTRIES.split("|").map((name) => /** @type {const} */ ([name, undefined])),
]);

/** Finds a name as words of their own. The longest comes first: Northern Ireland is not Ireland. */
const ANY_NAME = new RegExp(
  `(?<![a-z])(?:${[...NAMES.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[^a-z ]/g, "\\$&"))
    .join("|")})(?![a-z])`,
  "g",
);

/** Small letters without accents, and one way to write a space, "and", "St." and "U.S.". @param {string} text */
function searchable(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .replace(/\b(?:saint|st\.)/g, "st")
    .replace(/\b([a-z])\.(?![a-z]{2})/g, "$1");
}

const WAYS_OF_WORKING = new Set(["remote", "hybrid", "on-site", "onsite", "office"]);

/**
 * The country a place names, or undefined. It must be written out: "CA" is a state and a country at once. A wrong
 * country is worse than none, so there is none when the place names two or when one of several places names none.
 * @param {unknown} place
 * @returns {string | undefined}
 */
export function countryIn(place) {
  const text = visible(textOf(place));
  const places = text.split(/[;|\u2022\u00b7\u2192\n\u2028\u2029]|\sor\s/i).filter((each) => each.trim());
  const country = theOnly(places.map(countryOfOne));
  if (!country) return undefined;
  // Another name counts wherever it stands: "US only, Canada".
  const found = searchable(text).match(ANY_NAME) ?? [];
  return found.every((name) => (NAMES.get(name) ?? country) === country) ? country : undefined;
}

/** The country that stands last in a place, as a whole part. @param {string} place */
function countryOfOne(place) {
  // "London / Paris, France" are two places, "Remote / Canada" is one.
  const pieces = place.split(/\s\/\s/).map(partsOf).filter((parts) => parts.length);
  return theOnly(pieces.map((parts) => CODES.get(parts[parts.length - 1])));
}

/** The parts of a place in small letters, without the words about the way of working. @param {string} place */
function partsOf(place) {
  return place.split(/[,/()[\]]|\s[-\u2013\u2014]\s/).map(withoutWayOfWorking).filter(Boolean);
}

/** @param {string} part */
function withoutWayOfWorking(part) {
  const words = part.toLowerCase().split(/\s+/);
  return words.filter((word) => word && !WAYS_OF_WORKING.has(word)).join(" ");
}
