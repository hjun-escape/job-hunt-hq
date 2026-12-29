import { compareDates } from "./dates";
import { priorityScore } from "./scoring";
import { rankReached } from "./status";
import type { Application, Settings, StatusEntry } from "./types";

export interface KanbanColumn {
  status: StatusEntry;
  apps: Application[];
  /** Its jobs are at stages that are gone from Settings. A job can leave this column, and none can be moved to it. */
  gone?: true;
}
/** The stage that stands for all that are gone. */
export const GONE: StatusEntry = { id: "?", label: "Unknown status", group: "open", stageRank: 0 };
const GROUPS: string[] = ["open", "won", "lost"];
/** The place of a stage's group. An import can leave the group out or write another one: such a stage comes last. */
const groupOrder = ({ group }: StatusEntry): number => (GROUPS.includes(group) ? GROUPS.indexOf(group) : GROUPS.length);

/** Every stage in the order of the board: the open ones by their ranks, then the won and the lost ones. Those of one rank
 * stay as Settings lists them, and so do all lost ones, whatever ranks they kept. */
export const boardOrder = ({ pickLists }: Pick<Settings, "pickLists">): StatusEntry[] =>
  [...pickLists.statuses].sort((a, b) => groupOrder(a) - groupOrder(b) || rankReached(a) - rankReached(b));

/** The stages that have a column while these jobs are on the board: the open ones, the closed ones only when asked, and
 * archived ones only while occupied. */
export function columnStages(apps: Application[], settings: Pick<Settings, "pickLists">, includeClosed: boolean): StatusEntry[] {
  const occupied = new Set(apps.map((a) => a.statusId));
  return boardOrder(settings).filter((s) => (s.group === "open" || includeClosed) && (!s.archived || occupied.has(s.id)));
}

/** What each of these is called where a name has to do without its place and its colour, as for a screen reader. Two stages can
 * have one label: from the second one on the id tells them apart. A label can be the name that another one got so, and then it gets
 * its own id behind that. */
export function columnNames(stages: Pick<StatusEntry, "id" | "label">[]): string[] {
  const names = new Set<string>();
  for (const { id, label } of stages) {
    let name = label;
    while (names.has(name)) name = `${name} (${id})`;
    names.add(name);
  }
  return [...names];
}

/** One column per status in the order of `columnStages`; cards ranked by priority score (unscored last), then most recently
 * updated. Jobs whose stage is gone share a column, the last one, so that the board leaves out none that the table shows. */
export function kanbanColumns(apps: Application[], settings: Settings, includeClosed: boolean): KanbanColumn[] {
  const statuses = columnStages(apps, settings, includeClosed);
  const rank = (a: Application) => priorityScore(a, settings.priorityWeights) ?? -1;
  const ranked = (of: Application[]) => of.sort((x, y) => rank(y) - rank(x) || compareDates(y.updatedAt, x.updatedAt));
  const columns: KanbanColumn[] = statuses.map((status) => ({ status, apps: ranked(apps.filter((a) => a.statusId === status.id)) }));
  const known = new Set(settings.pickLists.statuses.map((s) => s.id)), others = apps.filter((a) => !known.has(a.statusId));
  return others.length ? [...columns, { status: GONE, apps: ranked(others), gone: true }] : columns;
}
