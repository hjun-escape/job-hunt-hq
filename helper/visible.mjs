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

/** One letter of the ten scripts that these viramas belong to. */
const INDIAN_LETTER = String.raw`(?=\p{L})[\p{sc=Deva}\p{sc=Beng}\p{sc=Guru}\p{sc=Gujr}\p{sc=Orya}\p{sc=Taml}\p{sc=Telu}\p{sc=Knda}\p{sc=Mlym}\p{sc=Sinh}]`;

/**
 * Where a sign that shows nothing itself changes how the signs beside it look, so that it stays. Every neighbour named
 * here stays as well, so a second run finds the kept sign in the same place. Only MARKS can still cut a mark named
 * here, and then it takes the joiner beside that mark along.
 */
const AT_WORK = [
  // U+FE0F directly behind an emoji, and inside a keycap (1, U+FE0F, U+20E3).
  String.raw`\p{Extended_Pictographic}\ufe0f`,
  String.raw`[0-9#*]\ufe0f(?=\u20e3)`,
  // U+200D between two emoji, the first of them with one U+FE0F or one skin tone at most.
  String.raw`\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?\u200d(?=\p{Extended_Pictographic})`,
  // One U+200C between two Arabic letters, as Persian words have it. The first may carry two marks.
  String.raw`(?!\p{DI})\p{sc=Arabic}(?:(?![\p{DI}\u3099\u309a])\p{M}){0,2}\u200c(?=(?!\p{DI})\p{sc=Arabic})`,
  // One U+200C or U+200D right behind a virama.
  String.raw`[${VIRAMA}][\u200c\u200d]`,
  // One U+200C or U+200D between a letter and a virama: Bengali writes the word for RAM with either of them.
  String.raw`${INDIAN_LETTER}[\u200c\u200d](?=[${VIRAMA}])`,
  // One U+200C between a Khmer sign that changes the letter (U+17C9, U+17CA) and a sign above it.
  String.raw`[\u17c9\u17ca]\u200c(?=[\u17b6-\u17ba\u17be\u17c6\u17d0])`,
  // One combining Japanese voice mark (U+3099, U+309A) right behind a letter that it changes.
  String.raw`[${WITH_3099}]\u3099`,
  String.raw`[${WITH_309A}]\u309a`,
].join("|");

/**
 * One sign that shows nothing: half of a letter, a character that Unicode says to show as nothing (\p{DI}), a mark
 * around a note between the lines (U+FFF9 to U+FFFB), the place of an object that is not there (U+FFFC) or a combining
 * Japanese voice mark, which many programs draw as nothing behind Chinese and Korean letters and most kana.
 * All is decided in one pass over the text as it came, and both halves of a letter go when something stands between
 * them, so what is left never joins into a new sign that nobody can see.
 */
const UNSEEN = new RegExp(String.raw`(?![\u3164\uffa0])[\p{Cs}\p{DI}\u3099\u309a\ufff9-\ufffc](?<!${AT_WORK})`, "gu");

/**
 * Signs that some programs show as a gap or a box, and others not at all: control characters except tab and line
 * break, two empty Korean letters, and private use. What a private-use sign shows is up to the font, so no list of
 * the ones that show nothing can be complete.
 */
const UNSURE = /[\0-\x08\x0e-\x1f\x7f-\x9f\u3164\uffa0\p{Co}]/gu;

/**
 * What is too much of a run of them: all behind the first one. This pattern and MARKS take up to a thousand signs in
 * one step. One that repeats without an end runs out of stack over millions of signs, and one sign at a time is slow.
 */
const UNSURE_AGAIN = new RegExp(`(?<=${UNSURE.source})${UNSURE.source}{1,1000}`, "gu");

/**
 * A run of marks. The first 30, with the joiners between them, are the group and stay; what is behind them is found in
 * steps, and goes. This is the limit of Unicode's own "Stream-Safe Text Format": no language needs more, and to bring a
 * long run to one form takes minutes. A run is taken once, from its first mark: to look back over 30 marks from every
 * sign takes more than a second when a text has many runs just below the limit.
 */
const MARKS = /(?<!\p{M}[\u200c\u200d]?)((?:\p{M}[\u200c\u200d]?){1,29}\p{M}?)|(?<=\p{M}[\u200c\u200d]?)[\p{M}\u200c\u200d]{1,1000}/gu;

/** How many characters limitMarks looks through at a time. */
export const PIECE = 100_000;

/** Where a text can be cut without cutting a run of marks: in front of a sign that is no mark and no joiner. */
const CUT = /[^\p{M}\u200c\u200d]/gu;

/**
 * The text with at most 30 marks in a run, made in one piece after the other. Node keeps a list of all that a replace
 * with "$1" finds, and twenty million letters with one mark each are too many for it: the whole program ends, and no
 * catch helps. Where there is no place to cut, the text is one long run, in which MARKS finds little.
 * @param {string} text
 * @returns {string}
 */
function limitMarks(text) {
  const pieces = [];
  for (let from = 0; from < text.length; ) {
    CUT.lastIndex = from + PIECE;
    const to = CUT.exec(text)?.index ?? text.length;
    pieces.push(text.slice(from, to).replace(MARKS, "$1"));
    from = to;
  }
  return pieces.join("");
}

/**
 * The text without what nobody can see. Every line break becomes \n, and signs that only some programs show become
 * one space for each run, so that two words never become one.
 * Lost on purpose: the flags of England, Scotland and Wales, which become a black flag; private-use signs, such as the
 * Apple logo or an icon; a combining Japanese voice mark behind any other letter than those above, which some programs
 * draw; the joiner behind the Arabic letter heh at the end of a word, and those of Javanese, Balinese and Mongolian;
 * and marks above 30 on one letter. A pattern of ordinary spaces is not touched.
 * Tried with sixty million characters of each kind. A much longer text can use up the memory, which ends the program.
 * @param {string} text
 * @returns {string}
 */
export function visibleText(text) {
  const seen = text.replace(LINE_BREAK, "\n").replace(UNSEEN, "").replace(UNSURE_AGAIN, "").replace(UNSURE, " ");
  return limitMarks(seen);
}
