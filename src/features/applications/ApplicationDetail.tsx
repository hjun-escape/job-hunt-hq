import { useLayoutEffect, useRef } from "react";
import { shown } from "../../capabilities/ai";
import { companyLabel, missingRecord, recordAt } from "../../domain/notLoaded";
import { priorityScore, suggestedTier } from "../../domain/scoring";
import type { Tier } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { useConfirm } from "../../ui/Confirm";
import { Drawer } from "../../ui/Drawer";
import { DropDown } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useSaver } from "../../ui/useSaver";
import { useDraftGuard } from "../ai/claudeDraft";
import { ActivityTab } from "./ActivityTab";
import { AnswersTab } from "./AnswersTab";
import { InterviewsTab } from "./InterviewsTab";
import { NotesTab } from "./NotesTab";
import { OverviewTab } from "./OverviewTab";
import type { PatchApp } from "./types";

export type { AppPatch, PatchApp } from "./types";

export type Tab = "overview" | "interviews" | "answers" | "activity" | "notes";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "interviews", label: "Interviews" },
  { id: "answers", label: "Answers" },
  { id: "activity", label: "Activity" },
  { id: "notes", label: "Notes" },
];

/** The room beside a tab for the ring that it has with the focus, in px, as in the stylesheet. */
const RING = 4;

/** The line of tabs. Where they do not fit, it is moved sideways, and it is only moved so far that the chosen one is in view. */
function Tabs({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const showChosen = () => {
      const box = line.current, chosen = box?.querySelector('[aria-selected="true"]');
      if (!box || !chosen) return;
      const [around, one] = [box, chosen].map((el) => el.getBoundingClientRect());
      const [before, after] = [around.left + RING - one.left, one.right + RING - around.right];
      if (before > 0) box.scrollLeft -= before;
      else if (after > 0) box.scrollLeft += after;
    };
    showChosen();
    window.addEventListener("resize", showChosen); // a phone that is turned
    return () => window.removeEventListener("resize", showChosen);
  }, [tab]);
  return (
    <div ref={line} className="tabs" role="tablist" onKeyDown={(e) => {
      const idx = TABS.findIndex((t) => t.id === tab);
      const go = (n: number) => { const next = TABS[(n + TABS.length) % TABS.length]; onTab(next.id); document.getElementById(`tab-${next.id}`)?.focus(); e.preventDefault(); };
      if (e.key === "ArrowRight") go(idx + 1);
      else if (e.key === "ArrowLeft") go(idx - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(TABS.length - 1);
    }}>
      {TABS.map((t) => (
        <button key={t.id} id={`tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
          className={tab === t.id ? "tab active" : "tab"} onClick={() => onTab(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}

const TIERS = (["A", "B", "C"] satisfies Tier[]).map((id) => ({ id, label: id }));

export function ApplicationDetail({ id, tab, onTab, onClose }: { id: string; tab: Tab; onTab: (tab: Tab) => void; onClose: () => void }) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run, erase } = useSaver();
  const confirm = useConfirm();
  const guard = useDraftGuard();
  const app = recordAt(state.applications, id);

  if (!app) {
    const { title, why } = missingRecord(state, "applications", id);
    return <Drawer open title={title} onClose={onClose}><p className="muted">{why}</p></Drawer>;
  }

  // As Claude reads them in "Draft with Claude", and "?" where there is no name, which Claude does not get. They can come from a posting
  // or an import.
  const [company, title] = [companyLabel(state, app.companyId), app.title].map((name) => shown(name) || "?");
  const patch: PatchApp = (p, options) => run(() => (typeof p === "function" ? repo.modify("applications", id, p, options) : repo.update("applications", id, p, options)));
  const score = priorityScore(app, settings.priorityWeights);
  const remove = async () => {
    const ok = await confirm({ title: `Delete ${title} at ${company}?`, message: "Interviews linked to it lose their link. This cannot be undone.", confirmLabel: "Delete" });
    if (ok && (await erase(() => repo.remove("applications", id)))) onClose();
  };

  return (
    <Drawer open wide onClose={onClose}
      closeGuard={guard.mayLeave}
      title={<span>{company} <span className="muted">·</span> {title}</span>}
      footer={<><SaveIndicator status={status} /><button type="button" className="btn danger" onClick={() => void remove()} disabled={repo.readOnly}>Delete application</button></>}>
      <div className="row" style={{ marginBottom: 12 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Status</span>
          <DropDown aria-label="Application status" value={app.statusId} options={settings.pickLists.statuses} disabled={repo.readOnly} onChange={(statusId) => run(() => repo.changeStatus(id, statusId))} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Tier</span>
          <DropDown aria-label="Application tier" value={app.tier} options={TIERS} empty="—" disabled={repo.readOnly} onChange={(tier) => patch({ tier: (tier || null) as Tier | null })} />
        </label>
        <div className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Score</span>
          <span>{score ?? "—"}{score != null ? <span className="muted"> (suggests {suggestedTier(score)})</span> : null}</span>
        </div>
      </div>
      <Tabs tab={tab} onTab={onTab} />
      <div className="tab-panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" ? <OverviewTab app={app} patch={patch} />
          : tab === "interviews" ? <InterviewsTab app={app} />
          : tab === "answers" ? <AnswersTab app={app} patch={patch} guard={guard} />
          : tab === "activity" ? <ActivityTab app={app} />
          : <NotesTab app={app} patch={patch} disabled={repo.readOnly} />}
      </div>
    </Drawer>
  );
}
