import { useContext, useLayoutEffect, useMemo, useRef, useState, type FocusEvent } from "react";
import { rawDate } from "../../domain/dates";
import { boardOf } from "../../domain/flow";
import { notAllHere } from "../../domain/notLoaded";
import { addEntry, addStage, groupsInUse, moveEntry, moveToGroup, PICK_LIST_LABELS, referencedPickIds, removeEntry, slugId, stagePlaces, THROUGH_LABELS, updateEntry, type StagePlace } from "../../domain/pickLists";
import { APPLIED, textOf } from "../../domain/stage";
import { COLLECTIONS, COLORS, type ColorToken, type PickEntry, type PickListName, type StatusEntry } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone, type StoreState } from "../../store/store";
import { DropDown, NumberField, TextField } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { namingChoice, useChosen } from "../../ui/useChosen";
import type { CommitOutcome } from "../../ui/useDraft";
import { useGoOn } from "../../ui/useGoOn";
import { useMedia } from "../../ui/useMedia";
import { NothingSaved, useSaver } from "../../ui/useSaver";
import { DraftPlace, isEnter, lockedBox, useUnsent, useUnsentHere } from "../../ui/useUnsent";

const asOptions = (ids: readonly string[]) => ids.map((id) => ({ id, label: id }));
const COLOR_OPTIONS = asOptions(COLORS);
const NAMES = Object.keys(PICK_LIST_LABELS) as PickListName[];
const GROUPS: StatusEntry["group"][] = ["open", "won", "lost"];
const THROUGH_OPTIONS = Object.entries(THROUGH_LABELS).map(([id, label]) => ({ id, label }));

/** Before the storage itself has answered for every list, and while a restore still writes them, nobody can say that an entry is not in
 * use. */
export const allArrived = (state: StoreState): boolean => maySayNone(state, ...COLLECTIONS);

/** In a window of less than 1,280 px the table of the stages has no room for one more column: what is said there of the jobs that get
 * further stands in a line of its own below its stage. With that column the table needs 1,024 px, and its frame has 1,044 at 1,280. */
export const OWN_LINE = "(max-width: 1279px)";

/** What is in the row for a new entry. Only a stage has a place. */
interface NewEntry {
  label: string;
  list: PickListName;
  place: StagePlace | "";
}

/** A component of its own, so that each row keeps what was chosen in it. */
function ArchiveBox({ entry, disabled, onChange }: { entry: PickEntry; disabled: boolean; onChange: (archived: boolean) => CommitOutcome }) {
  const { shown, choose } = useChosen(!!entry.archived), name = `Archive ${entry.id}`;
  return <input type="checkbox" aria-label={name} checked={shown} disabled={disabled} onChange={({ target: { checked } }) => choose(checked, namingChoice(name, () => onChange(checked)))} />;
}

/** The room beside a box for the ring that it has with the focus, and the line around the frame, in px. */
const RING = 4, EDGE = 1;

/** Moves a table so far that the box with the focus is clear of the names, which stay in place, and of the edge of the frame. Where
 *  they leave too little room for it, it is clear of the names. After a press nothing may move: the person sees where they pressed. */
function useShowFocused() {
  const frame = useRef<HTMLDivElement>(null);
  // The next focus is the one of a press, which with a label comes only at its end, or the one that the window gives back.
  const still = useRef(false);
  // Before anybody can see the table, and not a moment later: a press could come first.
  useLayoutEffect(() => {
    // The browser moves a table too, to show the cursor in a box for text, as far as `scroll-padding` says. That is for a key.
    const stay = () => { still.current = true; frame.current?.style.setProperty("scroll-padding-left", "0px"); };
    const go = () => { still.current = false; frame.current?.style.removeProperty("scroll-padding-left"); };
    const heard = [["pointerdown", stay], ["blur", stay], ["pointercancel", go], ["keydown", go]] as const; // cancelled: the page is moved
    for (const [event, listener] of heard) window.addEventListener(event, listener);
    return () => { for (const [event, listener] of heard) window.removeEventListener(event, listener); };
  }, []);
  const onFocus = ({ currentTarget: table, target: box }: FocusEvent<HTMLElement>) => {
    const pressed = still.current, name = box.closest("tr")?.cells[0];
    still.current = false; // the arrows above the keyboard of a phone go on from here without a key
    if (pressed || !name || name.contains(box)) return;
    const [around, names, one] = [table, name, box].map((el) => el.getBoundingClientRect());
    const under = names.right + RING - one.left, over = one.right + RING + EDGE - around.right;
    if (under > 0) table.scrollLeft -= under;
    else if (over > 0) table.scrollLeft += Math.min(Math.ceil(over), -under); // Safari leaves out what is less than a whole px
  };
  return { ref: frame, onFocus };
}

export function PickListEditor() {
  const { repo, store } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run, erase } = useSaver();
  const place = useContext(DraftPlace);
  const toast = useToast();
  const showFocused = useShowFocused();
  const goOn = useGoOn();
  const [name, setName] = useUnsent<PickListName>("pick list", "statuses");
  const [typed, setTyped, sendTyped] = useUnsentHere<NewEntry | null>("new entry", null);
  const label = typed?.label ?? "";
  // A place that is chosen before the label. It is no draft: a label that could not be saved needs an empty box to come back.
  const [nextPlace, setNextPlace] = useState<NewEntry["place"]>("");
  // An entry that could not be saved comes back with the list it was typed for.
  useLayoutEffect(() => { if (typed) setName(typed.list); }, [typed]);
  const [addError, setAddError] = useState<{ about: "label" | "place"; text: string } | null>(null);
  const list = settings.pickLists[name] as PickEntry[];
  // Looks through the activity of every job, so not with each key that is typed.
  const used = useMemo(() => referencedPickIds(state, name), [state, name]);
  const known = allArrived(state);
  const isStatus = name === "statuses";
  const ro = repo.readOnly;
  const places = isStatus ? stagePlaces(list as StatusEntry[]) : [];
  /** The open stages after Applied, by their ids. Only of these it says something whether the jobs that get further went through. */
  const later = isStatus ? boardOf(settings)?.later : undefined;
  const hasOwnLine = useMedia(OWN_LINE);
  // Each of the two places has a drop-down of its own, and one that has the focus as the window comes to that width leaves the page. The
  // other one of that stage gets it then. Asked here, while the first one is still there.
  const table = useRef<HTMLTableElement>(null), focused = document.activeElement, had = focused?.matches(".through") ? focused.getAttribute("aria-label") : null;
  useLayoutEffect(() => {
    if (had) table.current?.querySelector<HTMLElement>(`[aria-label=${JSON.stringify(had)}]`)?.focus({ preventScroll: true });
  }, [hasOwnLine]);
  // A stage that is gone since it was chosen is no place any more, and the box asks again.
  const stagePlace = places.find((p) => p.value === (typed ? typed.place : nextPlace))?.value;
  const clash = (curList: PickEntry[], text: string, exceptId?: string) =>
    curList.some((e) => e.id !== exceptId && textOf(e.label).toLowerCase() === text.toLowerCase());
  const taken = (text: string) => `An entry labelled "${text}" already exists in this list.`;

  /** Applies `fn` to this list as it stands at write time, inside the settings singleton's
   * write chain -- so switching lists (or two edits landing close together) never clobbers a
   * sibling list or a sibling edit with a copy of settings read before either write settled. */
  const write = (fn: (current: PickEntry[]) => PickEntry[]) =>
    repo.modifySettings((cur) => ({ pickLists: { ...cur.pickLists, [name]: fn(cur.pickLists[name] as PickEntry[]) } }));
  const commit = (fn: (current: PickEntry[]) => PickEntry[]) => run(() => write(fn));
  const change = (id: string, what: string, fn: (current: StatusEntry[]) => StatusEntry[]) => commit((curList) => {
    if (!curList.some((e) => e.id === id)) throw new NothingSaved(`${what} was not saved: its entry has been removed from the list.`);
    return fn(curList as StatusEntry[]);
  });
  /** `what`: what the person knows the field by. */
  const edit = (id: string, what: string, patch: Partial<Omit<StatusEntry, "id">>) =>
    change(id, what, (curList) => {
      // The page can lack an entry that the storage holds by now, so a label is looked up in that list too.
      if (patch.label && clash(curList, patch.label, id)) throw new NothingSaved(taken(patch.label));
      return updateEntry(curList, id, patch);
    });
  /** Every job is measured by the stage Applied, also those that went past it and name it nowhere. */
  const isMeasure = (id: string) => isStatus && id === APPLIED;
  /** Looks again as a change is written that no entry in use may have: by then, another window may have begun to use it.
   * It cannot see a record that another window has saved and that has not reached this one, nor a change that still waits
   * in this window. */
  const mustBeFree = (entry: PickEntry, not: "changed" | "deleted") => {
    const now = store.getState();
    const inUse = isStatus ? `a job is or was at this stage${isMeasure(entry.id) ? ", or has an applied date" : ""}.${not === "deleted" ? " Archive it instead." : ""}` : "a record uses it now.";
    const why = !allArrived(now) ? notAllHere(now).replace(/^./, (first) => first.toLowerCase()) : referencedPickIds(now, name).has(entry.id) ? inUse : null;
    if (why) throw new NothingSaved(`"${textOf(entry.label) || entry.id}" was not ${not}: ${why}`);
  };
  const regroup = (id: string, group: StatusEntry["group"]) => change(id, `Group ${id}`, (curList) => {
    const stage = curList.find((s) => s.id === id);
    if (stage && !groupsInUse(stage, curList).includes(group)) mustBeFree(stage, "changed");
    return moveToGroup(curList, id, group);
  });
  const remove = (id: string, row: string) => void erase(() => write((curList) => {
    const entry = curList.find((e) => e.id === id);
    if (isMeasure(id)) throw new NothingSaved(`"${textOf(entry?.label) || id}" was not deleted: every job is measured by this stage. Archive it instead.`);
    if (entry) mustBeFree(entry, "deleted");
    return removeEntry(curList, id);
  }), row);

  const type = (part: Partial<NewEntry>) => {
    const entry: NewEntry = { label: "", list: name, place: nextPlace, ...typed, ...part };
    setTyped(entry.label ? entry : null);
    // The place goes with its label. One that was chosen for the entry after that stays.
    if (!entry.label) setNextPlace(entry.place);
    else if (!typed) setNextPlace("");
  };

  const add = () => {
    if (ro) return;
    const text = label.trim();
    if (!text) {
      setAddError({ about: "label", text: "Enter a label for the new entry." });
      return;
    }
    if (clash(list, text)) {
      setAddError({ about: "label", text: taken(text) });
      return;
    }
    if (isStatus && !stagePlace) {
      setAddError({ about: "place", text: "Choose where this stage belongs." });
      return;
    }
    setAddError(null);
    // The id and the place are worked out inside the updater, from the list as it stands at write
    // time -- not the rendered `list` -- so two concurrent adds never get the same id or rank
    // from a copy of the list read before the other's write settled. The label is looked up there again too.
    sendTyped(() => commit((curList) => {
      if (clash(curList, text)) throw new NothingSaved(taken(text));
      const entry = { id: slugId(text, curList), label: text, color: "gray" as const };
      if (!stagePlace) return addEntry(curList, entry);
      const stages = curList as StatusEntry[];
      if (!stagePlaces(stages).some((p) => p.value === stagePlace)) {
        throw new NothingSaved(`"${text}" was not saved: the stage it was to follow is gone or no longer open. Choose another place.`);
      }
      return addStage(stages, entry, stagePlace);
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
            type({ list: chosen });
            setAddError(null);
          }}>
            {NAMES.map((n) => <option key={n} value={n}>{PICK_LIST_LABELS[n]}</option>)}
          </select>
        </label>
        <label className="field text-field">
          <span className="field-label">New entry</span>
          <input value={label} placeholder="Label" {...lockedBox(ro, label)} onChange={(e) => type({ label: e.target.value })} onKeyDown={(e) => { if (isEnter(e)) add(); }} />
        </label>
        {isStatus ? (
          <label className="field">
            <span className="field-label">Where it belongs</span>
            <select value={stagePlace ?? ""} disabled={ro} onChange={(e) => { type({ place: e.target.value as NewEntry["place"] }); setAddError(null); }}>
              <option value="">Choose a place</option>
              {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
        ) : null}
        <button type="button" className="btn primary" onClick={add} disabled={ro}>Add</button>
        <SaveIndicator status={status} />
      </div>
      {addError ? <p className="field-hint danger-text" role="alert" aria-label={`New entry ${addError.about} problem`}>{addError.text}</p> : null}
      <div className="table-wrap keep-names" {...showFocused}>
        <table ref={table} className={isStatus ? "table wide" : "table"}>
          <thead>
            <tr>
              <th>Label</th><th>Color</th>
              {isStatus ? <><th>Group</th><th>Rank</th>{hasOwnLine ? null : <th>Jobs that get further</th>}</> : null}
              <th>Archived</th><th>Order</th><th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((e, i) => {
              const s = e as StatusEntry;
              const inUse = used.has(e.id);
              const row = `${place} ${name} ${e.id}`;
              const through = later?.has(e.id) ? (
                <DropDown className="through" aria-label={`Jobs that get further ${e.id}`} value={s.through ?? ""} options={THROUGH_OPTIONS} empty="Not set" disabled={ro}
                  onChange={(chosen) => edit(e.id, `Jobs that get further ${e.id}`, { through: (chosen || undefined) as StatusEntry["through"] })} />
              ) : null;
              return (
                <DraftPlace key={row} value={row}>
                  <tr className={hasOwnLine && through ? "with-line" : undefined}>
                    <td>
                      <TextField inTable label={`Label ${e.id}`} value={rawDate(e.label)} disabled={ro}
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
                          return edit(e.id, `"${v}"`, { label: v });
                        }} />
                    </td>
                    <td>
                      <DropDown aria-label={`Color ${e.id}`} value={e.color ?? "gray"} options={COLOR_OPTIONS} disabled={ro} onChange={(color) => edit(e.id, `Color ${e.id}`, { color: color as ColorToken })} />
                    </td>
                    {isStatus ? (
                      <>
                        <td>
                          <DropDown aria-label={`Group ${e.id}`} value={s.group} options={asOptions(inUse || !known ? groupsInUse(s, list as StatusEntry[]) : GROUPS)} disabled={ro} title={ro ? undefined : !known ? notAllHere(state) : !inUse ? undefined : isMeasure(e.id) ? "Every job is measured by this stage. It can always be set back to open." : "In use by existing records or their history. Add a new stage and archive this one."}
                            onChange={(group) => regroup(e.id, group as StatusEntry["group"])} />
                        </td>
                        <td>
                          <NumberField inTable label={`Rank ${e.id}`} value={s.stageRank} disabled={ro} onCommit={(n) => (n === null ? false : edit(e.id, `Rank ${e.id}`, { stageRank: n }))} />
                        </td>
                        {hasOwnLine ? null : <td>{through}</td>}
                      </>
                    ) : null}
                    <td className="tick-cell">
                      <label><ArchiveBox entry={e} disabled={ro} onChange={(archived) => edit(e.id, `Archive ${e.id}`, { archived })} /></label>
                    </td>
                    <td>
                      {/* Locate the entry by id inside the updater, not by its rendered index `i`:
                          a click applied after a sibling move already shifted this list would
                          otherwise swap whatever now sits at index `i`, silently undoing or
                          misapplying the move. */}
                      <button type="button" className="btn ghost" aria-label={`Move up ${e.id}`} disabled={ro || i === 0} onClick={(ev) => { goOn(ev, { add: ev.currentTarget.nextElementSibling }); void commit((curList) => moveEntry(curList, curList.findIndex((x) => x.id === e.id), -1)); }}>↑</button>
                      <button type="button" className="btn ghost" aria-label={`Move down ${e.id}`} disabled={ro || i === list.length - 1} onClick={(ev) => { goOn(ev, { add: ev.currentTarget.previousElementSibling }); void commit((curList) => moveEntry(curList, curList.findIndex((x) => x.id === e.id), 1)); }}>↓</button>
                    </td>
                    <td>
                      <button type="button" className="btn ghost" aria-label={`Delete ${e.id}`} disabled={isMeasure(e.id) || inUse || !known || ro}
                        title={ro ? undefined : !known ? notAllHere(state) : isMeasure(e.id) ? "Every job is measured by this stage; archive it instead" : inUse ? "In use by existing records or their history; archive it instead" : "Delete"}
                        onClick={(ev) => { goOn(ev, { entry: "tr", add: 'input[placeholder="Label"]' }); remove(e.id, row); }}>Delete</button>
                    </td>
                  </tr>
                  {hasOwnLine && through ? <tr><td colSpan={7}><label className="field through-line"><span className="field-label">Jobs that get further</span>{through}</label></td></tr> : null}
                </DraftPlace>
              );
            })}
          </tbody>
        </table>
      </div>
      {isStatus ? <p className="field-hint">Rank puts the open and the won stages in order. Lost ones stand as this list has them. A job at Applied or a later stage counts as applied to.</p> : null}
    </div>
  );
}
