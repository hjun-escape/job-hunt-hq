import { useRef, useState } from "react";
import { buildRequirementsPrompt, cutNote, parseRequirements, shown, type Requirements } from "../../capabilities/ai";
import type { SampleLike } from "../../capabilities/types";
import type { Application } from "../../domain/types";
import { copyText } from "../../ui/copyText";
import { useToast } from "../../ui/Toast";
import type { PatchApp } from "../applications/ApplicationDetail";
import { useSample } from "./useSample";

/** Spec §6 "Extract requirements": sample.json → checklist the user can copy or append to the notes. */
export function RequirementsPanel({ app, patch, sample: sampleCapability, disabled }: { app: Application; patch: PatchApp; sample: SampleLike | null | undefined; disabled?: boolean }) {
  const sample = useSample(sampleCapability);
  const toast = useToast();
  const [reqs, setReqs] = useState<Requirements | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [shapeError, setShapeError] = useState<string | null>(null);
  /** The list that this panel has put into the notes last. The page can still show them without it. */
  const added = useRef<string | null>(null);
  const jd = shown(app.jobDescription);
  if (!sample.available || !jd) return null;
  const busy = sample.phase === "thinking" || sample.phase === "streaming";
  const note = cutNote(jd);
  const extract = async () => {
    setShapeError(null);
    const data = await sample.runJson<unknown>(buildRequirementsPrompt(jd), { modelTier: "quick" });
    if (data == null) return;
    const parsed = parseRequirements(data);
    if (!parsed) { setShapeError("Claude answered in an unexpected shape. Try again."); return; }
    setReqs(parsed);
    setChecked([]);
  };
  // One line each: that is how the list is found again in the notes.
  const line = (r: string, nice = "") => `- [${checked.includes(r) ? "x" : " "}] ${nice}${r.replace(/\s+/g, " ")}`;
  const markdown = () => !reqs ? "" : [...reqs.must.map((r) => line(r)), ...reqs.nice.map((r) => line(r, "(nice) "))].join("\n");
  const toggle = (r: string, on: boolean) => setChecked((cur) => (on ? [...cur, r] : cur.filter((x) => x !== r)));
  const copy = async () => { if (await copyText(markdown())) toast.show("Checklist copied.", "success"); else toast.show("Could not copy.", "error"); };
  /** The heading and the lines with a box right below it, however their lines end. Whatever comes after them is the person's own. */
  const REQ_BLOCK = /^## Requirements(?:\r?\n- \[[ xX]\] [^\r\n]*)*$/gm;
  // The notes are not on this tab, so what another window has written there stays: only a list that the page has, or that is from
  // here, makes room for the new one.
  const append = () => void patch((cur) => {
    const block = `## Requirements\n${markdown()}`;
    const old = [...cur.notes.matchAll(REQ_BLOCK)].filter(([held]) => app.notes.includes(held) || held === added.current).at(-1);
    added.current = block;
    // What stands before the old list and after it stays as it was.
    return { notes: old === undefined ? `${cur.notes.trimEnd()}\n\n${block}\n`.trimStart() : `${cur.notes.slice(0, old.index)}${block}${cur.notes.slice(old.index + old[0].length)}` };
  }, { replace: ["notes"] });
  return (
    <div className="ai-panel">
      <div className="row">
        <button type="button" className="btn" onClick={() => void extract()} disabled={disabled || busy || sample.disabledUntil > Date.now()}>Extract requirements</button>
        <span className="muted" aria-live="polite">{busy ? "Thinking…" : ""}</span>
        {note ? <span className="field-hint">{note}</span> : null}
      </div>
      {sample.error || shapeError ? <p className="field-hint danger-text" role="alert">{sample.error ?? shapeError}</p> : null}
      {reqs ? (
        <div>
          {(["must", "nice"] as const).map((group) => (
            <div key={group}>
              <h4>{group === "must" ? "Must have" : "Nice to have"}</h4>
              {reqs[group].length === 0 ? <p className="muted">None listed.</p> : reqs[group].map((r) => (
                <label key={r} className="row"><input type="checkbox" aria-label={r} checked={checked.includes(r)} onChange={(e) => toggle(r, e.target.checked)} /> {r}</label>
              ))}
            </div>
          ))}
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn" onClick={() => void copy()}>Copy as checklist</button>
            {reqs.must.length + reqs.nice.length > 0 ? <button type="button" className="btn" onClick={append} disabled={disabled}>Append to notes</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
