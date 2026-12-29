import { useLayoutEffect, useRef } from "react";
import { notAllHere } from "../../domain/notLoaded";
import type { Application } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone } from "../../store/store";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/fields";
import { useToast } from "../../ui/Toast";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, openChoice, useUnsent } from "../../ui/useUnsent";

const BLANK = { title: "", company: "", url: "", countryId: "", channelId: "", statusId: "saved" };
const TEXTS = ["title", "company", "url"] as const;
const CHOICES = ["countryId", "channelId", "statusId"] as const;
/** What is typed into the form. It is kept while the form is closed. Unlike the one of `useState`, its setter runs a function at
 * once. That is how a save that lands reads the text that stands there by then. */
const useForm = () => useUnsent("new application", BLANK);

/** Whether a text stands in the form: a title, a company or a link. */
export function useJobTyped(): boolean {
  const [form] = useForm();
  return TEXTS.some((name) => form[name] !== "");
}

interface QuickAddProps {
  open: boolean;
  /** The number of the last opening. It tells one from the next, for a save that lands after the form was closed and opened again. */
  opening: number;
  onClose: () => void;
  /** The job is stored. Whether the form closes and where the person goes is up to whoever shows it. `isStillOpen`: the form was
   * not closed since Create was pressed, also not to be opened again. */
  onAdded: (app: Application, company: string, isStillOpen: boolean) => void;
}

export function QuickAdd({ open, opening, onClose, onAdded }: QuickAddProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const toast = useToast();
  const pl = settings.pickLists;
  const countries = pl.countries.filter((c) => !c.archived);
  const channels = pl.channels.filter((c) => !c.archived);
  const openStatuses = pl.statuses.filter((s) => s.group === "open" && !s.archived);
  const [kept, setForm] = useForm();
  // Kept like the form, which can come back before its save has landed.
  const [saving, setSaving] = useUnsent("new application saving", false);
  const form = { ...kept, countryId: openChoice(kept.countryId, countries), channelId: openChoice(kept.channelId, channels), statusId: openChoice(kept.statusId, openStatuses) };
  const companies = Object.values(state.companies);
  /** How the form stands by now. A save lands long after the form was drawn that sent it. */
  const latest = useRef({ open, opening });
  useLayoutEffect(() => { latest.current = { open, opening }; });
  /** The boxes in which the person has chosen something since Create was pressed. */
  const touched = useRef(new Set<string>());
  /** The browser's own copy is not enough here: it can lack a company that another device has added, which would be saved twice. Nor is
   * what is there while a restore still brings companies. */
  const known = maySayNone(state, "companies");
  const waits = known || repo.readOnly ? "" : state.restoring ? notAllHere(state, "companies") : "Your companies have not arrived yet.";
  const canSubmit = !repo.readOnly && known && openStatuses.length > 0 && form.title.trim() !== "" && form.company.trim() !== "" && !saving;

  const submit = () => {
    if (!canSubmit) return;
    const title = form.title.trim();
    const name = form.company.trim();
    setSaving(true);
    touched.current.clear();
    void run(async () => {
      const existing = companies.find((c) => c.name.toLowerCase() === name.toLowerCase());
      const company = existing ?? (await repo.createCompany({ name }));
      const app = await repo.createApplication({
        companyId: company.id, title, countryId: form.countryId, channelId: form.channelId, statusId: form.statusId,
        ...(form.url.trim() ? { url: form.url.trim() } : {}),
      });
      // Not `send`: the form stays filled in until the job is stored, and by then it can hold the next one. While the role and the
      // company read the same it is still this one, which Create would add a second time. A choice that was changed meanwhile
      // needs no word, because the job that opens shows its own. Where the form was opened again no job opens, and the choice is
      // one for the next job, also when it is the same as for this one.
      const isOpenedAgain = latest.current.opening !== opening;
      let lateLink = "";
      setForm((now) => {
        const isSame = (box: (typeof TEXTS)[number]) => now[box].trim() === kept[box].trim();
        if (!isSame("title") || !isSame("company")) return now;
        if (!isSame("url")) lateLink = now.url.trim();
        const next = isOpenedAgain ? CHOICES.filter((box) => touched.current.has(box)) : [];
        return { ...BLANK, ...Object.fromEntries(next.map((box) => [box, now[box]])) };
      });
      onAdded(app, company.name, latest.current.open && !isOpenedAgain);
      if (lateLink) toast.show(`Not saved with ${app.title}, ${company.name}: "${lateLink}".`, "error", lateLink);
    }).then((saved) => {
      setSaving(false);
      if (saved) return;
      let inForm = kept;
      setForm((now) => (inForm = now));
      // The next job was typed over this one meanwhile, so the form cannot give it back any more.
      const isReplaced = TEXTS.some((box) => kept[box] !== "" && inForm[box] !== kept[box]);
      const typed = TEXTS.map((box) => kept[box]).filter((text) => text !== "");
      if (isReplaced) toast.show(`Not added: "${typed.join(", ")}".`, "error", typed.join("\n"));
    });
  };

  const choose = (box: (typeof CHOICES)[number], id: string) => {
    touched.current.add(box);
    setForm((now) => ({ ...now, [box]: id }));
  };

  return (
    <Drawer open={open} title="Add job" onClose={onClose}
      footer={<><span className="muted">{saving ? "Saving…" : waits}</span><button type="button" className="btn primary" onClick={submit} disabled={!canSubmit}>Create</button></>}>
      {openStatuses.length === 0 ? <p className="banner banner-warn" role="alert">There is no open status to file this under. Unarchive one in Settings › Pick lists first.</p> : null}
      <Field label="Role title" htmlFor="qa-title">
        <input id="qa-title" value={form.title} {...lockedBox(repo.readOnly, form.title)} onChange={(e) => setForm((now) => ({ ...now, title: e.target.value }))} onKeyDown={(e) => {
          if (!isEnter(e)) return;
          // Once the job is stored the form closes, and the same press would go on to the button that opened it.
          e.preventDefault();
          submit();
        }} />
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
          <select id="qa-country" value={form.countryId} onChange={(e) => choose("countryId", e.target.value)}>
            {countries.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Channel" htmlFor="qa-channel">
          <select id="qa-channel" value={form.channelId} onChange={(e) => choose("channelId", e.target.value)}>
            {channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Status" htmlFor="qa-status">
          <select id="qa-status" value={form.statusId} onChange={(e) => choose("statusId", e.target.value)}>
            {openStatuses.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
      </div>
    </Drawer>
  );
}
