import { COMPANY_NOT_LOADED, companyLabel, isOnItsWay, type Lists } from "./notLoaded";
import { textOf } from "./stage";

export type SearchKind = "application" | "company" | "contact" | "answer";
export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}
const KIND_ORDER: SearchKind[] = ["company", "application", "contact", "answer"];

/** Spec §5: matches company name, application title (or its company), contact name, answer title. Prefix matches rank first.
 * All of them: a limit for all kinds together would hide each contact and answer behind the jobs that a common word finds.
 * An import can leave a field out, or write something else than text in it. */
export function searchAll(records: Lists<"applications" | "companies" | "contacts" | "answers">, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: { hit: SearchHit; prefix: boolean }[] = [];
  const consider = (hit: SearchHit, ...fields: string[]) => {
    const lower = fields.map((f) => f.toLowerCase());
    if (!lower.some((f) => f.includes(q))) return;
    hits.push({ hit, prefix: lower.some((f) => f.startsWith(q)) });
  };
  for (const c of Object.values(records.companies)) consider({ kind: "company", id: c.id, title: textOf(c.name), subtitle: textOf(c.hq ?? c.industry), href: `#/companies/${c.id}` }, textOf(c.name));
  for (const a of Object.values(records.applications)) {
    const title = textOf(a.title);
    // Found by the name that is stored, and not by what stands in place of one.
    consider({ kind: "application", id: a.id, title: title || "?", subtitle: companyLabel(records, a.companyId), href: `#/applications/${a.id}` }, title, textOf(records.companies[a.companyId]?.name));
  }
  for (const c of Object.values(records.contacts)) {
    const company = isOnItsWay(records, "companies", c.companyId) ? COMPANY_NOT_LOADED : textOf(records.companies[c.companyId ?? ""]?.name);
    consider({ kind: "contact", id: c.id, title: textOf(c.name), subtitle: company || textOf(c.title), href: `#/contacts/${c.id}` }, textOf(c.name));
  }
  for (const a of Object.values(records.answers)) consider({ kind: "answer", id: a.id, title: textOf(a.title), subtitle: textOf(a.question), href: `#/answers/${a.id}` }, textOf(a.title));
  return hits
    .sort((x, y) => Number(y.prefix) - Number(x.prefix) || KIND_ORDER.indexOf(x.hit.kind) - KIND_ORDER.indexOf(y.hit.kind) || x.hit.title.localeCompare(y.hit.title))
    .map((h) => h.hit);
}
