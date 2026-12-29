import { openStages } from "./funnel";
import { boardOrder } from "./kanban";
import { highestRank, stageRules, textOf, versionedName } from "./stage";
import { rankOf } from "./status";
import type { Application, AssetDoc, PickEntry, Settings, StatusEntry } from "./types";

export interface StageCount {
  id: string;
  label: string;
  /** How many are at this stage. */
  now: number;
  /** How many got this far, wherever they are now. */
  got: number;
  /** `got` in whole percent of those that got to Applied: 0 is less than half a percent, and 100 is all of them, never
   * nearly all. Null where that says nothing, also where nobody got to. */
  share: number | null;
}

/** The applications of one channel or one resume. */
export interface SplitRow {
  /** Empty for those that name none. */
  id: string;
  label: string;
  size: number;
  stages: StageCount[];
}

/** From how many applied ones on a share says something. "1 of 2, 50%" does not. */
const SHARE_FROM = 10;

/** What a person knows an entry of a list by: its id where a record has no label, and "?" where it has neither. */
const nameOf = ({ id, label }: PickEntry): string => textOf(label) || textOf(id) || "?";

const countAt = (apps: Application[], { id }: StatusEntry): number => apps.filter(({ statusId }) => statusId === id).length;

/** The open stages in their order, an archived one only while an application is in it. */
export const shownStages = (apps: Application[], settings: Settings): StatusEntry[] =>
  openStages(settings).filter((stage) => !stage.archived || countAt(apps, stage) > 0);

/** How many applications are at each of these stages, and how many got that far by `highestRank`. The share is of those
 * that got to Applied, so only a later stage has one. Where Applied was deleted, it is of all, at every stage. */
export function stageCounts(apps: Application[], stages: StatusEntry[], settings: Settings): StageCount[] {
  const rules = stageRules(settings);
  const ranks = apps.map((app) => highestRank(app, rules));
  const gotTo = (rank: number) => ranks.filter((highest) => highest >= rank).length;
  const appliedRank = rules.applied && rankOf(rules.applied.stageRank);
  const base = appliedRank === undefined ? apps.length : gotTo(appliedRank);
  return stages.map((stage) => {
    const rank = rankOf(stage.stageRank), got = gotTo(rank);
    const hasShare = base >= SHARE_FROM && got > 0 && (appliedRank === undefined || rank > appliedRank);
    const share = Math.min(Math.round((got * 100) / base), got < base ? 99 : 100);
    return { id: stage.id, label: nameOf(stage), now: countAt(apps, stage), got, share: hasShare ? share : null };
  });
}

/** The share of a `StageCount` in words. */
export const shareWords = (share: number): string => (share === 0 ? "under 1%" : `${share}%`);

/** Whom every share is of, to stand after it: "40% of those that applied". */
export const shareOf = (settings: Settings): "of those that applied" | "of all" =>
  stageRules(settings).applied ? "of those that applied" : "of all";

/** One row for each channel or resume that an application names, the largest first. Every row has the same stages, and its
 * shares are of its own applied ones. */
export function splitBy(apps: Application[], settings: Settings, by: "channel" | "resume", assets: Record<string, AssetDoc>): SplitRow[] {
  const groups = new Map<string, Application[]>();
  for (const app of apps) {
    const id = textOf(by === "channel" ? app.channelId : app.resumeAssetId);
    const group = groups.get(id);
    if (group) group.push(app);
    else groups.set(id, [app]);
  }

  const labelOf = by === "channel" ? channelLabel(settings) : resumeLabel(assets);
  const stages = shownStages(apps, settings);
  return [...groups]
    .map(([id, group]) => ({ id, label: labelOf(id), size: group.length, stages: stageCounts(group, stages, settings) }))
    // The id at the end, so that no order depends on how the records are stored.
    .sort((a, b) => b.size - a.size || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}

/** The stored id for a channel that is no longer in the list. */
const channelLabel = ({ pickLists }: Settings) => (id: string): string => {
  const channel = pickLists.channels.find((entry) => entry.id === id);
  return channel ? nameOf(channel) : id || "No channel";
};

/** As in the list that a job chooses its resume from. */
const resumeLabel = (assets: Record<string, AssetDoc>) => (id: string): string => {
  if (!id) return "No resume linked";
  const asset = assets[id];
  return asset ? versionedName(asset) : "Deleted resume";
};

/** "79 open, 61 closed: Rejected (41), Withdrawn (7), Ghosted (13)." The closed stages stand in the order of the board, each
 * as the person wrote it. The count stands behind in brackets, since a name can begin or end with a number, or hold a comma.
 * Whether an application at a stage that was deleted is open or closed is not known, so those are counted apart. */
export function stageSentence(apps: Application[], settings: Settings): string {
  const open = openStages(settings).reduce((sum, stage) => sum + countAt(apps, stage), 0);
  const closed = boardOrder(settings).filter(({ group }) => group !== "open")
    .map((stage) => ({ n: countAt(apps, stage), label: nameOf(stage) })).filter(({ n }) => n > 0);
  const shut = closed.reduce((sum, { n }) => sum + n, 0);
  const gone = apps.length - open - shut;

  const parts = [`${open} open`];
  if (gone > 0) parts.push(`${gone} at a deleted stage`);
  if (shut > 0) parts.push(`${shut} closed: ${closed.map(({ n, label }) => `${label} (${n})`).join(", ")}`);
  return `${parts.join(", ")}.`;
}
