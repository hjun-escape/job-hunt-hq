import { useContext, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { errorCode } from "../capabilities/errors";
import { AppContext } from "../store/context";
import type { StoreState } from "../store/store";
import { ToastContext } from "./Toast";
import { handOver, overtaken, type GivenBack } from "./typedText";
import { DraftPlace, UnsentContext } from "./useUnsent";

/** What a field's `onCommit` may return: nothing or `true` means "saved, keep the draft", `false`
 * (or a promise that rejects or resolves to `false`) means "not saved". A promise also tells the
 * field when the save has finished, so return it whenever there is one. */
export type CommitOutcome = void | boolean | Promise<boolean | void>;

/** What a field says under it when `unsaved` is true and it knows nothing more exact. */
export const NOT_SAVED = "Not saved yet.";

interface Sent<T> extends Pick<FieldState<T>, "draft" | "at"> {
  /** A button asked for this save, so there is no typing a failure could lose. */
  byButton: boolean;
  /** The fields on screen that go on from this draft, and have it again when the save fails. */
  fields: Set<{ current: FieldState<T> }>;
  /** The message about the failure holds the text, so no field takes it up again. */
  givenBack?: boolean;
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
  /** The draft as text, to give back to the person when it is not saved. "" when there is none. */
  asText?: (draft: T) => string;
  /** What to say when a draft is refused in which nothing was typed, only something chosen beside the box. It names that, and goes
   * without the text of the box, which is as it is stored. "" for any other draft. */
  asChoice?: (draft: T, why: unknown) => string;
}

/** What the person knows of a field. Their typing may go over these when it is saved, and over nothing else. */
interface Known<T> {
  /** What they have seen or sent since the field last showed what is stored. */
  since: T[];
  /** What they had seen or sent before that, back to the last change of somebody else. Late news can bring it up once more. After
   * such a change it is taken for something that somebody has put back. */
  before: T[];
  /** What the field showed last, or what a save of theirs has put there since, and the page as it was then. `page` is missing where
   * there is none. */
  last: { draft: T; page?: StoreState };
}

interface FieldState<T> {
  draft: T;
  /** The draft as last shown from storage or last saved. `null` when that is not known: storage can show
   * a save before it lands, so what a field finds there on arriving may yet fail to be saved. */
  settled: { draft: T } | null;
  known: Known<T>;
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

/** A text as a field may store it: "Lima " as "Lima", and "eur" as "EUR". What stands there then is no news to whoever typed it, also
 * when the box had left the page as that was saved. Whether somebody else has written it is for `send` to find out. */
const asKept = (value: unknown): unknown => (typeof value === "string" ? value.trim().toUpperCase() : value);

export function isPromiseLike(v: unknown): v is Promise<boolean | void> {
  return !!v && typeof (v as { then?: unknown }).then === "function";
}

/** The text (or date, zone and so on) a person is editing, kept apart from the stored value.
 * The stored value is shown only while there is no unsaved typing and no save of this field in
 * flight: a save that lands may carry older or tidied text, and must not replace newer typing. */
export function useDraft<T>({ label, draftName = label, stored, save, isUnfinished = () => false, same = Object.is, onScreen = (last) => last, complete = (last) => last, asText = String, asChoice = () => "" }: DraftOptions<T>) {
  const place = useContext(DraftPlace);
  const toast = useContext(ToastContext);
  const unsent = useContext(UnsentContext);
  const store = useContext(AppContext)?.store;
  const key = place === null ? null : `${place} ${draftName}`;
  const state = useRef<FieldState<T>>({ draft: stored, settled: { draft: stored }, known: { since: [stored], before: [], last: { draft: stored, page: store?.getState() } }, landed: false, saving: [], typed: false, lastStored: stored, unseen: false, at: unsent.now() });
  const [draft, setDraft] = useState(stored);
  /** The person was done with the draft, and it could not be saved. */
  const [unsaved, setUnsaved] = useState(false);
  const [, lookAgain] = useReducer((n: number) => n + 1, 0);

  /** They know now that this is stored: the field shows it, or it is a save of theirs that has just landed. */
  const note = (draft: T) => { state.current.known.last = { draft, page: store?.getState() }; };
  const watch = (sent: Sent<T>) => void sent.done.then((ok) => {
    const s = state.current;
    const newest = s.saving[s.saving.length - 1] === sent;
    s.saving = s.saving.filter((other) => other !== sent);
    if (ok) {
      Object.assign(s, { settled: { draft: sent.draft }, landed: true });
      note(sent.draft);
    } else if (newest && !s.typed && !sent.byButton && !sent.givenBack && same(s.draft, sent.draft)) {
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

  const isKnown = (value: T): boolean => {
    const { since, before } = state.current.known;
    return [...since, ...before].some((one) => same(one, value) || asKept(one) === asKept(value));
  };
  /** Takes note of what is stored now. `shown`: the field shows it. */
  const learn = (shown: boolean) => {
    const { since, before } = state.current.known;
    if (!isKnown(stored)) before.length = 0;
    else if (shown) before.push(...since.filter((value) => !before.some((one) => same(one, value))));
    if (!shown) return;
    since.splice(0, since.length, stored);
    note(stored);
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
    if (s.landed) s.known.since.push(stored);
    s.landed = false;
    if (s.saving.length > 0) return;
    const typing = hasTyping();
    learn(!typing);
    if (typing) return;
    Object.assign(s, { unseen: false, settled: { draft: stored } });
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
      known.since.push(draft);
      const sent = { draft, at, byButton, fields: new Set([state]), done: outcome.then((ok) => ok !== false, () => false) };
      s.saving = [...s.saving, sent];
      if (key !== null) {
        remember(key, sent);
        unsent.known.set(key, known);
      }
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

  /** The text of a save that has failed, for its message: no field on screen has it, or none will for long, since the record is
   * gone or somebody else has changed the same. A choice is named also while the field has it. Nothing when they have typed something
   * newer since, or have deleted or replaced the record on purpose. The newer text of a field that somebody else has changed gets the
   * message itself: `finish` finds it overtaken, or its save is refused as well. */
  const giveBack = (sent: Sent<T> | undefined, why: unknown): GivenBack | undefined => {
    const isLast = (all: readonly unknown[] | undefined) => !all || all[all.length - 1] === sent;
    if (!sent || (key !== null && unsent.isForgotten(key, sent.at))) return undefined;
    const isElsewhere = errorCode(why) === "changed_elsewhere", message = asChoice(sent.draft, why), text = message ? "" : asText(sent.draft);
    if ([state, ...sent.fields].some(({ current }) => current.typed) || !isLast(state.current.saving) || (key !== null && !isLast(onTheWay.get(key)))) {
      return isElsewhere ? { text: "", message: "" } : undefined;
    }
    if (sent.fields.size === 0 || isElsewhere || errorCode(why) === "not_found") sent.givenBack = true;
    else if (!message) return undefined;
    return { label, text, ...(message ? { message } : isElsewhere ? { message: overtaken(label, text) } : {}) };
  };

  /** Asks for the draft to be saved. False when it was refused.
   *
   * What the page has of the field by now can be an older text again, which the field has kept from the person. Whether that is late
   * news or somebody has put it back, only the storage can tell, so the save then goes by what they know. */
  const send = (): boolean => {
    let sent: Sent<T> | undefined;
    const { last } = state.current.known, ask = () => save(state.current.draft), isShown = same(last.draft, stored);
    const outcome = handOver({ giveBack: (why) => giveBack(sent, why) }, () => (isShown || !store || !last.page ? ask() : store.knowing(last.page, ask)));
    const asked = follow(outcome, false);
    if (isPromiseLike(outcome)) sent = state.current.saving[state.current.saving.length - 1];
    return asked;
  };

  /** Whether the draft would go over something that someone else has stored and the person has not seen yet.
   * While a save of theirs is on its way, a change may as well be that save. An older text that is there again is for `send`. */
  const isOvertaken = (): boolean => {
    const { draft, saving } = state.current;
    return saving.length === 0 && !isUnfinished(draft) && !same(draft, stored) && !isKnown(stored);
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
    return !isUnfinished(s.draft) && !isOvertaken() && send();
  };

  /** Saves the draft now that the person is done with it, and remembers to say so if that cannot be. It is
   * not saved over text they have not seen: that is shown instead, and theirs is there to be copied. */
  const finish = (): boolean => {
    if (!hasTyping()) return true;
    takeDraft(complete(state.current.draft));
    const done = commit();
    if (!done && isOvertaken()) {
      const text = asText(state.current.draft);
      toast?.show(overtaken(label, text), "error", text);
      drop();
    } else if (!done) setUnsaved(true);
    return done;
  };

  /** Shows `next`, whose save a button has already started. When that fails, the stored value returns. */
  const replace = (next: T, outcome: CommitOutcome) => {
    edit(next);
    follow(outcome, true);
  };

  /** The field leaves the screen, and nothing else has the text then. A save that was refused at once, as when the tracker has
   * turned read-only, has said nothing. */
  const leave = () => {
    if (finish() || !state.current.typed) return;
    const text = asText(state.current.draft);
    toast?.show(`What you typed in "${label}" was not saved${text && `: "${text}"`}.`, "error", text);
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
      const { draft, at } = missed[missed.length - 1];
      Object.assign(s, { draft, at });
      setDraft(draft);
    }
    const known = (key !== null && unsent.known.get(key)) as Known<T> | false | undefined;
    if (known) {
      s.known = known;
      // While a save is on its way, the field shows that one, and not what is stored.
      if (s.saving.length === 0) learn(true);
    }
    for (const one of s.saving) one.fields.add(state);
    return () => {
      latest.current();
      for (const one of s.saving) one.fields.delete(state);
    };
  }, []);

  /** The draft by now, for a handler that changes a part of it. `draft` is from the last render. */
  const current = (): T => {
    hasTyping();
    return state.current.draft;
  };

  return { draft, unsaved, current, edit, commit, finish, replace };
}
