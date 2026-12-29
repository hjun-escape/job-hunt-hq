import type { ReactNode } from "react";
import type { DayFact } from "../../domain/forget";

/** Goes to a list of the page. An address with a `#name` would open another page. */
function jumpTo(heading: string) {
  const el = document.getElementById(heading);
  el?.scrollIntoView?.({ block: "start" });
  el?.focus({ preventScroll: true });
}

/** The address of what does not stand on this page. */
function addressOf(to: Exclude<DayFact["to"], string>): string {
  if ("page" in to) return `#/${to.page}`;
  return "interviewId" in to ? `#/interviews/${to.interviewId}` : `#/applications/${to.applicationId}`;
}

function Fact({ to, children }: { to: DayFact["to"]; children: ReactNode }) {
  // On a wide window the list of people stands beside this one, without a fact about it. The focus goes there then.
  if (typeof to === "string") return <button type="button" className="d-fact" data-jump={to === "people" ? to : undefined} onClick={() => jumpTo(to)}>{children}</button>;
  return <a className="d-fact" href={addressOf(to)}>{children}</a>;
}

/** What could change the day, one sentence each. `people`: how many wait to be contacted, and who comes first. Null where that
 * list stands beside this one, and for somebody who does not see it. */
export function Facts({ list, people }: { list: DayFact[]; people: { n: number; first: string } | null }) {
  const all: DayFact[] = people ? [...list, { key: "people", label: "People", strong: `${people.n}`, rest: ` to contact, ${people.first} first.`, warn: false, to: "people" }] : list;
  if (all.length === 0) return null;
  return (
    <ul className="d-facts" role="list" aria-label="What could change the day">
      {all.map((fact) => (
        <li key={fact.key} data-fact={fact.key}>
          <Fact to={fact.to}>
            <span className={fact.warn ? "d-label d-clash" : "d-label"}>{fact.label}</span>{" "}
            <span className="d-said"><b>{fact.strong}</b>{fact.rest}</span>
          </Fact>
        </li>
      ))}
    </ul>
  );
}
