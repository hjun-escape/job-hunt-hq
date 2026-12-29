import { useState, type ComponentProps } from "react";
import { COUNTRY_CURRENCY, profileSectionText, SELF_ID_FIELDS, type ProfileSection } from "../../domain/profile";
import { noteBeside } from "../../domain/stage";
import type { Profile, SalaryExpectation } from "../../domain/types";
import { useApp, useProfile, useSettings } from "../../store/context";
import { copyText } from "../../ui/copyText";
import { DateField, NumberField, TextArea, TextField } from "../../ui/fields";
import { RowsEditor } from "../../ui/RowsEditor";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { useSaver } from "../../ui/useSaver";
import { WorkAuthSection } from "./WorkAuthSection";

type Education = Profile["education"][number];
type Employment = Profile["employment"][number];

/** The box of a note that an import wrote in place of a part. It is there once there is a note, and stays when that is emptied. */
function NoteBox(props: ComponentProps<typeof TextArea>) {
  const [noted, setNoted] = useState(false);
  if (props.value && !noted) setNoted(true);
  return noted ? <TextArea rows={2} {...props} /> : null;
}

export function ProfilePage() {
  const { repo } = useApp();
  const profile = useProfile();
  const settings = useSettings();
  const { status, run } = useSaver();
  const toast = useToast();
  const [copied, setCopied] = useState<ProfileSection | null>(null);
  const ro = repo.readOnly;

  type ProfilePatch = Partial<Profile> | ((current: Profile) => Partial<Profile>);
  const save = (p: ProfilePatch) => run(() => repo.modifyProfile((cur) => (typeof p === "function" ? p(cur) : p)));

  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  const copySection = async (section: ProfileSection) => {
    if (await copyText(profileSectionText(profile, section))) { setCopied(section); setTimeout(() => setCopied(null), 1500); } else toast.show("Could not copy.", "error");
  };
  // No component: one that is made here would be another one with each drawing, and its button would lose the focus.
  const copyButton = (section: ProfileSection, label: string) => (
    <span className="row"><button type="button" className="btn" onClick={() => void copySection(section)}>{label}</button>{copied === section ? <span className="muted">Copied</span> : null}</span>
  );
  const countries = settings.pickLists.countries;
  /** Without a currency of its own, a country has its usual one, which is stored with the next change. */
  const salaryIn = ({ salaryExpectations }: Profile, countryId: string): SalaryExpectation => {
    const held = salaryExpectations[countryId];
    return { ...held, currency: held?.currency || (COUNTRY_CURRENCY[countryId] ?? settings.displayCurrency) };
  };
  const salary = (countryId: string) => salaryIn(profile, countryId);
  const setSalary = (countryId: string, p: Partial<SalaryExpectation>) =>
    save((cur) => ({ salaryExpectations: { ...cur.salaryExpectations, [countryId]: { ...salaryIn(cur, countryId), ...p } } }));
  /** The note beside the countries, where an import wrote a text in place of all of them. */
  const setNoteBeside = (part: "salaryExpectations" | "workAuth", v: string) => save((cur) => ({ [part]: { ...cur[part], note: opt(v) } }));

  return (
    <section>
      <div className="row" style={{ justifyContent: "space-between" }}><h1>Profile</h1><SaveIndicator status={status} /></div>
      <p className="muted">Your form-fill sheet: copy sections straight into applications. Never store passport, SIN, SSN or 주민번호 here — only where they live.</p>

      <div className="section">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Identity</h2>{copyButton("identity", "Copy identity")}</div>
        <div className="grid-2">
          <TextField label="Full name" value={profile.name} onCommit={(v) => save({ name: v.trim() })} disabled={ro} />
          <TextField label="Email address" type="email" value={profile.email} onCommit={(v) => save({ email: v.trim() })} disabled={ro} />
        </div>
        <RowsEditor label="Phone numbers" rows={profile.phones} columns={[{ key: "label", label: "Label", placeholder: "CA / KR" }, { key: "value", label: "Number" }]} blank={() => ({ label: "", value: "" })} onChange={(fn) => save((cur) => ({ phones: fn(cur.phones) }))} disabled={ro} addLabel="Add phone" />
        <RowsEditor label="Addresses" rows={profile.addresses} columns={[{ key: "countryId", label: "Country", type: "select", options: countries }, { key: "lines", label: "Address", placeholder: "Street, city, postal code" }]} blank={() => ({ countryId: countries[0]?.id ?? "CA", lines: "" })} onChange={(fn) => save((cur) => ({ addresses: fn(cur.addresses) }))} disabled={ro} addLabel="Add address" />
      </div>

      <div className="section">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Links</h2>{copyButton("links", "Copy links")}</div>
        <RowsEditor label="Links" rows={profile.links} columns={[{ key: "label", label: "Label", placeholder: "GitHub, LinkedIn, portfolio" }, { key: "url", label: "URL" }]} blank={() => ({ label: "", url: "" })} onChange={(fn) => save((cur) => ({ links: fn(cur.links) }))} disabled={ro} addLabel="Add link" />
      </div>

      <div className="section">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Education</h2>{copyButton("education", "Copy education")}</div>
        <RowsEditor<Education> label="Education" rows={profile.education}
          columns={[{ key: "school", label: "School" }, { key: "degree", label: "Degree" }, { key: "field", label: "Field" }, { key: "start", label: "Start", placeholder: "2019-09" }, { key: "end", label: "End", placeholder: "2023-05" }, { key: "gpa", label: "GPA" }, { key: "notes", label: "Notes" }]}
          blank={() => ({ school: "", degree: "", field: "", start: "", end: "" })} onChange={(fn) => save((cur) => ({ education: fn(cur.education) }))} disabled={ro} addLabel="Add education" />
      </div>

      <div className="section">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Employment</h2>{copyButton("employment", "Copy employment")}</div>
        <RowsEditor<Employment> label="Employment" rows={profile.employment}
          columns={[{ key: "company", label: "Company" }, { key: "title", label: "Title" }, { key: "start", label: "Start", placeholder: "2023-06" }, { key: "end", label: "End", placeholder: "blank = present" }, { key: "location", label: "Location" }, { key: "summary", label: "Summary" }]}
          blank={() => ({ company: "", title: "", start: "", summary: "" })} onChange={(fn) => save((cur) => ({ employment: fn(cur.employment) }))} disabled={ro} addLabel="Add employment" />
      </div>

      <div className="section">
        <h2>Salary expectations</h2>
        <NoteBox label="Salary expectations note" value={noteBeside(profile.salaryExpectations)} onCommit={(v) => setNoteBeside("salaryExpectations", v)} disabled={ro} />
        {countries.map((c) => (
          <div key={c.id} className="grid-3">
            <NumberField label={`${c.label} salary min`} draftName={`${c.id} salary min`} value={salary(c.id).min ?? null} onCommit={(v) => setSalary(c.id, { min: v ?? undefined })} disabled={ro} />
            <NumberField label={`${c.label} salary max`} draftName={`${c.id} salary max`} value={salary(c.id).max ?? null} onCommit={(v) => setSalary(c.id, { max: v ?? undefined })} disabled={ro} />
            <TextField label={`${c.label} salary currency`} draftName={`${c.id} salary currency`} value={salary(c.id).currency} onCommit={(v) => setSalary(c.id, { currency: v.trim().toUpperCase() || salary(c.id).currency })} disabled={ro} />
            <NoteBox label={`${c.label} salary note`} draftName={`${c.id} salary note`} value={salary(c.id).note ?? ""} onCommit={(v) => setSalary(c.id, { note: opt(v) })} disabled={ro} />
          </div>
        ))}
      </div>

      <div className="section">
        <h2>Availability</h2>
        <div className="grid-2">
          <TextField label="Notice period" value={profile.noticePeriod ?? ""} onCommit={(v) => save({ noticePeriod: opt(v) })} placeholder="2 weeks, 1 month…" disabled={ro} />
          <DateField label="Earliest start date" value={profile.earliestStart ?? ""} onCommit={(v) => save({ earliestStart: opt(v) })} disabled={ro} />
        </div>
      </div>

      <h2>Work authorization</h2>
      <NoteBox label="Work authorization note" value={noteBeside(profile.workAuth)} onCommit={(v) => setNoteBeside("workAuth", v)} disabled={ro} />
      {countries.map((c) => <WorkAuthSection key={c.id} countryId={c.id} countryLabel={c.label} save={save} />)}

      <div className="section">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Voluntary self-identification</h2>{copyButton("selfId", "Copy self-identification")}</div>
        <p className="muted">Your answers to the voluntary questions on application forms, worded the way you would pick them. Leave a field blank to answer it yourself each time.</p>
        <NoteBox label="Self-identification note" value={profile.selfId?.note ?? ""} onCommit={(v) => save((cur) => ({ selfId: { ...cur.selfId, note: opt(v) } }))} disabled={ro} />
        <div className="grid-2">
          {SELF_ID_FIELDS.map((f) => (
            <TextField key={f.key} label={f.label} value={profile.selfId?.[f.key] ?? ""} onCommit={(v) => save((cur) => ({ selfId: { ...cur.selfId, [f.key]: opt(v) } }))} disabled={ro} />
          ))}
        </div>
      </div>

      <div className="section">
        <h2>Sensitive documents</h2>
        <TextArea label="Where sensitive documents live" rows={3} value={profile.sensitiveNote} onCommit={(v) => save({ sensitiveNote: v })} placeholder="e.g. Passport scan in 1Password › Documents. Never the numbers themselves." disabled={ro} />
      </div>
    </section>
  );
}
