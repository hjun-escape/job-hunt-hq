import { describe, it, expect } from "vitest";
import { facts, quietLines, quietText, type QuietId } from "../../src/domain/forget";
import { tasksOf } from "../../src/domain/tasks";
import { interviewsAhead } from "../../src/domain/upcoming";
import type { Application, Interview } from "../../src/domain/types";
import { app, appliedArchived, at, atTime, now, onDay, records, round, settings, stages, step, TZ, withoutApplied } from "./made";

/** The lines and the facts of a tracker, as they are and in words. */
function look(applications: Application[], interviews: Interview[] = [], set = settings, when = now) {
  const all = records(applications, interviews);
  const ahead = interviewsAhead(all, set, when);
  const quiet = quietLines(all, set, when, tasksOf(all, set, when), ahead);
  const found = facts(set, ahead, quiet.find(({ id }) => id === "planned")?.rows ?? []);
  return {
    quiet, found, lines: quiet.map(({ text, rows }) => [text, ...rows.map(({ job, words }) => `${job.company}: ${words}`)]),
    facts: found.map(({ label, strong, rest }) => `${label}: ${strong}${rest}`),
  };
}
const on = (name: string, status: string, appliedAt: string | undefined, extra: Partial<Application> = {}) => app(name, status, { appliedAt, ...extra });

it("names jobs that are not applied, with no step and no deadline", () => {
  const odd = { deadline: { at: "12/20/2026", tz: TZ, dateOnly: true } };
  expect(look([app("Fresh"), app("Odd", "saved", odd), app("Step", "saved", step("Apply or skip")), app("Deadline", "saved", onDay("2026-12-01"))]).lines).toEqual([["2 not applied yet, nothing planned", "Fresh: ", "Odd: "]]);
});
it("lists what is not applied yet with the newest first", () => {
  const added = (name: string, createdAt: unknown) => ({ ...app(name), createdAt: createdAt as string });
  expect(look([added("Old", "2026-11-01T12:00:00.000Z"), added("Odd", 20261224), added("New", "2026-12-24T12:00:00.000Z"), added("Newer", "2026-12-24T12:00:01.000Z")]).lines).toEqual([["4 not applied yet, nothing planned", "Newer: ", "New: ", "Old: ", "Odd: "]]);
});
it("names jobs in progress with no step, no interview ahead and no deadline ahead, furthest stage first", () => {
  const jobs = [on("Quiet", "screening", "2026-11-30"), on("Offer", "offer", "2026-12-25"), on("Step", "oa", "2026-12-20", step("x")), on("Deadline", "oa", "2026-12-20", onDay("2026-12-28")), on("Round", "oa", "2026-12-20")];
  expect(look(jobs, [round("Round", "2026-12-28T10:00")]).lines).toEqual([["2 in progress, nothing planned", "Offer: Applied today", "Quiet: Applied 25 days ago"]]);
  expect(look([on("Waits", "oa", "2026-12-20", step("Wait", "2026-12-25", true))]).lines).toEqual([]);
  expect(look([on("Waits", "oa", "2026-12-20", step("Wait", undefined, true))]).lines).toEqual([["1 in progress, nothing planned", "Waits: Applied 5 days ago"], ["1 waiting past your date", "Waits: No date"]]);
});
describe("a job with an interview still to come", () => {
  const fresh = "1 not applied yet, nothing planned", planned = "1 in progress, nothing planned";
  const bare = (day: string, extra: Partial<Interview> = {}): Interview => ({ ...round("Fernway", undefined, extra), scheduledAt: { at: day, tz: TZ } });
  const texts = (status: string, interview: Interview, when = now) => look([app("Fernway", status)], [interview], settings, when).lines.map(([text]) => text);
  it("is not called one with nothing planned, whatever its stage", () => {
    expect(["saved", "applied", "oa"].map((status) => texts(status, round("Fernway", "2026-12-28T10:00")))).toEqual([[], [], []]);
    // On until 10:00.
    expect(["2026-12-25T09:59", "2026-12-25T10:00"].map((t) => texts("saved", round("Fernway", "2026-12-25T09:00"), at(t)))).toEqual([[], [fresh, "1 past interview with no result"]]);
  });
  it("is called so again once the round is over or has a result", () => {
    expect([round("Fernway", "2026-12-20T10:00"), round("Fernway", "2026-12-28T10:00", { outcome: "cancelled" }), round("Fernway", undefined, { outcome: "cancelled" })].map((interview) => [texts("saved", interview), texts("oa", interview)]))
      .toEqual([[[fresh, "1 past interview with no result"], [planned, "1 past interview with no result"]], [[fresh], [planned]], [[fresh], [planned]]]);
  });
  it("has a plan too when the round has no time, or a day that is not over", () => {
    const noTime = "1 interview with no time yet", past = "1 past interview with no result";
    expect([round("Fernway"), { ...round("Fernway"), scheduledAt: { at: "soon", tz: TZ } }, bare("2026-12-28"), bare("2026-12-25"), bare("2026-12-24"), bare("2026-12-28", { outcome: "passed" })].map((interview) => [texts("saved", interview), texts("oa", interview)]))
      .toEqual([[[noTime], [noTime]], [[noTime], [noTime]], [[noTime], [noTime]], [[noTime], [noTime]], [[fresh, past], [planned, past]], [[fresh], [planned]]]);
    // One with neither a result nor a time.
    expect(["saved", "oa"].map((status) => texts(status, round("Fernway", undefined, { outcome: undefined })))).toEqual([[noTime], [noTime]]);
  });
  it("reads the day of a round without a time as it is written, and says it", () => {
    expect(look([app("Fernway", "saved")], [bare("2026-12-28")]).lines).toEqual([["1 interview with no time yet", "Fernway: System design, Mon, Dec 28"]]);
    expect(look([app("Fernway", "saved")], [bare("2026-12-28")], { ...settings, homeTz: "Pacific/Auckland" }).lines).toEqual([["1 interview with no time yet", "Fernway: System design, Mon, Dec 28"]]);
  });
  it("is no offer with nothing planned", () => {
    expect([round("Fernway"), bare("2026-12-28"), bare("2026-12-24")].map((interview) => look([app("Fernway", "offer")], [interview]).facts)).toEqual([[], [], ["Offer: Fernway (Data Engineer). Nothing planned yet."]]);
  });
});
describe("a round that is stored as a day without a time", () => {
  const bare = (day: string, zone = TZ): Interview => ({ ...round("a"), id: `${day} ${zone}`, scheduledAt: { at: day, tz: zone } });
  const seen = (interview: Interview, when: string, zone = TZ, plan: Partial<Application> = step("x")) => look([on("a", "oa", "2026-12-20", plan)], [interview], { ...settings, homeTz: zone }, at(when, zone)).lines.flat();
  const noTime = "1 interview with no time yet", past = "1 past interview with no result";
  it("is past once that day is over, unless the job waits", () => {
    expect(["2026-12-24T23:59", "2026-12-25T00:00", "2026-12-25T09:00"].map((when) => seen(bare("2026-12-24"), when))).toEqual([[noTime, "a: System design, Thu, Dec 24"], [past, "a: System design, yesterday"], [past, "a: System design, yesterday"]]);
    const waits = step("Wait", "2026-12-30", true);
    expect([seen(bare("2026-12-24"), "2026-12-25T09:00", TZ, waits), seen(bare("2026-12-28"), "2026-12-25T09:00", TZ, waits)]).toEqual([[], [noTime, "a: System design, Mon, Dec 28"]]);
  });
  it("ends in its own zone, and is named by its day", () => {
    expect(["2026-12-25T09:59", "2026-12-25T10:00"].map((when) => seen(bare("2026-12-25", "Asia/Seoul"), when))).toEqual([[noTime, "a: System design, Fri, Dec 25"], [past, "a: System design, today"]]);
    expect(["2026-12-25T02:59", "2026-12-25T03:00"].map((when) => seen(bare("2026-12-24", "America/Los_Angeles"), when))).toEqual([[noTime, "a: System design, Thu, Dec 24"], [past, "a: System design, yesterday"]]);
    // Without a zone that can be used, it is a day at home.
    expect(["2026-12-25T23:59", "2026-12-26T00:00"].map((when) => seen(bare("2026-12-25", "KST"), when, "Pacific/Auckland"))).toEqual([[noTime, "a: System design, Fri, Dec 25"], [past, "a: System design, yesterday"]]);
  });
  it("is a plan until then, also for an offer", () => {
    const facts = (when: string) => look([app("a", "offer")], [bare("2026-12-24", "America/Los_Angeles")], settings, at(when)).facts;
    expect(["2026-12-25T02:59", "2026-12-25T03:00"].map(facts)).toEqual([[], ["Offer: a (Data Engineer). Nothing planned yet."]]);
  });
  it("is never past and still ahead, where its day is over before it begins here", () => {
    // Pago Pago is 25 hours behind Kiritimati.
    expect(["2026-12-25T22:59", "2026-12-25T23:00"].map((when) => seen(bare("2026-12-26", "Pacific/Kiritimati"), when, "Pacific/Pago_Pago"))).toEqual([[noTime, "a: System design, Sat, Dec 26"], [past, "a: System design, today"]]);
  });
  it("comes after the rounds of its day", () => {
    const rounds = [bare("2026-12-23"), round("a", "2026-12-23T16:00"), round("a", "2026-12-24T08:00")];
    for (const list of [rounds, [...rounds].reverse()]) expect(look([on("a", "oa", "2026-12-20", step("x"))], list).quiet.map(({ rows }) => rows.map(({ interviewId }) => interviewId))).toEqual([["a-2026-12-24T08-00", "2026-12-23 America/Toronto", "a-2026-12-23T16-00"]]);
  });
});
it("takes a round whose result is missing for one without a result", () => {
  const over = [undefined, null, "", "no show"].map((outcome, i) => ({ ...round("a", "2026-12-20T10:00"), id: `r${i}`, outcome: outcome as never }));
  expect(look([on("a", "oa", "2026-12-20", step("x"))], over).quiet.map(({ text, rows }) => [text, rows.map(({ interviewId }) => interviewId)])).toEqual([["3 past interviews with no result", ["r0", "r1", "r2"]]]);
});
it("names past rounds with no result, unless the job is waiting or closed, and rounds with no time", () => {
  const rounds = [round("a", "2026-12-23T10:00"), round("a", "2026-12-25T07:59"), round("a", "2026-12-25T08:01"), round("w", "2026-12-20T10:00"), round("a", "2026-12-19T10:00", { outcome: "passed" }), round("a"), round("Gone"), round("Shut", "2026-12-20T10:00"), round("Shut")];
  expect(look([on("a", "oa", "2026-12-20", step("x", "2026-12-28")), on("w", "oa", "2026-12-20", step("Wait", "2026-12-30", true)), on("Shut", "rejected", "2026-12-20")], rounds).lines)
    .toEqual([["2 past interviews with no result", "a: System design, today", "a: System design, 2 days ago"], ["1 interview with no time yet", "a: System design"]]);
  // Also while the wait is over or has no date: that job stands under "waiting past your date" already.
  const waits = [on("Late", "oa", "2026-12-20", step("Wait", "2026-12-20", true)), on("Undated", "oa", "2026-12-20", step("Wait", undefined, true))];
  expect(look(waits, [round("Late", "2026-12-20T10:00"), round("Undated", "2026-12-20T10:00")]).lines)
    .toEqual([["1 in progress, nothing planned", "Undated: Applied 5 days ago"], ["2 waiting past your date", "Late: 5 days past", "Undated: No date"]]);
  // A round that nobody has given a time yet is named also while the job waits, and one of a job that is not applied like any other.
  expect(look([on("w", "oa", "2026-12-20", step("Wait", "2026-12-30", true)), app("Saved", "saved", step("x"))], [round("w"), round("Saved", "2026-12-20T10:00")]).lines)
    .toEqual([["1 past interview with no result", "Saved: System design, 5 days ago"], ["1 interview with no time yet", "w: System design"]]);
});
it("calls a long round past only when it is over", () => {
  expect(["2026-12-25T09:00", "2026-12-25T10:29", "2026-12-25T10:30"].map((t) => look([on("a", "oa", "2026-12-20", step("x"))], [round("a", "2026-12-25T07:30", { durationMin: 180 })], settings, at(t)).lines)).toEqual([[], [], [["1 past interview with no result", "a: System design, today"]]]);
});
it("names a waiting step past its date, and one with no date unless the job is at the Applied stage", () => {
  const w = (name: string, due?: string, status = "applied") => on(name, status, "2026-12-20", step("Wait", due, true));
  expect(look([w("One", "2026-12-24"), w("Eight", "2026-12-17"), w("Today", "2026-12-25"), w("None"), w("Odd", "soon", "oa"), app("Referral", "saved", step("Wait", undefined, true))]).lines)
    .toEqual([["1 in progress, nothing planned", "Odd: Applied 5 days ago"], ["4 waiting past your date", "Eight: 8 days past", "One: 1 day past", "Odd: No date", "Referral: No date"]]);
});
it("loses no job that is still at Applied after an interview", () => {
  const over = [round("a", "2026-12-01T10:00", { outcome: "passed" })];
  expect(look([on("a", "applied", "2026-11-01")], over).lines).toEqual([["1 in progress, nothing planned", "a: Applied 54 days ago"]]);
  expect(look([on("a", "applied", "2026-11-01", step("Wait", undefined, true))], over).lines.map(([text]) => text)).toEqual(["1 in progress, nothing planned", "1 waiting past your date"]);
  expect(look([on("a", "applied", "2026-11-01")], [round("a", "2026-12-28T10:00")]).lines).toEqual([]);
});
describe("no reply", () => {
  it("starts on day 31, also for a job moved to Applied on the board", () => {
    const moved = { activity: [{ at: "2026-11-23T15:00:00.000Z", type: "status" as const, to: "applied" }] };
    expect(look([on("Day 31", "applied", "2026-11-24"), on("Day 30", "applied", "2026-11-25"), on("Moved", "applied", undefined, moved)]).lines).toEqual([["2 with no reply for over 30 days", "Moved: Applied 32 days ago", "Day 31: Applied 31 days ago"]]);
  });
  it.each<[string, Partial<Application>, Interview[], string[]]>([
    ["a dated task", step("x", "2027-01-20"), [], []], ["any interview", {}, [round("a", "2026-12-01T10:00", { outcome: "passed" })], ["1 in progress, nothing planned"]], ["a waiting step still ahead", step("Wait", "2026-12-25", true), [], []],
    ["a waiting step past its date", step("Wait", "2026-12-20", true), [], ["1 waiting past your date"]], ["a round without a time", {}, [round("a")], ["1 interview with no time yet"]], ["a step with no date", step("x"), [], ["1 with no reply for over 30 days"]], ["a waiting step with no date", step("Wait", undefined, true), [], ["1 with no reply for over 30 days"]],
  ])("with %s", (_name, extra, rounds, expected) => { expect(look([on("a", "applied", "2026-11-01", extra)], rounds).lines.map(([text]) => text)).toEqual(expected); });
  it("is not shown when Applied was deleted", () => { expect(look([on("a", "saved", "2026-11-01", step("x"))], [], withoutApplied).lines).toEqual([]); });
  it("says about where the day was worked out", () => {
    const added = (day: string) => ({ createdAt: `${day}T12:00:00.000Z` }) as Partial<Application>, to = (day: string) => ({ activity: [{ at: `${day}T15:00:00.000Z`, type: "status" as const, to: "screening" }] });
    expect(look([app("Straight", "applied", added("2026-11-10")), app("Dragged", "screening", { ...added("2026-10-01"), ...to("2026-12-20") }), app("Today", "oa", added("2026-12-25"))]).lines)
      .toEqual([["2 in progress, nothing planned", "Today: Applied a day or so ago", "Dragged: Applied about 5 days ago"], ["1 with no reply for over 30 days", "Straight: Applied about 45 days ago"]]);
  });
  it("leaves out a day that is not known, and names those jobs beside it", () => {
    const appliedDayUnknown = true as const, unknown = (name: string, status: string, extra: Partial<Application> = {}) => app(name, status, { appliedDayUnknown, ...extra });
    const jobs = [on("Known", "applied", "2026-11-01"), unknown("Imported", "applied"), unknown("Odd", "applied", { appliedDayUnknown: undefined, createdAt: "last year" } as Partial<Application>), unknown("Dated", "applied", step("x", "2027-01-20")), unknown("Met", "applied"), unknown("Far", "screening")];
    expect(look(jobs, [round("Met", "2026-12-28T10:00")]).lines).toEqual([["1 in progress, nothing planned", "Far: Applied, day not known"], ["1 with no reply for over 30 days", "Known: Applied 54 days ago"], ["2 applied, day not known", "Imported: ", "Odd: "]]);
  });
});
it("states an offer with nothing planned, the next interview after today with its prep, and every clash", () => {
  const prepChecklist = [{ id: "1", text: "x", done: false }];
  expect(look([app("Fernway", "offer"), app("Oakline", "negotiating"), app("Noru Bank", "final"), app("Clover Legal", "final")], [round("Clover Legal", "2026-12-25T16:00"), round("Noru Bank", "2026-12-25T16:00"), round("Noru Bank", "2026-12-28T16:00", { prepChecklist }, "Asia/Seoul"), round("Clover Legal", "2026-12-28T02:30")]).facts).toEqual([
    "Negotiating: Oakline (Data Engineer). Nothing planned yet.", "Offer: Fernway (Data Engineer). Nothing planned yet.", "Interview: Noru Bank, Mon, Dec 28 at 02:00, late Sunday night (16:00 in Seoul). No prep yet.",
    "Same time: Clover Legal and Noru Bank are both at 16:00 on Fri, Dec 25.", "Overlap: Noru Bank at 02:00 and Clover Legal at 02:30 overlap on Mon, Dec 28.",
  ]);
  expect(look([app("a", "final")], [round("a", "2026-12-25T16:00")]).facts).toEqual([]);
  expect(look([app("Oakline", "negotiating")], [], stages((l) => l.filter((s) => s.id !== "offer"))).facts).toEqual([]);
  expect(look([app("Oakline", "negotiating")], [], stages((l) => l.map((s) => (s.id === "offer" ? { ...s, group: "lost" as const } : s)))).facts).toEqual([]);
});

it("counts one and many in words", () => {
  const ids: QuietId[] = ["fresh", "planned", "past", "noTime", "waits", "noReply", "dayUnknown"];
  expect(ids.map((id) => quietText(id, 1))).toEqual(["1 not applied yet, nothing planned", "1 in progress, nothing planned", "1 past interview with no result", "1 interview with no time yet", "1 waiting past your date", "1 with no reply for over 30 days", "1 applied, day not known"]);
  expect([quietText("past", 0), quietText("past", 2), quietText("noTime", 2), quietText("dayUnknown", 60)]).toEqual(["0 past interviews with no result", "2 past interviews with no result", "2 interviews with no time yet", "60 applied, day not known"]);
});
it("gives the lines in their order, each row with its key and what it opens", () => {
  const w = (name: string, extra: Partial<Application>) => on(name, "oa", "2026-12-20", extra);
  const { quiet } = look([app("New"), on("Quiet", "oa", "2026-12-24"), w("Met", step("x")), w("Text", step("Wait for a reply", "2026-12-24", true)), w("Date", step(undefined, "2026-12-23", true)), on("Long", "applied", "2026-11-01"), app("Imported", "applied", { appliedDayUnknown: true })], [round("Met", "2026-12-24T10:00"), round("Met")]);
  expect(quiet.map(({ id }) => id)).toEqual(["fresh", "planned", "past", "noTime", "waits", "noReply", "dayUnknown"]);
  expect(quiet.flatMap(({ rows }) => rows.map(({ job, ...row }) => ({ ...row, job: job.id })))).toEqual([
    { key: "New:fresh", job: "New", words: "" }, { key: "Quiet:planned", job: "Quiet", words: "Applied yesterday" },
    { key: "Met-2026-12-24T10-00:past", job: "Met", words: "System design, yesterday", interviewId: "Met-2026-12-24T10-00" }, { key: "Met:noTime", job: "Met", words: "System design", interviewId: "Met" },
    { key: "Date:waits", job: "Date", words: "2 days past", step: "Next step, no text" }, { key: "Text:waits", job: "Text", words: "1 day past", step: "Wait for a reply" },
    { key: "Long:noReply", job: "Long", words: "Applied 54 days ago" }, { key: "Imported:dayUnknown", job: "Imported", words: "" },
  ]);
  expect(quiet[0].rows[0].job).toEqual({ id: "New", company: "New", role: "Data Engineer", stage: "Saved", rank: 1 });
});
it("gives no line for a tracker where all is planned, answered or closed", () => {
  const rounds = [round("Met", "2026-12-20T10:00", { outcome: "passed" }), round("Met", "2026-12-28T10:00"), round("Closed", "2026-12-20T10:00"), round("Closed"), round("Gone"), round("Gone", "2026-12-20T10:00")];
  expect(look([on("Met", "oa", "2026-12-20"), on("Closed", "rejected", "2026-10-01"), on("Won", "accepted", "2026-10-01"), on("Lost stage", "gone", "2026-10-01"), on("Recent", "applied", "2026-12-20"), app("Step", "saved", step(undefined, "2026-12-31"))], rounds).lines).toEqual([]);
  expect(look([]).lines).toEqual([]);
});
describe("what nobody can read", () => {
  it("counts as not there, and stops nothing", () => {
    const odd = { nextAction: 7, nextActionDue: 20261220, appliedAt: "12/20/2026", createdAt: null, activity: "imported", deadline: "2026-12-30", maxStageRank: "3rd" } as unknown as Partial<Application>;
    const bare = { nextAction: undefined, nextActionDue: undefined, deadline: null, activity: undefined, appliedAt: 5, title: undefined } as unknown as Partial<Application>;
    expect(look([app("Odd", "applied", odd), app("Bare", "saved", bare), app("Far", "oa", bare)]).lines)
      .toEqual([["1 not applied yet, nothing planned", "Bare: "], ["1 in progress, nothing planned", "Far: Applied about 24 days ago"], ["1 applied, day not known", "Odd: "]]);
  });
  it("lists a round whose time is odd with those that have none, and one of an unknown kind by what is stored", () => {
    const rounds = ["soon", { at: "2026-12-20", tz: TZ }, { at: 20261220 }].map((scheduledAt, i) => ({ ...round("a"), id: `r${i}`, scheduledAt: scheduledAt as never, roundTypeId: ["system-design", "panel", undefined][i] as string }));
    expect(look([on("a", "oa", "2026-12-20", step("x"))], rounds).lines).toEqual([["1 past interview with no result", "a: panel, 5 days ago"], ["2 interviews with no time yet", "a: System design", "a: Interview"]]);
  });
  it("reads a time without a zone in the zone of the round, and at home without one, as the list of interviews does", () => {
    const seen = (tz: unknown) => look([on("a", "oa", "2026-12-20", step("x"))], [{ ...round("a"), scheduledAt: { at: "2026-12-24T03:00:00", tz: tz as string } }]).lines;
    for (const [tz, when] of [[TZ, "yesterday"], ["Asia/Seoul", "2 days ago"], ["KST", "yesterday"], [undefined, "yesterday"]]) expect([tz, seen(tz)]).toEqual([tz, [["1 past interview with no result", `a: System design, ${when}`]]]);
  });
  it("takes a home zone that does not exist for the one of the browser", () => {
    const jobs = [on("a", "oa", "2026-12-20", step("x")), on("Waits", "oa", "2026-12-20", step("Wait", "2026-12-20", true)), on("Long", "applied", "2026-11-01")];
    expect(look(jobs, [round("a", "2026-12-20T10:00")], { ...settings, homeTz: "KST" }).lines.map(([text]) => text)).toEqual(["1 past interview with no result", "1 waiting past your date", "1 with no reply for over 30 days"]);
  });
});
it("counts days by the calendar at home", () => {
  // 22:00 on Dec 24 at home, and Dec 25 in UTC.
  expect(look([on("a", "oa", "2026-12-20", step("Wait", "2026-12-25T03:00:00.000Z", true))]).lines).toEqual([["1 waiting past your date", "a: 1 day past"]]);
  const jobs = [on("Reply", "applied", "2026-11-25"), on("Waits", "oa", "2026-12-20", step("Wait", "2026-12-25", true)), on("Met", "oa", "2026-12-20", step("x"))];
  const late = (when: string) => look(jobs, [round("Met", "2026-12-25T23:30")], settings, at(when)).lines;
  expect(late("2026-12-25T23:59")).toEqual([]);
  expect(late("2026-12-26T00:00")).toEqual([["1 waiting past your date", "Waits: 1 day past"], ["1 with no reply for over 30 days", "Reply: Applied 31 days ago"]]);
  expect(late("2026-12-26T00:30")[0]).toEqual(["1 past interview with no result", "Met: System design, yesterday"]);
  const seoul = { ...settings, homeTz: "Asia/Seoul" };
  expect(look(jobs.slice(0, 1), [], seoul, at("2026-12-25T09:59")).lines).toEqual([]);
  expect(look(jobs.slice(0, 1), [], seoul, at("2026-12-25T10:00")).lines).toEqual([["1 with no reply for over 30 days", "Reply: Applied 31 days ago"]]);
});
it("takes a guess that is more than a day ahead for a day nobody knows", () => {
  const added = (day: string) => ({ createdAt: `${day}T12:00:00.000Z` }) as Partial<Application>;
  expect(look([app("Near", "oa", added("2026-12-26")), app("Wrong", "oa", added("2026-12-27")), app("Sent", "applied", added("2026-12-27")), app("Sent now", "applied", added("2026-12-26"))]).lines)
    .toEqual([["2 in progress, nothing planned", "Near: Applied a day or so ago", "Wrong: Applied, day not known"], ["1 applied, day not known", "Sent: "]]);
});
it("says yesterday, a day or so ago, and a typed day that is still ahead", () => {
  const added = (day: string) => ({ createdAt: `${day}T12:00:00.000Z` }) as Partial<Application>;
  expect(look([on("Sure", "oa", "2026-12-24"), on("Typo", "oa", "2027-12-24"), app("Guess", "oa", added("2026-12-24")), app("Older", "oa", added("2026-12-23"))]).lines)
    .toEqual([["4 in progress, nothing planned", "Guess: Applied a day or so ago", "Older: Applied about 2 days ago", "Sure: Applied yesterday", "Typo: Applied in 364 days"]]);
});
describe("the order of a line", () => {
  it("puts the longest first, then the furthest stage, then the company", () => {
    const w = (name: string, status: string, due?: string) => on(name, status, "2026-12-20", step("Wait", due, true));
    expect(look([w("B", "oa", "2026-12-20"), w("A", "oa", "2026-12-20"), w("Final", "final", "2026-12-20"), w("Long", "saved", "2026-12-01"), w("None", "final"), w("Short", "final", "2026-12-24")]).lines[1])
      .toEqual(["6 waiting past your date", "Long: 24 days past", "Final: 5 days past", "A: 5 days past", "B: 5 days past", "Short: 1 day past", "None: No date"]);
    expect(look([on("B", "applied", "2026-11-01"), on("Early", "saved", "2026-11-01"), on("A", "applied", "2026-11-01"), on("Long", "preparing", "2026-10-31")]).lines)
      .toEqual([["4 with no reply for over 30 days", "Long: Applied 55 days ago", "A: Applied 54 days ago", "B: Applied 54 days ago", "Early: Applied 54 days ago"]]);
  });
  it("puts the last round first, and rounds at one time or without one by stage", () => {
    const busy = (name: string, status: string) => on(name, status, "2026-12-20", step("x"));
    const jobs = [busy("A", "oa"), busy("B", "final"), busy("C", "oa")], times = [["A", "2026-12-20T10:00"], ["B", "2026-12-20T10:00"], ["C", "2026-12-20T11:00"]];
    expect(look(jobs, [...times.map(([name, time]) => round(name, time)), round("C"), round("A"), round("B")]).quiet.map(({ rows }) => rows.map(({ job }) => job.company))).toEqual([["C", "B", "A"], ["B", "A", "C"]]);
  });
  it("does not depend on how the records are stored, and changes nothing it is given", () => {
    const jobs = [["Twin", "b"], ["Twin", "a"], ["Ada", "c"]].map(([company, id]) => Object.freeze({ ...app(company), id }));
    const list = quietLines(records(jobs), settings, now, Object.freeze([]) as never, Object.freeze([]) as never);
    expect(list[0].rows.map(({ key }) => key)).toEqual(["c:fresh", "a:fresh", "b:fresh"]);
  });
});
it("lists a job with an old deadline or a step without a date nowhere, because Late and Due next have it", () => {
  expect(look([app("Passed", "saved", atTime("2026-12-20T10:00")), app("Undated", "saved", step("x")), on("Test", "oa", "2026-12-20", atTime("2026-12-25T14:00"))]).lines).toEqual([]);
  // One that closed asks for nothing any more, and one of a job at Applied has been met.
  expect(look([on("Test", "oa", "2026-12-20", atTime("2026-12-25T08:00")), on("Met", "applied", "2026-12-20", onDay("2026-12-31"))], [round("Met", "2026-12-20T10:00", { outcome: "passed" })]).lines)
    .toEqual([["2 in progress, nothing planned", "Test: Applied 5 days ago", "Met: Applied 5 days ago"]]);
});
it("counts a round of any result as an answer, and one without a time as something planned", () => {
  expect(look([on("a", "applied", "2026-11-01"), on("b", "applied", "2026-11-01")], [round("a", "2026-12-01T10:00", { outcome: "cancelled" }), round("b")]).lines)
    .toEqual([["1 in progress, nothing planned", "a: Applied 54 days ago"], ["1 interview with no time yet", "b: System design"]]);
});
it("goes by the applied date alone when Applied was deleted, and as usual when it is archived", () => {
  const jobs = [on("Dated", "screening", "2026-11-01"), app("Not", "screening"), on("Long", "applied", "2026-11-01")];
  expect(look(jobs, [], withoutApplied).lines).toEqual([["1 not applied yet, nothing planned", "Not: "], ["1 in progress, nothing planned", "Dated: Applied 54 days ago"]]);
  expect(look(jobs, [], appliedArchived).lines).toEqual([["2 in progress, nothing planned", "Dated: Applied 54 days ago", "Not: Applied about 24 days ago"], ["1 with no reply for over 30 days", "Long: Applied 54 days ago"]]);
});
describe("the facts", () => {
  it("say what they open, and which of them warn", () => {
    const { found } = look([app("Fernway", "offer"), app("Oakline", "final")], [round("Fernway", "2026-12-25T16:00", { outcome: "passed" }), round("Oakline", "2026-12-28T10:00", { durationMin: 60 }), round("Oakline", "2026-12-28T10:30")]);
    expect(found).toEqual([
      { key: "offer:Fernway", label: "Offer", strong: "Fernway", rest: " (Data Engineer). Nothing planned yet.", warn: false, to: { applicationId: "Fernway" } },
      { key: "interview:Oakline-2026-12-28T10-00", label: "Interview", strong: "Oakline", rest: ", Mon, Dec 28 at 10:00.", warn: false, to: { interviewId: "Oakline-2026-12-28T10-00" } },
      { key: "clash:Oakline-2026-12-28T10-00+Oakline-2026-12-28T10-30", label: "Overlap", strong: "Oakline (System design) at 10:00 and Oakline (System design) at 10:30", rest: " overlap on Mon, Dec 28.", warn: true, to: "interviews" },
    ]);
    // The id of a job is not the name of its company, as it is in most of these tests.
    expect(look([{ ...app("Noru Bank", "offer"), id: "app-1" }]).found).toMatchObject([{ key: "offer:app-1", strong: "Noru Bank", to: { applicationId: "app-1" } }]);
  });
  it("lead from a clash to the list of the page while that shows all its rounds, else to the page with all interviews", () => {
    const jobs = [app("Oakline", "final"), app("Fernway", "final")], both = (time: string, later = time) => [round("Oakline", time), round("Fernway", later)];
    const days = (n: number) => Array.from({ length: n }, (_, d) => round("Oakline", `2026-12-${26 + d}T09:00`));
    const to = (rounds: Interview[]) => look(jobs, rounds).found.filter(({ warn }) => warn).map((fact) => fact.to);
    const far = "2027-01-14T10:00", page = { page: "interviews" };
    expect([to([...days(5), ...both(far)]), to([...days(3), ...both(far)]), to([...days(3), ...both("2026-12-29T10:00"), ...both(far)])]).toEqual([[page], ["interviews"], ["interviews", page]]);
    // Day 6 is the last one of the list. This clash begins on it and ends on the next.
    expect([to([...days(4), ...both("2026-12-31T23:30")]), to([...days(4), ...both("2026-12-31T23:30", "2027-01-01T00:00")])]).toEqual([["interviews"], [page]]);
  });
  it("name the companies of a clash in bold, whatever their names hold", () => {
    const [clash] = look([app("We are overlap Ltd", "final"), app("Oakline", "final")], [round("We are overlap Ltd", "2026-12-25T16:00"), round("Oakline", "2026-12-25T16:00")]).found;
    expect([clash.strong, clash.rest]).toEqual(["Oakline and We are overlap Ltd", " are both at 16:00 on Fri, Dec 25."]);
    const [, twice] = look([app("Noru Bank", "final")], ["a", "b"].map((id) => ({ ...round("Noru Bank", "2026-12-28T14:00"), id }))).found;
    expect([twice.strong, twice.rest]).toEqual(["Noru Bank (System design)", " stands twice at 14:00 on Mon, Dec 28."]);
  });
  it("name the role of the next interview where another job of its company is there too", () => {
    const manager = (status: string, extra: Partial<Application> = {}): Application => ({ ...app("Noru Bank", status, { title: "Product Manager", ...extra }), id: "pm" });
    const at10: Interview = { ...round("Noru Bank", "2026-12-28T10:00"), id: "at10", applicationId: "pm" };
    const fact = (jobs: Application[], rounds: Interview[] = []) => look([manager("final"), ...jobs], [at10, ...rounds]).facts.find((text) => text.startsWith("Interview"));
    const engineer = (status: string) => app("Noru Bank", status), alone = "Interview: Noru Bank, Mon, Dec 28 at 10:00.", both = "Interview: Noru Bank (Product Manager), Mon, Dec 28 at 10:00.";
    expect([fact([]), fact([engineer("final")]), fact([app("Fernway", "offer")], [round("Fernway", "2026-12-29T10:00")])]).toEqual([alone, alone, alone]);
    expect([fact([engineer("final")], [round("Noru Bank", "2026-12-29T10:00")]), fact([engineer("final")], [round("Noru Bank", "2026-12-25T16:00")]), fact([engineer("offer")])]).toEqual([both, both, both]);
    // Another round of the same job needs no telling apart.
    const again = ["2026-12-25T16:00", "2026-12-29T10:00"].map((time) => ({ ...round("Noru Bank", time), applicationId: "pm" }));
    expect([fact([], again), fact([engineer("final")], again), fact([engineer("offer")], again)]).toEqual([alone, alone, both]);
    expect(look([manager("final", { title: undefined } as never), engineer("offer")], [at10]).facts[1]).toBe(alone);
    const prepChecklist = [{ id: "1", text: "x", done: false }];
    expect(look([manager("final"), engineer("offer")], [{ ...at10, prepChecklist }]).facts[1]).toBe(`${both} No prep yet.`);
  });
  it("say how far the prep of the next interview is, and its day in the other place", () => {
    const list = (...done: boolean[]) => ({ prepChecklist: done.map((d, i) => ({ id: `${i}`, text: "x", done: d })) });
    const next = (extra: Partial<Interview>, zone?: string) => look([app("Oakline", "final")], [round("Oakline", "2026-12-25T08:30"), round("Oakline", "2026-12-29T09:00", extra, zone), round("Oakline", "2026-12-30T09:00", {}, zone)]).facts;
    expect([next(list(true, false)), next(list(false, false)), next({}), next(list(true), "Asia/Seoul")]).toEqual([
      ["Interview: Oakline, Tue, Dec 29 at 09:00. Prep 1 of 2."], ["Interview: Oakline, Tue, Dec 29 at 09:00. No prep yet."], ["Interview: Oakline, Tue, Dec 29 at 09:00."], ["Interview: Oakline, Mon, Dec 28 at 19:00 (Tue 09:00 in Seoul). Prep 1 of 1."],
    ]);
  });
  it("take the first interview after today and its night, also when that is tomorrow", () => {
    const next = (...starts: string[]) => look([app("Oakline", "final")], starts.map((start) => round("Oakline", start))).facts.map((fact) => fact.split(",").slice(0, 3).join(","));
    const [today, night, morning, later] = ["2026-12-25T21:00", "2026-12-26T05:59", "2026-12-26T06:00", "2026-12-28T10:00"];
    expect(next(later, morning, today)).toEqual(["Interview: Oakline, Sat, Dec 26 at 06:00."]);
    expect(next(later, night, today)).toEqual(["Interview: Oakline, Mon, Dec 28 at 10:00."]);
  });
  it("name an offer only while nothing is planned for it, and no job below it", () => {
    const jobs = [app("Step", "offer", step("Answer")), app("Dated", "offer", onDay("2026-12-31")), app("Waits", "offer", step("Wait", "2026-12-30", true)), app("Below", "final")];
    expect(look(jobs).facts).toEqual([]);
    expect(look([app("Waits", "offer", step("Wait", undefined, true)), app("Untitled", "offer", { title: undefined } as never)]).facts).toEqual(["Offer: Untitled. Nothing planned yet.", "Offer: Waits (Data Engineer). Nothing planned yet."]);
  });
  it("have one full stop behind a company whose name ends in one, and leave a role with a comma whole", () => {
    const offer = (company: string, title?: string) => look([app(company, "offer", { title } as never)]).facts;
    expect([offer("Sable, Inc."), offer("Sable, Inc.", "Engineer, Payments"), offer("Sable, Inc", "Engineer, Sr.")]).toEqual([
      ["Offer: Sable, Inc. Nothing planned yet."], ["Offer: Sable, Inc. (Engineer, Payments). Nothing planned yet."], ["Offer: Sable, Inc (Engineer, Sr.). Nothing planned yet."],
    ]);
  });
  it("have no full stop behind a company whose name ends in another mark, nor behind one that is gone", () => {
    const all = (company: string) => records([app(company, "offer", { title: undefined } as never)]);
    const fact = (sets: ReturnType<typeof records>) => facts(settings, [], quietLines(sets, settings, now, [], [])[0].rows).map(({ label, strong, rest }) => `${label}: ${strong}${rest}`);
    expect([all("Fernway!"), all("Is it Clover?"), { ...all("Oakline"), companies: {} }].map(fact)).toEqual([
      ["Offer: Fernway! Nothing planned yet."], ["Offer: Is it Clover? Nothing planned yet."], ["Offer: ? Nothing planned yet."],
    ]);
  });
  it("name no offer when the rank of that stage says nothing", () => {
    expect(look([app("Below", "final")], [], stages((l) => l.map((s) => (s.id === "offer" ? { ...s, stageRank: "last" as never } : s)))).facts).toEqual([]);
  });
});
