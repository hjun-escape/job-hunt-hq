import { formatForHome, makeZoned, toLocalInputValue, usableZone } from "../domain/dates";
import { dayAloneOf } from "../domain/interviews";
import type { ZonedInstant } from "../domain/types";
import { Note } from "./fields";
import type { CommitOutcome } from "./useDraft";
import { useDateDraft } from "./useDateDraft";
import { useGoOn } from "./useGoOn";
import { inUsedZone, otherZone, zoneOf, ZoneSelect } from "./ZoneSelect";

interface Props {
  label: string;
  value: ZonedInstant | undefined;
  homeTz: string;
  onCommit: (value: ZonedInstant | undefined) => CommitOutcome;
  disabled?: boolean;
}

/** A timed instant with its source zone; stores UTC + zone, shows the home-zone time beside it (spec §4). An import can
 * leave out the time, or mark the round as a day alone. The box is then empty and the line below names the day, which stays
 * until a time is stored or "Clear" is pressed: an empty box alone removes only a time that it showed. */
export function ZonedTimeField({ label, value, homeTz, onCommit, disabled }: Props) {
  /** The day of a round that is a day alone. Another zone keeps it, as a bare date there. */
  const dayAlone = dayAloneOf(value, homeTz);
  const date = value && !dayAlone ? toLocalInputValue(value.at, usableZone(value.tz, homeTz), false) : "";
  /** No zone until there is a time or the person picks one: the field then follows the home zone. */
  const storedTz = value ? zoneOf(value.tz, homeTz) : "";
  const { draft, clear, dateBox, dropDown, hint } = useDateDraft({
    label,
    stored: { date, tz: storedTz, day: dayAlone },
    sameRest: (a, b) => a.tz === b.tz && (a.date !== "" || a.day === b.day),
    otherZone: ({ tz }) => otherZone(tz, storedTz, homeTz),
    hasRest: ({ day }) => day !== "",
    // The day comes back when the box is emptied: the one that is stored by then, and none once a time stands in its place.
    tidy: (draft) => inUsedZone(draft.day === "" || draft.day === dayAlone ? draft : { ...draft, day: dayAlone }, date, homeTz),
    save: ({ date, tz, day }) => {
      const picked = usableZone(tz, homeTz);
      return onCommit(date ? makeZoned(date, picked) : day ? { at: day, tz: picked } : undefined);
    },
  });
  const shown = value ? formatForHome(value, homeTz) : null;
  const goOn = useGoOn();
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="row zoned-row">
        <input aria-label={`${label} date and time`} disabled={disabled} {...dateBox(true)} />
        <ZoneSelect aria-label={`${label} timezone`} value={draft.tz} stored={storedTz} homeTz={homeTz} disabled={disabled} {...dropDown((tz) => ({ tz }))} />
        {/* Always there, so that nothing in the row moves when a date is saved in the middle of a click. */}
        <button type="button" className="btn ghost" style={{ visibility: value ? "visible" : "hidden" }} disabled={disabled} onClick={(e) => { goOn(e, { add: "input" }); clear({ date: "", tz: "", day: "" }, onCommit(undefined)); }}>Clear</button>
      </div>
      <span className="field-hint">{shown && `${shown.home}${dayAlone ? ", no time given" : ""}${shown.source ? ` · ${shown.source} there` : ""}`}</span>
      <Note text={hint} />
    </div>
  );
}
