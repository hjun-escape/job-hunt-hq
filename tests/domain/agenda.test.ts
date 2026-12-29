import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { followUpFlags } from "../../src/domain/agenda";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact } from "../../src/domain/factories";

const NOW = "2026-09-14T00:00:00.000Z";
// Monday 2026-09-14 09:00 in Toronto
const now = DateTime.fromISO("2026-09-14T13:00:00.000Z", { zone: "utc" });
const settings = defaultSettings("America/Toronto", NOW);
const app = (id: string, extra: Partial<Parameters<typeof buildApplication>[0]> = {}) =>
  buildApplication({ companyId: "co_1", title: `Role ${id}`, countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 3, ...extra }, id, NOW);
const base = () => ({ applications: {}, companies: { co_1: buildCompany({ name: "Shopify" }, "co_1", NOW) }, contacts: {}, interviews: {} });

describe("agenda", () => {
  it("flags contacts that are due for a follow-up, never-contacted first", () => {
    const records = base();
    records.applications = { a: app("a", { recruiterContactId: "ct_1", referrerContactId: "ct_2" }) };
    records.contacts = {
      ct_1: buildContact({ name: "Dana", relationshipId: "recruiter", lastContactedAt: "2026-08-01" }, "ct_1", NOW),
      ct_2: buildContact({ name: "Min", relationshipId: "referrer" }, "ct_2", NOW),
      ct_3: buildContact({ name: "Unlinked", relationshipId: "peer" }, "ct_3", NOW),
    };
    const flags = followUpFlags(records, settings, now);
    expect(flags.map((f) => f.contact.name)).toEqual(["Min", "Dana"]);
    expect(flags[1].followUp.daysSince).toBe(44);
    expect(followUpFlags(records, { ...settings, homeTz: "KST" }, now).map((f) => f.contact.name)).toEqual(["Min", "Dana"]);
  });
  it("counts the days at home, where a day ends later or earlier than the one of the clock", () => {
    const records = base();
    records.applications = { a: app("a", { recruiterContactId: "ct_1" }) };
    // Exactly as many days before 2026-09-14 as a person may wait.
    records.contacts = { ct_1: buildContact({ name: "Noor Haddad", relationshipId: "recruiter", lastContactedAt: "2026-09-07" }, "ct_1", NOW) };
    const flagged = (local: string) => followUpFlags(records, settings, DateTime.fromISO(local, { zone: "America/Toronto" }).toUTC()).map(({ contact, followUp }) => [contact.name, followUp.daysSince]);
    expect([settings.followUpCadenceDays, flagged("2026-09-14T21:00"), flagged("2026-09-15T01:00")]).toEqual([7, [], [["Noor Haddad", 8]]]);
  });
});
