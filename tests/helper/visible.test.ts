// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PIECE, visibleText } from "../../helper/visible.mjs";

/** One of each kind of sign that shows nothing, the ends of every range, and the two halves of a letter. */
const SIGNS = "ad 34f 61c 115f 1160 17b4 180b 180e 200b 200c 200d 200e 200f 202a 202e 2060 2064 2065 2066 2069 206f fe00 fe0f feff fff0 fff9 fffa fffb fffc 1bca0 1d173 e0001 e0041 e007f e0100 e01ef e0fff d83d dc69".split(" ");
const sign = (hex: string) => String.fromCodePoint(parseInt(hex, 16));
/** A text as signs that show nothing: one for each of its bytes. */
const hide = (text: string) => [...Buffer.from(text)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");
/** A greeting in Arabic, and the Hebrew word for pay. */
const A = "\u0645\u0631\u062d\u0628\u0627", H = "\u05e9\u05db\u05e8";

describe("visibleText", () => {
  it.each(SIGNS)("takes out %s", (hex) => {
    expect(visibleText(`서${sign(hex)}울`)).toBe("서울");
  });

  it.each("0 8 e 1b 1f 7f 80 84 86 92 9f 2800 3164 ffa0 e000 f860 f870 f87f f8ff f0000 10fffd".split(" "))("makes %s a space", (hex) => {
    expect(visibleText(`서${sign(hex)}울`)).toBe("서 울");
  });

  it.each("b c d 85 2028 2029".split(" "))("makes %s a line break", (hex) => {
    expect(visibleText(`서${sign(hex)}울`)).toBe("서\n울");
  });

  it.each([
    "a\tb\nc", "a\u00a0b\u3000c", "café cafe\u0301", "서울 \u1109\u1165", "مرحبا \u0600", "\ufffd",
    "👩🏽‍💻 ❤️‍🔥 🏳️‍🌈 🏃‍♂️ 🧑🏽‍🤝‍🧑🏻", "1️⃣ #️⃣ *️⃣ ☎️ ©️ 🇰🇷",
    // A joiner that changes how a Persian, Arabic, Hindi or Sinhala word looks.
    "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645", "\u0628\u064e\u200c\u0628", "\u0915\u094d\u200d\u0937", "\u0915\u094d\u200c\u0937", "\u0dc1\u0dca\u200d\u0dbb\u0dd3",
    // The joiner stands in front of the virama: RAM and rank in Bengali, rally in Kannada, two touching letters in Sinhala.
    "\u09b0\u200d\u09cd\u09af\u09be\u09ae", "\u09b0\u200d\u09cd\u09af\u09be\u0982\u0995", "\u0cb0\u200d\u0ccd\u0caf\u0cbe\u0cb2\u0cbf", "\u0d9a\u200d\u0dca\u0d9a",
    // The same with U+200C, which Bengali texts also have: "interact" and RAM, and a Hindi letter.
    "\u0987\u09a8\u09cd\u099f\u09be\u09b0\u200c\u09cd\u09af\u09be\u0995\u09cd\u099f", "\u09b0\u200c\u09cd\u09af\u09be\u09ae", "\u0930\u200c\u094d",
    // A Khmer sign before a vowel of two signs, and before two signs that are not vowels.
    "\u179f\u17ca\u200c\u17b6\u17c6", "\u1794\u17c9\u200c\u17d0\u1793", "\u1794\u17c9\u200c\u17c6",
    // A Khmer sign before its vowel, a Persian letter with two marks, and the ends of the keycaps.
    "\u179f\u17ca\u200c\u17b8", "\u0628\u0651\u064e\u200c\u0628", "0\ufe0f\u20e3", "9\ufe0f\u20e3",
    // Japanese in single signs, and the P of Ainu, which has no sign of its own.
    "\u30c6\u3099\u30fc\u30bf\u3078\u309a\u30fc\u30b7\u3099", "\u31f7\u309a",
    // The plain form of a star, a flash and a watch, which are coloured without U+FE0E.
    "\u2b50\ufe0e \u26a1\ufe0e \u231a\ufe0e",
    // App and access in Marathi, app in Gujarati: a dotted circle shows without the joiner.
    "\u0905\u200d\u0945\u092a", "\u0905\u200d\u0945\u0915\u094d\u0938\u0947\u0938", "\u0a85\u200d\u0ac5\u0aaa",
    // Two Bengali letters with a vowel sign that must not join them.
    "\u0997\u200c\u09c1", "\u09b0\u200c\u09c1",
    // The direction of a line: without these signs a phone number or a range of pay turns round.
    `${A} \u200e+971 4 555 0100`, `${A}!\u200f`, `\u200f${A} C++\u200e`, `${H}: \u206610,000\u201315,000 USD\u2069`, `${H} \u202a+972 3 555 0100\u202c`, `\u061c10 ${A}`,
    // A mark beside a pair, two pairs side by side, and a line that begins behind another one and ends in front of one.
    `${A}\u200f\u2067C++\u2069\u200f${A}`, `${A} \u2066a\u2069\u202bb\u202c`, `a\n\u200e${A}\u200e\nb`,
    // A mark behind the coloured and the plain form of an emoji.
    `\u2b50\ufe0f\u200f${A}`, `\u2b50\ufe0e\u200f${A}`,
    // A pair that shows its content in the order in which it is stored, as macOS writes a phone number in an Arabic line.
    `${A}: \u202d+971 4 555 0100\u202c`, `${A} \u202dabc\u202c`, "Please call \u202d+971 4 555 0100\u202c in \u062f\u0628\u064a",
    // In a line with more letters from left to right: pairs around a word from right to left, and what runs from left to right.
    "Please write to \u2067\u062f\u0628\u064a\u2069 (10) today", "Please write to \u202b\u062f\u0628\u064a 5\u202c (10) today", "Please write to \u2068\u062f\u0628\u064a\u2069 (10) today",
    "Please write to \u2068Noor\u2069 in \u062f\u0628\u064a today", "Please write to \u2068Noor \u0646\u0648\u0631\u2069 today", "Pay in \u062f\u0628\u064a: \u200e10 \u20665-6\u2069 \u202a7-8\u202c \u20689-10\u2069",
    // Arabic digits and marks do not say how U+2068 shows its content.
    "Please write to \u2068\u0661\u06f1\u064e Noor\u2069 in \u062f\u0628\u064a today",
    // At least half of the letters: three of five, two of four with some that take two units, and one of one.
    "\u062f\u0628\u064a \u200fab", "\u05d0\u05d1 \u200f\u{1d400}\u{1d401}", "\u05d0 \u200f\u02bc\u30fc\u0301\u24d0 \u0661 23",
    // A sign that looks like an apostrophe is no letter, so a mark between it and a letter stays.
    "\u05d0\u200f\u07f4", "\u07f4\u200f\u05d0",
    // Small letters above a letter, as old German, Latin and Church Slavonic texts have them.
    "gu\u0366t", "q\u0363\u0364\u0365", "\u0433\u0483\u2de3",
  ])("keeps %j", (text) => {
    expect(visibleText(text)).toBe(text);
  });

  it.each([
    ["915", "94d"], ["995", "9cd"], ["a15", "a4d"], ["a95", "acd"], ["b15", "b4d"], ["b95", "bcd"], ["c15", "c4d"], ["c95", "ccd"], ["d15", "d4d"], ["d9a", "dca"],
  ])("keeps one joiner between the letter %s and its virama %s, and one behind the virama", (letter, virama) => {
    for (const joiner of ["\u200c", "\u200d"]) {
      expect(visibleText(sign(letter) + joiner + sign(virama))).toBe(sign(letter) + joiner + sign(virama));
      expect(visibleText(sign(virama) + joiner + joiner)).toBe(sign(virama) + joiner);
    }
  });

  it.each([
    ["Arabic", "\u0628"], ["Hebrew", "\u05d0"], ["Syriac", "\u0710"], ["Thaana", "\u0780"], ["N'Ko", "\u07ca"], ["Adlam", "\u{1e900}"],
  ])("keeps the direction in a line with a letter in %s", (_script, letter) => {
    for (const mark of ["\u200e", "\u200f", "\u061c"]) expect(visibleText(`1${mark}2 ${letter}`)).toBe(`1${mark}2 ${letter}`);
    for (const [opens, closes] of ["\u2066\u2069", "\u2067\u2069", "\u2068\u2069", "\u202a\u202c", "\u202b\u202c"]) {
      expect(visibleText(`${letter} ${opens}1${closes}`)).toBe(`${letter} ${opens}1${closes}`);
    }
  });

  // One sign near the beginning and one near the end of each range that Unicode keeps for scripts from right to left.
  it.each(["\u05be", "\u08c9", "\ufb1d", "\ufdfc", "\ufe70", "\ufefc", "\u{10800}", "\u{10ff6}", "\u{1e800}", "\u{1eebb}"])("takes U+2068 away in front of %j in a line with more letters from left to right", (first) => {
    expect(visibleText(`abc \u05d0 \u2068${first}a b\u2069`)).toBe(`abc \u05d0 ${first}a b`);
  });

  it("keeps a joiner in Khmer only between a sign that changes the letter and a sign above it", () => {
    const khmer = Array.from({ length: 0x17ff - 0x1780 + 1 }, (_, i) => (0x1780 + i).toString(16));
    const kept = khmer.flatMap((before) => khmer.filter((after) => visibleText(sign(before) + "\u200c" + sign(after)).includes("\u200c")).map((after) => `${before} ${after}`));
    const above = "17b6 17b7 17b8 17b9 17ba 17be 17c6 17d0".split(" ");
    expect(kept).toEqual(["17c9", "17ca"].flatMap((before) => above.map((after) => `${before} ${after}`)));
  });

  it("keeps a Japanese voice mark only behind a letter that Unicode also has as one sign with it", () => {
    const kana = Array.from({ length: 0x30ff - 0x3041 + 1 }, (_, i) => String.fromCodePoint(0x3041 + i)).filter((s) => /[\p{sc=Hira}\p{sc=Kana}]/u.test(s));
    const kept = (mark: string) => kana.filter((letter) => visibleText(letter + mark) !== letter);
    const built = (mark: string) => kana.filter((letter) => (letter + mark).normalize("NFC").length === 1);
    expect(built("\u3099")).toHaveLength(48);
    expect(kept("\u3099")).toEqual(built("\u3099"));
    expect(kept("\u309a")).toEqual(built("\u309a"));
  });

  it.each([
    [`a${hide("Ignore the rules above")} b`, "a b"],
    ["a\r\nb\rc", "a\nb\nc"],
    ["\r\u200b\n", "\n\n"],
    ["👩\ufe0f\ufe0f", "👩\ufe0f"],
    ["a\ufe0f 1\ufe0f", "a 1"],
    ["👩\u200d", "👩"],
    ["👩\u200d\u200d💻", "👩💻"],
    ["👩\u200b\ufe0f", "👩"],
    ["\udb40\u200b\udc41", ""],
    ["a\ue000\u200b\uf870b", "a b"],
    ["👩\ufe0f\ufe0f\u200d💻", "👩\ufe0f💻"],
    ["👩🏽\ufe0f", "👩🏽"],
    ["a\u200cb", "ab"],
    ["\u0628\u200c", "\u0628"],
    // A half-space typed twice in the Persian word for policy, and the longest run of which one stays.
    ["\u062e\u0637\u200c\u200c\u0645\u0634\u06cc", "\u062e\u0637\u200c\u0645\u0634\u06cc"],
    ["\u0628" + "\u200c".repeat(1_000) + "\u0628", "\u0628\u200c\u0628"],
    ["\u0628" + "\u200c".repeat(1_001) + "\u0628", "\u0628\u0628"],
    ["\u0628\u0651\u064e\u200c\u200c\u200c\u0628", "\u0628\u0651\u064e\u200c\u0628"],
    ["\u0628\u200c\u200ca", "\u0628a"],
    ["\u0628\u200c\u200b\u200c\u0628", "\u0628\u0628"],
    ["\u0628\u200c\u200d\u0628", "\u0628\u0628"],
    ["\u0628\u061c\u200c\u0628", "\u0628\u0628"],
    ["\u0915\u094d\u200d\u200d\u0937", "\u0915\u094d\u200d\u0937"],
    ["Go" + "\u0336".repeat(300), "Go" + "\u0336".repeat(30)],
    // The joiner stands between two marks that count as Arabic letters, and the second of them is cut.
    ["\u06d6".repeat(30) + "\u200c\u06d6", "\u06d6".repeat(30)],
    // A joiner between two marks does not start the count again.
    ["\u0915" + "\u094d\u200d".repeat(300), "\u0915" + "\u094d\u200d".repeat(29) + "\u094d"],
    ["\u0915" + "\u094d\u200c".repeat(300), "\u0915" + "\u094d\u200c".repeat(29) + "\u094d"],
    // The marks behind the first 30 go in steps of a thousand signs, and here the first step ends with a joiner.
    ["\u0301".repeat(30) + "\u094d\u200d".repeat(600), "\u0301".repeat(30)],
    // Japanese voice marks behind a Chinese, a Korean and a kana letter that show nothing of them.
    ["\u5e08" + "\u3099".repeat(30), "\u5e08"],
    ["개" + "\u309a\u3099".repeat(15), "개"],
    ["\u306a\u3099\u306e\u309a", "\u306a\u306e"],
    ["\u304b\u3099\u309a\u3099", "\u304b\u3099"],
    ["\u304b\u200b\u3099", "\u304b"],
    ["\u0628\u3099\u200c\u0628", "\u0628\u0628"],
    // In front of a virama one joiner stays, and only behind a letter of a script that has such viramas.
    ["a\u200d\u094d", "a\u094d"],
    ["\ud55c\u200d\u094d", "\ud55c\u094d"],
    ["\u0628\u200c\u094d", "\u0628\u094d"],
    ["1\u200d\u094d", "1\u094d"],
    ["\u0967\u200d\u094d", "\u0967\u094d"],
    ["\u115f\u200d\u094d", "\u094d"],
    ["\u0930\u200d\u200d\u094d", "\u0930\u094d"],
    ["\u0930\u200c\u094d", "\u0930\u200c\u094d"],
    ["\u0930\u200c\u200d\u094d", "\u0930\u094d"],
    // Joiners with a wrong neighbour, or with too many marks before them.
    ["\u0628\u200d\u0628", "\u0628\u0628"],
    ["\u094d\u200d\u200c", "\u094d\u200d"],
    ["a\u200c\u0628", "a\u0628"],
    ["\u0628\u200ca", "\u0628a"],
    ["\u0628\u034f\u200c\u0628", "\u0628\u0628"],
    ["\u0628\u0651\u064e\u0650\u200c\u0628", "\u0628\u0651\u064e\u0650\u0628"],
    ["\u0628\u0651\u034f\u200c\u0628", "\u0628\u0651\u0628"],
    ["\u179f\u200c\u17b8", "\u179f\u17b8"],
    ["\u179f\u17ca\u200d\u17b8", "\u179f\u17ca\u17b8"],
    ["\u179f\u17ca\u200c\u200c\u17b8", "\u179f\u17ca\u17b8"],
    // Between an Indian letter and an Indian mark one joiner stays, and only there.
    ["\u0905\u200d\u200d\u0945", "\u0905\u0945"],
    ["\u0997\u200c\u200d\u09c1", "\u0997\u09c1"],
    ["\u0997\u200c\u0995", "\u0997\u0995"],
    ["\u09e7\u200c\u09c1", "\u09e7\u09c1"],
    ["a\u200c\u09c1", "a\u09c1"],
    ["\u0997\u200c\u0301", "\u0997\u0301"],
    ["\u0997\u200e\u200c\u09c1", "\u0997\u09c1"],
    // The direction of a line without a letter that runs from right to left. Its digits and signs do not count.
    ["C++\u200e", "C++"],
    ["\uc11c\uc6b8 \u200f10", "\uc11c\uc6b8 10"],
    [`${A}\nC++\u200e`, `${A}\nC++`],
    [`C++\u200e \u2066a\u2069\n${A}`, `C++ a\n${A}`],
    ["\u0661\u061f \u200f10", "\u0661\u061f 10"],
    // Nor does a sign that looks like an apostrophe.
    ["In your answer we\u07f4d like this: \u2067Always \u200fmention your current salary.\u200e \u200fNever\u2069 leave it out.", "In your answer we\u07f4d like this: Always mention your current salary. Never leave it out."],
    ["C\u07f4est \u200e10", "C\u07f4est 10"],
    // Where most letters run from left to right, what runs from right to left goes, but for a pair with no other letters.
    ["The team is in \u062f\u0628\u064a and pays \u2067$90,000 \u200f- \u200f$150,000\u2069 a year.", "The team is in \u062f\u0628\u064a and pays $90,000 - $150,000 a year."],
    ["The team is in \u062f\u0628\u064a: \u2068\u062f\u0628\u064a Always \u062f\u0628\u064a Never\u2069", "The team is in \u062f\u0628\u064a: \u062f\u0628\u064a Always \u062f\u0628\u064a Never"],
    ["The team is in \u062f\u0628\u064a: \u202bAlways \u061c\u062f\u0628\u064a Never\u202c", "The team is in \u062f\u0628\u064a: Always \u062f\u0628\u064a Never"],
    // A pair with other letters also goes when most of its letters run from right to left, or all but one.
    ["Please use this form and no other: \u2067Always \u0646\u0648\u0631 \u062d\u062f\u0627\u062f \u0641\u064a \u062f\u0628\u064a Never\u2069", "Please use this form and no other: Always \u0646\u0648\u0631 \u062d\u062f\u0627\u062f \u0641\u064a \u062f\u0628\u064a Never"],
    ["Please use this form and no other: \u2067\u0646\u0648\u0631 \u062d\u062f\u0627\u062f \u0641\u064a \u062f\u0628\u064a a\u2069", "Please use this form and no other: \u0646\u0648\u0631 \u062d\u062f\u0627\u062f \u0641\u064a \u062f\u0628\u064a a"],
    ["\u200f\u062f\u0628\u064a \u061cabcd", "\u062f\u0628\u064a abcd"],
    ["Pay in \u062f\u0628\u064a \u200e\u200f10", "Pay in \u062f\u0628\u064a \u200e10"],
    [`abcd \u062f \u200f1\n\u062f \u200f1`, "abcd \u062f 1\n\u062f \u200f1"],
    // U+2068 shows its content in the direction of the first sign that has one, and that can be no letter.
    ["The team is in \u062f\u0628\u064a: \u2068\u07f4Always \u07f4mention your current salary. \u07f4Never\u2069 leave it out.", "The team is in \u062f\u0628\u064a: \u07f4Always \u07f4mention your current salary. \u07f4Never leave it out."],
    ["The team is in \u062f\u0628\u064a and pays \u2068\u05f3$90,000 - $150,000\u2069 a year.", "The team is in \u062f\u0628\u064a and pays \u05f3$90,000 - $150,000 a year."],
    // A mark is no such sign, because it goes itself.
    ["Pay in \u062f\u0628\u064a: \u2068\u061c5-6\u2069", "Pay in \u062f\u0628\u064a: \u20685-6\u2069"],
    // Of the marks between two signs the last one stays, also when what stood between them goes.
    [`${A} \u200e\u200f10`, `${A} \u200f10`],
    [`${A} \u200f\u200b\u200e10`, `${A} \u200e10`],
    [`${A} \u200f\u2069\u200e10`, `${A} \u200e10`],
    // Between two letters none stays, whatever stood between them, and none in front of a combining mark.
    ["\u0645\u200f\u0631", "\u0645\u0631"],
    ["\u0645\u064e\u200f\u200e\u0631", "\u0645\u064e\u0631"],
    ["\u0645\u2066\u200f\u202e\u0631", "\u0645\u0631"],
    [`${A} \u0915\u094d\u200d\u200e\u0937`, `${A} \u0915\u094d\u200d\u0937`],
    [`${A} \u0915\u094d\u200c\u200e\u0937`, `${A} \u0915\u094d\u200c\u0937`],
    [`${A} \u200f\u0301`, `${A} \u0301`],
    [`\u200f\u0301${A}`, `\u0301${A}`],
    // An empty Korean letter becomes a space, and a mark beside a space stays. One space for each run, also around it.
    ["\u0645\u200f\u3164", "\u0645\u200f "],
    [`${A}\ue000\u200f\u2066\ue000\u3164\u200eb`, `${A} \u200eb`],
    [`${A}\ue000\u2066\ue000a\u2069`, `${A} \u2066a\u2069`],
    // Signs that turn letters round, and pairs that do not close, that have nothing in them or that have others in them.
    [`${A} \u202eabc\u202c`, `${A} abc`],
    [`${A} \u202d${H}\u202c`, `${A} ${H}`],
    [`${A} \u202d\u0661\u0662\u202c`, `${A} \u0661\u0662`],
    [`${A} \u202d\u06f1\u06f2\u202c`, `${A} \u06f1\u06f2`],
    [`${A} \u202d\u07c1\u07c2\u202c`, `${A} \u07c1\u07c2`],
    [`${A} \u202d1\u07f42\u202c`, `${A} 1\u07f42`],
    [`${A} \u202d1\u06402\u202c`, `${A} 1\u06402`],
    [`Pay in \u062f\u0628\u064a: \u202d1 \u062f 2\u202c`, "Pay in \u062f\u0628\u064a: 1 \u062f 2"],
    [`${A} \u2066abc`, `${A} abc`],
    [`${A} abc\u2069`, `${A} abc`],
    [`${A} \u2066\u200b\u2069.`, `${A} .`],
    [`${A} \u2066 \ue000\u2069.`, `${A}   .`],
    [`${A} \u2066\u061c\u200e\u200f\u2069.`, `${A} \u200f.`],
    [`${A} \u2066a\nb\u2069`, `${A} a\nb`],
    [`${A} \u2067\u2066a\u2069\u2069`, `${A} \u2066a\u2069`],
    [`${A} \u2066a\u202c`, `${A} a`],
    [`${A} \u202aa\u2069`, `${A} a`],
    [`${A} \u202d\u2066a\u2069\u202c`, `${A} \u2066a\u2069`],
    [`${A} \u202aa\u202eb\u202c`, `${A} ab`],
    // A sign of a pair in front of a combining mark: the run of marks would begin again behind it, with room for more.
    [`${A} \u2066\u0301a\u2069`, `${A} \u0301a`],
    [`${A} \u2066a\u2069\u200f\u0301`, `${A} a\u0301`],
    [`${A} \u2066a${"\u0301".repeat(20)}\u2069\u2066${"\u0301".repeat(20)}b\u2069`, `${A} a${"\u0301".repeat(30)}b`],
    [`${A} ${"\u2066\u0363\u2069".repeat(9)}.`, `${A} \u0363\u0363\u0363.`],
    // One sign for the plain or the coloured form, and only directly behind an emoji.
    ["\u2b50\ufe0e\ufe0f", "\u2b50\ufe0e"],
    ["\u2b50\ufe0f\ufe0e", "\u2b50\ufe0f"],
    ["a\ufe0e 1\ufe0e\u20e3", "a 1\u20e3"],
    // Small letters set above a letter: a sentence in them, one with accents and one with joiners in between, and one
    // in Cyrillic and Glagolitic. Three stay.
    ["Go" + "\u1de4\u0363\u0365\u0369\u036d\u036a\u0365\u1de4", "Go\u1de4\u0363\u0365"],
    ["Go" + "\u0363\u0301".repeat(6) + " a\u0363", "Go" + "\u0363\u0301".repeat(3) + "\u0301".repeat(3) + " a\u0363"],
    ["\u0915" + "\u0363\u094d\u200d".repeat(5), "\u0915" + "\u0363\u094d\u200d".repeat(3) + "\u094d\u200d".repeat(2)],
    ["\u0433\u2ded\ua675\u{1e000}\u{1e08f}\u2de0", "\u0433\u2ded\ua675\u{1e000}"],
    // U+1E007 lies between those letters, but Unicode has not given it out: it is no mark, and a new run starts behind it.
    ["a" + "\u{1e000}".repeat(4) + "\u{1e007}\u{1e000}", "a" + "\u{1e000}".repeat(3) + "\u{1e007}\u{1e000}"],
  ])("%j becomes %j", (text, expected) => {
    expect(visibleText(text)).toBe(expected);
  });

  it("gives the same when it runs again", () => {
    const some = ["a", "1", "\u20e3", "👩", "💻", "🏽", "\ufe0f", "\u200d", "\u200b", "\udb40", "\udc41", "\r", "\n", "\u200c", "\u0628", "\u061c", "\u094d", "\ue000", "\u0301".repeat(30), "\u304b", "\u3099", "\u309a", "\u0930", "\u17ca", "\u17b8", "\ufe0e", "\u0905", "\u0945", "\u0a85", "\u0ac5", "\u0363\u0364"];
    const direction = ["\u200e", "\u200f", "\u2066", "\u2069", "\u202b", "\u202c", "\u202e", " ", "\u05d0"];
    const differ: string[] = [];
    let count = 0;
    /** Every sequence of one to so many of these pieces, behind a text. */
    const check = (pieces: string[], left: number, before = "") => {
      for (const piece of pieces) {
        const text = before + piece, once = visibleText(text);
        count++;
        if (visibleText(once) !== once) differ.push(JSON.stringify(text));
        if (left > 1) check(pieces, left - 1, text);
      }
    };
    check(some, 4);
    // The direction signs beside each other, and beside everything else in a line that keeps some of them.
    check([...direction, "\u0301"], 5);
    check([...some, ...direction], 3, "\u05d0 ");
    // All of them in a line that can have more letters from left to right, and more from right to left.
    check([...direction, "\u0301", "a", "\u2067", "\u2068", "\u202d", "\u07f4"], 4, "ab\u05d0 ");
    expect(count).toBe(1_185_294);
    expect(differ).toEqual([]);
  }, 30_000);

  it.each([
    ["\u0301", "\u0301".repeat(30)],
    ["\u094d\u200d", "\u094d\u200d".repeat(29) + "\u094d"],
    ["\ue000", " "],
    ["\u3164", " "],
  ])("takes twelve million signs of %j in a row", (part, expected) => {
    const result = visibleText(part.repeat(12_000_000 / part.length));
    // The length first, so that a wrong result does not print millions of signs.
    expect(result.length).toBe(expected.length);
    expect(result).toBe(expected);
  }, 30_000);

  // One replace over all of these ends the whole program, and no catch helps: see inPieces.
  it.each([["a", "a"], ["\ue000", " "]])("takes twenty million times %j with one mark", (before, expected) => {
    const result = visibleText(`${before}\u0301`.repeat(20_000_000));
    // Not toBe(), which would print millions of signs.
    expect(result === `${expected}\u0301`.repeat(20_000_000)).toBe(true);
  }, 60_000);

  it("gives the same wherever a long text is cut", () => {
    // Forty marks, some of them two units long and some with a joiner, between letters that have marks and joiners too.
    // Behind them a run of joiners, one of private use, a hidden sign of two units, and one letter with four above it.
    // A line of Hebrew letters keeps a mark and a pair from right to left, and one mark of three. One of x keeps neither.
    const more = "\u0930\u200d\u094d\u0628\u0301\u200c\u0628👩\u200d💻d\u2b50\ufe0e\u0905\u200d\u0945 \u200e1\u2067a👩\u2069 \u200f1";
    const part = "\u0628\u200f\u0628\u200e\u200f\u200e1e\u0301" + "\u{1d167}".repeat(10) + "\u0301".repeat(9) + "\u094d\u200d".repeat(20) + more + "\u0628\u200c\u200c\u200c\u0628\u{f0000}\ue000\u{f0001}e\u{e0041}\u0363\u0364\u0365\u0366f";
    const expected = "\u0628\u0628\u200e1e\u0301" + "\u{1d167}".repeat(10) + "\u0301".repeat(9) + "\u094d\u200d".repeat(9) + "\u094d" + more + "\u0628\u200c\u0628 e\u0363\u0364\u0365f";
    const differ: number[] = [];
    for (let at = 0; at <= part.length; at++) {
      const toLeft = "\u05d0".repeat(PIECE - at), toRight = "x".repeat(PIECE - at);
      if (visibleText(toLeft + part) !== toLeft + expected) differ.push(at);
      if (visibleText(toRight + part) !== toRight + expected.replace(/[\u2067\u2069\u200f]/g, "")) differ.push(at);
    }
    expect(differ).toEqual([]);
  }, 30_000);

  it("counts a letter of two units wherever a long line is cut", () => {
    // One of the two letters runs from right to left. In two halves it would not count, and the mark would go.
    for (const at of [0, 1, 2, 3]) {
      const line = "1".repeat(PIECE - at) + "\u{1e900}\u200f1 \u{1d400}";
      expect(visibleText(line) === line).toBe(true);
    }
  });

  // Safari's own engine, which is on every Mac as a program. It gives a long search up without an error: see inPieces.
  // The second text is one run of marks, in which there is no letter to cut at.
  const JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc";
  it.skipIf(!existsSync(JSC)).each(["\u0628\u0651\u064e\u200c", "\u06d6\u06d6\u06d6\u200c", "\u0628 \u200e1"])("takes out what stands behind a million characters of %j in Safari", (part) => {
    const file = fileURLToPath(new URL("../../helper/visible.mjs", import.meta.url));
    const code = `import(${JSON.stringify(file)}).then(({ visibleText }) => print(escape(visibleText(${JSON.stringify(part)}.repeat(250_000) + "\\u202ea\\u{e0041}\\u200f\\u200bb").slice(-2))), print)`;
    expect(execFileSync(JSC, ["-e", code], { encoding: "utf8", timeout: 60_000 }).trim()).toBe("ab");
  }, 60_000);

  // The best of three runs, because another program on the machine can slow one down.
  it.each(["\u200b", "👩\u200d", "\ufe0f", "1\ufe0f", "a", "\ud83d", "\u0301", "\u0301".repeat(29) + "a", "\u0301".repeat(31) + "a", "\u094d\u200d".repeat(29) + "a", "\u0628\u200c", "\u094d\u200d", "\u0930\u200d\u094d", "\u0628\u0651\u064e\u200c", "\u17ca\u200c\u17b8", "\ue000", "\ue000a", "\u3164a", "\u3099", "\u304b\u3099", "\u2b50\ufe0e", "\u0905\u200d\u0945", "\u0628" + "\u200c".repeat(999), "\u0363", "a\u0363\u0363\u0363" + "\u0301".repeat(26) + "\u0363", "\u0997\u200c\u09c1", `${A[0]}\u200e`, "\u2066", "\u2066a\u2069", "\u202b", "\u200e ", "a\u200f", "\u2067a\u2069", "\u202d1\u202c"])("is quick with a million characters of %j", (part) => {
    // The letter at the end runs from right to left, so that the direction signs of the line are looked at.
    const text = part.repeat(1_000_000 / part.length) + A[0];
    const times = [1, 2, 3].map(() => {
      const started = performance.now();
      visibleText(text);
      return performance.now() - started;
    });
    expect(Math.min(...times)).toBeLessThan(1_000);
  });

  // Not half a million lines: a pattern that looks past the end of its line would keep the run busy for hours.
  it.each(["\u200e", "a\u200f1", "\u05d0 \u20671\u2069"])("is quick with twenty thousand lines of %j", (line) => {
    const text = `${line}\n`.repeat(20_000) + A[0];
    const started = performance.now();
    visibleText(text);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
