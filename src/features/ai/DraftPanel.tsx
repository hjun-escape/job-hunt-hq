import { useEffect, useState } from "react";
import { buildDraftPrompt, cutNote, profileSummary, shown } from "../../capabilities/ai";
import type { SampleLike } from "../../capabilities/types";
import { isOnItsWay } from "../../domain/notLoaded";
import type { Answer, Application } from "../../domain/types";
import { useApp, useAppState, useProfile } from "../../store/context";
import { whenEmpty } from "../../store/store";
import { useConfirm } from "../../ui/Confirm";
import { Field } from "../../ui/fields";
import { useToast } from "../../ui/Toast";
import { useSaver } from "../../ui/useSaver";
import { useUnsentHere } from "../../ui/useUnsent";
import { DRAFT, type DraftGuard } from "./claudeDraft";
import { useSample } from "./useSample";

interface Props {
  app?: Application;
  answer?: Answer;
  sample: SampleLike | null | undefined;
  onClose: () => void;
  guard: DraftGuard;
}

interface Form {
  question: string;
  language: "en" | "ko";
  length: "short" | "medium" | "long";
  includeJd: boolean;
  includeProfile: boolean;
  ticked: string[];
  /** `null` until the first draft is asked for. A draft that the person has emptied is still one. */
  text: string | null;
  /** The person has changed the text since Claude wrote it. */
  edited: boolean;
}

/** The question as the prompt has it. In one line, as its box is: a browser takes a line break out of it, and two words
 * would become one. */
const askedIn = (question: string) => shown(question).replace(/\n+/g, " ");

/** Spec §6 "Draft answer": explicit click, streamed into an editable textarea, save/attach/discard. Inline so no dialog nests inside a drawer.
 * All that is filled in stays with its application or answer until it is saved or discarded. */
export function DraftPanel({ app, answer, sample: sampleCapability, onClose, guard: { writing } }: Props) {
  const { repo } = useApp();
  const state = useAppState();
  const profile = useProfile();
  const confirm = useConfirm();
  const toast = useToast();
  const { run } = useSaver();
  const company = shown(app && state.companies[app.companyId]?.name) || "the company";
  const jobDescription = shown(app?.jobDescription);
  const blank: Form = {
    question: answer?.question ?? answer?.title ?? "", language: answer?.language === "ko" ? "ko" : "en", length: "medium",
    includeJd: !!jobDescription, includeProfile: true, ticked: answer ? [answer.id] : (app?.answerIds ?? []), text: null, edited: false,
  };
  const [form, setForm] = useUnsentHere(DRAFT, blank);
  // Kept like the draft, which can come back before its save has landed.
  const [saving, setSaving] = useUnsentHere(`${DRAFT} saving`, false);
  const change = (part: Partial<Form>) => setForm((now) => ({ ...now, ...part }));
  const { question, language, length, includeJd, includeProfile, ticked } = form;
  const asked = askedIn(question);
  /** The person is typing the question. Its box shows `asked` once it is left, and not with each key: a half-space is
   * only right once a letter follows. In another window or tab they have not left it: they may come back and type on. */
  const [typing, setTyping] = useState(false);
  const text = form.text ?? "";
  const sample = useSample(sampleCapability, [text, (next) => change({ text: next })]);
  const bank = Object.values(state.answers).sort((a, b) => a.title.localeCompare(b.title));
  const busy = sample.phase === "thinking" || sample.phase === "streaming";
  const isCompanyComing = isOnItsWay(state, "companies", app?.companyId);
  /** Why Draft is held back, else empty: Claude would write a poorer text without what has not come in yet. */
  const waits = ticked.some((id) => isOnItsWay(state, "answers", id)) ? (state.readOnly ? "The ticked answers could not be loaded." : "Waiting for the ticked answers.")
    : isCompanyComing ? (state.readOnly ? "The company could not be loaded." : "Waiting for the company.") : "";
  // Without a question the company gives the new answer its title.
  const canSave = !!text.trim() && !busy && !repo.readOnly && !saving && !(isCompanyComing && !asked);

  const draftInput = {
    question: asked, company, role: app?.title ?? "the role",
    jobDescription: includeJd ? jobDescription : undefined,
    sources: ticked.map((id) => state.answers[id]).filter((a): a is Answer => !!a).map((a) => ({ title: a.title, body: a.body })),
    profileSummary: includeProfile ? profileSummary(profile) : undefined,
    language, length,
  };
  const prompt = buildDraftPrompt(draftInput);
  const promptBytes = new TextEncoder().encode(prompt).length;
  const note = includeJd ? cutNote(jobDescription) : undefined;
  const overBy = sample.maxPromptBytes != null ? promptBytes - sample.maxPromptBytes : 0;

  const discard = () => { sample.reset(); setForm(blank); };
  useEffect(() => {
    writing.current = busy ? discard : null;
    return () => { writing.current = null; };
  });

  const draft = async () => {
    if (form.edited && text.trim() && !(await confirm({ title: "Replace your edits?", message: "Drafting again discards the changes you made to this text.", confirmLabel: "Replace" }))) return;
    change({ edited: false });
    setTyping(false);
    void sample.run(prompt, { cache: false });
  };

  const save = (attach: boolean) => {
    setSaving(true);
    void run(() => store(attach)).then(() => setSaving(false));
  };
  const store = async (attach: boolean) => {
    const title = asked || `Draft for ${company}`;
    const created = await repo.createAnswer({ kindId: "answer", title, ...(asked ? { question: asked } : {}), body: text, language });
    if (attach && app) await repo.modify("applications", app.id, (cur) => ({ answerIds: cur.answerIds.includes(created.id) ? cur.answerIds : [...cur.answerIds, created.id] }));
    toast.show(attach ? "Saved to the bank and attached." : "Saved to the bank.", "success");
    // What was typed meanwhile is not in that answer, so it stays.
    setForm((now) => (now === form ? blank : now));
    onClose();
  };

  return (
    <section className="section ai-panel" aria-label="Draft with Claude" onKeyDown={(e) => { if (e.key === "Escape" && busy) e.stopPropagation(); }}>
      <div className="row" style={{ justifyContent: "space-between" }}><h3>Draft with Claude</h3><span className="muted">Uses your own Claude usage; nothing is sent until you click Draft.</span></div>
      <Field label="Question to answer" htmlFor="ai-question">
        <input id="ai-question" value={typing ? question : asked} onChange={(e) => { setTyping(true); change({ question: e.target.value }); }}
          onBlur={(e) => { if (document.activeElement !== e.target) setTyping(false); }} placeholder="Why do you want to work here?" disabled={busy} />
      </Field>
      <div className="grid-3">
        <Field label="Output language" htmlFor="ai-language">
          <select id="ai-language" value={language} onChange={(e) => change({ language: e.target.value as Form["language"] })} disabled={busy}><option value="en">English</option><option value="ko">한국어</option></select>
        </Field>
        <Field label="Target length" htmlFor="ai-length">
          <select id="ai-length" value={length} onChange={(e) => change({ length: e.target.value as Form["length"] })} disabled={busy}><option value="short">Short (~120 words)</option><option value="medium">Medium (~250 words)</option><option value="long">Long (~450 words)</option></select>
        </Field>
        <div className="field">
          {jobDescription ? <label className="row"><input type="checkbox" checked={includeJd} onChange={(e) => change({ includeJd: e.target.checked })} disabled={busy} /> Include job description</label> : null}
          {note ? <span className="field-hint">{note}</span> : null}
          <label className="row"><input type="checkbox" checked={includeProfile} onChange={(e) => change({ includeProfile: e.target.checked })} disabled={busy} /> Include background summary</label>
        </div>
      </div>
      <fieldset className="field">
        <legend className="field-label">Sources from the bank</legend>
        {bank.length === 0 ? <p className="muted">{whenEmpty(state, "answers", "The bank is empty; Claude will only use the job description and your background.")}</p> : bank.map((a) => (
          <label key={a.id} className="row">
            <input type="checkbox" aria-label={`Use ${shown(a.title)}`} checked={ticked.includes(a.id)} disabled={busy}
              onChange={(e) => change({ ticked: e.target.checked ? [...ticked, a.id] : ticked.filter((x) => x !== a.id) })} />
            {shown(a.title)}
          </label>
        ))}
      </fieldset>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void draft()} disabled={!sample.available || !asked || busy || sample.rateLimited || overBy > 0 || !!waits}>Draft</button>
        {busy ? <button type="button" className="btn" onClick={sample.stop}>Stop</button> : null}
        <span className="muted" aria-live="polite">{sample.phase === "thinking" ? "Thinking…" : sample.phase === "streaming" ? "Writing…" : waits !== "" ? waits : sample.truncated ? "Cut short — ask for a shorter answer." : ""}</span>
      </div>
      {overBy > 0 ? <p className="field-hint danger-text" role="status">{`Prompt is ${Math.ceil(overBy / 1024)} KB over the limit — untick sources or shorten the job description.`}</p> : null}
      {sampleCapability !== undefined && !sample.available ? <p className="muted">Claude drafting is not available in this view.</p> : null}
      {sample.error ? <p className="field-hint danger-text" role="alert">{sample.error}</p> : null}
      {form.text !== null ? (
        <Field label="Draft" htmlFor="ai-draft" hint="Edit freely. It stays here until you save or discard it, or reload the page.">
          <textarea id="ai-draft" rows={12} value={text} readOnly={busy} onChange={(e) => change({ text: e.target.value, edited: true })} />
        </Field>
      ) : null}
      <div className="row">
        <button type="button" className="btn primary" disabled={!canSave} onClick={() => save(false)}>Save as new answer</button>
        {app ? <button type="button" className="btn" disabled={!canSave} onClick={() => save(true)}>Attach to application</button> : null}
        <button type="button" className="btn ghost" onClick={() => { discard(); onClose(); }}>Discard</button>
        <span className="muted">{saving ? "Saving…" : ""}</span>
      </div>
    </section>
  );
}
