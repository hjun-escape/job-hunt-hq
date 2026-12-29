import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { fileOf, formatBytes } from "../../domain/assets";
import { formatDay, sortDate } from "../../domain/dates";
import { notAllHere } from "../../domain/notLoaded";
import { nameOf, tagsOf, textOf } from "../../domain/stage";
import type { AssetDoc } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone, whenEmpty } from "../../store/store";
import { Chip } from "../../ui/Chip";
import { Table } from "../../ui/Table";
import type { Column } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsent, useUnsentChoice } from "../../ui/useUnsent";
import { sortWith, type Sorting } from "../../ui/useSort";
import { AssetEditor } from "./AssetEditor";

export function AssetsPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const sort = sortWith(useAtEntry<Sorting>("assets sorting", { sortKey: "updated", sortDir: "desc" }));
  const kinds = settings.pickLists.assetKinds;
  const openKinds = kinds.filter((k) => !k.archived);
  const [newName, setNewName, sendNewName] = useUnsent("new asset name", "");
  const [newKind, setNewKind] = useUnsentChoice("new asset kind", newName, openKinds);
  const all = Object.values(state.assets);
  /** None as long as the page can have only a part of the applications: before the storage has answered, and while a restore runs. */
  const usedBy = (id: string) => (maySayNone(state, "applications") ? Object.values(state.applications).filter((a) => a.resumeAssetId === id || a.coverLetterAssetId === id).length : null);
  const countryLabel = (id: string) => settings.pickLists.countries.find((c) => c.id === id)?.label ?? id;
  const columns: Column<AssetDoc>[] = [
    { key: "name", header: "Name", render: (a) => <strong>{nameOf(a)}</strong>, sortValue: (a) => textOf(a.name) },
    { key: "version", header: "Version", render: (a) => a.version, sortValue: (a) => a.version },
    { key: "targets", header: "Targets", render: (a) => <span className="row">{tagsOf(a.targetCountryIds).map((c) => <Chip key={c}>{countryLabel(c)}</Chip>)}</span> },
    { key: "file", header: "File", render: (a) => { const f = fileOf(a); return f ? <span>{f.fileName}{f.sizeBytes ? <span className="muted"> ({formatBytes(f.sizeBytes)})</span> : null}{f.assetId ? null : <> <Chip color="red">file missing</Chip></>}</span> : <span className="muted">no file</span>; }, sortValue: (a) => fileOf(a)?.fileName ?? null },
    { key: "used", header: "Used by", align: "right", render: (a) => usedBy(a.id) ?? <span className="muted" title={notAllHere(state, "applications")}>—</span>, sortValue: (a) => usedBy(a.id) },
    { key: "updated", header: "Updated", render: (a) => formatDay(a.updatedAt), sortValue: (a) => sortDate(a.updatedAt) },
  ];
  const create = () => {
    if (repo.readOnly || !newName.trim() || !newKind) return;
    sendNewName((name) => run(async () => {
      const a = await repo.createAsset({ kindId: newKind, name: name.trim() });
      navigate(`/assets/${a.id}`);
    }));
  };
  const groups = kinds.filter((k) => all.some((a) => a.kindId === k.id));
  const orphans = all.filter((a) => !kinds.some((k) => k.id === a.kindId));
  return (
    <section>
      <h1>Assets</h1>
      <div className="toolbar">
        <label className="field"><span className="field-label">New asset kind</span>
          <select value={newKind} onChange={(e) => setNewKind(e.target.value)}>{openKinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        </label>
        <label className="field text-field"><span className="field-label">New asset name</span><input value={newName} {...lockedBox(repo.readOnly, newName)} onChange={(e) => setNewName(e.target.value)} placeholder="Backend resume, Korean 이력서, …" onKeyDown={(e) => { if (isEnter(e)) create(); }} /></label>
        <button type="button" className="btn primary" onClick={create} disabled={repo.readOnly}>Add asset</button>
      </div>
      {all.length === 0 ? <p className="empty">{whenEmpty(state, "assets", "No assets yet. Add a resume version to get started; upload its PDF from the editor.")}</p> : null}
      {groups.map((k) => (
        <div key={k.id} className="section">
          <h2>{k.label}</h2>
          <Table rows={all.filter((a) => a.kindId === k.id)} columns={columns} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={sort.onSort} onRowClick={(a) => navigate(`/assets/${a.id}`)} selectedId={parts[0]} />
        </div>
      ))}
      {orphans.length ? <div className="section"><h2>Other</h2><Table rows={orphans} columns={columns} onRowClick={(a) => navigate(`/assets/${a.id}`)} selectedId={parts[0]} /></div> : null}
      {parts[0] ? <AssetEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/assets")} /> : null}
    </section>
  );
}
