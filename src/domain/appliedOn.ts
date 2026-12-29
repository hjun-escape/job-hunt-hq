import { dayAndTime, daysFrom } from "./dates";
import { highestRank, isSent, movesInOrder, oncePerJob, stageRules, stagesOf, type StageRules } from "./stage";
import { rankOf } from "./status";
import type { Application, ISODate, Settings } from "./types";

/** The day of applying: exact, about right, or not known. */
export type AppliedOn = { day: ISODate; about: boolean } | { unknown: true };

/** One time as sent: the stage that began it and the day of that move, none where no move led there. `left`: it went back
 * below Applied, on that day if a move says so. */
interface TimeSent { stage: string; day?: ISODate; left?: { day?: ISODate } }

/** Whether a time as sent began and ended on one day, so that it can only have been a slip. */
const onOneDay = ({ day, left }: TimeSent): boolean => day !== undefined && day === left?.day;

/** Whether a job was sent, the day of the move that made it so, and the first day that its moves name. There is no such move for a
 * job that was sent already where its moves begin. Closing a job, moving it between lost stages and opening it again change
 * nothing. Only where the moves do not tell what a closed job was before, opening it again at Applied counts as that move.
 * From then on every day read from the moves is only about right, and so it is when they pass through a stage that is gone
 * or one of them has no time that can be read. */
function sending(app: Application, rules: StageRules): { sent: boolean; by?: { day: ISODate; about: boolean }; first?: ISODate } {
  const { applied } = rules;
  if (!applied) return { sent: false };

  const { moves, undated: withoutTime } = movesInOrder(app, rules);
  // Where the job was, in a row: the stage each move came from and the one it led to, and at last the one it is at now.
  // `led`: a move led there, on `day` if its time can be read. No id: the move does not say.
  const visits: { id?: string; led?: true; day?: ISODate }[] =
    [...moves.flatMap(({ from, to, day }) => [{ id: from || undefined }, { id: to || undefined, led: true as const, day }]), { id: app.statusId ?? "" }];

  const times: TimeSent[] = []; // the job is sent while the last of them goes on
  let gap = false; // since the last open or won stage, the moves do not tell how the job got where it is
  const undated = withoutTime.filter(({ from, to }) => from || to); // moves that nobody can put in order
  // The moves leave out a time in which it may have been sent or taken back, or the day of one is not known, so no day is exact.
  let unsure = undated.length > 0 || moves.some(({ day }) => !day);
  let last: string | undefined; // the stage of the visit before
  for (const { id, led, day } of visits) {
    const status = id === undefined ? undefined : rules.status(id);
    if (status && status.group !== "lost") {
      const time = times.at(-1);
      const wasSent = time !== undefined && !time.left;
      if (wasSent && !isSent(status, applied)) time.left = { day };
      else if (!wasSent && isSent(status, applied)) {
        // Back on the day it left: that was a slip, and the time before goes on.
        if (day && time?.left?.day === day) time.left = undefined;
        else times.push({ stage: status.id, day });
      }
      if (gap) unsure = true;
      gap = false;
    } else if (id === undefined) {
      // After a lost stage, the next move has to say where it came from.
      if (last !== undefined && rules.status(last)?.group === "lost") gap = true;
    } else if (!status) {
      // A stage that is gone.
      gap = unsure = true;
    } else if (last === undefined || (!led && id !== last)) {
      // A lost stage whose move does not say where it came from, or one that no move led to.
      gap = true;
    }
    last = id;
  }

  // A closed job that went on has left a lost stage first. A move that has no place in that row may have been that one, unless
  // it says that it came from an open or a won stage. A job that is at one of these speaks for itself.
  const mayHaveLeft = undated.some(({ from }) => (rules.status(from ?? "")?.group ?? "lost") === "lost");
  if (mayHaveLeft && rules.status(app.statusId)?.group === "lost") gap = true;

  const time = times.at(-1);
  const sent = time !== undefined && !time.left;
  // Coming back on a later day may be a slip put right or a new application, so the day is only about right. It is exact
  // when every earlier time as sent began and ended on one day: those were slips.
  const by = sent && time.day ? { day: time.day, about: time.stage !== applied.id || unsure || !times.slice(0, -1).every(onOneDay) } : undefined;
  const [first] = moves.flatMap(({ day }) => day ?? []).sort((a, b) => Date.parse(a) - Date.parse(b));
  if (!gap) return { sent, by, first };

  // The moves do not tell what the job was before it was closed or came to a stage that is gone: the stages they name
  // decide, or the stored rank. A job that got nowhere is below Applied, whatever rank that has.
  return { sent: stagesOf(app, rules).some((status) => isSent(status, applied)) || highestRank(app, rules) >= rankOf(applied.stageRank), by, first };
}

/** When the application was sent, null when it never was. In this order: the applied date, the move that made it sent if
 * its day is exact, unknown if the record says so, that move if its day is about right, the day the job was added or the
 * earliest one that its moves name, whichever is earlier. The last two are only about right. Home days, as everywhere. */
export const appliedOn = (app: Application, settings: Settings): AppliedOn | null => answerFor(app, stageRules(settings));

const answerFor = oncePerJob((app, rules): AppliedOn | null => {
  const dated = dayAndTime(app.appliedAt, rules.zone);
  if (dated) return { day: dated.day, about: false };
  const { sent, by, first } = sending(app, rules);
  if (!sent) return null;
  if (by && !by.about) return by;
  if (app.appliedDayUnknown === true) return { unknown: true };
  if (by) return by;
  const [day] = [dayAndTime(app.createdAt, rules.zone)?.day, first].flatMap((known) => known ?? []).sort((a, b) => daysFrom(b, a));
  return day ? { day, about: true } : { unknown: true };
});

export const reachedApplied = (app: Application, settings: Settings): boolean => appliedOn(app, settings) !== null;
