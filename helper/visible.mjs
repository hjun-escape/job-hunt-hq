// @ts-check
// A job post, an email or a message is written by strangers. Unicode has characters that take no room and show
// nothing, and a whole sentence can be written in them: Claude would read what the person never saw.
// Plain JavaScript with nothing from Node or a browser: the local helper runs it as it is, the page imports it.

/**
 * The twelve signs that only say in which direction the parts of a line run. With them a person can be shown "Never ...
 * Always" where Claude reads "Always ... Never". To take them out helps only where the text is shown after it went
 * through visibleText: whoever is shown it as it came still reads it turned round. All twelve go, because every rule for
 * which of them may stay had ways round it or cut ordinary Arabic and Hebrew sentences in two.
 */
const DIRECTION = String.raw`\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069`;

/**
 * What goes before anything else is looked at, so that a text comes out the same with and without it: the direction
 * signs, and half of a letter. Both in one pass over the text as it came. If the direction signs went first, two halves
 * with one between them would join into a letter that nobody has seen.
 */
const FIRST = new RegExp(String.raw`[${DIRECTION}\p{Cs}]`, "gu");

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
 * LETTER_MARK_AGAIN only cuts small letters, which no joiner needs.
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
  // One Syriac mark for an abbreviation (U+070F), in front of a Syriac letter. It draws a line over the letters.
  String.raw`\u070f(?=(?=\p{L})\p{sc=Syrc})`,
].join("|");

/** The place right behind a sign that is at work. */
const BEHIND_AT_WORK = new RegExp(`(?<=${AT_WORK})`, "uy");

/**
 * One sign that shows nothing: a character that Unicode says to show as nothing (\p{DI}), a mark around a note between
 * the lines (U+FFF9 to U+FFFB), the place of an object that is not there (U+FFFC), a combining Japanese voice mark,
 * which many programs draw as nothing behind Chinese and Korean letters and most kana, or the Syriac mark for an
 * abbreviation, which without a Syriac letter behind it only turns a line round, as a direction sign does.
 * All is decided in one pass.
 */
const UNSEEN = /(?![\u3164\uffa0])[\p{DI}\u070f\u3099\u309a\ufff9-\ufffc]/gu;

/**
 * Signs that some programs show as a gap or a box, and others not at all: control characters except tab and line
 * break, the empty Braille sign, two empty Korean letters, and private use. What a private-use sign shows is up to the
 * font, so no list of the ones that show nothing can be complete.
 */
const UNSURE = /[\0-\x08\x0e-\x1f\x7f-\x9f\u2800\u3164\uffa0\p{Co}]/gu;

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
    cut.lastIndex = from + PIECE;
    const to = cut.exec(text)?.index ?? text.length;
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

/**
 * The text with one space for each run of signs that only some programs show.
 * @param {string} text
 */
function showGaps(text) {
  let gapEnd = -1;
  return changeSigns(text, UNSURE, (sign, at) => {
    const inGap = at === gapEnd;
    gapEnd = at + sign.length;
    return inGap ? "" : " ";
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
 * - the direction of a text. Behind an Arabic or Hebrew word a phone number with spaces or a range of pay is drawn
 *   turned round, and a full stop or a bracket can stand at the other end of a phrase, as in every text that is typed
 *   without such signs, where one visible dot or mark from right to left is enough to turn a number round. The text
 *   itself keeps its order: whoever copies the number gets the right one, and a page can still draw it in order;
 * - marks above 30, and small letters above three, on one letter.
 * Not touched: a pattern of ordinary spaces, and a sign that Unicode has not given out yet. Some of those show only a
 * gap, such as U+0E00, but others are new emoji that this program does not know yet.
 * Tried with sixty million characters of each kind in Node, and with twenty million in Safari's engine. A much longer
 * text can use up the memory, which ends the program.
 * @param {string} text
 * @returns {string}
 */
export function visibleText(text) {
  const lines = text.replace(FIRST, "").replace(LINE_BREAK, "\n");
  const seen = changeSigns(lines, UNSEEN, (sign, at) => {
    BEHIND_AT_WORK.lastIndex = at + sign.length;
    return BEHIND_AT_WORK.test(lines) ? sign : "";
  });
  return inPieces(showGaps(seen), BETWEEN_RUNS, (piece) => piece.replace(MARKS, "$1").replace(LETTER_MARK_AGAIN, ""));
}
