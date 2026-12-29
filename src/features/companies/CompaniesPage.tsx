import { useState } from "react";
import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { formatDay, sortDate } from "../../domain/dates";
import { nameOf, textOf } from "../../domain/stage";
import type { Company } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { Chip } from "../../ui/Chip";
import { Table } from "../../ui/Table";
import type { Column, SortDir } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsent } from "../../ui/useUnsent";
import { CompanyEditor, policyOf, sponsorshipNote } from "./CompanyEditor";

export function CompaniesPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const [q, setQ] = useState("");
  const [newName, setNewName, sendNewName] = useUnsent("new company name", "");
  const [sortKey, setSortKey] = useState("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const appCount = (id: string) => Object.values(state.applications).filter((a) => a.companyId === id).length;
  const needle = q.trim().toLowerCase();
  const rows = Object.values(state.companies).filter((c) => !needle || c.name.toLowerCase().includes(needle));

  const columns: Column<Company>[] = [
    { key: "name", header: "Company", render: (c) => <strong>{nameOf(c)}</strong>, sortValue: (c) => textOf(c.name) },
    { key: "hq", header: "HQ", render: (c) => c.hq ?? <span className="muted">—</span>, sortValue: (c) => c.hq ?? null },
    { key: "industry", header: "Industry", render: (c) => c.industry ?? <span className="muted">—</span>, sortValue: (c) => c.industry ?? null },
    { key: "apps", header: "Applications", align: "right", render: (c) => appCount(c.id), sortValue: (c) => appCount(c.id) },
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

  const onSort = (key: string) => {
    if (key === sortKey) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("asc"); }
  };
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
        <label className="field">
          <span className="field-label">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company name" />
        </label>
        <label className="field">
          <span className="field-label">New company</span>
          <input value={newName} {...lockedBox(repo.readOnly, newName)} onChange={(e) => setNewName(e.target.value)} placeholder="Name" onKeyDown={(e) => { if (isEnter(e)) create(); }} />
        </label>
        <button type="button" className="btn primary" onClick={create} disabled={repo.readOnly}>Add company</button>
      </div>
      <Table rows={rows} columns={columns} sortKey={sortKey} sortDir={sortDir} onSort={onSort}
        onRowClick={(c) => navigate(`/companies/${c.id}`)} selectedId={parts[0]}
        emptyText={repo.readOnly ? "No companies yet." : "No companies yet. Add one above, or create an application and its company is created for you."} />
      {parts[0] ? <CompanyEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/companies")} /> : null}
    </section>
  );
}
