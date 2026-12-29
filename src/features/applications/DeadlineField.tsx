import { completeDeadline, formatForHome, makeDeadline, toLocalInputValue, usableZone } from "../../domain/dates";
import type { Deadline } from "../../domain/types";
import { Note } from "../../ui/fields";
import { useDateDraft } from "../../ui/useDateDraft";
import type { CommitOutcome } from "../../ui/useDraft";
import { inUsedZone, otherZone, zoneOf, ZoneSelect } from "../../ui/ZoneSelect";

interface Props {
  value: Deadline | undefined;
  homeTz: string;
  onCommit: (deadline: Deadline | undefined) => CommitOutcome;
  disabled?: boolean;
}

/** Date or date-time input plus a source timezone; stores UTC with the zone (spec §4 Timezones). */
export function DeadlineField({ value: asStored, homeTz, onCommit, disabled }: Props) {
  // An import can leave out the time. To the draft, that is the deadline which the tracker writes for that day.
  const value = asStored && completeDeadline(asStored, homeTz);
  const storedIn = (dateOnly: boolean) => (value ? toLocalInputValue(value.at, usableZone(value.tz, homeTz), dateOnly) : "");
  // It can also leave out whether it is a day alone. A time in it then counts, as it does in the lists.
  const storedDateOnly = value?.dateOnly ?? !storedIn(false);
  const storedDate = storedIn(storedDateOnly);
  /** No zone until there is a date or the person picks one: the field then follows the home zone. */
  const storedTz = asStored ? zoneOf(asStored.tz, homeTz) : "";
  const { draft, current, change, finish, clear, dateBox, dropDown, hint } = useDateDraft({
    label: "Deadline",
    stored: { date: storedDate, tz: storedTz, dateOnly: storedDateOnly },
    sameRest: (a, b) => a.tz === b.tz && a.dateOnly === b.dateOnly,
    otherZone: ({ tz }) => otherZone(tz, storedTz, homeTz),
    tidy: (draft) => inUsedZone(draft, storedDate, homeTz),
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
        <ZoneSelect aria-label="Deadline timezone" value={draft.tz} stored={storedTz} homeTz={homeTz} disabled={disabled} {...dropDown((tz) => ({ tz }))} />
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
