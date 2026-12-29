import { useMemo } from "react";
import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { answerUsage, filterAnswers, type AnswerFilter } from "../../domain/answers";
import { formatDay, sortDate } from "../../domain/dates";
import { notAllHere } from "../../domain/notLoaded";
import { tagsOf } from "../../domain/stage";
import type { Answer } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone, moreMayCome } from "../../store/store";
import { Chip, PickChip } from "../../ui/Chip";
import { Shown } from "../../ui/Shown";
import { Table } from "../../ui/Table";
import type { Column } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsent, useUnsentChoice } from "../../ui/useUnsent";
import { sortWith, type Sorting } from "../../ui/useSort";
import { AnswerEditor } from "./AnswerEditor";

export function AnswersPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const sort = sortWith(useAtEntry<Sorting>("answers sorting", { sortKey: "updated", sortDir: "desc" }));
  const pl = settings.pickLists;
  const [chosen, setChosen] = useAtEntry<AnswerFilter>("answers filter", { text: "", kindId: "", themeId: "", language: "" });
  /** What is chosen, without what its box does not offer any more: it would say "Any" and hide answers. */
  const filter = useMemo(() => ({
    ...chosen, kindId: pl.answerKinds.some((k) => k.id === chosen.kindId) ? chosen.kindId : "", themeId: pl.answerThemes.some((t) => t.id === chosen.themeId) ? chosen.themeId : "",
  }), [chosen, pl]);
  const openAnswerKinds = pl.answerKinds.filter((k) => !k.archived);
  const [newTitle, setNewTitle, sendNewTitle] = useUnsent("new answer title", "");
  const [newKind, setNewKind] = useUnsentChoice("new answer kind", newTitle, openAnswerKinds, "answer");
  const apps = Object.values(state.applications);
  /** None as long as the page can have only a part of the applications: before the storage has answered, and while a restore runs. */
  const usedBy = (id: string) => (maySayNone(state, "applications") ? answerUsage(id, apps).length : null);
  const rows = useMemo(() => filterAnswers(Object.values(state.answers), filter), [state.answers, filter]);
  const coming = moreMayCome(state, "answers");
  const none = Object.keys(state.answers).length > 0 ? "No answers match." : "No answers yet. Store the answers, STAR stories and email templates you reuse.";
  const set = (p: Partial<AnswerFilter>) => setChosen({ ...filter, ...p });
  const columns: Column<Answer>[] = [
    { key: "title", header: "Title", render: (a) => <strong>{a.title}</strong>, sortValue: (a) => a.title },
    { key: "kind", header: "Kind", render: (a) => <PickChip list={pl.answerKinds} id={a.kindId} />, sortValue: (a) => a.kindId },
    { key: "themes", header: "Themes", render: (a) => <span className="row">{tagsOf(a.themeIds).map((t) => <Chip key={t}>{pl.answerThemes.find((x) => x.id === t)?.label ?? t}</Chip>)}</span> },
    { key: "lang", header: "Language", render: (a) => a.language, sortValue: (a) => a.language },
    { key: "used", header: "Used by", align: "right", render: (a) => usedBy(a.id) ?? <span className="muted" title={notAllHere(state, "applications")}>—</span>, sortValue: (a) => usedBy(a.id) },
    { key: "updated", header: "Updated", render: (a) => formatDay(a.updatedAt), sortValue: (a) => sortDate(a.updatedAt) },
  ];
  const create = () => {
    if (repo.readOnly || !newTitle.trim()) return;
    sendNewTitle((title) => run(async () => {
      const a = await repo.createAnswer({ kindId: newKind, title: title.trim() });
      navigate(`/answers/${a.id}`);
    }));
  };
  return (
    <section>
      <h1>Answers</h1>
      <div className="toolbar filters">
        <label className="field text-field"><span className="field-label">Search</span><input value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder="Title, question, body, tag" /></label>
        <label className="field"><span className="field-label">Filter by kind</span><select value={filter.kindId} onChange={(e) => set({ kindId: e.target.value })}><option value="">Any</option>{pl.answerKinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field"><span className="field-label">Filter by theme</span><select value={filter.themeId} onChange={(e) => set({ themeId: e.target.value })}><option value="">Any</option>{pl.answerThemes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label className="field"><span className="field-label">Filter by language</span><select value={filter.language} onChange={(e) => set({ language: e.target.value })}><option value="">Any</option><option value="en">English</option><option value="ko">한국어</option><option value="other">Other</option></select></label>
        <Shown rows={rows.length} coming={coming} />
      </div>
      <div className="toolbar">
        <label className="field"><span className="field-label">New answer kind</span><select value={newKind} onChange={(e) => setNewKind(e.target.value)}>{openAnswerKinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field text-field"><span className="field-label">New answer title</span><input value={newTitle} {...lockedBox(repo.readOnly, newTitle)} onChange={(e) => setNewTitle(e.target.value)} placeholder="Why this company, STAR: outage, 지원동기…" onKeyDown={(e) => { if (isEnter(e)) create(); }} /></label>
        <button type="button" className="btn primary" onClick={create} disabled={repo.readOnly}>Add answer</button>
      </div>
      <Table rows={rows} columns={columns} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={sort.onSort} onRowClick={(a) => navigate(`/answers/${a.id}`)} selectedId={parts[0]} emptyText={coming || none} />
      {parts[0] ? <AnswerEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/answers")} /> : null}
    </section>
  );
}
