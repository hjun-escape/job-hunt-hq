import { useSyncExternalStore } from "react";
import { HIDDEN_LISTS } from "../domain/hidden";
import { latestMissing, missingList, noMatchesYet, soFar } from "../domain/notLoaded";
import { COLLECTIONS, type CollectionName, type Profile, type RecordSets, type Settings } from "../domain/types";

export interface StoreState extends RecordSets {
  ready: boolean;
  /** There is no storage in this view, or it failed. Whether a change can be offered: `Repository.readOnly`. */
  readOnly: boolean;
  /** Editor or owner. Below that, the db access rules hide the private pages' records and refuse every write. */
  canEdit: boolean;
  /** The storage itself has answered for this list since the page was opened. */
  fromServer: Record<CollectionName, boolean>;
  /** The browser's own copy held records of this list as the page was opened. */
  fromCopy: Record<CollectionName, boolean>;
  /** The ids of this list that the page saw go: their deletion began here, or a change found them missing in the storage. It is
   * only for one that is not in the list, because the storage can have sent it again since. `wrote` alone fills it. A restore that
   * begins takes out of it what it brings. */
  gone: Record<CollectionName, ReadonlySet<string>>;
  /** How often this list has brought news through the sync, whoever has answered. A change goes by it to see whether the page has heard
   * anything of a record, see `readFresh` in the repository. An answer that only shows or confirms what the page has written or deleted
   * itself, or takes back what was refused, is no news. Any other one is, also where the list is just as the page has it: somebody may
   * have put a record back. A record that another window changes and puts back just as this page has it is not noticed, though, when
   * that comes in together with the page's own echo. Nor is it in an answer without a change from a deletion of this page until nothing
   * of this page is on its way any more: such an answer is all that tells of the end of a deletion, and only the answer as a whole says
   * that something is on its way, not what. For the settings every answer counts, since the page keeps their object where nothing in
   * them has changed. The profile is a new object with each answer. */
  heard: Record<CollectionName | "settings", number>;
  /** The storage itself has answered for the settings and for the profile, as `fromServer` says it of a list. */
  settledOnServer: { settings: boolean; profile: boolean };
  /** The browser's own copy had the settings, or the profile, as `fromCopy` says it of a list. The defaults come from no copy. */
  heldByCopy: { settings: boolean; profile: boolean };
  /** A restore writes its documents one after another here. Until it is done, the lists hold neither what was there nor what
   * its file has, so nobody saves them as a whole. */
  restoring: boolean;
  settings: Settings | null;
  profile: Profile | null;
}

export type StorePatch = Partial<StoreState> | ((state: StoreState) => Partial<StoreState>);

/** What the repository does to a record of a list. It is about to save it ("saving"), and then has saved it or was refused. It is about
 * to delete it, and then that was done, or was refused ("kept"). The first step comes ahead of the write, since a list can show that
 * before the storage has answered. What the repository only found in the storage, before a change that had nothing to do, counts as
 * saved, and a record that it found missing there as deleted. `read`: all that it found just before. */
export type RecordWrite = { list: CollectionName; id: string } & ({ step: "saving" | "refused"; body: unknown } | { step: "saved"; body: unknown; read?: unknown[] } | { step: "deleting" | "deleted" | "kept" });

export interface Store {
  getState(): StoreState;
  setState(patch: StorePatch): void;
  subscribe(listener: () => void): () => void;
  /** Runs `ask`, which asks for changes, for somebody who knows the page as it was in `page`: a box shows them no news while they
   * type in it. Only what is asked for at once counts, not what waits for something first. */
  knowing<R>(page: StoreState, ask: () => R): R;
  /** What whoever asks for a change at this moment knows of the page. That is all it has, unless `knowing` says otherwise. */
  known(): StoreState;
  /** The repository says here what it did, and the sync hears it. From the lists nobody can tell: the view leaves a record
   * out before its deletion is done. */
  wrote(write: RecordWrite): void;
  onWrite(listener: (write: RecordWrite) => void): () => void;
}

const inEach = <T>(value: T): Record<CollectionName, T> => ({ applications: value, companies: value, contacts: value, assets: value, answers: value, interviews: value, prep: value });
const noneYet = () => inEach(false);

export function emptyState(): StoreState {
  return { ready: false, readOnly: false, canEdit: true, fromServer: noneYet(), fromCopy: noneYet(), gone: inEach<ReadonlySet<string>>(new Set()), heard: { ...inEach(0), settings: 0 }, settledOnServer: { settings: false, profile: false }, heldByCopy: { settings: false, profile: false }, restoring: false, settings: null, profile: null, applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} };
}

/** Answers one question: has anybody given this list since the page was opened, the storage or the browser's own copy? It does not say
 * that the list is whole: the copy can be old, or a part, and a restore can still be writing it. Whoever counts, looks for a twin or
 * removes something because nobody uses it asks `maySayNone`. So does whoever says that there is nothing where only some of its records
 * are meant. Of the whole list `mayCallEmpty` says it. */
export function arrived(state: StoreState, name: CollectionName): boolean {
  return state.fromServer[name] || state.fromCopy[name];
}

/** Whether something that this person may see, on whatever page, is the browser's own copy, and the storage has not said that it is
 * still so. The server gives a viewer neither the hidden lists nor the profile. A copy from a time when the same person was an Editor
 * can still hold them, and then they do show. The line above the page leaves them out on purpose. */
export function mayBeOld({ canEdit, fromCopy, fromServer, heldByCopy, settledOnServer }: StoreState): boolean {
  const isOld = (key: "settings" | "profile") => heldByCopy[key] && !settledOnServer[key];
  return isOld("settings") || (canEdit && isOld("profile")) || COLLECTIONS.some((name) => fromCopy[name] && !fromServer[name] && (canEdit || !HIDDEN_LISTS.includes(name)));
}

/** Whether somebody who looks for something in particular in these lists, and finds nothing, may say that there is none. Only the
 * storage can say it: the browser's own copy can hold a part of a list, and a restore can still bring what is missing. */
export const maySayNone = (state: StoreState, ...lists: CollectionName[]): boolean =>
  !state.restoring && lists.every((name) => state.fromServer[name]);

/** Whether a page that has nothing of this list to show may call it empty. That is `arrived`, but of a list without any record only
 * the storage can say it: what the browser's own copy held can have been deleted here since, and the storage can have more. While a
 * restore runs nobody can. */
export const mayCallEmpty = (state: StoreState, name: CollectionName): boolean =>
  maySayNone(state, name) || (!state.restoring && arrived(state, name) && Object.keys(state[name]).length > 0);

/** What a page says where it has nothing of this list to show: `none`, or that the list is not there. `called`: as in `missingList`. */
export const whenEmpty = (state: StoreState, name: CollectionName, none: string, called?: string): string =>
  mayCallEmpty(state, name) ? none : missingList(state, name, called);

/** What a page says that has looked in these lists for something in particular, such as "Nothing is due today.": this sentence, and how
 * far it holds as long as the storage has not answered for all of them. */
export const asFarAsKnown = (state: StoreState, sentence: string, ...lists: CollectionName[]): string =>
  maySayNone(state, ...lists) ? sentence : soFar(state, sentence);

/** The same where that sentence, `none`, stands in place of records of one list, such as the interviews ahead. Where the list has none
 * at all this is `whenEmpty`, and after a failure it says that they are from before. `others`: the lists without which a record of this
 * one is left out. */
export function whenNone(state: StoreState, name: CollectionName, none: string, { called, others = [] }: { called?: string; others?: CollectionName[] } = {}): string {
  const isOld = state.readOnly && !maySayNone(state, name);
  return whenEmpty(state, name, isOld ? latestMissing(name) : asFarAsKnown(state, none, name, ...others), called);
}

/** What a page with a search or a filter says where that leaves nothing of this list, as long as more can come: that the list is not
 * there, or, where it has records, that none of them matches so far. Empty once the page may say that there is none. `others`: the
 * lists in which it looks besides. */
export function moreMayCome(state: StoreState, name: CollectionName, ...others: CollectionName[]): string {
  if (Object.keys(state[name]).length === 0) return whenEmpty(state, name, "");
  return maySayNone(state, name, ...others) ? "" : noMatchesYet(state);
}

export function createStore(initial: Partial<StoreState> = {}): Store {
  let state: StoreState = { ...emptyState(), ...initial };
  let known: StoreState | null = null;
  const listeners = new Set<() => void>();
  const writeListeners = new Set<(write: RecordWrite) => void>();
  const setState = (patch: StorePatch) => {
    const next = typeof patch === "function" ? patch(state) : patch;
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };
  return {
    getState: () => state,
    setState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    knowing(page, ask) {
      const before = known;
      known = page;
      try {
        return ask();
      } finally {
        known = before;
      }
    },
    known: () => known ?? state,
    wrote(write) {
      // First the listeners: at "kept" the sync puts the record back, so that it is at no moment missing without having gone.
      writeListeners.forEach((l) => l(write));
      const { list, id, step } = write, isGone = step === "deleting" || step === "deleted";
      // A save that is on its way or was refused says nothing about whether the record is still there.
      if (step === "saving" || step === "refused") return;
      if (state.gone[list].has(id) === isGone) return;
      const ids = new Set(state.gone[list]);
      if (isGone) ids.add(id);
      else ids.delete(id);
      setState({ gone: { ...state.gone, [list]: ids } });
    },
    onWrite(listener) {
      writeListeners.add(listener);
      return () => {
        writeListeners.delete(listener);
      };
    },
  };
}

export function useStoreState(store: Store): StoreState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
