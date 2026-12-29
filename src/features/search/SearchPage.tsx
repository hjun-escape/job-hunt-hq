import type { PageProps } from "../../app/routes";
import { HIDDEN_LISTS } from "../../domain/hidden";
import { noMatchesYet } from "../../domain/notLoaded";
import { searchAll, type SearchHit, type SearchKind } from "../../domain/search";
import type { CollectionName } from "../../domain/types";
import { useAppState } from "../../store/context";
import { asFarAsKnown, maySayNone } from "../../store/store";

/** In the order of the page, each with the list that it is looked for in. */
const GROUPS: { kind: SearchKind; label: string; list: CollectionName }[] = [
  { kind: "company", label: "Companies", list: "companies" }, { kind: "application", label: "Applications", list: "applications" },
  { kind: "contact", label: "Contacts", list: "contacts" }, { kind: "answer", label: "Answers", list: "answers" },
];
const LISTS = GROUPS.map(({ list }) => list);
/** How many of each kind are shown. */
const MOST = 50;

export function SearchPage({ query }: PageProps) {
  const state = useAppState();
  const q = (query.get("q") ?? "").trim();
  const hits = searchAll(state, q);
  const mayBeNone = maySayNone(state, ...LISTS.filter((list) => state.canEdit || !HIDDEN_LISTS.includes(list)));
  const grouped = new Map<SearchKind, SearchHit[]>();
  for (const h of hits) grouped.set(h.kind, [...(grouped.get(h.kind) ?? []), h]);
  return (
    <section>
      <h1>Search results</h1>
      {!q ? <p className="muted">Type in the search box above to find {state.canEdit ? "companies, applications, contacts and answers" : "companies and applications"}.</p>
        : hits.length === 0 && !mayBeNone ? <p className="muted">{noMatchesYet(state)}</p>
        : hits.length === 0 ? <p className="muted">No matches for “{q}”{state.canEdit ? "" : " in companies and applications"}.</p>
        : GROUPS.map(({ kind, label, list }) => {
          const found = grouped.get(kind) ?? [], more = found.length - MOST;
          return found.length === 0 ? null : (
            <section key={kind} className="section search-results" aria-labelledby={`search-${kind}`}>
              <h2 id={`search-${kind}`}>{label}</h2>
              <ul>
                {found.slice(0, MOST).map((h) => (
                  <li key={h.id}><a href={h.href}>{h.title}</a>{h.subtitle ? <span className="muted"> · {h.subtitle}</span> : null}</li>
                ))}
              </ul>
              {more > 0 ? <p className="muted">{asFarAsKnown(state, `And ${more} more.`, list)} Type more to narrow it down.</p> : null}
            </section>
          );
        })}
    </section>
  );
}
