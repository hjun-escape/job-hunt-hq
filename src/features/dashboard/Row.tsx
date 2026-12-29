import { useLayoutEffect, useRef, useState } from "react";
import { useApp, useAppState } from "../../store/context";
import { heldWords } from "./hold";
import { HoldButton, pressOf } from "./HoldButton";
import type { RowData } from "./rows";
import type { Hold } from "./useHold";

const LOOK: Record<NonNullable<RowData["look"]>, string> = {
  big: "d-big", long: "d-big d-long", day: "d-by-day", person: "d-person d-no-key", quiet: "d-far d-quiet",
};

/** The class for how a row looks. One that has neither a look nor a label begins with its task. */
function lookOf({ look, run, side }: RowData): string {
  if (look) return LOOK[look];
  if (run === undefined) return "d-no-key";
  return side ? "d-far" : "";
}

/** The row with this key, wherever it stands on the page. */
export const rowOf = (key: string): HTMLElement | null => document.querySelector(`[data-row=${JSON.stringify(key)}]`);

/** Whether a finished row of this list has to stay: the keyboard is on it, or the pointer. Or the pointer is on any button of
 * a row, and nothing may slide under it that is about to be pressed. */
export function isBusy(list: string): boolean {
  const finished = [...document.querySelectorAll(`.d-undo[data-list=${JSON.stringify(list)}]`)];
  if (finished.some((row) => row.querySelector(":focus-visible"))) return true;
  // On a touch screen the last thing that was touched can count as under the pointer for ever.
  if (!window.matchMedia?.("(hover: hover)").matches) return false;
  return [...finished, ...document.querySelectorAll(".d-do")].some((el) => el.matches(":hover"));
}

/** How far the prep of an interview is, where other rows have their button. */
export const Prep = ({ text, strong }: NonNullable<RowData["side"]>) =>
  (strong ? <b className="d-prep d-none">{text}</b> : <span className="d-prep">{text}</span>);

interface RowLinkProps {
  row: Pick<RowData, "key" | "href">;
  text: string;
  /** All that can be cut in the row, for its tip. */
  tip: (string | undefined)[];
  hold: Hold<RowData>;
}

/** The one link of a row, which covers all of it. A pointer that comes too soon after the row moved was meant for what stood there, so
 * it opens nothing. What opens beside this page is left alone: it leads nobody away. */
export const RowLink = ({ row, text, tip, hold }: RowLinkProps) => (
  <a
    className="d-task" href={row.href} title={tip.filter(Boolean).join(", ")}
    onClick={(e) => { if (!(e.ctrlKey || e.metaKey || e.shiftKey || hold.isAimed(row.key, pressOf(e)))) e.preventDefault(); }}
  >
    <span className="d-t">{text}</span>
  </a>
);

interface RowProps {
  list: string;
  row: RowData;
  /** Whether it is the first of a run, which shows the label. The others keep it for a screen reader. */
  first: boolean;
  /** All rows of the list, as they stand on the page. */
  rows: RowData[];
  hold: Hold<RowData>;
}

/** One line of a list. Its task is the link, and the button stands beside it. Once finished, the row says what was done. */
export function Row({ list, row, first, rows, hold }: RowProps) {
  useAppState(); // what can be changed goes by it
  const { readOnly } = useApp().repo;
  const li = useRef<HTMLLIElement>(null);
  const what = useRef<HTMLSpanElement>(null);
  const side = useRef<HTMLSpanElement>(null);
  /** How high it was before it was finished, and how far below its top the button stood. */
  const [open, setOpen] = useState<{ height: number; top: number }>();
  const held = hold.entry(row.key), act = held?.act ?? row.act;
  const words = held && heldWords(held);
  // `minHeight` keeps it from getting lower. This keeps it from getting higher, or what stands below would move under the
  // finger: words that take more lines than there is room for end with dots. Then Undo goes to where the button was: on a phone
  // that stood in the middle of texts that are gone now, and no rule knows how many lines they took.
  useLayoutEffect(() => {
    const row = li.current, el = what.current, undo = side.current;
    if (!words || !open || !row || !el || !undo) return;
    const over = row.offsetHeight - open.height;
    if (over > 0) el.style.webkitLineClamp = `${Math.max(1, Math.floor((el.offsetHeight - over) / parseFloat(getComputedStyle(el).lineHeight)))}`;
    undo.style.top = `${open.top - undo.offsetTop}px`;
    return () => { el.style.webkitLineClamp = ""; undo.style.top = ""; };
  }, [words, open]);

  const names = ["d-row", lookOf(row), first && "d-first", held && "d-undo"].filter(Boolean).join(" ");
  const warn = (row.warn ?? []).filter(Boolean);
  const role = row.role || row.ago ? (
    <span className="d-role">
      {row.role}
      {row.ago ? <span className="d-ago">{row.role ? ", " : ""}{row.ago}</span> : null}
    </span>
  ) : null;
  return (
    <li ref={li} className={names} data-row={row.key} data-list={list} style={held ? { minHeight: open?.height } : undefined}>
      {row.run === undefined ? null : <span className="d-key">{row.run}</span>}
      <span ref={what} className="d-what" title={words}>
        {held ? words : (
          <>
            {row.lead ? <span className="d-lead">{row.lead}</span> : null}
            <RowLink row={row} text={row.task} tip={[row.task, row.company, row.role]} hold={hold} />
            {warn.length > 0 || row.note ? (
              <span className="d-note">
                {warn.map((text, n) => <span key={n} className="d-clash">{text}</span>)}
                {row.note ? <span>{row.note}</span> : null}
              </span>
            ) : null}
          </>
        )}
      </span>
      {held || !(row.company || role) ? null : (
        <span className="d-org">
          {row.company ? <span className="d-co">{row.company}</span> : null}
          {row.company && role ? " " : null}
          {role}
        </span>
      )}
      {held || !(row.when || row.below) ? null : (
        <span className="d-time">
          {row.when ? <span className="d-when">{row.when}</span> : null}
          {row.below ? <span className="d-there">{row.below}</span> : null}
        </span>
      )}
      <span ref={side} className="d-act">
        {act && !readOnly ? (
          <HoldButton
            label={act.label} name={act.about} finished={!!held}
            onAct={(press) => {
              if (li.current && side.current) setOpen({ height: li.current.offsetHeight, top: side.current.offsetTop });
              hold.finish(list, row, rows, act, press);
            }}
            onUndo={(press) => { void hold.undo(row.key, press); }}
          />
        ) : null}
        {row.side && !held ? <Prep {...row.side} /> : null}
      </span>
    </li>
  );
}
