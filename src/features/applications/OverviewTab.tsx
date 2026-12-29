import { appliedOn } from "../../domain/appliedOn";
import { assetsOfKind } from "../../domain/assets";
import { dayOf, formatDay, rawDate, shortDay, todayIso, usableZone } from "../../domain/dates";
import { withHidden } from "../../domain/hidden";
import { formatNormalizedRange, rateOf } from "../../domain/money";
import { isRow } from "../../domain/profile";
import { companyName, movesOf, nameOf, noteInPlace, tagsOf, textOf } from "../../domain/stage";
import type { Application, Comp, PickEntry, Rating, Settings } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { useCapability } from "../../store/useCapability";
import { DateField, NumberField, RatingField, SelectField, TagInput, TextField, TriStateField, UrlField } from "../../ui/fields";
import { RequirementsPanel } from "../ai/RequirementsPanel";
import type { PatchApp } from "./ApplicationDetail";
import { DeadlineField } from "./DeadlineField";
import { JobDescriptionBox } from "./JobDescriptionBox";

const PERIODS = [{ id: "year", label: "per year" }, { id: "month", label: "per month" }, { id: "hour", label: "per hour" }];

/** What counts as the day of applying when the box for it does not say. Nothing for a job that was never applied to. */
function dayWithoutDate(app: Application, settings: Settings): string | undefined {
  const applied = dayOf(app.appliedAt, settings.homeTz) ? null : appliedOn(app, settings);
  if (!applied) return undefined;
  if ("unknown" in applied) return "Counts as applied. The day is not known.";
  // Where no move gives the day, it is the one the job was added on.
  const byMove = movesOf(app).some(({ at }) => dayOf(at, settings.homeTz) === applied.day);
  return `${applied.about ? "Applied around" : "Counts as applied on"} ${shortDay(applied.day, todayIso(usableZone(settings.homeTz)))}, ${byMove ? "from the activity" : "the day this job was added"}.`;
}

export function OverviewTab({ app, patch }: { app: Application; patch: PatchApp }) {
  const state = useAppState();
  const settings = useSettings();
  const { repo, caps } = useApp();
  const sampleCap = useCapability(caps.sample);
  const ro = repo.readOnly;
  const pl = settings.pickLists;
  const companies = Object.values(state.companies).map((c) => ({ id: c.id, label: nameOf(c) }));
  const allAssets = Object.values(state.assets);
  const resumeOptions = assetsOfKind(allAssets, ["resume", "cv"]).map((a) => ({ id: a.id, label: `${nameOf(a)} (${a.version})` }));
  const coverOptions = assetsOfKind(allAssets, ["cover-letter"]).map((a) => ({ id: a.id, label: `${nameOf(a)} (${a.version})` }));
  const contactOptions = Object.values(state.contacts)
    .sort((a, b) => Number(b.companyId === app.companyId) - Number(a.companyId === app.companyId) || a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, label: c.companyId && c.companyId !== app.companyId ? `${nameOf(c)} (${companyName(state.companies, c.companyId)})` : nameOf(c) }));
  const orHidden = (options: PickEntry[], id: string | undefined) => withHidden(options, [id], state.canEdit);
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  const defaultComp = (): Comp => ({ currency: settings.displayCurrency, period: "year" });
  /** The pay of a job. What an import wrote in its place is its note. */
  const compOf = ({ comp }: Application): Comp => (isRow(comp) ? comp : { ...defaultComp(), note: opt(noteInPlace(comp)) });
  const comp = compOf(app);
  const setComp = (p: Partial<Comp>) => patch((cur) => ({ comp: { ...compOf(cur), ...p } }));
  // Without its date, a job that still counts as applied to is one whose day of applying nobody knows, unless its moves
  // give an exact day.
  const setApplied = (date?: string) => patch((cur) => {
    const byMoves = date ? null : appliedOn({ ...cur, appliedAt: undefined }, settings);
    const exact = byMoves !== null && "day" in byMoves && !byMoves.about;
    return { appliedAt: date, appliedDayUnknown: byMoves && !exact ? true : undefined };
  }, { replace: ["appliedDayUnknown"] });
  const closed = pl.statuses.find((s) => s.id === app.statusId)?.group !== "open";
  const hasAmounts = comp.min != null || comp.max != null;
  const normalized = formatNormalizedRange(comp, settings);
  // With a rate, what is missing is an amount that is a number.
  const hasRate = rateOf(comp.currency, settings) !== undefined;
  const noRange = !hasAmounts || hasRate ? "—" : !textOf(comp.currency) ? "No currency yet"
    : ro ? `No rate for ${rawDate(comp.currency)}` : `Set a rate for ${rawDate(comp.currency)} in Settings`;

  return (
    <div>
      <div className="section">
        <h3>Role</h3>
        <div className="grid-2">
          <SelectField label="Company" value={app.companyId} options={companies} onChange={(v) => (v ? patch({ companyId: v }) : false)} allowEmpty={false} disabled={ro} />
          <TextField label="Title" value={app.title} onCommit={(v) => (v.trim() ? patch({ title: v.trim() }) : false)} disabled={ro} />
          <TextField label="Req ID" value={app.reqId ?? ""} onCommit={(v) => patch({ reqId: opt(v) })} disabled={ro} />
          <UrlField label="Posting URL" value={app.url ?? ""} onCommit={(v) => patch({ url: opt(v) })} disabled={ro} />
          <TextField label="Team" value={app.team ?? ""} onCommit={(v) => patch({ team: opt(v) })} disabled={ro} />
          <SelectField label="Level" value={app.levelId ?? ""} options={pl.levels} onChange={(v) => patch({ levelId: opt(v) })} disabled={ro} />
          <SelectField label="Role family" value={app.roleFamilyId ?? ""} options={pl.roleFamilies} onChange={(v) => patch({ roleFamilyId: opt(v) })} disabled={ro} />
          <SelectField label="Employment type" value={app.employmentTypeId ?? ""} options={pl.employmentTypes} onChange={(v) => patch({ employmentTypeId: opt(v) })} disabled={ro} />
          <SelectField label="Hiring track" value={app.hiringTrackId ?? ""} options={pl.hiringTracks} onChange={(v) => patch({ hiringTrackId: opt(v) })} disabled={ro} />
          <SelectField label="Work mode" value={app.workModeId ?? ""} options={pl.workModes} onChange={(v) => patch({ workModeId: opt(v) })} disabled={ro} />
        </div>
      </div>

      <div className="section">
        <h3>Where and how</h3>
        <div className="grid-2">
          <SelectField label="Country" value={app.countryId} options={pl.countries} onChange={(v) => (v ? patch({ countryId: v }) : false)} allowEmpty={false} disabled={ro} />
          <TextField label="City" value={app.city ?? ""} onCommit={(v) => patch({ city: opt(v) })} disabled={ro} />
          <SelectField label="Channel" value={app.channelId} options={pl.channels} onChange={(v) => (v ? patch({ channelId: v }) : false)} allowEmpty={false} disabled={ro} />
          <TextField label="Source note" value={app.sourceNote ?? ""} onCommit={(v) => patch({ sourceNote: opt(v) })} placeholder="Who referred, which recruiter, which posting" disabled={ro} />
        </div>
      </div>

      <div className="section">
        <h3>Documents and people</h3>
        <div className="grid-2">
          <SelectField label="Resume version" value={app.resumeAssetId ?? ""} options={orHidden(resumeOptions, app.resumeAssetId)} onChange={(v) => patch({ resumeAssetId: opt(v) })} emptyLabel="None yet" disabled={ro} />
          <SelectField label="Cover letter" value={app.coverLetterAssetId ?? ""} options={orHidden(coverOptions, app.coverLetterAssetId)} onChange={(v) => patch({ coverLetterAssetId: opt(v) })} emptyLabel="None yet" disabled={ro} />
          <SelectField label="Referrer" value={app.referrerContactId ?? ""} options={orHidden(contactOptions, app.referrerContactId)} onChange={(v) => patch({ referrerContactId: opt(v) })} emptyLabel="No referrer" disabled={ro} />
          <SelectField label="Recruiter" value={app.recruiterContactId ?? ""} options={orHidden(contactOptions, app.recruiterContactId)} onChange={(v) => patch({ recruiterContactId: opt(v) })} emptyLabel="No recruiter" disabled={ro} />
        </div>
        {state.canEdit ? <p className="field-hint">Manage files under <a href="#/assets">Assets</a> and people under <a href="#/contacts">Contacts</a>.</p> : null}
      </div>

      <div className="section">
        <h3>Timeline</h3>
        <DeadlineField value={app.deadline} homeTz={settings.homeTz} onCommit={(d) => patch({ deadline: d })} disabled={ro} />
        <div className="grid-3 last-row">
          <DateField label="Applied on" value={app.appliedAt ?? ""} onCommit={(v) => setApplied(opt(v))} note={dayWithoutDate(app, settings)} disabled={ro} />
          <TextField label="Next action" value={app.nextAction ?? ""} onCommit={(v) => patch({ nextAction: opt(v) })} placeholder="Follow up with recruiter" disabled={ro} />
          <DateField label="Next action due" value={app.nextActionDue ?? ""} onCommit={(v) => patch({ nextActionDue: opt(v) })} disabled={ro} />
        </div>
      </div>

      <div className="section">
        <h3>Priority</h3>
        <div className="grid-3">
          <RatingField label="Desire" value={app.desire} onChange={(v) => patch({ desire: v as Rating | null })} disabled={ro} />
          <RatingField label="Fit" value={app.fit} onChange={(v) => patch({ fit: v as Rating | null })} disabled={ro} />
          <RatingField label="Likelihood" value={app.likelihood} onChange={(v) => patch({ likelihood: v as Rating | null })} disabled={ro} />
        </div>
      </div>

      <div className="section">
        <h3>Compensation</h3>
        <div className="grid-3">
          <NumberField label="Min" value={comp.min ?? null} onCommit={(v) => setComp({ min: v ?? undefined })} disabled={ro} />
          <NumberField label="Max" value={comp.max ?? null} onCommit={(v) => setComp({ max: v ?? undefined })} disabled={ro} />
          <TextField label="Currency" value={rawDate(comp.currency)} onCommit={(v) => setComp({ currency: v.trim().toUpperCase() || settings.displayCurrency })} disabled={ro} />
          <SelectField label="Period" value={comp.period} options={PERIODS} onChange={(v) => (v ? setComp({ period: v as Comp["period"] }) : false)} allowEmpty={false} disabled={ro} />
          <TextField label="Comp note" value={rawDate(comp.note)} onCommit={(v) => setComp({ note: opt(v) })} disabled={ro} />
          <div className="field">
            <span className="field-label">In {settings.displayCurrency}</span>
            <span>{normalized ?? <span className="muted">{noRange}</span>}</span>
          </div>
        </div>
      </div>

      <div className="section">
        <h3>Work authorization</h3>
        <div className="grid-2">
          <TriStateField label="Sponsorship needed" value={app.needsSponsorship} onChange={(v) => patch({ needsSponsorship: v })} disabled={ro} />
          <TriStateField label="Sponsorship offered" value={app.sponsorshipOffered} onChange={(v) => patch({ sponsorshipOffered: v })} disabled={ro} />
        </div>
      </div>

      {closed ? (
        <div className="section">
          <h3>Closed</h3>
          <SelectField label="Closed reason" value={app.closedReasonId ?? ""} options={pl.closedReasons} onChange={(v) => patch({ closedReasonId: opt(v) })} disabled={ro} />
          <p className="muted">Closed on {dayOf(app.closedAt, settings.homeTz) ?? formatDay(app.closedAt)}</p>
        </div>
      ) : null}

      <div className="section">
        <h3>Tags and job description</h3>
        <TagInput label="Tags" value={tagsOf(app.tags)} onChange={(fn) => patch((cur) => ({ tags: fn(tagsOf(cur.tags)) }))} disabled={ro} />
        <JobDescriptionBox value={app.jobDescription} onCommit={(v) => patch({ jobDescription: v })} disabled={ro}>
          {(inBox) => <RequirementsPanel app={{ ...app, jobDescription: inBox }} patch={patch} sample={sampleCap} disabled={ro} />}
        </JobDescriptionBox>
      </div>
    </div>
  );
}
