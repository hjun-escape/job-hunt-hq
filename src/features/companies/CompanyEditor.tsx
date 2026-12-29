import { useState } from "react";
import { CONTACTS_HIDDEN } from "../../domain/hidden";
import { missingRecord, notAllHere, recordAt } from "../../domain/notLoaded";
import { isRow } from "../../domain/profile";
import { nameOf, noteInPlace, tagsOf, textOf, titleOf } from "../../domain/stage";
import { listOf } from "../../domain/status";
import type { Company, LabeledLink, SponsorshipPolicy } from "../../domain/types";
import { yesOrNo } from "../../domain/whole";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone } from "../../store/store";
import { useConfirm } from "../../ui/Confirm";
import { Drawer } from "../../ui/Drawer";
import { DropDown, Field, TagInput, TextArea, TextField, UrlField } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useGoOn } from "../../ui/useGoOn";
import { useSaver } from "../../ui/useSaver";
import { lockedBox, useUnsentHere } from "../../ui/useUnsent";

const POLICIES = [{ id: "unknown", label: "Unknown" }, { id: "yes", label: "Sponsors" }, { id: "no", label: "Does not sponsor" }];

const isSafeUrl = (u: string) => /^https?:\/\//i.test(u);

/** A source as the page shows it, where a text alone is its address. Null for an entry that says nothing. */
function sourceOf(entry: unknown): LabeledLink | null {
  if (!isRow(entry)) return typeof entry === "string" && entry.trim() ? { label: "", url: entry.trim() } : null;
  const { label, url }: Partial<LabeledLink> = entry;
  return { label: textOf(label), url: textOf(url) };
}

/** What a company holds on each country, as it is stored: an import can write a text in place of a policy. One in place of
 * all the countries is the note beside them, and stays that when one of them changes. */
const policiesOf = ({ sponsorship }: Company): Record<string, unknown> => {
  const note = noteInPlace(sponsorship);
  return isRow(sponsorship) ? sponsorship : note ? { note } : {};
};
/** What a company says on sponsorship in all countries. A row in its place is the policy of a country whose id is "note". */
export const sponsorshipNote = (company: Company): string => noteInPlace(policiesOf(company).note);
/** The policy that a word names, also "true" and "No". Any other text stays, for the box to show it. */
const policyNamed = (word: unknown): string => {
  const answer = yesOrNo(word), text = textOf(word);
  return answer === true ? "yes" : answer === false ? "no" : text.toLowerCase() === "unknown" ? "unknown" : text;
};
/** The policy on one country. A word that stands in its place is the policy it names, and any other text the note on it. */
function policyIn(held: unknown): Partial<Record<keyof SponsorshipPolicy, unknown>> {
  if (isRow(held)) return held;
  const policy = policyNamed(held), note = noteInPlace(held);
  return POLICIES.some(({ id }) => id === policy) ? { policy } : { policy: "unknown", ...(note && { note }) };
}

/** What a company says on one country, as the page shows it. Without a word on that it is unknown. */
export function policyOf(company: Company, countryId: string): { policy: string; note: string } {
  const { policy, note } = policyIn(policiesOf(company)[countryId]);
  return { policy: policyNamed(policy) || "unknown", note: textOf(note) };
}

export function CompanyEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run, erase } = useSaver();
  const goOn = useGoOn();
  const confirm = useConfirm();
  const [newSource, setNewSource, sendSource] = useUnsentHere("new source", { label: "", url: "" });
  /** Whether there is a note on all countries, or was one since the drawer opened: its box stays when it is emptied. */
  const [noted, setNoted] = useState(false);
  const company = recordAt(state.companies, id);
  const ro = repo.readOnly;

  if (!company) {
    const { title, why } = missingRecord(state, "companies", id);
    return <Drawer open title={title} onClose={onClose}><p className="muted">{why}</p></Drawer>;
  }

  const noteOnAll = sponsorshipNote(company);
  if (noteOnAll && !noted) setNoted(true);
  const linked = Object.values(state.applications).filter((a) => a.companyId === id);
  // An entry that cannot be shown stays as it is stored.
  const sources = listOf(company.sources).flatMap((entry) => sourceOf(entry) ?? []);
  const contacts = Object.values(state.contacts).filter((c) => c.companyId === id).sort((a, b) => a.name.localeCompare(b.name));
  /** Until then, nobody can say that no application or no contact names this company. */
  const knowsApps = maySayNone(state, "applications"), knowsContacts = maySayNone(state, "contacts"), known = knowsApps && knowsContacts;
  const patch = (p: Partial<Company>) => run(() => repo.update("companies", id, p));
  /** Reads the company at write time, inside its own write chain -- so the sponsorship matrix
   * and the lists never clobber a sibling field that a concurrent write just set. An import can leave out all of them. */
  const modify = (fn: (current: Company) => Partial<Company>) => run(() => repo.modify("companies", id, fn));
  /** Only this country changes. The others stay as they are stored, also where that is a text. */
  const setPolicy = (countryId: string, p: Partial<SponsorshipPolicy>) =>
    modify((cur) => {
      const policies = policiesOf(cur);
      return { sponsorship: { ...policies, [countryId]: { ...policyIn(policies[countryId]), ...p } } as Company["sponsorship"] };
    });
  const setNoteOnAll = (v: string) => modify((cur) => ({ sponsorship: { ...policiesOf(cur), note: v.trim() || undefined } as Company["sponsorship"] }));
  /** Removes the first source that looks like this one, since another write can have moved it. */
  const removeSource = ({ label, url }: LabeledLink) =>
    modify((cur) => {
      const list = listOf(cur.sources), at = list.map(sourceOf).findIndex((s) => s?.label === label && s.url === url);
      return { sources: list.filter((_, i) => i !== at) };
    });
  const remove = async () => {
    if (!known || linked.length || contacts.length) return;
    const ok = await confirm({ title: `Delete ${nameOf(company)}?`, message: "Notes and sponsorship info on this company are removed. This cannot be undone.", confirmLabel: "Delete" });
    if (ok && (await erase(() => repo.remove("companies", id)))) onClose();
  };
  const deleteBlockedBy = [linked.length ? "applications" : null, contacts.length ? "contacts" : null].filter(Boolean).join(" and ");

  return (
    <Drawer
      open
      title={nameOf(company)}
      onClose={onClose}
      footer={
        <>
          <SaveIndicator status={status} />
          <button type="button" className="btn danger" disabled={!known || linked.length > 0 || contacts.length > 0 || repo.readOnly}
            title={ro ? undefined : !known ? notAllHere(state) : deleteBlockedBy ? `Reassign or delete its ${deleteBlockedBy} first` : undefined} onClick={() => void remove()}>
            Delete company
          </button>
        </>
      }
    >
      <div className="grid-2">
        <TextField label="Name" value={company.name} disabled={ro} onCommit={(v) => (v.trim() ? patch({ name: v.trim() }) : false)} />
        <UrlField label="Website" value={company.website ?? ""} disabled={ro} onCommit={(v) => patch({ website: v || undefined })} />
        <TextField label="Industry" value={company.industry ?? ""} disabled={ro} onCommit={(v) => patch({ industry: v || undefined })} />
        <TextField label="Size" value={company.size ?? ""} disabled={ro} onCommit={(v) => patch({ size: v || undefined })} />
        <TextField label="HQ" value={company.hq ?? ""} disabled={ro} onCommit={(v) => patch({ hq: v || undefined })} />
      </div>
      <TagInput label="Office cities" value={tagsOf(company.cities)} disabled={ro} onChange={(fn) => modify((cur) => ({ cities: fn(tagsOf(cur.cities)) }))} />
      <TagInput label="Tech stack" value={tagsOf(company.techStack)} disabled={ro} onChange={(fn) => modify((cur) => ({ techStack: fn(tagsOf(cur.techStack)) }))} />

      <h3>Sponsorship by country</h3>
      {noted ? <TextArea label="Sponsorship note" rows={2} value={noteOnAll} disabled={ro} onCommit={setNoteOnAll} /> : null}
      {settings.pickLists.countries.map((co) => {
        const { policy, note } = policyOf(company, co.id);
        return (
          <div className="grid-2" key={co.id}>
            <Field label={`${co.label} sponsorship`} htmlFor={`sp-${co.id}`}>
              <DropDown id={`sp-${co.id}`} called={`${co.label} sponsorship`} value={policy} options={POLICIES} disabled={ro} onChange={(chosen) => setPolicy(co.id, { policy: chosen as SponsorshipPolicy["policy"] })} />
            </Field>
            <TextField label={`${co.label} note`} draftName={`${co.id} note`} value={note} disabled={ro} onCommit={(v) => setPolicy(co.id, { note: v || undefined })} />
          </div>
        );
      })}

      <TextArea label="Interview process" rows={6} value={company.interviewProcess} disabled={ro} onCommit={(v) => patch({ interviewProcess: v })}
        placeholder="Rounds, formats, what people report on Blind / Glassdoor / 잡플래닛" />

      <h3>Sources</h3>
      {sources.length ? (
        <ul>
          {sources.map((s, i) => (
            <li key={`${s.url}-${i}`}>
              {isSafeUrl(s.url) ? <a href={s.url} target="_blank" rel="noreferrer">{s.label || s.url}</a> : <span>{s.label || s.url}</span>}{" "}
              <button type="button" className="btn ghost" aria-label={`Remove source ${s.label || s.url}`} disabled={ro} onClick={(e) => { goOn(e, { entry: "li", add: '[aria-label="Source label"]' }); void removeSource(s); }}>×</button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="row">
        <input placeholder="Label" aria-label="Source label" value={newSource.label} {...lockedBox(ro, newSource.label)} onChange={(e) => setNewSource((now) => ({ ...now, label: e.target.value }))} />
        <input placeholder="https://" aria-label="Source URL" value={newSource.url} {...lockedBox(ro, newSource.url)} onChange={(e) => setNewSource((now) => ({ ...now, url: e.target.value }))} />
        <button type="button" className="btn" disabled={ro} onClick={() => {
          if (!newSource.url.trim()) return;
          sendSource(({ label, url }) => modify((cur) => ({ sources: [...listOf(cur.sources), { label: label.trim(), url: url.trim() }] })));
        }}>Add source</button>
      </div>

      <TextArea label="Notes" rows={6} value={company.notes} disabled={ro} onCommit={(v) => patch({ notes: v })} />

      <h3>Applications{knowsApps ? ` (${linked.length})` : null}</h3>
      {linked.length === 0 ? <p className="muted">{knowsApps ? "None yet." : notAllHere(state)}</p> : (
        <ul>{linked.map((a) => <li key={a.id}><a href={`#/applications/${a.id}`}>{titleOf(a)}</a></li>)}</ul>
      )}

      <h3>Contacts{state.canEdit && knowsContacts ? ` (${contacts.length})` : null}</h3>
      {!state.canEdit ? <p className="muted">{CONTACTS_HIDDEN}</p> : contacts.length === 0 ? <p className="muted">{knowsContacts ? <>No contacts at this company yet. Add them under <a href="#/contacts">Contacts</a>.</> : notAllHere(state)}</p> : (
        <ul>{contacts.map((c) => <li key={c.id}><a href={`#/contacts/${c.id}`}>{nameOf(c)}</a> <span className="muted">· {settings.pickLists.contactRelationships.find((r) => r.id === c.relationshipId)?.label ?? c.relationshipId}</span></li>)}</ul>
      )}
    </Drawer>
  );
}
