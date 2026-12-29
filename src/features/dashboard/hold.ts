/** A row that was finished with its button stays where it is for a while, says what was done, and offers Undo. */

/** How long it stays once the last row of the page was finished, came back, or was stored after "Saving…". */
export const HOLD_MS = 8000;
/** A press that begins sooner after the page showed that the row has changed, or one of a pointer after it got another place, was
 * still meant for what stood there before. */
export const GUARD_MS = 400;
/** How long it stays at a time after that, while something holds it back. */
export const RECHECK_MS = 2000;
/** From when on it says that its write is still on its way. */
export const SLOW_MS = 2000;
/** How long everything takes to glide to its new place once the finished rows are gone. */
export const GLIDE_MS = 190;

/** A write that was sent. */
export interface Sent {
  /** Ends with it. */
  done: Promise<unknown>;
  /** Takes it back. This is called as Undo is pressed, also while the write is still on its way, and takes its place in the queue then:
   * what the person does next is newer. Where the write is refused, it ends well and does nothing. */
  undo: () => Promise<void>;
}

/** What the button of a row does. */
export interface Act {
  label: string;
  /** What was done then, in one or two sentences: "Applied to Sable Media (Product Manager)". */
  said: string;
  /** What it was done to, for messages: "Send thank-you note, Noru Bank". */
  about: string;
  /** Does it. */
  write: () => Sent;
}

/** A press of a button or of the link of a row. */
export interface Press {
  /** When it began, as the event itself says, in the time of `performance.now()`. A page that is busy hears of it only later, and
   * nobody can set that clock. Minus infinity for a key that was held down since before the button had the focus. */
  at: number;
  /** Of a mouse, a finger or a pen, which press whatever is at their place. A key, a screen reader and voice control press what has
   * the focus, wherever that goes. */
  isPointer: boolean;
}

export type HeldState = "done" | "saving" | "undoing";

/** What a finished row says in place of its task. */
export function heldWords({ act, state }: { act: Act; state: HeldState }): string {
  if (state === "saving") return "Saving…";
  return state === "undoing" ? "Undoing…" : act.said;
}

/** The rows of a list with finished ones in it. `frozen`: the rows as they stood at the first click, and behind them those that
 * were shown since. They keep that order, whatever the order of `live` is by now, and those that are new follow. */
export function heldOrder<T extends { key: string }>(frozen: T[], live: T[], held: ReadonlySet<string>): T[] {
  const now = new Map(live.map((row) => [row.key, row]));
  const before = new Set(frozen.map((row) => row.key));
  return [
    ...frozen.filter((row) => now.has(row.key) || held.has(row.key)).map((row) => now.get(row.key) ?? row),
    ...live.filter((row) => !before.has(row.key)),
  ];
}
