import { useContext, useRef, useState } from "react";
import { saveText } from "../../capabilities/downloads";
import { buildBackup, inWords, leftOutOf, leftOutSays, missingIn, partsAre, planRestore, validateBackup, type Backup, type RestoreMode, type RestoreStep } from "../../domain/backup";
import { collectionCsv } from "../../domain/csv";
import { nowIso } from "../../domain/ids";
import { notAllHere } from "../../domain/notLoaded";
import { COLLECTIONS, type CollectionName } from "../../domain/types";
import { useApp, useAppState, useProfile, useSettings } from "../../store/context";
import { runRestore, type RestoreProgress } from "../../store/restore";
import { useCapability } from "../../store/useCapability";
import { useConfirm } from "../../ui/Confirm";
import { Field } from "../../ui/fields";
import { useToast } from "../../ui/Toast";
import { UnsentContext } from "../../ui/useUnsent";

const NOT_COMPLETE = "The tracker is not loaded yet, so a backup would not be complete.";
/** A full restore deletes the records that the page has. One that has not come in yet, nobody would delete. */
const SOME_STAY = "The tracker is not loaded yet, so some records would stay.";
const RESTORING = "A restore is running, so an export would not be complete.";
const LABELS: Record<CollectionName, string> = { applications: "Applications", companies: "Companies", contacts: "Contacts", assets: "Assets", answers: "Answers", interviews: "Interviews", prep: "Prep" };
const ONE: Record<CollectionName, string> = { applications: "application", companies: "company", contacts: "contact", assets: "asset", answers: "answer", interviews: "interview", prep: "prep item" };
/** What the records of a list are called when there are many: like the list, but for "prep". */
const manyOf = (c: CollectionName) => (c === "prep" ? "prep items" : c);

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ""));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}
/** The place in the app of what this step writes or deletes. */
const placeOf = (step: RestoreStep) => ("collection" in step ? `/${step.collection}/${step.kind === "delete" ? step.id : step.doc.id}` : `/${step.kind}`);
/** The lists that a restore of this file writes: what it leaves out is not counted, though something may stand there. */
const listsOf = (b: Backup) => COLLECTIONS.filter((c) => !leftOutOf(b).includes(c));
/** Whether a restore of this file leaves a list alone. The profile is no list. */
const sparesAList = (b: Backup) => listsOf(b).length < COLLECTIONS.length;
/** The name of the second choice, and of the question that follows it. */
const replaceWhat = (b: Backup) => (sparesAList(b) ? "Replace the lists in this file" : "Replace everything");
const summary = (b: Backup) => listsOf(b).map((c) => `${(b[c] as unknown[]).length} ${c}`).join(", ");

export function BackupSection() {
  const { repo, store, caps } = useApp();
  const downloads = useCapability(caps.downloads);
  const state = useAppState();
  const settings = useSettings();
  const profile = useProfile();
  const toast = useToast();
  const confirm = useConfirm();
  const unsent = useContext(UnsentContext);
  const missing = missingIn({ ...state, profile });
  const toExport = COLLECTIONS.filter((c) => !missing.includes(c));
  const [chosenCsv, setCsvCollection] = useState<CollectionName>("applications");
  // The last record of the chosen list may go while the page is open, and the list with it.
  const csvCollection = toExport.includes(chosenCsv) ? chosenCsv : toExport[0];
  // The store knows of a restore also after this page was left and opened again.
  const busy = state.restoring;
  /** What a file lacks, a restore of it with "Replace everything" deletes. So there is none before the storage itself has
   * answered for all that this person gets, and none while a restore is on its way. */
  const complete = state.settledOnServer.settings && state.settledOnServer.profile && toExport.every((c) => state.fromServer[c]);
  const noBackup = busy ? RESTORING : complete ? undefined : NOT_COMPLETE;
  const noReplacing = complete ? undefined : SOME_STAY;
  const noCsv = busy ? RESTORING : state.fromServer[csvCollection] ? undefined : notAllHere(state);
  const [pending, setPending] = useState<{ backup: Backup; fileName: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [progress, setProgress] = useState<RestoreProgress | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const stamp = () => nowIso().slice(0, 10);

  const download = async (filename: string, text: string) => {
    if (!downloads) return;
    try {
      if (await saveText(downloads, filename, text)) toast.show(`Saved ${filename}.`, "success");
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Could not save the file.", "error");
    }
  };
  const downloadBackup = () => {
    if (noBackup) return;
    const backup = buildBackup({ ...state, settings, profile }, nowIso());
    return download(`job-hunt-hq-${leftOutOf(backup).length ? "partial-" : ""}backup-${stamp()}.json`, JSON.stringify(backup, null, 2));
  };
  const downloadCsv = () => !noCsv && download(`job-hunt-hq-${csvCollection}-${stamp()}.csv`, collectionCsv(Object.values(state[csvCollection])));

  const onPick = async (file: File | undefined) => {
    setProblems([]);
    setPending(null);
    if (!file) return;
    let raw: unknown;
    try {
      raw = JSON.parse(await readFileText(file));
    } catch {
      setProblems(["The file is not valid JSON."]);
      return;
    }
    const v = validateBackup(raw);
    if (!v.ok) setProblems(v.problems);
    else setPending({ backup: v.backup, fileName: file.name });
  };

  const restore = async () => {
    if (!pending || busy) return;
    if (mode === "replace") {
      const goes = sparesAList(pending.backup) ? inWords(listsOf(pending.backup).map((c) => ONE[c])) : "record";
      const ok = await confirm({ title: `${replaceWhat(pending.backup)}?`, message: `Every current ${goes} is deleted, then the backup is written. Uploaded files stay in storage. Type REPLACE to continue.`, confirmLabel: "Replace", typed: "REPLACE" });
      if (!ok) return;
    }
    const steps = planRestore(pending.backup, store.getState(), mode);
    const writes = steps.filter((s) => s.kind !== "delete").length;
    setProgress({ done: 0, total: steps.length });
    try {
      const restoring = runRestore(repo, steps, { onProgress: setProgress });
      if (mode === "replace") unsent.erase(steps.map(placeOf), restoring.then((r) => r.written + r.deleted, () => 0));
      const r = await restoring;
      if (r.stopped === "quota_exceeded") toast.show(`Storage is full: wrote ${r.written} of ${writes} documents before stopping.`, "error");
      else if (r.stopped === "error") toast.show(`Restore stopped after ${r.written} of ${writes} documents: ${r.error}`, "error");
      else toast.show(`Restored ${r.written} documents${r.deleted ? ` and deleted ${r.deleted}` : ""}.`, "success");
      setPending(null);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Restore failed.", "error");
    } finally {
      setProgress(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const left = pending ? leftOutOf(pending.backup) : [];
  return (
    <div>
      <h3>Export</h3>
      {downloads === undefined ? <p className="muted">Checking downloads…</p> : downloads === null ? <p className="muted">Downloads are not available in this view, so export is hidden.</p> : (
        <div className="row" style={{ alignItems: "end" }}>
          <button type="button" className="btn primary" disabled={!!noBackup} title={noBackup} onClick={() => void downloadBackup()}>Download backup (JSON)</button>
          <Field label="Collection to export" htmlFor="csv-collection">
            <select id="csv-collection" value={csvCollection} onChange={(e) => setCsvCollection(e.target.value as CollectionName)}>
              {toExport.map((c) => <option key={c} value={c}>{LABELS[c]}</option>)}
            </select>
          </Field>
          <button type="button" className="btn" disabled={!!noCsv} title={noCsv} onClick={() => void downloadCsv()}>Export CSV</button>
        </div>
      )}
      <p className="muted">{missing.length ? `An export holds the records you can see${missing.includes("profile") ? " and the settings" : ", the settings and the profile"}. ${partsAre(missing)} hidden from you.`
        : "The backup holds every record, your settings and profile. Uploaded files are not included; their ids are."}</p>

      <h3>Restore</h3>
      <Field label="Restore from backup" htmlFor="restore-file" hint={busy ? "A restore is running." : "A backup JSON downloaded from this app."}>
        <input id="restore-file" ref={fileInput} type="file" accept=".json,application/json" disabled={repo.readOnly || busy} onChange={(e) => void onPick(e.target.files?.[0])} />
      </Field>
      {problems.length ? (
        <ul className="problems" role="alert" aria-label="Backup problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
      ) : null}
      {pending ? (
        <div className="section">
          <p>{pending.fileName}: {summary(pending.backup)}. Exported {String(pending.backup.exportedAt ?? "").slice(0, 10)}.</p>
          {left.length ? <p>{leftOutSays(pending.backup)}</p> : null}
          <div className="row" role="radiogroup" aria-label="Restore mode">
            <label className="row"><input type="radio" name="restore-mode" checked={mode === "merge"} onChange={() => setMode("merge")} /> Merge into current data</label>
            <label className="row" title={noReplacing}><input type="radio" name="restore-mode" checked={mode === "replace"} disabled={!complete} title={noReplacing} onChange={() => { if (complete) setMode("replace"); }} /> {replaceWhat(pending.backup)}</label>
          </div>
          <p className="muted">Merge writes every record in the file over any current record with the same id. {sparesAList(pending.backup) ? `Replace also deletes current ${inWords(listsOf(pending.backup).map(manyOf))} that the file does not contain.` : "Replace also deletes current records the file does not contain."} {left.includes("profile") ? "Settings" : "Settings and profile"} come from the file; {left.length ? "" : "in merge mode, "}pick-list entries you added since the backup are kept.</p>
          <button type="button" className={mode === "replace" ? "btn danger" : "btn primary"} onClick={() => void restore()} disabled={busy || repo.readOnly}>Restore</button>
          {progress ? <p aria-live="polite">{progress.done} of {progress.total} steps done</p> : null}
        </div>
      ) : null}
    </div>
  );
}
