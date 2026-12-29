import { Fragment } from "react";
import { interviewWindow, type Upcoming } from "../../domain/upcoming";
import { rowItems, Section } from "./lists";
import { Prep, RowLink } from "./Row";
import { interviewRow, withoutTime, type RowData } from "./rows";
import type { Hold } from "./useHold";

/** An interview as it is by now. */
export interface Listed extends Upcoming {
  /** What its row says in place of a time that does not hold any more. */
  instead?: string;
}

/** An interview where the space is narrow, in two lines: both clocks stand in one column, one above the other. Only the tip of
 * its link says the role. What stands in place of the time is where the prep was, which has room for it. */
function ShortRow({ interview, hold }: { interview: Listed; hold: Hold<RowData> }) {
  const { instead, round } = interview, { there, clash, night } = instead ? { there: null, clash: "", night: "" } : interview;
  const row = interviewRow(interview, false), { key, company, role, when, side } = row;
  return (
    <li className="d-iv" data-row={key} data-list="interviews">
      <span className="d-when">{instead ? null : when}</span>
      <span><RowLink row={row} text={company} tip={[company, role]} hold={hold} /></span>
      {instead ? <Prep text={instead} strong={false} /> : side && <Prep {...side} />}
      {there ? <span className="d-clock">{there.time}</span> : null}
      <span className="d-sub">
        {there ? `${there.day} in ${there.place}, `.trimStart() : null}{round}
        {clash ? <><br /><span className="d-clash">{clash}</span></> : null}
        {night ? <><br />{night}</> : null}
      </span>
    </li>
  );
}

/** The next interviews. `byNow`: how one of them is by now, where they stand as they were at a press.
 * `compact`: in the short form, where the list is narrow. `empty`: the sentence where there is none. */
export function Interviews({ all, byNow, compact, empty, hold }: { all: Upcoming[]; byNow: (interview: Upcoming) => Listed; compact: boolean; empty: string; hold: Hold<RowData> }) {
  const { shown, more, lastDay } = interviewWindow(all);
  const listed = shown.map((interview) => byNow(interview)), on = listed.filter(({ instead }) => !instead).sort((a, b) => a.start - b.start);
  return (
    <Section title="Interviews" jump="interviews" count={on.length > 0 ? `${on.length}` : undefined} aside={interviewWindow(on).heading}>
      {shown.length === 0 ? <li className="d-empty">{empty}</li> : null}
      {compact ? listed.map((one, n) => (
        <Fragment key={one.id}>
          {n > 0 && one.day === listed[n - 1].day ? null : <li className="d-day">{one.dayLabel}</li>}
          <ShortRow interview={one} hold={hold} />
        </Fragment>
      )) : rowItems({ list: "interviews", rows: listed.map((one) => (one.instead ? withoutTime(interviewRow(one, false), one.instead) : interviewRow(one, false))), hold })}
      {more > 0 ? <li className="d-more-row"><a className="d-more" href="#/interviews">{more} more after {lastDay}</a></li> : null}
    </Section>
  );
}
