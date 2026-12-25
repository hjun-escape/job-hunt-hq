import { createContext, useContext, useLayoutEffect, useReducer, useRef, useState } from "react";

/** What a field's `onCommit` may return: nothing or `true` means "saved, keep the draft", `false`
 * (or a promise that rejects or resolves to `false`) means "not saved". A promise also tells the
 * field when the save has finished, so return it whenever there is one. */
export type CommitOutcome = void | boolean | Promise<boolean | void>;

/** What `save` returns for a draft that cannot be saved yet, such as a half-typed date. */
export const UNFINISHED = Symbol("unfinished");

/** Where the fields inside it belong: text that is the same for a field each time it is on screen,
 * and differs between records. Without one, a field that is mounted again starts from storage. */
export const DraftPlace = createContext<string | null>(null);

interface Sent<T> {
  draft: T;
  /** Resolves once the save has finished, to whether it was saved. */
  done: Promise<boolean>;
}

/** Saves that have not finished, oldest first, by place and field name. A field can leave the screen
 * and come back (another tab of a drawer, a preview, a closed drawer) before its save lands; what is
 * stored is then older than what the person typed, and typing must go on from the newer text. */
const onTheWay = new Map<string, Sent<unknown>[]>();

function remember(key: string, sent: Sent<unknown>): void {
  onTheWay.set(key, [...(onTheWay.get(key) ?? []), sent]);
  void sent.done.then(() => {
    const rest = (onTheWay.get(key) ?? []).filter((other) => other !== sent);
    if (rest.length > 0) onTheWay.set(key, rest);
    else onTheWay.delete(key);
  });
}

interface DraftOptions<T> {
  /** The field's label, which no other field in the same place has. */
  name: string;
  /** The stored value, in the form the field edits it. */
  stored: T;
  /** Saves `draft`. `previous` is what the field last sent, or last showed from storage. */
  save: (draft: T, previous: T) => CommitOutcome | typeof UNFINISHED;
  same?: (a: T, b: T) => boolean;
  /** What to show once a save of this field has finished, given what was sent. By default the stored
   * value. A change from elsewhere always shows as it is stored. */
  afterSave?: (stored: T, sent: T) => T;
}

interface FieldState<T> {
  draft: T;
  /** The draft as last shown from storage or last saved. */
  settled: T;
  /** Drafts being saved, oldest first. */
  saving: Sent<T>[];
  /** The person changed the draft after it was last shown from storage or sent. */
  typed: boolean;
  lastStored: T;
  /** The stored value may differ from the draft and has not been shown yet. */
  unseen: boolean;
  /** A save of this field has finished since the stored value was last shown. */
  saved: boolean;
}

function isPromiseLike(v: unknown): v is Promise<boolean | void> {
  return !!v && typeof (v as { then?: unknown }).then === "function";
}

/** The text (or date, zone and so on) a person is editing, kept apart from the stored value.
 * The stored value is shown only while there is no unsaved typing and no save of this field in
 * flight: a save that lands may carry older or tidied text, and must not replace newer typing. */
export function useDraft<T>({ name, stored, save, same = Object.is, afterSave = (value) => value }: DraftOptions<T>) {
  const place = useContext(DraftPlace);
  const key = place === null ? null : `${place} ${name}`;
  const [initial] = useState((): FieldState<T> => {
    const saving = [...((key !== null && onTheWay.get(key)) || [])] as Sent<T>[];
    const draft = saving.length > 0 ? saving[saving.length - 1].draft : stored;
    return { draft, settled: stored, saving, typed: false, lastStored: stored, unseen: false, saved: false };
  });
  const state = useRef(initial);
  const [draft, setDraft] = useState(initial.draft);
  const [, lookAgain] = useReducer((n: number) => n + 1, 0);

  const watch = (sent: Sent<T>) => void sent.done.then((ok) => {
    const s = state.current;
    s.saving = s.saving.filter((other) => other !== sent);
    if (ok) s.settled = sent.draft;
    s.unseen = s.saved = true;
    lookAgain();
  });
  // Saves sent before this field was mounted again.
  useLayoutEffect(() => { initial.saving.forEach(watch); }, [initial]);

  // After every render, so a save that has just finished is judged against the value it stored
  // (which reaches this field no later than the render `lookAgain` asks for), and before paint.
  useLayoutEffect(() => {
    const s = state.current;
    if (!same(s.lastStored, stored)) {
      s.lastStored = stored;
      s.unseen = true;
    }
    if (!s.unseen || s.typed || s.saving.length > 0) return;
    s.draft = s.settled = s.saved ? afterSave(stored, s.draft) : stored;
    s.unseen = s.saved = false;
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
      const sent = { draft: s.draft, done: outcome.then((ok) => ok !== false, () => false) };
      s.saving = [...s.saving, sent];
      if (key !== null) remember(key, sent);
      watch(sent);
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
