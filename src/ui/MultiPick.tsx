import { useId } from "react";
import type { PickEntry } from "../domain/types";
import { namingChoice } from "./useChosen";
import type { CommitOutcome } from "./useDraft";

interface Props {
  label: string;
  options: PickEntry[];
  value: string[];
  onChange: (update: (current: string[]) => string[]) => CommitOutcome;
  disabled?: boolean;
  /** Chosen ones that cannot be pressed, because nobody can tell yet what they are. */
  locked?: string[];
  /** What stands there where nothing can be chosen. */
  none?: string;
}

/** Multi-select over a pick list as toggle chips; archived options stay visible only while selected. */
export function MultiPick({ label, options, value, onChange, disabled, locked = [], none = "No options" }: Props) {
  const id = useId();
  const visible = options.filter((o) => !o.archived || value.includes(o.id));
  /** Which way to flip is decided from what the click saw rendered (on vs. off); the flip
   * itself is applied against `current` at write time, so a value already added/removed by a
   * concurrent write is never duplicated or resurrected by this click. */
  const toggle = (optId: string) => {
    const removing = value.includes(optId);
    void namingChoice(`The choice in ${label}`, () => onChange((current) => (removing ? current.filter((v) => v !== optId) : current.includes(optId) ? current : [...current, optId])));
  };
  return (
    <div className="field">
      <span className="field-label" id={id}>{label}</span>
      <div className="row" role="group" aria-labelledby={id}>
        {visible.map((o) => {
          const on = value.includes(o.id);
          return (
            <button key={o.id} type="button" className={on ? "chip chip-blue chip-toggle" : "chip chip-gray chip-toggle"} aria-pressed={on} disabled={disabled || locked.includes(o.id)} onClick={() => toggle(o.id)}>
              {o.label}
            </button>
          );
        })}
        {visible.length === 0 ? <span className="muted">{none}</span> : null}
      </div>
    </div>
  );
}
