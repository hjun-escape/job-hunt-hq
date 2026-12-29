import { dayLabel, placeOf, timeOf, todayIso, usableZone } from "../../domain/dates";
import { useSettings } from "../../store/context";
import { useNow } from "../../ui/useNow";

/** The title of the dashboard, which stands in the top bar: the day and the time at home. */
export function TodayTitle() {
  const zone = usableZone(useSettings().homeTz);
  const now = useNow();
  const today = todayIso(zone, now);
  return (
    <div className="title">
      <h1>Today</h1>
      <span className="muted">{dayLabel(today, today)}, {timeOf(now.toISO() as string, zone)} in {placeOf(zone)}</span>
    </div>
  );
}
