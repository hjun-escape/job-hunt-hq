import { useState } from "react";
import { shown } from "../../capabilities/ai";
import { answerUsage } from "../../domain/answers";
import { appLabel, missingRecord, notAllHere, recordAt } from "../../domain/notLoaded";
import { tagsOf } from "../../domain/stage";
import type { Answer } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone } from "../../store/store";
import { useCapability } from "../../store/useCapability";
import { useConfirm } from "../../ui/Confirm";
import { copyText } from "../../ui/copyText";
import { Drawer } from "../../ui/Drawer";
import { Markdown } from "../../ui/Markdown";
import { MultiPick } from "../../ui/MultiPick";
import { SelectField, TagInput, TextArea, TextField } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { useSaver } from "../../ui/useSaver";
import { useDraftGuard, useHasDraft } from "../ai/claudeDraft";
import { DraftPanel } from "../ai/DraftPanel";
import { useSamplePolicy } from "../ai/useSample";

const LANGUAGES = [{ id: "en", label: "English" }, { id: "ko", label: "한국어" }, { id: "other", label: "Other" }];

export function AnswerEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { repo, caps } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run, erase } = useSaver();
  const confirm = useConfirm();
  const toast = useToast();
  const sampleCap = useCapability(caps.sample);
  const samplePolicy = useSamplePolicy();
  const [preview, setPreview] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasDraft = useHasDraft();
  const [tailoring, setTailoring] = useState(hasDraft);
  const guard = useDraftGuard();
  const answer = recordAt(state.answers, id);
  if (!answer) {
    const { title, why } = missingRecord(state, "answers", id);
    return <Drawer open title={title} onClose={onClose}><p className="muted">{why}</p></Drawer>;
  }
  // As Claude reads it in "Tailor with Claude". It can come from a form or an import.
  const title = shown(answer.title);
  const used = answerUsage(id, Object.values(state.applications));
  /** Until then, nobody can say that no application uses this. */
  const known = maySayNone(state, "applications");
  const ro = repo.readOnly;
  const pl = settings.pickLists;
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  type AnswerPatch = Partial<Answer> | ((current: Answer) => Partial<Answer>);
  const patch = (p: AnswerPatch) => run(() => (typeof p === "function" ? repo.modify("answers", id, p) : repo.update("answers", id, p)));
  const copy = async () => {
    const ok = await copyText(answer.body);
    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); } else toast.show("Could not copy. Select the text and copy it manually.", "error");
  };
  const remove = async () => {
    if (!known || used.length) return;
    const ok = await confirm({ title: `Delete "${title}"?`, message: "This cannot be undone.", confirmLabel: "Delete" });
    if (ok && (await erase(() => repo.remove("answers", id)))) onClose();
  };
  return (
    <Drawer open wide title={title} onClose={onClose}
      closeGuard={guard.mayLeave}
      footer={<><SaveIndicator status={status} /><button type="button" className="btn danger" disabled={!known || used.length > 0 || ro} title={!known && !ro ? notAllHere(state) : used.length ? "Detach it from applications first" : undefined} onClick={() => void remove()}>Delete answer</button></>}>
      <div className="grid-2">
        <SelectField label="Kind" value={answer.kindId} options={pl.answerKinds} onChange={(v) => (v ? patch({ kindId: v }) : false)} allowEmpty={false} disabled={ro} />
        <TextField label="Title" value={answer.title} onCommit={(v) => (v.trim() ? patch({ title: v.trim() }) : false)} disabled={ro} />
        <TextField label="Question it answers" value={answer.question ?? ""} onCommit={(v) => patch({ question: opt(v) })} placeholder="Tell me about a time you…" disabled={ro} />
        <SelectField label="Language" value={answer.language} options={LANGUAGES} onChange={(v) => (v ? patch({ language: v as Answer["language"] }) : false)} allowEmpty={false} disabled={ro} />
      </div>
      <MultiPick label="Themes" options={pl.answerThemes} value={tagsOf(answer.themeIds)} onChange={(fn) => patch((cur) => ({ themeIds: fn(tagsOf(cur.themeIds)) }))} disabled={ro} />
      <TagInput label="Tags" value={tagsOf(answer.tags)} onChange={(fn) => patch((cur) => ({ tags: fn(tagsOf(cur.tags)) }))} disabled={ro} />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <button type="button" className={preview ? "btn" : "btn primary"} onClick={() => setPreview(false)} aria-pressed={!preview}>Edit</button>
          <button type="button" className={preview ? "btn primary" : "btn"} onClick={() => setPreview(true)} aria-pressed={preview}>Preview</button>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => void copy()}>Copy</button>
          {sampleCap && !samplePolicy.hidden ? <button type="button" className="btn" disabled={ro} onClick={() => setTailoring(true)}>Tailor with Claude</button> : null}
          {copied ? <span className="muted">Copied</span> : null}
        </div>
      </div>
      {preview ? <div className="section"><Markdown text={shown(answer.body)} /></div> : (
        <TextArea label="Body" rows={14} value={answer.body} onCommit={(v) => patch({ body: v })} placeholder="Markdown works: **bold**, - bullets, [links](https://…)" disabled={ro} />
      )}
      {tailoring || hasDraft ? <DraftPanel sample={sampleCap} answer={answer} onClose={() => setTailoring(false)} guard={guard} /> : null}
      <h3>{known ? `Used in ${used.length} application${used.length === 1 ? "" : "s"}` : "Used in"}</h3>
      {used.length ? <ul>{used.map((a) => <li key={a.id}><a href={`#/applications/${a.id}`}>{appLabel(state, a)}</a></li>)}</ul> : <p className="muted">{known ? "Attach it from an application's Answers tab." : notAllHere(state)}</p>}
    </Drawer>
  );
}
