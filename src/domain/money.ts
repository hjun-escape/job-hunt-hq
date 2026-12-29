import { numberIn } from "./status";
import type { Comp, Settings } from "./types";

/** Whether this names a currency: a code such as CAD, or a longer one such as USDT, which has rates too. */
export const isCurrency = (code: unknown): code is string => typeof code === "string" && /^[A-Za-z]{3,}$/.test(code);

const codeOf = (currency: unknown): string => (typeof currency === "string" ? currency.trim().toUpperCase() : "");

/** What one of this currency is in the display currency: 1 for that one itself, else the rate from Settings. Nothing where there
 * is none above 0. An import writes a currency in small letters or with blanks around it too. */
export function rateOf(currency: unknown, { displayCurrency, fxRates }: Pick<Settings, "displayCurrency" | "fxRates">): number | undefined {
  const code = codeOf(currency);
  if (!code) return undefined;
  if (code === codeOf(displayCurrency)) return 1;
  // Of two that differ only in that, the one that is written just so comes first.
  return Object.entries(fxRates).filter(([name]) => codeOf(name) === code)
    .sort(([a], [b]) => Number(b === currency) - Number(a === currency))
    .map(([, rate]) => numberIn(rate)).find((rate) => rate !== undefined && rate > 0);
}

/** An amount in the display currency. An import can have stored it as a text, which then counts as the number that its box shows. */
export function normalizeAmount(amount: number, currency: string, settings: Pick<Settings, "displayCurrency" | "fxRates">): number | null {
  const rate = rateOf(currency, settings), number = numberIn(amount);
  if (number === undefined || rate === undefined) return null;
  return rate === 1 ? number : Math.round(number * rate);
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${Math.round(amount).toLocaleString()} ${currency}`;
  }
}

export function formatCompRange(comp: Comp | undefined): string {
  if (!comp || (comp.min == null && comp.max == null)) return "—";
  const min = comp.min != null ? formatMoney(comp.min, comp.currency) : null;
  const max = comp.max != null ? formatMoney(comp.max, comp.currency) : null;
  const range = min && max ? `${min}–${max}` : min ? `from ${min}` : `up to ${max}`;
  return `${range} / ${comp.period}`;
}

/** The range in the display currency, or null when an amount cannot be converted (no rate) or nothing is set. */
export function formatNormalizedRange(comp: Comp | undefined, settings: Pick<Settings, "displayCurrency" | "fxRates">): string | null {
  if (!comp || (comp.min == null && comp.max == null)) return null;
  const conv = (n: number | undefined) => (n == null ? undefined : normalizeAmount(n, comp.currency, settings));
  const min = conv(comp.min);
  const max = conv(comp.max);
  if ((comp.min != null && min == null) || (comp.max != null && max == null)) return null;
  const f = (n: number) => formatMoney(n, settings.displayCurrency);
  if (min != null && max != null) return `${f(min)}–${f(max)}`;
  return min != null ? `from ${f(min)}` : `up to ${f(max as number)}`;
}
