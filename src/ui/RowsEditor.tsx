import { useContext, useRef } from "react";
import type { PickEntry } from "../domain/types";
import { adoptRows, rowKey, stillRow } from "../store/rowKeys";
import { DateField, SelectField, TextField } from "./fields";
import { DraftPlace, type CommitOutcome } from "./useDraft";

export type RowsColumn<T> =
  | { key: keyof T & string; label: string; type?: "text" | "date"; placeholder?: string }
  | { key: keyof T & string; label: string; type: "select"; options: PickEntry[] };

interface Props<T extends object> {
  label: string;
  rows: T[];
  columns: RowsColumn<T>[];
  blank: () => T;
  /** Apply `update` to the rows as they are when the save is made, not as they were shown. It throws when
   * the row someone typed in is gone by then: write nothing, and show them the error's message.
   * Return the save's promise, so a cell can tell its save is still on its way or has failed. */
  onChange: (update: (current: T[]) => T[]) => CommitOutcome;
  disabled?: boolean;
  addLabel?: string;
  rowLabel?: (row: T, index: number) => string;
}

export const ROW_GONE = "That row was removed in the meantime, so the text was not saved.";

/** Add/edit/remove rows of small string fields; every input is labelled "<row name> <column label>". */
export function RowsEditor<T extends object>({ label, rows, columns, blank, onChange, disabled, addLabel = "Add row", rowLabel }: Props<T>) {
  const place = useContext(DraftPlace);
  const shown = useRef(rows);
  // Rows of the store have their keys. A parent may also pass new objects of its own.
  adoptRows(shown.current, rows);
  shown.current = rows;
  /** The caller's rows by the time of the save, which can be new objects as well. */
  const known = (cur: T[]) => { adoptRows(shown.current, cur); return cur; };
  const update = (key: number, column: keyof T & string, value: string) => onChange((cur) => {
    if (!known(cur).some((row) => rowKey(row) === key)) throw new Error(ROW_GONE);
    return cur.map((row) => (rowKey(row) === key ? stillRow(row, { ...row, [column]: value }) : row));
  });
  const remove = (key: number) => onChange((cur) => known(cur).filter((row) => rowKey(row) !== key));
  return (
    <div className="rows">
      {rows.length === 0 ? <p className="muted">None yet.</p> : null}
      {rows.map((row, i) => {
        const name = rowLabel ? rowLabel(row, i) : `${label} ${i + 1}`;
        const key = rowKey(row);
        return (
          <DraftPlace key={key} value={place === null ? null : `${place} ${key}`}>
            <div className="rows-row">
              <div className="grid-3">
                {columns.map((c) => {
                  const v = String((row as Record<string, unknown>)[c.key] ?? "");
                  const cell = { label: `${name} ${c.label}`, value: v, disabled };
                  const save = (nv: string) => update(key, c.key, nv);
                  if (c.type === "date") return <DateField key={c.key} {...cell} draftName={c.key} onCommit={save} />;
                  if (c.type === "select") return <SelectField key={c.key} {...cell} options={c.options} onChange={save} allowEmpty={false} />;
                  return <TextField key={c.key} {...cell} draftName={c.key} onCommit={save} placeholder={c.placeholder} />;
                })}
              </div>
              <button type="button" className="btn ghost" aria-label={`Remove ${name}`} disabled={disabled} onClick={() => remove(key)}>Remove</button>
            </div>
          </DraftPlace>
        );
      })}
      <button type="button" className="btn" disabled={disabled} onClick={() => onChange((cur) => [...cur, blank()])}>{addLabel}</button>
    </div>
  );
}
