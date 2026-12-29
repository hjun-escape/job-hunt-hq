import { useId, useMemo, type CSSProperties } from "react";
import { useAtEntry } from "../../app/wayBack";
import { openStages } from "../../domain/funnel";
import { withNotLoaded } from "../../domain/notLoaded";
import { isSent, stageRules, textOf } from "../../domain/stage";
import { shareOf, shareWords, shownStages, splitBy, stageCounts, stageSentence, type SplitRow, type StageCount } from "../../domain/stageCounts";
import type { Application, AssetDoc, Settings } from "../../domain/types";
import { useAppState, useSettings } from "../../store/context";
import { arrived, asFarAsKnown } from "../../store/store";

/** With more stages than this, their names no longer fit side by side. */
const SIDE_BY_SIDE = 9;

type By = "all" | "channel" | "resume";
const CHOICES: Record<By, string> = { all: "All", channel: "By channel", resume: "By resume" };

/** What stands right behind the number of those who got to a stage: ", 40%". */
const shareAfter = ({ share }: StageCount): string => (share === null ? "" : `, ${shareWords(share)}`);

/** Every stage once. All of it is read on the link, so what stands beside that is only to be seen. `total`: all applications,
 * which a full bar stands for, and there is one at least. `ofWhom`: whom a share is of. */
function Stages({ stages, total, ofWhom }: { stages: StageCount[]; total: number; ofWhom: string }) {
  return (
    <ol className="d-stages" role="list">
      <li className="d-stages-head" aria-hidden="true">
        <span className="d-name" /><span className="d-now">Now</span><span className="d-bar" /><span className="d-got">Got this far</span>
      </li>
      {stages.map((stage) => {
        const { id, label, now, got } = stage, share = shareAfter(stage);
        const words = `${label}, ${now} now, ${got} got this far${share && `${share} ${ofWhom}`}`;
        return (
          <li key={id} className={now > 0 ? "d-stage" : "d-stage d-zero"}>
            <a className="d-name" href={`#/applications?status=${encodeURIComponent(id)}`} aria-label={words}>{label}</a>
            <span className="d-now" aria-hidden="true">{now}</span>
            <span className="d-bar" aria-hidden="true"><i style={{ width: `${(got * 100) / total}%` }} /></span>
            <span className="d-got" aria-hidden="true">{got}{share}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The ids of the open stages from Applied on. None where that one was deleted. */
function sentStages(settings: Settings): Set<string> {
  const { applied } = stageRules(settings);
  return new Set(openStages(settings).filter((stage) => applied && isSent(stage, applied)).map(({ id }) => id));
}

/** The stages a row got to, for a narrow window: "Applied (10), Screening (4, 40%)". Those before Applied say little, so they are
 * named only where nobody got to one of `sent`. A name can hold a number or a comma, so what belongs to it stands in brackets,
 * which no end of a line takes apart. */
function lineOf({ stages }: SplitRow, sent: Set<string>): string {
  const reached = stages.filter(({ got }) => got > 0), later = reached.filter(({ id }) => sent.has(id));
  const numbers = (stage: StageCount) => ` (${stage.got}${shareAfter(stage)})`.replace(/ /g, "\u00a0");
  return (later.length > 0 ? later : reached).map((stage) => stage.label + numbers(stage)).join(", ") || "0 at every stage";
}

/** One row for each channel or resume, as a table and as one line of text each. The stylesheet shows one of the two. */
function Split({ title, stages, rows, sent }: { title: string; stages: StageCount[]; rows: SplitRow[]; sent: Set<string> }) {
  return (
    <>
      <table className="d-split">
        <thead><tr><th scope="col">{title}</th>{stages.map(({ id, label }) => <th key={id} scope="col">{label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.label}</th>
              {row.stages.map((stage) => <td key={stage.id} className={stage.got > 0 ? undefined : "d-zero"}><b>{stage.got}</b>{shareAfter(stage)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="d-split-list" role="list">
        {rows.map((row) => <li key={row.id}><b>{row.label}</b><br /><span className="muted">{lineOf(row, sent)}</span></li>)}
      </ul>
    </>
  );
}

/** What the numbers say, before the sentence that counts the applications. What a share is of is said only where one shows. */
function explain(by: By, numbers: StageCount[], ofWhom: ReturnType<typeof shareOf>): string {
  const hasShare = numbers.some(({ share }) => share !== null);
  if (by === "all") return hasShare ? `Shares are ${ofWhom}. ` : "";
  if (!hasShare) return "How many got this far. ";
  return `How many got this far, and ${ofWhom === "of all" ? "the share of all in that row" : "their share of those applied"}. `;
}

/** One id for all resumes that have not come in yet. No record has it: the storage takes no id with a space. */
const NOT_LOADED = "not loaded";

/** The applications and the resumes while the browser's own copy can lack one. Which of those that it lacks was deleted is not
 * known, but for `gone`, which this page saw go, and none has a name to tell it by, so they share a row. */
function resumesSoFar(apps: Application[], assets: Record<string, AssetDoc>, gone: ReadonlySet<string>): [Application[], Record<string, AssetDoc>] {
  const isComing = (id: string) => id !== "" && !assets[id] && !gone.has(id);
  const known = apps.map((app) => (isComing(textOf(app.resumeAssetId)) ? { ...app, resumeAssetId: NOT_LOADED } : app));
  return [known, withNotLoaded(assets, [NOT_LOADED], "Resume not loaded")];
}

/** How far the applications got: of all of them, or of each channel or each resume. */
export function StageSection() {
  const state = useAppState();
  const { applications, assets, canEdit, fromServer, gone } = state;
  const settings = useSettings();
  const title = useId(), radios = useId();
  const [by, choose] = useAtEntry<By>("dashboard stages for", "all");
  // Resumes are hidden from somebody who may only look. Before they have arrived, each would read as deleted.
  const choices: By[] = canEdit && arrived(state, "assets") ? ["all", "channel", "resume"] : ["all", "channel"];

  const apps = useMemo(() => Object.values(applications), [applications]);
  const stages = useMemo(() => stageCounts(apps, shownStages(apps, settings), settings), [apps, settings]);
  const rows = useMemo(() => {
    if (by === "all") return [];
    const [known, resumes] = by === "channel" || fromServer.assets ? [apps, assets] : resumesSoFar(apps, assets, gone.assets);
    return splitBy(known, settings, by, resumes);
  }, [apps, settings, by, assets, fromServer.assets, gone.assets]);
  const ofWhom = shareOf(settings);

  return (
    <section
      className={stages.length > SIDE_BY_SIDE ? "d-group d-tall" : "d-group"}
      style={{ "--stages": stages.length } as CSSProperties}
      aria-labelledby={title}
    >
      <div className="d-group-head">
        <h2 id={title}>Applications by stage</h2>
        <a className="d-flow" href="#/applications?view=flow">Flow view</a>
        <div className="d-pick" role="radiogroup" aria-label="Show the stages for">
          {choices.map((id) => (
            <label key={id}><input type="radio" name={radios} checked={by === id} onChange={() => choose(id)} />{CHOICES[id]}</label>
          ))}
        </div>
      </div>
      {by === "all"
        ? <Stages stages={stages} total={apps.length} ofWhom={ofWhom} />
        : <Split title={by === "channel" ? "Channel" : "Resume"} stages={stages} rows={rows} sent={sentStages(settings)} />}
      <p className="d-stages-note">
        {explain(by, by === "all" ? stages : rows.flatMap((row) => row.stages), ofWhom)}{asFarAsKnown(state, stageSentence(apps, settings), "applications")}
      </p>
    </section>
  );
}
