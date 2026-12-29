import type { ComponentProps } from "react";
import { isDateUnfinished, rawDate, usableZone } from "../domain/dates";
import { allTimeZones } from "./timeZones";

/** The zone that the draft of a stored time begins with: one that nobody knows as it is stored, and the one in use where it
 * is missing. */
export const zoneOf = (tz: unknown, homeTz: string): string => (rawDate(tz).trim() ? rawDate(tz) : usableZone(homeTz));

/** The zone of a draft, where that is not the stored one, else "". Where one of them has none, the home zone counts, as it shows. */
export const otherZone = (tz: string, storedTz: string, homeTz: string): string => {
  const [now, before] = [tz, storedTz].map((zone) => zone || usableZone(homeTz));
  return now === before ? "" : now;
};

/** A whole date that is typed is saved in the zone in use, so the draft has that zone too: the home zone where none was picked, or
 * else it would differ from the very same date in storage, and the zone in use in place of one that nobody knows. */
export const inUsedZone = <D extends { date: string; tz: string }>(draft: D, storedDate: string, homeTz: string): D =>
  draft.date && !isDateUnfinished(draft.date) && (!draft.tz || draft.date !== storedDate) ? { ...draft, tz: usableZone(draft.tz, homeTz) } : draft;

/** Picks a time zone. A zone that the list lacks, such as PST in an imported record, is offered too: the browser would
 * otherwise show the first of the list as the chosen one. One that nobody knows names the zone that is used in its place,
 * which can then be picked for good. `stored`: where a choice can stand in the box before it is saved. The stored one is offered
 * until then, so that somebody can go back to it.
 *
 * What is chosen is saved without a button, so `onChange` and the rest come from `useDropDown` or, for a draft with a date in it,
 * from `dropDown` of `useDateDraft`. */
export function ZoneSelect({ value, stored = value, homeTz, ...rest }: Omit<ComponentProps<"select">, "value" | "children"> & { value: string; stored?: string; homeTz?: string }) {
  const known = allTimeZones(), entryOf = (zone: string) => { const used = usableZone(zone, homeTz); return { used, shown: zone.trim() ? zone : used }; };
  const now = entryOf(value), entries = stored === value ? [now] : [entryOf(stored), now];
  const missing = [...new Set(entries.map(({ used }) => used))].filter((zone) => !known.includes(zone));
  return (
    <select value={now.shown} {...rest}>
      {entries.map(({ shown, used }) => (shown === used ? null : <option key={shown} value={shown}>{`${shown} (read as ${used})`}</option>))}
      {[...missing, ...known].map((z) => <option key={z} value={z}>{z}</option>)}
    </select>
  );
}
