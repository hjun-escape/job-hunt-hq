import { isCurrency } from "./money";
import { rankAt, slugId } from "./pickLists";
import { isRow } from "./profile";
import { APPLIED, noteInPlace, tagsOf, textOf } from "./stage";
import { logOf, numberIn } from "./status";
import type { ChecklistItem, CollectionName, EntityMap, LabeledLink, PickEntry, Profile, SalaryExpectation, SelfId, Settings, StatusEntry, WorkAuth } from "./types";

type Body = Record<string, unknown>;
/** Makes what a field holds what its type promises, and gives back what is so already: that same value, not a copy.
 * `undefined` stands for a field that the record lacks. */
type Kind = (value: unknown, record: Body) => unknown;

/** A text that has to be there. */
const text: Kind = (value) => (typeof value === "string" ? value : textOf(value));
/** A text that may be missing. */
const maybeText: Kind = (value) => (value == null ? undefined : text(value, {}));
/** A text, or null for none. */
const textOrNull: Kind = (value) => (value == null ? null : text(value, {}));

/** The entries of a list, where one that stands in place of the list is that entry alone. */
const entriesOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value == null ? [] : [value]);
/** A list of short texts, such as tags or ids. */
const texts: Kind = (value) => (Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : tagsOf(value));

/** A list of rows. An entry that is no row but holds a text becomes a row that shows it: the page writes whole records, so
 * what is left out here is gone with the next change. */
const rowsOf = (value: unknown, rowFrom: (text: string) => object): Body[] => {
  if (Array.isArray(value) && value.every(isRow)) return value as Body[];
  return entriesOf(value).flatMap((entry) => (isRow(entry) ? [entry as Body] : textOf(entry) ? [rowFrom(textOf(entry)) as Body] : []));
};
const links: Kind = (value) => rowsOf(value, (url): LabeledLink => ({ label: "", url }));

/** The items of a checklist. Ticking and removing one go by its id, so each has one of its own: without a text for it, or
 * with the id of an item before it, it gets a free one, which is the same on each reading. */
const checklist: Kind = (value) => {
  const items = rowsOf(value, (text): Omit<ChecklistItem, "id"> => ({ text, done: false }));
  const ids = items.map(({ id }) => (typeof id === "string" ? id : textOf(id))), stored = new Set(ids), given = new Set<string>();
  let n = 0;
  const freeId = () => { do n++; while (stored.has(`row-${n}`)); return `row-${n}`; };
  const made = items.map((item, i) => {
    const id = ids[i] && !given.has(ids[i]) ? ids[i] : freeId();
    given.add(id);
    return item.id === id ? item : { ...item, id };
  });
  return made.every((item, i) => item === items[i]) ? items : made;
};

/** The activity. Its readers allow for odd entries, so only the empty ones go. A text in its place is one note, as in `logOf`. */
const log: Kind = (value, { createdAt }) => {
  const isEntry = (entry: unknown) => isRow(entry) || textOf(entry) !== "";
  if (Array.isArray(value)) return value.every(isEntry) ? value : value.filter(isEntry);
  if (isRow(value)) return [value];
  return isEntry(value) ? logOf({ activity: textOf(value), createdAt: createdAt ?? "" }) : [];
};

/** A yes or a no, also from the word for it. Anything else stays as it is stored: nothing at all, or a text such as "later". */
export const yesOrNo = (value: unknown): unknown => {
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  return ["yes", "true"].includes(word) ? true : ["no", "false"].includes(word) ? false : value;
};

/** A date, a number, or a part that is a record itself. `readDate`, `rankOf`, `appliedOn` and their like say
 * what an odd one means, so it stays as it is stored. */
const asStored: Kind = (value) => value;

const BASE = { createdAt: asStored, updatedAt: asStored };

/** Whoever adds a field to a record names its kind here. */
const FIELDS: { [L in CollectionName]: Record<Exclude<keyof EntityMap[L], "id">, Kind> } = {
  applications: {
    ...BASE,
    companyId: text, title: text, reqId: maybeText, url: maybeText, team: maybeText, countryId: text, city: maybeText, workModeId: maybeText, employmentTypeId: maybeText,
    hiringTrackId: maybeText, levelId: maybeText, roleFamilyId: maybeText, channelId: text, sourceNote: maybeText, deadline: asStored, appliedAt: asStored, appliedDayUnknown: yesOrNo,
    statusId: text, closedReasonId: maybeText, closedAt: asStored, tier: textOrNull, desire: asStored, fit: asStored, likelihood: asStored, comp: asStored,
    needsSponsorship: yesOrNo, sponsorshipOffered: yesOrNo, resumeAssetId: maybeText, coverLetterAssetId: maybeText, referrerContactId: maybeText, recruiterContactId: maybeText,
    answerIds: texts, nextAction: maybeText, nextActionDue: asStored, nextActionWaiting: yesOrNo, jobDescription: maybeText, tags: texts, notes: text, activity: log, maxStageRank: asStored,
  },
  companies: {
    ...BASE,
    name: text, website: maybeText, industry: maybeText, size: maybeText, hq: maybeText, cities: texts, techStack: texts, sponsorship: asStored, interviewProcess: text, sources: links, notes: text,
  },
  contacts: {
    ...BASE,
    name: text, companyId: maybeText, title: maybeText, relationshipId: text, email: maybeText, phone: maybeText, linkedin: maybeText, lastContactedAt: asStored, followUpEveryDays: asStored,
    referral: asStored, reference: asStored, notes: text,
  },
  assets: { ...BASE, kindId: text, name: text, version: text, targetCountryIds: texts, targetRoleFamilyIds: texts, file: asStored, changelog: text, notes: text },
  answers: { ...BASE, kindId: text, title: text, question: maybeText, body: text, themeIds: texts, language: text, tags: texts },
  interviews: {
    ...BASE,
    applicationId: text, roundTypeId: text, scheduledAt: asStored, durationMin: asStored, format: text, location: maybeText, meetingUrl: maybeText, interviewerContactIds: texts, interviewerNames: maybeText,
    prepChecklist: checklist, questionsAsked: text, selfRating: asStored, outcome: text, thankYouSentAt: asStored, notes: text,
  },
  prep: {
    ...BASE,
    kindId: text, title: text, sourceUrl: maybeText, patterns: texts, difficulty: textOrNull, companyTags: texts, lastAttemptedAt: asStored, attempts: asStored, confidence: asStored, notes: text,
  },
};

/** The stored fields with these values in place of their own: the same object when it holds all of them already. A field
 * whose value is undefined is left out. */
function withValues(stored: Body, values: Body): Body {
  const changed = Object.keys(values).filter((field) => !Object.is(values[field], stored[field]));
  if (!changed.length) return stored;
  const made: Body = { ...stored, ...values };
  for (const field of Object.keys(values)) if (made[field] === undefined) delete made[field];
  return made;
}

/** A record of a list as its type promises it, from whatever the storage holds under that id: an import and Claude write
 * records too. One that is whole already comes back as the same object, and the given one is never changed. A field that
 * the table does not know stays. Nothing is written because of this: the storage keeps the record as it is until somebody
 * changes it. */
export function whole<L extends CollectionName>(list: L, id: string, body: unknown): EntityMap[L] {
  const stored = (isRow(body) ? body : {}) as Body;
  const values = Object.fromEntries(Object.entries<Kind>(FIELDS[list]).map(([field, kind]) => [field, kind(stored[field], stored)]));
  return withValues(stored, { ...values, id }) as unknown as EntityMap[L];
}

/** The entries of a pick list, each with an id, by which the records and the pages name it. A bare text is the label of one.
 * One without an id gets a free one from its label, the same on each reading, and one without a label reads as its id. What
 * has neither is no entry, and neither is one with the id of an entry before it: a record names one entry, and every page would
 * show it at both. */
const pickEntries = (list: unknown[]): unknown[] => {
  const given = new Set<string>();
  const rows = list.map((entry) => (typeof entry === "string" ? { label: textOf(entry) } : isRow(entry) ? entry : {}) as Body).filter(({ id, label }) => {
    if (!textOf(id)) return textOf(label) !== "";
    const own = text(id, {}) as string, isFirst = !given.has(own);
    given.add(own);
    return isFirst;
  });
  // The stored ids are taken before any is made, also those from further down the list: they never change.
  const taken = rows.filter(({ id }) => textOf(id)).map(({ id }) => ({ id: text(id, {}) }) as PickEntry);
  const freeId = (label: string): string => {
    const id = slugId(label, taken);
    taken.push({ id, label });
    return id;
  };
  const made = rows.map((row) => {
    const { label, archived } = row, id = textOf(row.id) ? text(row.id, {}) : freeId(textOf(label));
    return withValues(row, { id, label: textOf(label) ? text(label, {}) : id, archived: yesOrNo(archived) });
  });
  return made.length === list.length && made.every((entry, i) => entry === list[i]) ? list : made;
};

const GROUPS: string[] = ["open", "won", "lost"];

/** What a stage says of the jobs that get further. Any other word is none. */
const throughOf = (value: unknown): StatusEntry["through"] => (value === "every" || value === "some" ? value : undefined);

/** The stages of a list, each with one of the three groups and with a rank, by which every page counts its jobs. The group is the
 * word that stands there, in any letters. Without such a word it is that of the usual stage of that id or that label, and else
 * open. A rank that is a number, or a text that is one, stays. Without one a lost stage gets 0, a usual one its usual rank, and any
 * other its place in the list: right behind the open one before it. With no open one after it, that place says nothing about how
 * far a job has come, so it is right behind Applied then. */
const stageEntries = (list: unknown[], usual: StatusEntry[]): unknown[] => {
  const stages = pickEntries(list) as Body[];
  const made = stages.map((stage) => {
    const { id, group, color } = stage, word = textOf(group).toLowerCase(), rank = numberIn(stage.stageRank), through = throughOf(stage.through);
    if (GROUPS.includes(word) && rank !== undefined) return withValues(stage, { group: word, stageRank: rank, through });
    const name = textOf(stage.label).toLowerCase();
    const like = usual.find((other) => other.id === id) ?? usual.find((other) => other.label.toLowerCase() === name);
    const is = GROUPS.includes(word) ? word : like?.group ?? "open";
    return withValues(stage, { group: is, stageRank: rank ?? (is === "lost" ? 0 : like?.stageRank || undefined), through, ...(like && { color: color ?? like.color }) });
  });
  // The others take their places one after the other, each beside those that have a rank by then.
  const lastOpen = made.reduce((last, { group, stageRank }, i) => (group === "open" && stageRank !== undefined ? i : last), -1);
  const hasApplied = made.some(({ id, group, stageRank }) => id === APPLIED && group === "open" && stageRank !== undefined);
  let behind = APPLIED;
  made.forEach((stage, i) => {
    if (stage.stageRank !== undefined) return;
    const atEnd = stage.group === "open" && i > lastOpen && hasApplied;
    const before = atEnd ? behind : made.slice(0, i).reverse().find(({ group }) => group === "open")?.id;
    const ranked = made.filter(({ stageRank }) => stageRank !== undefined) as unknown as StatusEntry[];
    made[i] = { ...stage, stageRank: rankAt(ranked, stage.group === "won" ? "won" : before ? `after:${before as string}` : "first") };
    if (atEnd) behind = stage.id as string;
  });
  return made.every((stage, i) => stage === stages[i]) ? stages : made;
};

/** The settings as their type promises them: what is missing, or cannot be read as what it should be, is as in `usual`,
 * which are the default ones and never those the page had before, so a list that arrives later is not held back. A number
 * written as text is that number. One entry in place of a pick list stands beside the usual ones, since nobody has taken those
 * out, unless one of them has its id or its label. An empty list stays empty.
 * A time zone that is a text stays unless it is blank, because the page says how it reads one that no browser knows. As for a
 * record, settings that are whole come back as the same object, and nothing is written because of this. */
export function wholeSettings(stored: Settings, usual: Settings): Settings {
  const held = (isRow(stored) ? stored : {}) as unknown as Body;
  /** A part that is a record itself, with the usual values where it lacks one. */
  const part = (value: unknown, usually: object, one: (value: unknown, usually: unknown, field: string) => unknown): Body => {
    const fields = (isRow(value) ? value : {}) as Body;
    return withValues(fields, Object.fromEntries(Object.entries(usually).map(([field, usually]) => [field, one(fields[field], usually, field)])));
  };
  const numberOr = (value: unknown, usually: unknown) => numberIn(value) ?? usually;
  const listOr = (value: unknown, usually: unknown, name: string) => {
    const entries = (list: unknown[]) => (name === "statuses" ? stageEntries(list, usually as StatusEntry[]) : pickEntries(list));
    if (Array.isArray(value)) return entries(value);
    const [one] = pickEntries([value]) as PickEntry[], usual = usually as PickEntry[];
    if (!one) return usual;
    const id = textOf(isRow(value) ? (value as Body).id : value), label = textOf(one.label).toLowerCase();
    return usual.some((other) => other.id === id || other.label.toLowerCase() === label) ? usual : entries([...usual, value]);
  };
  const rates = (isRow(held.fxRates) ? held.fxRates : usual.fxRates) as Body;
  // Whoever adds a field to the settings says here what stands in for it.
  const values: Record<keyof Settings, unknown> = {
    schemaVersion: numberOr(held.schemaVersion, usual.schemaVersion),
    homeTz: typeof held.homeTz === "string" && held.homeTz.trim() ? held.homeTz : usual.homeTz,
    displayCurrency: isCurrency(held.displayCurrency) ? held.displayCurrency : usual.displayCurrency,
    fxRates: withValues(rates, Object.fromEntries(Object.entries(rates).map(([currency, rate]) => [currency, numberIn(rate)]))),
    priorityWeights: part(held.priorityWeights, usual.priorityWeights, numberOr),
    followUpCadenceDays: numberOr(held.followUpCadenceDays, usual.followUpCadenceDays),
    pickLists: part(held.pickLists, usual.pickLists, listOr),
    updatedAt: held.updatedAt,
  };
  return withValues(held, values) as unknown as Settings;
}

/** What stands beside the rows of a part, or in place of one: a text, or none. */
const note: Kind = (value) => (typeof value === "string" ? value : noteInPlace(value) || undefined);

// Whoever adds a field to one of these rows names its kind here.
const SALARY: Record<keyof SalaryExpectation, Kind> = { min: asStored, max: asStored, currency: text, note: maybeText };
const WORK_AUTH: Record<keyof WorkAuth, Kind> = {
  status: text, permitType: maybeText, expiresAt: asStored, needsSponsorship: (value) => yesOrNo(value) ?? null, formSentence: text, notes: maybeText,
};
const SELF_ID: Record<keyof SelfId, Kind> = { gender: maybeText, pronouns: maybeText, orientation: maybeText, ethnicity: maybeText, veteran: maybeText, disability: maybeText, note: maybeText };

/** A row with every field as its kind says. */
const rowOf = (row: Body, kinds: Record<string, Kind>): Body => withValues(row, Object.fromEntries(Object.entries(kinds).map(([field, kind]) => [field, kind(row[field], row)])));

/** A part that has a row for each country. A text in place of one row is the note of that row, and one in place of all of them is
 * the note beside the usual ones, as in the sponsorship of a company: the page writes the whole profile, so what is left out here
 * is gone with the next change. Where nothing stands, there is no row. A row under "note" is that of a country with this id. */
const byCountry = (value: unknown, usual: object, kinds: Record<string, Kind>, noteField: string): Body => {
  if (!isRow(value)) return withValues(usual as Body, { note: note(noteInPlace(value) || undefined, {}) });
  const rows = value as Body;
  return withValues(rows, Object.fromEntries(Object.entries(rows).map(([id, held]) => {
    if (isRow(held)) return [id, rowOf(held as Body, kinds)];
    if (id === "note") return [id, note(held, {})];
    return [id, noteInPlace(held) ? rowOf({ [noteField]: noteInPlace(held) }, kinds) : undefined];
  })));
};

/** The profile with every part that the pages count on: one that is missing is as in `usual`, and what stands in place of a
 * list is the one entry of that list. The rows of the lists stay as they are stored, and the lists are always new ones, so that
 * each reading can say by itself which rows it has. */
export function wholeProfile(stored: object | undefined, usual: Profile): Profile {
  const held: Record<string, unknown> = { ...usual, ...stored };
  const list = (value: unknown) => [value ?? []].flat();
  // Whoever adds a part to the profile says here what makes it whole.
  const values: Record<keyof Profile, unknown> = {
    name: text(held.name, held), email: text(held.email, held), sensitiveNote: text(held.sensitiveNote, held), noticePeriod: maybeText(held.noticePeriod, held),
    phones: list(held.phones), addresses: list(held.addresses), links: list(held.links), education: list(held.education), employment: list(held.employment),
    salaryExpectations: byCountry(held.salaryExpectations, usual.salaryExpectations, SALARY, "note"), workAuth: byCountry(held.workAuth, usual.workAuth, WORK_AUTH, "notes"),
    selfId: isRow(held.selfId) ? rowOf(held.selfId as Body, SELF_ID) : noteInPlace(held.selfId) ? { note: noteInPlace(held.selfId) } : undefined,
    earliestStart: held.earliestStart, updatedAt: held.updatedAt,
  };
  return withValues(held, values) as unknown as Profile;
}
