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

/**
 * The signs that show nothing, but say on which side of each other the parts of a line stand: single marks, and signs
 * that open or close a part. keepPairs and keepMarks decide which of them stay.
 */
const DIRECTION_MARKS = "\u061c\u200e\u200f";
const PAIR_SIGNS = "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069";

/**
 * One sign that shows nothing: half of a letter, a character that Unicode says to show as nothing (\p{DI}), a mark
 * around a note between the lines (U+FFF9 to U+FFFB), the place of an object that is not there (U+FFFC) or a combining
 * Japanese voice mark, which many programs draw as nothing behind Chinese and Korean letters and most kana.
 * All but the direction signs is decided in one pass over the text as it came, and both halves of a letter go when
 * something stands between them, so what is left never joins into a new sign that nobody can see.
 */
const UNSEEN = new RegExp(String.raw`(?![\u3164\uffa0${DIRECTION_MARKS}${PAIR_SIGNS}])[\p{Cs}\p{DI}\u3099\u309a\ufff9-\ufffc]`, "gu");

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

const UNSURE_OR_DIRECTION = new RegExp(`[${UNSURE}${DIRECTION_MARKS}${PAIR_SIGNS}]`, "gu");

/**
 * The text with one space for each run of signs that only some programs show. A direction sign does not end a run.
 * @param {string} text
 */
function showGaps(text) {
  let gapEnd = -1;
  return changeSigns(text, UNSURE_OR_DIRECTION, (sign, at) => {
    const inGap = at === gapEnd, unsure = !(DIRECTION_MARKS + PAIR_SIGNS).includes(sign);
    if (inGap || unsure) gapEnd = at + sign.length;
    if (!unsure) return sign;
    return inGap ? "" : " ";
  });
}

// The direction of a line. In one with Arabic or Hebrew letters a phone number or a range of pay turns round without
// its direction signs, and what is stored that way cannot be repaired. So those that are at work in such a line stay.
// AT_WORK cannot say this: it only sees what stands directly beside a sign in the text as it came. Here a sign is judged
// by the signs that stay beside it, on a text that has lost everything else that shows nothing: first the pairs, then
// the marks, for which a sign of a pair counts like any other.
// None stays in front of a combining mark, which belongs to the sign before. Otherwise a new run of marks would begin
// there, and what MARKS and LETTER_MARK_AGAIN allow on one letter would be allowed again behind each direction sign.

const DIRECTION = new RegExp(`[${DIRECTION_MARKS}${PAIR_SIGNS}]`, "g");
const NO_DIRECTION = new RegExp(`[^${DIRECTION_MARKS}${PAIR_SIGNS}]`, "gu");
const COMBINING_MARK = /\p{M}/uy;

/** The end of a line, a letter that runs from right to left or the end of its line, and a sign of a pair or the same. */
const LINE_END = /\n/g;
const LETTER_TO_LEFT = /\n|(?=\p{L})[\p{sc=Arab}\p{sc=Hebr}\p{sc=Syrc}\p{sc=Thaa}\p{sc=Nkoo}\p{sc=Adlm}]/gu;
const PAIR_SIGN = new RegExp(String.raw`[\n${PAIR_SIGNS}]`, "g");

/**
 * A sign that opens a pair, and the one that closes it. U+202D and U+202E are not among them, so they always go: they
 * turn the letters of a word round, and a person would read another word than Claude.
 */
const PAIR = /[\u2066-\u2068]\u2069|[\u202a\u202b]\u202c/;

/** Something to see in a pair. */
const TO_SEE = new RegExp(String.raw`[^\s${DIRECTION_MARKS}]`);

/**
 * The text without the direction signs of all lines that have no letter from right to left, and in the other lines
 * without those that are no pair. A pair opens and closes in the same line, with something to see and no other sign of
 * a pair between. Of two pairs in each other the outer one goes.
 * @param {string} text
 */
function keepPairs(text) {
  let lineEnd = -1, toLeft = false, closing = -1;
  /** @param {number} at */
  const beforeCombiningMark = (at) => isAt(COMBINING_MARK, text, next(NO_DIRECTION, text, at));
  return changeSigns(text, DIRECTION, (sign, at) => {
    if (at > lineEnd) {
      lineEnd = next(LINE_END, text, at);
      toLeft = next(LETTER_TO_LEFT, text, text.lastIndexOf("\n", at) + 1) < lineEnd;
    }
    if (!toLeft) return "";
    if (at === closing || DIRECTION_MARKS.includes(sign)) return sign;
    const other = next(PAIR_SIGN, text, at + 1);
    if (!PAIR.test(sign + text.charAt(other)) || !TO_SEE.test(text.slice(at + 1, other))) return "";
    if (beforeCombiningMark(at) || beforeCombiningMark(other)) return "";
    closing = other;
    return sign;
  });
}

const DIRECTION_MARK = new RegExp(`[${DIRECTION_MARKS}]`, "g");

/** The place behind a letter with all that belongs to it. An emoji with the sign for its form is no letter. */
const BEHIND_LETTER = /(?<=[\p{L}\p{M}\u200c\u200d])(?<![\ufe0e\ufe0f])/uy;

/** What a direction mark goes in front of: another one, a combining mark, and a letter when it stands behind one. */
const ANY_MARK = new RegExp(String.raw`[${DIRECTION_MARKS}\p{M}]`, "uy");
const MARK_OR_LETTER = new RegExp(String.raw`[${DIRECTION_MARKS}\p{M}\p{L}]`, "uy");

/**
 * The text without the direction marks that change nothing: of some in a row all but the last, and all between two
 * letters. The beginning and the end of a line are no letters.
 * @param {string} text
 */
function keepMarks(text) {
  let last = -2, behindLetter = false;
  return changeSigns(text, DIRECTION_MARK, (sign, at) => {
    // Marks in a row all stand behind the same sign.
    if (at !== last + 1) behindLetter = isAt(BEHIND_LETTER, text, at);
    last = at;
    return isAt(behindLetter ? MARK_OR_LETTER : ANY_MARK, text, at + 1) ? "" : sign;
  });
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
 * - some direction signs in a line with Arabic or Hebrew letters: a mark between two letters, the outer one of two pairs
 *   in each other, the signs that turn letters round (U+202D and U+202E), and what stands in front of a combining mark;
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
  return inPieces(keepMarks(keepPairs(showGaps(seen))), BETWEEN_RUNS, (piece) =>
    piece.replace(MARKS, "$1").replace(LETTER_MARK_AGAIN, ""));
}
