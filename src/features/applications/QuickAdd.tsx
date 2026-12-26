import { navigate } from "../../app/router";
import { useApp, useAppState, useSettings } from "../../store/context";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/fields";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, openChoice, useUnsent } from "../../ui/useUnsent";

const BLANK = { title: "", company: "", url: "", countryId: "", channelId: "", statusId: "saved" };
/** What is typed into the form. It is kept while the form is closed. */
const useForm = () => useUnsent("new application", BLANK);

/** Opens the form. Where nothing can be changed any more it still does so for as long as there is a text in the form,
 * which could not be read or copied otherwise. */
export function QuickAddButton({ onClick }: { onClick: () => void }) {
  const { repo } = useApp();
  const [{ title, company, url }] = useForm();
  return <button type="button" className="btn primary" onClick={onClick} disabled={repo.readOnly && !(title || company || url)}>New application</button>;
}

export function QuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const pl = settings.pickLists;
  const countries = pl.countries.filter((c) => !c.archived);
  const channels = pl.channels.filter((c) => !c.archived);
  const openStatuses = pl.statuses.filter((s) => s.group === "open" && !s.archived);
  const [kept, setForm] = useForm();
  // Kept like the form, which can come back before its save has landed.
  const [saving, setSaving] = useUnsent("new application saving", false);
  const form = { ...kept, countryId: openChoice(kept.countryId, countries), channelId: openChoice(kept.channelId, channels), statusId: openChoice(kept.statusId, openStatuses) };
  const companies = Object.values(state.companies);
  const canSubmit = !repo.readOnly && openStatuses.length > 0 && form.title.trim() !== "" && form.company.trim() !== "" && !saving;

  const submit = () => {
    if (!canSubmit) return;
    const title = form.title.trim();
    const name = form.company.trim();
    setSaving(true);
    void run(async () => {
      const existing = companies.find((c) => c.name.toLowerCase() === name.toLowerCase());
      const company = existing ?? (await repo.createCompany({ name }));
      const app = await repo.createApplication({
        companyId: company.id, title, countryId: form.countryId, channelId: form.channelId, statusId: form.statusId,
        ...(form.url.trim() ? { url: form.url.trim() } : {}),
      });
      // Not `send`: the form stays filled in until the drawer closes. What was typed meanwhile is kept.
      setForm((now) => (now === kept ? BLANK : now));
      onClose();
      navigate(`/applications/${app.id}`);
    }).then(() => setSaving(false));
  };

  return (
    <Drawer open={open} title="New application" onClose={onClose}
      footer={<><span className="muted">{saving ? "Saving…" : ""}</span><button type="button" className="btn primary" onClick={submit} disabled={!canSubmit}>Create</button></>}>
      {openStatuses.length === 0 ? <p className="banner banner-warn" role="alert">There is no open status to file this under. Unarchive one in Settings › Pick lists first.</p> : null}
      <Field label="Role title" htmlFor="qa-title">
        <input id="qa-title" value={form.title} {...lockedBox(repo.readOnly, form.title)} autoFocus onChange={(e) => setForm((now) => ({ ...now, title: e.target.value }))} onKeyDown={(e) => { if (isEnter(e)) submit(); }} />
      </Field>
      <Field label="Company" htmlFor="qa-company" hint="Pick an existing company or type a new name">
        <input id="qa-company" list="qa-companies" value={form.company} {...lockedBox(repo.readOnly, form.company)} onChange={(e) => setForm((now) => ({ ...now, company: e.target.value }))} />
        <datalist id="qa-companies">{companies.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      </Field>
      <Field label="Posting URL" htmlFor="qa-url">
        <input id="qa-url" type="url" value={form.url} {...lockedBox(repo.readOnly, form.url)} onChange={(e) => setForm((now) => ({ ...now, url: e.target.value }))} />
      </Field>
      <div className="grid-3">
        <Field label="Country" htmlFor="qa-country">
          <select id="qa-country" value={form.countryId} onChange={(e) => setForm((now) => ({ ...now, countryId: e.target.value }))}>
            {countries.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Channel" htmlFor="qa-channel">
          <select id="qa-channel" value={form.channelId} onChange={(e) => setForm((now) => ({ ...now, channelId: e.target.value }))}>
            {channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Status" htmlFor="qa-status">
          <select id="qa-status" value={form.statusId} onChange={(e) => setForm((now) => ({ ...now, statusId: e.target.value }))}>
            {openStatuses.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
      </div>
    </Drawer>
  );
}
