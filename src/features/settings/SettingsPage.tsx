import { useState } from "react";
import { defaultSettings } from "../../domain/defaults";
import { nowIso } from "../../domain/ids";
import { isCurrency } from "../../domain/money";
import { notAllHere } from "../../domain/notLoaded";
import { resetPickLists } from "../../domain/pickLists";
import { numberIn } from "../../domain/status";
import type { Settings } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { useConfirm } from "../../ui/Confirm";
import { Field, NumberField, TextField } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useToast } from "../../ui/Toast";
import { namingChoice, useDropDown } from "../../ui/useChosen";
import { useGoOn } from "../../ui/useGoOn";
import { useSaver } from "../../ui/useSaver";
import { lockedBox, useUnsentHere } from "../../ui/useUnsent";
import { ZoneSelect } from "../../ui/ZoneSelect";
import { BackupSection } from "./BackupSection";
import { allArrived, PickListEditor } from "./PickListEditor";
import { StorageMeter } from "./StorageMeter";

export function SettingsPage() {
  const { repo, store } = useApp();
  const settings = useSettings();
  const state = useAppState(), known = allArrived(state);
  const { status, run, erase } = useSaver();
  const goOn = useGoOn();
  const confirm = useConfirm();
  const toast = useToast();
  const [fx, setFx, sendFx] = useUnsentHere("new exchange rate", { currency: "", rate: "" });
  const [fxError, setFxError] = useState<string | null>(null);
  const w = settings.priorityWeights;
  const ro = repo.readOnly;

  type SettingsPatch = Partial<Settings> | ((current: Settings) => Partial<Settings>);
  const save = (p: SettingsPatch) => run(() => repo.modifySettings((cur) => (typeof p === "function" ? p(cur) : p)));
  const homeTz = useDropDown(settings.homeTz, (chosen) => namingChoice("Home timezone", () => save({ homeTz: chosen })));
  const setWeight = (key: keyof Settings["priorityWeights"], v: number | null) => save((cur) => ({ priorityWeights: { ...cur.priorityWeights, [key]: v ?? 0 } }));
  const setCurrency = (text: string) => {
    const code = text.trim().toUpperCase() || "CAD";
    if (isCurrency(code)) return save({ displayCurrency: code });
    toast.show(`"${code}" is not a currency code, such as CAD.`, "error");
    return false;
  };
  const addFx = () => {
    const code = fx.currency.trim().toUpperCase();
    const rate = numberIn(fx.rate);
    if (!isCurrency(code) || rate === undefined || rate <= 0) {
      setFxError("Enter a currency code such as USD and a rate above 0.");
      return;
    }
    setFxError(null);
    sendFx(() => save((cur) => ({ fxRates: { ...cur.fxRates, [code]: rate } })));
  };
  const removeFx = (code: string) =>
    void save((cur) => {
      const next = { ...cur.fxRates };
      delete next[code];
      return { fxRates: next };
    });
  const reset = async () => {
    const ok = await confirm({ title: "Reset settings?", message: "Pick lists, weights, rates and cadence return to defaults. Entries of your own that a record uses stay in their lists. Your records are untouched.", confirmLabel: "Reset", typed: "RESET" });
    if (ok) void erase(() => repo.modifySettings((cur) => {
      // What an import left beside the settings goes too. Which entries are in use is looked at now, as it is written.
      const nothing = Object.fromEntries(Object.keys(cur).map((name) => [name, undefined]));
      return { ...nothing, ...defaultSettings(cur.homeTz, nowIso()), pickLists: resetPickLists(cur.pickLists, store.getState()) };
    }, { replace: true }));
  };

  return (
    <section>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Settings</h1>
        <SaveIndicator status={status} />
      </div>

      <div className="section">
        <h2>General</h2>
        <div className="grid-2">
          <Field label="Home timezone" htmlFor="home-tz">
            <ZoneSelect id="home-tz" stored={settings.homeTz} disabled={ro} {...homeTz} />
          </Field>
          <TextField label="Display currency" value={settings.displayCurrency} onCommit={setCurrency} disabled={ro} />
          <NumberField label="Follow-up cadence (days)" value={settings.followUpCadenceDays} min={1} onCommit={(v) => save({ followUpCadenceDays: v ?? 7 })} disabled={ro} />
        </div>
        <h3>Priority weights</h3>
        <div className="grid-3">
          <NumberField label="Desire weight" value={w.desire} step={0.05} min={0} onCommit={(v) => setWeight("desire", v)} disabled={ro} />
          <NumberField label="Fit weight" value={w.fit} step={0.05} min={0} onCommit={(v) => setWeight("fit", v)} disabled={ro} />
          <NumberField label="Likelihood weight" value={w.likelihood} step={0.05} min={0} onCommit={(v) => setWeight("likelihood", v)} disabled={ro} />
        </div>
      </div>

      <div className="section">
        <h2>Exchange rates to {settings.displayCurrency}</h2>
        <p className="muted">How many {settings.displayCurrency} one unit of each currency is worth. Used only for the normalized compensation column.</p>
        {Object.keys(settings.fxRates).length > 0 ? (
          <table className="table">
            <tbody>
              {Object.entries(settings.fxRates).map(([cur, rate]) => (
                <tr key={cur}>
                  <td>{cur}</td><td>{rate}</td>
                  <td><button type="button" className="btn ghost" aria-label={`Remove ${cur}`} disabled={ro} onClick={(e) => { goOn(e, { add: '[aria-label="Currency code"]' }); removeFx(cur); }}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <div className="row" style={{ marginTop: 8 }}>
          <input aria-label="Currency code" placeholder={ro ? undefined : "USD"} value={fx.currency} {...lockedBox(ro, fx.currency)} onChange={(e) => setFx((now) => ({ ...now, currency: e.target.value }))} style={{ width: 100 }} />
          <input aria-label="Rate" placeholder={ro ? undefined : "1.36"} value={fx.rate} {...lockedBox(ro, fx.rate)} onChange={(e) => setFx((now) => ({ ...now, rate: e.target.value }))} style={{ width: 120 }} />
          <button type="button" className="btn" onClick={addFx} disabled={ro}>Add rate</button>
        </div>
        {fxError ? <p className="field-hint danger-text" role="alert" aria-label="Exchange rate problem">{fxError}</p> : null}
      </div>

      <div className="section">
        <h2>Pick lists</h2>
        <p className="muted">{ro ? "The choices that the records use." : "Rename freely: records reference entries by id. Archive an entry to hide it from new selections. Entries in use cannot be deleted."}</p>
        <PickListEditor />
      </div>

      <div className="section">
        <h2>Files</h2>
        <StorageMeter />
      </div>

      <div className="section">
        <h2>Backup and restore</h2>
        <BackupSection />
      </div>

      <div className="section">
        <h2>Reset</h2>
        <button type="button" className="btn danger" onClick={() => void reset()} disabled={!known || ro} title={ro || known ? undefined : notAllHere(state)}>Reset settings to defaults</button>
      </div>
    </section>
  );
}
