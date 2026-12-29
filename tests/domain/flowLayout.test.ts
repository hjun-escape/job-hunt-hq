import { expect, it } from "vitest";
import { flowOf, type FlowStart } from "../../src/domain/flow";
import { FLOW, layoutFlow, shapeOf } from "../../src/domain/flowLayout";
import type { Application } from "../../src/domain/types";
import { anyJobs, app, fromAnywhere, settings, went } from "./made";

const placed = (apps: Application[], start: FlowStart = "all") => layoutFlow(flowOf(apps, settings, start)!);
const many = (n: number, status: string, stage = "applied") => Array.from({ length: n }, (_, i) => app(`${status}${stage}${i}`, status, { activity: [{ at: "2026-12-02T12:00:00.000Z", type: "status", from: stage, to: status }] }));

it("has the sizes of the design, the row of a thumb among them", () => {
  expect(FLOW).toEqual({ all: 260, one: 24, box: 4, band: 2, row: 44, gap: 8, column: 130 });
});
it("has nothing to place where nobody applied", () => {
  for (const nothing of [layoutFlow({ boxes: [], bands: [] }), placed([app("s")], "applied")]) expect(nothing).toEqual({ columns: 1, height: 0, boxes: [], bands: [] });
});
it("puts each further stage in a column further to the right, and every end in the last one", () => {
  const apps = [app("s"), ...many(3, "applied"), ...many(2, "screening"), ...many(2, "oa"), ...many(1, "interviewing"), ...many(4, "rejected"), ...many(1, "accepted"), ...many(1, "ghosted", "saved")];
  const columns = (start: "all" | "applied") => Object.fromEntries(placed(apps, start).boxes.map((b) => [b.label, b.column]));
  expect(columns("all")).toEqual({ Added: 0, Applied: 1, "Not applied yet": 1, Screening: 2, "Waiting for a reply": 2, "Online assessment": 3, Interviewing: 4, Accepted: 5, Rejected: 5, Ghosted: 5 });
  expect(columns("applied")).toEqual({ Applied: 0, Screening: 1, "Waiting for a reply": 1, "Online assessment": 2, Interviewing: 3, Accepted: 4, Rejected: 4 });
  expect(placed([app("s")]).columns).toBe(2);
  expect(placed(many(1, "applied"), "applied").columns).toBe(2);
});
it("puts every channel in the column of Applied, the one of a recruiter who wrote first above it", () => {
  const apps = [app("s"), ...many(3, "applied"), went("a", ["saved", "screening"], { channelId: "recruiter-inbound" }), app("b", "screening", { channelId: "referral" })];
  const places = (start: FlowStart) => placed(apps, start).boxes.filter((b) => b.column < 2).sort((a, b) => a.column - b.column || a.top - b.top).map((b) => [b.label, b.column]);
  expect(places("all")).toEqual([["Added", 0], ["Recruiter reached out", 1], ["Applied", 1], ["Not applied yet", 1]]);
  expect(places("source")).toEqual([["Referral", 0], ["Recruiter reached out", 0], ["Company site", 0], ["Screening", 1], ["Waiting for a reply", 1]]);
});
it("puts the box of a stage that comes after a further one right of that one, before the next stage of the board", () => {
  const { columns, boxes } = placed([went("a", ["applied", "oa", "screening"]), went("b", ["applied", "screening", "oa", "interviewing"]), went("c", ["applied", "interviewing", "oa", "screening", "rejected"]), went("d", ["applied", "interviewing", "screening"])]);
  const names = Array.from({ length: columns }, (_, c) => boxes.filter((b) => b.column === c).map((b) => b.name).join());
  expect(names).toEqual(["Added", "Applied", "Screening", "Online assessment", "Screening after Online assessment",
    "Interviewing", "Screening after Interviewing", "Online assessment after Interviewing", "Screening after Online assessment after Interviewing", "Rejected"]);
});
it("draws to scale, but nothing too thin to see or to press", () => {
  const { boxes, bands } = placed([...many(500, "rejected"), ...many(1, "ghosted")]);
  const box = (label: string) => boxes.find((b) => b.label === label)!;
  expect(box("Applied").height).toBeCloseTo((500 / 501) * FLOW.all + FLOW.band);
  expect([box("Ghosted").height, bands.at(-1)!.thick]).toEqual([FLOW.box, FLOW.band]);
  expect(placed(many(2, "applied")).boxes[0].height).toBe(2 * FLOW.one);
});
it("has what was won at the top of the last column and what was lost at the bottom", () => {
  const { boxes } = placed([...many(3, "applied"), ...many(1, "accepted", "oa"), ...many(4, "rejected"), ...many(1, "withdrawn"), ...many(1, "gone")]);
  const last = boxes.filter((b) => b.column === 3).sort((a, b) => a.top - b.top);
  expect([last.map((b) => b.label), last[0].top]).toEqual([["Accepted", "Rejected", "Withdrawn", "Unknown status"], 0]);
});
it("keeps Rejected under Accepted also where the columns before are no taller than one of them", () => {
  const { height, boxes } = placed([...many(1, "accepted"), ...many(1, "rejected")]);
  expect([boxes.map((b) => [b.label, b.column, b.top]), height]).toEqual([[["Added", 0, 0], ["Applied", 1, 0], ["Accepted", 2, 0], ["Rejected", 2, FLOW.row + FLOW.gap]], 2 * FLOW.row + FLOW.gap]);
});
it.each([[40, 1], [8, 12], [1, 2], [0, 3]])("keeps Rejected at the bottom with %i that came from Applied and %i from Screening", (applied, screening) => {
  const { height, boxes } = placed([...many(5, "applied"), ...many(1, "screening"), ...many(applied, "rejected"), ...many(screening, "rejected", "screening")]);
  const [waiting, rejected] = ["Waiting for a reply", "Rejected"].map((label) => boxes.find((b) => b.label === label)!);
  expect(rejected.top).toBeGreaterThan(waiting.top);
  expect(rejected.top + Math.max(FLOW.row, rejected.height)).toBeCloseTo(height);
});
it("puts an end no lower than the lowest band that leads there", () => {
  const { boxes, bands } = placed([...many(60, "applied"), ...many(40, "rejected"), ...many(1, "rejected", "oa"), ...many(1, "interviewing"), ...many(1, "screening")]);
  expect(boxes.find((b) => b.label === "Rejected")!.top).toBe(bands.find((b) => b.count === 40)!.way.at(-2)!.top);
});
it("keeps boxes and bands apart and in order, whatever the histories hold", () => {
  const ids = [...settings.pickLists.statuses.map((s) => s.id), "gone"], faults: string[] = [];
  for (let seed = 1; seed <= 300; seed += 1) {
    const apps = fromAnywhere(anyJobs(seed, 1 + (seed % 10 ? seed % 60 : seed * 4), ids), seed);
    for (const start of ["all", "applied", "source"] as const) {
      // One `expect` for each of the many thousand places takes much longer than all the rest.
      const check = (isRight: boolean, what: string) => { if (!isRight) faults.push(`${what}: seed ${seed}, ${start}`); };
      const inOrder = (list: number[], what: string) => check(list.every((n, i) => i === 0 || n >= list[i - 1]), what);
      const { columns, height, boxes, bands } = placed(apps, start);
      const place = new Map(boxes.map((b, i) => [b.id, i])), column = new Map(boxes.map((b) => [b.id, b.column]));
      // In a column: the boxes, and the bands that pass it, each with the place of its box in the list and where it comes from.
      const inside = Array.from({ length: columns }, (): { top: number; end: number; place: number }[] => []);
      for (const b of boxes) inside[b.column].push({ top: b.top, end: b.top + Math.max(FLOW.row, b.height), place: place.get(b.id)! });
      for (const { from, to, way, thick } of bands) {
        const [a, b] = [from, to].map((id) => boxes.find((x) => x.id === id)!), isEnd = b.kind === "won" || b.kind === "lost";
        check(b.column > a.column && way.length === b.column - a.column + 1 && way.every((p, i) => p.column === a.column + i), "a band that misses a column or does not run to the right");
        for (const [end, p] of [[a, way[0]], [b, way.at(-1)!]] as const) check(p.top >= end.top - 0.01 && p.top + thick <= end.top + end.height + 0.01, "a band beside its box");
        way.slice(1, -1).forEach((p) => inside[p.column].push({ top: p.top, end: p.top + thick, place: place.get(to)! - a.column / 100 }));
        for (let i = 2; i < way.length - (isEnd ? 0 : 1); i += 1) check(way[i].top >= way[i - 1].top - 0.01, "a band that climbs again"); // once down it stays down
      }
      for (const list of inside) {
        list.sort((x, y) => x.top - y.top).forEach(({ top, end }, i) => check(top >= (i ? list[i - 1].end + FLOW.gap - 0.01 : 0) && end <= height + 0.01, "two on one place, or one outside"));
        inOrder(list.map((x) => x.place), "a column out of order");
      }
      for (const { id } of boxes) {
        const [out, into] = [bands.filter((b) => b.from === id).sort((x, y) => x.way[0].top - y.way[0].top), bands.filter((b) => b.to === id).sort((x, y) => x.way.at(-1)!.top - y.way.at(-1)!.top)];
        inOrder(out.map((b) => place.get(b.to)!), "bands that leave out of order");
        inOrder(into.map((b) => -column.get(b.from)!), "bands that arrive out of order");
        // On each side of a box the bands lie under one another, and none on another.
        out.slice(1).forEach((b, i) => check(b.way[0].top >= out[i].way[0].top + out[i].thick - 0.01, "bands on one another where they leave"));
        into.slice(1).forEach((b, i) => check(b.way.at(-1)!.top >= into[i].way.at(-1)!.top + into[i].thick - 0.01, "bands on one another where they arrive"));
      }
      const lost = boxes.filter((b) => b.kind === "lost");
      check(lost.length === 0 || Math.abs(Math.max(...lost.map((b) => b.top + Math.max(FLOW.row, b.height))) - height) < 0.005, "what was lost not at the bottom");
    }
  }
  expect(faults.slice(0, 5)).toEqual([]);
}, 30_000);
it("draws a band as one shape that stays level where it leaves and where it arrives", () => {
  expect(shapeOf({ from: "a", to: "b", count: 1, thick: 10, way: [{ column: 1, top: 0 }, { column: 2, top: 20 }] }, 100)).toBe("M100 0C150 0 150 20 200 20L200 30C150 30 150 10 100 10Z");
});
it("is quick with many jobs", () => {
  const apps = anyJobs(7, 5_000, settings.pickLists.statuses.map((s) => s.id)), started = performance.now();
  placed(apps);
  expect(performance.now() - started).toBeLessThan(1_000);
});
