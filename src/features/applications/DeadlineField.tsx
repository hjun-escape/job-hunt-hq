import { formatForHome, isYearUnfinished, LAST_DAY, makeDeadline, toLocalInputValue } from "../../domain/dates";
import type { Deadline } from "../../domain/types";
import { allTimeZones } from "../../ui/timeZones";
import { NOT_SAVED, UNFINISHED, useDraft, type CommitOutcome } from "../../ui/useDraft";

interface Props {
  value: Deadline | undefined;
  homeTz: string;
  onCommit: (deadline: Deadline | undefined) => CommitOutcome;
  disabled?: boolean;
}

/** Date or date-time input plus a source timezone; stores UTC with the zone (spec §4 Timezones). */
export function DeadlineField({ value, homeTz, onCommit, disabled }: Props) {
  const { draft, unsaved, edit, commit, finish, replace } = useDraft({
    label: "Deadline",
    stored: {
      date: value ? toLocalInputValue(value.at, value.tz, value.dateOnly ?? true) : "",
      tz: value?.tz ?? homeTz,
      dateOnly: value?.dateOnly ?? true,
    },
    same: (a, b) => a.date === b.date && a.tz === b.tz && a.dateOnly === b.dateOnly,
    // A half-typed date counts as none, and nothing else is stored without a date: leave the chosen
    // zone and "Date only" as they are.
    afterSave: (stored, sent) => (stored.date ? stored : { ...sent, date: "" }),
    save: ({ date, tz, dateOnly }, previous) => {
      if (!date) return previous.date ? onCommit(undefined) : UNFINISHED;
      if (isYearUnfinished(date)) return UNFINISHED;
      let deadline: Deadline;
      try {
        deadline = makeDeadline(date, tz, dateOnly);
      } catch {
        return UNFINISHED; // partial input while typing
      }
      return onCommit(deadline);
    },
  });
  const change = (part: Partial<typeof draft>) => { edit({ ...draft, ...part }); commit(); };

  const shown = value ? formatForHome(value, homeTz) : null;
  return (
    <div className="field">
      <span className="field-label">Deadline</span>
      <div className="row zoned-row">
        <input aria-label={draft.dateOnly ? "Deadline date" : "Deadline date and time"} type={draft.dateOnly ? "date" : "datetime-local"} max={draft.dateOnly ? LAST_DAY : `${LAST_DAY}T23:59`} value={draft.date} disabled={disabled}
          onChange={(e) => change({ date: e.target.value })} onBlur={finish} onKeyDown={(e) => { if (e.key === "Enter") finish(); }} />
        <select aria-label="Deadline timezone" value={draft.tz} disabled={disabled} onChange={(e) => change({ tz: e.target.value })}>
          {allTimeZones().map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
        <label className="row">
          <input type="checkbox" checked={draft.dateOnly} disabled={disabled} onChange={(e) => {
            const dateOnly = e.target.checked;
            const { date } = draft;
            change({ dateOnly, date: date ? (dateOnly ? date.slice(0, 10) : date.length <= 10 ? `${date}T23:59` : date) : "" });
          }} />
          Date only
        </label>
        {value ? <button type="button" className="btn ghost" disabled={disabled} onClick={() => replace({ date: "", tz: homeTz, dateOnly: true }, onCommit(undefined))}>Clear</button> : null}
      </div>
      {unsaved ? <span className="field-hint">{NOT_SAVED}</span> : null}
      {shown ? <span className="field-hint">{shown.home}{shown.source ? ` · source ${shown.source}` : ""}</span> : null}
    </div>
  );
}
