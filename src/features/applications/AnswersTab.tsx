import { useState } from "react";
import { shown } from "../../capabilities/ai";
import { navigate } from "../../app/router";
import { HIDDEN } from "../../domain/hidden";
import type { Application } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { useCapability } from "../../store/useCapability";
import { PickChip } from "../../ui/Chip";
import { copyText } from "../../ui/copyText";
import { Field } from "../../ui/fields";
import { useToast } from "../../ui/Toast";
import { useHasDraft, type DraftGuard } from "../ai/claudeDraft";
import { DraftPanel } from "../ai/DraftPanel";
import { useSamplePolicy } from "../ai/useSample";
import type { AppPatch } from "./ApplicationDetail";

const Beginning = ({ text }: { text: string }) =>
  text ? <p className="muted" style={{ margin: "4px 0 0" }}>{text.length > 160 ? `${text.slice(0, 160)}…` : text}</p> : null;

/** The answers are drawn as Claude reads them, beside the panel that sends them. */
export function AnswersTab({ app, patch, guard }: { app: Application; patch: (p: AppPatch) => Promise<boolean>; guard: DraftGuard }) {
  const { repo, caps } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const toast = useToast();
  const sampleCap = useCapability(caps.sample);
  const samplePolicy = useSamplePolicy();
  const hasDraft = useHasDraft();
  const [drafting, setDrafting] = useState(hasDraft);
  const [pick, setPick] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const attached = app.answerIds.map((id) => state.answers[id]).filter((a): a is NonNullable<typeof a> => !!a);
  /** Attached, and kept from a viewer. An editor misses only what was deleted. */
  const hidden = state.canEdit ? 0 : app.answerIds.length - attached.length;
  const available = Object.values(state.answers).filter((a) => !app.answerIds.includes(a.id)).sort((a, b) => a.title.localeCompare(b.title));
  const copy = async (id: string, body: string) => {
    if (await copyText(body)) { setCopiedId(id); setTimeout(() => setCopiedId(null), 1500); } else toast.show("Could not copy.", "error");
  };
  return (
    <div>
      <div className="row" style={{ alignItems: "end" }}>
        <Field label="Attach answer" htmlFor="attach-answer">
          <select id="attach-answer" value={pick} onChange={(e) => setPick(e.target.value)} disabled={repo.readOnly}>
            <option value="">Choose from the bank</option>
            {available.map((a) => <option key={a.id} value={a.id}>{shown(a.title)}</option>)}
          </select>
        </Field>
        <button type="button" className="btn primary" disabled={!pick || repo.readOnly} onClick={() => { void patch((cur) => ({ answerIds: [...cur.answerIds, pick] })); setPick(""); }}>Attach</button>
        {state.canEdit ? (
          <a href="#/answers" className="muted" onClick={(e) => {
            if (!guard.writing.current) return;
            e.preventDefault();
            void guard.mayLeave().then((ok) => { if (ok) navigate("/answers"); });
          }}>Manage the bank</a>
        ) : null}
        {sampleCap && !samplePolicy.hidden ? <button type="button" className="btn" onClick={() => setDrafting(true)} disabled={repo.readOnly}>Draft with Claude</button> : null}
      </div>
      {drafting || hasDraft ? <DraftPanel sample={sampleCap} app={app} onClose={() => setDrafting(false)} guard={guard} /> : null}
      {hidden > 0 ? <p className="muted">{`${HIDDEN}: ${hidden} ${hidden === 1 ? "answer" : "answers"}.`}</p>
        : attached.length === 0 ? <p className="muted">No answers attached.{repo.readOnly ? null : " Attach the ones you used or plan to use for this application."}</p> : (
        <ul className="activity">
          {attached.map((a) => (
            <li key={a.id}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span><a href={`#/answers/${a.id}`}>{shown(a.title)}</a> <PickChip list={settings.pickLists.answerKinds} id={a.kindId} /></span>
                <span className="row">
                  {copiedId === a.id ? <span className="muted">Copied</span> : null}
                  <button type="button" className="btn ghost" aria-label={`Copy ${shown(a.title)}`} onClick={() => void copy(a.id, a.body)}>Copy</button>
                  <button type="button" className="btn ghost" aria-label={`Detach ${shown(a.title)}`} disabled={repo.readOnly} onClick={() => void patch((cur) => ({ answerIds: cur.answerIds.filter((x) => x !== a.id) }))}>Detach</button>
                </span>
              </div>
              <Beginning text={shown(a.body)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
