import { newId } from "../../domain/ids";
import { textOf } from "../../domain/stage";
import type { ChecklistItem } from "../../domain/types";
import { namingChoice, useChosen } from "../../ui/useChosen";
import type { CommitOutcome } from "../../ui/useDraft";
import { useGoOn } from "../../ui/useGoOn";
import { isEnter, lockedBox, useUnsentHere } from "../../ui/useUnsent";

interface Props {
  items: ChecklistItem[];
  /** Return the save's promise, so that an item that could not be saved is put back in its box, and a tick shows at once. */
  onChange: (update: (current: ChecklistItem[]) => ChecklistItem[]) => CommitOutcome;
  disabled?: boolean;
}

/** A component of its own, so that each item keeps what was chosen in it. */
function Item({ item, place, goOn, onChange, disabled }: Omit<Props, "items"> & { item: ChecklistItem; place: number; goOn: ReturnType<typeof useGoOn> }) {
  const { shown: done, choose } = useChosen(!!item.done), text = textOf(item.text), called = text ? `The tick of "${text}"` : "This item";
  const tick = (now: boolean) => choose(now, namingChoice(called, () => onChange((current) => current.map((x) => (x.id === item.id ? { ...x, done: now } : x)))));
  return (
    <li>
      <label className="row">
        <input type="checkbox" checked={done} disabled={disabled} onChange={(e) => tick(e.target.checked)} />
        <span className={done ? "done" : undefined}>{text}</span>
      </label>
      <button type="button" className="btn ghost" aria-label={`Remove ${text} (item ${place})`} disabled={disabled} onClick={(e) => { goOn(e, { entry: "li", add: '[aria-label="New checklist item"]' }); onChange((current) => current.filter((x) => x.id !== item.id)); }}>×</button>
    </li>
  );
}

export function ChecklistEditor({ items, onChange, disabled }: Props) {
  const [draft, setDraft, sendDraft] = useUnsentHere("checklist item", "");
  const goOn = useGoOn();
  const add = () => {
    if (disabled || !draft.trim()) return;
    sendDraft((text) => {
      const item: ChecklistItem = { id: newId("ck"), text: text.trim(), done: false };
      return onChange((current) => [...current, item]);
    });
  };
  return (
    <div className="field">
      <span className="field-label">Prep checklist</span>
      {items.length ? (
        <ul className="checklist">
          {items.map((it, i) => <Item key={it.id} item={it} place={i + 1} goOn={goOn} onChange={onChange} disabled={disabled} />)}
        </ul>
      ) : null}
      <div className="row">
        <input aria-label="New checklist item" value={draft} {...lockedBox(!!disabled, draft)} placeholder={disabled ? undefined : "Re-read the job description, review system design basics…"}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); add(); } }} />
        <button type="button" className="btn" onClick={add} disabled={disabled}>Add item</button>
      </div>
    </div>
  );
}
