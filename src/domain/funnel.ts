import { highestRank, stageRules } from "./stage";
import { rankOf } from "./status";
import type { Application, Settings, StatusEntry } from "./types";

export interface FunnelStage {
  id: string;
  label: string;
  stageRank: number;
  reached: number;
  /** reached / previous stage's reached; null for the first stage or when nothing reached the previous one. */
  conversion: number | null;
}
export type FunnelGrouping = "channel" | "resume";

/** Open statuses in funnel order. Archived ones stay: applications that reached them still count. */
export function openStages(settings: Pick<Settings, "pickLists">): StatusEntry[] {
  return settings.pickLists.statuses.filter((s) => s.group === "open").sort((a, b) => rankOf(a.stageRank) - rankOf(b.stageRank));
}

/** Spec §4: an application "reached" a stage when it got as far as its rank, whatever happened afterwards: `highestRank`,
 * as in `screenRate`, so that two pages never differ about the same jobs. */
export function funnel(apps: Application[], stages: StatusEntry[], settings: Pick<Settings, "pickLists" | "homeTz">): FunnelStage[] {
  const rules = stageRules(settings);
  const ranks = apps.map((a) => highestRank(a, rules));
  let previous: number | null = null;
  return stages.map((s) => {
    const stageRank = rankOf(s.stageRank);
    const reached = ranks.filter((rank) => rank >= stageRank).length;
    const conversion = previous == null || previous === 0 ? null : reached / previous;
    previous = reached;
    return { id: s.id, label: s.label, stageRank, reached, conversion };
  });
}

export function groupKey(app: Application, grouping: FunnelGrouping): string {
  return grouping === "channel" ? app.channelId : (app.resumeAssetId ?? "");
}

export function funnelBy(apps: Application[], stages: StatusEntry[], grouping: FunnelGrouping, settings: Pick<Settings, "pickLists" | "homeTz">): Map<string, FunnelStage[]> {
  const groups = new Map<string, Application[]>();
  for (const a of apps) {
    const k = groupKey(a, grouping);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  return new Map([...groups].map(([k, list]) => [k, funnel(list, stages, settings)] as const));
}

/** Spec §5 Assets: how many of the given applications reached the "screening" stage, and their share. */
export function screenRate(apps: Application[], settings: Settings): { reached: number; rate: number } | null {
  const stage = openStages(settings).find((s) => s.id === "screening");
  if (!stage || apps.length === 0) return null;
  const rules = stageRules(settings);
  const reached = apps.filter((a) => highestRank(a, rules) >= rankOf(stage.stageRank)).length;
  return { reached, rate: reached / apps.length };
}
