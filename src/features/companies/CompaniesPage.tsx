import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { formatDay, sortDate } from "../../domain/dates";
import { notAllHere } from "../../domain/notLoaded";
import { nameOf, textOf } from "../../domain/stage";
import type { Company } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone, moreMayCome } from "../../store/store";
import { Chip } from "../../ui/Chip";
import { Table } from "../../ui/Table";
import type { Column } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { sortWith, type Sorting } from "../../ui/useSort";
import { isEnter, lockedBox, useUnsent } from "../../ui/useUnsent";
import { CompanyEditor, policyOf, sponsorshipNote } from "./CompanyEditor";

export function CompaniesPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const [q, setQ] = useAtEntry("companies search", "");
  const [newName, setNewName, sendNewName] = useUnsent("new company name", "");
  const sort = sortWith(useAtEntry<Sorting>("companies sorting", { sortKey: "name", sortDir: "asc" }));

  /** None as long as the page can have only a part of the applications: before the storage has answered, and while a restore runs. */
  const appCount = (id: string) => (maySayNone(state, "applications") ? Object.values(state.applications).filter((a) => a.companyId === id).length : null);
  const needle = q.trim().toLowerCase();
  const all = Object.values(state.companies);
  const rows = all.filter((c) => !needle || c.name.toLowerCase().includes(needle));

  const columns: Column<Company>[] = [
    { key: "name", header: "Company", render: (c) => <strong>{nameOf(c)}</strong>, sortValue: (c) => textOf(c.name) },
    { key: "hq", header: "HQ", render: (c) => c.hq ?? <span className="muted">—</span>, sortValue: (c) => c.hq ?? null },
    { key: "industry", header: "Industry", render: (c) => c.industry ?? <span className="muted">—</span>, sortValue: (c) => c.industry ?? null },
    { key: "apps", header: "Applications", align: "right", render: (c) => appCount(c.id) ?? <span className="muted" title={notAllHere(state, "applications")}>—</span>, sortValue: (c) => appCount(c.id) },
    {
      key: "sponsorship", header: "Sponsorship",
      render: (c) => (
        <span className="row" title={sponsorshipNote(c) || undefined}>
          {settings.pickLists.countries.map((co) => {
            const { policy, note } = policyOf(c, co.id);
            return <Chip key={co.id} color={policy === "yes" ? "green" : policy === "no" ? "red" : "gray"} title={note || undefined}>{co.id}: {policy}</Chip>;
          })}
        </span>
      ),
    },
    { key: "updated", header: "Updated", render: (c) => formatDay(c.updatedAt), sortValue: (c) => sortDate(c.updatedAt) },
  ];

  const none = all.length > 0 ? "No companies match." : repo.readOnly ? "No companies yet." : "No companies yet. Add one above, or create an application and its company is created for you.";
  const create = () => {
    if (repo.readOnly || !newName.trim()) return;
    sendNewName((name) => run(async () => {
      const c = await repo.createCompany({ name: name.trim() });
      navigate(`/companies/${c.id}`);
    }));
  };

  return (
    <section>
      <h1>Companies</h1>
      <div className="toolbar">
        <label className="field text-field">
          <span className="field-label">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company name" />
        </label>
        <label className="field text-field">
          <span className="field-label">New company</span>
          <input value={newName} {...lockedBox(repo.readOnly, newName)} onChange={(e) => setNewName(e.target.value)} placeholder="Name" onKeyDown={(e) => { if (isEnter(e)) create(); }} />
        </label>
        <button type="button" className="btn primary" onClick={create} disabled={repo.readOnly}>Add company</button>
      </div>
      <Table rows={rows} columns={columns} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={sort.onSort}
        onRowClick={(c) => navigate(`/companies/${c.id}`)} selectedId={parts[0]}
        emptyText={moreMayCome(state, "companies") || none} />
      {parts[0] ? <CompanyEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/companies")} /> : null}
    </section>
  );
}
