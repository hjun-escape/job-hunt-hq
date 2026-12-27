import { useContext, useLayoutEffect, useState } from "react";
import { addEntry, moveEntry, PICK_LIST_LABELS, referencedPickIds, removeEntry, slugId, updateEntry } from "../../domain/pickLists";
import type { ColorToken, PickEntry, PickListName, StatusEntry } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { NumberField, TextField } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { NothingSaved, useSaver } from "../../ui/useSaver";
import { DraftPlace, isEnter, lockedBox, useUnsent, useUnsentHere } from "../../ui/useUnsent";

const COLORS: ColorToken[] = ["gray", "blue", "purple", "green", "red", "amber"];
const NAMES = Object.keys(PICK_LIST_LABELS) as PickListName[];

export function PickListEditor() {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run, erase } = useSaver();
  const place = useContext(DraftPlace);
  const toast = useToast();
  const [name, setName] = useUnsent<PickListName>("pick list", "statuses");
  const [typed, setTyped, sendTyped] = useUnsentHere<{ label: string; list: PickListName } | null>("new entry", null);
  const label = typed?.label ?? "";
  // An entry that could not be saved comes back with the list it was typed for.
  useLayoutEffect(() => { if (typed) setName(typed.list); }, [typed]);
  const [addError, setAddError] = useState<string | null>(null);
  const list = settings.pickLists[name] as PickEntry[];
  const used = referencedPickIds(state, name);
  const isStatus = name === "statuses";
  const ro = repo.readOnly;
  const clash = (curList: PickEntry[], text: string, exceptId?: string) =>
    curList.some((e) => e.id !== exceptId && e.label.trim().toLowerCase() === text.toLowerCase());
  const taken = (text: string) => `An entry labelled "${text}" already exists in this list.`;

  /** Applies `fn` to this list as it stands at write time, inside the settings singleton's
   * write chain -- so switching lists (or two edits landing close together) never clobbers a
   * sibling list or a sibling edit with a copy of settings read before either write settled. */
  const write = (fn: (current: PickEntry[]) => PickEntry[]) =>
    repo.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, [name]: fn(cur.pickLists[name] as PickEntry[]) } }));
  const commit = (fn: (current: PickEntry[]) => PickEntry[]) => run(() => write(fn));
  const edit = (id: string, patch: Partial<Omit<StatusEntry, "id">>) => commit((curList) => {
    if (!curList.some((e) => e.id === id)) throw new NothingSaved(`${patch.label ? `"${patch.label}"` : "Your change"} was not saved: its entry has been removed from the list.`);
    if (patch.label && clash(curList, patch.label, id)) throw new NothingSaved(taken(patch.label));
    return updateEntry(curList as StatusEntry[], id, patch);
  });

  const add = () => {
    if (ro) return;
    const text = label.trim();
    if (!text) {
      setAddError("Enter a label for the new entry.");
      return;
    }
    if (clash(list, text)) {
      setAddError(taken(text));
      return;
    }
    setAddError(null);
    // slugId/stageRank are computed inside the updater, from the list as it stands at write
    // time -- not the rendered `list` -- so two concurrent adds never generate the same id
    // or stageRank from a copy of the list read before the other's write settled. That list
    // can also have the label by now, from another window.
    sendTyped(() => commit((curList) => {
      if (clash(curList, text)) throw new NothingSaved(taken(text));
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
          <select value={name} onChange={(e) => {
            const chosen = e.target.value as PickListName;
            setName(chosen);
            setTyped((now) => now && { ...now, list: chosen });
          }}>
            {NAMES.map((n) => <option key={n} value={n}>{PICK_LIST_LABELS[n]}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">New entry</span>
          <input value={label} placeholder="Label" {...lockedBox(ro, label)} onChange={(e) => setTyped(e.target.value ? { label: e.target.value, list: name } : null)} onKeyDown={(e) => { if (isEnter(e)) add(); }} />
        </label>
        <button type="button" className="btn primary" onClick={add} disabled={ro}>Add</button>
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
              const row = `${place} ${name} ${e.id}`;
              return (
                <DraftPlace key={row} value={row}>
                  <tr>
                    <td>
                      <TextField inTable label={`Label ${e.id}`} value={e.label} disabled={ro}
                        onCommit={(text) => {
                          // Renaming a row is a separate action from the "New entry" add flow above;
                          // clear any stale add-error so it doesn't linger alongside this row's own feedback.
                          setAddError(null);
                          const v = text.trim();
                          if (!v) return false;
                          if (clash(list, v, e.id)) {
                            toast.show(taken(v), "error");
                            return false;
                          }
                          return edit(e.id, { label: v });
                        }} />
                    </td>
                    <td>
                      <select aria-label={`Color ${e.id}`} value={e.color ?? "gray"} disabled={ro} onChange={(ev) => void edit(e.id, { color: ev.target.value as ColorToken })}>
                        {COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                    {isStatus ? (
                      <>
                        <td>
                          <select aria-label={`Group ${e.id}`} value={s.group} disabled={ro} onChange={(ev) => void edit(e.id, { group: ev.target.value as StatusEntry["group"] })}>
                            <option value="open">open</option><option value="won">won</option><option value="lost">lost</option>
                          </select>
                        </td>
                        <td>
                          <NumberField inTable label={`Rank ${e.id}`} value={s.stageRank} disabled={ro} onCommit={(n) => (n === null ? false : edit(e.id, { stageRank: n }))} />
                        </td>
                      </>
                    ) : null}
                    <td><input type="checkbox" aria-label={`Archive ${e.id}`} checked={!!e.archived} disabled={ro} onChange={(ev) => void edit(e.id, { archived: ev.target.checked })} /></td>
                    <td>
                      {/* Locate the entry by id inside the updater, not by its rendered index `i`:
                          a click applied after a sibling move already shifted this list would
                          otherwise swap whatever now sits at index `i`, silently undoing or
                          misapplying the move. */}
                      <button type="button" className="btn ghost" aria-label={`Move up ${e.id}`} disabled={ro || i === 0} onClick={() => void commit((curList) => moveEntry(curList, curList.findIndex((x) => x.id === e.id), -1))}>↑</button>
                      <button type="button" className="btn ghost" aria-label={`Move down ${e.id}`} disabled={ro || i === list.length - 1} onClick={() => void commit((curList) => moveEntry(curList, curList.findIndex((x) => x.id === e.id), 1))}>↓</button>
                    </td>
                    <td>
                      <button type="button" className="btn ghost" aria-label={`Delete ${e.id}`} disabled={inUse || ro}
                        title={ro ? undefined : inUse ? "In use by existing records; archive it instead" : "Delete"}
                        onClick={() => void erase(() => write((curList) => removeEntry(curList, e.id)), row)}>Delete</button>
                    </td>
                  </tr>
                </DraftPlace>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
