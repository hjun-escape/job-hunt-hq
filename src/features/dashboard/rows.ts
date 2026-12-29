import type { FollowUpFlag } from "../../domain/agenda";
import { STAGE_FIELDS, STEP_FIELDS } from "../../domain/changes";
import { rawDate } from "../../domain/dates";
import type { QuietRow } from "../../domain/forget";
import { finishStep, markApplied, markContacted } from "../../domain/quickActions";
import { companyName, jobOf, nameOf, progressOf, stageRules, stepText, textOf, type Job } from "../../domain/stage";
import { agoWords, type Task } from "../../domain/tasks";
import type { Company, EntityMap, Settings } from "../../domain/types";
import type { Upcoming } from "../../domain/upcoming";
import type { Repository } from "../../store/repository";
import type { StoreState } from "../../store/store";
import type { Act } from "./hold";

/** What a row of the dashboard shows, whatever it is about. */
export interface RowData {
  /** Stands for one row on the whole page. */
  key: string;
  /** The stage or the day. It is printed once for all rows in a run that share it. */
  run?: string;
  /** "long" is a large row with a long text, in smaller type. */
  look?: "big" | "long" | "day" | "person" | "quiet";
  /** Above the task: why it is the large one. */
  lead?: string;
  task: string;
  href: string;
  company: string;
  role: string;
  /** The small lines under the task: first what warns, such as a clash or the limits of an employer, then anything else. */
  warn?: string[];
  note?: string;
  when?: string;
  /** Under the time: the time in the other place. */
  below?: string;
  /** Behind the role: what `when` says, for a narrow list, which has no room for a time. CSS shows one of the two. */
  ago?: string;
  /** Where the button stands in other rows: how far the prep is. */
  side?: { text: string; strong: boolean };
  act?: Act;
}

/** The longest text that a large row shows in its large type, in characters. */
const LARGE_TYPE = 44;
/** The longest step that the name of a button, a message and a small line take whole, in characters. */
const NAME = 60;

const lengthOf = (text: string): number => [...text].length;

/** "Yesterday" and "In 3 days", where the words stand alone. */
export const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** The row as a large one. */
export const large = (row: RowData): RowData => ({ ...row, look: lengthOf(row.task) > LARGE_TYPE ? "long" : "big" });

/** `acts`: null where nothing can be changed. */
export const taskRow = (task: Task, acts: Acts | null, more?: Partial<RowData>): RowData => ({
  key: task.key, task: task.text, href: `#/applications/${task.job.id}`, company: task.job.company, role: task.job.role,
  note: task.closes, act: task.button ? acts?.task(task) : undefined, ...more,
});

function prepOf({ prepDone, prepTotal }: Upcoming): RowData["side"] {
  if (prepTotal === 0) return { text: "No prep list", strong: false };
  return prepDone === 0 ? { text: "No prep yet", strong: true } : { text: `Prep ${prepDone} of ${prepTotal}`, strong: false };
}

/** `large`: the one in Today, which begins with its time. An interview can stand there and in its own list at once. */
export function interviewRow(i: Upcoming, isLarge: boolean): RowData {
  const { company, role } = i.job;
  const row: RowData = {
    key: `${i.id}:${isLarge ? "today" : "interview"}`, task: i.round, href: `#/interviews/${i.id}`, company, role,
    warn: i.clash ? [i.clash] : [], note: i.night, side: prepOf(i),
    below: i.there ? `${[i.there.day, i.there.time].filter(Boolean).join(" ")} in ${i.there.place}` : "",
  };
  return isLarge ? large({ ...row, task: `${i.time} ${i.round}` }) : { ...row, run: i.dayLabel, when: i.time };
}

/** What an interview says in place of its time while its list keeps its rows: one that was cancelled or deleted, and one whose time was
 * taken out. */
export const CALLED_OFF = "Called off", NO_TIME = "No time yet";
/** Such a row. It says nothing more about its time. */
export const withoutTime = (row: RowData, instead: string): RowData => ({ ...row, when: instead, below: "", warn: [], note: "", side: undefined });

export function personRow(flag: FollowUpFlag, companies: Record<string, Company>, { pickLists }: Settings, acts: Acts | null): RowData {
  const { contact, followUp: { daysSince } } = flag, { id, companyId, relationshipId } = contact;
  const company = companyId ? companyName(companies, companyId) : "";
  const ago = daysSince === null ? "never contacted" : agoWords(-daysSince);
  return {
    key: `${id}:person`, look: "person", task: nameOf(contact), href: `#/contacts/${id}`, company,
    role: textOf(pickLists.contactRelationships.find((entry) => entry.id === relationshipId)?.label ?? relationshipId),
    when: daysSince === null ? "Never" : capital(ago), ago, act: acts?.contacted(flag, company),
  };
}

/** A row under Easy to forget. It is about a job, so its company is the link. */
export const quietRow = ({ key, job, words, interviewId, step }: QuietRow, acts: Acts | null): RowData => ({
  key, look: "quiet", run: job.stage, task: job.company, href: interviewId ? `#/interviews/${interviewId}` : `#/applications/${job.id}`,
  company: "", role: job.role, note: step && short(step), when: words, act: step ? acts?.step(job, step) : undefined,
});

/** What the buttons of the page do. None for a row whose company is still on its way: it has no name yet, and a press could be
 * meant for another one. */
export interface Acts {
  task(task: Task): Act | undefined;
  /** `text`: the step in the words of its row. */
  step(job: Job, text: string): Act | undefined;
  contacted(flag: FollowUpFlag, company: string): Act | undefined;
}

/** A step in a name or a small line: a long one ends at a word. */
function short(text: string): string {
  if (lengthOf(text) <= NAME) return text;
  return `${[...text].slice(0, NAME - 2).join("").replace(/\s+\S*$/, "")}…`;
}

/** The buttons for the records as they are now. Each remembers what its row showed, and changes nothing if that is no longer
 * so by the time it is pressed. `companies`: those that the page names, with the stand-ins for what is still on its way. */
export function actsOf(repo: Repository, state: StoreState, companies: Record<string, Company>): Acts {
  const { applications, settings } = state;
  const isComing = (companyId = "") => companies[companyId] !== state.companies[companyId];
  /** How many open applications there are at a company, by the name it is shown with. */
  const open = new Map<string, number>();
  const rules = settings && stageRules(settings);
  for (const app of Object.values(applications)) {
    if (!rules || !progressOf(app, rules)) continue;
    const { company } = jobOf(app, companies, rules);
    open.set(company, (open.get(company) ?? 0) + 1);
  }
  /** What tells a button from the others: the role too, where the company has another open application. */
  const about = (text: string, { company, role }: Job) => [short(text), company, (open.get(company) ?? 0) > 1 ? role : ""].filter(Boolean).join(", ");

  const undoable = <K extends "applications" | "contacts">(
    collection: K, id: string, fields: readonly (keyof EntityMap[K])[], change: (current: EntityMap[K], settings: Settings, now: string) => EntityMap[K] | null,
  ): Act["write"] => () => {
    const done = repo.quick(collection, id, fields, change);
    return { done, undo: () => repo.undoQuick(collection, id, done) };
  };

  function step(job: Job, text: string): Act | undefined {
    const app = applications[job.id], seen = { text: stepText(app), due: rawDate(app.nextActionDue) };
    if (isComing(app.companyId)) return undefined;
    const name = about(text, job);
    return { label: "Done", said: `Done: ${name}`, about: name, write: undoable("applications", job.id, STEP_FIELDS, (current, _settings, now) => finishStep(current, seen, now)) };
  }
  return {
    step,
    task({ kind, job, text }) {
      if (kind === "step") return step(job, text);
      if (isComing(applications[job.id].companyId)) return undefined;
      return {
        label: "Mark applied", said: `Applied to ${job.company}${job.role && ` (${job.role})`}`, about: about(text, job),
        write: undoable("applications", job.id, STAGE_FIELDS, markApplied),
      };
    },
    contacted({ contact }, company) {
      if (isComing(contact.companyId)) return undefined;
      const seen = rawDate(contact.lastContactedAt), name = nameOf(contact);
      return {
        label: "Contacted", said: `Contacted ${name}`, about: [name, company].filter(Boolean).join(", "),
        write: undoable("contacts", contact.id, ["lastContactedAt"], (current, settings, now) => markContacted(current, seen, settings, now)),
      };
    },
  };
}
