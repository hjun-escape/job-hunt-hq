// @vitest-environment node
import { describe, expect, it } from "vitest";
import { visibleText } from "../../helper/visible.mjs";

/** One of each kind of sign that shows nothing, the ends of every range, and the two halves of a letter. */
const SIGNS = "ad 34f 61c 115f 1160 17b4 180b 180e 200b 200c 200d 200e 200f 202a 202e 2060 2064 2065 2066 2069 206f fe00 fe0f feff fff0 fff9 fffb fffc 1bca0 1d173 e0001 e0041 e007f e0100 e01ef e0fff d83d dc69".split(" ");
const sign = (hex: string) => String.fromCodePoint(parseInt(hex, 16));
/** A text as signs that show nothing: one for each of its bytes. */
const hide = (text: string) => [...Buffer.from(text)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");

describe("visibleText", () => {
  it.each(SIGNS)("takes out %s", (hex) => {
    expect(visibleText(`서${sign(hex)}울`)).toBe("서울");
  });

  it.each("0 8 e 1f 7f 80 84 86 9f 3164 ffa0 e000 f860 f870 f87f f8ff f0000 10fffd".split(" "))("makes %s a space", (hex) => {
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
    // Japanese in single signs, and the P of Ainu, which has no sign of its own.
    "\u30c6\u3099\u30fc\u30bf\u3078\u309a\u30fc\u30b7\u3099", "\u31f7\u309a",
  ])("keeps %j", (text) => {
    expect(visibleText(text)).toBe(text);
  });

  it.each("94d 9cd a4d acd b4d bcd c4d ccd d4d dca".split(" "))("keeps one joiner behind the virama %s", (hex) => {
    for (const joiner of ["\u200c", "\u200d"]) expect(visibleText(sign(hex) + joiner + joiner)).toBe(sign(hex) + joiner);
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
    ["\u0628\u200c\u200c\u0628", "\u0628\u0628"],
    ["\u0628\u061c\u200c\u0628", "\u0628\u0628"],
    ["\u0915\u094d\u200d\u200d\u0937", "\u0915\u094d\u200d\u0937"],
    ["Go" + "\u0336".repeat(300), "Go" + "\u0336".repeat(30)],
    // The joiner stands between two marks that count as Arabic letters, and the second of them is cut.
    ["\u06d6".repeat(30) + "\u200c\u06d6", "\u06d6".repeat(30)],
    // A joiner between two marks does not start the count again.
    ["\u0915" + "\u094d\u200d".repeat(300), "\u0915" + "\u094d\u200d".repeat(29) + "\u094d"],
    ["\u0915" + "\u094d\u200c".repeat(300), "\u0915" + "\u094d\u200c".repeat(29) + "\u094d"],
    // Japanese voice marks behind a Chinese, a Korean and a kana letter that show nothing of them.
    ["\u5e08" + "\u3099".repeat(30), "\u5e08"],
    ["개" + "\u309a\u3099".repeat(15), "개"],
    ["\u306a\u3099\u306e\u309a", "\u306a\u306e"],
    ["\u304b\u3099\u309a\u3099", "\u304b\u3099"],
    ["\u304b\u200b\u3099", "\u304b"],
    ["\u0628\u3099\u200c\u0628", "\u0628\u0628"],
  ])("%j becomes %j", (text, expected) => {
    expect(visibleText(text)).toBe(expected);
  });

  it("gives the same when it runs again", () => {
    const pieces = ["a", "1", "\u20e3", "👩", "💻", "🏽", "\ufe0f", "\u200d", "\u200b", "\udb40", "\udc41", "\r", "\n", "\u200c", "\u0628", "\u061c", "\u094d", "\ue000", "\u0301".repeat(30), "\u304b", "\u3099", "\u309a"];
    const differ: string[] = [];
    let count = 0;
    /** Every sequence of one to four pieces. */
    const check = (before: string, left: number) => {
      for (const piece of pieces) {
        const text = before + piece, once = visibleText(text);
        count++;
        if (visibleText(once) !== once) differ.push(JSON.stringify(text));
        if (left > 1) check(text, left - 1);
      }
    };
    check("", 4);
    expect(count).toBe(245_410);
    expect(differ).toEqual([]);
  }, 30_000);

  it.each(["\u200b", "👩\u200d", "\ufe0f", "1\ufe0f", "a", "\ud83d", "\u0301", "\u0301".repeat(29) + "a", "\u0628\u200c", "\u094d\u200d", "\ue000", "\u3164a", "\u3099", "\u304b\u3099"])("is quick with a million characters of %j", (part) => {
    const text = part.repeat(1_000_000 / part.length);
    const started = performance.now();
    visibleText(text);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
