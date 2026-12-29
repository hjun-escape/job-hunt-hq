import { describe, it, expect } from "vitest";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication } from "../../src/domain/factories";
import { applyStatusChange, appendActivity, capLog, findStatus, logOf, numberIn, rankOf, rankReached, ACTIVITY_CAP } from "../../src/domain/status";
import type { ActivityEntry } from "../../src/domain/types";

const NOW = "2026-09-11T00:00:00.000Z";
const LATER = "2026-09-12T00:00:00.000Z";
const settings = defaultSettings("America/Toronto", NOW);
const base = () =>
  buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 3 }, "app_1", NOW);

describe("numberIn", () => {
  it("is a finite number, and that of a text which is a plain one", () => {
    expect([0, -1, 2.5, "5", " 10 ", "2.5", "-1", " 0.001 ", "007"].map(numberIn)).toEqual([0, -1, 2.5, 5, 10, 2.5, -1, 0.001, 7]);
  });

  it("knows the other ways to write one, such as those of a spreadsheet", () => {
    expect(["1e3", "5.3E-05", ".5", "5.", "+1.36", "-.5", "+5", "1.E+2", "\t+1e3\n", " .5 ", "-0"].map(numberIn)).toEqual([1000, 0.000053, 0.5, 5, 1.36, -0.5, 5, 100, 1000, 0.5, -0]);
  });

  it("is nothing for anything else, where a rank is 0", () => {
    const none = [undefined, null, NaN, Infinity, true, "", " ", "7 days", "high", "1,36", "0x10", "Infinity", "9".repeat(400), "1e999", ".", "+", "-", "e3", ".e3", "1e", "1e+", "1e2.5", "+-5", "- 5", "1 000", "1.2.3", "5%", [4], {}];
    expect(none.map(numberIn)).toEqual(none.map(() => undefined));
    expect(none.map(rankOf)).toEqual(none.map(() => 0));
  });

  it("says so at once for a long row of digits that ends in something else", () => {
    const digits = "9".repeat(20_000);
    numberIn("warm up x");
    for (const text of [`${digits}x`, `${digits}.x`, `${digits}.${digits}x`, `.${digits}x`, `1e${digits}x`]) {
      const start = performance.now();
      expect(numberIn(text)).toBeUndefined();
      expect(performance.now() - start).toBeLessThan(20);
    }
  });
});

describe("findStatus", () => {
  it("finds by id and returns undefined otherwise", () => {
    expect(findStatus(settings, "interviewing")?.label).toBe("Interviewing");
    expect(findStatus(settings, "nope")).toBeUndefined();
  });
});

describe("applyStatusChange", () => {
  it("appends a status activity and raises maxStageRank", () => {
    const next = applyStatusChange(base(), findStatus(settings, "interviewing")!, LATER, "recruiter emailed");
    expect(next.statusId).toBe("interviewing");
    expect(next.maxStageRank).toBe(6);
    expect(next.updatedAt).toBe(LATER);
    expect(next.activity).toEqual([{ at: LATER, type: "status", from: "applied", to: "interviewing", text: "recruiter emailed" }]);
  });

  it("sets closedAt when moving to a lost status and keeps maxStageRank", () => {
    const next = applyStatusChange(base(), findStatus(settings, "rejected")!, LATER);
    expect(next.closedAt).toBe(LATER);
    expect(next.maxStageRank).toBe(3);
  });

  it("does not count the rank of a lost stage, which Settings can give it, as how far the job came", () => {
    const notAFit = { id: "not-a-fit", label: "Not a fit", group: "lost" as const, stageRank: 10 };
    const saved = { ...base(), statusId: "saved", maxStageRank: 1 };
    expect([applyStatusChange(saved, notAFit, LATER).maxStageRank, applyStatusChange(base(), notAFit, LATER).maxStageRank]).toEqual([1, 3]);
    expect([rankReached(notAFit), rankReached({ ...notAFit, group: "won" }), rankReached({ ...notAFit, group: "open", stageRank: "3rd" as never })]).toEqual([0, 10, 0]);
  });

  it("clears closedAt and closedReasonId when reopening", () => {
    const closed = { ...applyStatusChange(base(), findStatus(settings, "rejected")!, LATER), closedReasonId: "no-response" };
    const reopened = applyStatusChange(closed, findStatus(settings, "applied")!, LATER);
    expect(reopened.closedAt).toBeUndefined();
    expect(reopened.closedReasonId).toBeUndefined();
  });

  it("is a no-op for the same status", () => {
    const app = base();
    expect(applyStatusChange(app, findStatus(settings, "applied")!, LATER)).toBe(app);
  });

  it("does not mutate the input", () => {
    const app = base();
    applyStatusChange(app, findStatus(settings, "offer")!, LATER);
    expect(app.statusId).toBe("applied");
    expect(app.activity).toEqual([]);
  });

  it("moving between two closed statuses re-stamps closedAt and keeps the reason", () => {
    const rejected = findStatus(settings, "rejected")!;
    const withdrawn = findStatus(settings, "withdrawn")!;
    const closed = { ...applyStatusChange(base(), rejected, "2026-09-01T00:00:00.000Z"), closedReasonId: "no-response" };
    const next = applyStatusChange(closed, withdrawn, "2026-09-02T00:00:00.000Z");
    expect(next.closedAt).toBe("2026-09-02T00:00:00.000Z");
    expect(next.closedReasonId).toBe("no-response");
    expect(next.statusId).toBe("withdrawn");
  });
});

describe("appendActivity", () => {
  it("caps the log at ACTIVITY_CAP keeping the newest", () => {
    let app = base();
    for (let i = 0; i < ACTIVITY_CAP + 5; i++) app = appendActivity(app, { type: "note", text: `n${i}` }, LATER);
    expect(app.activity).toHaveLength(ACTIVITY_CAP);
    expect(app.activity[app.activity.length - 1].text).toBe(`n${ACTIVITY_CAP + 4}`);
    expect(app.activity[0].text).toBe("n5");
  });

  // One entry an hour: a change of stage for each "m" and a note for each "n".
  const log = (kinds: string): ActivityEntry[] =>
    [...kinds].map((kind, i) => ({ at: new Date(Date.UTC(2026, 8, 1, i)).toISOString(), type: kind === "m" ? "status" : "note", text: `${kind}${i}` }));
  const added = (activity: ActivityEntry[], type: ActivityEntry["type"] = "note") => appendActivity({ ...base(), activity }, { type, text: "added" }, LATER).activity;
  const without = (activity: ActivityEntry[], ...gone: number[]) => activity.filter((_, i) => !gone.includes(i));
  const last = { at: LATER, type: "note", text: "added" };

  it("keeps a new note in a log full of changes of stage, which loses the oldest of them", () => {
    const full = log("m".repeat(ACTIVITY_CAP));
    expect(added(full)).toEqual([...full.slice(1), last]);
  });

  it("loses the oldest entries that are no change of stage first, and leaves the others in their order", () => {
    const mixed = log("mmn".repeat(70).slice(0, ACTIVITY_CAP + 5));
    expect(added(mixed)).toEqual([...without(mixed, 2, 5, 8, 11, 14, 17), last]);
    expect(added(mixed, "status")).toEqual([...without(mixed, 2, 5, 8, 11, 14, 17), { ...last, type: "status" }]);
    // Three notes are not enough: then the oldest changes of stage go as well.
    const few = log(`mnmnn${"m".repeat(ACTIVITY_CAP)}`);
    expect(added(few)).toEqual([...without(few, 0, 1, 2, 3, 4, 5), last]);
  });

  it("goes by the time of the entries, and never loses the one that was just added", () => {
    // Newest first, as an import may have written it.
    const turned = log("n".repeat(ACTIVITY_CAP)).reverse();
    expect(added(turned)).toEqual([...turned.slice(0, -1), last]);
    const early = appendActivity({ ...base(), activity: turned }, { type: "note", text: "added" }, "2026-01-01T00:00:00.000Z").activity;
    expect([early.length, early.at(-1)?.text]).toEqual([ACTIVITY_CAP, "added"]);
  });

  it("is cut only when it is too long, whatever an import wrote into it, and what it was given stays as it was", () => {
    const full = Object.freeze(log("n".repeat(ACTIVITY_CAP))) as ActivityEntry[];
    expect([capLog(full), capLog([]), capLog([...full, ...full]).length]).toEqual([full, [], ACTIVITY_CAP]);
    const odd = [null, "Called", { at: 5, type: "status" }, { type: "note" }] as never as ActivityEntry[];
    expect(capLog([...odd, ...full])).toEqual([odd[2], ...full.slice(1)]);
  });

  it("is empty when what is cut is no list", () => {
    expect(["Called", undefined, null].map((stored) => capLog(stored as never))).toEqual([[], [], []]);
  });
});

describe("logOf", () => {
  it("is the stored list as it is, one note for what stands in its place, and empty for nothing", () => {
    const list = [null, { at: NOW, type: "note", text: "Called" }];
    expect(logOf({ activity: list, createdAt: NOW })).toBe(list);
    expect([logOf({ activity: "Called", createdAt: NOW }), logOf({ activity: 7, createdAt: NOW })]).toEqual([[{ at: NOW, type: "note", text: "Called" }], [{ at: NOW, type: "note", text: "7" }]]);
    expect([undefined, null, ""].map((activity) => logOf({ activity, createdAt: NOW }))).toEqual([[], [], []]);
  });
});
