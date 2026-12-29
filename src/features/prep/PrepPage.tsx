import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { formatDay, rawDate, sortDate } from "../../domain/dates";
import { allPatterns, attemptsOf, filterPrep, type PrepFilter } from "../../domain/prep";
import { tagsOf } from "../../domain/stage";
import type { PrepItem } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { moreMayCome } from "../../store/store";
import { Chip, PickChip } from "../../ui/Chip";
import { Shown } from "../../ui/Shown";
import { Table } from "../../ui/Table";
import type { Column } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsent, useUnsentChoice } from "../../ui/useUnsent";
import { sortWith, type Sorting } from "../../ui/useSort";
import { PrepEditor } from "./PrepEditor";

export function PrepPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const sort = sortWith(useAtEntry<Sorting>("prep sorting", { sortKey: "updated", sortDir: "desc" }));
  const pl = settings.pickLists;
  const [chosen, setChosen] = useAtEntry<PrepFilter>("prep filter", { text: "", kindId: "", pattern: "", difficulty: "" });
  const openPrepKinds = pl.prepKinds.filter((k) => !k.archived);
  const [newTitle, setNewTitle, sendNewTitle] = useUnsent("new prep title", "");
  const [newKind, setNewKind] = useUnsentChoice("new prep kind", newTitle, openPrepKinds, "coding");
  const all = Object.values(state.prep), patterns = allPatterns(all);
  /** What is chosen, without what its box does not offer any more: it would say "Any" and hide items. */
  const filter = { ...chosen, kindId: pl.prepKinds.some((k) => k.id === chosen.kindId) ? chosen.kindId : "", pattern: patterns.includes(chosen.pattern) ? chosen.pattern : "" };
  const rows = filterPrep(all, filter);
  const coming = moreMayCome(state, "prep");
  const none = all.length > 0 ? "No prep items match." : repo.readOnly ? "No prep items yet." : "No prep items yet. Track coding problems, system design topics and behavioral stories here.";
  const set = (p: Partial<PrepFilter>) => setChosen({ ...filter, ...p });
  const columns: Column<PrepItem>[] = [
    { key: "title", header: "Title", render: (p) => <strong>{p.title}</strong>, sortValue: (p) => p.title },
    { key: "kind", header: "Kind", render: (p) => <PickChip list={pl.prepKinds} id={p.kindId} />, sortValue: (p) => p.kindId },
    { key: "patterns", header: "Patterns", render: (p) => <span className="row">{tagsOf(p.patterns).map((x) => <Chip key={x}>{x}</Chip>)}</span> },
    { key: "difficulty", header: "Difficulty", render: (p) => p.difficulty ?? <span className="muted">—</span>, sortValue: (p) => p.difficulty ? { easy: 1, medium: 2, hard: 3 }[p.difficulty] : null },
    { key: "confidence", header: "Confidence", align: "right", render: (p) => (p.confidence == null ? <span className="muted">—</span> : `${p.confidence}/5`), sortValue: (p) => p.confidence },
    { key: "attempts", header: "Attempts", align: "right", render: attemptsOf, sortValue: attemptsOf },
    { key: "last", header: "Last attempted", render: (p) => rawDate(p.lastAttemptedAt) || <span className="muted">never</span>, sortValue: (p) => sortDate(p.lastAttemptedAt) },
    { key: "updated", header: "Updated", render: (p) => formatDay(p.updatedAt), sortValue: (p) => sortDate(p.updatedAt) },
  ];
  const create = () => {
    if (repo.readOnly || !newTitle.trim()) return;
    sendNewTitle((title) => run(async () => {
      const p = await repo.createPrep({ kindId: newKind, title: title.trim() });
      navigate(`/prep/${p.id}`);
    }));
  };
  return (
    <section>
      <h1>Prep</h1>
      <div className="toolbar filters">
        <label className="field text-field"><span className="field-label">Search</span><input value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder="Title, pattern, company" /></label>
        <label className="field"><span className="field-label">Filter by kind</span><select value={filter.kindId} onChange={(e) => set({ kindId: e.target.value })}><option value="">Any</option>{pl.prepKinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field"><span className="field-label">Filter by pattern</span><select value={filter.pattern} onChange={(e) => set({ pattern: e.target.value })}><option value="">Any</option>{patterns.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
        <label className="field"><span className="field-label">Filter by difficulty</span><select value={filter.difficulty} onChange={(e) => set({ difficulty: e.target.value })}><option value="">Any</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label>
        <Shown rows={rows.length} coming={coming} />
      </div>
      <div className="toolbar">
        <label className="field"><span className="field-label">New prep kind</span><select value={newKind} disabled={repo.readOnly} onChange={(e) => setNewKind(e.target.value)}>{openPrepKinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field text-field"><span className="field-label">New prep title</span><input value={newTitle} {...lockedBox(repo.readOnly, newTitle)} onChange={(e) => setNewTitle(e.target.value)} placeholder="Two Sum, Design a rate limiter, 'Tell me about a conflict'…" onKeyDown={(e) => { if (isEnter(e)) create(); }} /></label>
        <button type="button" className="btn primary" onClick={create} disabled={repo.readOnly}>Add prep item</button>
      </div>
      <Table rows={rows} columns={columns} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={sort.onSort} onRowClick={(p) => navigate(`/prep/${p.id}`)} selectedId={parts[0]} emptyText={coming || none} />
      {parts[0] ? <PrepEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/prep")} /> : null}
    </section>
  );
}
