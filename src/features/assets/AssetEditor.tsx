import { useEffect, useRef, useState } from "react";
import { downloadFileName, saveStoredFile, uploadDocument, validateDocument } from "../../capabilities/files";
import { assetUsage, fileOf, formatBytes, isAssetReferenced } from "../../domain/assets";
import { formatDay } from "../../domain/dates";
import { screenRate } from "../../domain/funnel";
import { appLabel, missingRecord, notAllHere, recordAt } from "../../domain/notLoaded";
import { nameOf, tagsOf } from "../../domain/stage";
import type { AssetDoc } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { asFarAsKnown, maySayNone } from "../../store/store";
import { useCapability } from "../../store/useCapability";
import { useConfirm } from "../../ui/Confirm";
import { Drawer } from "../../ui/Drawer";
import { MultiPick } from "../../ui/MultiPick";
import { SelectField, TextArea, TextField } from "../../ui/fields";
import { giveFocusBack } from "../../ui/giveFocusBack";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { useSaver } from "../../ui/useSaver";
import { useFileStatus } from "./useFileStatus";

export function AssetEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { repo, caps } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const assets = useCapability(caps.assets);
  const downloads = useCapability(caps.downloads);
  const { status, run, erase } = useSaver();
  const confirm = useConfirm();
  const toast = useToast();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Whether the file is on its way out. Its button stays until the storage has answered. */
  const isLeaving = useRef(false);
  /** How often the storage has answered to that. */
  const [answers, setAnswers] = useState(0);
  // The button goes with the file, and a browser puts the focus nowhere then. Safari gives none to a button that was pressed with
  // the mouse, so there the record has it. The box for the next file gets it, and without that box the record. Somebody who has
  // gone on to another box meanwhile stays there.
  useEffect(() => {
    if (answers > 0 && (document.activeElement ?? document.body).matches("body, .drawer")) giveFocusBack(fileInput.current);
  }, [answers]);
  const asset = recordAt(state.assets, id);
  const file = asset && fileOf(asset);
  const fileStatus = useFileStatus(file?.assetId);
  if (!asset) {
    const { title, why } = missingRecord(state, "assets", id);
    return <Drawer open title={title} onClose={onClose}><p className="muted">{why}</p></Drawer>;
  }

  const apps = Object.values(state.applications);
  const usage = assetUsage(id, apps);
  const referenced = isAssetReferenced(id, apps);
  /** Until then, nobody can say that no application uses this. */
  const known = maySayNone(state, "applications");
  const ro = repo.readOnly;
  const pl = settings.pickLists;
  const screened = screenRate(usage.asResume, settings);
  type AssetPatch = Partial<AssetDoc> | ((current: AssetDoc) => Partial<AssetDoc>);
  const patch = (p: AssetPatch) => run(() => (typeof p === "function" ? repo.modify("assets", id, p) : repo.update("assets", id, p)));

  const onPick = async (file: File | undefined) => {
    setProblem(null);
    if (!file || !assets) return;
    const invalid = validateDocument(file);
    if (invalid) { setProblem(invalid); return; }
    setBusy(true);
    try {
      const stored = await uploadDocument(assets, file);
      await patch({ file: stored });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not upload the file.");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };
  /** The /_blob/ path resolves only inside the artifact frame, so the file is fetched here and
   * offered through the downloads capability instead of opened in a new tab. */
  const download = async () => {
    if (!file || !downloads) return;
    setSaving(true);
    try {
      if (await saveStoredFile(downloads, file)) toast.show(`Saved ${downloadFileName(file.fileName)}.`, "success");
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Could not save the file.", "error");
    } finally {
      setSaving(false);
    }
  };
  const removeFile = async () => {
    if (!file || isLeaving.current) return;
    const ok = await confirm({ title: "Remove this file?", message: `${file.assetId ? `${file.fileName} is deleted from storage.` : `Only its name is stored here, ${file.fileName}.`} The asset record stays.`, confirmLabel: "Remove" });
    if (!ok) return;
    isLeaving.current = true;
    const isGone = await patch({ file: undefined });
    isLeaving.current = false;
    setAnswers((n) => n + 1);
    if (isGone && file.assetId) {
      try { await assets?.delete(file.assetId); } catch { toast.show("The file record was cleared but storage could not delete it yet.", "error"); }
    }
  };
  const removeRecord = async () => {
    if (!known || referenced) return;
    const ok = await confirm({ title: `Delete ${nameOf(asset)}?`, message: file?.assetId ? "Its file is deleted from storage too. This cannot be undone." : "This cannot be undone.", confirmLabel: "Delete" });
    if (!ok) return;
    if (!(await erase(() => repo.remove("assets", id)))) return;
    if (file?.assetId) {
      try { await assets?.delete(file.assetId); } catch { toast.show("The record was deleted but storage could not delete its file yet.", "error"); }
    }
    onClose();
  };

  return (
    <Drawer open title={nameOf(asset)} onClose={onClose}
      footer={<><SaveIndicator status={status} /><button type="button" className="btn danger" disabled={!known || referenced || ro || (!!file && assets === undefined)} title={!known && !ro ? notAllHere(state) : referenced ? "Unlink it from applications first" : undefined} onClick={() => void removeRecord()}>Delete asset</button></>}>
      <div className="grid-2">
        <SelectField label="Kind" value={asset.kindId} options={pl.assetKinds} onChange={(v) => (v ? patch({ kindId: v }) : false)} allowEmpty={false} disabled={ro} />
        <TextField label="Name" value={asset.name} onCommit={(v) => (v.trim() ? patch({ name: v.trim() }) : false)} disabled={ro} />
        <TextField label="Version" value={asset.version} onCommit={(v) => patch({ version: v.trim() || "v1" })} disabled={ro} />
      </div>
      <MultiPick label="Target countries" options={pl.countries} value={tagsOf(asset.targetCountryIds)} onChange={(fn) => patch((cur) => ({ targetCountryIds: fn(tagsOf(cur.targetCountryIds)) }))} disabled={ro} />
      <MultiPick label="Target role families" options={pl.roleFamilies} value={tagsOf(asset.targetRoleFamilyIds)} onChange={(fn) => patch((cur) => ({ targetRoleFamilyIds: fn(tagsOf(cur.targetRoleFamilyIds)) }))} disabled={ro} />

      <div className="section">
        <h3>File</h3>
        {file ? (
          <div className="row">
            <span>{file.fileName} <span className="muted">{file.sizeBytes ? `· ${formatBytes(file.sizeBytes)} ` : null}{file.uploadedAt ? `· uploaded ${formatDay(file.uploadedAt)}` : null}</span></span>
            {!file.assetId ? null : downloads ? (
              <button type="button" className="btn" disabled={saving} onClick={() => void download()}>Download file</button>
            ) : downloads === null ? (
              <span className="muted">Saving files is not available in this view.</span>
            ) : null}
            {!file.assetId || fileStatus === "missing" ? <span className="chip chip-red">file missing</span> : null}
            {assets ? <button type="button" className="btn ghost" onClick={() => void removeFile()} disabled={ro}>Remove file</button> : null}
          </div>
        ) : assets === null ? (
          <p className="muted">File uploads are not available in this view.</p>
        ) : (
          <div className="row">
            <input ref={fileInput} aria-label="Upload file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" disabled={busy || ro || assets === undefined} onChange={(e) => void onPick(e.target.files?.[0])} />
            {busy ? <span className="muted">Uploading…</span> : null}
          </div>
        )}
        {problem ? <p className="field-hint danger-text" role="alert">{problem}</p> : null}
        <p className="field-hint">PDF for documents (export Word files to PDF first); PNG, JPEG or WebP for portfolio previews. 20 MB per file.</p>
      </div>

      <TextArea label="Changelog" rows={4} value={asset.changelog} onCommit={(v) => patch({ changelog: v })} placeholder="What changed in this version and why" disabled={ro} />
      <TextArea label="Notes" rows={4} value={asset.notes} onCommit={(v) => patch({ notes: v })} disabled={ro} />

      <h3>Used by</h3>
      {usage.asResume.length + usage.asCoverLetter.length === 0 ? <p className="muted">{known ? "No application uses this yet. Pick it as the resume or cover letter on an application." : notAllHere(state)}</p> : (
        <ul>
          {usage.asResume.map((a) => <li key={`r-${a.id}`}><a href={`#/applications/${a.id}`}>{appLabel(state, a)}</a> <span className="muted">· resume</span></li>)}
          {usage.asCoverLetter.map((a) => <li key={`c-${a.id}`}><a href={`#/applications/${a.id}`}>{appLabel(state, a)}</a> <span className="muted">· cover letter</span></li>)}
        </ul>
      )}
      {screened ? <p className="muted">{asFarAsKnown(state, `Screen-rate ${Math.round(screened.rate * 100)}%: ${screened.reached} of ${usage.asResume.length} applications using this resume reached Screening.`, "applications")}</p> : null}
    </Drawer>
  );
}
