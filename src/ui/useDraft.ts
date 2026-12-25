import { useLayoutEffect, useReducer, useRef, useState } from "react";

/** What a field's `onCommit` may return: nothing or `true` means "saved, keep the draft", `false`
 * (or a promise that rejects or resolves to `false`) means "not saved". A promise also tells the
 * field when the save has finished, so return it whenever there is one. */
export type CommitOutcome = void | boolean | Promise<boolean | void>;

/** What `save` returns for a draft that cannot be saved yet, such as a half-typed date. */
export const UNFINISHED = Symbol("unfinished");

interface DraftOptions<T> {
  /** The stored value, in the form the field edits it. */
  stored: T;
  /** Saves `draft`. `previous` is what the field last sent, or last showed from storage. */
  save: (draft: T, previous: T) => CommitOutcome | typeof UNFINISHED;
  same?: (a: T, b: T) => boolean;
  /** What to show for a stored value, given what is on screen. By default the stored value itself. */
  show?: (stored: T, onScreen: T) => T;
}

interface FieldState<T> {
  draft: T;
  /** The draft as last shown from storage or last saved. */
  settled: T;
  /** Drafts being saved, oldest first. */
  saving: { draft: T }[];
  /** The person changed the draft after it was last shown from storage or sent. */
  typed: boolean;
  lastStored: T;
  /** The stored value may differ from the draft and has not been shown yet. */
  unseen: boolean;
}

function isPromiseLike(v: unknown): v is Promise<boolean | void> {
  return !!v && typeof (v as { then?: unknown }).then === "function";
}

/** The text (or date, zone and so on) a person is editing, kept apart from the stored value.
 * The stored value is shown only while there is no unsaved typing and no save of this field in
 * flight: a save that lands may carry older or tidied text, and must not replace newer typing. */
export function useDraft<T>({ stored, save, same = Object.is, show = (value) => value }: DraftOptions<T>) {
  const [draft, setDraft] = useState(stored);
  const [, lookAgain] = useReducer((n: number) => n + 1, 0);
  const state = useRef<FieldState<T>>({ draft: stored, settled: stored, saving: [], typed: false, lastStored: stored, unseen: false });

  // After every render, so a save that has just finished is judged against the value it stored
  // (which reaches this field no later than the render `lookAgain` asks for), and before paint.
  useLayoutEffect(() => {
    const s = state.current;
    if (!same(s.lastStored, stored)) {
      s.lastStored = stored;
      s.unseen = true;
    }
    if (!s.unseen || s.typed || s.saving.length > 0) return;
    s.unseen = false;
    s.draft = s.settled = show(stored, s.draft);
    setDraft(s.draft);
  });

  const edit = (next: T) => {
    state.current.draft = next;
    state.current.typed = true;
    setDraft(next);
  };

  const follow = (outcome: CommitOutcome) => {
    const s = state.current;
    s.typed = false;
    if (isPromiseLike(outcome)) {
      const sent = { draft: s.draft };
      s.saving.push(sent);
      const finish = (ok: boolean) => {
        s.saving.splice(s.saving.indexOf(sent), 1);
        if (ok) s.settled = sent.draft;
        s.unseen = true;
        lookAgain();
      };
      outcome.then((ok) => finish(ok !== false), () => finish(false));
    } else if (outcome === false) {
      s.unseen = true;
      lookAgain();
    } else {
      // No promise: the stored value follows on its own, and nothing says when.
      s.settled = s.draft;
      s.unseen = false;
    }
  };

  /** Saves the draft, unless nothing was typed since it was last sent or shown. */
  const commit = () => {
    const s = state.current;
    if (!s.typed) return;
    const previous = s.saving.length > 0 ? s.saving[s.saving.length - 1].draft : s.settled;
    if (same(s.draft, previous)) {
      s.typed = false;
      lookAgain();
      return;
    }
    const outcome = save(s.draft, previous);
    if (outcome !== UNFINISHED) follow(outcome);
  };

  /** Shows `next`, whose save the caller has already started. */
  const replace = (next: T, outcome: CommitOutcome) => {
    edit(next);
    follow(outcome);
  };

  return { draft, edit, commit, replace };
}
