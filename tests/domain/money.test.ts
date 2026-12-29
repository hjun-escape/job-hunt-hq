import { describe, it, expect } from "vitest";
import { normalizeAmount, formatMoney, formatCompRange, formatNormalizedRange, rateOf } from "../../src/domain/money";

const settings = { displayCurrency: "CAD", fxRates: { USD: 1.36, KRW: 0.001 } };

describe("normalizeAmount", () => {
  it("returns the amount unchanged in the display currency", () => {
    expect(normalizeAmount(100000, "CAD", settings)).toBe(100000);
  });
  it("applies a known rate and rounds", () => {
    expect(normalizeAmount(100000, "USD", settings)).toBe(136000);
    expect(normalizeAmount(70_000_000, "KRW", settings)).toBe(70000);
  });
  it("returns null without a rate", () => {
    expect(normalizeAmount(100, "JPY", settings)).toBeNull();
  });
});

describe("rateOf", () => {
  const of = (currency: unknown, more: object = {}) => rateOf(currency, { ...settings, ...more });

  it("is 1 for the display currency and the rate for another, however they are written", () => {
    expect(["CAD", "cad", " Cad\n", "USD", "usd", " Usd ", "krw"].map((code) => of(code))).toEqual([1, 1, 1, 1.36, 1.36, 1.36, 0.001]);
    expect([of("CAD", { displayCurrency: " cad" }), of("USD", { fxRates: { " usd ": 1.36 } }), of("cad", { fxRates: { CAD: 5 } })]).toEqual([1, 1.36, 1]);
  });

  it("takes the one that is written just so, where two are the same but for that, and else the one that is a rate", () => {
    const fxRates = { usd: 2, USD: 3, Usd: 4 };
    expect(["usd", "USD", "Usd", "uSD"].map((code) => of(code, { fxRates }))).toEqual([2, 3, 4, 2]);
    expect(of("USD", { fxRates: { USD: 0, usd: 1.36 } })).toBe(1.36);
  });

  it("is nothing without a currency, for one that has no rate, and for a rate that is none", () => {
    for (const code of [undefined, null, "", " ", 5, {}, ["USD"], "JPY", "constructor", "__proto__", "US"]) expect([code, of(code)]).toEqual([code, undefined]);
    for (const rate of [0, -1, NaN, Infinity, null, "", "high", { rate: 1 }] as never[]) expect([rate, of("USD", { fxRates: { USD: rate } })]).toEqual([rate, undefined]);
    // Nothing is no name for the display currency, whatever that is.
    for (const displayCurrency of ["", " ", undefined, null]) expect([of("", { displayCurrency }), of(undefined, { displayCurrency })]).toEqual([undefined, undefined]);
  });

  it("decides for the amounts too", () => {
    expect([normalizeAmount(100_000, " usd", settings), normalizeAmount(99.5, "cad", settings)]).toEqual([136_000, 99.5]);
    expect(formatNormalizedRange({ min: 100_000, currency: "usd", period: "year" }, settings)).toMatch(/136,000/);
  });
});

describe("formatMoney", () => {
  it("formats with thousands separators and no decimals", () => {
    expect(formatMoney(1000000, "KRW")).toMatch(/1,000,000/);
    expect(formatMoney(95000, "CAD")).toMatch(/95,000/);
  });
});

describe("an amount that is no number", () => {
  it("has no value in another currency nor in its own", () => {
    for (const amount of ["90k", NaN, {}, [90, 95]] as never[]) for (const currency of ["CAD", "USD"]) expect([amount, normalizeAmount(amount, currency, settings)]).toEqual([amount, null]);
    expect(formatNormalizedRange({ min: "90k" as never, max: 100000, currency: "CAD", period: "year" }, settings)).toBeNull();
  });
});

describe("an amount that is written as text", () => {
  it.each([["1e5", 100_000], ["+100000", 100_000], [" 100000 ", 100_000], ["100000.", 100_000]])("%j counts as the number that its box shows", (amount, number) => {
    expect(["CAD", "USD"].map((currency) => normalizeAmount(amount as never, currency, settings))).toEqual([number, number * 1.36]);
    expect(formatNormalizedRange({ min: amount as never, max: 200_000, currency: "USD", period: "year" }, settings)).toMatch(/136,000.*272,000/);
  });

  it.each(["0x10", "Infinity", "1e400", "", " ", "90k"])("%j is none", (amount) => {
    expect(["CAD", "USD"].map((currency) => normalizeAmount(amount as never, currency, settings))).toEqual([null, null]);
  });
});

describe("formatCompRange", () => {
  it("renders a dash without amounts", () => {
    expect(formatCompRange(undefined)).toBe("—");
    expect(formatCompRange({ currency: "CAD", period: "year" })).toBe("—");
  });
  it("renders min–max with currency and period", () => {
    expect(formatCompRange({ min: 90000, max: 110000, currency: "CAD", period: "year" })).toMatch(/90,000.*110,000.*\/ year/);
    expect(formatCompRange({ min: 50, currency: "USD", period: "hour" })).toMatch(/50.*\/ hour/);
  });
  it("renders one-sided ranges as from/up to, raw and normalized", () => {
    expect(formatCompRange({ min: 100000, currency: "CAD", period: "year" })).toMatch(/^from CA?\$?100,000 \/ year$/);
    expect(formatCompRange({ max: 90000, currency: "CAD", period: "year" })).toMatch(/^up to CA?\$?90,000 \/ year$/);
    const usdOnly = { displayCurrency: "CAD", fxRates: { USD: 1.36 } };
    expect(formatNormalizedRange({ min: 100000, currency: "USD", period: "year" }, usdOnly)).toMatch(/^from CA?\$?136,000$/);
    expect(formatNormalizedRange({ min: 100000, max: 120000, currency: "USD", period: "year" }, usdOnly)).toMatch(/136,000.*163,200/);
    expect(formatNormalizedRange({ min: 1, currency: "KRW", period: "year" }, usdOnly)).toBeNull();
    expect(formatNormalizedRange({ currency: "USD", period: "year" }, usdOnly)).toBeNull();
  });
});
