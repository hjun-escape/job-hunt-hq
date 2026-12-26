// @ts-check
// A job post, an email or a message is written by strangers. Unicode has characters that take no room and show
// nothing, and a whole sentence can be written in them: Claude would read what the person never saw.
// Plain JavaScript with nothing from Node or a browser: the local helper runs it as it is, the page imports it.

/** Every kind of line break, some of which only some programs show as one. */
const LINE_BREAK = /\r\n|[\r\v\f\x85\u2028\u2029]/g;

/**
 * The kana letters that Unicode also has as one sign with U+3099 or U+309A behind them: か with U+3099 is が. A text in
 * single signs, such as a file name from a Mac, has them apart. The last one is the P of Ainu, which only exists so.
 */
const WITH_3099 = "うかきくけこさしすせそたちつてとはひふへほゝウカキクケコサシスセソタチツテトハヒフヘホワヰヱヲヽ";
const WITH_309A = "はひふへほハヒフヘホㇷ";

/** The viramas, the signs that join two consonants in the scripts of India. */
const VIRAMA = String.raw`\u094d\u09cd\u0a4d\u0acd\u0b4d\u0bcd\u0c4d\u0ccd\u0d4d\u0dca`;

/** One sign of the ten scripts that these viramas belong to. */
const INDIAN = String.raw`[\p{sc=Deva}\p{sc=Beng}\p{sc=Guru}\p{sc=Gujr}\p{sc=Orya}\p{sc=Taml}\p{sc=Telu}\p{sc=Knda}\p{sc=Mlym}\p{sc=Sinh}]`;

/**
 * Where a sign that shows nothing itself changes how the signs beside it look, so that it stays. Every neighbour named
 * here stays as well, so a second run finds the kept sign in the same place. Two patterns can still cut a mark named
 * here. MARKS takes the joiner beside that mark along, and also one behind the last mark that it leaves.
 * LETTER_MARK_AGAIN only cuts small letters, which no joiner needs. A direction sign is never a neighbour here.
 */
const AT_WORK = [
  // U+FE0F or U+FE0E directly behind an emoji, for its coloured or its plain form, and U+FE0F inside a keycap (1,
  // U+FE0F, U+20E3).
  String.raw`\p{Extended_Pictographic}[\ufe0e\ufe0f]`,
  String.raw`[0-9#*]\ufe0f(?=\u20e3)`,
  // U+200D between two emoji, the first of them with one U+FE0F or one skin tone at most.
  String.raw`\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?\u200d(?=\p{Extended_Pictographic})`,
  // One U+200C between two Arabic letters, as Persian words have it. The first may carry two marks. To type it twice is
  // a common slip, so one of up to a thousand in a row stays, the last.
  String.raw`(?!\p{DI})\p{sc=Arabic}(?:(?![\p{DI}\u3099\u309a])\p{M}){0,2}\u200c{1,1000}(?=(?!\p{DI})\p{sc=Arabic})`,
  // One U+200C or U+200D right behind a virama.
  String.raw`[${VIRAMA}][\u200c\u200d]`,
  // One U+200C or U+200D between a letter and a combining mark of these scripts. Bengali writes the word for RAM with
  // either of them, and app begins with one in Marathi and in Gujarati.
  String.raw`(?=\p{L})${INDIAN}[\u200c\u200d](?=(?=\p{M})${INDIAN})`,
  // One U+200C between a Khmer sign that changes the letter (U+17C9, U+17CA) and a sign above it.
  String.raw`[\u17c9\u17ca]\u200c(?=[\u17b6-\u17ba\u17be\u17c6\u17d0])`,
  // One combining Japanese voice mark (U+3099, U+309A) right behind a letter that it changes.
  String.raw`[${WITH_3099}]\u3099`,
  String.raw`[${WITH_309A}]\u309a`,
].join("|");

/** The place right behind a sign that is at work. */
const BEHIND_AT_WORK = new RegExp(`(?<=${AT_WORK})`, "uy");

/** The signs that show nothing, but say on which side of each other the parts of a line stand. */
const DIRECTION_SIGNS = "\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069";

/**
 * One sign that shows nothing: half of a letter, a character that Unicode says to show as nothing (\p{DI}), a mark
 * around a note between the lines (U+FFF9 to U+FFFB), the place of an object that is not there (U+FFFC) or a combining
 * Japanese voice mark, which many programs draw as nothing behind Chinese and Korean letters and most kana.
 * All but the direction signs is decided in one pass over the text as it came, and both halves of a letter go when
 * something stands between them, so what is left never joins into a new sign that nobody can see.
 */
const UNSEEN = new RegExp(String.raw`(?![\u3164\uffa0${DIRECTION_SIGNS}])[\p{Cs}\p{DI}\u3099\u309a\ufff9-\ufffc]`, "gu");

/**
 * Signs that some programs show as a gap or a box, and others not at all: control characters except tab and line
 * break, the empty Braille sign, two empty Korean letters, and private use. What a private-use sign shows is up to the
 * font, so no list of the ones that show nothing can be complete.
 */
const UNSURE = String.raw`\0-\x08\x0e-\x1f\x7f-\x9f\u2800\u3164\uffa0\p{Co}`;

/**
 * A run of marks. The first 30, with the joiners between them, are the group and stay; what is behind them is found in
 * steps, and goes. This is the limit of Unicode's own "Stream-Safe Text Format": no language needs more, and to bring a
 * long run to one form takes minutes. A run is taken once, from its first mark: to look back over 30 marks from every
 * sign takes about twenty to eighty times as long when a text has many runs just below the limit. A step has up to a
 * thousand signs. Without an end it runs out of stack over millions of signs, and one sign at a time takes several
 * times as long.
 */
const MARKS = /(?<!\p{M}[\u200c\u200d]?)((?:\p{M}[\u200c\u200d]?){1,29}\p{M}?)|(?<=\p{M}[\u200c\u200d]?)[\p{M}\u200c\u200d]{1,1000}/gu;

/**
 * The small letters that Unicode also has as marks, of the three scripts that have enough of them to write a sentence:
 * Latin, Cyrillic and Glagolitic. The ranges have gaps, in which there is no mark.
 */
const LETTER_MARK = String.raw`(?=\p{M})[\u0363-\u036f\u1abf\u1ac0\u1acc-\u1ace\u1dca\u1dd3-\u1df4\u2de0-\u2dff\ua674-\ua67b\ua69e\ua69f\u{1e000}-\u{1e02a}\u{1e08f}]`;

/**
 * Such a letter behind three others in the same run of marks. Old spellings set one or two above a letter. Thirty are
 * a whole sentence, which some programs show as a single box. A run is short here, because MARKS has cut it, and no
 * joiner in it needs such a letter to stay.
 */
const LETTER_MARK_AGAIN = new RegExp(String.raw`${LETTER_MARK}(?<=(?:${LETTER_MARK}(?:(?!${LETTER_MARK})[\p{M}\u200c\u200d])*){4})`, "gu");

/** How many characters inPieces takes at a time. */
export const PIECE = 100_000;

/** Every place in a text but the one between the two halves of a letter. */
const BETWEEN_SIGNS = /(?<![\ud800-\udbff])|(?![\udc00-\udfff])/g;

/** Where a text can be cut without cutting a run of marks: in front of a sign that is no mark and no joiner. */
const BETWEEN_RUNS = /[^\p{M}\u200c\u200d]/gu;

/**
 * Where a pattern is found next from a place on, or the end of the text.
 * @param {RegExp} pattern Must be global.
 * @param {string} text
 * @param {number} from
 */
function next(pattern, text, from) {
  pattern.lastIndex = from;
  return pattern.exec(text)?.index ?? text.length;
}

/**
 * Whether a pattern is found right at a place.
 * @param {RegExp} pattern Must be sticky.
 * @param {string} text
 * @param {number} at
 */
function isAt(pattern, text, at) {
  pattern.lastIndex = at;
  return pattern.test(text);
}

/**
 * Changes a text in one piece after the other, for two reasons. Node keeps a list of all that a replace with "$1" or
 * with a function finds, and twenty million letters with one mark each are too many for it: the whole program ends, and
 * no catch helps. And Safari gives a search up after a certain amount of work, without an error: a hidden sentence
 * behind a million Persian letters would come back as it was.
 * @param {string} text
 * @param {RegExp} cut Finds the next place where the text can be cut. Where there is none, the rest is one piece.
 * @param {(piece: string, from: number) => string} change
 * @returns {string}
 */
function inPieces(text, cut, change) {
  const pieces = [];
  for (let from = 0; from < text.length; ) {
    const to = next(cut, text, from + PIECE);
    pieces.push(change(text.slice(from, to), from));
    from = to;
  }
  return pieces.join("");
}

/**
 * Changes single signs of a text.
 * @param {string} text
 * @param {RegExp} signs
 * @param {(sign: string, at: number) => string} change Is asked for each sign, from the first to the last.
 */
function changeSigns(text, signs, change) {
  return inPieces(text, BETWEEN_SIGNS, (piece, from) => piece.replace(signs, (sign, at) => change(sign, from + at)));
}

const UNSURE_OR_DIRECTION = new RegExp(`[${UNSURE}${DIRECTION_SIGNS}]`, "gu");

/**
 * The text with one space for each run of signs that only some programs show. A direction sign does not end a run.
 * @param {string} text
 */
function showGaps(text) {
  let gapEnd = -1;
  return changeSigns(text, UNSURE_OR_DIRECTION, (sign, at) => {
    const inGap = at === gapEnd, unsure = !DIRECTION_SIGNS.includes(sign);
    if (inGap || unsure) gapEnd = at + sign.length;
    if (!unsure) return sign;
    return inGap ? "" : " ";
  });
}

// The direction of a line. Its signs can show a person "Never ... Always" where Claude reads "Always ... Never", and
// every rule for which of them may stay had ways round it. Only one thing is lost without them: a phone number or a range
// of pay behind an Arabic or Hebrew word turns round, and what is stored that way cannot be repaired. So all of them go,
// in every line, and one U+200E is put in front of a number when
// - the letter before it runs from right to left, with no line end between them;
// - a direction sign stood between that letter and the last digit;
// - it is more than bare digits, which never turn round.
// A number begins with what stands directly in front of its first digit without a space, such as a plus sign or a
// bracket, and ends with the last digit before the next letter.
// Nobody can be fooled with this. U+200E runs from left to right, as the box does in which a text is shown. So no word
// that runs so leaves the level of the box: such words keep their order, and what stands between two of them stays there.
// All else looks as if it had been typed without a hidden sign, but for the side of the number on which an Arabic or
// Hebrew word stands.
// The mark never stands in front of a combining mark, where a new run of marks would begin for MARKS.

const DIRECTION = new RegExp(`[${DIRECTION_SIGNS}]`, "g");

/** The place in front of each letter and each line end. A number belongs to the part that the letter before it begins. */
const BETWEEN_PARTS = /(?=[\p{L}\p{Nl}\n])/gu;

/** A letter in the ranges that Unicode keeps for scripts from right to left, at the beginning of a part. */
const TO_LEFT = /^(?=[\p{L}\p{Nl}])[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

const DIGIT = /\p{Nd}/gu;
const NO_DIGIT = /\P{Nd}/gu;
const SPACE = /\s/g;

/** What a number can begin with: a digit or a sign that shows something, but no letter, space or combining mark. */
const FIRST_SIGN = /[^\s\p{L}\p{Nl}\p{M}\u200c\u200d]/gu;

/**
 * The place behind a U+200C that AT_WORK only keeps for the Arabic digit or sign behind it. With U+200E between them
 * a second run would take it out, so there a number gets no mark.
 */
const BEHIND_HALF_SPACE = new RegExp(`(?<=[^${VIRAMA}]\u200c)`, "uy");

/**
 * The part without direction signs, and with one U+200E when its number needs it.
 * @param {string} part A letter, a line end or the beginning of the text, with all up to the next part.
 */
function markNumber(part) {
  const text = part.replace(DIRECTION, "");
  if (!TO_LEFT.test(part) || next(DIGIT, part, next(DIRECTION, part, 0)) === part.length) return text;
  const digit = next(DIGIT, text, 0);
  let behindSpace = 0;
  for (let space = next(SPACE, text, 0); space < digit; space = next(SPACE, text, behindSpace)) behindSpace = space + 1;
  const start = next(FIRST_SIGN, text, behindSpace);
  const isBare = next(DIGIT, text, next(NO_DIGIT, text, start)) === text.length;
  return isBare || isAt(BEHIND_HALF_SPACE, text, start) ? text : `${text.slice(0, start)}\u200e${text.slice(start)}`;
}

/**
 * The text without direction signs, but for one U+200E in front of each number that needs it.
 * @param {string} text
 */
function markNumbers(text) {
  return inPieces(text, BETWEEN_PARTS, (piece) =>
    next(DIRECTION, piece, 0) === piece.length ? piece : piece.split(BETWEEN_PARTS).map(markNumber).join(""));
}

/**
 * The text without what nobody can see. Every line break becomes \n, and signs that only some programs show become
 * one space for each run, so that two words never become one.
 * Lost on purpose, although a person can see the difference:
 * - the flags of England, Scotland and Wales, which become a black flag;
 * - private-use signs, such as the Apple logo or an icon, and the width of a gap in empty Braille signs;
 * - a combining Japanese voice mark behind any other letter than those above, which some programs draw;
 * - the joiner behind an Arabic letter at the end of a word, such as heh, those of Syriac, N'Ko, Javanese, Balinese and
 *   Mongolian, and one between two Indian marks, the first of which is no virama;
 * - the form of a Chinese character that U+E0100 to U+E01EF pick. Some Japanese names have them, but whole sentences are
 *   hidden in them as well;
 * - the forms that U+180B to U+180F pick in Mongolian, and U+FE00 to U+FE0F behind any other sign than an emoji;
 * - where a hidden sign lets a line break or not, such as a soft hyphen;
 * - the direction of everything but a number behind an Arabic or Hebrew word. A full stop or a bracket can stand at the
 *   other end of such a phrase, and names in it stand as if they had been typed without a hidden sign;
 * - the order of a number that U+200E does not hold: one in Arabic digits with spaces or hyphens, or with an Arabic
 *   question mark or a Hebrew hyphen in it;
 * - marks above 30, and small letters above three, on one letter.
 * Not touched: a pattern of ordinary spaces, and a sign that Unicode has not given out yet. Some of those show only a
 * gap, such as U+0E00, but others are new emoji that this program does not know yet.
 * Tried with sixty million characters of each kind in Node, and with twenty million in Safari's engine. A much longer
 * text can use up the memory, which ends the program.
 * @param {string} text
 * @returns {string}
 */
export function visibleText(text) {
  const lines = text.replace(LINE_BREAK, "\n");
  const seen = changeSigns(lines, UNSEEN, (sign, at) => isAt(BEHIND_AT_WORK, lines, at + sign.length) ? sign : "");
  return inPieces(markNumbers(showGaps(seen)), BETWEEN_RUNS, (piece) =>
    piece.replace(MARKS, "$1").replace(LETTER_MARK_AGAIN, ""));
}
