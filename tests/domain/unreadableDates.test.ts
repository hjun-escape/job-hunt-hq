import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { dueThisWeek, followUpFlags, overdue, upcomingInterviews } from "../../src/domain/agenda";
import { followUpDue } from "../../src/domain/contacts";
import { formatDay, formatForHome, formatInstant, isPastDate, rawDate, toLocalInputValue } from "../../src/domain/dates";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { bucketFor, formatSlot, groupInterviews, roundsFor } from "../../src/domain/interviews";
import { kanbanColumns } from "../../src/domain/kanban";

const NOW = "2026-09-14T00:00:00.000Z";
const TZ = "America/Toronto";
// Monday 2026-09-14 09:00 in Toronto
const now = DateTime.fromISO("2026-09-14T13:00:00.000Z", { zone: "utc" });
const settings = defaultSettings(TZ, NOW);
/** What an import or a hand-written record can leave in a date field. */
const BAD: [string, unknown][] = [
  ["US order", "12/20/2026"], ["dotted", "20.12.2026"], ["words", "next Friday"], ["a day that does not exist", "2026-02-30"],
  ["a number that looks like a date", 20260910], ["a timestamp", 1789000000000], ["nothing", undefined], ["null", null], ["an object", { seconds: 1789000000 }],
];
const app = (id: string, extra: object = {}) =>
  buildApplication({ companyId: "co_1", title: `Role ${id}`, countryId: "CA", channelId: "linkedin", statusId: "applied", ...extra } as never, id, NOW);
const interview = (id: string, extra: object = {}) => buildInterview({ applicationId: "good", roundTypeId: "coding", ...extra } as never, id, NOW);

describe.each(BAD)("a date stored as %s", (_name, bad) => {
  it("is left out of the agenda, and the other entries stay", () => {
    const records = {
      applications: {
        bad: app("bad", { statusId: "saved", nextAction: "Ping", nextActionDue: bad, deadline: { at: bad, tz: TZ, dateOnly: true } }),
        noAt: app("noAt", { statusId: "saved", deadline: { tz: TZ, dateOnly: true } }),
        nullDeadline: app("nullDeadline", { statusId: "saved", deadline: null }),
        late: app("late", { nextActionDue: "2026-09-10" }),
        later: app("later", { nextActionDue: "2026-09-11" }),
        good: app("good", { nextActionDue: "2026-09-15" }),
      },
      companies: { co_1: buildCompany({ name: "Acme" }, "co_1", NOW) },
      contacts: {},
      interviews: {
        bad: interview("bad", { scheduledAt: { at: bad, tz: TZ } }),
        good: interview("good", { scheduledAt: { at: "2026-09-16T14:00:00.000Z", tz: TZ } }),
      },
    };
    expect(overdue(records, settings, now).map((i) => i.applicationId)).toEqual(["late", "later"]);
    expect(dueThisWeek(records, settings, now).map((i) => `${i.kind}:${i.applicationId}`)).toEqual(["nextAction:good", "interview:good"]);
    expect(upcomingInterviews(Object.values(records.interviews), TZ, now).map((i) => i.id)).toEqual(["good"]);
  });

  it("does not claim that a contact is due for a follow-up", () => {
    if (bad == null) return; // no date at all means "never contacted"
    const contacts = {
      bad: buildContact({ name: "Bad", relationshipId: "recruiter", lastContactedAt: bad } as never, "bad", NOW),
      good: buildContact({ name: "Good", relationshipId: "recruiter", lastContactedAt: "2026-08-01" }, "good", NOW),
    };
    const applications = { a: app("a", { recruiterContactId: "bad" }), b: app("b", { recruiterContactId: "good" }) };
    expect(followUpFlags({ applications, companies: {}, contacts, interviews: {} }, settings, now).map((f) => f.contact.id)).toEqual(["good"]);
    const flag = followUpDue(contacts.bad, Object.values(applications), settings.pickLists.statuses, 7, "2026-09-14");
    expect(flag).toEqual({ due: false, daysSince: null, reason: "" });
  });

  it("puts an interview with the unscheduled ones and keeps the rest in order", () => {
    const list = [
      interview("bad", { scheduledAt: { at: bad, tz: TZ }, createdAt: "2026-09-02T00:00:00.000Z" }),
      interview("second", { scheduledAt: { at: "2026-09-16T14:00:00.000Z", tz: TZ } }),
      interview("first", { scheduledAt: { at: "2026-09-15T14:00:00.000Z", tz: TZ } }),
      interview("none", { createdAt: "2026-09-01T00:00:00.000Z" }),
      interview("badCreated", { createdAt: bad }),
    ];
    expect(bucketFor(list[0].scheduledAt, TZ, now)).toBe("unscheduled");
    const groups = groupInterviews(list, TZ, now);
    expect(groups.thisWeek.map((i) => i.id)).toEqual(["first", "second"]);
    expect(groups.unscheduled.map((i) => i.id).sort()).toEqual(["bad", "badCreated", "none"]);
    expect(groups.past).toEqual([]);
    const rounds = roundsFor("good", list, TZ).map((i) => i.id);
    expect(rounds).toHaveLength(5);
    expect(rounds.filter((id) => id === "first" || id === "second")).toEqual(["first", "second"]);
  });

  it("is written out as it was stored, never as a broken date", () => {
    const raw = bad == null ? "" : typeof bad === "object" ? JSON.stringify(bad) : String(bad);
    expect(rawDate(bad)).toBe(raw);
    expect(formatInstant(bad as never, TZ)).toBe(raw);
    expect(formatForHome({ at: bad as never, tz: "Asia/Seoul" }, TZ)).toEqual({ home: raw, source: null });
    expect(formatSlot({ at: bad as never, tz: "Asia/Seoul" }, TZ)).toBe(raw || "Not scheduled");
    expect(formatDay(bad)).toBe(raw || "—");
    expect(toLocalInputValue(bad as never, TZ, true)).toBe("");
    expect(isPastDate(bad as never, TZ, now)).toBe(false);
  });

  it("does not stop a board column from being sorted", () => {
    const cards = kanbanColumns([app("a", { updatedAt: bad }), app("b"), app("c", { updatedAt: bad })], settings, false).find((c) => c.status.id === "applied")?.apps;
    expect(cards?.map((a) => a.id).sort()).toEqual(["a", "b", "c"]);
  });
});

/** `at` on text or a list is a built-in function of JavaScript, not a stored time. */
describe.each([["bare text", "2026-12-20", "2026-12-20"], ["a list", ["2026-12-20"], '["2026-12-20"]'], ["a bare number", 20261220, "20261220"]] as [string, unknown, string][])(
  "a deadline or scheduled time stored as %s", (_name, bad, raw) => {
    it("is written out as it was stored", () => {
      expect(formatForHome(bad as never, TZ)).toEqual({ home: raw, source: null });
      expect(formatSlot(bad as never, TZ)).toBe(raw);
    });

    it("is left out of the agenda and counts as not scheduled", () => {
      const records = {
        applications: { bad: app("bad", { statusId: "saved", deadline: bad }) }, companies: {}, contacts: {},
        interviews: { bad: interview("bad", { applicationId: "bad", scheduledAt: bad }) },
      };
      const soon = DateTime.fromISO("2026-12-19T13:00:00.000Z", { zone: "utc" });
      expect(dueThisWeek(records, settings, soon)).toEqual([]);
      expect(overdue(records, settings, soon.plus({ years: 1 }))).toEqual([]);
      expect(bucketFor(bad as never, TZ, soon)).toBe("unscheduled");
    });
  },
);

describe("a readable date", () => {
  it("formatDay shows the day alone", () => {
    expect([formatDay("2026-09-14T02:00:00.000Z"), formatDay("2026-09-14")]).toEqual(["2026-09-14", "2026-09-14"]);
  });
});
