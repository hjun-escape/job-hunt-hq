import { shapeOf, type FlowLayout } from "../../domain/flowLayout";

/** What the picture takes from the page: the value of a variable of `tokens.css`, such as "--bg", and the names of the fonts. */
export interface Look { token: (name: string) => string; font: string }

/** In pixels: from one column to the next, a bar, the space beside it, the most that a name takes, the edge all around, and the
 * room below the flow for the name of the tracker. */
const STEP = 144, BAR = 10, BESIDE = 4, NAME = 116, EDGE = 24, FOOT = 26;
/** Below the top of a box: the line that its name stands on, and that of its number, where the page has them too. A second line of
 * the name moves the number down by `LINE`. */
const NAME_LINE = 13, NUMBER_LINE = 31, LINE = 15;
/** So many dots wide at least, so that it stays sharp where somebody shows it large. */
const LEAST = 1600;

/** In pixels, and how many dots there are to each. All are whole numbers, or a line would lie between two dots. */
export function pictureSize({ columns, height }: FlowLayout): { width: number; height: number; scale: number } {
  const width = EDGE + (columns - 1) * STEP + BAR + BESIDE + NAME + EDGE;
  return { width, height: Math.ceil(EDGE + height + FOOT + EDGE), scale: Math.max(2, Math.ceil(LEAST / width)) };
}

export function lookOf(root: Element): Look {
  const styles = getComputedStyle(root);
  return { token: (name) => styles.getPropertyValue(name), font: styles.fontFamily };
}

/** Whether the first letter of a text is one that is written from the right. */
const isFromRight = (text: string): boolean => /^\P{L}*(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);
/** Whether the page can break a line between these two signs: at a space, behind a hyphen, and beside a Hangul or a Han sign, there also
 * behind a slash. Not behind a sign that opens something, and not before one that ends it. A slash between Latin letters breaks nothing. */
function isBreak(before: string, next: string): boolean {
  if (/^\s/.test(next)) return true;
  if (/[\p{Ps}\p{Pi}"']$/u.test(before) || /^[\p{Pe}\p{Pf}\p{Pd}\p{Po}]/u.test(next)) return false;
  return /[-\u2010\u2013]$/.test(before) || /[\p{Script=Hangul}\p{Script=Han}]/u.test(before + next);
}
/** A name in as many lines as the page gives it in the font that is set, two at most. A word is broken only where it has no room in
 * a line of its own, and what is too long for the second line ends in "…". */
function linesOf(to: CanvasRenderingContext2D, name: string): string[] {
  const fits = (text: string) => to.measureText(text).width <= NAME;
  if (fits(name)) return [name];
  const signs = Array.from(new Intl.Segmenter().segment(name), ({ segment }) => segment); // never half of one, such as one of an emoji
  const text = (from: number, end?: number) => signs.slice(from, end).join("");
  /** Up to which sign a line has room that begins at this one and ends in `more`. */
  const roomFor = (from: number, more = "") => { let end = from; while (end < signs.length && fits(text(from, end + 1) + more)) end += 1; return end; };
  const full = roomFor(0);
  let second = full;
  while (second > 0 && !isBreak(signs[second - 1], signs[second])) second -= 1;
  second ||= full;
  while (/^\s/.test(signs[second])) second += 1;
  const rest = text(second);
  return [text(0, second).trimEnd(), fits(rest) ? rest : `${text(second, roomFor(second, "…"))}…`];
}

/** Draws the flow as the page shows it, without the mark of the chosen box: stages and numbers, and nothing about a job. */
export function drawFlow(to: CanvasRenderingContext2D, layout: FlowLayout, { token, font }: Look): void {
  const { width, height } = pictureSize(layout), colorOf = new Map(layout.boxes.map(({ id, color }) => [id, token(`--chip-${color}-text`)]));
  to.fillStyle = token("--bg");
  to.fillRect(0, 0, width, height);
  to.translate(EDGE, EDGE);

  to.globalAlpha = 0.2;
  to.lineWidth = 1;
  for (const band of layout.bands) {
    const shape = shapeOf(band, STEP), path = new Path2D(shape), around = new Path2D(shape);
    around.rect(-EDGE, -EDGE, width, height);
    to.fillStyle = to.strokeStyle = colorOf.get(band.to)!;
    to.fill(path);
    // A band that drops steeply is much thinner across, and the line keeps it in sight. On the band itself it would be darker.
    to.save();
    to.clip(around, "evenodd");
    to.stroke(path);
    to.restore();
  }
  to.globalAlpha = 1;

  const [plain, strong] = [`13px ${font}`, `600 13px ${font}`];
  to.textBaseline = "alphabetic";
  to.textAlign = "left";
  to.lineJoin = "round";
  to.lineWidth = 4;
  to.strokeStyle = token("--bg");
  for (const { id, label, apps, column, top, height: tall } of layout.boxes) {
    const left = column * STEP;
    to.fillStyle = colorOf.get(id)!;
    to.fillRect(left, top, BAR, tall);
    to.fillStyle = token("--text");
    // A band can lie under the words, so they have an edge in the colour of the page.
    const write = (text: string, line: number) => {
      to.strokeText(text, left + BAR + BESIDE, top + line);
      to.fillText(text, left + BAR + BESIDE, top + line);
    };
    to.font = plain;
    // In its own direction, as on the page, or an Arabic name that is cut would have its three dots where its reader begins. The
    // signs that say so within a text (U+2068) do nothing on a canvas in WebKit.
    to.direction = isFromRight(label) ? "rtl" : "ltr";
    const lines = linesOf(to, label);
    lines.forEach((line, i) => write(line, NAME_LINE + i * LINE));
    to.direction = "ltr";
    to.font = strong;
    write(`${apps.length}`, NUMBER_LINE + (lines.length - 1) * LINE);
  }
  to.font = plain;
  to.fillStyle = token("--text-muted");
  to.textAlign = "right";
  to.fillText("Job Hunt HQ", width - 2 * EDGE, height - 2 * EDGE);
}

async function painted(layout: FlowLayout, look: Look): Promise<Blob | null> {
  const { width, height, scale } = pictureSize(layout), canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const to = canvas.getContext("2d");
  if (!to) return null;
  to.scale(scale, scale);
  drawFlow(to, layout, look);
  return new Promise((done) => { canvas.toBlob(done, "image/png"); });
}

/** The flow as a PNG. Rejects with words for the person where the browser cannot make one. */
export async function flowPicture(layout: FlowLayout, look: Look): Promise<Blob> {
  const file = await painted(layout, look).catch(() => null);
  if (!file) throw new Error("The picture could not be made in this browser.");
  return file;
}
