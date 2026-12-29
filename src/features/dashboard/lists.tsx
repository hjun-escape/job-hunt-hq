import { useId, useLayoutEffect, useRef, type FocusEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useAtEntry } from "../../app/wayBack";
import { andList } from "../../domain/upcoming";
import { Row, rowOf } from "./Row";
import type { RowData } from "./rows";
import type { Hold } from "./useHold";

/** From how many rows on a list shows only some, and what the button for the others says. */
export interface ListLimit {
  /** It shows all of up to this many. */
  over: number;
  /** How many it shows of more than that. */
  first: number;
  words: (hidden: number, all: number) => string;
}

const more = (hidden: number): string => `Show ${hidden} more`;
const IN_LIST: ListLimit = { over: 12, first: 10, words: more };
const IN_LINE: ListLimit = { over: 10, first: 10, words: more };

/** Which lines are open, and which lists are shown whole. It lasts as long as the page is there, and Back finds it again. */
export interface Shown {
  /** Another one after each change. */
  lists: ReadonlyMap<string, "open" | "all">;
  open(list: string): boolean;
  all(list: string): boolean;
  toggle(list: string): void;
  showAll(list: string): void;
}

export function useShown(): Shown {
  const [lists, setLists] = useAtEntry<Shown["lists"]>("dashboard lines", () => new Map());
  const set = (list: string, how?: "open" | "all") => {
    const next = new Map(lists);
    if (how) next.set(list, how);
    else next.delete(list);
    setLists(next);
  };
  return {
    lists,
    open: (list) => lists.has(list),
    all: (list) => lists.get(list) === "all",
    toggle: (list) => set(list, lists.has(list) ? undefined : "open"),
    showAll: (list) => set(list, "all"),
  };
}

/** The companies of these rows, each once: "Ada, Ben, Cho and 2 more". A row that has none is named by its task. The number is of
 * the companies that are not named, and not of what is left to do. So a finished row still counts in it, as its name would stay:
 * on fewer lines, the names would move the rows below. */
export function companiesIn(rows: RowData[]): string {
  const names = [...new Set(rows.map(({ company, task }) => company || task))];
  return andList(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);
}

interface RowsProps {
  list: string;
  /** In the order of `hold.rows`, finished ones in their place. The page asks for it, for closed lines too. */
  rows: RowData[];
  hold: Hold<RowData>;
}

/** The entries for these rows. `all`: the whole list, when they are only its first ones. */
export const rowItems = ({ list, rows, hold }: RowsProps, all = rows): ReactNode[] =>
  rows.map((row, n) => <Row key={row.key} list={list} row={row} rows={all} hold={hold} first={row.run !== undefined && row.run !== rows[n - 1]?.run} />);

/** As many rows as the list may show, and a button for the others. While the list keeps its order, only rows that are new go
 * behind the button, so a finished one is never among them. */
function SomeRows({ list, rows, hold, shown, limit }: RowsProps & { shown: Shown; limit: ListLimit }) {
  const isWhole = shown.all(list) || rows.length <= limit.over;
  const stands = hold.atLeast(list, rows, isWhole ? rows.length : limit.first), hidden = rows.slice(stands.length);
  /** With the button gone, the reading goes on at the first row that is new. */
  const showAll = () => {
    flushSync(() => shown.showAll(list));
    rowOf(hidden[0].key)?.querySelector("a")?.focus();
  };
  return (
    <>
      {rowItems({ list, rows: stands, hold }, rows)}
      {hidden.length > 0 ? (
        <li className="d-more-row">
          <button type="button" className="d-more" onClick={showAll}>{limit.words(hidden.length, rows.filter(({ key }) => !hold.held.has(key)).length)}</button>
        </li>
      ) : null}
    </>
  );
}

/** The rows of a list that is always open, or the sentence for an empty one. */
export function Rows({ list, rows, hold, shown, limit = IN_LIST, empty }: RowsProps & { shown: Shown; limit?: ListLimit; empty?: string }) {
  if (rows.length === 0) return empty ? <li className="d-empty">{empty}</li> : null;
  return <SomeRows list={list} rows={rows} hold={hold} shown={shown} limit={limit} />;
}

/** One line for many rows, which opens in place. `what` says how many there are, `who` whose they are. */
export function Fold({ list, what, who, rows, hold, shown }: RowsProps & { shown: Shown; what: string; who: string }) {
  if (rows.length === 0) return null;
  const isOpen = shown.open(list), label = isOpen ? "Hide" : "Show";
  return (
    <>
      <li className="d-fold" data-fold={list}>
        <span className="d-fold-what">{what}</span>
        {who ? <span className="d-fold-who">{who}</span> : null}
        <span className="d-act">
          <button type="button" className="d-do" aria-expanded={isOpen} aria-label={`${label}: ${what}`} onClick={() => shown.toggle(list)}>
            <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" /></svg>
            {label}
          </button>
        </span>
      </li>
      {isOpen ? <SomeRows list={list} rows={rows} hold={hold} shown={shown} limit={IN_LINE} /> : null}
    </>
  );
}

interface SectionProps {
  title: string;
  count?: string;
  /** What it counts is late. */
  isLate?: boolean;
  aside?: string;
  /** The id of the heading, where `Facts` moves the focus. */
  jump?: string;
  children: ReactNode;
}

/** A part of the page with its heading and one list. */
export function Section({ title, count, isLate = false, aside, jump, children }: SectionProps) {
  const own = useId(), id = jump ?? own;
  return (
    <section className="d-group" aria-labelledby={id}>
      <div className="d-group-head">
        <h2 id={id} tabIndex={-1}>{title}</h2>
        {count ? <span className={isLate ? "d-count d-is-late" : "d-count"}>{count}</span> : null}
        {aside ? <span className="d-aside">{aside}</span> : null}
      </div>
      <ul className="d-rows" role="list">{children}</ul>
    </section>
  );
}

/** What has the focus on the page, and where that stood when the page was last drawn. */
interface Focused {
  el: HTMLElement;
  /** Finds its row, its line or its fact again after a move to another place of the page, or as another element. */
  again: string | null;
  /** The id of the heading that it leads to, when it is the fact about people. */
  jump: string | undefined;
  /** The other entries of its list: the next one first, and behind the last one those before it, the nearest first. */
  others: Element[];
  section: Element | null;
  /** The heading of that section, which finds it again where it is drawn anew. */
  title: string | null | undefined;
}

const headingIn = (section: Element | null): HTMLElement | null => section?.querySelector("h2") ?? null;

function othersOf(li: Element | null): Element[] {
  const all = [...(li?.parentElement?.children ?? [])], own = li ? all.indexOf(li) : 0;
  return [...all.slice(own + 1), ...all.slice(0, own).reverse()];
}

/** What gets the focus in place of something that is gone: the same in the same row, else what is left there, which is the Undo
 * once the row is finished. The fact about people goes when the window gets wide, and gives it to their list, which stands beside
 * the facts then. Else the next entry of its list gets it, else the one before, else the heading. Where that is the title above
 * the page, the page itself gets it. */
function instead({ el, again, jump, others, section, title }: Focused): HTMLElement | null | undefined {
  const same = again && document.querySelector(again), beside = jump ? document.querySelector<HTMLElement>(`.d-side #${jump}`) : null;
  const next = same ? same.querySelector<HTMLElement>(el.tagName) ?? same.querySelector<HTMLElement>("a, button")
    : beside ?? others.flatMap((li) => (li.isConnected ? li.querySelector<HTMLElement>("a, button") ?? [] : []))[0];
  const heading = section?.isConnected ? headingIn(section) : [...document.querySelectorAll<HTMLElement>(".d-page h2")].find((h2) => h2.textContent === title);
  return next ?? heading ?? document.getElementById("main");
}

/** Keeps the focus on the page. When what has it goes away, or is drawn anew somewhere else, a browser puts the focus nowhere,
 * and a keyboard starts again at the top. Gives what the element around all lists has to listen with. */
export function useKeptFocus() {
  const focused = useRef<Focused | null>(null);
  // After each drawing of the page. React tells nobody that the focus left something it took out itself.
  useLayoutEffect(() => {
    const was = focused.current;
    if (!was) return;
    if (was.el.isConnected) {
      was.others = othersOf(was.el.closest("li"));
      return;
    }
    focused.current = null;
    // The person may have scrolled away since.
    if (document.activeElement === document.body) instead(was)?.focus({ preventScroll: true });
  });
  return {
    onFocus({ target: el }: FocusEvent<HTMLElement>) {
      const li = el.closest<HTMLElement>("li"), kind = (["row", "fold", "fact"] as const).find((name) => li?.dataset[name]);
      const again = li && kind ? `[data-${kind}=${JSON.stringify(li.dataset[kind])}]` : null;
      const section = el.closest("section");
      focused.current = { el, again, jump: el.dataset.jump, others: othersOf(li), section, title: headingIn(section)?.textContent };
    },
    // With another window in front, the focus is still where it was.
    onBlur({ target }: FocusEvent<HTMLElement>) { if (document.activeElement !== target) focused.current = null; },
  };
}
