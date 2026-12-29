import { createContext, useContext, useLayoutEffect, useReducer, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { errorCode } from "../capabilities/errors";
import { handOver } from "./typedText";
import type { CommitOutcome } from "./useDraft";

interface Box {
  value: unknown;
  /** Sent from this box and not saved, while something newer was in it. Oldest first. */
  waiting: unknown[];
  /** When this was typed, as `now` gives it. */
  at: number;
}

/** Where the fields inside it belong: text that is the same for a field each time it is on screen,
 * and differs between records. Without one, a field that is mounted again starts from storage. */
export const DraftPlace = createContext<string | null>(null);

/** What is in the boxes for things that are not stored yet, by name. It outlives the boxes, which leave the
 * screen with their tab, drawer or page, but not the open page: it is in memory only.
 *
 * The name of a box, or of a field, starts with its place. Once the person has deleted or replaced what is in
 * a place, the text they had typed there before is forgotten. */
export function createUnsent() {
  const boxes = new Map<string, Box>();
  /** How many boxes of each name are on the screen: for a moment, or in strict mode, there can be two. */
  const onScreen = new Map<string, number>();
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  /** Every delete, reset and full restore, oldest first. `done` is there for as long as it is on its way. */
  const erasures: { places: string[]; done?: Promise<void> }[] = [];
  const erasureOf = (name: string, at: number) => erasures.slice(at).find(({ places }) => places.some((place) => name.startsWith(`${place} `)));
  const isForgotten = (name: string, at: number): boolean => {
    const erasure = erasureOf(name, at);
    return !!erasure && !erasure.done;
  };
  return {
    /** What the person knows of each field that has saved something, see useDraft. One that comes back on screen goes on from it. */
    known: new Map<string, object>(),
    /** How many choices of drop-downs are being saved in each place, see `useDropDown`. */
    choosing: new Map<string, number>(),
    now: () => erasures.length,
    /** Call it when the person has confirmed. `work` gives how many of `places`, from the first, are done. */
    erase(places: string[], work: Promise<number>): void {
      const erasure: (typeof erasures)[number] = { places };
      erasure.done = work.then((count) => {
        erasure.places = places.slice(0, count);
        delete erasure.done;
        tell();
      });
      erasures.push(erasure);
    },
    isForgotten,
    /** Whether an erasure of this text is on its way. It is not to be sent then, and `again` is called after it. */
    waits(name: string, at: number, again: () => void): boolean {
      const done = erasureOf(name, at)?.done;
      void done?.then(again);
      return !!done;
    },
    read(name: string): Box | undefined {
      const box = boxes.get(name);
      return box && !isForgotten(name, box.at) ? box : undefined;
    },
    write(name: string, box: Box | undefined) {
      if (box) boxes.set(name, box);
      else boxes.delete(name);
      tell();
    },
    /** A box of this name is on the screen, until what this gives back is called. */
    arrive(name: string) {
      const count = (by: number) => { onScreen.set(name, (onScreen.get(name) ?? 0) + by); };
      count(1);
      return () => count(-1);
    },
    isOnScreen: (name: string): boolean => !!onScreen.get(name),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The app has its own. */
export const UnsentContext = createContext(createUnsent());

type Next<T> = T | ((now: T) => T);

/** What was filled in, as one text. */
const textOf = (value: unknown): string => (typeof value === "string" ? value : Object.values(value ?? {}).filter((part) => typeof part === "string" && part !== "").join(" "));

/** Like `useState`, for what a person fills in to add something: a note, a tag, a new contact. It is there
 * again when the box comes back, until it is `blank` or saved. `name` tells the box from all others; with
 * `null` it is remembered only for as long as it is on screen.
 *
 * `send` empties the box at once, so that the next thing can be typed and a second Enter finds nothing to
 * add. What could not be saved comes back, but not into the middle of newer typing: it waits until the box
 * is empty. When the box has left the screen, or is about to because the record it was for is gone, the message holds the text.
 *
 * `read` gives what is in the box at this moment, which `value` does not when the page has not drawn it yet. */
export function useUnsent<T>(name: string | null, blank: T): [value: T, set: (next: Next<T>) => void, send: (save: (value: T) => CommitOutcome) => void, read: () => T] {
  const shared = useContext(UnsentContext);
  const [own] = useState(createUnsent);
  const store = name === null ? own : shared;
  const key = name ?? "";
  const box = useSyncExternalStore(store.subscribe, () => store.read(key));
  useLayoutEffect(() => store.arrive(key), [store, key]);
  // React listens to the store only some moments after the box is on screen. Typing in between must show too.
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const valueOf = (b: Box | undefined): T => (b ? (b.value as T) : blank);

  const set = (next: Next<T>) => {
    const before = store.read(key);
    const value = typeof next === "function" ? (next as (now: T) => T)(valueOf(before)) : next;
    const waiting = before?.waiting ?? [];
    const at = store.now();
    if (JSON.stringify(value) !== JSON.stringify(blank)) store.write(key, { value, waiting, at });
    else store.write(key, waiting.length > 0 ? { value: waiting[0], waiting: waiting.slice(1), at } : undefined);
    draw();
  };

  const send = (save: (value: T) => CommitOutcome) => {
    const typed = store.read(key);
    if (!typed || store.waits(key, typed.at, () => send(save))) return;
    const sent = valueOf(typed);
    set(blank);
    const giveBack = (why: unknown) => (errorCode(why) === "not_found" || !store.isOnScreen(key) ? { text: textOf(sent) } : undefined);
    void (async () => (await handOver({ giveBack }, () => save(sent))) !== false)().catch(() => false).then((saved) => {
      if (saved) return;
      const now = store.read(key);
      store.write(key, now ? { ...now, waiting: [...now.waiting, sent] } : { ...typed, waiting: [] });
    });
  };

  return [valueOf(box), set, send, () => valueOf(store.read(key))];
}

/** `useUnsent` for a box of the page or record that is open. */
export function useUnsentHere<T>(name: string, blank: T) {
  const place = useContext(DraftPlace);
  return useUnsent(place === null ? null : `${place} ${name}`, blank);
}

/** A kept choice from a list, or the first one when it has been archived or deleted since: a select shows
 * that one too, and what is stored must be what it shows. */
export const openChoice = (id: string, options: { id: string }[], none = ""): string =>
  options.some((o) => o.id === id) ? id : (options[0]?.id ?? none);

/** `useUnsent` for a select that belongs to a text, such as the kind of a new record to its name. When it comes
 * on screen without a text, that one was added or never typed, and the next starts from the first choice. */
export function useUnsentChoice(name: string, text: string, options: { id: string }[], none?: string): [id: string, set: (id: string) => void] {
  const [id, set] = useUnsent(name, "");
  // Before the person can choose anything.
  useLayoutEffect(() => { if (!text) set(""); }, []);
  return [openChoice(id, options, none), set];
}

/** For a box for something new, when `locked` says that nothing can be changed: what is typed in it stays in reach of
 * Tab and can be copied, and an empty one is switched off. A read-only box still hears Enter, so what that does has
 * to ask too. */
export const lockedBox = (locked: boolean, text: string) => ({ disabled: locked && text === "", readOnly: locked && text !== "" });

/** Whether this key press is an Enter that ends the typing. One that only finishes a syllable of Korean, or
 * a word of Chinese or Japanese, belongs to the input method, and the browser may report it twice. */
export const isEnter = (e: KeyboardEvent): boolean => e.key === "Enter" && !e.nativeEvent.isComposing;
