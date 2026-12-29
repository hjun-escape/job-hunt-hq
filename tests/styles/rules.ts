import { readFileSync } from "node:fs";

/** Reads the stylesheets of the app. jsdom lays nothing out and knows neither how wide a window is nor what the system asks for, so
 *  a test of the look works out from the rules what a browser would take. */

/** A file without its comments. */
export const read = (file: string): string => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Cuts a text at each of these signs, but not inside brackets, where they are part of one selector. */
export function cut(text: string, at: RegExp): string[] {
  const parts = [""];
  let depth = 0;
  for (const sign of text) {
    if (/[([]/.test(sign)) depth++;
    if (/[)\]]/.test(sign)) depth--;
    if (depth === 0 && at.test(sign)) parts.push(""); else parts[parts.length - 1] += sign;
  }
  return parts;
}

/** What a rule says is there twice: as it stands in the file, and as names with their values. `queries` are those around it, such as
 *  "media (max-width: 720px)", from the outside in. */
export interface Rule { selectors: string[]; body: string; says: [name: string, value: string][]; queries: string[] }

/** Every rule of a stylesheet without comments, in its order. The steps of a movement, such as "from" and "50%", are no selectors. */
export function rulesOf(css: string): Rule[] {
  const rules: Rule[] = [], around: string[] = [];
  for (const [, opens, selectors, body] of css.matchAll(/@([^{}]+)\{|([^{}@]+)\{([^{}]*)\}|\}/g)) {
    if (opens) around.push(opens.trim());
    else if (!selectors) around.pop();
    else if (!around.some((one) => /^(-\w+-)?keyframes\b/.test(one))) {
      rules.push({ selectors: cut(selectors, /,/).map((one) => one.trim()), body, says: [...body.matchAll(/([\w-]+):\s*([^;]+)/g)].map(([, name, value]) => [name, value.trim()]), queries: [...around] });
    }
  }
  return rules;
}

/** How wide "0" is at the usual size of the text, 14 px, in px: in the narrowest and the widest of the fonts that a system has for the
 *  app, and in two that stand between them. A width in ch must be right in each. */
export const ZEROS = [7.64, 8.4, 8.82, 8.9];
/** The one of a Mac, whose words are measured in the tests. */
export const ZERO = 8.82;

/** A length of a stylesheet in px. `text` is how much larger a browser makes the letters than the page asks for, as a phone does where
 *  its owner wants larger text: ch grows with that, and em does not. `all` is what a percentage is of. */
export function px(length: string, { text = 1, zero = ZERO, all = NaN }: { text?: number; zero?: number; all?: number } = {}): number {
  const unit = { px: 1, em: 14, ch: zero * text, "%": all / 100, "": 1 };
  const sum = length.replace(/([\d.]+)(px|em|ch|%|)(?![\w.%])/g, (_, n: string, name: keyof typeof unit) => String(Number(n) * unit[name]))
    .replace(/calc/g, "").replace(/\b(max|min|clamp)\b/g, "say.$1");
  if (/[a-z%]/i.test(sum.replace(/say\.\w+|NaN/g, ""))) throw new Error(`${length}: this test cannot work it out.`);
  return new Function("say", `return ${sum}`)({ max: Math.max, min: Math.min, clamp: (least: number, own: number, most: number) => Math.max(least, Math.min(own, most)) }) as number;
}

/** The specificity of a selector as one number. :is(), :not() and :has() weigh as much as the heaviest in them, :where() nothing. */
export function weight(selector: string): number {
  let inside = 0;
  const rest = selector.replace(/:(where|is|not|has)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, (_, name: string, list: string) => {
    if (name !== "where") inside += Math.max(...cut(list, /,/).map(weight));
    return "";
  });
  const count = (pattern: RegExp) => rest.match(pattern)?.length ?? 0;
  return inside + 10_000 * count(/#[\w-]+/g) + 100 * count(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g) + count(/(?:^|[\s>+~])[a-z]\w*|::[\w-]+/g);
}
