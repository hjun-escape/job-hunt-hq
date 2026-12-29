import { defaultPickLists } from "./defaults";
import { isRow } from "./profile";
import { APPLIED, hasAppliedDate, isSent, stageIdsOf, textOf } from "./stage";
import { listOf, rankOf } from "./status";
import type { PickEntry, PickListName, PickLists, Profile, RecordSets, Settings, StatusEntry } from "./types";

export const PICK_LIST_LABELS: Record<PickListName, string> = {
  statuses: "Statuses",
  channels: "Channels",
  countries: "Countries",
  workModes: "Work modes",
  employmentTypes: "Employment types",
  hiringTracks: "Hiring tracks",
  levels: "Levels",
  roleFamilies: "Role families",
  roundTypes: "Interview round types",
  contactRelationships: "Contact relationships",
  assetKinds: "Asset kinds",
  answerKinds: "Answer kinds",
  answerThemes: "Answer themes",
  prepKinds: "Prep kinds",
  closedReasons: "Closed reasons",
};

/** What Settings calls the two answers of a stage to whether the jobs that get further went through it. */
export const THROUGH_LABELS: Record<NonNullable<StatusEntry["through"]>, string> = {
  every: "Always went through it",
  some: "Went through it only if they were here",
};

/** What the dashboard and the flow call a channel by its id: the id itself for one that is no longer in the list, or has no name there. */
export const channelLabel = ({ pickLists }: Pick<Settings, "pickLists">) => (id: string): string => {
  const channel = pickLists.channels.find((entry) => entry.id === id);
  return textOf(channel?.label) || id || (channel ? "?" : "No channel");
};

/** Lower-case, letters and digits of any script, hyphen-joined, unique within `existing`. */
export function slugId(label: string, existing: PickEntry[]): string {
  const base = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "item";
  const taken = new Set(existing.map((e) => e.id));
  let id = base;
  let n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

/** Adds it at the end, or before the entry that stands at `at`. */
export function addEntry<T extends PickEntry>(list: T[], entry: T, at = list.length): T[] {
  if (list.some((e) => e?.id === entry.id)) throw new Error(`Duplicate id "${entry.id}"`);
  if (!entry.label.trim()) throw new Error("Label is required");
  return [...list.slice(0, at), entry, ...list.slice(at)];
}

export function updateEntry<T extends PickEntry>(list: T[], id: string, patch: Partial<Omit<T, "id">>): T[] {
  return list.map((e) => (e?.id === id ? { ...e, ...patch } : e));
}

export function moveEntry<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const out = [...list];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

export function removeEntry<T extends PickEntry>(list: T[], id: string): T[] {
  return list.filter((e) => e.id !== id);
}

/** Where a new stage goes: before all open ones, after one of them, or to the closed ones, with the job or without it. */
export type StagePlace = "first" | "won" | "lost" | `after:${string}`;

/** The stages of a group from the lowest rank to the highest. An archived one counts, since it keeps its place. */
const byRank = (list: StatusEntry[], group: StatusEntry["group"]): StatusEntry[] =>
  listOf(list).filter((s) => s?.group === group).sort((a, b) => rankOf(a.stageRank) - rankOf(b.stageRank));

/** What a person knows a stage by: its id where a record has no label. */
const nameOf = (stage: StatusEntry): string => textOf(stage.label) || stage.id;

/** The places that a new stage can take, open ones in the order of their ranks. */
export function stagePlaces(list: StatusEntry[]): { value: StagePlace; label: string }[] {
  const open = byRank(list, "open");
  return [
    { value: "first", label: open.length > 0 ? `Before ${nameOf(open[0])}` : "First open stage" },
    ...open.map((s) => ({ value: `after:${s.id}` as const, label: `After ${nameOf(s)}` })),
    { value: "won", label: "Closed, with the job" },
    { value: "lost", label: "Closed, without the job" },
  ];
}

/** The stage that an open place is beside: the one it comes before for the first place, else the one it follows. */
const besideOf = (list: StatusEntry[], place: StagePlace): StatusEntry | undefined => {
  const open = byRank(list, "open");
  // Without an open stage the first place only has to come before the won ones.
  return place === "first" ? open[0] ?? byRank(list, "won")[0] : open.find((s) => place === `after:${s.id}`);
};

/** A rank between two others. Infinity stands for one that is not there. Never 0, which among the lost stages means that
 * one has no rank: in its place half of the higher rank, or 1 when there is none. */
const rankBetween = (low: number, high: number): number => {
  const middle = low === -Infinity ? (high === Infinity ? 1 : high > 0 ? high / 2 : high - 1) : high === Infinity ? low + 1 : (low + high) / 2;
  return middle || (high === Infinity ? 1 : high / 2);
};

/** The rank of a stage at a place among the stages of `list`, which does not hold it yet: between those of its neighbours,
 * since the rank decides whether a job counts as applied to and how far it got. A lost stage with a rank is a neighbour
 * too, so that its place is still free when it comes back. */
export function rankAt(list: StatusEntry[], place: StagePlace): number {
  const open = byRank(list, "open"), won = byRank(list, "won"), lost = byRank(list, "lost").filter((s) => rankOf(s.stageRank) !== 0);
  const ranks = [...open, ...won, ...lost].map((s) => rankOf(s.stageRank));
  if (place === "lost") return 0;
  if (place === "won") return won.length > 0 ? rankOf(won.at(-1)?.stageRank) : rankBetween(Math.max(...ranks), Infinity);
  const beside = besideOf(list, place), rank = rankOf(beside?.stageRank);
  // With no stage to stand before, the first place is the one before all lost ones.
  if (place === "first") return beside ? rankBetween(Math.max(...ranks.filter((r) => r < rank)), rank) : rankBetween(-Infinity, Math.min(...ranks));
  if (!beside) throw new Error(`No open stage for the place "${place}"`);
  const next = open[open.indexOf(beside) + 1];
  // Two of the same rank stand in the order of the list, and the new one stands between them there.
  if (next && rankOf(next.stageRank) === rank) return rank;
  return rankBetween(rank, Math.min(...ranks.filter((r) => r > rank)));
}

/** Adds a stage at its place, with the rank for it. No other stage changes. */
export function addStage(list: StatusEntry[], entry: Pick<StatusEntry, "id" | "label" | "color">, place: StagePlace): StatusEntry[] {
  const stages = listOf(list), beside = besideOf(stages, place);
  const group = place === "won" || place === "lost" ? place : "open";
  const at = beside && stages.indexOf(beside) + (place === "first" ? 0 : 1);
  return addEntry(stages, { ...entry, group, stageRank: rankAt(stages, place) }, at);
}

/** The rank of a lost stage that has none, for the group it goes to: the usual one of a default open stage, and for any
 * other the one that a new stage gets there, behind the last open one or with the won ones. */
function firstRank(id: string, group: StatusEntry["group"], stages: StatusEntry[]): number {
  const usual = defaultPickLists().statuses.find((s) => s.id === id && s.group === "open");
  const last = byRank(stages, "open").at(-1);
  return usual?.stageRank ?? rankAt(stages, group === "won" ? "won" : last ? `after:${last.id}` : "first");
}

/** The rank right below 0, for a stage of rank 0 that goes to the lost ones, where 0 is no rank: what counted from 0 on
 * counts from there on too. For one behind another stage of its group with rank 0, or beside Applied of that rank, the
 * one right above. A won one that has no other beside it is compared with the open ones, since it may come from them. */
function besideZero(stage: StatusEntry, stages: StatusEntry[]): number {
  const rows = stages.filter(isRow) as StatusEntry[], ranks = rows.map((s) => rankOf(s.stageRank));
  const zeros = rows.filter((_, i) => ranks[i] === 0), own = zeros.filter((s) => s.group === stage.group);
  const line = own.length > 1 ? own : zeros.filter((s) => s === stage || s.group === "open");
  const above = stage.id !== APPLIED && (line[0] !== stage || zeros.some((s) => s.id === APPLIED));
  return above ? rankBetween(0, Math.min(...ranks.filter((rank) => rank > 0))) : rankBetween(Math.max(...ranks.filter((rank) => rank < 0)), 0);
}

/** Puts a stage into another group and changes nothing else: with its rank it stands where it stood once it is back, and
 * while it is lost nobody asks for that. Only among the lost ones 0 is no rank. So one without a rank gets its first one
 * when it leaves them, and a 0 becomes the rank beside it on the way there. A stage in use must not go to the lost ones or
 * come from there: that would change whether its jobs were applied to. It is in use while a job or its activity names it,
 * and Applied also while a job has an applied date. Only Applied may always come back, see `groupsInUse`. */
export function moveToGroup(list: StatusEntry[], id: string, group: StatusEntry["group"]): StatusEntry[] {
  const stages = listOf(list), stage = stages.find((s) => s?.id === id);
  if (!stage || rankOf(stage.stageRank) !== 0 || (stage.group === "lost") === (group === "lost")) return updateEntry(stages, id, { group });
  return updateEntry(stages, id, { group, stageRank: group === "lost" ? besideZero(stage, stages) : firstRank(id, group, stages) });
}

/** What a stage says about its jobs: closed without the job, applied to, or not yet. A group that nobody knows counts as
 * open, and without Applied nothing is after it. */
const saysOf = (stage: StatusEntry, applied: StatusEntry | undefined): "lost" | "sent" | "unsent" =>
  stage.group === "lost" ? "lost" : applied && isSent(stage.group === "won" ? stage : { ...stage, group: "open" }, applied) ? "sent" : "unsent";

/** The groups that a stage can be in while a job or its activity names it, or for Applied while a job has an applied date:
 * those in which it says the same about its jobs, with the rank that it gets there. So one before Applied is not set to won
 * either, where every job counts as applied to. Applied can always be open: every job is measured by it, so a lost one is a
 * mistake or came with a restored backup. */
export function groupsInUse(stage: StatusEntry, list: StatusEntry[]): StatusEntry["group"][] {
  const says = (stages: StatusEntry[]) => saysOf(stages.find((s) => s?.id === stage.id) ?? stage, stages.find((s) => s?.id === APPLIED));
  const comesBack = (group: StatusEntry["group"]) => stage.id === APPLIED && group === "open";
  return (["open", "won", "lost"] as const).filter((group) => comesBack(group) || says(moveToGroup(list, stage.id, group)) === says(listOf(list)));
}

type Records = RecordSets & { profile?: Profile | null };

/** The names in a part of a record. One that is missing or holds something else has none. */
const namesIn = (part: unknown): string[] => (isRow(part) ? Object.keys(part) : []);

/** Ids of a pick list that existing records point at. Such entries may be archived but not deleted. A stage counts also
 * when only the activity of a job names it: without that stage, nobody can tell when the job was applied to. And an applied
 * date that can be read says that the job got to Applied, whether or not anything names that stage. */
export function referencedPickIds(records: Records, name: PickListName): Set<string> {
  const ids = new Set<string>();
  const add = (v: unknown): void => {
    if (typeof v === "string" && v) ids.add(v);
    else if (Array.isArray(v)) v.forEach(add);
  };
  const apps = Object.values(records.applications);
  const assets = Object.values(records.assets);
  switch (name) {
    case "statuses": apps.forEach((a) => add([...stageIdsOf(a), hasAppliedDate(a) && APPLIED])); break;
    case "channels": apps.forEach((a) => add(a.channelId)); break;
    case "countries":
      apps.forEach((a) => add(a.countryId));
      assets.forEach((x) => add(x.targetCountryIds));
      Object.values(records.companies).forEach((c) => add(namesIn(c.sponsorship)));
      if (records.profile) {
        listOf(records.profile.addresses).filter(isRow).forEach((a) => add(a.countryId));
        add(namesIn(records.profile.salaryExpectations));
        add(namesIn(records.profile.workAuth));
      }
      break;
    case "workModes": apps.forEach((a) => add(a.workModeId)); break;
    case "employmentTypes": apps.forEach((a) => add(a.employmentTypeId)); break;
    case "hiringTracks": apps.forEach((a) => add(a.hiringTrackId)); break;
    case "levels": apps.forEach((a) => add(a.levelId)); break;
    case "roleFamilies":
      apps.forEach((a) => add(a.roleFamilyId));
      assets.forEach((x) => add(x.targetRoleFamilyIds));
      break;
    case "roundTypes": Object.values(records.interviews).forEach((i) => add(i.roundTypeId)); break;
    case "contactRelationships": Object.values(records.contacts).forEach((c) => add(c.relationshipId)); break;
    case "assetKinds": assets.forEach((x) => add(x.kindId)); break;
    case "answerKinds": Object.values(records.answers).forEach((x) => add(x.kindId)); break;
    case "answerThemes": Object.values(records.answers).forEach((x) => add(x.themeIds)); break;
    case "prepKinds": Object.values(records.prep).forEach((x) => add(x.kindId)); break;
    case "closedReasons": apps.forEach((a) => add(a.closedReasonId)); break;
  }
  return ids;
}

/** The default stages, with those of `stored` that are in `used`. Each of these goes on saying the same about its jobs, so a
 * default one that would say something else stays as it is, like one of the person's own. An open or a won one keeps its
 * rank where that fits among the default stages, and else gets one after the stage that it followed. Only Applied is open
 * again when it was lost, and the others are measured by the rank that Settings would give it for that. */
function resetStages(stored: StatusEntry[], used: Set<string>): StatusEntry[] {
  const old = moveToGroup(stored, APPLIED, "open");
  const usual = defaultPickLists().statuses;
  const usually = (id: string) => usual.find((s) => s.id === id);
  const measure = usually(APPLIED) as StatusEntry;
  // Where Applied was deleted, its usual place says what comes after it.
  const were = (old.some((s) => s?.id === APPLIED) ? old : [...old, measure]).filter(isRow) as StatusEntry[];
  const applied = were.find((s) => s.id === APPLIED);
  const stays = (stage: StatusEntry) => {
    const other = usually(stage.id);
    return used.has(stage.id) && (!other || saysOf(other, measure) !== saysOf(stage, applied));
  };

  // A lost stage keeps its rank too: `highestRank` knows by it which stored numbers say nothing.
  const lost = were.filter((s) => s.group === "lost" && used.has(s.id));
  const others = were.filter((s) => s.group !== "lost").sort((a, b) => rankOf(a.stageRank) - rankOf(b.stageRank));
  const list = usual.filter(({ id }) => !others.some((s) => s.id === id && stays(s))).map((stage) => {
    const was = lost.find((s) => s.id === stage.id);
    return was ? { ...stage, group: was.group, stageRank: was.stageRank } : stage;
  });
  list.push(...lost.filter((s) => !usually(s.id)));

  others.forEach((stage, i) => {
    if (!stays(stage)) return;
    const side = saysOf(stage, applied), rank = rankOf(stage.stageRank);
    const now = list.filter((s) => s.group !== "lost");
    const followed = others.slice(0, i).reverse().flatMap(({ id }) => now.filter((s) => s.id === id && saysOf(s, measure) === side))[0];
    const low = followed ? rankOf(followed.stageRank) : side === "sent" ? rankOf(measure.stageRank) : -Infinity;
    const high = Math.min(...now.map((s) => rankOf(s.stageRank)).filter((other) => other > low));
    const stageRank = rank > low && rank < high ? rank : rankBetween(low, high);
    const next = now.find((s) => rankOf(s.stageRank) > stageRank);
    list.splice(next ? list.indexOf(next) : list.length, 0, { ...stage, stageRank });
  });
  return list;
}

/** The default lists, with the entries of `old` that records use: a reset takes no job off the board, and the stages that a
 * job names go on saying the same about when it was applied to. Only a lost Applied is open again. A stored `maxStageRank`
 * is not changed, so where nothing else tells how far a job got, one from other numbers is then read by the default ones. */
export function resetPickLists(old: PickLists, records: Records): PickLists {
  const lists: Record<PickListName, PickEntry[]> = defaultPickLists();
  for (const name of Object.keys(lists) as PickListName[]) {
    const used = referencedPickIds(records, name), were = listOf<PickEntry>(old[name]);
    lists[name] = name === "statuses"
      ? resetStages(were as StatusEntry[], used)
      : [...lists[name], ...were.filter((e) => used.has(e?.id) && lists[name].every(({ id }) => id !== e.id))];
  }
  return lists as PickLists;
}
