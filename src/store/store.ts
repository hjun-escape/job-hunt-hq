import { useSyncExternalStore } from "react";
import type { CollectionName, Profile, RecordSets, Settings } from "../domain/types";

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

const each = <T>(value: T): Record<CollectionName, T> => ({ applications: value, companies: value, contacts: value, assets: value, answers: value, interviews: value, prep: value });

export function emptyState(): StoreState {
  return { ready: false, readOnly: false, canEdit: true, fromServer: each(false), fromCopy: each(false), heard: { ...each(0), settings: 0 }, settledOnServer: { settings: false, profile: false }, restoring: false, settings: null, profile: null, applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} };
}

/** Answers one question: may the page say that there is nothing in this list? Until then an empty one only means that
 * nobody has answered yet. It does not say that the list is whole: the browser's own copy can be old, or a part. Whoever
 * counts, looks for a twin or removes something asks `state.fromServer[name]`. */
export function arrived(state: StoreState, name: CollectionName): boolean {
  return state.fromServer[name] || state.fromCopy[name];
}

export function createStore(initial: Partial<StoreState> = {}): Store {
  let state: StoreState = { ...emptyState(), ...initial };
  let known: StoreState | null = null;
  const listeners = new Set<() => void>();
  const writeListeners = new Set<(write: RecordWrite) => void>();
  return {
    getState: () => state,
    setState(patch) {
      const next = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...next };
      listeners.forEach((l) => l());
    },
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
      writeListeners.forEach((l) => l(write));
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
