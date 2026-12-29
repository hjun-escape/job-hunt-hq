import type { Flow, FlowBand, FlowBox } from "./flow";

export interface PlacedBox extends FlowBox { column: number; top: number; height: number }
/** `way`: where the upper edge of the band is in each column, from the box it leaves to the box it leads to. */
export interface PlacedBand extends FlowBand { thick: number; way: { column: number; top: number }[] }
export interface FlowLayout { columns: number; height: number; boxes: PlacedBox[]; bands: PlacedBand[] }

/** In pixels: how tall all jobs together are, how much one job takes at most, the least a box, a band and the row of a box
 * take, the space between two rows, and the least from one column to the next. */
export const FLOW = { all: 260, one: 24, box: 4, band: 2, row: 44, gap: 8, column: 130 };

export function layoutFlow({ boxes, bands }: Flow): FlowLayout {
  const each = Math.min(FLOW.one, FLOW.all / Math.max(1, ...boxes.map((b) => b.apps.length)));
  const rank = new Map(boxes.map(({ id }, i) => [id, i]));
  const isEnd = ({ kind }: FlowBox) => kind === "won" || kind === "lost";

  // A job always goes on to the right: every box of a later stage has a column of its own, and what a job ended with is the last.
  const applied = boxes.some(({ kind }) => kind === "added") ? 1 : 0;
  const stages = boxes.filter(({ kind }) => kind === "stage").map(({ id }) => id).reverse();
  const columnOf = ({ id, kind }: FlowBox): number =>
    ({ added: 0, source: applied, applied, notYet: applied, waiting: applied + 1, stage: applied + 1 + stages.indexOf(id), won: -1, lost: -1 })[kind];
  const last = Math.max(0, ...boxes.map(columnOf)) + (boxes.some(isEnd) ? 1 : 0);
  const column = new Map(boxes.map((b) => [b.id, isEnd(b) ? last : columnOf(b)]));

  const placed = bands.map((band): PlacedBand => ({ ...band, thick: Math.max(FLOW.band, band.count * each), way: [] }));
  const side = (id: string, key: "from" | "to") => placed.filter((p) => p[key] === id);
  const thick = (list: PlacedBand[]) => list.reduce((sum, p) => sum + p.thick, 0);
  const heights = new Map(boxes.map(({ id, apps }) => [id, Math.max(FLOW.box, apps.length * each, thick(side(id, "from")), thick(side(id, "to")))]));
  const rowOf = ({ id }: FlowBox) => Math.max(FLOW.row, heights.get(id)!) + FLOW.gap;
  const lost = boxes.filter(({ kind }) => kind === "lost").reduce((sum, b) => sum + rowOf(b), 0);

  const tops = new Map<string, number>();
  let bottom = 0; // of the columns so far, with a gap below it
  for (let c = 0; c <= last; c += 1) {
    const own = boxes.filter(({ id }) => column.get(id) === c).map((box) => ({ rank: rank.get(box.id)!, from: 0, box, band: undefined }));
    // A band that passes this column has a place of its own in it, and so never runs through the bar of a box. The name beside
    // the bar can still lie on one.
    const passing = placed.filter((p) => column.get(p.from)! < c && column.get(p.to)! > c)
      .map((band) => ({ rank: rank.get(band.to)!, from: -column.get(band.from)!, box: undefined, band }));
    let y = 0;
    for (const { box, band } of [...own, ...passing].sort((a, b) => a.rank - b.rank || a.from - b.from)) {
      if (band) {
        // It does not climb again before its end: one dip is easier to follow than a wave.
        const top = Math.max(y, band.way.at(-1)?.top ?? 0);
        band.way.push({ column: c, top });
        y = top + band.thick + FLOW.gap;
      } else {
        // What was lost stands at the bottom of the whole flow, however few came there right after Applied.
        if (box.kind === "lost") y = Math.max(y, bottom - lost);
        // And no band climbs to what a job ended with.
        const top = isEnd(box) ? Math.max(y, ...side(box.id, "to").map((b) => b.way.at(-1)?.top ?? 0)) : y;
        tops.set(box.id, top);
        y = top + rowOf(box);
      }
    }
    bottom = Math.max(bottom, y);
  }

  for (const { id } of boxes) {
    let out = tops.get(id)!, into = out;
    for (const band of side(id, "from")) { band.way.unshift({ column: column.get(id)!, top: out }); out += band.thick; }
    // What comes from the furthest stage goes in at the top.
    for (const band of side(id, "to").sort((a, b) => column.get(b.from)! - column.get(a.from)!)) { band.way.push({ column: column.get(id)!, top: into }); into += band.thick; }
  }
  return { columns: last + 1, height: Math.max(0, bottom - FLOW.gap), bands: placed, boxes: boxes.map((b) => ({ ...b, column: column.get(b.id)!, top: tops.get(b.id)!, height: heights.get(b.id)! })) };
}

/** A band as one shape, with `step` from one column to the next. */
export function shapeOf({ way, thick }: PlacedBand, step: number): string {
  const line = (down: number, points: PlacedBand["way"]) => points.slice(1).map((to, i) => {
    const middle = ((points[i].column + to.column) / 2) * step;
    return `C${middle} ${points[i].top + down} ${middle} ${to.top + down} ${to.column * step} ${to.top + down}`;
  }).join("");
  const back = [...way].reverse();
  return `M${way[0].column * step} ${way[0].top}${line(0, way)}L${back[0].column * step} ${back[0].top + thick}${line(thick, back)}Z`;
}
