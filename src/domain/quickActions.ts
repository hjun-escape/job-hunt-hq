import { DateTime } from "luxon";
import { rawDate, todayIso, usableZone } from "./dates";
import { hasStep, progressOf, stageRules, stepText, textOf } from "./stage";
import { appendActivity, applyStatusChange } from "./status";
import type { Application, Contact, ISODate, Settings } from "./types";

/** What the buttons of the dashboard make of a record. Each writes one group of fields, or one field that stands alone, so
 * that `takeBack` never undoes half of it. The answer is null when the record is no longer the one the person saw. */

const todayAtHome = (settings: Settings, now: string): ISODate => todayIso(usableZone(settings.homeTz), DateTime.fromISO(now));

/** Applied, today. Only for a job that is not applied to yet, and while the stage is there, open and in use. The next step
 * stays, and an applied date that cannot be read stays as text in the activity. */
export function markApplied(app: Application, settings: Settings, now: string): Application | null {
  const rules = stageRules(settings);
  if (rules.applied?.group !== "open" || rules.applied.archived || progressOf(app, rules) !== "notApplied") return null;
  const oldDate = textOf(app.appliedAt);
  const moved = applyStatusChange(app, rules.applied, now, oldDate ? `Applied date was "${oldDate}"` : undefined);
  const { appliedDayUnknown: _appliedDayUnknown, ...rest } = moved;
  return { ...rest, appliedAt: todayAtHome(settings, now) };
}

/** The next step is done: it goes with its date and its waiting mark, and a note keeps its text and its date. It
 * also goes from a job that was closed in the meantime, because the step was done all the same. `seen`: the step as the page
 * showed it, the text from `stepText` and the date from `rawDate`. */
export function finishStep(app: Application, seen: { text: string; due: string }, now: string): Application | null {
  const text = stepText(app);
  if (!hasStep(app) || text !== seen.text || rawDate(app.nextActionDue) !== seen.due) return null;
  const due = textOf(app.nextActionDue);
  const step = text && due ? `${text}, due ${due}` : text || `step due ${due}`;
  const noted = appendActivity(app, { type: "note", text: `Done: ${step}` }, now);
  const { nextAction: _nextAction, nextActionDue: _nextActionDue, nextActionWaiting: _nextActionWaiting, ...rest } = noted;
  return rest;
}

/** Last contacted today. `seen`: the day before that as the page showed it, from `rawDate`. */
export function markContacted(contact: Contact, seen: string, settings: Settings, now: string): Contact | null {
  if (rawDate(contact.lastContactedAt) !== seen) return null;
  return { ...contact, lastContactedAt: todayAtHome(settings, now), updatedAt: now };
}
