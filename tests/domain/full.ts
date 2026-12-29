import { makeDeadline, makeZoned } from "../../src/domain/dates";
import type { Answer, Application, AssetDoc, CollectionName, Company, Contact, EntityMap, Interview, PrepItem } from "../../src/domain/types";

/** Made-up records with every field, and what an import can leave in one, for the tests of records from outside. */

const NOW = "2026-12-01T12:00:00.000Z";
const BASE = { createdAt: NOW, updatedAt: NOW };

/** One record of each list with every field that its type knows. */
export const FULL: { [L in CollectionName]: Required<EntityMap[L]> } = {
  applications: {
    ...BASE, id: "app_1", companyId: "co_1", title: "Baker", reqId: "R-5", url: "https://example.com/jobs/1", team: "Ovens", countryId: "CA", city: "Toronto", workModeId: "remote",
    employmentTypeId: "full-time", hiringTrackId: "new-grad", levelId: "junior", roleFamilyId: "backend", channelId: "linkedin", sourceNote: "A fair", deadline: makeDeadline("2026-12-31", "America/Toronto", true),
    appliedAt: "2026-12-02", appliedDayUnknown: true, statusId: "rejected", closedReasonId: "no-reply", closedAt: NOW, tier: "A", desire: 5, fit: 4, likelihood: 1,
    comp: { min: 1, max: 2, currency: "CAD", period: "year", note: "Bread included" }, needsSponsorship: false, sponsorshipOffered: null, resumeAssetId: "as_1", coverLetterAssetId: "as_2",
    referrerContactId: "ct_1", recruiterContactId: "ct_2", answerIds: ["an_1"], nextAction: "Call", nextActionDue: "2026-12-28", nextActionWaiting: true, jobDescription: " Knead. ", tags: ["bread"],
    notes: "Warm", activity: [{ at: NOW, type: "status", from: "saved", to: "applied", text: "Sent" }, { at: NOW, type: "note", text: "Called" }], maxStageRank: 1,
  } satisfies Required<Application>,
  companies: {
    ...BASE, id: "co_1", name: "Fernway", website: "https://example.com", industry: "Bread", size: "50", hq: "Toronto", cities: ["Toronto"], techStack: ["Go"], sponsorship: { CA: { policy: "yes", note: "Asked" } },
    interviewProcess: "Two calls", sources: [{ label: "Careers", url: "https://example.com/careers" }], notes: "Calm",
  } satisfies Required<Company>,
  contacts: {
    ...BASE, id: "ct_1", name: "Noor Haddad", companyId: "co_1", title: "Recruiter", relationshipId: "recruiter", email: "noor@example.com", phone: "5", linkedin: "https://example.com/noor", lastContactedAt: "2026-12-02",
    followUpEveryDays: 7, referral: { status: "asked", askedAt: "2026-12-02", submittedAt: "2026-12-03", note: "By phone" },
    reference: { consentAt: "2026-12-02", usedInApplicationIds: ["app_1"], lastNotifiedAt: "2026-12-03", note: "After five" }, notes: "Kind",
  } satisfies Required<Contact>,
  assets: {
    ...BASE, id: "as_1", kindId: "resume", name: "Baker resume", version: "v1", targetCountryIds: ["CA"], targetRoleFamilyIds: ["backend"],
    file: { assetId: "f_1", fileName: "baker.pdf", sizeBytes: 5, contentType: "application/pdf", uploadedAt: NOW }, changelog: "First", notes: "Short",
  } satisfies Required<AssetDoc>,
  answers: { ...BASE, id: "an_1", kindId: "answer", title: "Why bread", question: "Why?", body: "Because.", themeIds: ["motivation"], language: "en", tags: ["bread"] } satisfies Required<Answer>,
  interviews: {
    ...BASE, id: "iv_1", applicationId: "app_1", roundTypeId: "final", scheduledAt: makeZoned("2026-12-28T10:00", "America/Toronto"), durationMin: 45, format: "onsite", location: "Toronto", meetingUrl: "https://example.com/meet",
    interviewerContactIds: ["ct_1"], interviewerNames: "Two bakers", prepChecklist: [{ id: "ck_1", text: "Loaf", done: true }], questionsAsked: "Why bread?", selfRating: 3, outcome: "passed", thankYouSentAt: "2026-12-29", notes: "Warm",
  } satisfies Required<Interview>,
  prep: {
    ...BASE, id: "pr_1", kindId: "coding", title: "Two loaves", sourceUrl: "https://example.com/loaves", patterns: ["halves"], difficulty: "easy", companyTags: ["Fernway"], lastAttemptedAt: "2026-12-02", attempts: 2, confidence: 4, notes: "Again",
  } satisfies Required<PrepItem>,
};

/** What an import can leave in any field, and the words that a person could read there. `undefined`: it left the field out. */
export const ODD: [value: unknown, words: string[]][] = [
  [undefined, []], [null, []], [5, ["5"]], ["a", ["a"]], [true, ["true"]], [[], []], [[null], []], [[5], ["5"]], [["a", "a", " "], ["a"]], [{}, []], [{ a: 1 }, ["a", "1"]],
];
export const shown = (value: unknown) => (value === undefined ? "left out" : JSON.stringify(value));

export const frozen = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) Object.values(Object.freeze(value)).forEach(frozen);
  return value;
};
/** A record of a list with one odd field, as the storage gives it: nobody may change it. */
export const withField = (list: CollectionName, field: string, value: unknown): Record<string, unknown> => {
  const { [field]: _was, ...rest } = structuredClone(FULL[list]) as unknown as Record<string, unknown>;
  return frozen(value === undefined ? rest : { ...rest, [field]: structuredClone(value) });
};
