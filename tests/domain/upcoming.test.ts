import { describe, it, expect } from "vitest";
import { browserTimeZone } from "../../src/domain/defaults";
import { andList, clashes, interviewsAhead, interviewWindow, isPending, roundEnd, standing } from "../../src/domain/upcoming";
import type { Interview, ZonedInstant } from "../../src/domain/types";
import { app, at, now, records, round, settings, TZ } from "./made";

const ahead = (rounds: Interview[], when = now, status = "interviewing") => interviewsAhead(records(["Noru Bank", "Fernway", "Clover Legal"].map((n) => app(n, status)), rounds), settings, when);
const noru = (local: string, extra: Partial<Interview> = {}, zone?: string) => round("Noru Bank", local, extra, zone);

it("leaves out rounds that are answered, without a readable time, or of a job that is closed or gone", () => {
  const rounds = [noru("2026-12-28T10:00", { outcome: "passed" }), round("Noru Bank"), { ...round("Noru Bank"), id: "odd", scheduledAt: "soon" as never }, round("Gone", "2026-12-28T10:00")];
  expect([ahead(rounds), ahead([noru("2026-12-28T10:00")], now, "rejected")]).toEqual([[], []]);
  expect(["accepted", "a-stage-that-is-gone"].map((status) => ahead([noru("2026-12-28T10:00")], now, status))).toEqual([[], []]);
});
it.each<[unknown, boolean]>([[undefined, true], [null, true], ["", true], ["  ", true], ["pending", true], ["passed", false], ["cancelled", false], ["Pending", false], ["no show", false]])("takes the result %j for one that is missing: %s", (outcome, pending) => {
  const interview = noru("2026-12-28T10:00", { outcome: outcome as never });
  expect([isPending(interview), ahead([interview]).length]).toEqual([pending, Number(pending)]);
});
it.each<[unknown, string, boolean]>([[undefined, "09:59", true], [undefined, "10:00", false], [90, "10:29", true], [90, "10:30", false], ["one hour", "09:59", true], [0, "09:59", true]])
  ("a round at 09:00 with length %j at %s is on: %s", (durationMin, time, on) => {
    expect(ahead([noru("2026-12-25T09:00", { durationMin: durationMin as number })], at(`2026-12-25T${time}`)).map((i) => [i.time, i.days])).toEqual(on ? [["Now", 0]] : []);
  });
it("counts one that began before midnight as today's", () => { expect(ahead([noru("2026-12-24T23:30")], at("2026-12-25T00:15")).map((i) => [i.time, i.days])).toEqual([["Now", 0]]); });
it("gives the home time, the other clock only when it differs, and the night", () => {
  const [i] = ahead([noru("2026-12-28T16:00", {}, "Asia/Seoul")]);
  expect([i.dayLabel, i.time, i.there, i.night, i.days, i.round]).toEqual(["Mon, Dec 28", "02:00", { day: "", time: "16:00", place: "Seoul" }, "Late Sunday night", 3, "System design"]);
  expect(ahead([noru("2026-12-29T09:00", {}, "Asia/Seoul")])[0].there).toEqual({ day: "Tue", time: "09:00", place: "Seoul" });
  expect(ahead([noru("2026-12-28T06:00", {}, "America/New_York")]).map((x) => [x.there, x.night])).toEqual([[null, ""]]);
});
it("takes a round at noon in UTC for the moment it is, not for a day without a time", () => {
  const [i] = interviewsAhead(records([app("Noru Bank", "interviewing")], [noru("2026-12-25T21:00", {}, "Asia/Seoul")]), { ...settings, homeTz: "Pacific/Auckland" }, at("2026-12-25T10:00", "Pacific/Auckland"));
  expect([i.day, i.days, i.time, i.night]).toEqual(["2026-12-26", 1, "01:00", "Late Friday night"]);
});
it("names the same time and an overlap on every round it touches, but not one that starts as the other ends", () => {
  const at3 = (fernway: string, bank: string, clover: string) => ahead([round("Fernway", `2026-12-28T${fernway}`), noru(`2026-12-28T${bank}`), round("Clover Legal", `2026-12-28T${clover}`)]);
  const list = at3("14:00", "14:00", "14:30"), chain = at3("14:00", "14:45", "15:30");
  expect(list.map((i) => i.clash)).toEqual(["Same time as Noru Bank, overlaps with Clover Legal", "Same time as Fernway, overlaps with Clover Legal", "Overlaps with Fernway and Noru Bank"]);
  expect(clashes(list).map((c) => c.text)).toEqual(["Fernway at 14:00, Noru Bank at 14:00 and Clover Legal at 14:30 overlap on Mon, Dec 28."]);
  expect(clashes(chain).map((c) => c.text)).toEqual(["Fernway at 14:00 and Noru Bank at 14:45 overlap on Mon, Dec 28.", "Noru Bank at 14:45 and Clover Legal at 15:30 overlap on Mon, Dec 28."]);
  const [first, second] = ahead([round("Fernway", "2026-12-28T14:00"), noru("2026-12-28T14:00")]);
  expect([first.clash, second.clash, clashes([first, second])[0].text]).toEqual(["Same time as Noru Bank", "Same time as Fernway", "Fernway and Noru Bank are both at 14:00 on Mon, Dec 28."]);
  expect(clashes(ahead([round("Fernway", "2026-12-28T14:00"), noru("2026-12-28T15:00")]))).toEqual([]);
});
it("counts the prep, also of a round without its list", () => {
  const item = (done: boolean) => ({ id: "x", text: "x", done });
  expect([undefined, "none", [], [item(true), item(false), item(true)]].map((prepChecklist) => { const [i] = ahead([noru("2026-12-28T10:00", { prepChecklist: prepChecklist as never })]); return [i.prepDone, i.prepTotal]; })).toEqual([[0, 0], [0, 0], [0, 0], [2, 3]]);
});
it.each<[number[], unknown[]]>([
  [[1, 2, 3, 4, 5, 6, 7], [[1, 2, 3, 4, 5, 6], "Next 7 days", 1, "Thu, Dec 31"]], [[3, 6, 7, 20, 30, 40], [[3, 6, 7, 20, 30], "First in 3 days", 1, "Sun, Jan 24"]],
  [[0, 8], [[0, 8], "First one today", 0, "Sat, Jan 2"]], [[1, 9], [[1, 9], "First one tomorrow", 0, "Sun, Jan 3"]], [[3], [[3], "Next 7 days", 0, "Mon, Dec 28"]], [[], [[], "", 0, ""]],
])("lists rounds in %j days", (days, expected) => {
  const w = interviewWindow(ahead(days.map((d) => noru(now.plus({ days: d, hours: 1 }).toFormat("yyyy-MM-dd'T'HH:mm")))));
  expect([w.shown.map((i) => i.days), w.heading, w.more, w.lastDay]).toEqual(expected);
});
it("lists every round on the day of the fifth", () => {
  const seen = (...days: string[]) => { const w = interviewWindow(ahead(days.map((day, i) => noru(`${day}T1${i}:00`)))); return [w.shown.length, w.heading, w.more, w.lastDay]; };
  expect(seen("2026-12-28", "2027-01-20", "2027-01-20", "2027-01-20", "2027-01-20", "2027-01-20")).toEqual([6, "First in 3 days", 0, "Wed, Jan 20"]);
  expect(seen("2026-12-28", "2027-01-20", "2027-01-20", "2027-01-20", "2027-01-20", "2027-01-21")).toEqual([5, "First in 3 days", 1, "Wed, Jan 20"]);
  // Here the fifth is the first of its day.
  expect(seen("2026-12-28", "2027-01-18", "2027-01-18", "2027-01-19", "2027-01-20", "2027-01-20")).toEqual([6, "First in 3 days", 0, "Wed, Jan 20"]);
});
it("gives a whole round, one that is ahead and one that has started", () => {
  const job = { id: "Noru-Bank", company: "Noru Bank", role: "Data Engineer", stage: "Interviewing", rank: 6 };
  const prepChecklist = [{ id: "x", text: "x", done: true }];
  expect(ahead([noru("2026-12-28T16:00", { prepChecklist, durationMin: 45 }, "Asia/Seoul"), noru("2026-12-25T08:30")])).toEqual([
    {
      id: "Noru-Bank-2026-12-25T08-30", job, round: "System design", day: "2026-12-25", dayLabel: "Fri, Dec 25", days: 0, time: "Now", clock: "08:30", now: true, there: null,
      night: "", prepDone: 0, prepTotal: 0, start: Date.parse("2026-12-25T13:30:00.000Z"), end: Date.parse("2026-12-25T14:30:00.000Z"), clash: "",
    },
    {
      id: "Noru-Bank-2026-12-28T16-00", job, round: "System design", day: "2026-12-28", dayLabel: "Mon, Dec 28", days: 3, time: "02:00", clock: "02:00", now: false, there: { day: "", time: "16:00", place: "Seoul" },
      night: "Late Sunday night", prepDone: 1, prepTotal: 1, start: Date.parse("2026-12-28T07:00:00.000Z"), end: Date.parse("2026-12-28T07:45:00.000Z"), clash: "",
    },
  ]);
});
it("says Now from the minute it starts, and keeps the day and the time it began at", () => {
  expect(["2026-12-24T23:29", "2026-12-24T23:30", "2026-12-25T00:15"].map((t) => ahead([noru("2026-12-24T23:30")], at(t)).map((i) => [i.time, i.now, i.clock, i.days, i.dayLabel])))
    .toEqual([[["23:30", false, "23:30", 0, "Thu, Dec 24"]], [["Now", true, "23:30", 0, "Thu, Dec 24"]], [["Now", true, "23:30", 0, "Thu, Dec 24"]]]);
});
it("says Now for one round of an application, the last that has started, and keeps each until it is over", () => {
  const seen = (rounds: Interview[], when: string) => ahead(rounds, at(`2026-12-25T${when}`)).map((i) => [i.clock, i.time, i.now, i.days]);
  const half = noru("2026-12-25T09:30"), ten = noru("2026-12-25T10:00");
  expect(["09:59", "10:00", "10:16", "10:29", "10:30"].map((when) => seen([half, ten], when))).toEqual([
    [["09:30", "Now", true, 0], ["10:00", "10:00", false, 0]], ...Array(3).fill([["09:30", "09:30", false, 0], ["10:00", "Now", true, 0]]), [["10:00", "Now", true, 0]],
  ]);
  // Also with a length that says it is still on, and not after one that was cancelled, of another application or at the same minute.
  expect(seen([noru("2026-12-25T09:30", { durationMin: 90 }), ten], "10:16")).toEqual([["09:30", "09:30", false, 0], ["10:00", "Now", true, 0]]);
  expect(seen([half, noru("2026-12-25T10:00", { outcome: "cancelled" }), round("Fernway", "2026-12-25T10:00")], "10:16")).toEqual([["09:30", "Now", true, 0], ["10:00", "Now", true, 0]]);
  expect(seen([ten, { ...ten, id: "twin" }], "10:16")).toEqual([["10:00", "Now", true, 0], ["10:00", "Now", true, 0]]);
  // One from before midnight is still one of today.
  expect(seen([noru("2026-12-24T23:30"), noru("2026-12-25T00:10")], "00:15")).toEqual([["23:30", "23:30", false, 0], ["00:10", "Now", true, 0]]);
});
it("says Now again for a long round once the short one inside it is over", () => {
  /** The rounds that are listed, with a mark at each that says Now. */
  const seen = (when: string, ...rounds: [string, number?][]) => ahead(rounds.map(([time, durationMin]) => noru(`2026-12-25T${time}`, { durationMin })), at(`2026-12-25T${when}`))
    .map((i) => (i.now && i.time === "Now" ? `${i.clock} Now` : i.time));
  const day: [string, number][] = [["09:00", 240], ["09:30", 45], ["11:00", 45]];
  expect(["09:10", "09:40", "10:14", "10:15", "10:20", "11:10", "11:45", "12:30", "13:00"].map((when) => seen(when, ...day))).toEqual([
    ["09:00 Now", "09:30", "11:00"], ["09:00", "09:30 Now", "11:00"], ["09:00", "09:30 Now", "11:00"], ["09:00 Now", "11:00"], ["09:00 Now", "11:00"], ["09:00", "11:00 Now"], ["09:00 Now"], ["09:00 Now"], [],
  ]);
  // One in one in one.
  expect(["10:05", "10:20", "11:40"].map((when) => seen(when, ["09:00", 240], ["09:30", 120], ["10:00", 15]))).toEqual([["09:00", "09:30", "10:00 Now"], ["09:00", "09:30 Now"], ["09:00 Now"]]);
  // Without a length nobody knows how long the first is on after the second has started, so it stays in the list and says nothing.
  expect(["10:14", "10:15", "10:20", "10:29", "10:30"].map((when) => seen(when, ["09:30"], ["10:00", 15]))).toEqual([["09:30", "10:00 Now"], ["09:30"], ["09:30"], ["09:30"], []]);
});
it("changes the days at midnight at home, and calls it night until 06:00", () => {
  expect(["2026-12-26T23:59", "2026-12-27T00:00"].map((t) => ahead([noru("2026-12-28T10:00")], at(t))[0].days)).toEqual([2, 1]);
  expect(["2026-12-27T23:59", "2026-12-28T00:00", "2026-12-28T05:59", "2026-12-28T06:00"].map((t) => ahead([noru(t)])[0].night)).toEqual(["", "Late Sunday night", "Late Sunday night", ""]);
});
/** A round whose time is stored as it is given here. */
const stored = (scheduledAt: unknown, extra: Partial<Interview> = {}): Interview => ({ ...noru("2026-12-28T10:00", extra), scheduledAt: scheduledAt as ZonedInstant });
it("takes a day without a time for no time, and a time without a zone for one in the zone of the round, like the other pages", () => {
  const days = [stored({ at: "2026-12-28", tz: "Asia/Seoul" }), stored({ at: "2026-12-28T10:00:00", tz: "Asia/Seoul", dateOnly: true })];
  for (const day of days) expect([ahead([day]), roundEnd(day, TZ)]).toEqual([[], null]);
  const plain = (tz: unknown) => { const one = stored({ at: "2026-12-28T15:00:00", tz }), [i] = ahead([one]); return [i.day, i.clock, i.there, i.end === roundEnd(one, TZ)]; };
  expect(plain(TZ)).toEqual(["2026-12-28", "15:00", null, true]);
  expect(plain("Asia/Seoul")).toEqual(["2026-12-28", "01:00", { day: "", time: "15:00", place: "Seoul" }, true]);
  // Without a zone that can be used, it is a time at home.
  for (const tz of ["KST", undefined, ["Asia/Seoul"], 9]) expect(plain(tz)).toEqual(["2026-12-28", "15:00", null, true]);
});
it("keeps the day of a round that is a day alone, however it is stored, until that day is over in its own zone", () => {
  const seen = (scheduledAt: unknown, home: string, ...times: string[]) => times.map((when) => { const { day, over, noTimeYet } = standing(stored(scheduledAt), home, at(when, home)); return [day, over, noTimeYet]; });
  // The end of Dec 25 in Seoul is on the next day in Auckland, at 04:00.
  for (const time of ["", "T00:00:00", "T14:59:59.999Z"]) {
    expect(seen({ at: `2026-12-25${time}`, tz: "Asia/Seoul", dateOnly: true }, "Pacific/Auckland", "2026-12-25T09:00", "2026-12-26T03:59", "2026-12-26T04:00")).toEqual([["2026-12-25", false, true], ["2026-12-25", false, true], ["2026-12-25", true, false]]);
  }
  expect(seen({ at: "2026-12-25T14:59:59.999Z", tz: "KST", dateOnly: true }, TZ, "2026-12-25T23:59", "2026-12-26T00:00")).toEqual([["2026-12-25", false, true], ["2026-12-25", true, false]]);
});
it("has a day alone behind the times of that day, however it is stored", () => {
  const plans = { midnight: { at: "2026-12-30T00:00:00", tz: TZ, dateOnly: true }, bare: { at: "2026-12-30", tz: TZ }, made: { at: "2026-12-31T04:59:59.999Z", tz: TZ, dateOnly: true }, ten: { at: "2026-12-30T10:00:00", tz: TZ, dateOnly: false } };
  const all = Object.values(plans).map((plan) => standing(stored(plan), TZ, at("2026-12-30T23:59")));
  expect(all.map(({ day, over, noTimeYet }) => [day, over, noTimeYet])).toEqual([...Array(3).fill(["2026-12-30", false, true]), ["2026-12-30", true, false]]);
  const [midnight, bare, made, ten] = all.map(({ first }) => Number(first));
  expect([bare, made, ten < midnight]).toEqual([midnight, midnight, true]);
});
it.each([["Africa/Cairo", "2026-04-24", "2026-05-01"], ["America/Santiago", "2026-09-06", "2026-09-13"]])("ends the seven days with the last one in %s, where the clocks change at midnight on the first", (homeTz, first, next) => {
  const midnight = at(next, homeTz), rounds = [-1, 0].map((minutes) => stored({ at: midnight.plus({ minutes }).toUTC().toISO(), tz: homeTz }));
  for (const hour of [1, 10, 23]) for (const [n, days] of [6, 7].entries()) expect(interviewsAhead(records([app("Noru Bank", "interviewing")], [rounds[n]]), { ...settings, homeTz }, at(first, homeTz).set({ hour })).map((i) => i.days)).toEqual([days]);
});
it.each<[unknown]>([["KST"], [undefined], [["Asia/Seoul"]], [9]])("names no other place for the zone %j, which cannot be used", (tz) => {
  expect(ahead([stored({ at: "2026-12-28T07:00:00.000Z", tz })]).map((i) => [i.clock, i.there])).toEqual([["02:00", null]]);
});
it("reads a round with a zone that does not exist by the clock at home, also where that is not the one of the browser", () => {
  // Seoul and Tokyo show the same time, so a browser in one of them needs a home elsewhere.
  const homeTz = at("2026-12-28T10:00", browserTimeZone()).offset === 9 * 60 ? "Europe/London" : "Asia/Seoul";
  const [i] = interviewsAhead(records([app("Noru Bank", "interviewing")], [stored({ at: "2026-12-28T07:00:00.000Z", tz: "KST" })]), { ...settings, homeTz }, now);
  expect([i.clock, i.there]).toEqual([homeTz === "Asia/Seoul" ? "16:00" : "07:00", null]);
});
it("shows the days and times of the browser when the home zone does not exist", () => {
  const zone = browserTimeZone();
  const [i] = interviewsAhead(records([app("Noru Bank", "interviewing")], [noru("2026-12-26T14:00", {}, zone)]), { ...settings, homeTz: "KST" }, at("2026-12-25T23:00", zone));
  expect([i.day, i.days, i.time, i.there]).toEqual(["2026-12-26", 1, "14:00", null]);
});
it("names the other day also when both clocks show the same time", () => {
  // In June, Auckland is 24 hours ahead of the zone that is the last on Earth to end a day.
  const [i] = interviewsAhead(records([app("Noru Bank", "interviewing")], [noru("2027-06-24T10:00", {}, "Etc/GMT+12")]), { ...settings, homeTz: "Pacific/Auckland" }, now);
  expect([i.dayLabel, i.time, i.there]).toEqual(["Fri, Jun 25", "10:00", { day: "Thu", time: "10:00", place: "GMT+12" }]);
});
it.each([null, undefined, "2026-12-28T10:00", 20261228, [], ["2026-12-28T10:00"], {}, { at: null, tz: 9 }, { at: 20261228 }, { at: "12/28/2026" }])("takes %j in the place of a time for none", (scheduledAt) => {
  expect([ahead([stored(scheduledAt)]), roundEnd(stored(scheduledAt), TZ)]).toEqual([[], null]);
});
it("gives the end of a round, after 60 minutes without a length that can be used", () => {
  const minutes = (durationMin: unknown) => (Number(roundEnd(noru("2026-12-25T09:00", { durationMin: durationMin as number }), TZ)) - now.toMillis()) / 60_000;
  expect([undefined, null, "one hour", 0, -30, Infinity, NaN, {}, 90, "90"].map(minutes)).toEqual([60, 60, 60, 60, 60, 60, 60, 60, 90, 90]);
});
it("survives a deleted company, a kind of round that is gone and records without their fields", () => {
  const all = (rounds: Interview[]) => interviewsAhead({ ...records([app("Noru Bank", "interviewing")], rounds), companies: {} }, settings, now).map((i) => [i.job.company, i.round, i.prepDone, i.prepTotal]);
  const odd = { roundTypeId: undefined as never, prepChecklist: [null, { id: "x", text: "x", done: true }] as never };
  expect([all([noru("2026-12-28T10:00", { roundTypeId: "panel" })]), all([noru("2026-12-28T10:00", odd)])]).toEqual([[["?", "panel", 0, 0]], [["?", "Interview", 1, 2]]]);
});
it("sorts by the moment, and the same whatever the order of the records", () => {
  const rounds = [noru("2026-12-28T10:00"), noru("2026-12-28T16:00", {}, "Asia/Seoul"), round("Fernway", "2026-12-28T10:00"), stored({ at: "2026-12-28T09:30:00-05:00", tz: "America/Toronto" }, { applicationId: "Clover-Legal" })];
  rounds[3] = { ...rounds[3], id: "early" };
  const twin = { ...rounds[0], id: "A-twin" };
  for (const list of [[...rounds, twin], [twin, ...rounds].reverse()]) expect(ahead(list).map((i) => i.id)).toEqual(["Noru-Bank-2026-12-28T16-00", "early", "Fernway-2026-12-28T10-00", "A-twin", "Noru-Bank-2026-12-28T10-00"]);
});
it("compares rounds by the moment, also with one that has started, and not with one that is over", () => {
  const [on, next] = ahead([round("Fernway", "2026-12-25T08:30"), round("Clover Legal", "2026-12-25T07:59"), noru("2026-12-25T23:15", {}, "Asia/Seoul")]);
  expect([on.clash, next.clash, clashes([on, next])]).toEqual(["Overlaps with Noru Bank", "Overlaps with Fernway", [{ ids: [on.id, next.id], same: false, strong: "Fernway at 08:30 and Noru Bank at 09:15", rest: " overlap on Fri, Dec 25.", text: "Fernway at 08:30 and Noru Bank at 09:15 overlap on Fri, Dec 25." }]]);
});
it("has no clash words on a round that starts as another ends", () => {
  expect(ahead([round("Fernway", "2026-12-28T14:00", { durationMin: 45 }), noru("2026-12-28T14:45")]).map((i) => i.clash)).toEqual(["", ""]);
});
it("gives each clash its rounds, says all for three at one time, and names a company once on a row", () => {
  const three = ahead(["Noru Bank", "Fernway", "Clover Legal"].map((name) => round(name, "2026-12-28T14:00")));
  expect(clashes(three)).toEqual([{ ids: three.map((i) => i.id), same: true, strong: "Clover Legal, Fernway and Noru Bank", rest: " are all at 14:00 on Mon, Dec 28.", text: "Clover Legal, Fernway and Noru Bank are all at 14:00 on Mon, Dec 28." }]);
  expect(three[0].clash).toBe("Same time as Fernway and Noru Bank");
  const loop = ahead([round("Fernway", "2026-12-28T14:00", { durationMin: 180 }), noru("2026-12-28T14:30", { durationMin: 30 }), noru("2026-12-28T15:00", { durationMin: 30 })]);
  expect([loop[0].clash, clashes(loop).map((c) => c.ids.length)]).toEqual(["Overlaps with Noru Bank", [2, 2]]);
});
it("names both days when an overlap goes over midnight", () => {
  expect(clashes(ahead([round("Fernway", "2026-12-28T23:30"), noru("2026-12-29T00:15")])).map((c) => c.text)).toEqual(["Fernway at 23:30 on Mon, Dec 28 and Noru Bank at 00:15 on Tue, Dec 29 overlap."]);
});
describe("an interview day of one application", () => {
  const day = (first: Partial<Interview> = {}) => [noru("2026-12-28T10:00", first), noru("2026-12-28T10:45"), noru("2026-12-28T11:30")];
  const seen = (rounds: Interview[], when = now) => { const list = ahead(rounds, when); return [list.map(({ clash }) => clash), clashes(list).map(({ text }) => text)]; };
  it("clashes with nothing when no length is stored", () => { expect(seen(day())).toEqual([["", "", ""], []]); });
  it("overlaps where the length that is stored says so", () => {
    expect(seen(day({ durationMin: 60 }))).toEqual([["Overlaps with another System design", "Overlaps with another System design", ""], ["Noru Bank (System design) at 10:00 and Noru Bank (System design) at 10:45 overlap on Mon, Dec 28."]]);
    expect(seen(day({ durationMin: "one hour" as never }))).toEqual([["", "", ""], []]);
  });
  it("overlaps with a round of another application only while each of its own rounds is on", () => {
    const beside = (durationMin?: number) => seen([...day(), round("Fernway", "2026-12-28T10:30", { durationMin })]);
    expect(beside(15)).toEqual([["Overlaps with Fernway", "Overlaps with Noru Bank", "", ""], ["Noru Bank at 10:00 and Fernway at 10:30 overlap on Mon, Dec 28."]]);
    // Without a length it lasts until 11:30, so it is on together with the second as well.
    expect(beside()).toEqual([["Overlaps with Fernway", "Overlaps with Noru Bank", "Overlaps with Fernway", ""], ["Noru Bank at 10:00 and Fernway at 10:30 overlap on Mon, Dec 28.", "Fernway at 10:30 and Noru Bank at 10:45 overlap on Mon, Dec 28."]]);
  });
  it("keeps a round on until it is over, and ends it for a clash as the next one starts, also when that is over already", () => {
    const ends = (when: string, next: Partial<Interview> = {}) => ahead([noru("2026-12-25T10:00"), noru("2026-12-25T10:15", next), round("Fernway", "2026-12-25T10:45")], at(when)).map((i) => [i.clock, now.plus(i.end - now.toMillis()).toFormat("HH:mm"), i.clash]);
    expect(ends("2026-12-25T10:59")).toEqual([["10:00", "10:15", ""], ["10:15", "11:15", "Overlaps with Fernway"], ["10:45", "11:45", "Overlaps with Noru Bank"]]);
    expect(ends("2026-12-25T10:59", { durationMin: 15 })).toEqual([["10:00", "10:15", ""], ["10:45", "11:45", ""]]);
    // One that was cancelled ends nothing.
    expect(ends("2026-12-25T10:59", { outcome: "cancelled" })).toEqual([["10:00", "11:00", "Overlaps with Fernway"], ["10:45", "11:45", "Overlaps with Noru Bank"]]);
  });
  it("clashes when two rounds start in the same minute", () => {
    const twin = { ...stored({ at: "2026-12-28T15:00:30.000Z", tz: "America/Toronto" }), id: "twin" };
    for (const other of [twin, { ...noru("2026-12-28T10:00"), id: "twin" }]) expect(seen([noru("2026-12-28T10:00"), other, noru("2026-12-28T10:45")]))
      .toEqual([["Same time as another System design", "Same time as another System design", ""], ["Noru Bank (System design) stands twice at 10:00 on Mon, Dec 28."]]);
  });
});
describe("the names in a clash", () => {
  /** A round of the job at Noru Bank or of a second one there, of a kind that the tracker knows. */
  const of = (role: "Data Engineer" | "Product Manager" | "", time: string, roundTypeId = "system-design", extra: Partial<Interview> = {}): Interview => ({ ...noru(`2026-12-28T${time}`, { roundTypeId, applicationId: role || "none", ...extra }), id: `${role}-${roundTypeId}-${time}` });
  const jobs = (["Data Engineer", "Product Manager", ""] as const).map((title) => ({ ...app("Noru Bank", "interviewing", { title }), id: title || "none" }));
  const seen = (...rounds: Interview[]) => { const list = interviewsAhead(records([...jobs, app("Fernway", "interviewing"), app("Clover Legal", "interviewing")], rounds), settings, now); return [list.map(({ clash }) => clash), clashes(list).map(({ strong, rest }) => [strong, rest])]; };
  /** The settings with these kinds of round and no other: the label of each id. */
  const kinds = (labels: Record<string, unknown>) => ({ ...settings, pickLists: { ...settings.pickLists, roundTypes: Object.entries(labels).map(([id, label]) => ({ id, label: label as string })) } });
  const DE = "Data Engineer", PM = "Product Manager", fernway = (time = "14:00", extra: Partial<Interview> = {}) => round("Fernway", `2026-12-28T${time}`, extra);
  it("have the role where the company is there more than once", () => {
    expect(seen(of(DE, "14:00"), of(PM, "14:00"))).toEqual([["Same time as Noru Bank (Product Manager)", "Same time as Noru Bank (Data Engineer)"], [["Noru Bank (Data Engineer) and Noru Bank (Product Manager)", " are both at 14:00 on Mon, Dec 28."]]]);
    expect(seen(of(DE, "14:00"), of(PM, "14:30"))).toEqual([["Overlaps with Noru Bank (Product Manager)", "Overlaps with Noru Bank (Data Engineer)"], [["Noru Bank (Data Engineer) at 14:00 and Noru Bank (Product Manager) at 14:30", " overlap on Mon, Dec 28."]]]);
    expect(seen(fernway(), of(DE, "14:00"), of(PM, "14:00"))[0]).toEqual(["Same time as Noru Bank (Data Engineer) and Noru Bank (Product Manager)", "Same time as Fernway and Noru Bank (Product Manager)", "Same time as Fernway and Noru Bank (Data Engineer)"]);
  });
  it("keep what stands behind a company in brackets, so that a list of them reads as a list", () => {
    const [rows, facts] = seen(round("Clover Legal", "2026-12-28T14:00"), fernway(), of(DE, "14:00"), of(PM, "14:00"));
    expect(rows[0]).toBe("Same time as Fernway, Noru Bank (Data Engineer) and Noru Bank (Product Manager)");
    expect(facts).toEqual([["Clover Legal, Fernway, Noru Bank (Data Engineer) and Noru Bank (Product Manager)", " are all at 14:00 on Mon, Dec 28."]]);
  });
  it("have the kind of round where the role is the same, or is not there", () => {
    expect(seen(of(DE, "14:00"), of(DE, "14:00", "behavioral"))).toEqual([["Same time as Noru Bank (System design)", "Same time as Noru Bank (Behavioral)"], [["Noru Bank (Behavioral) and Noru Bank (System design)", " are both at 14:00 on Mon, Dec 28."]]]);
    expect(seen(of("", "14:00"), of(DE, "14:00", "behavioral"))[1]).toEqual([["Noru Bank (System design) and Noru Bank (Data Engineer)", " are both at 14:00 on Mon, Dec 28."]]);
  });
  it("name both kinds of round on the row of another company, when both of one job touch it", () => {
    expect(seen(fernway("14:00", { durationMin: 120 }), of(DE, "14:15"), of(DE, "15:00", "behavioral"))[0]).toEqual(["Overlaps with Noru Bank (System design) and Noru Bank (Behavioral)", "Overlaps with Fernway", "Overlaps with Fernway"]);
  });
  it("name the other job of a company on a row, also when two of its rounds touch it", () => {
    const twoOfPM = [of(PM, "14:00"), of(PM, "14:45", "behavioral")];
    expect(seen(of(DE, "14:00"), ...twoOfPM)).toEqual([["Same time as Noru Bank (Product Manager)", "Same time as Noru Bank (Data Engineer)", "Overlaps with Noru Bank (Data Engineer)"], [["Noru Bank (Data Engineer) and Noru Bank (Product Manager)", " are both at 14:00 on Mon, Dec 28."], ["Noru Bank (Data Engineer) at 14:00 and Noru Bank (Product Manager) at 14:45", " overlap on Mon, Dec 28."]]]);
    expect(seen(of("", "14:00"), ...twoOfPM)[0][0]).toBe("Same time as Noru Bank (Product Manager)");
    expect(seen(of(DE, "14:00", "system-design", { durationMin: 90 }), of(DE, "14:15", "behavioral"), ...twoOfPM)[0][0]).toBe("Same time as Noru Bank (Product Manager), overlaps with Noru Bank (Behavioral)");
  });
  it("never name a row to itself, also when the other job has no role", () => {
    // The job without a role is the first of the list.
    expect(seen(of("", "14:00"), of(DE, "14:00"))[0]).toEqual(["Same time as Noru Bank (Data Engineer)", "Same time as another System design"]);
    expect(seen(of("", "14:00"), of(DE, "14:00"), of("", "14:45", "behavioral"))[0]).toEqual(["Same time as Noru Bank (Data Engineer)", "Same time as another System design, overlaps with Noru Bank (Behavioral)", "Overlaps with Noru Bank (Data Engineer)"]);
  });
  it("say how often one stands there that has nothing to tell it apart", () => {
    const twin = (id: string, time = "14:00") => ({ ...of(DE, time), id }), another = "Same time as another System design";
    expect(seen(twin("a"), twin("b"))).toEqual([[another, another], [["Noru Bank (System design)", " stands twice at 14:00 on Mon, Dec 28."]]]);
    expect(seen(twin("a"), twin("b"), twin("c"))).toEqual([[another, another, another], [["Noru Bank (System design)", " stands 3 times at 14:00 on Mon, Dec 28."]]]);
    expect(seen(fernway(), twin("a"), twin("b"))).toEqual([["Same time as Noru Bank", "Same time as Fernway and another System design", "Same time as Fernway and another System design"], [["Fernway and Noru Bank (System design, twice)", " are all at 14:00 on Mon, Dec 28."]]]);
    expect(seen(twin("a"), twin("b"), fernway("14:30"))[1]).toEqual([["Noru Bank (System design, twice) at 14:00 and Fernway at 14:30", " overlap on Mon, Dec 28."]]);
  });
  it("say how often one stands there also when it comes first", () => {
    const twice = ["a", "b"].map((id) => ({ ...fernway(), id }));
    expect(seen(...twice, of(DE, "14:00"))[1]).toEqual([["Fernway (System design, twice) and Noru Bank", " are all at 14:00 on Mon, Dec 28."]]);
    expect(seen(...twice, of(DE, "14:30"))[1]).toEqual([["Fernway (System design, twice) at 14:00 and Noru Bank at 14:30", " overlap on Mon, Dec 28."]]);
  });
  it("call the kind Other an interview, and leave its label on the round itself", () => {
    const twins = ["a", "b"].map((id) => ({ ...of(DE, "14:00", "other"), id })), another = "Same time as another interview";
    expect(seen(...twins)).toEqual([[another, another], [["Noru Bank (interview)", " stands twice at 14:00 on Mon, Dec 28."]]]);
    // By their ids, the one of the kind Other is the first.
    expect(seen(of(DE, "14:00"), twins[0])).toEqual([["Same time as Noru Bank (System design)", "Same time as Noru Bank (interview)"], [["Noru Bank (interview) and Noru Bank (System design)", " are both at 14:00 on Mon, Dec 28."]]]);
    expect(interviewsAhead(records(jobs, twins), settings, now).map((i) => i.round)).toEqual(["Other", "Other"]);
  });
  it("call it so only while it has the label Other, in any case, or none", () => {
    const rounds = [of(DE, "14:00", "other"), of(DE, "14:00")];
    const named = (label: unknown) => interviewsAhead(records(jobs, rounds), kinds({ other: label, "system-design": "System design" }), now).map((i) => [i.round, i.clash]);
    for (const label of ["Other", "other", "OTHER ", "", " ", undefined]) expect(named(label).map(([, clash]) => clash)).toEqual(["Same time as Noru Bank (System design)", "Same time as Noru Bank (interview)"]);
    expect(named("Coffee chat")).toEqual([["Coffee chat", "Same time as Noru Bank (System design)"], ["System design", "Same time as Noru Bank (Coffee chat)"]]);
    // A name that only holds the word is one that the person chose.
    for (const label of ["Other team", "Interview with the team"]) expect(named(label)[1]).toEqual(["System design", `Same time as Noru Bank (${label})`]);
    // The kind itself is gone from the list, or a person made one of that name.
    expect(interviewsAhead(records(jobs, rounds), kinds({}), now)[1].clash).toBe("Same time as Noru Bank (interview)");
    expect(interviewsAhead(records(jobs, [of(DE, "14:00", "misc"), of(DE, "14:00")]), kinds({ misc: "Other" }), now)[1].clash).toBe("Same time as Noru Bank (interview)");
  });
  it("call a round without a kind an interview too, and leave the large letter to the round itself", () => {
    const blank = kinds({ blank: " " });
    for (const kind of [undefined, "", "  ", "blank"]) {
      const twins = ["a", "b"].map((id) => ({ ...of(DE, "14:00"), id, roundTypeId: kind as never }));
      expect(interviewsAhead(records(jobs, twins), blank, now).map((i) => [i.round, i.clash])).toEqual([["Interview", "Same time as another interview"], ["Interview", "Same time as another interview"]]);
    }
    // One without a kind and one of the kind Other are alike to a reader.
    expect(seen(fernway("14:00", { roundTypeId: "other" }), { ...fernway(), id: "none", roundTypeId: undefined as never }, of(DE, "14:00"))).toEqual([
      ["Same time as another interview and Noru Bank", "Same time as another interview and Noru Bank", "Same time as Fernway"], [["Fernway (interview, twice) and Noru Bank", " are all at 14:00 on Mon, Dec 28."]],
    ]);
  });
  it("take a kind that is called just that for none, in any case, and leave its label on the round itself", () => {
    for (const label of ["Interview", "interview", "INTERVIEW"]) {
      const rounds = [fernway(), of(DE, "14:00", "talk"), { ...of(DE, "14:00"), id: "none", roundTypeId: undefined as never }];
      const list = interviewsAhead(records([...jobs, app("Fernway", "interviewing")], rounds), kinds({ talk: label }), now);
      expect(clashes(list).map(({ text }) => text)).toEqual(["Fernway and Noru Bank (interview, twice) are all at 14:00 on Mon, Dec 28."]);
      expect(list.map(({ round, clash }) => [round, clash]).slice(1)).toEqual([[label, "Same time as Fernway and another interview"], ["Interview", "Same time as Fernway and another interview"]]);
    }
  });
  it("stand once on a row, also when one starts with it and one overlaps", () => {
    const long = { durationMin: 60 };
    expect(seen(fernway(), of(DE, "14:00", "system-design", long), of(DE, "14:30"))[0]).toEqual(["Same time as Noru Bank", "Same time as Fernway, overlaps with another System design", "Overlaps with Fernway and another System design"]);
    expect(seen({ ...of(DE, "14:00"), id: "a" }, { ...of(DE, "14:00", "system-design", long), id: "b" }, of(DE, "14:30"))[0]).toEqual(["Same time as another System design", "Same time as another System design", "Overlaps with another System design"]);
    expect(seen(fernway(), of(DE, "14:00"), of(PM, "14:30"))[0][0]).toBe("Same time as Noru Bank (Data Engineer), overlaps with Noru Bank (Product Manager)");
  });
});
it("lists what has started first, as today", () => {
  const w = interviewWindow(ahead([noru("2026-12-24T23:30"), noru("2027-01-20T10:00")], at("2026-12-25T00:15")));
  expect([w.shown.map((i) => i.time), w.heading]).toEqual([["Now", "10:00"], "First one today"]);
});
it("joins names", () => { expect([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(andList)).toEqual(["", "a", "a and b", "a, b and c"]); });
