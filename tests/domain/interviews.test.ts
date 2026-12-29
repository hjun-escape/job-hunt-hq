import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { makeDeadline } from "../../src/domain/dates";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildInterview } from "../../src/domain/factories";
import { bucketFor, dayAloneOf, formatSlot, groupInterviews, roundsFor, slotOf } from "../../src/domain/interviews";
import { tasksOf } from "../../src/domain/tasks";
import { interviewsAhead, standing } from "../../src/domain/upcoming";

const NOW = "2026-09-11T00:00:00.000Z";
// Friday 2026-09-11 08:00 in Toronto
const now = DateTime.fromISO("2026-09-11T12:00:00Z", { zone: "utc" });
const z = (at: string, tz = "America/Toronto") => ({ at, tz });

describe("bucketFor", () => {
  it("assigns past, today, this week, next week, later and unscheduled in the home zone", () => {
    expect(bucketFor(z("2026-09-10T20:00:00.000Z"), "America/Toronto", now)).toBe("past");
    expect(bucketFor(z("2026-09-11T11:00:00.000Z"), "America/Toronto", now)).toBe("past");
    expect(bucketFor(z("2026-09-11T20:00:00.000Z"), "America/Toronto", now)).toBe("today");
    expect(bucketFor(z("2026-09-13T15:00:00.000Z"), "America/Toronto", now)).toBe("thisWeek");
    expect(bucketFor(z("2026-09-15T15:00:00.000Z"), "America/Toronto", now)).toBe("nextWeek");
    expect(bucketFor(z("2026-10-01T15:00:00.000Z"), "America/Toronto", now)).toBe("later");
    expect(bucketFor(undefined, "America/Toronto", now)).toBe("unscheduled");
  });

  it("ends the next week with its Sunday, seen from the first and from the last day of this one", () => {
    // Jan 4, 2027 is a Monday and Jan 10 a Sunday.
    const seenOn = (today: string, day: string) => bucketFor(z(`${day}T15:00:00.000Z`), "America/Toronto", DateTime.fromISO(`${today}T12:00:00Z`));
    expect(seenOn("2027-01-04", "2027-01-17")).toBe("nextWeek");
    expect([seenOn("2027-01-10", "2027-01-11"), seenOn("2027-01-10", "2027-01-18")]).toEqual(["nextWeek", "later"]);
  });

  it("still tells past from coming when the home time zone is unknown", () => {
    // Weeks apart, so that the browser's own zone, which stands in, cannot change the answer.
    expect(bucketFor(z("2026-08-01T15:00:00.000Z"), "KST", now)).toBe("past");
    expect(bucketFor(z("2026-10-01T15:00:00.000Z"), "KST", now)).toBe("later");
    expect(bucketFor(z("2026-09-15T15:00:00.000Z"), "KST", now)).toBe("nextWeek");
  });
});

describe("where the clocks go back at midnight", () => {
  const buckets = (zone: string, when: string, times: string[]) => times.map((time) => bucketFor(z(time, zone), zone, DateTime.fromISO(when)));

  // At 01:00 on Oct 31 it is 00:00 again, so 00:30 comes twice: at 00:30 and at 01:30 in UTC.
  it("today ends with its own day, also for a round in an hour that comes twice", () => {
    for (const when of ["2027-10-30T00:30:00Z", "2027-10-30T12:00:00Z", "2027-10-30T23:30:00Z"]) {
      expect(buckets("Atlantic/Azores", when, ["2027-10-30T23:45:00Z", "2027-10-31T00:30:00Z", "2027-10-31T01:30:00Z"])).toEqual(["today", "thisWeek", "thisWeek"]);
    }
    expect(buckets("Atlantic/Azores", "2027-10-31T00:15:00Z", ["2027-10-31T00:30:00Z", "2027-10-31T01:30:00Z", "2027-11-01T00:59:00Z", "2027-11-01T01:00:00Z"])).toEqual(["today", "today", "today", "nextWeek"]);
  });

  // The clocks seldom do this on a Monday. In 2001 they did in Jerusalem, on Sep 24: 00:30 was at 21:30 and at 22:30 in UTC.
  it("a week ends with its Sunday", () => {
    const rounds = ["2001-09-23T20:45:00Z", "2001-09-23T21:30:00Z", "2001-09-23T22:30:00Z"];
    expect(buckets("Asia/Jerusalem", "2001-09-23T20:30:00Z", rounds)).toEqual(["today", "nextWeek", "nextWeek"]);
    expect(buckets("Asia/Jerusalem", "2001-09-19T09:00:00Z", rounds)).toEqual(["thisWeek", "nextWeek", "nextWeek"]);
    expect(buckets("Asia/Jerusalem", "2001-09-12T09:00:00Z", rounds)).toEqual(["nextWeek", "later", "later"]);
  });

  // In Tehran, the last hour of Sunday, Sep 21 came twice in 2014: 23:30 was at 19:00 and at 20:00 in UTC.
  it("the next week ends with its Sunday too, also when the last hour of that comes twice", () => {
    expect(buckets("Asia/Tehran", "2014-09-10T09:00:00Z", ["2014-09-21T19:00:00Z", "2014-09-21T20:00:00Z", "2014-09-21T20:30:00Z"])).toEqual(["nextWeek", "nextWeek", "later"]);
  });
});

describe("a round stored as a bare date", () => {
  const at = (local: string, zone: string) => DateTime.fromISO(local, { zone });
  const buckets = (scheduledAt: { at: string; tz: string }, homeTz: string, times: string[]) => times.map((local) => bucketFor(scheduledAt, homeTz, at(local, homeTz)));

  // Dec 25 is a Friday.
  it.each(["America/Toronto", "Asia/Seoul", "UTC"])("is under Today on its day and on no other one, at home in %s", (tz) => {
    for (const day of ["2026-12-25", "20261225"]) {
      expect(formatSlot(z(day, tz), tz)).toContain("2026-12-25");
      expect(buckets(z(day, tz), tz, ["2026-12-18T12:00", "2026-12-24T00:00", "2026-12-24T12:00", "2026-12-24T19:30", "2026-12-24T23:59"])).toEqual(["nextWeek", "thisWeek", "thisWeek", "thisWeek", "thisWeek"]);
      expect(buckets(z(day, tz), tz, ["2026-12-25T00:00", "2026-12-25T09:00", "2026-12-25T23:59"])).toEqual(["today", "today", "today"]);
      expect(buckets(z(day, tz), tz, ["2026-12-26T00:00", "2026-12-26T12:00"])).toEqual(["past", "past"]);
    }
  });

  it("goes by the day that its line names also in another zone, and is over when that day ends there", () => {
    // In Seoul, the 25th in Toronto ends at 14:00 on the 26th.
    expect(buckets(z("2026-12-25", "America/Toronto"), "Asia/Seoul", ["2026-12-24T23:59", "2026-12-25T00:00", "2026-12-25T23:59", "2026-12-26T13:59", "2026-12-26T14:00"]))
      .toEqual(["thisWeek", "today", "today", "today", "past"]);
    // In Toronto, the 25th in Seoul ends at 10:00 on the 25th.
    expect(buckets(z("2026-12-25", "Asia/Seoul"), "America/Toronto", ["2026-12-24T23:59", "2026-12-25T00:00", "2026-12-25T09:59", "2026-12-25T10:00"]))
      .toEqual(["thisWeek", "today", "today", "past"]);
  });

  it("belongs to the week of that day, whatever the zone", () => {
    for (const homeTz of ["America/Toronto", "Asia/Seoul", "UTC"]) for (const tz of ["America/Toronto", "Asia/Seoul", "UTC"]) {
      const on = (day: string) => bucketFor(z(day, tz), homeTz, at("2026-12-23T12:00", homeTz));
      expect([homeTz, tz, ...["2026-12-27", "2026-12-28", "2027-01-03", "2027-01-04"].map(on)]).toEqual([homeTz, tz, "thisWeek", "nextWeek", "nextWeek", "later"]);
    }
  });

  it("goes by the home zone where its own does not exist", () => {
    expect(buckets(z("2026-12-25", "KST"), "Asia/Seoul", ["2026-12-25T23:59", "2026-12-26T00:00"])).toEqual(["today", "past"]);
  });

  it("stands after the rounds of that day that have a time", () => {
    const round = (id: string, time: string) => buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt: z(time) }, id, NOW);
    // 20:00 on Dec 24 and 15:00 on Dec 25 in Toronto.
    const rounds = [round("day", "2026-12-25"), round("eve", "2026-12-25T01:00:00.000Z"), round("timed", "2026-12-25T20:00:00.000Z")];
    const inOrder = (bucket: "thisWeek" | "today" | "past", local: string) => groupInterviews(rounds, "America/Toronto", at(local, "America/Toronto"))[bucket].map((i) => i.id);
    expect(inOrder("thisWeek", "2026-12-23T09:00")).toEqual(["eve", "timed", "day"]);
    expect(inOrder("today", "2026-12-25T09:00")).toEqual(["timed", "day"]);
    expect(inOrder("past", "2026-12-26T09:00")).toEqual(["day", "timed", "eve"]);
  });

  it("stands after them in the rounds of its application too, and one that nobody can read behind them all", () => {
    const round = (id: string, scheduledAt: unknown, createdAt = NOW) => buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt } as never, id, createdAt);
    const inOrder = (homeTz: string, ...rounds: ReturnType<typeof round>[]) => roundsFor("app_1", rounds, homeTz).map((i) => i.id);
    // 20:00 on Dec 24, and 09:00 and 23:59 on Dec 25 in Toronto, then 00:30 on Dec 26.
    const timed = [["eve", "2026-12-25T01:00:00.000Z"], ["morning", "2026-12-25T14:00:00.000Z"], ["night", "2026-12-26T04:59:00.000Z"], ["after", "2026-12-26T05:30:00.000Z"]].map(([id, time]) => round(id, z(time)));
    const unread = [round("words", z("TBD"), "2026-09-13T00:00:00.000Z"), round("us", z("12/01/2026"), "2026-09-12T00:00:00.000Z"), round("text", "2026-12-25", "2026-09-11T12:00:00.000Z"), round("none", undefined, "2026-09-14T00:00:00.000Z")];
    for (const homeTz of ["America/Toronto", "Asia/Seoul", "UTC", "KST"]) for (const day of ["2026-12-25", "20261225"]) {
      expect(inOrder(homeTz, ...unread, round("day", z(day)), ...timed)).toEqual(["eve", "morning", "night", "day", "after", "text", "us", "words", "none"]);
    }
    // The 25th in Seoul ends at 10:00 in Toronto.
    expect(inOrder("America/Toronto", ...timed, round("day", z("2026-12-25", "Asia/Seoul")))).toEqual(["eve", "morning", "day", "night", "after"]);
    // A zone that does not exist counts as the home zone.
    expect(inOrder("Asia/Seoul", ...timed, round("day", z("2026-12-25", "KST")))).toEqual(["eve", "morning", "day", "night", "after"]);
    expect(inOrder("America/Toronto", ...timed, round("day", z("2026-12-25", "KST")))).toEqual(["eve", "morning", "night", "day", "after"]);
  });
});

/** The tracker never writes that mark on a round, but an import can. */
describe("a round that is marked as a day alone", () => {
  const HOME = "America/Toronto", SEOUL = "Asia/Seoul", END = "2026-12-30T14:59:59.999Z";
  // Each is Wednesday the 30th in Seoul, which begins on Tuesday at 10:00 in Toronto and ends on Wednesday at 10:00.
  const STORED: [string, { dateOnly?: boolean }][] = [["2026-12-30T00:00:00", { dateOnly: true }], ["2026-12-29T15:00:00Z", { dateOnly: true }], ["2026-12-30T02:00:00+09:00", { dateOnly: true }], [END, { dateOnly: true }], ["2026-12-30", {}], ["2026-12-30", { dateOnly: false }]];
  const local = (time: string, zone = HOME) => DateTime.fromISO(time, { zone });

  it.each(STORED)("%s with %j ends with its day in its own zone, under the day that its line names until then", (at, kind) => {
    const stored = Object.freeze({ at, tz: SEOUL, ...kind });
    expect([slotOf(stored, HOME), dayAloneOf(stored, HOME)]).toEqual([{ at: END, tz: SEOUL, dateOnly: true }, "2026-12-30"]);
    expect(formatSlot(stored, HOME)).toMatch(/^2026-12-30 \([^ ]+\)$/);
    expect(["2026-12-27T23:59", "2026-12-28T00:00", "2026-12-29T23:59", "2026-12-30T00:00", "2026-12-30T09:59", "2026-12-30T10:00"].map((time) => bucketFor(stored, HOME, local(time)))).toEqual(["nextWeek", "thisWeek", "thisWeek", "today", "today", "past"]);
    expect(["2026-12-29T23:59", "2026-12-30T00:00", "2026-12-30T23:59", "2026-12-31T00:00"].map((time) => bucketFor(stored, SEOUL, local(time, SEOUL)))).toEqual(["thisWeek", "today", "today", "past"]);
  });

  it("goes by the home zone where its own does not exist", () => {
    const stored = { at: "2026-12-30T00:00:00", tz: "KST", dateOnly: true };
    expect([slotOf(stored, HOME), dayAloneOf(stored, HOME)]).toEqual([{ at: "2026-12-31T04:59:59.999Z", tz: HOME, dateOnly: true }, "2026-12-30"]);
    expect(["2026-12-30T00:00", "2026-12-30T23:59", "2026-12-31T00:00"].map((time) => bucketFor(stored, HOME, local(time)))).toEqual(["today", "today", "past"]);
  });

  it("goes by the home zone too where it ends with the day there already, and never by the zone of the browser", () => {
    // It keeps its own zone then. As the day ends in Pago Pago, it is the next one already nearly everywhere else.
    for (const [home, at] of [["Pacific/Pago_Pago", "2026-12-31T10:59:59.999Z"], [HOME, "2026-12-31T04:59:59.999Z"]]) {
      const stored = Object.freeze({ at, tz: "KST", dateOnly: true });
      expect([home, slotOf(stored, home), dayAloneOf(stored, home)]).toEqual([home, stored, "2026-12-30"]);
      expect(["2026-12-29T23:59", "2026-12-30T00:00", "2026-12-30T23:59", "2026-12-31T00:00"].map((time) => bucketFor(stored, home, local(time, home)))).toEqual(["thisWeek", "today", "today", "past"]);
    }
  });

  // In the night after that day the clocks go back to midnight, which comes twice then.
  it.each([
    ["Atlantic/Azores", "2026-10-24T12:00:00Z", "2026-10-24", "2026-10-24T23:59:59.999Z"],
    ["America/Havana", "2026-10-31T16:00:00Z", "2026-10-31", "2026-11-01T03:59:59.999Z"],
  ])("ends with its day in %s too, where %s stands in it and midnight comes twice", (tz, at, day, end) => {
    const stored = Object.freeze({ at, tz, dateOnly: true }), slot = slotOf(stored, HOME);
    expect([slot, dayAloneOf(stored, HOME), slotOf(slot, HOME), dayAloneOf(slot, HOME)]).toEqual([{ at: end, tz, dateOnly: true }, day, slot, day]);
    for (const round of [stored, slot]) expect(formatSlot(round, HOME)).toMatch(new RegExp(`^${day} \\([^ ]+\\)$`));
    expect(["00:00", "12:00", "23:59"].map((time) => bucketFor(stored, tz, local(`${day}T${time}`, tz)))).toEqual(["today", "today", "today"]);
    expect(bucketFor(stored, tz, DateTime.fromISO(end).plus(1))).toBe("past");
  });

  it("stands after the rounds of that day that have a time, and beside those that leave it out", () => {
    const round = (id: string, scheduledAt: object, createdAt = NOW) => buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt } as never, id, createdAt);
    const rounds = [round("midnight", { at: "2026-12-30T00:00:00", tz: HOME, dateOnly: true }), round("bare", z("2026-12-30")), round("ten", z("2026-12-30T10:00:00")), round("next", z("2026-12-31T05:30:00.000Z"))];
    expect(roundsFor("app_1", rounds, HOME).map((i) => i.id)).toEqual(["ten", "midnight", "bare", "next"]);
    expect(groupInterviews(rounds, HOME, local("2026-12-30T09:00")).today.map((i) => i.id)).toEqual(["ten", "midnight", "bare"]);
  });

  it("has no day alone where it has a time, and none where nobody can read it", () => {
    for (const at of ["2026-12-30T00:00:00", "2026-12-29T15:00:00.000Z", "2026-12-30T00:00:00+09:00"]) for (const kind of [{ dateOnly: false }, {}]) expect([at, dayAloneOf({ at, tz: SEOUL, ...kind }, HOME)]).toEqual([at, ""]);
    for (const stored of [undefined, null, "2026-12-30", ["2026-12-30"], 20261230, {}, { at: "TBD", tz: SEOUL, dateOnly: true }, { at: 20261230, tz: SEOUL, dateOnly: true }, { at: "2026-12", tz: SEOUL }, { tz: SEOUL, dateOnly: true }] as never[]) {
      expect([stored, dayAloneOf(stored, HOME), bucketFor(stored, HOME, now)]).toEqual([stored, "", "unscheduled"]);
    }
  });
});

describe("rounds whose times are written in another way", () => {
  const round = (id: string, scheduledAt: { at: string; tz: string }) => buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt }, id, NOW);
  // The same moment twice, 19:00 on Dec 25 in Toronto, then that day without a time. By the text, the last comes between them.
  const utc = round("utc", z("2026-12-26T00:00:00.000Z")), seoul = round("seoul", z("2026-12-26T09:00:00+09:00", "Asia/Seoul")), day = round("day", z("2026-12-25"));

  it("stand in the order of the moments, and those of one moment as they came in", () => {
    for (const [rounds, first, second] of [[[day, utc, seoul], "utc", "seoul"], [[seoul, day, utc], "seoul", "utc"]] as const) {
      const at = (local: string) => groupInterviews([...rounds], "America/Toronto", DateTime.fromISO(local, { zone: "America/Toronto" }));
      const ids = (list: { id: string }[]) => list.map((i) => i.id);
      expect(ids(roundsFor("app_1", [...rounds], "America/Toronto"))).toEqual([first, second, "day"]);
      expect([ids(at("2026-12-23T09:00").thisWeek), ids(at("2026-12-25T09:00").today), ids(at("2026-12-26T09:00").past)]).toEqual([[first, second, "day"], [first, second, "day"], ["day", first, second]]);
    }
  });

  it("so do those without a time by when they were added", () => {
    const added = (id: string, createdAt: string) => buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, id, createdAt);
    const rounds = [added("later", "2026-12-26T04:00:00.000Z"), added("seoul", "2026-12-26T09:00:00+09:00"), added("utc", "2026-12-26T00:00:00.000Z")];
    expect(groupInterviews(rounds, "America/Toronto", now).unscheduled.map((i) => i.id)).toEqual(["seoul", "utc", "later"]);
    expect(roundsFor("app_1", rounds, "America/Toronto").map((i) => i.id)).toEqual(["seoul", "utc", "later"]);
  });
});

describe("a round whose time is stored without a zone", () => {
  const HOME = "America/Toronto", at = "2026-12-26T02:00:00";
  const local = (time: string) => DateTime.fromISO(time, { zone: HOME });

  it("is at that time in its own zone, or at home where it has none that a browser knows", () => {
    expect(slotOf(Object.freeze(z(at, "Asia/Seoul")), HOME)).toEqual({ at: "2026-12-25T17:00:00.000Z", tz: "Asia/Seoul", dateOnly: false });
    for (const tz of ["KST", undefined] as string[]) expect(slotOf({ at, tz }, HOME)).toEqual({ at: "2026-12-26T07:00:00.000Z", tz: HOME, dateOnly: false });
    for (const own of ["2026-12-26T02:00:00Z", "2026-12-26T02:00:00+09:00"]) for (const tz of ["Asia/Seoul", "KST"]) expect(slotOf(z(own, tz), HOME)).toEqual({ at: own, tz, dateOnly: false });
  });

  it("stands where its line says, until then", () => {
    // 12:00 on Friday at home.
    const buckets = (tz: string) => ["2026-12-24T12:00", "2026-12-25T11:59", "2026-12-25T12:01", "2026-12-26T01:59", "2026-12-26T02:01"].map((time) => bucketFor(z(at, tz), HOME, local(time)));
    expect(formatSlot(z(at, "Asia/Seoul"), HOME)).toMatch(/^2026-12-25 .*12:00 .* · 2026-12-26 .*02:00 .* there$/);
    expect(buckets("Asia/Seoul")).toEqual(["thisWeek", "today", "past", "past", "past"]);
    expect(formatSlot(z(at, "KST"), HOME)).toMatch(/^2026-12-26 .*02:00 [^·]*$/);
    expect(buckets("KST")).toEqual(["thisWeek", "thisWeek", "thisWeek", "today", "past"]);
  });

  it("stands among the other rounds by its moment", () => {
    const round = (id: string, time: string, tz?: string) => buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt: z(time, tz) }, id, NOW);
    // From 11:00 to 13:00 on the 25th at home, and 02:00 on the 26th.
    const rounds = [round("home", at), round("after", "2026-12-25T18:00:00.000Z"), round("seoul", at, "Asia/Seoul"), round("before", "2026-12-25T16:00:00.000Z")];
    expect(roundsFor("app_1", rounds, HOME).map((i) => i.id)).toEqual(["before", "seoul", "after", "home"]);
    expect(groupInterviews(rounds, HOME, local("2026-12-25T09:00")).today.map((i) => i.id)).toEqual(["before", "seoul", "after"]);
  });

  it("is due on the dashboard at that moment, from six days before, and so is a deadline", () => {
    const settings = defaultSettings(HOME, NOW);
    const due = (stored: object, from: string) => {
      const job = buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "saved", deadline: stored } as never, "app_1", NOW);
      const round = buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt: stored } as never, "iv_1", NOW);
      const records = { applications: { app_1: job }, companies: {}, contacts: {}, interviews: { iv_1: round } }, utc = (ms: number) => new Date(ms).toISOString();
      const deadlines = tasksOf(records, settings, local(from)).filter(({ list, over }) => !over && ["today", "next"].includes(list)).map(({ closesAt }) => ["deadline", utc(closesAt)]);
      const { day, noTimeYet } = standing(round, HOME, local(from));
      const rounds = interviewsAhead(records, settings, local(from)).filter(({ days }) => days <= 6).map(({ start }) => ["interview", utc(start)]);
      return [...deadlines, ...rounds, ...(noTimeYet ? [["no time yet", day]] : [])];
    };
    const both = (moment: string) => [["deadline", moment], ["interview", moment]];
    for (const [tz, moment, firstDay, lastDay] of [["Asia/Seoul", "2026-12-25T17:00:00.000Z", "2026-12-19", "2026-12-25"], ["KST", "2026-12-26T07:00:00.000Z", "2026-12-20", "2026-12-26"]]) {
      const from = (day: string, days = 0) => local(`${day}T01:00`).plus({ days }).toISO()!;
      expect([from(firstDay, -1), from(firstDay), from(lastDay), from(lastDay, 1)].map((time) => due({ at, tz, dateOnly: false }, time))).toEqual([[], both(moment), both(moment), []]);
    }
    // One that is marked as a day alone is due until the end of that day in Seoul, 10:00 at home. The round has no time until then.
    for (const time of ["T00:00:00", "T23:59:59", "T00:00:00+09:00", ""]) expect(["2026-12-25T09:59", "2026-12-25T10:00"].map((from) => due({ at: `2026-12-25${time}`, tz: "Asia/Seoul", dateOnly: true }, from)))
      .toEqual([[["deadline", makeDeadline("2026-12-25", "Asia/Seoul", true).at], ["no time yet", "2026-12-25"]], []]);
  });
});

describe("groupInterviews / roundsFor / formatSlot", () => {
  const ivs = [
    buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt: z("2026-09-15T15:00:00.000Z") }, "iv_next", NOW),
    buildInterview({ applicationId: "app_1", roundTypeId: "recruiter-screen", scheduledAt: z("2026-09-10T20:00:00.000Z") }, "iv_past", NOW),
    buildInterview({ applicationId: "app_2", roundTypeId: "oa" }, "iv_none", "2026-09-12T00:00:00.000Z"),
    buildInterview({ applicationId: "app_1", roundTypeId: "system-design", scheduledAt: z("2026-09-11T20:00:00.000Z") }, "iv_today", NOW),
  ];
  it("groups and orders upcoming ascending, past descending", () => {
    const g = groupInterviews(ivs, "America/Toronto", now);
    expect(g.today.map((i) => i.id)).toEqual(["iv_today"]);
    expect(g.nextWeek.map((i) => i.id)).toEqual(["iv_next"]);
    expect(g.past.map((i) => i.id)).toEqual(["iv_past"]);
    expect(g.unscheduled.map((i) => i.id)).toEqual(["iv_none"]);
  });
  it("lists an application's rounds scheduled first, then unscheduled", () => {
    expect(roundsFor("app_1", ivs, "America/Toronto").map((i) => i.id)).toEqual(["iv_past", "iv_today", "iv_next"]);
    expect(roundsFor("app_2", ivs, "America/Toronto").map((i) => i.id)).toEqual(["iv_none"]);
    const later = buildInterview({ applicationId: "app_1", roundTypeId: "oa" }, "iv_later", "2026-09-13T00:00:00.000Z");
    const unread = buildInterview({ applicationId: "app_1", roundTypeId: "oa", scheduledAt: z("TBD") }, "iv_unread", "2026-09-12T00:00:00.000Z");
    expect(roundsFor("app_1", [later, unread, ...ivs], "America/Toronto").map((i) => i.id)).toEqual(["iv_past", "iv_today", "iv_next", "iv_unread", "iv_later"]);
  });
  it("formats a slot in the home zone with the source zone when different", () => {
    expect(formatSlot(z("2026-09-15T05:00:00.000Z", "Asia/Seoul"), "America/Toronto")).toMatch(/2026-09-15 .*01:00.*14:00.*there/);
    expect(formatSlot(undefined, "America/Toronto")).toBe("Not scheduled");
  });
});
