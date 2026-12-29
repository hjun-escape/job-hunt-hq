import { useContext, useRef } from "react";
import { isRow } from "../domain/profile";
import type { PickEntry } from "../domain/types";
import { adoptRows, newKey, ownGone, removing, rowKeys, withKeys } from "../store/rowKeys";
import { DateField, SelectField, TextField } from "./fields";
import { ToastContext } from "./Toast";
import { handedOver, handOver } from "./typedText";
import type { CommitOutcome } from "./useDraft";
import { useGoOn } from "./useGoOn";
import { NothingSaved } from "./useSaver";
import { DraftPlace, useUnsentHere } from "./useUnsent";

export type RowsColumn<T> =
  | { key: keyof T & string; label: string; type?: "text" | "date"; placeholder?: string }
  | { key: keyof T & string; label: string; type: "select"; options: PickEntry[] };

interface Props<T extends object> {
  label: string;
  rows: T[];
  columns: RowsColumn<T>[];
  blank: () => T;
  /** Apply `update` to the rows as they are when the save is made, not as they were shown. It throws
   * `NothingSaved` when the row someone typed in or removed is gone by then: write nothing. Return the save's promise,
   * so a cell can tell its save is still on its way or has failed. */
  onChange: (update: (current: T[]) => T[]) => CommitOutcome;
  disabled?: boolean;
  addLabel?: string;
  rowLabel?: (row: T, index: number) => string;
}

/** Whether a save has landed. One without a promise says nothing against it. */
const hasLanded = (outcome: CommitOutcome): Promise<boolean> => Promise.resolve(outcome).then((ok) => ok !== false, () => false);

/** Add/edit/remove rows of small string fields; every input is labelled "<row name> <column label>". Text
 * whose row is gone when it is to be saved is not saved, and shown under the rows until it is dismissed. */
export function RowsEditor<T extends object>({ label, rows, columns, blank, onChange, disabled, addLabel = "Add row", rowLabel }: Props<T>) {
  const place = useContext(DraftPlace);
  const toast = useContext(ToastContext);
  const goOn = useGoOn(), ADD = ".rows > .btn";
  const [lost, setLost] = useUnsentHere<Record<string, { text: string; cell: string }>>(`${label} not saved`, {});
  const shown = useRef(rows);
  // Lists of the store have their keys. A parent may also pass new ones of its own.
  const keysOf = (now: T[]) => { adoptRows(shown.current, now); return rowKeys(now); };
  const keys = keysOf(rows);
  shown.current = rows;

  const update = (key: number, column: keyof T & string, value: string, cell: string, text: string) => {
    let gone = false;
    const isShown = () => rowKeys(shown.current).includes(key);
    // Text whose row is gone is shown under the rows, and not in a message as well.
    const typed = handedOver();
    const outcome = handOver({ giveBack: (why) => (isShown() ? typed?.giveBack(why) : undefined) }, () => onChange((cur) => {
      const now = keysOf(cur);
      gone = !now.includes(key);
      if (gone) throw new NothingSaved();
      return withKeys(cur.map((row, i) => (now[i] === key ? { ...(isRow(row) ? row : blank()), [column]: value } : row)), now);
    }));
    // Text that was refused is back in its box, if the row is still there.
    void hasLanded(outcome).then((landed) => {
      if (!landed && (gone || !isShown())) setLost((all) => ({ ...all, [`${key} ${column}`]: { text, cell } }));
    });
    return outcome;
  };
  const remove = (key: number) => {
    // A second press on a row that is on its way out is the same one.
    if (removing.has(key)) return;
    const outcome = onChange((cur) => {
      const now = keysOf(cur);
      if (!now.includes(key)) throw new NothingSaved(ownGone.has(key) ? "" : "This row was changed or removed elsewhere, so nothing was removed.");
      return withKeys(cur.filter((_, i) => now[i] !== key), now.filter((other) => other !== key));
    });
    removing.add(key); // only now: one that fails at once leaves the button as it was
    void hasLanded(outcome).then((landed) => {
      removing.delete(key);
      if (landed) ownGone.add(key);
    });
  };
  const add = () => {
    const key = newKey();
    const outcome = onChange((cur) => withKeys([...cur, blank()], [...keysOf(cur), key]));
    ownGone.add(key); // for good when this is refused
    void hasLanded(outcome).then((landed) => { if (landed) ownGone.delete(key); });
  };
  return (
    <div className="rows">
      {rows.length === 0 ? <p className="muted">None yet.</p> : null}
      {rows.map((row, i) => {
        const name = rowLabel ? rowLabel(row, i) : `${label} ${i + 1}`;
        const key = keys[i];
        return (
          <DraftPlace key={key} value={place === null ? null : `${place} ${key}`}>
            <div className="rows-row">
              <div className="grid-3">
                {columns.map((c) => {
                  const v = String((row as Record<string, unknown> | null)?.[c.key] ?? "");
                  const cell = { label: `${name} ${c.label}`, value: v, disabled };
                  const save = (nv: string, text = nv) => update(key, c.key, nv, cell.label, text);
                  if (c.type === "date") return <DateField key={c.key} {...cell} draftName={c.key} onCommit={save} />;
                  if (c.type === "select") return <SelectField key={c.key} {...cell} options={c.options} onChange={(id) => save(id, c.options.find((o) => o.id === id)?.label)} allowEmpty={false} />;
                  return <TextField key={c.key} {...cell} draftName={c.key} onCommit={save} placeholder={c.placeholder} />;
                })}
              </div>
              <button type="button" className="btn ghost" aria-label={`Remove ${name}`} disabled={disabled} onClick={(e) => { goOn(e, { entry: ".rows-row", add: ADD }); remove(key); }}>Remove</button>
            </div>
          </DraftPlace>
        );
      })}
      {Object.entries(lost).map(([id, { text, cell }]) => (
        <div key={id} className="banner banner-warn row" role="alert">
          <span>{`This list changed elsewhere while you were typing. Not saved: "${text}" (${cell}).`}</span>
          <button type="button" className="btn" aria-label={`Copy ${cell}`} onClick={() => void toast?.copy(text)}>Copy</button>
          <button type="button" className="btn" aria-label={`Dismiss ${cell}`} onClick={(e) => { goOn(e, { entry: ".banner", add: ADD }); setLost(({ [id]: _dismissed, ...rest }) => rest); }}>Dismiss</button>
        </div>
      ))}
      <button type="button" className="btn" disabled={disabled} onClick={add}>{addLabel}</button>
    </div>
  );
}
