import { boardOf, stageOfRank, wasAt } from "./flow";
import { highestRank, stageRules } from "./stage";
import { rankOf } from "./status";
import type { Application, Settings, StatusEntry } from "./types";

/** Open statuses in funnel order. Archived ones stay: applications that reached them still count. */
export function openStages(settings: Pick<Settings, "pickLists">): StatusEntry[] {
  return settings.pickLists.statuses.filter((s) => s.group === "open").sort((a, b) => rankOf(a.stageRank) - rankOf(b.stageRank));
}

/** Whether a job counts as one that got to this open stage, wherever it is now. Every page that counts jobs asks this.
 *
 * It did when it got that far, by `highestRank`. At a stage after Applied that only some go through, it did only when it was
 * there: by its moves, see `wasAt`, or by a stored rank that can mean no other stage. So a slip does not count there, and one that
 * went back to Applied goes on counting, though the flow leaves that stage out until the job is closed. */
export function gotTo(stage: StatusEntry, settings: Settings): (app: Application) => boolean {
  const rules = stageRules(settings), rank = rankOf(stage.stageRank), board = boardOf(settings);
  if (board?.later.get(stage.id)?.through !== "some") return (app) => highestRank(app, rules) >= rank;
  return (app) => wasAt(app, stage.id, board) || stageOfRank(app, board)?.id === stage.id;
}

/** Spec §5 Assets: how many of the given applications reached the "screening" stage, and their share. */
export function screenRate(apps: Application[], settings: Settings): { reached: number; rate: number } | null {
  const stage = openStages(settings).find((s) => s.id === "screening");
  if (!stage || apps.length === 0) return null;
  const reached = apps.filter(gotTo(stage, settings)).length;
  return { reached, rate: reached / apps.length };
}
