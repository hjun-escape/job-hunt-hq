import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { stopAfter } from "../../domain/forget";
import { reasonOf } from "../../ui/useChosen";
import { useSaver } from "../../ui/useSaver";
import { GUARD_MS, HOLD_MS, RECHECK_MS, SLOW_MS, heldOrder, type Act, type HeldState, type Press, type Sent } from "./hold";

interface Entry {
  list: string;
  act: Act;
  state: HeldState;
  /** Ends with its write, and says whether that was saved. */
  written: Promise<boolean>;
  undo: Sent["undo"];
  /** The write has not ended yet. */
  writing: boolean;
}

/** A list that keeps its order. */
interface Frozen<T> {
  /** Its rows in that order, also those that have gone since. */
  order: T[];
  /** The keys of those that stood on the page meanwhile. */
  stood: ReadonlySet<string>;
}

interface Held<T> {
  /** The finished rows, by key. */
  entries: ReadonlyMap<string, Entry>;
  frozen: ReadonlyMap<string, Frozen<T>>;
  /** What a screen reader hears, and the row it is about. */
  news: { key: string; text: string } | null;
}

export interface Hold<T> {
  /** The keys of all finished rows on the page. */
  held: Set<string>;
  /** Whether any list keeps its order. After the last Undo it still does for a while. All of them lose it at once. */
  holding: boolean;
  /** For a screen reader. The page shows it in one polite live region. */
  message: string;
  entry(key: string): { act: Act; state: HeldState } | undefined;
  /** The keys of all rows that a list has had since it keeps its order, also those that have gone. None while it keeps none. */
  keeps(list: string): ReadonlySet<string>;
  /** The rows to show in a list, finished ones in their place. `live`: those it has now, without the finished ones. To be asked
   * while the page is drawn: a row that is new then keeps the place it got. One that is gone gets its old place when it comes back,
   * but for those of `asNew`. */
  rows(list: string, live: T[], asNew?: (row: T) => boolean): T[];
  /** Those of its rows, as `rows` gave them, that the page shows where it would show the first `n`. While the list keeps its
   * order these are all up to the last one that stood there: none that did goes behind a button for more. To be asked while the
   * page is drawn. */
  atLeast(list: string, rows: T[], n: number): T[];
  /** The button of `row` was pressed. `shown`: the rows of the list as they stand on the page. */
  finish(list: string, row: T, shown: T[], act: Act, press: Press): void;
  undo(key: string, press: Press): Promise<void>;
  /** Whether the press was meant for the row where it is now, and not for what stood there before. */
  isAimed(key: string, press: Press): boolean;
}

/** Each key once, where it stood first, with the row as it was given last. */
const inFirstPlace = <T extends { key: string }>(rows: T[]): T[] => [...new Map(rows.map((row) => [row.key, row])).values()];

const without = <V>(map: ReadonlyMap<string, V>, key: string) => new Map([...map].filter(([other]) => other !== key));

/** As a sentence of its own. */
const sentence = (text: string) => text + stopAfter(text);

/** Runs a write whose error names what it was about: by then the person may be on another page. */
async function named(what: string, act: Act, write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (e) {
    throw new Error(`${what}: ${sentence(act.about)} ${reasonOf(e)}`.trim());
  }
}

/** Keeps the rows of all lists of a page in their place while finished ones can be undone, and as long after the last Undo. Then all
 * of them are free in one drawing, so that the page moves once. A key stands for one row on the whole page. `place` is asked for each
 * list before that: while one is busy, such as with the pointer on a button, all rows stay. `movedAt`: when a drawing last put a row
 * in another place, or brought it, in the time of `performance.now()`. */
export function useHold<T extends { key: string; act?: Act }>(place: (list: string) => { busy: boolean }, movedAt: (key: string) => number = () => -Infinity): Hold<T> {
  const { run } = useSaver();
  const [held, setHeld] = useState<Held<T>>({ entries: new Map(), frozen: new Map(), news: null });
  /** `held` as it is by now. A timer, or a write that ends, belongs to an older drawing of the page. */
  const latest = useRef(held);
  const change = (next: Partial<Held<T>>) => {
    latest.current = { ...latest.current, ...next };
    setHeld(latest.current);
  };
  const askPlace = useRef(place);
  useLayoutEffect(() => { askPlace.current = place; });
  /** The live rows in this drawing of the page, and those that the page shows, for each list that keeps its order. */
  const drawn = new Map<string, { live: T[]; stands: T[]; asNew: (row: T) => boolean }>();
  // A row that is new here keeps the place it got behind the others, whatever comes before it in the live list later.
  useLayoutEffect(() => {
    for (const [list, { live, stands, asNew }] of drawn) {
      const before = latest.current.frozen.get(list);
      if (!before) continue;
      const isHere = ({ key }: T) => latest.current.entries.has(key) || live.some((row) => row.key === key);
      const kept = before.order.filter((row) => !asNew(row) || isHere(row));
      const order = inFirstPlace([...kept, ...live]), stood = new Set([...before.stood, ...stands.map(({ key }) => key)]);
      if (kept.length < before.order.length || order.length > kept.length || stood.size > before.stood.size) change({ frozen: new Map(latest.current.frozen).set(list, { order, stood }) });
    }
  });

  /** One for the page while rows keep their place, and one for each write. */
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const onPage = useRef(true);
  useEffect(() => {
    const all = timers.current;
    onPage.current = true;
    return () => {
      onPage.current = false;
      for (const timer of all.values()) clearTimeout(timer);
      all.clear();
    };
  }, []);
  /** Takes the place of the timer that had this name. */
  const later = (name: string, ms: number, then: () => void) => {
    clearTimeout(timers.current.get(name));
    // A write can end after the page was left.
    if (onPage.current) timers.current.set(name, setTimeout(then, ms));
  };

  const patch = (key: string, next: Partial<Entry>) => {
    const entry = latest.current.entries.get(key);
    if (entry) change({ entries: new Map(latest.current.entries).set(key, { ...entry, ...next }) });
  };
  /** The row is no longer a finished one. What was said about it goes, or makes room for `text`. */
  const drop = (key: string, text?: string) => {
    const { entries, news } = latest.current;
    change({ entries: without(entries, key), news: text ? { key, text } : news?.key === key ? null : news });
  };
  /** What the button of each row acts on in this drawing of the page, and in the last one. That of an Undo is not among them. */
  const about = new Map<string, string>(), lastAbout = useRef(about);
  /** The time is over: all finished rows go, and all orders are free. */
  const end = () => {
    const { entries, frozen, news } = latest.current;
    const isUnderWay = [...entries.values()].some(({ writing, state }) => writing || state === "undoing");
    if (isUnderWay || [...frozen.keys()].some((list) => askPlace.current(list).busy)) return later("end", RECHECK_MS, end);
    for (const key of entries.keys()) lastAbout.current.set(key, ""); // the next step of its job can take the place of the Undo
    change({ entries: new Map(), frozen: new Map(), news: news && entries.has(news.key) ? null : news });
  };

  /** When the page showed that a row was finished or came back, or that its button acts on something else, for the last time. Infinity
   * until it does: on a slow phone the drawing takes longer than a double tap. */
  const changedAt = useRef(new Map<string, number>());
  // Another window can write the next step of a row while somebody is about to press for the one that they read. A row that is new
  // here has none that they could have read.
  useLayoutEffect(() => {
    for (const [key, text] of about) if ((lastAbout.current.get(key) ?? text) !== text) changedAt.current.set(key, Infinity);
    lastAbout.current = about;
    for (const [key, at] of changedAt.current) if (at === Infinity) changedAt.current.set(key, performance.now());
  });
  /** Whether it began long enough after that. One that is older was meant for what was there then, or for another row. */
  const isAfter = (changed: number, { at }: Press) => at - changed >= GUARD_MS;
  const isAimed = (key: string, press: Press) => !press.isPointer || isAfter(movedAt(key), press);
  /** Whether the press was meant for what the button does now. One of a key that was held down since before the button had
   * the focus never is: minus infinity is after nothing, not even after itself. */
  const isNewPress = (key: string, press: Press) => isAfter(changedAt.current.get(key) ?? -Infinity, press) && isAimed(key, press);
  /** All rows keep their place for the whole time from now on. */
  const startTime = () => later("end", HOLD_MS, end);
  /** The row was finished or came back just now, or its Undo was refused. */
  const turned = (key: string) => {
    changedAt.current.set(key, Infinity);
    startTime();
  };

  const finish = (list: string, row: T, shown: T[], act: Act, press: Press) => {
    const { key } = row;
    const { entries, frozen } = latest.current;
    if (entries.has(key) || !isNewPress(key, press)) return;
    const { order, stood } = frozen.get(list) ?? { order: [], stood: new Set<string>() };
    const { done, undo } = act.write(), written = run(() => named("Not saved", act, () => done));
    change({
      entries: new Map(entries).set(key, { list, act, state: "done", written, undo, writing: true }),
      frozen: new Map(frozen).set(list, { order: inFirstPlace([...order, ...shown, row]), stood }),
      news: { key, text: `${sentence(act.said)} Undo is available.` },
    });
    turned(key);
    const slow = `write ${key}`;
    later(slow, SLOW_MS, () => { if (latest.current.entries.get(key)?.state === "done") patch(key, { state: "saving" }); });
    void written.then((isSaved) => {
      clearTimeout(timers.current.get(slow));
      if (!isSaved) {
        drop(key);
        turned(key);
      } else if (latest.current.entries.get(key)?.state === "saving") {
        patch(key, { writing: false, state: "done" });
        startTime(); // only now it says what was done
      } else patch(key, { writing: false });
    });
  };

  const undo = async (key: string, press: Press) => {
    const entry = latest.current.entries.get(key);
    if (!entry || entry.state === "undoing" || !isNewPress(key, press)) return;
    const { act, written } = entry;
    patch(key, { state: "undoing" }); // and so nothing leaves before this is over
    const undone = run(() => named("Not undone", act, entry.undo)); // at once, also while the write is on its way, see `Sent`
    if (!(await written)) return; // it was not saved, so the row is back already
    if (await undone) drop(key, `Back on the list: ${act.about}`);
    else patch(key, { state: "done" });
    turned(key);
  };

  return {
    held: useMemo(() => new Set(held.entries.keys()), [held.entries]),
    holding: held.frozen.size > 0,
    message: held.news?.text ?? "",
    entry: (key) => held.entries.get(key),
    keeps: (list) => new Set(held.frozen.get(list)?.order.map(({ key }) => key)),
    rows(list, live, asNew = () => false) {
      for (const { key, act } of live) if (act) about.set(key, act.about);
      const frozen = held.frozen.get(list);
      if (!frozen) return live;
      drawn.set(list, { live, stands: [], asNew });
      return heldOrder(frozen.order, live, new Set([...held.entries].filter(([, entry]) => entry.list === list).map(([key]) => key)));
    },
    atLeast(list, rows, n) {
      const stood = held.frozen.get(list)?.stood, drawing = drawn.get(list);
      const last = rows.reduce((found, { key }, at) => (stood?.has(key) ? at : found), -1);
      const stands = rows.slice(0, Math.max(n, last + 1));
      if (drawing) drawing.stands = stands;
      return stands;
    },
    finish,
    undo,
    isAimed,
  };
}
