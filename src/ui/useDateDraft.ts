import { useRef, type ChangeEvent, type KeyboardEvent } from "react";
import { DateTime } from "luxon";
import { completeYear, isDateUnfinished, LAST_DAY } from "../domain/dates";
import { lookAgain, readBox } from "./halfTyped";
import { NOT_SAVED, UNFINISHED, useDraft, type CommitOutcome } from "./useDraft";

const DAY = /^(\d{4,})-(\d\d)-(\d\d)$/;
const TIME = /^(\d{4,})-(\d\d)-(\d\d)T\d\d:\d\d(:\d\d(\.\d+)?)?$/;

/** `date` if a date box can show it, else "". Given anything else, React would write it again on every
 * render, and each time wipe what is half typed. */
export function boxDate(date: string, withTime: boolean): string {
  const [, year, month, day] = ((withTime ? TIME : DAY).exec(date) ?? []).map(Number);
  return year > 0 && DateTime.utc(year, month, day).isValid ? date : "";
}

interface DateDraftOptions<D> {
  label: string;
  /** See `useDraft`. */
  draftName?: string;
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
  const { draft, unsaved, current, edit, commit, finish, replace } = useDraft<D>({
    label,
    draftName,
    stored,
    same: (a, b) => a.date === b.date && (!a.date || sameRest(a, b)),
    onScreen: (last) => {
      const date = lookAgain(box.current, last.date);
      return date === last.date ? last : { ...last, date };
    },
    complete: (typed) => ({ ...typed, date: completeYear(typed.date) }),
    save: (next) => (isDateUnfinished(next.date) ? UNFINISHED : save(next)),
  });
  const change = (part: Partial<D>) => { edit({ ...current(), ...part }); commit(); };
  /** For a button that empties the field: a browser leaves a half-typed date in place unless told. */
  const clear = (empty: D, outcome: CommitOutcome) => {
    if (box.current) box.current.value = "";
    replace(empty, outcome);
  };
  const dateBox = (withTime: boolean) => ({
    ref: box,
    type: withTime ? "datetime-local" : "date",
    max: withTime ? `${LAST_DAY}T23:59` : LAST_DAY,
    value: boxDate(draft.date, withTime),
    onChange: (e: ChangeEvent<HTMLInputElement>) => change({ date: readBox(e.target) } as Partial<D>),
    onBlur: finish,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter") finish(); },
  });
  const hint = !unsaved ? undefined : isDateUnfinished(draft.date) ? `${NOT_SAVED} Finish the date, with all four digits of the year.` : NOT_SAVED;
  return { draft, current, change, finish, clear, dateBox, hint };
}
