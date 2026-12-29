import { useState } from "react";
import { contactLinks, isContactReferenced } from "../../domain/contacts";
import { rawDate } from "../../domain/dates";
import { appLabelOf, COMPANY_NOT_LOADED, isOnItsWay, missingRecord, notAllHere, recordAt, withOnItsWay } from "../../domain/notLoaded";
import { isRow } from "../../domain/profile";
import { nameOf, noteInPlace, tagsOf, textOf } from "../../domain/stage";
import type { Contact, ReferralStatus } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { asFarAsKnown, maySayNone } from "../../store/store";
import { useConfirm } from "../../ui/Confirm";
import { Drawer } from "../../ui/Drawer";
import { DateField, Field, NumberField, SelectField, TextArea, TextField, UrlField } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { namingChoice } from "../../ui/useChosen";
import { useGoOn } from "../../ui/useGoOn";
import { useSaver } from "../../ui/useSaver";
import { REFERRAL_STATUSES } from "./referral";

const REFERRAL = REFERRAL_STATUSES.map(({ id, label }) => ({ id, label }));

type Part = "reference" | "referral";
/** What a contact holds of a part. A text that an import wrote in its place is its note, and stays that when it changes. */
function partOf<P extends Part>(contact: Contact, part: P): Partial<NonNullable<Contact[P]>> {
  const held = contact[part], note = noteInPlace(held);
  return isRow(held) ? held : note ? { note } as Partial<NonNullable<Contact[P]>> : {};
}

export function ContactEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run, erase } = useSaver();
  const goOn = useGoOn();
  const confirm = useConfirm();
  const [useFor, setUseFor] = useState("");
  /** The parts that have a note, or had one since the drawer opened: its box stays when it is emptied. */
  const [noted, setNoted] = useState<Part[]>([]);
  const contact = recordAt(state.contacts, id);
  if (!contact) {
    const { title, why } = missingRecord(state, "contacts", id);
    return <Drawer open title={title} onClose={onClose}><p className="muted">{why}</p></Drawer>;
  }

  const apps = Object.values(state.applications);
  const interviews = Object.values(state.interviews);
  const links = contactLinks(id, apps, interviews);
  const referenced = isContactReferenced(id, apps, interviews);
  /** Until then, nobody can say that no application or no round names this contact. */
  const knowsApps = maySayNone(state, "applications"), knowsRounds = maySayNone(state, "interviews"), known = knowsApps && knowsRounds;
  const ro = repo.readOnly;
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  const patch = (p: Partial<Contact>) => run(() => repo.update("contacts", id, p));
  const modify = (fn: (c: Contact) => Partial<Contact>) => run(() => repo.modify("contacts", id, fn));
  // An import can leave the list of a reference out.
  const refOf = (c: Contact) => {
    const held = partOf(c, "reference");
    return { ...held, usedInApplicationIds: tagsOf(held.usedInApplicationIds) };
  };
  const referralOf = (c: Contact): NonNullable<Contact["referral"]> => ({ status: "not_asked", ...partOf(c, "referral") });
  type Reference = ReturnType<typeof refOf>;
  const setReference = (change: (held: Reference) => Partial<Reference>) => modify((c) => {
    const held = refOf(c);
    return { reference: { ...held, ...change(held) } };
  });
  const setReferral = (p: Partial<Contact["referral"]>) => modify((c) => ({ referral: { ...referralOf(c), ...p } }));
  const companies = withOnItsWay(Object.values(state.companies).map((c) => ({ id: c.id, label: nameOf(c) })), state, "companies", contact.companyId, COMPANY_NOT_LOADED);
  const appLabel = (appId: string) => appLabelOf(state, appId);
  const isReference = contact.relationshipId === "reference";
  const isReferrer = contact.relationshipId === "referrer";
  const reference = refOf(contact), referral = referralOf(contact);
  const newlyNoted = (["reference", "referral"] as const).filter((part) => !noted.includes(part) && textOf({ reference, referral }[part].note));
  if (newlyNoted.length) setNoted([...noted, ...newlyNoted]);
  const remove = async () => {
    if (!known || referenced) return;
    const ok = await confirm({ title: `Delete ${nameOf(contact)}?`, message: "This cannot be undone.", confirmLabel: "Delete" });
    if (ok && (await erase(() => repo.remove("contacts", id)))) onClose();
  };

  return (
    <Drawer open title={nameOf(contact)} onClose={onClose}
      footer={<><SaveIndicator status={status} /><button type="button" className="btn danger" disabled={!known || referenced || ro} title={!known && !ro ? notAllHere(state) : referenced ? "Unlink this contact from applications and interviews first" : undefined} onClick={() => void remove()}>Delete contact</button></>}>
      <div className="grid-2">
        <TextField label="Name" value={contact.name} onCommit={(v) => (v.trim() ? patch({ name: v.trim() }) : false)} disabled={ro} />
        <SelectField label="Relationship" value={contact.relationshipId} options={settings.pickLists.contactRelationships} onChange={(v) => (v ? patch({ relationshipId: v }) : false)} allowEmpty={false} disabled={ro} />
        <SelectField label="Company" value={contact.companyId ?? ""} options={companies} onChange={(v) => patch({ companyId: opt(v) })} disabled={ro} />
        <TextField label="Title" value={contact.title ?? ""} onCommit={(v) => patch({ title: opt(v) })} disabled={ro} />
        <TextField label="Email" type="email" value={contact.email ?? ""} onCommit={(v) => patch({ email: opt(v) })} disabled={ro} />
        <TextField label="Phone" value={contact.phone ?? ""} onCommit={(v) => patch({ phone: opt(v) })} disabled={ro} />
        <UrlField label="LinkedIn" value={contact.linkedin ?? ""} onCommit={(v) => patch({ linkedin: opt(v) })} disabled={ro} />
        <DateField label="Last contacted" value={contact.lastContactedAt ?? ""} onCommit={(v) => patch({ lastContactedAt: opt(v) })} disabled={ro} />
        <NumberField label="Follow up every (days)" value={contact.followUpEveryDays ?? null} min={1} onCommit={(v) => patch({ followUpEveryDays: v ?? undefined })} disabled={ro} />
      </div>

      {isReferrer ? (
        <div className="section">
          <h3>Referral</h3>
          <div className="grid-3">
            <SelectField label="Referral status" value={referral.status} options={REFERRAL} onChange={(v) => (v ? setReferral({ status: v as ReferralStatus }) : false)} allowEmpty={false} disabled={ro} />
            <DateField label="Asked on" value={referral.askedAt ?? ""} onCommit={(v) => setReferral({ askedAt: opt(v) })} disabled={ro} />
            <DateField label="Submitted on" value={referral.submittedAt ?? ""} onCommit={(v) => setReferral({ submittedAt: opt(v) })} disabled={ro} />
          </div>
          {noted.includes("referral") ? <TextField label="Referral note" value={rawDate(referral.note)} onCommit={(v) => setReferral({ note: opt(v) })} disabled={ro} /> : null}
        </div>
      ) : null}

      {isReference ? (
        <div className="section">
          <h3>Reference</h3>
          <div className="grid-2">
            <DateField label="Consent given on" value={reference.consentAt ?? ""} onCommit={(v) => setReference(() => ({ consentAt: opt(v) }))} disabled={ro} />
            <DateField label="Last told to expect a call" value={reference.lastNotifiedAt ?? ""} onCommit={(v) => setReference(() => ({ lastNotifiedAt: opt(v) }))} disabled={ro} />
          </div>
          {noted.includes("reference") ? <TextField label="Reference note" value={rawDate(reference.note)} onCommit={(v) => setReference(() => ({ note: opt(v) }))} disabled={ro} /> : null}
          <h4>Used for</h4>
          {/* While a job can still come, its use cannot be taken out: nobody sees yet which job that is. */}
          {reference.usedInApplicationIds.length === 0 ? <p className="muted">Not used yet.</p> : (
            <ul>{reference.usedInApplicationIds.map((appId) => (
              <li key={appId}><a href={`#/applications/${appId}`}>{appLabel(appId)}</a>{" "}
                <button type="button" className="btn ghost" aria-label={`Remove use for ${appLabel(appId)}`} disabled={ro || isOnItsWay(state, "applications", appId)} onClick={(e) => { goOn(e, { entry: "li", add: "#ref-use-for" }); void setReference((held) => ({ usedInApplicationIds: held.usedInApplicationIds.filter((x) => x !== appId) })); }}>×</button></li>
            ))}</ul>
          )}
          <div className="row">
            <Field label="Used for application" htmlFor="ref-use-for">
              <select id="ref-use-for" value={useFor} onChange={(e) => setUseFor(e.target.value)} disabled={ro}>
                <option value="">Choose an application</option>
                {apps.filter((a) => !reference.usedInApplicationIds.includes(a.id)).map((a) => <option key={a.id} value={a.id}>{appLabel(a.id)}</option>)}
              </select>
            </Field>
            <button type="button" className="btn" disabled={!useFor || ro} onClick={() => { void namingChoice(`The use for ${appLabel(useFor)}`, () => setReference((held) => ({ usedInApplicationIds: [...held.usedInApplicationIds, useFor] }))); setUseFor(""); }}>Record use</button>
          </div>
        </div>
      ) : null}

      <TextArea label="Notes" rows={6} value={contact.notes} onCommit={(v) => patch({ notes: v })} disabled={ro} />

      <h3>Linked applications</h3>
      {links.asReferrer.length + links.asRecruiter.length === 0 ? <p className="muted">{knowsApps ? "Not linked to any application yet. Pick this contact as referrer or recruiter on an application." : notAllHere(state)}</p> : (
        <ul>
          {links.asReferrer.map((a) => <li key={`r-${a.id}`}><a href={`#/applications/${a.id}`}>{appLabel(a.id)}</a> <span className="muted">· referrer</span></li>)}
          {links.asRecruiter.map((a) => <li key={`c-${a.id}`}><a href={`#/applications/${a.id}`}>{appLabel(a.id)}</a> <span className="muted">· recruiter</span></li>)}
        </ul>
      )}
      {links.asInterviewer.length ? <p className="muted">{asFarAsKnown(state, `Interviewer on ${links.asInterviewer.length} round(s).`, "interviews")}</p>
        : knowsRounds ? null : <p className="muted">{notAllHere(state, "interviews")}</p>}
    </Drawer>
  );
}
