// @ts-check
// One post as a job board gives it, turned into plain fields.
// The answer is written by strangers. A person reads it, Claude may read it, and the page fills a form with it.
// So a field of the wrong kind counts as missing, and nothing goes over the same text again and again: a post made
// of a million < must not keep the helper busy.

import { visibleText } from "./visible.mjs";

/** @import { Site } from "./boards.mjs" */
/**
 * `board` is the name in the link, not the company's. `country` is a two-letter code in capitals.
 * `closesAt` keeps the board's own offset. `textCut` says that the post goes on.
 * @typedef {{ title: string, company?: string, board: string, place?: string, country?: string,
 *             closesAt?: string, text: string, textCut?: true }} Post
 */
/**
 * `country` is null for a place that says nothing about one, such as "Remote".
 * @typedef {{ name: unknown, country?: string | null }} Place
 */
/** @typedef {{ title: unknown, company?: unknown, places: Place[], closesAt?: unknown, text: string }} Fields */

const LONGEST_LINE = 300;
const LONGEST_TEXT = 50_000;

/** What each board calls its fields, seen in real answers. @type {Record<Site, (job: any) => Fields>} */
const FIELDS = {
  greenhouse: (job) => ({
    title: job.title,
    company: job.company_name,
    places: [{ name: job.location?.name, country: countryInWords(job.location?.name) }],
    closesAt: job.application_deadline,
    // The HTML is escaped once as a whole.
    text: htmlToText(decode(textOf(job.content))),
  }),
  ashby: (job) => ({
    title: job.title,
    places: [job, ...listOf(job.secondaryLocations)].map((place) => ({
      name: place?.location,
      country: ashbyCountry(place?.address?.postalAddress?.addressCountry || place?.address?.addressCountry, place?.location),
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

/** The country in Ashby's address, a name or a code, unless the place names another one. @param {unknown} address @param {unknown} place */
function ashbyCountry(address, place) {
  if (oneLine(address)) return unlessAnother(codeIn(address) ?? countryIn(address), place);
  return countryInWords(place) === null ? null : undefined;
}

/**
 * Lever names one country. It is that of the post's own place, which may stand anywhere in the list.
 * @param {any} job
 * @returns {Place[]}
 */
function leverPlaces(job) {
  const own = oneLine(job.categories?.location);
  const listed = listOf(job.categories?.allLocations).filter(oneLine);
  const names = listed.length ? listed : [job.categories?.location];
  const lines = names.map(oneLine);
  const withCode = lines.includes(own) ? own : lines[0];
  const written = oneLine(job.country);
  const code = codeIn(written);
  return names.map((name, i) => {
    if (!written || lines[i] !== withCode) return { name, country: countryInWords(name) };
    // With a code that we do not know, "Remote" says something, but not what.
    return { name, country: code ? unlessAnother(code, name) : countryIn(name) };
  });
}

/** A two-letter code of a board, in capitals or not. @param {unknown} value */
function codeIn(value) {
  const code = oneLine(value).toUpperCase();
  return COUNTRIES.has(code) ? code : undefined;
}

/** The board's own country, unless the place names another one. @param {string | undefined} code @param {unknown} place */
function unlessAnother(code, place) {
  return code && !namesAnother(place, code) ? code : undefined;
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
  return {
    title,
    ...(company && { company }),
    board,
    ...(place && { place }),
    ...(country && { country }),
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

/** The one that all of them are, or undefined. null does not count. @param {(string | null | undefined)[]} all */
function theOnly(all) {
  const [first, ...others] = all.filter((each) => each !== null);
  return others.every((each) => each === first) ? first : undefined;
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

/**
 * More names beside those of Intl in English and Korean: ISO writes some countries in another way, some have an older
 * or a shorter name.
 * @type {Record<string, string[]>}
 */
const MORE_NAMES = {
  AE: ["uae"],
  AU: ["호주"],
  BA: ["bosnia"],
  CI: ["ivory coast"],
  CV: ["cabo verde"],
  CZ: ["czech republic"],
  GB: [
    ...["uk", "britain", "great britain", "england", "scotland", "wales", "northern ireland"],
    ...["잉글랜드", "스코틀랜드", "웨일스", "북아일랜드"],
  ],
  HK: ["hong kong", "hongkong", "홍콩"],
  KR: ["korea", "republic of korea", "한국", "남한"],
  MM: ["myanmar", "burma"],
  MO: ["macau", "macao", "마카오"],
  NL: ["holland"],
  PN: ["pitcairn"],
  PS: ["palestine", "팔레스타인"],
  RU: ["russian federation"],
  SA: ["사우디"],
  SK: ["slovak republic"],
  SY: ["syrian arab republic"],
  SZ: ["swaziland"],
  TF: ["french southern territories"],
  TL: ["east timor"],
  TR: ["turkey", "터키"],
  TW: ["타이완"],
  US: ["usa", "us", "united states of america"],
  VA: ["holy see"],
  VN: ["vietnam", "viet nam"],
  ZA: ["남아공"],
};

/**
 * Names that are no answer but count against every country except these: one that two countries have, a part of a
 * country or of its name, a code. Georgia is a state too, and Kosovo has no code of ISO. What a country calls itself
 * belongs here as well: `ownName` knows one language of each, and here are names in a second one.
 */
const NO_ANSWERS = Object.entries({
  georgia: ["GE", "US"],
  조지아: ["GE", "US"],
  congo: ["CD", "CG"],
  콩고: ["CD", "CG"],
  "virgin islands": ["VG", "VI"],
  버진아일랜드: ["VG", "VI"],
  bonaire: ["BQ"],
  kosovo: ["XK"],
  lao: ["LA"],
  macedonia: ["MK"],
  마케도니아: ["MK"],
  "st. vincent": ["VC"],
  can: ["CA"],
  dprk: ["KP"],
  drc: ["CD"],
  gb: ["GB"],
  hk: ["HK"],
  ksa: ["SA"],
  prc: ["CN"],
  rok: ["KR"],
  belgien: ["BE"],
  belgique: ["BE"],
  suisse: ["CH"],
  svizzera: ["CH"],
  中國: ["CN"],
  algérie: ["DZ"],
  香港: ["HK"],
  éire: ["IE"],
  maroc: ["MA"],
  澳門: ["MO"],
  澳门: ["MO"],
  srbija: ["RS"],
  tunisie: ["TN"],
  台湾: ["TW"],
  // Not its own names, but those of its two neighbours.
  "états-unis": ["US"],
  "estados unidos": ["US"],
});

/** Parts of the world. A job there may lie in any of their countries, so they count against each one. */
const REGIONS = (
  "eu|eea|european union|europe|emea|dach|nordics|scandinavia|benelux|baltics|africa|middle east|mena|asia|apac|japac|asean|" +
  "anz|oceania|americas|north america|latin america|south america|central america|latam|amer|caribbean|worldwide|global|" +
  "유럽|아프리카|아시아|아태|동남아|아메리카|북미|남미|글로벌|전세계|전 세계"
).split("|");

/** Stands for a region where the code of a country would stand. No country has it. */
const REGION = "ZZ\0";

/**
 * Places with the name of a country or a region that lies elsewhere, or with a word that is one in another language, as
 * "island" is Iceland. They count as no country.
 */
const NO_COUNTRIES = (
  "new mexico|new jersey|jersey city|new england|new south wales|panama city|south jordan|west jordan|" +
  "port of spain|fort-de-france|inner mongolia|benin city|niger state|jamaica plain|new holland|new britain|" +
  "can tho|global city|avenue of the americas|island|maurice|saint-martin|nijar|" +
  "뉴멕시코|뉴저지|로드아일랜드|롱아일랜드|가나가와|가나자와"
).split("|");

/** Each way to write the "and" within a name: "Trinidad & Tobago", "Saint Vincent and the Grenadines". */
const AND = / and (?:the )?| ?[&+] ?/g;

/**
 * What `placesIn` writes for each name: the code of its country, in capitals. Behind the codes of a name that is no
 * answer stands a \0, which `seen` leaves in no text.
 */
const NAMES = countryNames();

function countryNames() {
  /** @type {Map<string, string>} */
  const names = new Map();
  /** @param {string | undefined} name @param {string} written */
  const add = (name, written) => name && names.set(searchable(name).replace(AND, " and "), written);
  // What comes later counts: "Panamá" is the English name too.
  for (const code of COUNTRIES) add(ownName(code), `${code}\0`);
  for (const language of ["en", "ko"]) for (const code of COUNTRIES) add(nameIn(language, code), code);
  for (const [code, more] of Object.entries(MORE_NAMES)) for (const name of more) add(name, code);
  for (const [name, codes] of NO_ANSWERS) add(name, codes.map((code) => `${code}\0`).join(""));
  for (const name of REGIONS) add(name, REGION);
  for (const name of NO_COUNTRIES) add(name, name);
  return names;
}

/** What a country calls itself: "Deutschland", "日本". @param {string} code */
function ownName(code) {
  return nameIn(new Intl.Locale(`und-${code}`).maximize().baseName, code);
}

/** @param {string} language @param {string} code */
function nameIn(language, code) {
  // Without "none" some versions of Node give the code itself, and "Toronto, CA" would lie in Canada.
  return new Intl.DisplayNames([language, "en"], { type: "region", fallback: "none" }).of(code);
}

/**
 * Finds a name as words of their own. The longest comes first: Northern Ireland is not Ireland. Korean writes a name and
 * the next word as one, so there it only has to end with a whole letter: \u11a8 to \u11ff are the last signs of one.
 */
const ANY_NAME = new RegExp(
  `(?<![a-z])(?:the )?(${[...NAMES.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.()]/g, "\\$&").replace(/ and /g, `(?:${AND.source})`))
    .join("|")})(?![a-z\\u11a8-\\u11ff])`,
  "g",
);

/** Small letters without accents, and one way to write a space, an apostrophe, "St.", "U.S." and Korea. @param {string} text */
function searchable(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/\u2019/g, "'")
    .replace(/\b(?:saint|st\.)/g, "st")
    .replace(/\b([a-z])\.(?![a-z]{2})/g, "$1")
    .replace(/\bkorea, ?republic of(?! ?[a-z])/g, "korea");
}

const BETWEEN_PLACES = /[;|\u2022\u00b7\u2192/]| (?:or|and|[&+]) /;
const WITHIN_A_PLACE = /[,()[\]]| [-\u2013\u2014] /;
const WAYS_OF_WORKING = new Set(["remote", "hybrid", "on-site", "onsite", "office"]);

/**
 * The places of a text, each as the list of its parts. All is in small letters but the countries, which stand there as
 * their codes, and a part that says only how one works is empty: "Toronto, Canada or Remote" is
 * [["toronto", "CA"], [""]].
 * @param {string} written as `readable` gives it
 */
function placesIn(written) {
  return split(written.replace(ANY_NAME, (_, name) => NAMES.get(name.replace(AND, " and ")) ?? name));
}

/** @param {unknown} text */
function readable(text) {
  return searchable(seen(text).replace(/\n/g, ";"));
}

/** @param {string} written */
function split(written) {
  return written.split(BETWEEN_PLACES).map((place) => place.split(WITHIN_A_PLACE).map(withoutWayOfWorking));
}

/**
 * Whether one of the places is only a list of codes, such as "DE, FR, UK". Beside a town a code may be a state, as in
 * "Dover, DE, US", and in "TX, US" only one of the two is a country.
 * @param {string} written as `readable` gives it
 */
function hasListOfCodes(written) {
  return split(written).some((parts) => {
    const said = parts.filter(Boolean);
    const codes = said.filter((part) => COUNTRIES.has(part.toUpperCase()) || NAMES.has(part));
    return said.every((part) => part.length === 2) && new Set(codes).size > 1;
  });
}

/** @param {string} part */
function withoutWayOfWorking(part) {
  const words = part.split(" ");
  return words.filter((word) => word && !WAYS_OF_WORKING.has(word)).join(" ");
}

/** The countries in a part, as `placesIn` writes them. @param {string} part @returns {string[]} */
function namesIn(part) {
  return part.match(/(?:[A-Z]{2}\0)+|[A-Z]{2}/g) ?? [];
}

/**
 * The country a place names, or undefined. It must be written out: "CA" is a state and a country at once. A wrong
 * country is worse than none, so there is none when the place names two, or a region beside it, or when one of several
 * places names none. "Remote" is no place of its own.
 * @param {unknown} place
 * @returns {string | undefined}
 */
export function countryIn(place) {
  return countryInWords(place) ?? undefined;
}

/** The same, but null when the text says no more than "Remote". @param {unknown} text */
function countryInWords(text) {
  const written = readable(text);
  if (hasListOfCodes(written)) return undefined;
  const places = placesIn(written)
    .map((parts) => parts.filter(Boolean))
    .filter((parts) => parts.length);
  if (!places.length) return null;
  const last = theOnly(places.map((parts) => parts[parts.length - 1]));
  if (!last || !COUNTRIES.has(last)) return undefined;
  // Another name counts wherever it stands: "US only, Canada".
  return places.every((parts) => parts.flatMap(namesIn).every((name) => name.includes(last))) ? last : undefined;
}

/**
 * Whether a place names a region, or a whole part of it is the name of another country than the board's own. Only at the
 * very start a country's name may be a town, when no country follows: "Lebanon, PA".
 * @param {unknown} text
 * @param {string} code
 */
function namesAnother(text, code) {
  const written = readable(text);
  // For these two a list of codes may be one of states: "Remote (CA, NY)".
  if (code !== "US" && code !== "CA" && hasListOfCodes(written)) return true;
  return placesIn(written).some((parts) => {
    const next = parts.slice(1).find(Boolean);
    const mayBeTown = next !== undefined && !namesIn(next).length;
    const isAnother = (/** @type {string} */ part) => namesIn(part)[0] === part && !part.includes(code);
    return parts.some((part, i) => part.includes(REGION) || (isAnother(part) && !(i === 0 && mayBeTown)));
  });
}
