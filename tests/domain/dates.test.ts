import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { DateTime, Settings as Luxon } from "luxon";
import {
  atWords, byWords, compareDates, completeDeadline, completeYear, dayAndTime, dayAsInstant, dayOf, dayWords, isValidZone, usableZone, localToUtcIso, makeDeadline, makeZoned, formatForHome, formatInstant, readDate, shortDay, sortDate, timeOf,
  toLocalInputValue, todayIso, daysToDeadline, daysUntil, isPastDate, urgency,
} from "../../src/domain/dates";
import { browserTimeZone } from "../../src/domain/defaults";
import type { Deadline } from "../../src/domain/types";
import { at, now, TZ } from "./made";

describe("zones and conversion", () => {
  it("validates IANA zones", () => {
    expect(isValidZone("Asia/Seoul")).toBe(true);
    expect(isValidZone("Mars/Olympus")).toBe(false);
  });
  it("uses the home zone for one Luxon does not know, and the browser's for an unknown home zone", () => {
    expect(usableZone("Asia/Seoul", "America/Toronto")).toBe("Asia/Seoul");
    expect(usableZone("PST", "America/Toronto")).toBe("PST");
    for (const unknown of ["KST", "", undefined, null, 9, {}]) expect(usableZone(unknown, "America/Toronto")).toBe("America/Toronto");
    expect(usableZone("KST", "Home")).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
  it("converts a Seoul local time to UTC", () => {
    expect(localToUtcIso("2026-09-20T14:00", "Asia/Seoul")).toBe("2026-09-20T05:00:00.000Z");
  });
  it("throws on an invalid local time", () => {
    expect(() => localToUtcIso("nope", "Asia/Seoul")).toThrow();
  });
});

describe("makeDeadline / makeZoned", () => {
  it("date-only ends the day in the source zone", () => {
    expect(makeDeadline("2026-09-20", "Asia/Seoul", true)).toEqual({ at: "2026-09-20T14:59:59.999Z", tz: "Asia/Seoul", dateOnly: true });
  });
  it("timed deadline keeps the instant", () => {
    expect(makeDeadline("2026-09-20T09:30", "America/Toronto", false).at).toBe("2026-09-20T13:30:00.000Z");
  });
  it("makeZoned wraps an instant with its zone", () => {
    expect(makeZoned("2026-09-20T09:30", "America/Vancouver")).toEqual({ at: "2026-09-20T16:30:00.000Z", tz: "America/Vancouver" });
  });
});

describe("completeDeadline", () => {
  it("ends a bare date with that day in its own zone, as makeDeadline does", () => {
    const made = makeDeadline("2026-12-25", "Asia/Seoul", true);
    for (const at of ["2026-12-25", "20261225"]) for (const kind of [{ dateOnly: true }, { dateOnly: false }, {}]) expect(completeDeadline({ at, tz: "Asia/Seoul", ...kind } as Deadline, TZ)).toEqual(made);
    expect(completeDeadline({ at: "2026-12-25", tz: "KST", dateOnly: true }, TZ)).toEqual(makeDeadline("2026-12-25", TZ, true));
  });
  it("reads a time without a zone in its own zone, or at home where it has none that a browser knows", () => {
    for (const at of ["2026-12-26T02:00:00", "2026-12-26T02:00", "2026-12-26t02:00:00.000", "20261226T020000"]) for (const homeTz of [TZ, "Asia/Seoul", "UTC"]) {
      expect(completeDeadline(Object.freeze({ at, tz: "Asia/Seoul", dateOnly: false }), homeTz)).toEqual({ at: "2026-12-25T17:00:00.000Z", tz: "Asia/Seoul", dateOnly: false });
      for (const tz of ["KST", "", undefined, null, 9]) expect(completeDeadline({ at, tz, dateOnly: false } as Deadline, homeTz)).toEqual(makeDeadline("2026-12-26T02:00", homeTz, false));
    }
  });
  it("ends one that is marked as a day alone with that day in its own zone, whatever time it has", () => {
    const made = makeDeadline("2026-12-25", "Asia/Seoul", true);
    // In UTC, that day in Seoul goes from 15:00 on the 24th to 15:00 on the 25th.
    for (const at of [
      "2026-12-25T00:00", "2026-12-25T12:00:00", "2026-12-25T23:59:59", "20261225T000000", "2026-12-24T15:00:00Z", "2026-12-25T00:00:00.000Z", "2026-12-25t14:59:59z",
      "2026-12-25T00:00:00+09:00", "2026-12-24T10:00-05", "2026-12-25T09:00:00[Asia/Seoul]",
    ]) for (const homeTz of [TZ, "Asia/Seoul", "UTC"]) expect([at, completeDeadline(Object.freeze({ at, tz: "Asia/Seoul", dateOnly: true }), homeTz)]).toEqual([at, made]);
    // At home, where its own zone is none that a browser knows: midnight in Seoul is the day before in Toronto.
    for (const tz of ["KST", "", undefined, null, 9]) expect(completeDeadline({ at: "2026-12-25T00:00:00+09:00", tz, dateOnly: true } as Deadline, TZ)).toEqual(makeDeadline("2026-12-24", TZ, true));
  });
  it("leaves one that ends with its day as it is, and so all that it has completed itself", () => {
    for (const zone of [TZ, "Asia/Seoul", "Pacific/Auckland", "UTC", "KST"]) for (const day of ["2026-12-25", "2026-03-08", "2026-11-01"]) {
      const made = Object.freeze({ ...makeDeadline(day, usableZone(zone, TZ), true), tz: zone });
      expect(completeDeadline(made, TZ)).toBe(made);
    }
    for (const at of ["2026-12-25T23:59:59.999+09:00", "2026-12-25T09:59:59.999-05:00"]) {
      const stored = Object.freeze({ at, tz: "Asia/Seoul", dateOnly: true });
      expect(completeDeadline(stored, TZ)).toBe(stored);
    }
    // A millisecond before, it is not the end, and without a zone it says no moment.
    for (const at of ["2026-12-25T14:59:59.998Z", "2026-12-25T23:59:59.999"]) expect(completeDeadline({ at, tz: "Asia/Seoul", dateOnly: true }, TZ)).toEqual(makeDeadline("2026-12-25", "Asia/Seoul", true));
  });
  it("leaves every other one as it is, also one that nobody can read", () => {
    // A time that says itself which moment it is, where nothing says that it is a day alone.
    for (const at of ["2026-12-25T14:00:00.000Z", "2026-12-25t14:00:00z", "2026-12-26T02:00:00+09:00", "2026-12-25T12:00-05", "20261226T020000+0900", "2026-12-26T02:00:00[Asia/Seoul]"]) {
      for (const kind of [{ dateOnly: false }, { dateOnly: null }, {}]) {
        const stored = Object.freeze({ at, tz: TZ, ...kind }) as Deadline;
        expect(completeDeadline(stored, TZ)).toBe(stored);
      }
    }
    // The last days there are end later in Toronto than any time that can be told.
    for (const at of ["2026-12-25T99:00", "2026-12-25T99:00Z", "12/25/2026", "2026-12", "", "+275760-09-13", "+275760-09-12", "+275760-09-12T10:00", 20261225, null, undefined, { at: 1 }]) {
      const stored = Object.freeze({ at, tz: TZ, dateOnly: true }) as Deadline;
      expect(completeDeadline(stored, TZ)).toBe(stored);
    }
    for (const stored of ["2026-12-25", ["2026-12-25"], 20261225] as never[]) expect(completeDeadline(stored, TZ)).toBe(stored);
  });
});

/** What an import can leave in a deadline or in a round. */
describe("the words and the end of a plan, however it is stored", () => {
  const before = Luxon.defaultLocale;
  beforeAll(() => { Luxon.defaultLocale = "en-US"; });
  afterAll(() => { Luxon.defaultLocale = before; });
  const DAY = { home: "2026-12-30 (Wed)", source: null }, END = "2026-12-30T14:59:59.999Z";

  it.each<[string, { dateOnly?: boolean }, { home: string; source: string | null }, string]>([
    ["2026-12-30T00:00:00", { dateOnly: true }, DAY, END],
    ["2026-12-29T15:00:00Z", { dateOnly: true }, DAY, END],
    ["2026-12-30", {}, DAY, END],
    ["2026-12-30T02:00:00", {}, { home: "2026-12-29 (Tue) 12:00 EST", source: "2026-12-30 (Wed) 02:00 GMT+9" }, "2026-12-29T17:00:00.000Z"],
  ])("%s with %j", (at, kind, words, end) => {
    const stored = Object.freeze({ at, tz: "Asia/Seoul", ...kind }) as Deadline, plan = completeDeadline(stored, TZ);
    expect([formatForHome(stored, TZ), plan]).toEqual([words, { at: end, tz: "Asia/Seoul", dateOnly: words === DAY }]);
    expect([formatForHome(plan, TZ), completeDeadline(plan, TZ)]).toEqual([words, plan]);
  });

  it("goes by any mark that is set, and never by one that is not", () => {
    const at = "2026-12-29T15:00:00Z", tz = "Asia/Seoul", read = (dateOnly: unknown) => { const stored = { at, tz, dateOnly } as Deadline; return [formatForHome(stored, TZ), completeDeadline(stored, TZ).at]; };
    for (const mark of [true, "yes", 1]) expect([mark, ...read(mark)]).toEqual([mark, DAY, END]);
    for (const mark of [false, "", 0, null, undefined]) expect([mark, ...read(mark)]).toEqual([mark, { home: "2026-12-29 (Tue) 10:00 EST", source: "2026-12-30 (Wed) 00:00 GMT+9" }, at]);
  });

  // In the night after that day the clocks go back to midnight, which comes twice then. The day ends with the first.
  it.each([
    ["Atlantic/Azores", "2026-10-24T12:00:00Z", "2026-10-24", "2026-10-24T23:59:59.999Z"],
    ["America/Havana", "2026-10-31T16:00:00Z", "2026-10-31", "2026-11-01T03:59:59.999Z"],
  ])("ends with its day in %s too, where %s stands in it and midnight comes twice", (tz, noon, day, end) => {
    for (const at of [noon, `${day}T12:00:00`, `${day}T00:00:00`, `${day}T23:59:59`, day]) {
      const stored = Object.freeze({ at, tz, dateOnly: true }), plan = completeDeadline(stored, TZ);
      expect([at, formatForHome(stored, TZ), plan, makeDeadline(at, tz, true)]).toEqual([at, { home: `${day} (Sat)`, source: null }, { at: end, tz, dateOnly: true }, plan]);
      expect([formatForHome(plan, TZ).home, completeDeadline(plan, TZ) === plan]).toEqual([`${day} (Sat)`, true]);
    }
  });

  it("names the last day there is without a time too, although nothing can tell its end", () => {
    expect(formatForHome({ at: "+275760-09-12", tz: TZ }, TZ)).toEqual({ home: "275760-09-12 (Fri)", source: null });
  });
});

describe("formatInstant", () => {
  it("reads a time without a zone as one in the zone that it is asked for, and one with a zone as that moment there", () => {
    expect(formatInstant("2026-12-26T02:00:00", "Asia/Seoul")).toContain("02:00");
    expect(formatInstant("2026-12-26T02:00:00Z", "Asia/Seoul")).toContain("11:00");
  });
});

describe("formatForHome", () => {
  // It writes in the language of the browser, which made.ts sets to Korean.
  const before = Luxon.defaultLocale;
  beforeAll(() => { Luxon.defaultLocale = "en-US"; });
  afterAll(() => { Luxon.defaultLocale = before; });

  it("shows home time and the source time when zones differ", () => {
    const r = formatForHome({ at: "2026-09-20T05:00:00.000Z", tz: "Asia/Seoul" }, "America/Toronto");
    expect(r.home).toContain("2026-09-20");
    expect(r.home).toContain("01:00");
    expect(r.source).toContain("14:00");
  });
  it("omits the source when zones match", () => {
    const r = formatForHome({ at: "2026-09-20T05:00:00.000Z", tz: "Asia/Seoul" }, "Asia/Seoul");
    expect(r.source).toBeNull();
  });
  it("shows a time stored with an unknown zone in the home zone", () => {
    expect(formatForHome({ at: "2026-09-20T05:00:00.000Z", tz: "KST" }, "America/Toronto")).toEqual({ home: "2026-09-20 (Sun) 01:00 EDT", source: null });
    expect(formatForHome({ at: "2026-09-20T14:59:59.999Z", tz: "KST", dateOnly: true }, "America/Toronto")).toEqual({ home: "2026-09-20 (Sun)", source: null });
  });
  it("shows a time in the browser's own zone where the home zone does not exist", () => {
    const round = { at: "2026-09-20T05:00:00.000Z", tz: "Asia/Seoul" };
    for (const home of ["KST", "", undefined, null] as string[]) expect([home, formatForHome(round, home)]).toEqual([home, formatForHome(round, browserTimeZone())]);
    expect(formatForHome(round, "KST").home).toMatch(/^2026-09-(19|20) \((Sat|Sun)\) \d\d:\d\d \S+$/);
  });
  it("never shifts a date-only deadline", () => {
    const r = formatForHome({ at: "2026-09-20T14:59:59.999Z", tz: "Asia/Seoul", dateOnly: true }, "America/Toronto");
    expect(r.home).toContain("2026-09-20");
    expect(r.home).not.toMatch(/\d{2}:\d{2}/);
    expect(r.source).toBeNull();
  });
  it.each([TZ, "Asia/Seoul", "UTC"])("shows one stored as a bare date as that day, seen from %s", (homeTz) => {
    for (const tz of [TZ, "Asia/Seoul", "Pacific/Auckland", "Pacific/Pago_Pago", "KST"]) for (const at of ["2026-12-25", "20261225"]) {
      for (const kind of [{ dateOnly: true }, { dateOnly: false }, {}]) expect([tz, formatForHome({ at, tz, ...kind }, homeTz)]).toEqual([tz, { home: "2026-12-25 (Fri)", source: null }]);
    }
  });
  it("shows a time without a zone as one in its own zone, or at home where it has none that a browser knows", () => {
    const at = "2026-12-26T02:00:00";
    expect(formatForHome({ at, tz: "Asia/Seoul" }, TZ)).toEqual({ home: "2026-12-25 (Fri) 12:00 EST", source: "2026-12-26 (Sat) 02:00 GMT+9" });
    expect(formatForHome({ at, tz: "Asia/Seoul" }, "Asia/Seoul")).toEqual({ home: "2026-12-26 (Sat) 02:00 GMT+9", source: null });
    for (const tz of ["KST", "", undefined] as string[]) expect(formatForHome({ at, tz }, TZ)).toEqual({ home: "2026-12-26 (Sat) 02:00 EST", source: null });
    for (const time of ["00:00:00", "23:59:59"]) for (const homeTz of [TZ, "Asia/Seoul", "UTC"]) expect(formatForHome({ at: `2026-12-25T${time}`, tz: "Asia/Seoul", dateOnly: true }, homeTz)).toEqual({ home: "2026-12-25 (Fri)", source: null });
    // One that says itself which moment it is, stays that moment in every zone.
    for (const [moment, home, source] of [["2026-12-26T02:00:00Z", "2026-12-25 (Fri) 21:00 EST", "2026-12-26 (Sat) 11:00 GMT+9"], ["2026-12-26T02:00:00+09:00", "2026-12-25 (Fri) 12:00 EST", "2026-12-26 (Sat) 02:00 GMT+9"]]) {
      expect([formatForHome({ at: moment, tz: "Asia/Seoul" }, TZ), formatForHome({ at: moment, tz: "KST" }, TZ)]).toEqual([{ home, source }, { home, source: null }]);
    }
  });
  it("names the same time as the words for a plan, which take what `completeDeadline` gives", () => {
    for (const tz of ["Asia/Seoul", "America/Vancouver", "KST"]) for (const homeTz of [TZ, "Asia/Seoul", "Pacific/Auckland"]) {
      const stored = { at: "2026-12-26T02:00:00", tz, dateOnly: false }, plan = completeDeadline(stored, homeTz);
      expect(formatForHome(stored, homeTz)).toEqual(formatForHome(plan, homeTz));
      expect(formatForHome(stored, homeTz).home).toContain(` ${timeOf(plan.at, homeTz)} `);
      expect(byWords(plan.at, homeTz, now)).toMatch(new RegExp(` by ${timeOf(plan.at, homeTz)}$`));
    }
  });
  it("shows a day that begins at one o'clock, as the clocks change, as that day too", () => {
    expect(formatForHome({ at: "2026-09-06", tz: "America/Santiago", dateOnly: true }, TZ)).toEqual({ home: "2026-09-06 (Sun)", source: null });
  });
});

describe("completeYear", () => {
  it("takes a year of two digits for one of this century, and leaves every other text alone", () => {
    expect(["0010-01-02", "0027-02-03T10:00", "0099-12-31"].map(completeYear)).toEqual(["2010-01-02", "2027-02-03T10:00", "2099-12-31"]);
    for (const text of ["", "0001-01-02", "0009-01-02", "0100-01-02", "0999-01-02", "2027-02-03", "12/20/2026"]) expect(completeYear(text)).toBe(text);
  });
});

describe("input values", () => {
  it("renders datetime-local and date values in the given zone", () => {
    expect(toLocalInputValue("2026-09-20T05:00:00.000Z", "Asia/Seoul", false)).toBe("2026-09-20T14:00");
    expect(toLocalInputValue("2026-09-20T14:59:59.999Z", "Asia/Seoul", true)).toBe("2026-09-20");
  });
  it("gives a bare date as that day in its own zone, and a box with a time nothing, since nobody gave one", () => {
    const deadlines: { at: string; tz: string; dateOnly?: boolean }[] = [{ at: "2026-12-25", tz: TZ, dateOnly: true }, { at: "2026-12-25", tz: TZ }, { at: "2026-12-25", tz: "Asia/Seoul" }, { at: "20261225", tz: "Pacific/Pago_Pago" }, { at: "2026-12-25", tz: "UTC" }];
    // As the field for a deadline asks: without a mark it is one without a time.
    expect(deadlines.map(({ at, tz, dateOnly = true }) => toLocalInputValue(at, tz, dateOnly))).toEqual(Array(5).fill("2026-12-25"));
    // Such a box shows nothing for a day alone.
    expect(deadlines.map(({ at, tz }) => toLocalInputValue(at, tz, false))).toEqual(Array(5).fill(""));
    // Midnight is a time like any other.
    expect(toLocalInputValue("2026-12-25T05:00:00.000Z", TZ, false)).toBe("2026-12-25T00:00");
    expect(toLocalInputValue("2026-12-25", "KST", true)).toBe("");
  });
  it("gives a time without a zone as it is stored, since the box is in its own zone", () => {
    for (const at of ["2026-12-26T02:00:00", "2026-12-26T02:00", "20261226T0200"]) for (const tz of [TZ, "Asia/Seoul", "UTC"]) {
      expect([toLocalInputValue(at, tz, false), toLocalInputValue(at, tz, true)]).toEqual(["2026-12-26T02:00", "2026-12-26"]);
    }
    // One with a zone is that moment there.
    expect(["2026-12-26T02:00:00Z", "2026-12-26T02:00:00+09:00"].map((at) => toLocalInputValue(at, "Asia/Seoul", false))).toEqual(["2026-12-26T11:00", "2026-12-26T02:00"]);
  });
});

describe("today / daysUntil / isPastDate / urgency", () => {
  const now = DateTime.fromISO("2026-09-11T12:00:00Z", { zone: "utc" });
  it("todayIso is the home-zone date", () => {
    expect(todayIso("Asia/Seoul", now)).toBe("2026-09-11");
    expect(todayIso("Pacific/Auckland", DateTime.fromISO("2026-09-11T23:30:00Z", { zone: "utc" }))).toBe("2026-09-12");
  });
  it("daysUntil counts whole days in the home zone", () => {
    // 2026-09-13T03:00Z is 2026-09-12 23:00 in Toronto → 1 day after 2026-09-11
    expect(daysUntil("2026-09-13T03:00:00.000Z", "America/Toronto", now)).toBe(1);
    expect(daysUntil("2026-09-10T12:00:00.000Z", "America/Toronto", now)).toBe(-1);
  });
  it.each(["America/Toronto", "Asia/Seoul", "UTC"])("daysToDeadline counts to a deadline without a time as to the one that the tracker makes of that day, at home in %s", (home) => {
    for (const tz of ["America/Toronto", "Asia/Seoul", "KST"]) {
      const made = makeDeadline("2026-12-25", usableZone(tz, home), true);
      const hours = Array.from({ length: 11 * 24 }, (_, n) => DateTime.fromISO("2026-12-17T00:30", { zone: home }).plus({ hours: n }));
      const wanted = hours.map((hour) => daysUntil(made.at, home, hour));
      for (const at of ["2026-12-25", "20261225"]) for (const kind of [{ dateOnly: true }, { dateOnly: false }, {}]) {
        expect(hours.map((hour) => daysToDeadline({ at, tz, ...kind } as Deadline, home, hour))).toEqual(wanted);
      }
    }
    const own = (at: string) => daysToDeadline({ at: "2026-12-25", tz: home, dateOnly: true }, home, DateTime.fromISO(at, { zone: home }));
    expect(["2026-12-24T00:00", "2026-12-24T23:59", "2026-12-25T00:00", "2026-12-25T23:59", "2026-12-26T00:00"].map(own)).toEqual([1, 1, 0, 0, -1]);
  });
  it("daysToDeadline goes by the day at home for a deadline with a time, and never ends for one that nobody can read", () => {
    expect(daysToDeadline({ at: "2026-09-13T03:00:00.000Z", tz: "Asia/Seoul", dateOnly: false }, "America/Toronto", now)).toBe(1);
    for (const at of ["12/25/2026", "", 20261225, null, undefined, { at: 1 }]) expect(daysToDeadline({ at, tz: "America/Toronto", dateOnly: true } as Deadline, "America/Toronto", now)).toBe(Infinity);
    for (const stored of ["2026-12-25", ["2026-12-25"], 20261225] as never[]) expect(daysToDeadline(stored, "America/Toronto", now)).toBe(Infinity);
  });
  it("daysToDeadline goes by the moment that a time without a zone is in its own zone", () => {
    const left = (stored: Partial<Deadline>, local: string) => daysToDeadline(stored as Deadline, TZ, DateTime.fromISO(local, { zone: TZ }));
    const at = "2026-12-26T02:00:00", days = ["2026-12-24T23:59", "2026-12-25T00:00", "2026-12-26T00:00"];
    // 12:00 on the 25th at home.
    expect(days.map((local) => left({ at, tz: "Asia/Seoul", dateOnly: false }, local))).toEqual([1, 0, -1]);
    for (const tz of ["KST", undefined]) expect(days.map((local) => left({ at, tz, dateOnly: false }, local))).toEqual([2, 1, 0]);
    expect(days.map((local) => left({ at: "2026-12-25T00:00:00", tz: "Asia/Seoul", dateOnly: true }, local))).toEqual([1, 0, -1]);
  });
  it("isPastDate compares ISO dates against today", () => {
    expect(isPastDate("2026-09-10", "America/Toronto", now)).toBe(true);
    expect(isPastDate("2026-09-11", "America/Toronto", now)).toBe(false);
  });
  it("go by the browser's own zone where the home zone does not exist", () => {
    const own = browserTimeZone(), hours = Array.from({ length: 48 }, (_, n) => now.plus({ hours: n }));
    for (const home of ["KST", "", undefined, null] as string[]) for (const hour of hours) {
      const all = (zone: string) => [
        todayIso(zone, hour), ...["2026-09-13T03:00:00.000Z", "2026-01-10T12:00:00.000Z", "2026-09-12", "soon"].map((at) => daysUntil(at, zone, hour)),
        ...["2026-09-10", "2026-09-11", "2026-09-12", "2026-09-13", "soon"].map((day) => isPastDate(day, zone, hour)),
        ...[{ at: "2026-09-12", tz: "KST", dateOnly: true }, makeDeadline("2026-01-10", "Asia/Seoul", true), { at: "soon", tz: TZ, dateOnly: true }].map((deadline) => daysToDeadline(deadline, zone, hour)),
      ];
      expect([home, all(home)]).toEqual([home, all(own)]);
      expect(all(home).filter((one) => one === null || Number.isNaN(one))).toEqual([]);
    }
    expect([todayIso("KST", now), daysUntil("2026-01-10T12:00:00.000Z", "KST", now) < -200, isPastDate("2026-01-10", "KST", now)]).toEqual([now.setZone(own).toISODate(), true, true]);
  });
  it("urgency bands", () => {
    expect(urgency(-1)).toBe("overdue");
    expect(urgency(0)).toBe("urgent");
    expect(urgency(1)).toBe("urgent");
    expect(urgency(6)).toBe("soon");
    expect(urgency(7)).toBe("later");
  });
});

describe("the order of stored dates", () => {
  const WRITTEN = "2026-12-26T00:00:00.000Z", EVE = makeDeadline("2026-12-24", TZ, true).at;

  it("goes by the moment, in the form that the tracker writes", () => {
    for (const at of [WRITTEN, "2026-12-26T09:00:00+09:00", "2026-12-25T19:00:00-05:00", "2026-12-26T00:00:00Z", "2026-12-26T00:00", "2026-12-26", "20261226", "2026-12-26t09:00:00+09:00"]) expect([at, sortDate(at)]).toEqual([at, WRITTEN]);
    expect(sortDate("2026-12-26T09:00:00.120+09:00")).toBe("2026-12-26T00:00:00.120Z");
  });

  it("puts the last day there is last, also where it ends after the year 9999 in UTC", () => {
    const LAST = "9999-12-31T23:59:59.999Z", never = completeDeadline({ at: "9999-12-31", tz: TZ, dateOnly: true }, TZ).at;
    for (const at of [never, "9999-12-31T23:59:59.999-05:00", "9999-12-31T20:00:00-05:00", LAST]) expect([at, sortDate(at)]).toEqual([at, LAST]);
    expect(sortDate("9999-12-31T18:00:00-05:00")).toBe("9999-12-31T23:00:00.000Z");
    expect([never, WRITTEN, "", "2099-01-01"].sort(compareDates)).toEqual(["", WRITTEN, "2099-01-01", never]);
  });

  it("goes by the text of what is no date that can be read", () => {
    const stored = ["TBD", "12/26/2026", "2026-12", "09:00", "2026-13-45T09:00:00+09:00", "", 20261226, null, undefined, { at: WRITTEN }, [WRITTEN]];
    expect(stored.map(sortDate)).toEqual(["TBD", "12/26/2026", "2026-12", "09:00", "2026-13-45T09:00:00+09:00", "", "20261226", "", "", `{"at":"${WRITTEN}"}`, `["${WRITTEN}"]`]);
  });

  it("parses nothing that the tracker wrote", () => {
    const parse = vi.spyOn(DateTime, "fromISO");
    try {
      for (const at of [WRITTEN, EVE, dayAsInstant("2026-12-25"), "2026-12-26T04:59:59.999Z"]) expect(sortDate(at)).toBe(at);
      expect(compareDates(WRITTEN, EVE)).toBeGreaterThan(0);
      expect(parse).not.toHaveBeenCalled();
      sortDate("2026-12-26");
      expect(parse).toHaveBeenCalledTimes(1);
    } finally {
      parse.mockRestore();
    }
  });

  it("puts the same moment written in two ways beside each other, in the order they came in", () => {
    const seoul = "2026-12-26T09:00:00+09:00", noon = "2026-12-26T12:00:00.000Z", eve = "2026-12-25T23:59:59.999Z";
    const inOrder = (...dates: unknown[]) => [...dates].sort(compareDates);
    expect(inOrder(noon, seoul, WRITTEN, eve)).toEqual([eve, seoul, WRITTEN, noon]);
    expect(inOrder(noon, WRITTEN, eve, seoul)).toEqual([eve, WRITTEN, seoul, noon]);
    expect(inOrder("TBD", noon, "12/26/2026", "", seoul)).toEqual(["", "12/26/2026", seoul, noon, "TBD"]);
    expect([compareDates(null, undefined), compareDates(seoul, WRITTEN)]).toEqual([0, 0]);
  });
});

describe("a day and a time in words", () => {
  const utc = (local: string) => at(local).toUTC().toISO()!;

  it.each([
    ["2026-12-25T00:00", "today at 00:00"], ["2026-12-24T23:59", "yesterday at 23:59"], ["2026-12-26T08:13", "tomorrow at 08:13"],
    ["2026-12-23T08:13", "Wed, Dec 23 at 08:13"], ["2026-12-27T08:13", "Sun, Dec 27 at 08:13"], ["2025-12-25T08:13", "Thu, Dec 25, 2025 at 08:13"],
  ])("%s is %s", (local, words) => {
    expect(atWords(utc(local), TZ, now)).toBe(words);
    expect(`${dayWords(utc(local), TZ, now)} at ${timeOf(utc(local), TZ)}`).toBe(words);
    expect(byWords(utc(local), TZ, now)).toBe(words.replace(" at ", " by "));
  });

  it("goes by the day at home, not in UTC", () => {
    expect(atWords("2026-12-26T03:00:00.000Z", "America/Toronto", now)).toBe("today at 22:00");
    expect(atWords("2026-12-26T03:00:00.000Z", "Asia/Seoul", now)).toBe("tomorrow at 12:00"); // there it is still Friday, 23:00
  });

  it("counts by the calendar when the clocks change", () => {
    // November 1 has 25 hours in Toronto, and March 8 has 23.
    const words = (local: string, from: string) => atWords(utc(local), TZ, at(from));
    expect(["2026-10-31T23:59", "2026-11-01T23:30", "2026-11-02T00:00"].map((local) => words(local, "2026-11-01T00:15"))).toEqual(["yesterday at 23:59", "today at 23:30", "tomorrow at 00:00"]);
    expect(["2026-03-08T23:59", "2026-03-09T00:10"].map((local) => words(local, "2026-03-07T23:30"))).toEqual(["tomorrow at 23:59", "Mon, Mar 9 at 00:10"]);
  });

  it("uses the browser's zone for one that does not exist, and shows what cannot be read as it is stored", () => {
    expect(atWords(utc("2026-12-25T08:13"), "KST", now)).toBe(atWords(utc("2026-12-25T08:13"), browserTimeZone(), now));
    for (const raw of ["soon", "", "2026-12", 5, null]) expect(() => atWords(raw as string, TZ, now)).not.toThrow();
    expect([atWords("soon", TZ, now), dayWords("soon", TZ, now), timeOf("soon", TZ)]).toEqual(["soon", "soon", ""]);
    const stored = ["2026-12", "2026-12-25T99:00", "", 5, null, undefined, { at: 1 }] as string[];
    expect(stored.map((raw) => atWords(raw, TZ, now))).toEqual(["2026-12", "2026-12-25T99:00", "", "5", "", "", '{"at":1}']);
    for (const say of [dayWords, byWords]) expect(stored.map((raw) => say(raw, TZ, now))).toEqual(stored.map((raw) => atWords(raw, TZ, now)));
    expect(stored.map((raw) => timeOf(raw, TZ))).toEqual(stored.map(() => ""));
    const last = "+275760-09-13T00:00:00.000Z"; // no date can be later, and in Seoul it would be
    expect([atWords(last, "Asia/Seoul", now), byWords(last, "Asia/Seoul", now), dayWords(last, "Asia/Seoul", now), timeOf(last, "Asia/Seoul")]).toEqual([last, last, last, ""]);
  });

  it("reads a time without a zone at home, for the time and for the day, which is the one that other rules go by", () => {
    for (const [bare, day, time] of [["2026-12-26T03:00:00", "tomorrow", "03:00"], ["2026-12-25T23:30", "today", "23:30"], ["2026-12-25T12:00:00", "today", "12:00"], ["2026-12-24T07:00:00", "yesterday", "07:00"], ["2026-12-26T01:00", "tomorrow", "01:00"]]) {
      expect([atWords(bare, TZ, now), byWords(bare, TZ, now), dayWords(bare, TZ, now), timeOf(bare, TZ)]).toEqual([`${day} at ${time}`, `${day} by ${time}`, day, time]);
      for (const zone of ["Asia/Seoul", "Pacific/Auckland"]) {
        const from = DateTime.fromISO("2026-12-25T09:00", { zone }), own = dayOf(bare, zone)!;
        expect([atWords(bare, zone, from), dayWords(bare, zone, from), dayAndTime(bare, zone)?.day]).toEqual([`${day} at ${time}`, dayWords(dayAsInstant(own), zone, from), own]);
      }
    }
  });

  it.each(["2026-12-25T12:30:00Z", "2026-12-26T12:00:00.000Z", "2026-12-26T03:00:00+09:00"])("reads %s with small letters too", (at) => {
    const small = at.toLowerCase();
    expect(small).not.toBe(at);
    for (const zone of [TZ, "Asia/Seoul"]) {
      for (const say of [atWords, byWords, dayWords]) expect(say(small, zone, now)).toBe(say(at, zone, now));
      expect([timeOf(small, zone), dayOf(small, zone), +(readDate(small) ?? NaN)]).toEqual([timeOf(at, zone), dayOf(at, zone), Date.parse(at)]);
    }
  });

  it("gives a stored day no time, and does not move it to another day", () => {
    for (const zone of [TZ, "Pacific/Auckland", "Pacific/Pago_Pago"]) {
      const noon = DateTime.fromISO("2026-12-25T12:00", { zone });
      expect([atWords("2026-12-25", zone, noon), byWords("2026-12-25", zone, noon), dayWords("2026-12-25", zone, noon), timeOf("2026-12-25", zone)]).toEqual(["today", "today", "today", ""]);
      expect(dayWords(dayAsInstant("2026-12-25"), zone, noon)).toBe("today");
    }
  });

  const ZONES = [TZ, "Asia/Seoul", "Pacific/Auckland", "Pacific/Kiritimati"];

  it("says of what happened on a day without a time only the day", () => {
    const words = (day: string) => ZONES.map((zone) => atWords(dayAsInstant(day), zone, now));
    expect(words("2026-12-25")).toEqual(["today", "today", "yesterday", "yesterday"]); // in the last two it is Saturday
    expect(words("2026-12-20")).toEqual(Array(4).fill("Sun, Dec 20"));
    for (const day of ["2026-12-20", "2026-12-25", "2026-12-26"]) expect(words(day)).toEqual(ZONES.map((zone) => dayWords(dayAsInstant(day), zone, now)));
    // Only noon in UTC to the millisecond is such a day, however it is written.
    expect(["2026-12-25T07:00:00-05:00", "2026-12-25T11:59:59.999Z", "2026-12-25T12:00:00.001Z"].map((at) => atWords(at, TZ, now))).toEqual(["today", "today at 06:59", "today at 07:00"]);
  });

  it("names the time of what is planned also at noon in UTC, and the day that goes with it", () => {
    // In Auckland and on Kiritimati that is Sunday.
    expect(ZONES.map((zone) => byWords("2026-12-26T12:00:00.000Z", zone, now))).toEqual(["tomorrow by 07:00", "tomorrow by 21:00", "tomorrow by 01:00", "tomorrow by 02:00"]);
    expect([byWords("2026-12-27", TZ, now), byWords("soon", TZ, now)]).toEqual(["Sun, Dec 27", "soon"]);
  });

  it("writes English and its digits, whatever the browser speaks", () => {
    const before = Luxon.defaultLocale;
    Luxon.defaultLocale = "ar-EG";
    try {
      expect([atWords(utc("2026-12-23T08:13"), TZ, now), shortDay("2026-12-01", "2026-12-25")]).toEqual(["Wed, Dec 23 at 08:13", "Dec 1"]);
    } finally {
      Luxon.defaultLocale = before;
    }
  });

  it("writes a day short", () => {
    expect(["2026-12-01", "2026-01-05", "2027-12-20", "soon"].map((day) => shortDay(day, "2026-12-25"))).toEqual(["Dec 1", "Jan 5, 2026", "Dec 20, 2027", "soon"]);
  });

  it("writes the year of a day from 300 days away on, before and after today", () => {
    const from = (days: number) => shortDay(at("2026-12-25").plus({ days }).toISODate() as string, "2026-12-25");
    expect([-299, -300, 299, 300].map(from)).toEqual(["Mar 1", "Feb 28, 2026", "Oct 20", "Oct 21, 2027"]);
  });
});
