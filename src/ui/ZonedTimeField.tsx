import { formatForHome, isYearUnfinished, LAST_DAY, makeZoned, toLocalInputValue, usableZone } from "../domain/dates";
import type { ZonedInstant } from "../domain/types";
import { NOT_SAVED, UNFINISHED, useDraft, type CommitOutcome } from "./useDraft";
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
  const zone = usableZone(value?.tz, homeTz);
  const { draft, unsaved, edit, commit, finish, replace } = useDraft({
    label,
    stored: { time: value ? toLocalInputValue(value.at, zone, false) : "", tz: zone },
    same: (a, b) => a.time === b.time && a.tz === b.tz,
    // A half-typed time counts as none, and no zone is stored without a time: leave the chosen one.
    afterSave: (stored, sent) => (stored.time ? stored : { ...sent, time: "" }),
    save: ({ time, tz }, previous) => {
      if (!time) return previous.time ? onCommit(undefined) : UNFINISHED;
      if (isYearUnfinished(time)) return UNFINISHED;
      let zoned: ZonedInstant;
      try {
        zoned = makeZoned(time, tz);
      } catch {
        return UNFINISHED; // partial input while typing
      }
      return onCommit(zoned);
    },
  });
  const change = (part: Partial<typeof draft>) => { edit({ ...draft, ...part }); commit(); };
  const shown = value ? formatForHome(value, homeTz) : null;
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="row zoned-row">
        <input aria-label={`${label} date and time`} type="datetime-local" max={`${LAST_DAY}T23:59`} value={draft.time} disabled={disabled}
          onChange={(e) => change({ time: e.target.value })} onBlur={finish} onKeyDown={(e) => { if (e.key === "Enter") finish(); }} />
        <ZoneSelect aria-label={`${label} timezone`} value={draft.tz} disabled={disabled} onChange={(e) => change({ tz: e.target.value })} />
        {value ? <button type="button" className="btn ghost" disabled={disabled} onClick={() => replace({ time: "", tz: usableZone(homeTz) }, onCommit(undefined))}>Clear</button> : null}
      </div>
      {unsaved ? <span className="field-hint">{NOT_SAVED}</span> : null}
      {shown ? <span className="field-hint">{shown.home}{shown.source ? ` · ${shown.source} there` : ""}</span> : null}
    </div>
  );
}
