/** What other parts of the tracker add to the dashboard. This is the only file that such a part changes there: it puts its
 * hook in the place of its own entry, and changes nothing else. So two branches that each add something touch different
 * lines. */

import { useAddJob } from "../../app/AddJob";
import { useApp } from "../../store/context";
import type { RowData } from "./rows";

export interface LineButton {
  label: string;
  /** An address, or what the button does. */
  go: string | (() => void);
}

/** One line below the facts: something that can be started, or that was found. */
export interface StartLine {
  /** Only has to differ within its entry in `START`. */
  id: string;
  /** In bold. */
  text: string;
  /** Behind it. */
  rest?: string;
  /** The whole line is a link to this address. */
  href?: string;
  /** One or two. A line with neither these nor `href` is only a sentence. */
  buttons?: LineButton[];
}

type StartPart = "fill" | "newJobs" | "mail" | "recurring";

/** The lines below the facts, in the order of the page. Each entry is a hook. It decides by itself for whom it has lines,
 * such as only for the owner, and gives none when there is nothing to say. */
export const START: Record<StartPart, () => StartLine[]> = {
  fill: () => [], // filling forms
  newJobs: () => [], // the list of new jobs
  mail: () => [], // job mail
  recurring: () => [], // what the local helper does by itself
};

/** The lines of all these entries, and always of all: they are hooks. The name of its entry stands before the id of each line,
 * such as "messages:copied", so that no two lines of the page have one id. */
const useLinesOf = <Line extends { id: string }>(parts: Record<string, () => Line[]>): Line[] =>
  Object.entries(parts).flatMap(([part, useLines]) => useLines().map((line) => ({ ...line, id: `${part}:${line.id}` })));

export const useStartLines = (): StartLine[] => useLinesOf(START);

/** One line of Easy to forget. It opens in place when it has rows, else it is only a sentence. */
export interface ForgetLine {
  /** Only has to differ within its entry in `FORGET`. */
  id: string;
  /** `left`: how many of its rows were not finished here. */
  text: (left: number) => string;
  /** A key begins with the name of the entry in `FORGET`: it stands for one row on the whole page. The `act` of a row gives
   * it a button with Undo. */
  rows: RowData[];
}

type ForgetPart = "limits" | "messages" | "thankYou";

/** The lines that come before those of the page itself, in the order of the page. Each entry is a hook, which gives a line
 * only when it has something to say. While one of its rows can be undone, the page keeps a line that is no longer given. */
export const FORGET: Record<ForgetPart, () => ForgetLine[]> = {
  limits: () => [], // application limits
  messages: () => [], // messages that were copied but not marked as sent, and sent ones that are not fully recorded
  thankYou: () => [], // interviews without a thank-you
};

export const useForgetLines = (): ForgetLine[] => useLinesOf(FORGET);

type NewTrackerPart = "add" | "paste" | "import";

/** Once the storage has failed, the form still opens for a text that stands in it, but nothing can be added with it. */
function useAddButton(): LineButton | null {
  const addJob = useAddJob();
  const { repo } = useApp();
  return addJob && !repo.readOnly ? { label: "Add job", go: addJob } : null;
}

/** The buttons of a tracker without applications, in the order of the page. Each entry is a hook. It gives null to a person who
 * cannot use its button. */
export const NEW_TRACKER: Record<NewTrackerPart, () => LineButton | null> = {
  add: useAddButton,
  paste: () => null, // the list of new jobs
  import: () => null, // bringing in a tracker
};

/** Empty for a person who cannot add. */
export const useNewTracker = (): LineButton[] => Object.values(NEW_TRACKER).flatMap((useButton) => useButton() ?? []);
