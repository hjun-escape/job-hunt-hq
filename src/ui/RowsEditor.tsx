import { useContext, useRef, useState } from "react";
import type { PickEntry } from "../domain/types";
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
  /** Return the save's promise, so a cell can tell its save is still on its way or has failed. */
  onChange: (update: (current: T[]) => T[]) => CommitOutcome;
  disabled?: boolean;
  addLabel?: string;
  rowLabel?: (row: T, index: number) => string;
}

/** How many filled cells a changed row still has in common with what it was, or null when it is more
 * likely another row: unsaved typing must not be saved over a row it was not typed in. One changed
 * cell is always an edit, since that is how this editor changes a row. */
function likeness(before: object, now: object): number | null {
  const [old, fresh] = [before, now] as Record<string, unknown>[];
  let kept = 0;
  let replaced = 0;
  let filled = 0;
  for (const name of new Set([...Object.keys(old), ...Object.keys(fresh)])) {
    const was = String(old[name] ?? "");
    const is = String(fresh[name] ?? "");
    if (was === is) kept += was ? 1 : 0;
    else if (was) replaced++;
    else filled++;
  }
  return (kept > 0 ? replaced <= kept : replaced + filled <= 1) ? kept : null;
}

/** For each row now, the index it had before, or undefined for a new row. Rows carry no id, so their
 * content tells: unchanged rows first, wherever they went, then changed ones by what they still share. */
function matchRows(before: object[], now: object[]): (number | undefined)[] {
  const old = before.map((row) => JSON.stringify(row));
  const fresh = now.map((row) => JSON.stringify(row));
  // Rows can be alike, such as two empty ones, so one that did not move is not taken for its twin.
  const match = fresh.map((text, i) => (text === old[i] ? i : undefined));
  const free = new Set(old.keys());
  for (const at of match) if (at !== undefined) free.delete(at);
  const pair = (i: number, at: number) => { match[i] = at; free.delete(at); };
  fresh.forEach((text, i) => {
    const at = match[i] ?? [...free].find((j) => old[j] === text);
    if (at !== undefined) pair(i, at);
  });
  const changed: { i: number; at: number; kept: number }[] = [];
  now.forEach((row, i) => {
    if (match[i] !== undefined) return;
    for (const at of free) {
      const kept = likeness(before[at], row);
      if (kept !== null) changed.push({ i, at, kept });
    }
  });
  changed.sort((a, b) => b.kept - a.kept || Math.abs(a.i - a.at) - Math.abs(b.i - b.at));
  for (const { i, at } of changed) if (match[i] === undefined && free.has(at)) pair(i, at);
  return match;
}

/** A key per row that stays with the row when others are added, removed or moved, so that text being
 * typed stays with it too. */
function useRowKeys(rows: object[]): number[] {
  const [known, setKnown] = useState(() => ({ rows, keys: rows.map((_, i) => i), next: rows.length }));
  if (known.rows === rows) return known.keys;
  let next = known.next;
  const keys = matchRows(known.rows, rows).map((at) => (at === undefined ? next++ : known.keys[at]));
  setKnown({ rows, keys, next });
  return keys;
}

/** Add/edit/remove rows of small string fields; every input is labelled "<row name> <column label>". The updater is applied to the caller's current rows. */
export function RowsEditor<T extends object>({ label, rows, columns, blank, onChange, disabled, addLabel = "Add row", rowLabel }: Props<T>) {
  const keys = useRowKeys(rows);
  const place = useContext(DraftPlace);
  const keysNow = useRef(keys);
  keysNow.current = keys;
  // A cell also saves when it leaves the screen, and it does so when its row is gone. Another row may
  // have that row's number by then.
  const update = (rowKey: number, key: keyof T & string, value: string) => {
    const i = keysNow.current.indexOf(rowKey);
    return i < 0 ? false : onChange((cur) => cur.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  };
  return (
    <div className="rows">
      {rows.length === 0 ? <p className="muted">None yet.</p> : null}
      {rows.map((row, i) => {
        const name = rowLabel ? rowLabel(row, i) : `${label} ${i + 1}`;
        return (
          // The content is part of the place: a new row can take the number of one whose save is on its way.
          <DraftPlace key={keys[i]} value={place === null ? null : `${place} ${JSON.stringify(row)}`}>
            <div className="rows-row">
              <div className="grid-3">
                {columns.map((c) => {
                  const v = String((row as Record<string, unknown>)[c.key] ?? "");
                  const fieldLabel = `${name} ${c.label}`;
                  if (c.type === "date") return <DateField key={c.key} label={fieldLabel} value={v} onCommit={(nv) => update(keys[i], c.key, nv)} disabled={disabled} />;
                  if (c.type === "select") return <SelectField key={c.key} label={fieldLabel} value={v} options={c.options} onChange={(nv) => update(keys[i], c.key, nv)} allowEmpty={false} disabled={disabled} />;
                  return <TextField key={c.key} label={fieldLabel} value={v} onCommit={(nv) => update(keys[i], c.key, nv)} placeholder={c.placeholder} disabled={disabled} />;
                })}
              </div>
              <button type="button" className="btn ghost" aria-label={`Remove ${name}`} disabled={disabled} onClick={() => onChange((cur) => cur.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </DraftPlace>
        );
      })}
      <button type="button" className="btn" disabled={disabled} onClick={() => onChange((cur) => [...cur, blank()])}>{addLabel}</button>
    </div>
  );
}
