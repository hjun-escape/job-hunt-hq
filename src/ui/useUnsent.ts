import { createContext, useContext, useReducer, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { CommitOutcome } from "./useDraft";

interface Box {
  value: unknown;
  /** Sent from this box and not saved, while something newer was in it. Oldest first. */
  waiting: unknown[];
}

/** What is in the boxes for things that are not stored yet, by name. It outlives the boxes, which leave the
 * screen with their tab, drawer or page, but not the open page: it is in memory only. */
export function createUnsent() {
  const boxes = new Map<string, Box>();
  const listeners = new Set<() => void>();
  return {
    read: (name: string) => boxes.get(name),
    write(name: string, box: Box | undefined) {
      if (box) boxes.set(name, box);
      else boxes.delete(name);
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The app has one. Without it, a box remembers only for as long as it is on screen. */
export const UnsentContext = createContext<ReturnType<typeof createUnsent> | null>(null);

type Next<T> = T | ((now: T) => T);

/** Like `useState`, for what a person fills in to add something: a note, a tag, a new contact. It is there
 * again when the box comes back, until it is `blank` or saved. `name` tells the box from all others, so it
 * has the record's id in it where there is one; `null` when it has no name.
 *
 * `send` empties the box at once, so that the next thing can be typed and a second Enter finds nothing to
 * add. What could not be saved comes back, but not into the middle of newer typing: it waits until the box
 * is empty. */
export function useUnsent<T>(name: string | null, blank: T): [value: T, set: (next: Next<T>) => void, send: (save: (value: T) => CommitOutcome) => void] {
  const shared = useContext(UnsentContext);
  const [own] = useState(createUnsent);
  const store = (name !== null && shared) || own;
  const key = name ?? "";
  const box = useSyncExternalStore(store.subscribe, () => store.read(key));
  // React listens to the store only some moments after the box is on screen. Typing in between must show too.
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const valueOf = (b: Box | undefined): T => (b ? (b.value as T) : blank);

  const set = (next: Next<T>) => {
    const before = store.read(key);
    const value = typeof next === "function" ? (next as (now: T) => T)(valueOf(before)) : next;
    const waiting = before?.waiting ?? [];
    if (JSON.stringify(value) !== JSON.stringify(blank)) store.write(key, { value, waiting });
    else store.write(key, waiting.length > 0 ? { value: waiting[0], waiting: waiting.slice(1) } : undefined);
    draw();
  };

  const send = (save: (value: T) => CommitOutcome) => {
    const sent = valueOf(store.read(key));
    set(blank);
    void (async () => (await save(sent)) !== false)().catch(() => false).then((saved) => {
      if (saved) return;
      const now = store.read(key);
      store.write(key, now ? { ...now, waiting: [...now.waiting, sent] } : { value: sent, waiting: [] });
    });
  };

  return [valueOf(box), set, send];
}

/** A kept choice from a list, or the first one when it has been archived or deleted since: a select shows
 * that one too, and what is stored must be what it shows. */
export const openChoice = (id: string, options: { id: string }[], none = ""): string =>
  options.some((o) => o.id === id) ? id : (options[0]?.id ?? none);

/** `useUnsent` for a select. */
export function useUnsentChoice(name: string, options: { id: string }[], none?: string): [id: string, set: (id: string) => void] {
  const [id, set] = useUnsent(name, "");
  return [openChoice(id, options, none), set];
}

/** Whether this key press is an Enter that ends the typing. One that only finishes a syllable of Korean, or
 * a word of Chinese or Japanese, belongs to the input method, and the browser may report it twice. */
export const isEnter = (e: KeyboardEvent): boolean => e.key === "Enter" && !e.nativeEvent.isComposing;
