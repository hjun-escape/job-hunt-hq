import type { CSSProperties, ReactNode } from "react";
import { sortRows, type Column, type SortDir } from "./sortRows";

/** A day, alone or with its weekday behind it: "2026-12-29 (Tue)". */
const DAY = /^\d{4,}-\d\d-\d\d( \([^\s()]+\))?$/;
/** Keeps a day in one line, which a browser would break at its hyphens. All else may break: an import can have stored a sentence in
 * place of a date, and that would push the other columns out of the window. */
export const inOnePiece = (content: ReactNode): CSSProperties => (typeof content === "string" && DAY.test(content) ? { whiteSpace: "nowrap" } : {});

interface TableProps<T extends { id: string }> {
  rows: T[];
  columns: Column<T>[];
  sortKey?: string;
  sortDir?: SortDir;
  onSort?: (key: string) => void;
  onRowClick?: (row: T) => void;
  emptyText?: string;
  selectedId?: string;
}

export function Table<T extends { id: string }>({ rows, columns, sortKey, sortDir = "asc", onSort, onRowClick, emptyText = "Nothing here yet.", selectedId }: TableProps<T>) {
  const column = columns.find((c) => c.key === sortKey);
  const sorted = sortRows(rows, column, sortDir);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width, textAlign: c.align ?? "left" }} aria-sort={sortKey === c.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                {c.sortValue && onSort ? (
                  <button type="button" className="th-sort" onClick={() => onSort(c.key)}>
                    {c.header}{sortKey === c.key ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                  </button>
                ) : c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <tr><td colSpan={columns.length}><div className="table-empty">{emptyText}</div></td></tr>
          ) : sorted.map((row) => (
            <tr
              key={row.id}
              data-row={row.id} // finds it again when the page is drawn anew
              className={[onRowClick ? "clickable" : "", selectedId === row.id ? "selected" : ""].join(" ").trim()}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={onRowClick ? (e) => {
                if (e.key === "Enter") onRowClick(row);
                else if (e.key === " ") { e.preventDefault(); onRowClick(row); }
              } : undefined}
            >
              {columns.map((c) => {
                const content = c.render(row);
                return <td key={c.key} style={{ textAlign: c.align ?? "left", ...inOnePiece(content) }}>{content}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
