import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { dueThisWeek, followUpFlags, overdue, upcomingInterviews } from "../../src/domain/agenda";
import { reachedApplied } from "../../src/domain/appliedOn";
import { compareDates, formatForHome, makeDeadline } from "../../src/domain/dates";
import { browserTimeZone, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { slotOf } from "../../src/domain/interviews";

const NOW = "2026-09-14T00:00:00.000Z";
// Monday 2026-09-14 09:00 in Toronto
const now = DateTime.fromISO("2026-09-14T13:00:00.000Z", { zone: "utc" });
const settings = defaultSettings("America/Toronto", NOW);
const app = (id: string, extra: Partial<Parameters<typeof buildApplication>[0]> = {}) =>
  buildApplication({ companyId: "co_1", title: `Role ${id}`, countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 3, ...extra }, id, NOW);
/** A job that nobody has applied to yet. */
const saved = (id: string, extra: Parameters<typeof app>[1] = {}) => app(id, { statusId: "saved", maxStageRank: 1, ...extra });
const base = () => ({ applications: {}, companies: { co_1: buildCompany({ name: "Shopify" }, "co_1", NOW) }, contacts: {}, interviews: {} });

describe("agenda", () => {
  it("merges deadlines, next actions and interviews inside the next seven home-zone days, sorted by time", () => {
    const records = base();
    records.applications = {
      a: app("a", { deadline: { at: "2026-09-16T03:59:59.000Z", tz: "America/Toronto", dateOnly: true } }), // Tue 15 (date-only)
      b: app("b", { nextAction: "Ping recruiter", nextActionDue: "2026-09-14" }),                             // today
      c: app("c", { deadline: { at: "2026-09-22T03:59:59.000Z", tz: "America/Toronto", dateOnly: true } }), // Mon 21: outside
      d: app("d", { statusId: "rejected", nextActionDue: "2026-09-15" }),                                    // closed: ignored
    };
    records.interviews = {
      iv1: buildInterview({ applicationId: "a", roundTypeId: "coding", scheduledAt: { at: "2026-09-18T14:00:00.000Z", tz: "Asia/Seoul" } }, "iv1", NOW),
      iv2: buildInterview({ applicationId: "a", roundTypeId: "final", scheduledAt: { at: "2026-09-18T15:00:00.000Z", tz: "Asia/Seoul" }, outcome: "cancelled" }, "iv2", NOW),
    };
    const items = dueThisWeek(records, settings, now);
    expect(items.map((i) => `${i.kind}:${i.applicationId}`)).toEqual(["nextAction:b", "deadline:a", "interview:a"]);
    expect(items[0]).toMatchObject({ company: "Shopify", title: "Role b", detail: "Next action: Ping recruiter", dateOnly: true });
    expect(items[2]).toMatchObject({ interviewId: "iv1", detail: "Coding interview", dateOnly: false, tz: "Asia/Seoul" });
    expect(items[1]).toMatchObject({ tz: "America/Toronto", dateOnly: true });
  });

  it.each([["is gone", {}], ["has no name", { co_1: buildCompany({ name: "" }, "co_1", NOW) }], ["has a name of blanks", { co_1: buildCompany({ name: "  " }, "co_1", NOW) }]])("names a company that %s with ? in every kind of line", (_, companies) => {
    const records = { ...base(), companies, applications: {
      a: saved("a", { deadline: makeDeadline("2026-09-15", "America/Toronto", true), nextAction: "Ping recruiter", nextActionDue: "2026-09-14" }), b: saved("b", { deadline: makeDeadline("2026-09-12", "America/Toronto", true), nextAction: "Send notes", nextActionDue: "2026-09-10" }),
    }, interviews: { iv1: buildInterview({ applicationId: "a", roundTypeId: "coding", scheduledAt: { at: "2026-09-18T14:00:00.000Z", tz: "Asia/Seoul" } }, "iv1", NOW) } };
    expect([dueThisWeek, overdue].map((by) => by(records, settings, now).map((i) => [i.kind, i.company]))).toEqual([[["nextAction", "?"], ["deadline", "?"], ["interview", "?"]], [["nextAction", "?"], ["deadline", "?"]]]);
  });

  it("lists overdue next actions and passed deadlines that were never applied to, for open applications only", () => {
    const records = base();
    records.applications = {
      a: app("a", { nextAction: "Send thank-you", nextActionDue: "2026-09-10" }),
      b: saved("b", { deadline: { at: "2026-09-12T03:59:59.000Z", tz: "America/Toronto", dateOnly: true } }),
      c: app("c", { deadline: { at: "2026-09-12T03:59:59.000Z", tz: "America/Toronto", dateOnly: true }, appliedAt: "2026-09-11" }),
      d: app("d", { statusId: "ghosted", nextActionDue: "2026-09-01" }),
      e: app("e", { nextActionDue: "2026-09-14" }), // today is not overdue
    };
    const items = overdue(records, settings, now);
    expect(items.map((i) => `${i.kind}:${i.applicationId}`)).toEqual(["nextAction:a", "deadline:b"]);
    expect(items[1].detail).toBe("Deadline passed, not applied");
  });

  describe("a passed deadline", () => {
    const deadline = { at: "2026-09-12T03:59:59.000Z", tz: "America/Toronto", dateOnly: true };
    const withoutApplied = { ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.filter((s) => s.id !== "applied") } };
    type Extra = Parameters<typeof app>[1];

    it.each<[string, Extra, "listed" | "left out", typeof settings?]>([
      ["at Saved", { statusId: "saved", maxStageRank: 1 }, "listed"],
      ["at Preparing", { statusId: "preparing", maxStageRank: 2 }, "listed"],
      ["at Applied, where a move on the board writes no date", {}, "left out"],
      ["at Applied, the day not known", { appliedDayUnknown: true }, "left out"],
      ["at Screening without a date", { statusId: "screening", maxStageRank: 4 }, "left out"],
      ["at Interviewing without a date", { statusId: "interviewing", maxStageRank: 6 }, "left out"],
      ["at Saved again after Applied", { statusId: "saved", activity: [{ at: "2026-09-10T15:00:00.000Z", type: "status", from: "applied", to: "saved" }] }, "listed"],
      ["at Saved with an applied date", { statusId: "saved", appliedAt: "2026-09-11" }, "left out"],
      ["at Saved with an applied date that nobody can read", { statusId: "saved", appliedAt: "09/11/2026" }, "listed"],
      ["at Saved with a number as the applied date", { statusId: "saved", appliedAt: 20260911 as never }, "listed"],
      ["at Screening with an applied date that nobody can read", { statusId: "screening", appliedAt: "09/11/2026" }, "left out"],
      ["at Screening while there is no Applied stage", { statusId: "screening", maxStageRank: 4 }, "listed", withoutApplied],
      ["at Screening with a date while there is no Applied stage", { statusId: "screening", appliedAt: "2026-09-11" }, "left out", withoutApplied],
    ])("of a job %s goes by whether it was applied to", (_name, extra, answer, by = settings) => {
      const a = app("a", { deadline, ...extra });
      const late = overdue({ ...base(), applications: { a } }, by, now);
      expect(late.map((i) => i.detail)).toEqual(answer === "listed" ? ["Deadline passed, not applied"] : []);
      // The same answer as every other page gives.
      expect(reachedApplied(a, by)).toBe(answer === "left out");
    });
  });

  it.each([["Africa/Cairo", "2026-04-24", "2026-05-01"], ["America/Santiago", "2026-09-06", "2026-09-13"]])("ends the week with its seventh day in %s, where the clocks change at midnight on the first", (homeTz, first, next) => {
    const day = (iso: string, days = 0) => DateTime.fromISO(iso, { zone: homeTz }).plus({ days }), last = day(next, -1).toISODate()!;
    const applications = {
      a: app("a", { nextActionDue: first }), b: app("b", { nextActionDue: last }), c: app("c", { nextActionDue: next }),
      d: app("d", { deadline: { at: day(next).toUTC().toISO()!, tz: homeTz, dateOnly: false } }), e: app("e", { deadline: { at: day(next).minus({ minutes: 1 }).toUTC().toISO()!, tz: homeTz, dateOnly: false } }),
    };
    for (const hour of [1, 10, 23]) expect(dueThisWeek({ ...base(), applications }, { ...settings, homeTz }, day(first).set({ hour })).map((i) => i.applicationId)).toEqual(["a", "b", "e"]);
  });

  it("puts deadlines in the order of their moments, however they are written", () => {
    // 19:00 on Dec 25 in Toronto, twice, and the end of that day. By the text, the last comes between them.
    const written = { utc: { at: "2026-12-26T00:00:00.000Z", tz: "UTC", dateOnly: false }, seoul: { at: "2026-12-26T09:00:00+09:00", tz: "Asia/Seoul", dateOnly: false }, day: { at: "2026-12-25", tz: "America/Toronto", dateOnly: true } };
    const listed = (ids: (keyof typeof written)[], local: string, by: typeof overdue) =>
      by({ ...base(), applications: Object.fromEntries(ids.map((id) => [id, saved(id, { deadline: written[id] })])) }, settings, DateTime.fromISO(local, { zone: "America/Toronto" })).map((i) => i.applicationId);
    for (const [by, local] of [[overdue, "2026-12-27T09:00"], [dueThisWeek, "2026-12-24T09:00"]] as const) {
      expect(listed(["day", "utc", "seoul"], local, by)).toEqual(["utc", "seoul", "day"]);
      expect(listed(["seoul", "day", "utc"], local, by)).toEqual(["seoul", "utc", "day"]);
    }
  });

  it("puts a day alone behind the times of that day, however it is stored, as the column of the Applications page does", () => {
    const tz = "America/Toronto", plans: Record<string, object> = { midnight: { at: "2026-12-30T00:00:00", tz, dateOnly: true }, ten: { at: "2026-12-30T10:00:00", tz, dateOnly: false }, bare: { at: "2026-12-30", tz }, made: makeDeadline("2026-12-30", tz, true) };
    const at = (local: string) => DateTime.fromISO(local, { zone: tz });
    for (const ids of [["midnight", "ten", "bare", "made"], ["made", "bare", "midnight", "ten"]]) {
      const inOrder = ["ten", ...ids.filter((id) => id !== "ten")];
      const applications = Object.fromEntries(ids.map((id) => [id, saved(id, { deadline: plans[id] as never })]));
      for (const [by, local] of [[dueThisWeek, "2026-12-28T09:00"], [overdue, "2026-12-31T00:00"]] as const) expect(by({ ...base(), applications }, settings, at(local)).map((i) => [i.applicationId, i.dateOnly])).toEqual(inOrder.map((id) => [id, id !== "ten"]));
      expect([...ids].sort((a, b) => compareDates(slotOf(plans[a] as never, tz).at, slotOf(plans[b] as never, tz).at))).toEqual(inOrder);
      const interviews = Object.fromEntries(ids.map((id) => [id, buildInterview({ applicationId: "a", roundTypeId: "coding", scheduledAt: plans[id] as never }, id, NOW)]));
      expect(dueThisWeek({ ...base(), applications: { a: app("a") }, interviews }, settings, at("2026-12-28T09:00")).map((i) => [i.interviewId, i.dateOnly])).toEqual(inOrder.map((id) => [id, id !== "ten"]));
      expect(upcomingInterviews(Object.values(interviews), tz, at("2026-12-30T23:59")).map((i) => i.id)).toEqual(inOrder.slice(1));
    }
  });

  it("goes by the browser's own zone where the home zone does not exist", () => {
    const records = { ...base(), applications: {
      passed: saved("passed", { deadline: makeDeadline("2026-08-01", "America/Toronto", true) }), bare: saved("bare", { deadline: { at: "2026-08-02", tz: "KST", dateOnly: true } }),
      late: app("late", { nextAction: "Ping recruiter", nextActionDue: "2026-08-03" }), soon: app("soon", { nextAction: "Send notes", nextActionDue: "2026-09-16" }),
      next: saved("next", { deadline: makeDeadline("2026-09-17", "America/Toronto", true) }),
    } };
    const lists = (homeTz: string) => [overdue, dueThisWeek].map((by) => by(records, { ...settings, homeTz }, now));
    expect(lists("KST").map((items) => items.map((i) => `${i.kind}:${i.applicationId}`))).toEqual([["deadline:passed", "deadline:bare", "nextAction:late"], ["nextAction:soon", "deadline:next"]]);
    expect(lists("KST")).toEqual(lists(browserTimeZone()));
  });

  describe("a deadline stored as a bare date", () => {
    const listed = (deadline: unknown, homeTz: string, now: DateTime) => {
      const records = { ...base(), applications: { a: saved("a", { deadline: deadline as never }) } };
      const by = (list: typeof overdue) => list(records, { ...settings, homeTz }, now);
      return { due: by(dueThisWeek), over: by(overdue) };
    };
    const at = (local: string, zone = "America/Toronto") => DateTime.fromISO(local, { zone });

    it.each(["America/Toronto", "Asia/Seoul", "UTC"])("is overdue only once that day is over in its own zone, seen from %s", (homeTz) => {
      for (const kind of [{ dateOnly: true }, {}]) {
        const over = (local: string) => listed({ at: "2026-12-25", tz: "America/Toronto", ...kind }, homeTz, at(local)).over.map((i) => `${i.kind}:${i.applicationId}`);
        expect(["2026-12-24T19:30", "2026-12-25T00:00", "2026-12-25T12:00", "2026-12-25T23:59"].map(over)).toEqual([[], [], [], []]);
        expect(["2026-12-26T00:00", "2027-01-05T12:00"].map(over)).toEqual([["deadline:a"], ["deadline:a"]]);
      }
    });

    it("is listed in every hour like the one that the tracker makes of that day, and so always on one of the two lists", () => {
      for (const homeTz of ["America/Toronto", "Asia/Seoul", "UTC"]) for (const tz of ["America/Toronto", "Asia/Seoul", "Pacific/Auckland"]) for (let hour = 0; hour < 96; hour += 1) {
        const now = at("2026-12-23T12:30").plus({ hours: hour });
        const bare = listed({ at: "2026-12-25", tz }, homeTz, now);
        expect([homeTz, tz, hour, bare]).toEqual([homeTz, tz, hour, listed(makeDeadline("2026-12-25", tz, true), homeTz, now)]);
        expect(bare.due.length + bare.over.length).toBeGreaterThan(0);
      }
    });

    it("goes by the home zone where its own does not exist", () => {
      const over = (now: DateTime) => listed({ at: "2026-12-25", tz: "KST", dateOnly: true }, "Asia/Seoul", now).over.length;
      expect([over(at("2026-12-25T23:59", "Asia/Seoul")), over(at("2026-12-26T00:00", "Asia/Seoul"))]).toEqual([0, 1]);
    });
  });

  describe("a round stored as a bare date", () => {
    const at = (local: string, zone = "America/Toronto") => DateTime.fromISO(local, { zone });
    const mk = (id: string, time: string, tz = "America/Toronto") => buildInterview({ applicationId: "a", roundTypeId: "coding", scheduledAt: { at: time, tz } }, id, NOW);
    const due = (rounds: ReturnType<typeof mk>[], homeTz: string, now: DateTime) =>
      dueThisWeek({ ...base(), applications: { a: app("a") }, interviews: Object.fromEntries(rounds.map((i) => [i.id, i])) }, { ...settings, homeTz }, now);
    const ahead = (rounds: ReturnType<typeof mk>[], homeTz: string, now: DateTime) => upcomingInterviews(rounds, homeTz, now).map((i) => i.id);

    it.each(["America/Toronto", "Asia/Seoul", "UTC"])("is on both lists of the dashboard until its day is over, at home in %s", (tz) => {
      const lists = (local: string) => [due([mk("iv", "2026-12-25", tz)], tz, at(local, tz)).map((i) => i.interviewId), ahead([mk("iv", "2026-12-25", tz)], tz, at(local, tz))];
      for (const local of ["2026-12-24T09:00", "2026-12-24T19:30", "2026-12-25T00:00", "2026-12-25T09:00", "2026-12-25T23:59"]) expect([local, lists(local)]).toEqual([local, [["iv"], ["iv"]]]);
      expect(lists("2026-12-26T00:00")).toEqual([[], []]);
    });

    it("is shown as its day, wherever it is and wherever home is", () => {
      for (const homeTz of ["America/Toronto", "Asia/Seoul", "UTC"]) for (const tz of ["America/Toronto", "Asia/Seoul", "Pacific/Auckland", "KST"]) {
        const [item] = due([mk("iv", "2026-12-25", tz)], homeTz, at("2026-12-23T12:00"));
        expect(item).toMatchObject({ kind: "interview", interviewId: "iv", dateOnly: true, detail: "Coding interview" });
        expect(formatForHome({ at: item.at, tz: item.tz as string, dateOnly: item.dateOnly }, homeTz)).toEqual({ home: expect.stringContaining("2026-12-25"), source: null });
        expect(item.at).toBe(makeDeadline("2026-12-25", tz === "KST" ? homeTz : tz, true).at);
      }
    });

    it("is due in the same hours as a deadline on that day", () => {
      for (const homeTz of ["America/Toronto", "Asia/Seoul", "UTC"]) for (const tz of ["America/Toronto", "Asia/Seoul", "Pacific/Auckland"]) for (let hour = 0; hour < 240; hour += 3) {
        const now = at("2026-12-17T12:30").plus({ hours: hour });
        const deadline = dueThisWeek({ ...base(), applications: { a: app("a", { deadline: makeDeadline("2026-12-25", tz, true) }) } }, { ...settings, homeTz }, now);
        expect([homeTz, tz, hour, due([mk("iv", "2026-12-25", tz)], homeTz, now).map((i) => i.at)]).toEqual([homeTz, tz, hour, deadline.map((i) => i.at)]);
      }
    });

    it("comes after the rounds of that day that have a time, and before those of the next day", () => {
      // 20:00 on Dec 24, 15:00 on Dec 25 and 09:00 on Dec 26, in Toronto.
      const rounds = [mk("next", "2026-12-26T14:00:00.000Z"), mk("day", "2026-12-25"), mk("eve", "2026-12-25T01:00:00.000Z"), mk("timed", "2026-12-25T20:00:00.000Z")];
      const inOrder = ["eve", "timed", "day", "next"];
      expect(ahead(rounds, "America/Toronto", at("2026-12-24T09:00"))).toEqual(inOrder);
      expect(due(rounds, "America/Toronto", at("2026-12-24T09:00")).map((i) => i.interviewId)).toEqual(inOrder);
      expect(upcomingInterviews(rounds, "America/Toronto", at("2026-12-24T09:00"), 2).map((i) => i.id)).toEqual(["eve", "timed"]);
    });
  });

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
  });

  it("returns the next pending interviews in time order, capped", () => {
    const mk = (id: string, at: string, outcome: "pending" | "passed" = "pending") =>
      buildInterview({ applicationId: "a", roundTypeId: "coding", scheduledAt: { at, tz: "America/Toronto" }, outcome }, id, NOW);
    const list = [mk("late", "2026-10-01T14:00:00.000Z"), mk("soon", "2026-09-15T14:00:00.000Z"), mk("past", "2026-09-01T14:00:00.000Z"), mk("done", "2026-09-16T14:00:00.000Z", "passed"),
      buildInterview({ applicationId: "a", roundTypeId: "coding" }, "unscheduled", NOW)];
    expect(upcomingInterviews(list, "America/Toronto", now).map((i) => i.id)).toEqual(["soon", "late"]);
    expect(upcomingInterviews(list, "America/Toronto", now, 1).map((i) => i.id)).toEqual(["soon"]);
  });

  it("ignores interviews whose application no longer exists", () => {
    const records = base();
    records.applications = { a: app("a") };
    records.interviews = {
      keep: buildInterview({ applicationId: "a", roundTypeId: "coding", scheduledAt: { at: "2026-09-16T14:00:00.000Z", tz: "America/Toronto" } }, "keep", NOW),
      orphan: buildInterview({ applicationId: "gone", roundTypeId: "coding", scheduledAt: { at: "2026-09-16T15:00:00.000Z", tz: "America/Toronto" } }, "orphan", NOW),
    };
    expect(dueThisWeek(records, settings, now).map((i) => i.interviewId)).toEqual(["keep"]);
    expect(upcomingInterviews(Object.values(records.interviews), "America/Toronto", now, 5, records.applications).map((i) => i.id)).toEqual(["keep"]);
  });
});
