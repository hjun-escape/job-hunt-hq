import { useState } from "react";
import { addEntry, moveEntry, PICK_LIST_LABELS, referencedPickIds, removeEntry, slugId, updateEntry } from "../../domain/pickLists";
import type { ColorToken, PickEntry, PickListName, StatusEntry } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { useSaver } from "../../ui/useSaver";
import { isEnter, useUnsent } from "../../ui/useUnsent";

const COLORS: ColorToken[] = ["gray", "blue", "purple", "green", "red", "amber"];
const NAMES = Object.keys(PICK_LIST_LABELS) as PickListName[];

export function PickListEditor() {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run } = useSaver();
  const toast = useToast();
  const [label, setLabel, sendLabel] = useUnsent("new pick list entry", "");
  // Kept with the label, which would otherwise come back next to another list than it was typed for.
  const [name, setName] = useUnsent<PickListName>("pick list", "statuses");
  const [addError, setAddError] = useState<string | null>(null);
  const list = settings.pickLists[name] as PickEntry[];
  const used = referencedPickIds(state, name);
  const isStatus = name === "statuses";
  const clash = (curList: PickEntry[], text: string, exceptId?: string) =>
    curList.some((e) => e.id !== exceptId && e.label.trim().toLowerCase() === text.toLowerCase());

  /** Applies `fn` to this list as it stands at write time, inside the settings singleton's
   * write chain -- so switching lists (or two edits landing close together) never clobbers a
   * sibling list or a sibling edit with a copy of settings read before either write settled. */
  const commit = (fn: (current: PickEntry[]) => PickEntry[]) =>
    run(() => repo.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, [name]: fn(cur.pickLists[name] as PickEntry[]) } })));
  const editStatus = (id: string, patch: Partial<Omit<StatusEntry, "id">>) => commit((curList) => updateEntry(curList as StatusEntry[], id, patch));

  const add = () => {
    const text = label.trim();
    if (!text) {
      setAddError("Enter a label for the new entry.");
      return;
    }
    if (clash(list, text)) {
      setAddError(`An entry labelled "${text}" already exists in this list.`);
      return;
    }
    setAddError(null);
    // slugId/stageRank are computed inside the updater, from the list as it stands at write
    // time -- not the rendered `list` -- so two concurrent adds never generate the same id
    // or stageRank from a copy of the list read before the other's write settled.
    sendLabel(() => commit((curList) => {
      const id = slugId(text, curList);
      const entry = isStatus
        ? { id, label: text, color: "gray" as const, group: "open" as const, stageRank: Math.max(0, ...(curList as StatusEntry[]).filter((s) => s.group === "open").map((s) => s.stageRank)) + 1 }
        : { id, label: text, color: "gray" as const };
      return addEntry(curList, entry as PickEntry);
    }));
  };

  return (
    <div>
      <div className="toolbar">
        <label className="field">
          <span className="field-label">List</span>
          <select value={name} onChange={(e) => setName(e.target.value as PickListName)}>
            {NAMES.map((n) => <option key={n} value={n}>{PICK_LIST_LABELS[n]}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">New entry</span>
          <input value={label} placeholder="Label" onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) add(); }} />
        </label>
        <button type="button" className="btn primary" onClick={add} disabled={repo.readOnly}>Add</button>
        <SaveIndicator status={status} />
      </div>
      {addError ? <p className="field-hint danger-text" role="alert" aria-label="New entry label problem">{addError}</p> : null}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Label</th><th>Color</th>
              {isStatus ? <><th>Group</th><th>Rank</th></> : null}
              <th>Archived</th><th>Order</th><th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((e, i) => {
              const s = e as StatusEntry;
              const inUse = used.has(e.id);
              return (
                <tr key={`${name}:${e.id}`}>
                  <td>
                    <input key={`${name}:${e.id}:${e.label}`} aria-label={`Label ${e.id}`} defaultValue={e.label}
                      onBlur={(ev) => {
                        // Renaming a row is a separate action from the "New entry" add flow above;
                        // clear any stale add-error so it doesn't linger alongside this row's own feedback.
                        setAddError(null);
                        const v = ev.target.value.trim();
                        if (!v || v === e.label) return;
                        if (clash(list, v, e.id)) {
                          toast.show(`An entry labelled "${v}" already exists in this list.`, "error");
                          ev.target.value = e.label;
                          return;
                        }
                        void commit((curList) => updateEntry(curList, e.id, { label: v }));
                      }} />
                  </td>
                  <td>
                    <select aria-label={`Color ${e.id}`} value={e.color ?? "gray"} onChange={(ev) => void commit((curList) => updateEntry(curList, e.id, { color: ev.target.value as ColorToken }))}>
                      {COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </td>
                  {isStatus ? (
                    <>
                      <td>
                        <select aria-label={`Group ${e.id}`} value={s.group} onChange={(ev) => void editStatus(e.id, { group: ev.target.value as StatusEntry["group"] })}>
                          <option value="open">open</option><option value="won">won</option><option value="lost">lost</option>
                        </select>
                      </td>
                      <td>
                        <input key={`${name}:${e.id}:${s.stageRank}`} aria-label={`Rank ${e.id}`} type="number" style={{ width: 70 }} defaultValue={s.stageRank}
                          onBlur={(ev) => { const n = Number(ev.target.value); if (Number.isFinite(n) && n !== s.stageRank) void editStatus(e.id, { stageRank: n }); }} />
                      </td>
                    </>
                  ) : null}
                  <td><input type="checkbox" aria-label={`Archive ${e.id}`} checked={!!e.archived} onChange={(ev) => void commit((curList) => updateEntry(curList, e.id, { archived: ev.target.checked }))} /></td>
                  <td>
                    {/* Locate the entry by id inside the updater, not by its rendered index `i`:
                        a click applied after a sibling move already shifted this list would
                        otherwise swap whatever now sits at index `i`, silently undoing or
                        misapplying the move. */}
                    <button type="button" className="btn ghost" aria-label={`Move up ${e.id}`} disabled={i === 0} onClick={() => void commit((curList) => moveEntry(curList, curList.findIndex((x) => x.id === e.id), -1))}>↑</button>
                    <button type="button" className="btn ghost" aria-label={`Move down ${e.id}`} disabled={i === list.length - 1} onClick={() => void commit((curList) => moveEntry(curList, curList.findIndex((x) => x.id === e.id), 1))}>↓</button>
                  </td>
                  <td>
                    <button type="button" className="btn ghost" aria-label={`Delete ${e.id}`} disabled={inUse || repo.readOnly}
                      title={inUse ? "In use by existing records; archive it instead" : "Delete"}
                      onClick={() => void commit((curList) => removeEntry(curList, e.id))}>Delete</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
