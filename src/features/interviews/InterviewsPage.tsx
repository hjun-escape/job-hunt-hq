import { useMemo, useState } from "react";
import { navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { rawAt, sortDate } from "../../domain/dates";
import { BUCKET_LABELS, BUCKET_ORDER, formatSlot, groupInterviews, prepDone, slotOf } from "../../domain/interviews";
import { appLabel, appLabelOf, appSortKey } from "../../domain/notLoaded";
import type { ColorToken, Interview } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { whenEmpty } from "../../store/store";
import { Chip, PickChip } from "../../ui/Chip";
import { Table } from "../../ui/Table";
import type { Column } from "../../ui/sortRows";
import { useSaver } from "../../ui/useSaver";
import { sortWith, type Sorting } from "../../ui/useSort";
import { InterviewEditor } from "./InterviewEditor";

const OUTCOME_COLOR: Record<Interview["outcome"], ColorToken> = { pending: "gray", passed: "green", failed: "red", cancelled: "amber" };

export function InterviewsPage({ parts }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { run } = useSaver();
  const sort = sortWith(useAtEntry<Sorting>("interviews sorting", { sortKey: "when", sortDir: "asc" }));
  const pl = settings.pickLists;
  const openStatuses = new Set(pl.statuses.filter((s) => s.group === "open").map((s) => s.id));
  const openApps = Object.values(state.applications).filter((a) => openStatuses.has(a.statusId));
  const [newApp, setNewApp] = useState("");
  const openRoundTypes = pl.roundTypes.filter((r) => !r.archived);
  const [newType, setNewType] = useState(openRoundTypes[0]?.id ?? "");
  const all = Object.values(state.interviews);
  const groups = useMemo(() => groupInterviews(all, settings.homeTz), [all, settings.homeTz]);
  const columns: Column<Interview>[] = [
    // What is stored as bare text has no slot. It sorts by that text, as it shows it.
    { key: "when", header: "When", render: (i) => formatSlot(i.scheduledAt, settings.homeTz), sortValue: (i) => sortDate(slotOf(i.scheduledAt, settings.homeTz).at) || rawAt(i.scheduledAt) },
    { key: "app", header: "Application", render: (i) => appLabelOf(state, i.applicationId), sortValue: (i) => appSortKey(state, i.applicationId) },
    { key: "type", header: "Round", render: (i) => <PickChip list={pl.roundTypes} id={i.roundTypeId} />, sortValue: (i) => i.roundTypeId },
    { key: "outcome", header: "Outcome", render: (i) => <Chip color={OUTCOME_COLOR[i.outcome]}>{i.outcome}</Chip>, sortValue: (i) => i.outcome },
    { key: "prep", header: "Prep", render: (i) => prepDone(i) || <span className="muted">—</span> },
  ];
  const create = () => {
    if (!newApp || !newType) return;
    void run(async () => {
      const iv = await repo.createInterview({ applicationId: newApp, roundTypeId: newType });
      navigate(`/interviews/${iv.id}`);
    });
  };
  return (
    <section>
      <h1>Interviews</h1>
      <div className="toolbar">
        <label className="field"><span className="field-label">New round application</span>
          <select value={newApp} disabled={repo.readOnly} onChange={(e) => setNewApp(e.target.value)}>
            <option value="">Choose an open application</option>
            {openApps.map((a) => <option key={a.id} value={a.id}>{appLabel(state, a)}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">New round type</span>
          <select value={newType} disabled={repo.readOnly} onChange={(e) => setNewType(e.target.value)}>{openRoundTypes.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        </label>
        <button type="button" className="btn primary" onClick={create} disabled={!newApp || repo.readOnly}>Add round</button>
      </div>
      {all.length === 0 ? <p className="empty">{whenEmpty(state, "interviews", repo.readOnly ? "No interview rounds yet." : "No interview rounds yet. Add one for an open application.")}</p> : null}
      {BUCKET_ORDER.filter((b) => groups[b].length > 0).map((b) => (
        <div key={b} className="section">
          <h2>{BUCKET_LABELS[b]}</h2>
          <ul className="slots">
            {groups[b].map((i) => (
              <li key={i.id} data-row={i.id} data-list={b} /* finds it again when the page is drawn anew */>
                <button type="button" className="slot" onClick={() => navigate(`/interviews/${i.id}`)}>
                  <span className="slot-when">{formatSlot(i.scheduledAt, settings.homeTz)}</span>
                  <span>{appLabelOf(state, i.applicationId)}</span>
                  <span className="row"><PickChip list={pl.roundTypes} id={i.roundTypeId} /><Chip color={OUTCOME_COLOR[i.outcome]}>{i.outcome}</Chip></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {all.length ? <><h2>All rounds</h2><Table rows={all} columns={columns} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={sort.onSort} onRowClick={(i) => navigate(`/interviews/${i.id}`)} selectedId={parts[0]} /></> : null}
      {parts[0] ? <InterviewEditor key={parts[0]} id={parts[0]} onClose={() => navigate("/interviews")} /> : null}
    </section>
  );
}
