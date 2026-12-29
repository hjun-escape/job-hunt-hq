import type { DateTime } from "luxon";
import { dayLabel } from "./dates";
import { aheadWords, closedAgo, lateWords, ORDER, type Task, type TaskList } from "./tasks";
import type { ISODate } from "./types";
import { isOfToday, type Upcoming } from "./upcoming";

/** What the page shows, each list in its order. The large task and the passed deadlines of late jobs are left out of theirs. */
export type DayPlan = Record<TaskList, Task[]> & {
  /** The interviews of today and of the coming night that are not over. */
  interviews: Upcoming[];
  /** Whether today asks for nothing any more. Deadlines that have closed ask for nothing. */
  nothingDue: boolean;
  /** The one thing to do when nothing is due. */
  lead: Task | null;
  /** Whether a late job also has a passed deadline, so that the line with the others says "more". */
  alsoPassed: boolean;
};

const DAY_MS = 86_400_000;

/** Sorts the tasks into the plan of the day. Without `keepLead` it chooses the large task. A key keeps that one, also when
 * something has become due meanwhile, and takes no other once it is gone. Null takes none. `atPress`: the tasks as they were before a
 * button was pressed, for as long as rows keep their place. Else the press itself could bring the passed deadline of its job, as a
 * line above other buttons. */
export function dayPlan(tasks: Task[], ahead: Upcoming[], now: DateTime, { keepLead, atPress = tasks }: { keepLead?: string | null; atPress?: Task[] } = {}): DayPlan {
  const on = (list: TaskList) => tasks.filter((task) => task.list === list).sort(ORDER[list]);
  const today = on("today"), late = on("late"), passed = on("passed"), next = on("next"), later = on("later");
  const interviews = ahead.filter(isOfToday);
  const nothingDue = interviews.length === 0 && today.every(({ over }) => over);

  // What is late can still be done tomorrow. A job whose deadline closes until then cannot be applied to any more.
  const closing = next.find(({ kind, closesAt }) => kind === "apply" && closesAt - now.toMillis() <= DAY_MS);
  const canLead = [...late, ...next, ...later];
  const first = nothingDue ? closing ?? canLead[0] : null;
  const lead = (keepLead === undefined ? first : canLead.find(({ key }) => key === keepLead)) ?? null;
  const withoutLead = (list: Task[]) => list.filter((task) => task !== lead);

  const lateJobs = new Set(atPress.flatMap(({ list, job }) => (list === "late" ? job.id : [])));
  const onlyPassed = passed.filter(({ job }) => !lateJobs.has(job.id));
  return {
    today, late: withoutLead(late), passed: onlyPassed, next: withoutLead(next), later: withoutLead(later), undated: on("undated"),
    interviews, nothingDue, lead, alsoPassed: onlyPassed.length < passed.length,
  };
}

/** The tasks for as long as Today keeps its rows in their place: the time alone takes none away that stood there, and none becomes a row
 * of another size. So neither midnight nor a deadline that closes puts another button where an Undo is. `then`: the tasks of the same
 * records at the time of the press. `stood`: the keys of the rows that Today has had since. `lead`: the key of its large task.
 * `brought`: those that are of today only since then. */
export function keepToday(tasks: Task[], then: Task[], stood: ReadonlySet<string>, lead: string | null): { tasks: Task[]; brought: Set<string> } {
  const before = new Map(then.map((task) => [task.key, task]));
  const brought = new Set(tasks.filter(({ key, list }) => list === "today" && before.get(key)?.list !== "today").map(({ key }) => key));
  return {
    brought,
    tasks: tasks.map((task) => {
      const was = stood.has(task.key) ? before.get(task.key) : undefined;
      if (was?.list === "today") return { ...task, list: was.list, over: was.over };
      return was && task.key === lead && brought.has(lead) ? { ...task, list: was.list } : task;
    }),
  };
}

/** The day of something still ahead: "today", "tomorrow", "Thu, Dec 31". */
function whenWords({ day, days }: Pick<Task, "day" | "days">, today: ISODate): string {
  if (day === null || days === null) return "";
  return days < 2 ? aheadWords(days) : dayLabel(day, today);
}

/** Why a task is the large one: "8 days late", or "Next, Sun, Dec 27". */
export const leadWords = (task: Task, today: ISODate): string =>
  (task.list === "late" ? lateWords(Number(task.days)) : `Next, ${whenWords(task, today)}`);

/** What else the job of a late step has: a deadline while it is not applied, and its first interview. Empty without either. */
export function lateNote(task: Task, tasks: Task[], ahead: Upcoming[], today: ISODate): string {
  const deadline = tasks.find(({ kind, job }) => kind === "apply" && job.id === task.job.id);
  const interview = ahead.find(({ job }) => job.id === task.job.id);
  return [deadline && deadlineWords(deadline, today), interview && `Interview ${whenWords(interview, today)}`].filter(Boolean).join(". ");
}

/** An open one that stands in Today is today's, also when the day it names is over. */
function deadlineWords(deadline: Task, today: ISODate): string {
  if (deadline.over) return `Deadline passed ${closedAgo(deadline, today)}`;
  return `Deadline ${deadline.list === "today" ? "today" : whenWords(deadline, today)}`;
}
