import { vi } from "vitest";

/** Remembers what it was made of, and the rectangles that came on top. */
class Path { rects: number[][] = []; constructor(public shape = "") {} rect(...sides: number[]) { this.rects = [...this.rects, sides]; } }
/** A path as it was when it became a clip. `x` and `y` are where its 0, 0 lay. */
interface Clip { shape: string; rects: number[][]; rule?: string; x: number; y: number }
/** `clips` are those that held while it was drawn: none, and nothing of it is cut off. A band and its edge have the path they follow. */
interface Drawn { what: "text" | "bar" | "band" | "edge"; color: string; alpha: number; text?: string; font?: string; baseline?: string; direction?: string; x: number; y: number; right: number; clips: Clip[]; shape?: string; rects?: number[][] }

/** Stands in for every canvas from now on, since jsdom has none. A sign is 6 wide. `restore` brings back all of the last `save`,
 * the clips and the place of 0, 0 too, and does nothing without one, as in a browser. `drawn` is what was drawn on it, and `file`
 * what it gives, null for a browser that cannot make one. A test that uses it ends with `vi.restoreAllMocks(); vi.unstubAllGlobals();`. */
export function canvas() {
  const drawn: Drawn[] = [];
  const saved: (() => void)[] = [];
  let x0 = 0, y0 = 0, clips: Clip[] = [];
  const to = {
    fillStyle: "", strokeStyle: "", font: "", textAlign: "left", textBaseline: "", direction: "inherit", lineJoin: "", lineWidth: 1, globalAlpha: 1,
    scale: vi.fn(), strokeText: vi.fn(), translate: (x: number, y: number) => { x0 += x; y0 += y; },
    save: () => { const all = { ...to }, [x, y, held] = [x0, y0, clips]; saved.push(() => { Object.assign(to, all); x0 = x; y0 = y; clips = held; }); },
    restore: () => saved.pop()?.(),
    clip: (path: Path, rule?: string) => { clips = [...clips, { ...path, rule, x: x0, y: y0 }]; },
    measureText: (text: string) => ({ width: text.length * 6 }),
    fillRect: (x: number, y: number, w: number) => drawn.push({ what: "bar", color: to.fillStyle, alpha: to.globalAlpha, x: x0 + x, y: y0 + y, right: x0 + x + w, clips }),
    fill: (path: Path) => drawn.push({ what: "band", color: to.fillStyle, alpha: to.globalAlpha, x: 0, y: 0, right: 0, clips, ...path }),
    stroke: (path: Path) => drawn.push({ what: "edge", color: to.strokeStyle, alpha: to.globalAlpha, x: 0, y: 0, right: 0, clips, ...path }),
    fillText: (text: string, x: number, y: number) => {
      const left = x0 + x - (to.textAlign === "right" ? text.length * 6 : 0);
      drawn.push({ what: "text", color: to.fillStyle, alpha: to.globalAlpha, text, font: to.font, baseline: to.textBaseline, direction: to.direction, x: left, y: y0 + y, right: left + text.length * 6, clips });
    },
  };
  const sheet = { to: to as unknown as CanvasRenderingContext2D, drawn, file: new Blob(["a picture"], { type: "image/png" }) as Blob | null };
  vi.stubGlobal("Path2D", Path);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => sheet.to) as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => { setTimeout(() => done(sheet.file), 50); });
  return sheet;
}
