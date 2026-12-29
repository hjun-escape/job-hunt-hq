import { highestRank, stageRules } from "./stage";
import { rankOf } from "./status";
import type { Application, Settings, StatusEntry } from "./types";

/** Open statuses in funnel order. Archived ones stay: applications that reached them still count. */
export function openStages(settings: Pick<Settings, "pickLists">): StatusEntry[] {
  return settings.pickLists.statuses.filter((s) => s.group === "open").sort((a, b) => rankOf(a.stageRank) - rankOf(b.stageRank));
}

/** Spec §5 Assets: how many of the given applications reached the "screening" stage, and their share. */
export function screenRate(apps: Application[], settings: Settings): { reached: number; rate: number } | null {
  const stage = openStages(settings).find((s) => s.id === "screening");
  if (!stage || apps.length === 0) return null;
  const rules = stageRules(settings);
  const reached = apps.filter((a) => highestRank(a, rules) >= rankOf(stage.stageRank)).length;
  return { reached, rate: reached / apps.length };
}
