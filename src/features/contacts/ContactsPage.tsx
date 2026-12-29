import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { followUpDue } from "../../domain/contacts";
import { rawDate, sortDate, todayIso } from "../../domain/dates";
import { companyLabel, notAllHere } from "../../domain/notLoaded";
import { nameOf, textOf } from "../../domain/stage";
import type { CollectionName, Contact } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone, moreMayCome } from "../../store/store";
import { Chip, PickChip } from "../../ui/Chip";
import { Shown } from "../../ui/Shown";
import { Table } from "../../ui/Table";
import type { Column } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsent, useUnsentChoice } from "../../ui/useUnsent";
import { sortWith, type Sorting } from "../../ui/useSort";
import { ContactEditor } from "./ContactEditor";
import { referralEntry, referralRank } from "./referral";

export function ContactsPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const sort = sortWith(useAtEntry<Sorting>("contacts sorting", { sortKey: "name", sortDir: "asc" }));
  const [chosen, setChosen] = useAtEntry("contacts filter", { q: "", rel: "", onlyDue: false });
  /** What is chosen, without a relationship that its box does not offer any more: it would say "Any" and hide people. */
  const filter = { ...chosen, rel: settings.pickLists.contactRelationships.some((r) => r.id === chosen.rel) ? chosen.rel : "" };
  const { q, rel, onlyDue } = filter;
  const set = (p: Partial<typeof filter>) => setChosen({ ...filter, ...p });
  const [newName, setNewName, sendNewName] = useUnsent("new contact name", "");
  const openRelationships = settings.pickLists.contactRelationships.filter((r) => !r.archived);
  const [newRel, setNewRel] = useUnsentChoice("new contact relationship", newName, openRelationships);
  const apps = Object.values(state.applications);
  const today = todayIso(settings.homeTz);
  const flag = (c: Contact) => followUpDue(c, apps, settings.pickLists.statuses, settings.followUpCadenceDays, today);
  const needle = q.trim().toLowerCase();
  const all = Object.values(state.contacts);
  const rows = all.filter((c) => {
    if (rel && c.relationshipId !== rel) return false;
    if (onlyDue && !flag(c).due) return false;
    if (needle) {
      const company = c.companyId ? state.companies[c.companyId]?.name ?? "" : "";
      if (!`${c.name} ${c.email ?? ""} ${c.title ?? ""} ${company}`.toLowerCase().includes(needle)) return false;
    }
    return true;
  });
  /** What the filter looks in besides: a text in the names of the companies, and who is due in the jobs that name them. */
  const others: CollectionName[] = [...(needle ? ["companies" as const] : []), ...(onlyDue ? ["applications" as const] : [])];
  const coming = moreMayCome(state, "contacts", ...others);
  const none = all.length > 0 ? "No contacts match." : "No contacts yet. Add recruiters, referrers, interviewers and references here.";
  /** Why a dash does not say yet that nobody is due: the jobs that name somebody say it too. */
  const notDue = maySayNone(state, "applications") ? undefined : notAllHere(state, "applications");
  const columns: Column<Contact>[] = [
    { key: "name", header: "Name", render: (c) => <strong>{nameOf(c)}</strong>, sortValue: (c) => textOf(c.name) },
    { key: "rel", header: "Relationship", render: (c) => <PickChip list={settings.pickLists.contactRelationships} id={c.relationshipId} />, sortValue: (c) => c.relationshipId },
    { key: "company", header: "Company", render: (c) => (c.companyId ? companyLabel(state, c.companyId) : <span className="muted">—</span>), sortValue: (c) => (c.companyId ? textOf(state.companies[c.companyId]?.name) : null) },
    { key: "referral", header: "Referral", render: (c) => { const r = referralEntry(c.referral?.status); return r.id === "not_asked" ? <span className="muted">{r.label}</span> : <Chip color={r.color}>{r.label}</Chip>; }, sortValue: (c) => referralRank(c.referral?.status) },
    { key: "last", header: "Last contacted", render: (c) => rawDate(c.lastContactedAt) || <span className="muted">never</span>, sortValue: (c) => sortDate(c.lastContactedAt) },
    { key: "due", header: "Follow-up", render: (c) => { const f = flag(c); return f.due ? <Chip color="amber" title={f.reason}>Follow up</Chip> : <span className="muted" title={notDue}>—</span>; }, sortValue: (c) => (flag(c).due ? 0 : 1) },
    { key: "email", header: "Email", render: (c) => c.email ?? <span className="muted">—</span>, sortValue: (c) => c.email ?? null },
  ];
  const create = () => {
    if (repo.readOnly || !newName.trim() || !newRel) return;
    sendNewName((name) => run(async () => {
      const c = await repo.createContact({ name: name.trim(), relationshipId: newRel });
      navigate(`/contacts/${c.id}`);
    }));
  };
  return (
    <section>
      <h1>Contacts</h1>
      <div className="toolbar filters">
        <label className="field text-field"><span className="field-label">Search</span><input value={q} onChange={(e) => set({ q: e.target.value })} placeholder="Name, email, company" /></label>
        <label className="field"><span className="field-label">Filter by relationship</span>
          <select value={rel} onChange={(e) => set({ rel: e.target.value })}><option value="">Any</option>{settings.pickLists.contactRelationships.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        </label>
        <div className="row">
          <label className="row"><input type="checkbox" checked={onlyDue} onChange={(e) => set({ onlyDue: e.target.checked })} /> Follow-up due only</label>
          <Shown rows={rows.length} coming={coming} />
        </div>
      </div>
      <div className="toolbar">
        <label className="field text-field"><span className="field-label">New contact name</span><input value={newName} {...lockedBox(repo.readOnly, newName)} onChange={(e) => setNewName(e.target.value)} placeholder="Name" onKeyDown={(e) => { if (isEnter(e)) create(); }} /></label>
        <label className="field"><span className="field-label">New contact relationship</span>
          <select value={newRel} onChange={(e) => setNewRel(e.target.value)}>{openRelationships.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        </label>
        <button type="button" className="btn primary" onClick={create} disabled={repo.readOnly}>Add contact</button>
      </div>
      <Table rows={rows} columns={columns} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={sort.onSort} onRowClick={(c) => navigate(`/contacts/${c.id}`)} selectedId={parts[0]} emptyText={coming || none} />
      {parts[0] ? <ContactEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/contacts")} /> : null}
    </section>
  );
}
