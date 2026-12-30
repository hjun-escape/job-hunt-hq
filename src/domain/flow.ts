import { reachedApplied } from "./appliedOn";
import { boardOrder, columnNames, columnStages, GONE } from "./kanban";
import { channelLabel } from "./pickLists";
import { hasAppliedDate, highestRank, isSent, movesInOrder, stageIdsOf, stageRules, stagesOf, textOf, type Move, type StageRules } from "./stage";
import { rankOf } from "./status";
import { COLORS, type ActivityEntry, type Application, type ColorToken, type Settings, type StatusEntry } from "./types";

/** Where the flow begins: at Added with every job, at Applied, or at the channels, with a box for each. */
export type FlowStart = "all" | "applied" | "source";
/** `source`: the box of a channel. */
export type FlowKind = "added" | "source" | "applied" | "stage" | "waiting" | "notYet" | "won" | "lost";
/** `name`: the label, and where that alone would not tell the box from another one, what the board calls the column of its stage. The
 * box of a stage that jobs came to after a further one says so in it: "Screening after Online assessment". `stage`, only for a
 * box of kind "stage": the id of that stage, which can have more than one box, and `stageName`, what the stage itself is called. */
export interface FlowBox { id: string; kind: FlowKind; label: string; name: string; color: ColorToken; apps: Application[]; here: number; stage?: string; stageName?: string }
export interface FlowBand { from: string; to: string; count: number }
/** The boxes from top to bottom, and the bands between them. */
export interface Flow { boxes: FlowBox[]; bands: FlowBand[] }

const ADDED = "added", WAITING = "waiting", NOT_YET = "notYet", UNKNOWN = "unknown";
/** The two channels that the flow knows, by the ids that they have in every tracker. */
const RECRUITER = "recruiter-inbound", REFERRAL = "referral";
/** The labels of the boxes that only the flow has. */
const OWN = { [ADDED]: "Added", [NOT_YET]: "Not applied yet", [WAITING]: "Waiting for a reply" };
const idOf = ({ id }: StatusEntry): string => `stage:${id}`;
const boxOfChannel = (id: string): string => `channel:${id}`;
const labelOf = ({ id, label }: StatusEntry): string => textOf(label) || textOf(id) || "?";

/** The stages as the board has them: all of them in its order, Applied, the place of each open one by its id, and the ones that
 * come after Applied, by their ids too. */
export interface Board { settings: Settings; rules: StageRules; order: StatusEntry[]; applied: StatusEntry; places: Map<string, number>; later: Map<string, StatusEntry> }

/** Null without an open stage Applied, from which the flow starts. */
export function boardOf(settings: Settings): Board | null {
  const rules = stageRules(settings), { applied } = rules;
  if (applied?.group !== "open") return null;
  const order = boardOrder(settings).filter((s) => rules.status(s.id) === s), open = order.filter((s) => s.group === "open");
  return {
    settings, rules, order, applied,
    places: new Map(open.map((s, i) => [s.id, i])),
    later: new Map(open.filter((s) => s !== applied && rankOf(s.stageRank) >= rankOf(applied.stageRank)).map((s) => [s.id, s])),
  };
}

/** The open stages that a job was at, one after the other and without slips, at the end the one it is at now. `undated`: the moves that
 * have no place in that order.
 *
 * A slip is a card that was dropped on a wrong stage and put right on the same home day. Nobody can edit the activity, so that stage would
 * stand there for good. It is one that the job came to on the day on which it was back at an earlier open one, as `appliedOn` reads a slip,
 * or back at the open one that it had left, whatever lay between. A closed job that goes to a stage and back to its end on one day made
 * none: that is the only way to add a stage later on. */
function openStagesOf(app: Application, { rules, places }: Board): { been: string[]; undated: readonly ActivityEntry[] } {
  const { moves: made, undated } = movesInOrder(app, rules);
  const placeOf = (id = "") => places.get(id) ?? NaN; // which is not after any other place
  // One that does not say where it came from goes on from where the one before led.
  const moves = made.map((move, i): Move => ({ ...move, from: move.from || made[i - 1]?.to }));
  const slips = new Set<Move>();
  moves.forEach(({ to = "", day }, i) => {
    if (day === undefined || !places.has(to)) return;
    const before = moves.slice(0, i).filter((move) => move.day === day), left = before.findIndex(({ from }) => from === to);
    before.forEach((move, k) => { if (placeOf(move.to) > placeOf(to) || (left >= 0 && k >= left)) slips.add(move); });
  });
  const been = moves.flatMap((move, i) => [
    move.from === moves[i - 1]?.to ? undefined : move.from, // else the move before led there
    slips.has(move) ? undefined : move.to,
  ]);
  return { been: [...been, app.statusId].filter((id): id is string => places.has(id ?? "")), undated };
}

/** Whether a job was at this open stage, wherever it is now. A slip does not count. A move without a place in the order does. */
export function wasAt(app: Application, id: string, board: Board): boolean {
  const { been, undated } = openStagesOf(app, board);
  return been.includes(id) || undated.some(({ from, to }) => from === id || to === id);
}

/** The stages after Applied that a job went through, each of them once, in the order in which it came to them last, see `openStagesOf`.
 *
 * An open job ends with the stage it is at. If it went back to Applied or before, what lay further than all it reached since is left
 * out, until it is closed. A stage that only a move without a place in the order names stands where the board has it, before the first
 * further one of the way. Where none is further, it is the last one of a closed job, and an open one is known to be somewhere else. */
export function wayOf(app: Application, board: Board): StatusEntry[] {
  const { places, later } = board, { been, undated } = openStagesOf(app, board);
  const placeOf = (id: string) => places.get(id)!;
  const isOpen = places.has(app.statusId);
  const back = isOpen ? been.map((id) => later.has(id)).lastIndexOf(false) : -1; // the last time at Applied or before
  const furthest = Math.max(...been.slice(back + 1).map(placeOf));
  const reached = been.filter((id, i) => later.has(id) && (i > back || placeOf(id) <= furthest));
  const way = reached.filter((id, i) => reached.lastIndexOf(id) === i);

  for (const id of undated.flatMap(({ from = "", to = "" }) => [from, to])) {
    if (!later.has(id) || way.includes(id)) continue;
    const further = way.findIndex((other) => placeOf(other) > placeOf(id));
    if (further >= 0) way.splice(further, 0, id);
    else if (!isOpen) way.push(id);
  }
  return way.map((id) => later.get(id)!);
}

/** A box on the way of one job. `known`, only for one of a stage after Applied: the stages that it is known by, its own at the end.
 * `channel`, only for one of a channel: its id, empty for the jobs that name none. */
interface Stop { id: string; known?: StatusEntry[]; channel?: string }

/** The box of each stage on a way. A stage that lies further on the board than all before it has its usual box, known by itself
 * alone. One that comes after a further stage has another box, right of the one of that stage and known by it too, and by the
 * ones that this came after, each further than the next. So no band ever runs back, whatever a history holds. */
function boxesOn(way: StatusEntry[], { places }: Board): Stop[] {
  const placeOf = ({ id }: StatusEntry) => places.get(id)!;
  let known: StatusEntry[] = [];
  return way.map((stage) => {
    known = [...known.filter((before) => placeOf(before) > placeOf(stage)), stage];
    return { id: known.length === 1 ? idOf(stage) : `way:${JSON.stringify(known.map(({ id }) => id))}`, known };
  });
}

/** From left to right: each usual box, then those that come after it, in the order of the board. */
const byWay = ({ places }: Board) => (a: StatusEntry[], b: StatusEntry[]): number => {
  const [one, other] = [a, b].map((known) => known.map(({ id }) => places.get(id)!)), i = one.findIndex((place, k) => place !== other[k]);
  return i < 0 ? one.length - other.length : one[i] - (other[i] ?? -1);
};

/** The stage after Applied that only the stored rank of a job tells, none where another one may be meant.
 *
 * Where the moves do not tell the whole way, that rank can know more than they do: an import often says how far a job got and not
 * when. Only there does `highestRank` count it. Two stages can have one rank, also a won one or a lost one, which keeps its own for the
 * day on which it is open again. And where a stage is gone, it may be the rank of that one. */
export function stageOfRank(app: Application, { rules, order, applied, later }: Board): StatusEntry | undefined {
  const named = stagesOf(app, rules);
  if (named.length < stageIdsOf(app).length) return undefined;
  const highest = highestRank(app, rules), isOfRank = ({ stageRank }: StatusEntry) => rankOf(stageRank) === highest;
  const [stage, another] = order.filter(isOfRank); // a lost one that has none, and so 0, is never among them: a stored 0 says nothing
  return highest > rankOf(applied.stageRank) && !named.some(isOfRank) && stage && !another ? later.get(stage.id) : undefined;
}

/** A way with the stages that every job goes through which got further. One that no move led to stands before the first further
 * one of the way. `isWon`: a job that was won got further than all of them, any other one as far as its way goes. */
function withEvery(way: StatusEntry[], isWon: boolean, { places, later }: Board): StatusEntry[] {
  const all = [...way];
  for (const stage of later.values()) {
    if (stage.through !== "every" || all.includes(stage)) continue;
    const further = all.findIndex(({ id }) => places.get(id)! > places.get(stage.id)!);
    if (further >= 0) all.splice(further, 0, stage);
    else if (isWon) all.push(stage);
  }
  return all;
}

/** Whether a recruiter wrote first to a job that `reachedApplied` counts, and nobody applied to it: it has no date and was never at
 * Applied but by a slip. It got further than that, by a stage that it names or by its stored rank. A stored rank that is no more than the
 * one of Applied says that somebody applied. `appliedDayUnknown` does not: clearing a wrong date sets that mark as well. */
function cameFirst(app: Application, board: Board): boolean {
  const { rules, applied } = board;
  if (textOf(app.channelId) !== RECRUITER || hasAppliedDate(app) || wasAt(app, applied.id, board)) return false;
  return highestRank(app, rules) > rankOf(applied.stageRank) || stagesOf(app, rules).some((stage) => stage !== applied && isSent(stage, applied));
}

/** Whether a job was applied to or a recruiter wrote first, `hasBegun`, and the stages after Applied on its way, in the order in which it
 * came to each of them last, see `wayOf`. Whether it was applied to is what `reachedApplied` says, open or closed. So closing a job whose
 * moves tell its whole way never changes that. A job where a recruiter came first goes through no stage only because every job does:
 * nobody read an application. */
function courseOf(app: Application, board: Board): { hasBegun: boolean; isFirst: boolean; way: StatusEntry[] } {
  if (!reachedApplied(app, board.settings)) return { hasBegun: false, isFirst: false, way: [] };
  const group = board.rules.status(app.statusId)?.group, isFirst = cameFirst(app, board);
  const been = wayOf(app, board), guessed = group === "open" ? undefined : stageOfRank(app, board); // an open job is where it is
  const known = guessed ? [...been, guessed] : been;
  return { hasBegun: true, isFirst, way: isFirst ? known : withEvery(known, group === "won", board) };
}

/** What a closed job came from when it ended, as its last band in the flow says it. `place`: where that stands among the stages, only for
 * comparing: before all of them for a job that nobody applied to, and after them for one that was won. `words`: to be read behind the
 * stage that it ended at, as in "Rejected after Screening". They are empty for a job that is open or was won, for one at a stage that is
 * gone, which may be no end at all, and where a recruiter wrote first and no more is known. */
export function beforeEnd(app: Application, board: Board): { place: number; words: string } {
  const { hasBegun, isFirst, way } = courseOf(app, board), group = board.rules.status(app.statusId)?.group, last = way.at(-1);
  const words = last ? `after ${labelOf(last)}` : !hasBegun ? "before applying" : isFirst ? "" : "after applying";
  return {
    place: group === "won" ? Infinity : hasBegun ? board.places.get((last ?? board.applied).id)! : -1,
    words: group === undefined || group === "open" || group === "won" ? "" : words,
  };
}

/** The boxes one job goes through, from left to right, and none for a job that is not in a flow with this start: those of its way, see
 * `courseOf` and `boxesOn`. A job where a recruiter came first goes through the box of that channel in place of Applied. */
function pathOf(app: Application, board: Board, start: FlowStart): Stop[] {
  const { rules, applied } = board, { hasBegun, isFirst, way } = courseOf(app, board);
  const now = rules.status(app.statusId), end = now ? idOf(now) : UNKNOWN;
  const open = now?.group === "open", added = start === "all" ? [{ id: ADDED }] : [];
  if (!hasBegun) return start === "all" ? [{ id: ADDED }, { id: open ? NOT_YET : end }] : [];

  const channel = textOf(app.channelId);
  if (isFirst && start === "applied") return [];
  const path = [...added, isFirst || start === "source" ? { id: boxOfChannel(channel), channel } : { id: idOf(applied) }, ...boxesOn(way, board)];
  return open && way.length > 0 ? path : [...path, { id: open ? WAITING : end }];
}

/** What each box is called, by its id. The names go by the columns of the board, also by an empty one, and not by the boxes that
 * are there. So one that is told apart stays so when the other box goes. A stage without a column, an archived one that jobs only
 * went through, comes after them, then each of the `channels`, and last of all each box that is known by its way: a stage can be
 * called just like one. */
function namesOf(apps: Application[], { settings, order }: Board, channels: string[], ways: Map<string, StatusEntry[]>): Map<string, string> {
  const onBoard = new Set(columnStages(apps, settings, true));
  const called = [
    ...Object.entries(OWN).map(([id, label]) => ({ box: id, id, label })),
    ...[...order.filter((s) => onBoard.has(s)), ...order.filter((s) => !onBoard.has(s))].map((s) => ({ box: idOf(s), id: s.id, label: labelOf(s) })),
    { ...GONE, box: UNKNOWN },
    ...channels.map((id) => ({ box: boxOfChannel(id), id: id || "none", label: channelLabel(settings)(id) })), // or a second "No channel" had empty brackets
  ];
  const names = new Map(columnNames(called).map((name, i) => [called[i].box, name]));
  const all = [...called.map(({ box, id }) => ({ box, id, label: names.get(box)! })), ...[...ways].filter(([box]) => !names.has(box)).map(([box, known]) =>
    ({ box, id: known.at(-1)!.id, label: known.map((s) => names.get(idOf(s))!).reverse().join(" after ") }))];
  return new Map(columnNames(all).map((name, i) => [all[i].box, name]));
}

export function flowOf(apps: Application[], settings: Settings, start: FlowStart): Flow | null {
  const board = boardOf(settings);
  if (!board) return null;
  const { order, applied } = board;

  const at = new Map<string, { apps: Application[]; here: number }>(), between = new Map<string, FlowBand>();
  const ways = new Map<string, StatusEntry[]>(); // what each box of a stage after Applied is known by
  const found = new Set<string>(); // the channels that have a box
  for (const app of apps) {
    const path = pathOf(app, board, start);
    path.forEach(({ id, known, channel }, i) => {
      const place = at.get(id) ?? { apps: [], here: 0 };
      at.set(id, place);
      if (known) ways.set(id, known);
      if (channel !== undefined) found.add(channel);
      place.apps.push(app);
      if (i === path.length - 1) { place.here += 1; return; }
      const to = path[i + 1].id, key = JSON.stringify([id, to]), band = between.get(key) ?? { from: id, to, count: 0 };
      band.count += 1;
      between.set(key, band);
    });
  }
  // In the order of Settings, and after them those that are gone.
  const channels = [...new Set([...settings.pickLists.channels.map(({ id }) => id), ...[...found].sort()])];
  const names = namesOf(apps, board, channels, ways);
  const box = (id: string, kind: FlowKind, label: string, color?: ColorToken): FlowBox[] => {
    const place = at.get(id);
    return place ? [{ id, kind, label, name: names.get(id)!, color: COLORS.find((c) => c === color) ?? "gray", ...place }] : [];
  };
  const stage = (s: StatusEntry, kind: FlowKind) => box(idOf(s), kind, labelOf(s), s.color);
  // The smallest at the top, above Applied too: at the bottom its band would cross all the others.
  const sizeOf = (channel: string) => at.get(boxOfChannel(channel))!.apps.length;
  const sources = channels.filter((id) => found.has(id)).sort((a, b) => sizeOf(a) - sizeOf(b)).flatMap((id) => {
    const color = settings.pickLists.channels.find((channel) => channel.id === id)?.color;
    const usual = id === RECRUITER ? "purple" : id === REFERRAL ? "green" : "blue";
    return box(boxOfChannel(id), "source", channelLabel(settings)(id), COLORS.find((c) => c === color) ?? usual);
  });
  const inOrder = byWay(board);
  const later = [...ways].sort(([, a], [, b]) => inOrder(b, a)).flatMap(([id, known]) => {
    const own = known.at(-1)!;
    return box(id, "stage", labelOf(own), own.color).map((b) => ({ ...b, stage: own.id, stageName: names.get(idOf(own)) }));
  });
  const boxes = [
    ...box(ADDED, "added", OWN[ADDED]), ...sources, ...stage(applied, "applied"), ...order.filter((s) => s.group === "won").flatMap((s) => stage(s, "won")),
    ...later, ...box(NOT_YET, "notYet", OWN[NOT_YET]), ...box(WAITING, "waiting", OWN[WAITING], "amber"),
    ...order.filter((s) => s.group !== "open" && s.group !== "won").flatMap((s) => stage(s, "lost")), ...box(UNKNOWN, "lost", GONE.label),
  ];
  const place = new Map(boxes.map(({ id }, i) => [id, i]));
  const bands = [...between.values()].sort((a, b) => place.get(a.from)! - place.get(b.from)! || place.get(a.to)! - place.get(b.to)!);
  return { boxes, bands };
}
