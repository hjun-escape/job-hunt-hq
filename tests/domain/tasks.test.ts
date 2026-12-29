import { describe, it, expect } from "vitest";
import { browserTimeZone } from "../../src/domain/defaults";
import { compareDates, completeDeadline, daysFrom, makeDeadline } from "../../src/domain/dates";
import { agoWords, aheadWords, closedAgo, lateWords, ORDER, tasksOf, type TaskList } from "../../src/domain/tasks";
import type { Application, Deadline } from "../../src/domain/types";
import { app, appliedArchived, at, atTime, now, onDay, records, settings, stages, step, TZ, withoutApplied } from "./made";

const APPLY = "Apply before the deadline";
const AUCKLAND = "Pacific/Auckland", inAuckland = { ...settings, homeTz: AUCKLAND };
/** The tasks of one job, each as its list, text, days, closing words and button. */
const one = (extra: Partial<Application>, statusId = "saved", when = now, set = settings) =>
  tasksOf(records([app("Sable Media", statusId, extra)]), set, when).map((t) => [t.list, t.text, t.days, t.closes, t.button]);

it.each<[Partial<Application>, unknown[]]>([
  [step("Call back", "2026-12-24"), ["late", "Call back", -1, "", true]], [step("Call back", "2026-12-25"), ["today", "Call back", 0, "", true]],
  [step("Call back", "2026-12-31"), ["next", "Call back", 6, "", true]], [step("Call back", "2027-01-01"), ["later", "Call back", 7, "", true]],
  [step("Apply or skip"), ["undated", "Apply or skip", null, "", true]], [step("Call back", "12/20/2026"), ["undated", "Call back", null, "", true]],
  [step("  ", "2026-12-25"), ["today", "Next step, no text", 0, "", true]],
  [step("Call back", "2026-12-26T02:00:00.000Z"), ["today", "Call back", 0, "", true]], // 21:00 at home, as an import can store it
])("step %j", (extra, expected) => { expect(one(extra)).toEqual([expected]); });
it("leaves out waiting steps, closed jobs and empty steps", () => {
  expect([one(step("Wait", "2026-12-20", true)), one(step("Call back"), "rejected"), one(step(" "))]).toEqual([[], [], []]);
});
it("changes the day at midnight at home", () => {
  expect(["2026-12-25T23:59", "2026-12-26T00:00"].map((t) => one(step("x", "2026-12-25"), "saved", at(t))[0][0])).toEqual(["today", "late"]);
});

const seoul = onDay("2026-12-25", "Asia/Seoul"), angeles = onDay("2026-12-24", "America/Los_Angeles"), midnight = atTime("2026-12-26T00:00");
it.each<[string, Partial<Application>, string, unknown[]]>([
  ["a day at home, its last minute", onDay("2026-12-25"), "2026-12-25T23:59", ["today", APPLY, 0, "", true]],
  ["a day at home, the next day", onDay("2026-12-25"), "2026-12-26T00:00", ["passed", "Deadline passed", -1, "", true]],
  ["a time, the next day", atTime("2026-12-25T14:00"), "2026-12-26T09:00", ["passed", "Deadline passed", -1, "Closed at 14:00", true]],
  ["a time, still ahead", atTime("2026-12-25T14:00"), "2026-12-25T13:59", ["today", APPLY, 0, "Closes at 14:00", true]],
  ["a time that has come", atTime("2026-12-25T14:00"), "2026-12-25T14:00", ["today", "Deadline passed", 0, "Closed at 14:00", true]],
  ["midnight, the day before its last evening", midnight, "2026-12-24T23:59", ["next", APPLY, 1, "Closes at midnight that night", true]],
  ["midnight, days before", midnight, "2026-12-20T09:00", ["next", APPLY, 5, "Closes at midnight that night", true]],
  ["midnight, from the first minute of its last day", midnight, "2026-12-25T00:00", ["today", APPLY, 0, "Closes at midnight tonight", true]],
  ["midnight, a minute before", midnight, "2026-12-25T23:59", ["today", APPLY, 0, "Closes at midnight tonight", true]],
  ["midnight, once it has come", midnight, "2026-12-26T00:00", ["passed", "Deadline passed", -1, "Closed at midnight", true]],
  ["half an hour after midnight, the day before", atTime("2026-12-26T00:30"), "2026-12-25T09:00", ["next", APPLY, 1, "Closes at 00:30", true]],
  ["an afternoon in Seoul that is midnight here", atTime("2026-12-26T14:00", "Asia/Seoul"), "2026-12-25T09:00", ["today", APPLY, 0, "Closes at midnight tonight", true]],
  ["a day in Seoul", seoul, "2026-12-25T09:00", ["today", APPLY, 0, "Closes at 09:59, end of Dec 25 in Seoul", true]],
  ["a day in Seoul, over there", seoul, "2026-12-25T10:00", ["today", "Deadline passed", 0, "Closed at 09:59", true]],
  ["a day in Los Angeles, days before", angeles, "2026-12-20T09:00", ["next", APPLY, 4, "Closes Fri, Dec 25 at 02:59, end of Dec 24 in Los Angeles", true]],
  ["a day in Los Angeles", angeles, "2026-12-24T09:00", ["today", APPLY, 0, "Closes Fri, Dec 25 at 02:59, end of Dec 24 in Los Angeles", true]],
  ["the same, after midnight here", angeles, "2026-12-25T01:00", ["today", APPLY, -1, "Closes at 02:59, end of Dec 24 in Los Angeles", true]],
  ["the same, closed this morning", angeles, "2026-12-25T09:00", ["today", "Deadline passed", -1, "Closed at 02:59", true]],
  ["the same, the day after it closed", angeles, "2026-12-26T09:00", ["passed", "Deadline passed", -2, "Closed Fri, Dec 25 at 02:59", true]],
  ["day 6", onDay("2026-12-31"), "2026-12-25T09:00", ["next", APPLY, 6, "", true]], ["day 7", onDay("2027-01-01"), "2026-12-25T09:00", ["later", APPLY, 7, "", true]],
])("deadline: %s", (_name, extra, when, expected) => { expect(one(extra, "saved", at(when))).toEqual([expected]); });
it("has a deadline on the day it closes at home when it names a later one", () => {
  // Pago Pago is 25 hours behind Kiritimati, so a day there ends here on the evening before.
  const zone = "Pacific/Pago_Pago", inPago = { ...settings, homeTz: zone }, there = onDay("2026-12-26", "Pacific/Kiritimati");
  expect(["2026-12-20T09:00", "2026-12-24T09:00", "2026-12-25T09:00", "2026-12-25T23:00", "2026-12-26T09:00"].flatMap((t) => one(there, "saved", at(t, zone), inPago))).toEqual([
    ["next", APPLY, 5, "Closes at 22:59, end of Dec 26 in Kiritimati", true], ["next", APPLY, 1, "Closes at 22:59, end of Dec 26 in Kiritimati", true], ["today", APPLY, 0, "Closes at 22:59, end of Dec 26 in Kiritimati", true],
    ["today", "Deadline passed", 0, "Closed at 22:59", true], ["passed", "Deadline passed", -1, "Closed at 22:59", true],
  ]);
  expect(tasksOf(records([app("Sable Media", "saved", there)]), inPago, at("2026-12-20T09:00", zone))).toMatchObject([{ day: "2026-12-25", closesOn: "2026-12-25" }]);
});
it("keeps one in Today that is open past the day it names, also when it closes on the day after", () => {
  // Kiritimati is 26 hours ahead of the last zone on Earth to end a day.
  const zone = "Pacific/Kiritimati", there = onDay("2026-12-24", "Etc/GMT+12");
  expect(one(there, "saved", at("2026-12-25T09:00", zone), { ...settings, homeTz: zone })).toEqual([["today", APPLY, -1, "Closes Sat, Dec 26 at 01:59, end of Dec 24 in GMT+12", true]]);
});
it("goes by the day that a deadline names or by its last one, whichever is earlier, and counts how long ago it closed from the last one", () => {
  const seen = (extra: Partial<Application>, when: string) => { const [t] = tasksOf(records([app("Sable Media", "saved", extra)]), settings, at(when)); return [t.day, t.closesOn, closedAgo(t, when.slice(0, 10))]; };
  expect([seen(angeles, "2026-12-25T09:00"), seen(angeles, "2026-12-26T09:00"), seen(angeles, "2026-12-31T09:00")]).toEqual([["2026-12-24", "2026-12-25", "today"], ["2026-12-24", "2026-12-25", "yesterday"], ["2026-12-24", "2026-12-25", "6 days ago"]]);
  expect([seen(midnight, "2026-12-26T09:00"), seen(onDay("2026-12-25"), "2026-12-26T09:00"), seen(step("x", "2026-12-20"), "2026-12-26T09:00")]).toEqual([["2026-12-25", "2026-12-25", "yesterday"], ["2026-12-25", "2026-12-25", "yesterday"], ["2026-12-20", null, ""]]);
  expect([seen(midnight, "2026-12-20T09:00"), seen(midnight, "2026-12-25T09:00"), seen(angeles, "2026-12-20T09:00")].map(([day, last]) => [day, last])).toEqual([["2026-12-25", "2026-12-25"], ["2026-12-25", "2026-12-25"], ["2026-12-24", "2026-12-25"]]);
});
it("has no open deadline on a day after its last one, and none in Today that is still days away, whatever the zones", () => {
  const zones = [TZ, "UTC", "Asia/Seoul", "Asia/Kathmandu", "America/Los_Angeles", AUCKLAND, "Pacific/Honolulu", "Pacific/Pago_Pago", "Pacific/Kiritimati", "Etc/GMT+12"];
  // Always the same numbers, so that a failure comes again.
  let last = 1;
  const upTo = (n: number) => { last = (last * 48271) % 2147483647; return last % n; };
  const open = Array.from({ length: 500 }, () => {
    const zone = zones[upTo(10)], homeTz = zones[upTo(10)], when = now.plus({ minutes: upTo(9 * 24 * 60) });
    const day = when.plus({ days: upTo(5) - 1 }).toFormat("yyyy-MM-dd"), time = ["", "00:00", "00:30", "14:00", "23:59"][upTo(5)], extra = time ? atTime(`${day}T${time}`, zone) : onDay(day, zone);
    return tasksOf(records([app("Sable Media", "saved", extra)]), { ...settings, homeTz }, when).filter(({ over }) => !over).map((task) => ({ task, made: `${day} ${time} ${zone}, home ${homeTz}, at ${when.toUTC().toISO()}` }));
  }).flat();
  const today = open.filter(({ task }) => task.list === "today"), madeOf = (list: typeof open) => list.map(({ made }) => made);
  // Enough of both to say something.
  expect([open.length > 250, today.length > 40]).toEqual([true, true]);
  expect(madeOf(open.filter(({ task }) => daysFrom(String(task.closesOn), String(task.day)) > 0))).toEqual([]);
  expect(madeOf(today.filter(({ task }) => Number(task.days) > 0))).toEqual([]);
});
it.each<[string, string, string]>([["2027-10-30", "Atlantic/Azores", "Atlantic/Azores"], ["2027-11-06", "America/Havana", TZ]])
  ("ends the day %s in %s with that day, though the clocks there go back to midnight right after it, seen from %s", (day, zone, homeTz) => {
    const after = at(day, "UTC").plus({ days: 1 }).toFormat("yyyy-MM-dd"), extra = onDay(day, zone), set = { ...settings, homeTz };
    expect([`${day}T09:00`, `${day}T23:59`, `${after}T00:00`, `${after}T09:00`].flatMap((t) => one(extra, "saved", at(t, homeTz), set))).toEqual([
      ["today", APPLY, 0, "", true], ["today", APPLY, 0, "", true], ["passed", "Deadline passed", -1, "", true], ["passed", "Deadline passed", -1, "", true],
    ]);
    expect(tasksOf(records([app("Sable Media", "saved", extra)]), set, at(`${day}T09:00`, homeTz))).toMatchObject([{ day, closesOn: day, over: false }]);
  });
it("closes a day without a time as it is stored, in every zone around the days on which its clocks change", () => {
  const days = Array.from({ length: 366 }, (_, n) => at("2027-01-01", "UTC").plus({ days: n }));
  /** Whether the clocks there change between these two days, which begin in UTC. */
  const differ = (zone: string, a: number, b: number) => days[a].setZone(zone).offset !== days[b].setZone(zone).offset;
  const weeks = Array.from({ length: 52 }, (_, n) => n * 7), week = [0, 1, 2, 3, 4, 5, 6];
  const jobs = Intl.supportedValuesOf("timeZone").flatMap((zone) => {
    const changes = weeks.filter((n) => differ(zone, n, n + 7)).flatMap((first) => week.map((n) => first + n).filter((n) => differ(zone, n, n + 1)));
    // By the clocks there, a change can be on the day before or after, and the end of a day can be right at it.
    return changes.flatMap((n) => [n - 1, n, n + 1]).map((n) => { const day = days[n].toFormat("yyyy-MM-dd"); return { key: `${day} ${zone}`, stored: makeDeadline(day, zone, true) }; });
  });
  expect(jobs.map(({ key }) => key)).toEqual(expect.arrayContaining(["2027-10-30 Atlantic/Azores", "2027-11-06 America/Havana"]));
  const tasks = tasksOf(records(jobs.map(({ key, stored }) => ({ ...app("Sable Media", "saved", { deadline: stored }), id: key }))), settings, now);
  expect(Object.fromEntries(tasks.map(({ job, closesAt }) => [job.id, new Date(closesAt).toISOString()]))).toEqual(Object.fromEntries(jobs.map(({ key, stored }) => [key, stored.at])));
});
it("asks nothing at the Applied stage, and past it shows only what is ahead, without a button", () => {
  expect([one(onDay("2026-12-27"), "applied"), one({ ...onDay("2026-12-27"), appliedAt: "2026-12-20" }), one(atTime("2026-12-25T08:00"), "oa")]).toEqual([[], [], []]);
  expect(one(onDay("2026-12-27"), "oa")).toEqual([["next", "Deadline", 2, "", false]]);
});
it("gives a whole task: its own key, its kind, the day of the deadline where it was set, and whether it has closed", () => {
  const all = (extra: Partial<Application>, statusId: string) => tasksOf(records([app("Sable Media", statusId, extra)]), settings, now);
  const job = { id: "Sable-Media", company: "Sable Media", role: "Data Engineer", stage: "Saved", rank: 1 };
  expect(all({ ...angeles, ...step("Call back", "2026-12-27") }, "saved")).toEqual([
    { key: "Sable-Media:deadline", kind: "apply", job, list: "today", text: "Deadline passed", day: "2026-12-24", days: -1, closes: "Closed at 02:59", closesAt: Date.parse("2026-12-25T07:59:59.999Z"), closesOn: "2026-12-25", over: true, button: true },
    { key: "Sable-Media:step", kind: "step", job, list: "next", text: "Call back", day: "2026-12-27", days: 2, closes: "", closesAt: 0, closesOn: null, over: false, button: true },
  ]);
  expect(all(onDay("2026-12-27"), "oa")).toEqual([
    { key: "Sable-Media:deadline", kind: "deadline", job: { ...job, stage: "Online assessment", rank: 5 }, list: "next", text: "Deadline", day: "2026-12-27", days: 2, closes: "", closesAt: Date.parse("2026-12-28T04:59:59.999Z"), closesOn: "2026-12-27", over: false, button: false },
  ]);
});
it("takes an applied date that cannot be read for none", () => {
  expect(one({ ...onDay("2026-12-25"), appliedAt: "12/20/2026" })).toEqual([["today", APPLY, 0, "", true]]);
});
it("counts the days in the zone of the browser when the home zone does not exist", () => {
  const zone = browserTimeZone();
  expect(one({ ...atTime("2026-12-25T14:00", zone), ...step("Call back", "2026-12-26") }, "saved", at("2026-12-25T09:00", zone), { ...settings, homeTz: "KST" }))
    .toEqual([["today", APPLY, 0, "Closes at 14:00", true], ["next", "Call back", 1, "", true]]);
});
it("has no button when the Applied stage is archived, deleted or not an open one", () => {
  const appliedWon = stages((l) => l.map((s) => (s.id === "applied" ? { ...s, group: "won" } : s)));
  for (const set of [appliedArchived, withoutApplied, appliedWon]) expect(one(onDay("2026-12-25"), "saved", now, set)).toEqual([["today", APPLY, 0, "", false]]);
});
it("takes a deadline at noon in UTC for the moment it is, not for a day without a time", () => {
  expect(one(atTime("2026-12-25T21:00", "Asia/Seoul"), "saved", at("2026-12-25T10:00", AUCKLAND), inAuckland)).toEqual([["next", APPLY, 1, "Closes at 01:00", true]]);
});
it("says nothing about 23:59 at home, unless that is on another day than the one of the deadline", () => {
  expect(["2026-12-25T09:00", "2026-12-26T09:00"].map((t) => one(atTime("2026-12-25T23:59"), "saved", at(t))[0][3])).toEqual(["", ""]);
  // In June, Auckland is 24 hours ahead of the zone that many deadlines "anywhere on Earth" are in.
  expect(one(onDay("2027-06-24", "Etc/GMT+12"), "saved", at("2027-06-24T09:00", AUCKLAND), inAuckland)).toEqual([["today", APPLY, 0, "Closes Fri, Jun 25 at 23:59, end of Jun 24 in GMT+12", true]]);
  // Honolulu is as far behind Kiritimati, so there the day it names is the one after.
  const zone = "Pacific/Honolulu";
  expect(one(onDay("2026-12-26", "Pacific/Kiritimati"), "saved", at("2026-12-24T09:00", zone), { ...settings, homeTz: zone })).toEqual([["next", APPLY, 1, "Closes at 23:59, end of Dec 26 in Kiritimati", true]]);
});
it.each<[string, object]>([
  ["a bare date", { at: "2026-12-25", tz: AUCKLAND, dateOnly: true }], ["a bare date that is not marked as one", { at: "2026-12-25" }],
  ["a day in a zone that does not exist, which ends at midnight here", { at: "2026-12-25T10:59:59.999Z", tz: "KST", dateOnly: true }],
])("keeps %s open until the end of that day, and names no time that nobody wrote", (_name, stored) => {
  const deadline = stored as Deadline;
  expect(["2026-12-24T21:00", "2026-12-25T23:59", "2026-12-26T00:00"].map((t) => one({ deadline }, "saved", at(t, AUCKLAND), inAuckland)[0].slice(0, 4))).toEqual([["next", APPLY, 1, ""], ["today", APPLY, 0, ""], ["passed", "Deadline passed", -1, ""]]);
});
it("takes a bare date, in every hour and from every home, for the deadline that the tracker makes of that day", () => {
  for (const homeTz of [TZ, AUCKLAND]) for (const zone of ["Asia/Seoul", "America/Los_Angeles"]) for (let hour = 0; hour < 96; hour += 1) {
    const seen = (deadline: Deadline) => one({ deadline }, "saved", at("2026-12-23T12:30").plus({ hours: hour }), { ...settings, homeTz });
    const bare = seen({ at: "2026-12-25", tz: zone } as Deadline);
    expect([homeTz, zone, hour, bare]).toEqual([homeTz, zone, hour, seen(makeDeadline("2026-12-25", zone, true))]);
    expect(bare).toHaveLength(1);
  }
});
it.each<[unknown]>([["KST"], [undefined], [["Asia/Seoul"]]])("takes a day in the zone %j, which cannot be used, for that whole day at home, whatever time stands in it", (tz) => {
  const seen = (stored: string, when: string) => one({ deadline: { at: stored, tz, dateOnly: true } as Deadline }, "saved", at(when));
  // The end of Dec 25 in Seoul, and in Los Angeles.
  const early = "2026-12-25T14:59:59.999Z", late = "2026-12-26T07:59:59.999Z";
  expect(["2026-12-25T09:00", "2026-12-25T10:30", "2026-12-25T23:30", "2026-12-26T09:00"].flatMap((when) => seen(early, when))).toEqual([
    ["today", APPLY, 0, "", true], ["today", APPLY, 0, "", true], ["today", APPLY, 0, "", true], ["passed", "Deadline passed", -1, "", true],
  ]);
  expect(["2026-12-25T09:00", "2026-12-26T09:00"].flatMap((when) => seen(late, when))).toEqual([["next", APPLY, 1, "", true], ["today", APPLY, 0, "", true]]);
});
it.each([["Africa/Cairo", "2026-04-24", "2026-05-01"], ["America/Santiago", "2026-09-06", "2026-09-13"]])("ends the seven days with the last one in %s, where the clocks change at midnight on the first", (homeTz, first, next) => {
  const day = (iso: string, days = 0) => at(iso, homeTz).plus({ days }), last = day(next, -1).toISODate()!;
  const till = (minutes: number): Partial<Application> => ({ deadline: { at: day(next).plus({ minutes }).toUTC().toISO()!, tz: homeTz, dateOnly: false } });
  const jobs = Object.entries({ a: step("x", first), b: step("x", last), c: step("x", next), d: till(-1), e: till(0), f: till(1) }).map(([name, extra]) => app(name, "saved", extra));
  // Midnight is still the evening before.
  for (const hour of [1, 10, 23]) expect(tasksOf(records(jobs), { ...settings, homeTz }, day(first).set({ hour })).map(({ job, list }) => [job.id, list])).toEqual([["a", "today"], ["b", "next"], ["c", "later"], ["d", "next"], ["e", "next"], ["f", "later"]]);
});
it("has a day alone behind the times of that day, however it is stored, as the column of the Applications page does", () => {
  const plans = { midnight: { at: "2026-12-30T00:00:00", tz: TZ, dateOnly: true }, ten: { at: "2026-12-30T10:00:00", tz: TZ, dateOnly: false }, bare: { at: "2026-12-30", tz: TZ }, made: makeDeadline("2026-12-30", TZ, true) };
  const jobs = Object.entries(plans).map(([name, deadline]) => app(name, "saved", { deadline: deadline as Deadline }));
  for (const list of [jobs, [...jobs].reverse()]) {
    const seen = (when: string, name: TaskList) => tasksOf(records(list), settings, at(when)).filter((t) => t.list === name).sort(ORDER[name]).map(({ job, closes }) => [job.id, closes]);
    expect(seen("2026-12-28T09:00", "next")).toEqual([["ten", "Closes at 10:00"], ["bare", ""], ["made", ""], ["midnight", ""]]);
    // What closed last comes first there.
    expect(seen("2026-12-31T00:00", "passed")).toEqual([["bare", ""], ["made", ""], ["midnight", ""], ["ten", "Closed at 10:00"]]);
    const inColumn = [...list].sort((a, b) => compareDates(completeDeadline(a.deadline!, TZ).at, completeDeadline(b.deadline!, TZ).at));
    expect(inColumn[0].id).toBe("ten");
  }
});
it("counts in words, and survives a deleted company and stored values of the wrong kind", () => {
  expect([lateWords(-1), lateWords(-8), agoWords(0), agoWords(-1), agoWords(-6), aheadWords(0), aheadWords(1), aheadWords(6)]).toEqual(["1 day late", "8 days late", "today", "yesterday", "6 days ago", "today", "tomorrow", "in 6 days"]);
  expect([agoWords(1), agoWords(3)]).toEqual(["tomorrow", "in 3 days"]);
  const odd = app("a", "saved", { nextAction: 7 as never, nextActionDue: 20261225 as never, deadline: "soon" as never });
  const all = tasksOf({ ...records([odd]), companies: {} }, stages((l) => l.map((s) => ({ ...s, stageRank: "3rd" as never }))), now);
  expect(all.map((t) => [t.job.company, t.list, t.text])).toEqual([["?", "undated", "7"]]);
});
it.each([null, undefined, 20261225, true, [], ["2026-12-25"], {}, { at: null }, { at: "12/25/2026", tz: 9, dateOnly: "yes" }, { at: "+275760-09-13T00:00:00.000Z", tz: "Asia/Seoul" }])("takes %j in the place of a deadline for none", (deadline) => {
  expect(one({ deadline: deadline as never }, "saved", now, { ...settings, homeTz: "Asia/Seoul" })).toEqual([]);
});
it("sorts the same whatever the order of the records, and keeps a stage in one piece when two have one rank", () => {
  const phoned = stages((l) => [...l, { id: "phoned", label: "Phoned", group: "open", stageRank: 4 }]);
  const apps = ["screening", "phoned", "screening", "phoned"].map((statusId, i) => ({ ...app("Sable Media", statusId, step(`Step ${i}`, "2026-12-20")), id: `a${i}` }));
  for (const list of [apps, [...apps].reverse()]) expect(tasksOf(records(list), phoned, now).sort(ORDER.late).map((t) => `${t.job.stage} ${t.key}`)).toEqual(["Phoned a1:step", "Phoned a3:step", "Screening a0:step", "Screening a2:step"]);
});
describe("the order of", () => {
  const due = (name: string, day?: string, status = "saved") => app(name, status, step("x", day));
  const by = (name: string, extra: Partial<Application>, status = "saved") => app(name, status, extra);
  /** The companies of one list in its order, which is the same when the records are stored the other way round. */
  const inOrder = (list: TaskList, apps: Application[]) => {
    const [names, turned] = [apps, [...apps].reverse()].map((stored) =>
      tasksOf(records(stored), settings, now).filter((t) => t.list === list).sort(ORDER[list]).map((t) => t.job.company));
    expect(turned).toEqual(names);
    return names;
  };
  it("today: what is open, deadlines first and by the time they close, then steps by stage, and closed ones last", () => {
    expect(inOrder("today", [
      due("Oakline", "2026-12-25"), due("Fernway", "2026-12-25", "final"), due("Clover Legal", "2026-12-25"), by("Noru Bank", onDay("2026-12-25")), by("Tidewater", atTime("2026-12-25T14:00")),
      by("Sample Bank", onDay("2026-12-25"), "oa"), by("Late one", atTime("2026-12-25T08:30")), by("Early one", atTime("2026-12-25T08:00")),
    ])).toEqual(["Tidewater", "Sample Bank", "Noru Bank", "Fernway", "Clover Legal", "Oakline", "Early one", "Late one"]);
  });
  it("deadlines goes by the moment, however that is written, and has a bare date at the end of its day", () => {
    // 19:00 on Dec 25 in Toronto, twice, and that day without a time. By the text, the last comes between them.
    expect(inOrder("today", [
      by("Clover Legal", { deadline: { at: "2026-12-25", tz: TZ, dateOnly: true } }), by("Fernway", { deadline: { at: "2026-12-26T09:00:00+09:00", tz: "Asia/Seoul", dateOnly: false } }), by("Noru Bank", { deadline: { at: "2026-12-26T00:00:00.000Z", tz: "UTC", dateOnly: false } }),
    ])).toEqual(["Fernway", "Noru Bank", "Clover Legal"]);
  });
  it("late: furthest stage, then the longest late", () => {
    expect(inOrder("late", [due("Oakline", "2026-12-01"), due("Fernway", "2026-12-17", "final"), due("Noru Bank", "2026-12-10", "final")])).toEqual(["Noru Bank", "Fernway", "Oakline"]);
  });
  it("passed: what closed last comes first, whatever day it belongs to", () => {
    expect(inOrder("passed", [
      by("Oakline", onDay("2026-12-18")), by("Fernway", atTime("2026-12-23T10:00")), by("Noru Bank", atTime("2026-12-23T12:00")), by("Tidewater", atTime("2026-12-24T01:00")), by("Clover Legal", onDay("2026-12-23", "America/Los_Angeles")),
    ])).toEqual(["Clover Legal", "Tidewater", "Noru Bank", "Fernway", "Oakline"]);
    expect(inOrder("passed", [by("Oakline", onDay("2026-12-23")), by("Tidewater", atTime("2026-12-23T10:00")), by("Fernway", onDay("2026-12-23")), by("Noru Bank", onDay("2026-12-23"))])).toEqual(["Fernway", "Noru Bank", "Oakline", "Tidewater"]);
  });
  it("next: one at midnight stands at the end of the day before, above the steps", () => {
    expect(inOrder("next", [by("Clover Legal", atTime("2026-12-28T00:00")), due("Fernway", "2026-12-27", "final"), by("Noru Bank", atTime("2026-12-28T09:00")), by("Oakline", onDay("2026-12-27")), by("Tidewater", atTime("2026-12-27T14:00"))])).toEqual(["Tidewater", "Oakline", "Clover Legal", "Fernway", "Noru Bank"]);
  });
  it.each<[TaskList, string, string]>([["next", "2026-12-27", "2026-12-28"], ["later", "2027-01-02", "2027-01-03"]])("%s: by day, then as today", (list, day, after) => {
    expect(inOrder(list, [due("Oakline", day), due("Fernway", day, "final"), by("Tidewater", onDay(after)), by("Noru Bank", onDay(day)), by("Clover Legal", atTime(`${day}T10:00`))])).toEqual(["Clover Legal", "Noru Bank", "Fernway", "Oakline", "Tidewater"]);
  });
  it("undated: furthest stage first, then by company", () => {
    expect(inOrder("undated", [{ ...due("Oakline"), id: "a" }, due("Clover Legal"), due("Fernway", undefined, "final")])).toEqual(["Fernway", "Clover Legal", "Oakline"]);
  });
});
