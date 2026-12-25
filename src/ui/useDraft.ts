import { useContext, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { ToastContext } from "./Toast";
import { DraftPlace, UnsentContext } from "./useUnsent";

/** What a field's `onCommit` may return: nothing or `true` means "saved, keep the draft", `false`
 * (or a promise that rejects or resolves to `false`) means "not saved". A promise also tells the
 * field when the save has finished, so return it whenever there is one. */
export type CommitOutcome = void | boolean | Promise<boolean | void>;

/** What a field says under it when `unsaved` is true and it knows nothing more exact. */
export const NOT_SAVED = "Not saved yet.";

interface Sent<T> extends Pick<FieldState<T>, "draft" | "at" | "known"> {
  /** A button asked for this save, so there is no typing a failure could lose. */
  byButton: boolean;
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
  /** What the person knows the field by. */
  label: string;
  /** The name its unfinished saves are remembered under, which no other field in the same place has.
   * Needed only where the label can change or repeat; otherwise the label does. */
  draftName?: string;
  /** The stored value, in the form the field edits it. */
  stored: T;
  save: (draft: T) => CommitOutcome;
  /** Whether a draft cannot be saved yet, such as a half-typed date. */
  isUnfinished?: (draft: T) => boolean;
  /** Whether two drafts store the same thing, so that there is nothing to save or to show. */
  same?: (a: T, b: T) => boolean;
  /** For a box that does not report all that is typed in it: the draft as it is on screen by now, or
   * `last` itself when that is still right. */
  onScreen?: (last: T) => T;
  /** Finishes off a typed draft the person is done with, before it is saved. */
  complete?: (draft: T) => T;
  /** The draft as text, to give back to the person when it is not saved. */
  asText?: (draft: T) => string;
}

interface FieldState<T> {
  draft: T;
  /** The draft as last shown from storage or last saved. `null` when that is not known: storage can show
   * a save before it lands, so what a field finds there on arriving may yet fail to be saved. */
  settled: { draft: T } | null;
  /** What the person has seen or sent since the field last showed what is stored. Their typing may go over
   * these when it is saved, and over nothing else. */
  known: T[];
  /** A save has landed, and what is stored by now is what that made of the draft. */
  landed: boolean;
  /** Drafts being saved, oldest first. */
  saving: Sent<T>[];
  /** The person's draft is neither stored nor on its way there: it changed after it was last shown or
   * sent, or that save failed. */
  typed: boolean;
  lastStored: T;
  /** The stored value may differ from the draft and has not been shown yet. */
  unseen: boolean;
  /** When the person last typed, as `now` in useUnsent gives it. */
  at: number;
}

function isPromiseLike(v: unknown): v is Promise<boolean | void> {
  return !!v && typeof (v as { then?: unknown }).then === "function";
}

/** The text (or date, zone and so on) a person is editing, kept apart from the stored value.
 * The stored value is shown only while there is no unsaved typing and no save of this field in
 * flight: a save that lands may carry older or tidied text, and must not replace newer typing. */
export function useDraft<T>({ label, draftName = label, stored, save, isUnfinished = () => false, same = Object.is, onScreen = (last) => last, complete = (last) => last, asText = String }: DraftOptions<T>) {
  const place = useContext(DraftPlace);
  const toast = useContext(ToastContext);
  const unsent = useContext(UnsentContext);
  const key = place === null ? null : `${place} ${draftName}`;
  const state = useRef<FieldState<T>>({ draft: stored, settled: { draft: stored }, known: [stored], landed: false, saving: [], typed: false, lastStored: stored, unseen: false, at: unsent.now() });
  const [draft, setDraft] = useState(stored);
  /** The person was done with the draft, and it could not be saved. */
  const [unsaved, setUnsaved] = useState(false);
  const [, lookAgain] = useReducer((n: number) => n + 1, 0);

  const watch = (sent: Sent<T>) => void sent.done.then((ok) => {
    const s = state.current;
    const newest = s.saving[s.saving.length - 1] === sent;
    s.saving = s.saving.filter((other) => other !== sent);
    if (ok) Object.assign(s, { settled: { draft: sent.draft }, landed: true });
    else if (newest && !s.typed && !sent.byButton && same(s.draft, sent.draft)) {
      s.typed = true;
      setUnsaved(true);
    }
    s.unseen = true;
    lookAgain();
  });

  const takeDraft = (next: T) => {
    state.current.draft = next;
    state.current.typed = true;
    setDraft(next);
  };
  const edit = (next: T) => {
    state.current.at = unsent.now();
    takeDraft(next);
  };

  /** Lets go of the draft, and shows what is stored. */
  const drop = () => {
    Object.assign(state.current, { typed: false, unseen: true });
    setUnsaved(false);
    lookAgain();
  };

  // What was typed before the person deleted or replaced the record, on purpose, goes with it.
  const isForgotten = () => key !== null && unsent.isForgotten(key, state.current.at);
  useSyncExternalStore(unsent.subscribe, isForgotten);
  const forget = () => {
    if (!isForgotten()) return;
    state.current.at = unsent.now();
    drop();
  };

  /** Whether the draft is typing that is neither stored nor on its way, after a look at the box. */
  const hasTyping = (): boolean => {
    const s = state.current;
    const now = onScreen(s.draft);
    if (now !== s.draft) takeDraft(now);
    forget();
    return s.typed;
  };

  // After every render, so a save that has just finished is judged against the value it stored
  // (which reaches this field no later than the render `lookAgain` asks for), and before paint.
  useLayoutEffect(() => {
    const s = state.current;
    if (!same(s.lastStored, stored)) {
      s.lastStored = stored;
      s.unseen = true;
    }
    forget();
    if (!s.unseen) return;
    if (s.landed) s.known.push(stored);
    s.landed = false;
    if (s.saving.length > 0 || hasTyping()) return;
    Object.assign(s, { unseen: false, settled: { draft: stored }, known: [stored] });
    if (same(s.draft, stored)) return;
    s.draft = stored;
    setDraft(stored);
  });

  /** Takes note of a save of the draft that has just been asked for. False when it was refused. */
  const follow = (outcome: CommitOutcome, byButton: boolean): boolean => {
    const s = state.current;
    s.typed = false;
    setUnsaved(false);
    if (isPromiseLike(outcome)) {
      const { draft, at, known } = s;
      known.push(draft);
      const sent = { draft, at, known, byButton, done: outcome.then((ok) => ok !== false, () => false) };
      s.saving = [...s.saving, sent];
      if (key !== null) remember(key, sent);
      watch(sent);
    } else if (outcome === false) {
      s.typed = !byButton;
      s.unseen = true;
      lookAgain();
      return false;
    } else {
      // No promise: the stored value follows on its own, and nothing says when.
      Object.assign(s, { settled: { draft: s.draft }, landed: true, unseen: false });
    }
    return true;
  };

  /** Whether the draft would go over something that someone else has stored and the person has not seen yet.
   * While a save of theirs is on its way, a change may as well be that save. */
  const isOvertaken = (): boolean => {
    const { draft, known, saving } = state.current;
    return saving.length === 0 && !isUnfinished(draft) && ![draft, ...known].some((one) => same(one, stored));
  };

  /** Saves the draft, unless it is what was last sent or shown. False when it cannot be saved. */
  const commit = (): boolean => {
    const s = state.current;
    if (!s.typed || (key !== null && unsent.waits(key, s.at, () => latest.current()))) return true;
    const previous = s.saving.length > 0 ? s.saving[s.saving.length - 1] : s.settled;
    if (previous && same(s.draft, previous.draft)) {
      s.typed = false;
      setUnsaved(false);
      lookAgain();
      return true;
    }
    return !isUnfinished(s.draft) && !isOvertaken() && follow(save(s.draft), false);
  };

  /** Saves the draft now that the person is done with it, and remembers to say so if that cannot be. It is
   * not saved over text they have not seen: that is shown instead, and theirs is there to be copied. */
  const finish = (): boolean => {
    if (!hasTyping()) return true;
    takeDraft(complete(state.current.draft));
    const done = commit();
    if (!done && isOvertaken()) {
      const text = asText(state.current.draft);
      toast?.show(`"${label}" changed elsewhere while you were typing. ${text ? `Not saved: "${text}".` : "Your change was not saved."}`, "error", text);
      drop();
    } else if (!done) setUnsaved(true);
    return done;
  };

  /** Shows `next`, whose save a button has already started. When that fails, the stored value returns. */
  const replace = (next: T, outcome: CommitOutcome) => {
    edit(next);
    follow(outcome, true);
  };

  const leave = () => {
    if (!finish() && state.current.typed) toast?.show(`What you typed in "${label}" was not saved.`, "error");
  };
  const latest = useRef(leave);
  useLayoutEffect(() => { latest.current = leave; });

  // On arriving, and before paint: go on from what was sent before this field was on screen (again).
  // An earlier field may have sent it only just now, on leaving in this same update.
  // On leaving: a page change can take the field away with the cursor still in it, and then nothing
  // else ends the typing. `latest` still has the record the field was last shown for.
  useLayoutEffect(() => {
    const s = state.current;
    const sent = ((key !== null && onTheWay.get(key)) || []) as Sent<T>[];
    const missed = sent.filter((one) => !s.saving.includes(one));
    s.saving = [...s.saving, ...missed];
    missed.forEach(watch);
    if (missed.some((one) => same(one.draft, stored))) s.settled = null;
    if (missed.length > 0 && !s.typed) {
      const { draft, at, known } = missed[missed.length - 1];
      Object.assign(s, { draft, at, known });
      setDraft(draft);
    }
    return () => latest.current();
  }, []);

  /** The draft by now, for a handler that changes a part of it. `draft` is from the last render. */
  const current = (): T => {
    hasTyping();
    return state.current.draft;
  };

  return { draft, unsaved, current, edit, commit, finish, replace };
}
