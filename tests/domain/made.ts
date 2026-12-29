import { DateTime, Settings as Luxon } from "luxon";
import { dayOf, makeDeadline, makeZoned } from "../../src/domain/dates";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { findStatus } from "../../src/domain/status";
import type { ActivityEntry, Application, Contact, Interview, RecordSets, Settings, StatusEntry } from "../../src/domain/types";

/** Made-up records for the tests of the rules. Every name in here and in those tests is invented. */

// A browser that is not in English: words that forget to ask for English show up as Korean ones.
Luxon.defaultLocale = "ko";

export const TZ = "America/Toronto";
const CREATED = "2026-12-01T12:00:00.000Z";

export const settings: Settings = defaultSettings(TZ, CREATED);

/** The defaults with other stages. */
export const stages = (change: (list: StatusEntry[]) => StatusEntry[]): Settings =>
  ({ ...settings, pickLists: { ...settings.pickLists, statuses: change(settings.pickLists.statuses) } });
export const withoutApplied: Settings = stages((list) => list.filter((s) => s.id !== "applied"));
export const appliedArchived: Settings = stages((list) => list.map((s) => (s.id === "applied" ? { ...s, archived: true } : s)));

export const at = (local: string, zone = TZ): DateTime => DateTime.fromISO(local, { zone });
/** A Friday morning. */
export const now: DateTime = at("2026-12-25T09:00");

/** An id from a name. A storage path takes no space. */
const idOf = (name: string): string => name.replace(/[^A-Za-z0-9]+/g, "-");
/** The names behind the ids, so that `records` can give each job its company. */
const names = new Map<string, string>();

export function app(company: string, statusId = "saved", extra: Partial<Application> = {}): Application {
  const id = idOf(company);
  names.set(id, company);
  const maxStageRank = findStatus(settings, statusId)?.stageRank ?? 0;
  return buildApplication({ companyId: id, title: "Data Engineer", countryId: "CA", channelId: "company-site", statusId, maxStageRank, ...extra }, id, CREATED);
}

/** A job that went through these stages, one day after the other. */
export const went = (company: string, ids: string[], extra: Partial<Application> = {}): Application =>
  app(company, ids.at(-1), {
    maxStageRank: 0, activity: ids.slice(1).map((to, i) => ({ at: `2026-12-${String(i + 1).padStart(2, "0")}T12:00:00.000Z`, type: "status" as const, from: ids[i], to })), ...extra,
  });
/** Settings whose stages say this of the jobs that get further, by their ids. */
export const goingThrough = (through: Record<string, unknown>, from: Settings = settings): Settings => ({
  ...from, pickLists: { ...from.pickLists, statuses: from.pickLists.statuses.map((s) => (s.id in through ? { ...s, through: through[s.id] as StatusEntry["through"] } : s)) },
});
/** Three early stages of one's own in place of the two usual ones. */
export const early: Settings = stages((list) => [
  ...list.filter(({ id }) => id !== "screening" && id !== "oa"),
  ...([["passed", "Passed resume", 3.5], ["call", "Recruiter call", 4], ["test", "Online assessment", 5]] as const).map(([id, label, stageRank]) => ({ id, label, group: "open" as const, stageRank })),
]);
/** The same, where every job that gets further has passed, and only some have a call or a test. */
export const earlyChosen: Settings = goingThrough({ passed: "every", call: "some", test: "some" }, early);
/** One job for each way that says something about these three, each named after it. */
export const earlyJobs: Application[] = [
  went("straight to the test", ["applied", "test"]), went("to the call", ["applied", "call"]), went("test, then call", ["applied", "test", "call"]),
  went("straight to an interview", ["applied", "interviewing"]), went("rejected right after Applied", ["applied", "rejected"]), went("accepted right after Applied", ["applied", "accepted"]),
  app("an import with a rank and no moves", "rejected", { maxStageRank: 5 }),
];

/** Jobs with any history, the same ones for the same seed: stages in any order, back and forth, with and without a date. */
export function anyJobs(seed: number, size: number, ids: string[]): Application[] {
  let x = seed;
  const below = (n: number) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
  return Array.from({ length: size }, (_, i) =>
    went(`j${i}`, Array.from({ length: 1 + below(6) }, () => ids[below(ids.length)]), { ...(below(3) ? {} : { maxStageRank: below(12) }), ...(below(4) ? {} : { appliedAt: "2026-12-01" }) }));
}
/** The same jobs, each from any channel, the same ones for the same seed: one of the list, one that is gone, or none. */
export const fromAnywhere = (jobs: Application[], seed: number): Application[] => {
  const channels = ["recruiter-inbound", "recruiter-inbound", "referral", "linkedin", "company-site", "old-board", ""];
  return jobs.map((job, i) => ({ ...job, channelId: channels[(Math.imul(seed * 101 + i + 1, 0x9e3779b1) >>> 16) % channels.length] }));
};
/** A log in the order that an import or a mail gives it: by the day at home, and within a day as it was stored. */
export const byDay = (log: ActivityEntry[], zone = TZ): ActivityEntry[] => {
  const days = new Map(log.map((entry) => [entry, dayOf(entry.at, zone) ?? ""]));
  return [...log].sort((a, b) => days.get(a)!.localeCompare(days.get(b)!));
};

/** For `extra`: a next step. What is not given is not there, as in a stored record. */
export const step = (text?: string, due?: string, waiting?: boolean): Partial<Application> => ({
  ...(text === undefined ? {} : { nextAction: text }),
  ...(due === undefined ? {} : { nextActionDue: due }),
  ...(waiting === undefined ? {} : { nextActionWaiting: waiting }),
});
/** For `extra`: a deadline on a day, without a time. */
export const onDay = (day: string, zone = TZ): Partial<Application> => ({ deadline: makeDeadline(day, zone, true) });
/** For `extra`: a deadline at a time. */
export const atTime = (local: string, zone = TZ): Partial<Application> => ({ deadline: makeDeadline(local, zone, false) });

/** A round of the job at that company. The local time is part of the id, so one company can have several. */
export function round(company: string, local?: string, extra: Partial<Interview> = {}, zone = TZ): Interview {
  const scheduled = local === undefined ? {} : { scheduledAt: makeZoned(local, zone) };
  return buildInterview({ applicationId: idOf(company), roundTypeId: "system-design", ...scheduled, ...extra }, idOf(local === undefined ? company : `${company} ${local}`), CREATED);
}

export const person = (name: string, lastContactedAt?: string, extra: Partial<Contact> = {}): Contact =>
  buildContact({ name, relationshipId: "recruiter", ...(lastContactedAt === undefined ? {} : { lastContactedAt }), ...extra }, idOf(name), CREATED);

const byId = <T extends { id: string }>(list: T[]): Record<string, T> => Object.fromEntries(list.map((record) => [record.id, record]));

export const records = (apps: Application[], interviews: Interview[] = [], contacts: Contact[] = []): RecordSets => ({
  applications: byId(apps),
  companies: byId(apps.map(({ companyId }) => buildCompany({ name: names.get(companyId) ?? companyId }, companyId, CREATED))),
  interviews: byId(interviews), contacts: byId(contacts), assets: {}, answers: {}, prep: {},
});
