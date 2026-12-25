import { useRef, type ChangeEvent, type KeyboardEvent } from "react";
import { DateTime } from "luxon";
import { completeYear, isDateUnfinished, LAST_DAY } from "../domain/dates";
import { lookAgain, readBox } from "./halfTyped";
import { NOT_SAVED, useDraft, type CommitOutcome } from "./useDraft";

const DAY = /^(\d{4,})-(\d\d)-(\d\d)$/;
const TIME = /^(\d{4,})-(\d\d)-(\d\d)T\d\d:\d\d(:\d\d(\.\d+)?)?$/;

/** `date` if a date box can show it, else "", which is then also what the field takes for stored. Given
 * anything else, React would write it again on every render, and each time wipe what is half typed. */
export function boxDate(date: string, withTime: boolean): string {
  const [, year, month, day] = ((withTime ? TIME : DAY).exec(date) ?? []).map(Number);
  return year > 0 && DateTime.utc(year, month, day).isValid ? date : "";
}

interface DateDraftOptions<D> {
  label: string;
  /** See `useDraft`. */
  draftName?: string;
  /** Its date is one the box can show, or "". */
  stored: D;
  /** Whether the rest of two drafts with the same date is the same. Without a date there is no rest. */
  sameRest?: (a: D, b: D) => boolean;
  /** Saves a whole date, or "" for none. */
  save: (draft: D) => CommitOutcome;
}

/** A draft with a date box in it, for the fields that have one. It saves on every change, since picking
 * a date with the mouse never blurs the box, but never a date that is not whole. */
export function useDateDraft<D extends { date: string }>({ label, draftName, stored, sameRest = () => true, save }: DateDraftOptions<D>) {
  const box = useRef<HTMLInputElement>(null);
  /** See `lookAgain`. Chrome does not even give `badInput` for a box with only a 0 in it. */
  const begun = useRef(false);
  /** The browser made this date of a half-typed one as another window came to the front. It is the person's
   * only once they leave the box with it. */
  const completed = useRef(false);
  const { draft, unsaved, current, edit, commit, finish, replace } = useDraft<D>({
    label,
    draftName,
    stored,
    same: (a, b) => a.date === b.date && (!a.date || sameRest(a, b)),
    onScreen: (last) => {
      const date = lookAgain(box.current, last.date, begun.current);
      return date === last.date ? last : { ...last, date };
    },
    complete: (typed) => ({ ...typed, date: completeYear(typed.date) }),
    asText: ({ date }) => date.replace("T", " "),
    isUnfinished: ({ date }) => completed.current || isDateUnfinished(date),
    save,
  });
  const change = (part: Partial<D>) => { edit({ ...current(), ...part }); commit(); };
  /** For a button that empties the field: a browser leaves a half-typed date in place unless told. */
  const clear = (empty: D, outcome: CommitOutcome) => {
    begun.current = false;
    // The value is "" already then, and to Safari writing it again is no change. Any whole date will do.
    if (box.current) Object.assign(box.current, { valueAsNumber: 0, value: "" });
    replace(empty, outcome);
  };
  /** Whether the box loses the cursor only because another window or tab comes to the front. It gets it back
   * with its own window, so the person is not done typing. */
  const windowLeft = () => !document.hasFocus() && document.activeElement === box.current;
  const done = () => { completed.current = false; finish(); };
  const dateBox = (withTime: boolean) => ({
    ref: box,
    type: withTime ? "datetime-local" : "date",
    max: withTime ? `${LAST_DAY}T23:59` : LAST_DAY,
    value: boxDate(draft.date, withTime),
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const last = current();
      completed.current = windowLeft() && (begun.current || isDateUnfinished(last.date));
      begun.current = false;
      edit({ ...last, date: readBox(e.target) });
      commit();
    },
    onBlur: () => { if (!windowLeft()) done(); },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter") done();
      else if (/^(Backspace|Delete)$/.test(e.key)) begun.current = false;
      // Cmd+2 goes to another tab, and types nothing.
      else if (/^\d$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) begun.current = !box.current?.value;
    },
  });
  const hint = !unsaved ? undefined : isDateUnfinished(draft.date) ? `${NOT_SAVED} Type the full date and year.` : NOT_SAVED;
  return { draft, current, change, finish, clear, dateBox, hint };
}
