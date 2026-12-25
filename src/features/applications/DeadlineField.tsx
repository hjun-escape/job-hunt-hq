import { formatForHome, makeDeadline, toLocalInputValue, usableZone } from "../../domain/dates";
import type { Deadline } from "../../domain/types";
import { Note } from "../../ui/fields";
import { useDateDraft } from "../../ui/useDateDraft";
import type { CommitOutcome } from "../../ui/useDraft";
import { ZoneSelect } from "../../ui/ZoneSelect";

interface Props {
  value: Deadline | undefined;
  homeTz: string;
  onCommit: (deadline: Deadline | undefined) => CommitOutcome;
  disabled?: boolean;
}

/** Date or date-time input plus a source timezone; stores UTC with the zone (spec §4 Timezones). */
export function DeadlineField({ value, homeTz, onCommit, disabled }: Props) {
  const zone = value ? usableZone(value.tz, homeTz) : "";
  const storedDateOnly = value?.dateOnly ?? true;
  const { draft, current, change, finish, clear, dateBox, hint } = useDateDraft({
    label: "Deadline",
    // No zone until there is a date or the person picks one: the field then follows the home zone.
    stored: { date: value ? toLocalInputValue(value.at, zone, storedDateOnly) : "", tz: zone, dateOnly: storedDateOnly },
    sameRest: (a, b) => a.tz === b.tz && a.dateOnly === b.dateOnly,
    save: ({ date, tz, dateOnly }) => onCommit(date ? makeDeadline(date, usableZone(tz, homeTz), dateOnly) : undefined),
  });
  const setDateOnly = (dateOnly: boolean) => {
    // This makes the box one of another kind, and the browser then drops an unfinished date. So that
    // has to be finished first, as the hint under the box says.
    if (!finish()) return;
    const { date } = current();
    change({ dateOnly, date: dateOnly ? date.slice(0, 10) : date && `${date}T23:59` });
  };

  const shown = value ? formatForHome(value, homeTz) : null;
  return (
    <div className="field">
      <span className="field-label">Deadline</span>
      <div className="row zoned-row">
        <input aria-label={draft.dateOnly ? "Deadline date" : "Deadline date and time"} disabled={disabled} {...dateBox(!draft.dateOnly)} />
        <ZoneSelect aria-label="Deadline timezone" value={usableZone(draft.tz, homeTz)} disabled={disabled} onChange={(e) => change({ tz: e.target.value })} />
        <label className="row">
          <input type="checkbox" checked={draft.dateOnly} disabled={disabled} onChange={(e) => setDateOnly(e.target.checked)} />
          Date only
        </label>
        {/* Always there, so that nothing in the row moves when a date is saved in the middle of a click. */}
        <button type="button" className="btn ghost" style={{ visibility: value ? "visible" : "hidden" }} disabled={disabled} onClick={() => clear({ date: "", tz: "", dateOnly: true }, onCommit(undefined))}>Clear</button>
      </div>
      <span className="field-hint">{shown && `${shown.home}${shown.source ? ` · source ${shown.source}` : ""}`}</span>
      <Note text={hint} />
    </div>
  );
}
