import { dayAndTime, dayAsInstant, rawDate, readDate, usableZone } from "./dates";
import { isRow } from "./profile";
import { findStatus, listOf, rankOf, rankReached } from "./status";
import type { ActivityEntry, Application, Company, ISODate, Settings, StatusEntry } from "./types";

/** The id of the stage that every job is measured by. */
export const APPLIED = "applied";

/** The stages by id, with the two that the rules name. Those count archived or not, and are missing when they were deleted.
 * `zone` is the one at home, in which a stored time without a zone is read. */
export interface StageRules {
  status(id: string): StatusEntry | undefined;
  applied?: StatusEntry;
  offer?: StatusEntry;
  zone: string;
}

const rulesOf = new WeakMap<object, StageRules>();

/** The same object for the same settings, so that what was worked out by it can be kept, see `oncePerJob`. */
export function stageRules(settings: Pick<Settings, "pickLists" | "homeTz">): StageRules {
  const known = rulesOf.get(settings);
  if (known) return known;
  const status = (id: string) => findStatus(settings, id);
  const rules = { status, applied: status(APPLIED), offer: status("offer"), zone: usableZone(settings.homeTz) };
  rulesOf.set(settings, rules);
  return rules;
}

/** `workOut`, which then does its work once for each job and these rules. A record or settings that change are another object, so
 * what is kept never goes out of date, and a change of one job asks for that one anew. When the list arrives again from the
 * storage, each job in which nothing has changed is still the same object, see `startSync`. */
export function oncePerJob<Answer>(workOut: (app: Application, rules: StageRules) => Answer): (app: Application, rules: StageRules) => Answer {
  const kept = new WeakMap<StageRules, WeakMap<Application, { answer: Answer }>>();
  return (app, rules) => {
    const byJob = kept.get(rules) ?? new WeakMap<Application, { answer: Answer }>();
    kept.set(rules, byJob);
    const known = byJob.get(app) ?? { answer: workOut(app, rules) };
    byJob.set(app, known);
    return known.answer;
  };
}

/** Whether a job that is at this stage was sent: an open one of the rank of Applied or higher, or any won one. */
export const isSent = ({ group, stageRank }: StatusEntry, applied: StatusEntry): boolean =>
  group === "won" || (group === "open" && rankOf(stageRank) >= rankOf(applied.stageRank));

/** Whether somebody wrote down when the job was applied to, as a date that can be read. */
export const hasAppliedDate = (app: Application): boolean => readDate(app.appliedAt) !== null;

export type Progress = "notApplied" | "applied" | "inProgress";

/** How far an open job is, null when it is not open. A job at an earlier stage with an applied date is applied.
 * Without the Applied stage nothing says which stages come after it, so the applied date alone decides. */
export function progressOf(app: Application, rules: StageRules): Progress | null {
  const status = rules.status(app.statusId);
  if (status?.group !== "open") return null;
  const dated = hasAppliedDate(app);
  if (!rules.applied) return dated ? "inProgress" : "notApplied";
  const past = rankOf(status.stageRank) - rankOf(rules.applied.stageRank);
  if (past > 0) return "inProgress";
  return past === 0 || dated ? "applied" : "notApplied";
}

/** The changes of stage in the activity, as stored: in any order, and with whatever an import wrote into them. */
export const movesOf = (app: Application): ActivityEntry[] =>
  listOf<ActivityEntry | null>(app.activity).filter((entry): entry is ActivityEntry => entry?.type === "status");

/** A change of stage with its time, and the day of that at home. Both are missing where nobody can read the time. */
export interface Move { from?: string; to?: string; day?: ISODate; time?: number }
type TimedMove = Move & { day: ISODate; time: number };

/** Whether moves in this order make one way: each goes on from where the one before led, and the last one led to where the job is. */
function makeOneWay(moves: Move[], { statusId }: Application): boolean {
  const way = [...moves.map(({ from }) => from), statusId];
  return way.every(Boolean) && moves.every(({ to }, i) => to === way[i + 1]);
}

/** Whether moves that make one way are the whole way of a job: it begins at an open or a won stage, all its stages are in
 * Settings, and there is nothing else in the activity that could have been a move. */
function areWhole(moves: Move[], app: Application, rules: StageRules): boolean {
  const begin = rules.status(moves[0]?.from ?? app.statusId);
  return begin !== undefined && begin.group !== "lost" && moves.every(({ to }) => rules.status(to ?? "")) &&
    Array.isArray(app.activity) && app.activity.every(isRow);
}

const goBack = (times: number[]): boolean => times.some((time, i) => time < times[i - 1]);

/** Whether the times of moves say that they are stored in another order than they were made. A day alone, which is stored as
 * noon in UTC, says so about other days only. */
const areShuffled = (stored: TimedMove[]): boolean =>
  goBack(stored.map(({ day }) => Date.parse(day))) || goBack(stored.flatMap(({ day, time }) => (time === Date.parse(dayAsInstant(day)) ? [] : time)));

/** The changes of stage of a job in the order in which they were made. `undated`: the ones that have no place in it, since
 * nobody can read their time. `whole`: whether the activity tells the whole way, see `tellsAll`.
 *
 * It is the order of their times, unless the moves make one way only as they are stored, where each new one comes last: a day
 * alone is stored as noon in UTC, 21:00 in Seoul, so what somebody does by hand on that day has the earlier time. Where they
 * make one way in both orders, the times decide, unless only a day alone makes the difference. A move whose time nobody can
 * read has a place only where the way is whole as it is stored.
 *
 * Closing a job should never change whether it was applied to. In rare cases it still can, which is accepted. For example, a move
 * entered later with an earlier day alone can make one way in both orders before the closing, and after it only as the moves are
 * stored. A clock that is a few minutes behind gives more of these, where moves by hand stand beside a day alone. And while the time
 * of a move cannot be read, that move has no place in a way that begins at a lost stage or passes one that is gone, so for a closed
 * job any stage counts that its moves name, also one it had been taken back from. */
export const movesInOrder = oncePerJob((app, rules): { moves: readonly Move[]; undated: readonly ActivityEntry[]; whole: boolean } => {
  const entries = movesOf(app);
  const stored = entries.map(({ at, from, to }): Move => ({ from, to, ...dayAndTime(at, rules.zone) }));
  const timed = stored.filter((move): move is TimedMove => move.time !== undefined);
  const byTime = [...timed].sort((a, b) => a.time - b.time);
  const undated = entries.filter((_, i) => stored[i].time === undefined);

  const fit = makeOneWay(stored, app), fitByTime = undated.length === 0 && makeOneWay(byTime, app);
  const whole = fit && areWhole(stored, app, rules);
  const isStoredInOrder = undated.length > 0 ? whole : fit && !(fitByTime && areShuffled(timed));
  if (isStoredInOrder) return { moves: stored, undated: [], whole };
  return { moves: byTime, undated, whole: fitByTime && areWhole(byTime, app, rules) };
});

/** The ids of the stage a job is at and of the ones its activity names. A move can leave out where it came from or led to. */
export const stageIdsOf = (app: Application): string[] =>
  [app.statusId ?? "", ...movesOf(app).flatMap(({ from, to }) => [from || [], to || []].flat())];

/** The stage a job is at and the ones its activity names, without those that are gone. */
export const stagesOf = (app: Application, rules: StageRules): StatusEntry[] => stageIdsOf(app).flatMap((id) => rules.status(id) ?? []);

/** Whether the activity tells the whole way of a job. Its moves then begin at an open or a won stage, each goes on from where the
 * one before led, and the job is where the last one led. Without a move, the job has always been at the open or won stage it is at.
 * They stand in the order that `movesInOrder` gives, as in `appliedOn`.
 *
 * What it cannot see, since all that is there fits together: that moves are missing at the start, as in a job that was added when
 * it had come some way, and that one is missing in the middle which led away and back again, such as from Applied to Screening and
 * back to Applied. And an activity that is no list of entries makes it false only for a record that never went through the store:
 * `whole` puts a broken one right when a record comes in, and what was lost there does not show. */
export const tellsAll = (app: Application, rules: StageRules): boolean => movesInOrder(app, rules).whole;

/** How far a job ever got, by the ranks as they are now. An applied date that can be read says that it got to Applied, also
 * when no move does: an old application is often entered as closed, and the date typed after that. So does a won stage, whatever
 * rank somebody typed for that: as in `isSent`, Applied is the measure then also while it is lost itself. Lost stages say nothing else.
 * The stored rank counts only where the activity does not tell the whole way: it is a number of the day it was written, and
 * means another stage once the stages got other ranks. There too a stored 0 says nothing, which new records and lost stages
 * write, nor does a stored rank that is the one of a lost stage the job is or was at: written when those still counted, or
 * while that stage was open. Where the job names a stage that is gone, another number than 0 may be the rank of that one,
 * and counts. A job that got nowhere gives -Infinity, since a stage can have any number as its rank, also 0 or less: only
 * for comparing, never to be stored or shown. */
export const highestRank = oncePerJob((app, rules): number => {
  const been = stagesOf(app, rules), counting = been.filter((s) => s.group !== "lost"), { applied } = rules;
  if (applied && (been.some((s) => s.group === "won") || (applied.group !== "lost" && hasAppliedDate(app)))) counting.push(applied);
  const reached = Math.max(...counting.map((s) => rankOf(s.stageRank)));
  const stored = rankOf(app.maxStageRank);
  if (stored <= reached || stored === 0 || tellsAll(app, rules)) return reached;
  const oneIsGone = been.length < stageIdsOf(app).length;
  const fromLost = !oneIsGone && been.some((s) => s.group === "lost" && rankOf(s.stageRank) === stored);
  return fromLost ? reached : stored;
});

/** What a line about a job shows, and what it is sorted by. */
export interface Job {
  id: string;
  company: string;
  role: string;
  stage: string;
  rank: number;
}

/** A stored text, whatever it holds, so that a number in its place can be shown and sorted. */
export const textOf = (value: unknown): string => rawDate(value).trim();

/** A stored list of short texts, such as tags, each of them once. What is no text counts as its text, one in place of the
 * list as its only entry, and what is empty not at all. */
export const tagsOf = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value : [value]).map(textOf).filter(Boolean))];

/** The note of a part that is a record itself, such as pay or a reference, where an import wrote a text in its place: that
 * text, or those of a list. */
export const noteInPlace = (part: unknown): string => (isRow(part) ? "" : tagsOf(part).join(", "));

/** The note beside the rows for the countries of a profile, where an import wrote a text in place of all of them, see `wholeProfile`.
 * A row under "note" is that of a country with this id. */
export const noteBeside = (part: object): string => noteInPlace((part as { note?: unknown }).note);

/** What a page calls a company, a contact or an asset: "?" for one that is gone or has no name. A name that is missing arrives
 * as "", which `??` does not find. */
export const nameOf = (record: { name?: unknown } | undefined): string => textOf(record?.name) || "?";

/** What a page calls a resume or a letter: with its version, because two can have one name. */
export const versionedName = (asset: { name?: unknown; version?: unknown }): string => {
  const version = textOf(asset.version);
  return version ? `${nameOf(asset)} (${version})` : nameOf(asset);
};

/** The title of a job where it stands alone, so that there is something to read and to press. */
export const titleOf = (job: { title?: unknown }): string => textOf(job.title) || "?";

/** The name of a company on a page. */
export const companyName = (companies: Record<string, Company>, id: string | undefined): string => nameOf(companies[id ?? ""]);

/** `companyName` for the company, the stored id for a stage that is gone. */
export function jobOf(app: Application, companies: Record<string, Company>, rules: StageRules): Job {
  const status = rules.status(app.statusId);
  return {
    id: app.id,
    company: companyName(companies, app.companyId),
    role: textOf(app.title),
    stage: textOf(status?.label ?? app.statusId),
    rank: status ? rankReached(status) : 0,
  };
}

/** Furthest stage first. Stages of the same rank stay apart, by their name. */
export const byStage = (a: Job, b: Job): number => b.rank - a.rank || a.stage.localeCompare(b.stage);

export const byCompany = (a: Job, b: Job): number => a.company.localeCompare(b.company) || a.role.localeCompare(b.role);

/** The text of the next step, empty when there is none. */
export const stepText = (app: Application): string => textOf(app.nextAction);

/** Whether a next step is there: a text, or anything stored as its date, also one that cannot be read. */
export const hasStep = (app: Application): boolean => (stepText(app) || textOf(app.nextActionDue)) !== "";

/** Whether the next step is to wait for them. The mark alone, left on a job without a step, says nothing. */
export const isWaiting = (app: Application): boolean => app.nextActionWaiting === true && hasStep(app);
