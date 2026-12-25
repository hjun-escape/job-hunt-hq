import { formatForHome, makeZoned, toLocalInputValue, usableZone } from "../domain/dates";
import type { ZonedInstant } from "../domain/types";
import type { CommitOutcome } from "./useDraft";
import { useDateDraft } from "./useDateDraft";
import { ZoneSelect } from "./ZoneSelect";

interface Props {
  label: string;
  value: ZonedInstant | undefined;
  homeTz: string;
  onCommit: (value: ZonedInstant | undefined) => CommitOutcome;
  disabled?: boolean;
}

/** A timed instant with its source zone; stores UTC + zone, shows the home-zone time beside it (spec §4). */
export function ZonedTimeField({ label, value, homeTz, onCommit, disabled }: Props) {
  const zone = value ? usableZone(value.tz, homeTz) : "";
  const { draft, change, clear, dateBox, hint } = useDateDraft({
    label,
    // No zone until there is a time or the person picks one: the field then follows the home zone.
    stored: { date: value ? toLocalInputValue(value.at, zone, false) : "", tz: zone },
    sameRest: (a, b) => a.tz === b.tz,
    save: ({ date, tz }) => onCommit(date ? makeZoned(date, usableZone(tz, homeTz)) : undefined),
  });
  const shown = value ? formatForHome(value, homeTz) : null;
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="row zoned-row">
        <input aria-label={`${label} date and time`} disabled={disabled} {...dateBox(true)} />
        <ZoneSelect aria-label={`${label} timezone`} value={usableZone(draft.tz, homeTz)} disabled={disabled} onChange={(e) => change({ tz: e.target.value })} />
        {/* Always there, so that nothing in the row moves when a date is saved in the middle of a click. */}
        <button type="button" className="btn ghost" style={{ visibility: value ? "visible" : "hidden" }} disabled={disabled} onClick={() => clear({ date: "", tz: "" }, onCommit(undefined))}>Clear</button>
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
      {shown ? <span className="field-hint">{shown.home}{shown.source ? ` · ${shown.source} there` : ""}</span> : null}
    </div>
  );
}
