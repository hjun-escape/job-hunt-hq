# Shared Base Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the few pure functions that the new dashboard, the application limits, the new jobs list, messages, job mail, resumes and the import all stand on, so that each of these can start on its own branch.

**Architecture:** Pure functions in `src/domain`, no page, no store, no clock. The day of applying has one function that also says when the day is a guess or not known. A change of a record is kept as "field, from, to", so that taking it back never touches what was written since.

**Tech Stack:** TypeScript (strict), luxon 3.7, vitest.

**Spec:** [2026-12-25-shared-parts.md](../specs/2026-12-25-shared-parts.md), the parts "Day of applying", "A day without a time" and "Change of one record". It wins where this plan differs. The other parts of it belong to other plans.

## Global Constraints

- Work in this worktree, on `feat/shared-base`. Never touch another worktree.
- No new dependency, and no change to `package.json`, `package-lock.json`, `tsconfig.json`, `CONTRIBUTING.md` or README. The library is ES2022: no `Map.groupBy`, no `findLastIndex`.
- `src/domain` never reads the clock, the browser or the store.
- Records can hold anything, because imports and Claude write them too: a list can be missing or a text, a rank no number, a date unreadable. Nothing here throws on such a record.
- No function changes what it is given. The store hands out frozen records.
- The repository is public: made-up names only. No em dash.

**Run X** means `npx vitest run X --maxWorkers=2 --minWorkers=1`. **Commit** means `npm run typecheck` without an error, `git add` of the task's files by name, and `git commit -m` with the message given. Test code leaves out its imports: names come from the files under test and `tests/domain/made.ts`.

## Review Focus

1. **An imported record with a rank that is a text, an activity that is no list, or an applied date like "12/20/2026"**: no crash, and Undo gives back exactly what was there (Tasks 1 and 2).
2. **Home far east or west of UTC**: a day stored without a time stays that day (Task 1).
3. **Two people or two tabs change the same job, then the first change is taken back**: the stage, the applied date and the closing go back together or not at all (Task 2).
4. **A change that went through storage**: fields that were not there before are gone again after Undo, not empty (Task 2).
5. **A browser that is not in English**: days still read "Mon, Dec 28". Every test with `made.ts` runs with Korean as the default (Task 1).

---

### Task 1: How far a job is, the day of applying, and words for days

**Files:** Create `src/domain/stage.ts`, `src/domain/appliedOn.ts`, `tests/domain/made.ts`, `tests/domain/stage.test.ts`. Modify `src/domain/dates.ts` (add at the end), `src/domain/status.ts:9-26`, `src/domain/types.ts:102` (after `appliedAt`) and `:119` (after `nextActionDue`), `tests/domain/backup.test.ts` (add at the end).

**Interfaces, produced:**

```ts
// types.ts, in Application
nextActionWaiting?: boolean;
appliedDayUnknown?: true;                                 // applied, but nobody knows when
// dates.ts
dayIn(value: unknown, tz: string): ISODate | null          // the day of a stored date or time in tz
daysFrom(today: string, day: string): number               // whole calendar days, also across a clock change
dayAsInstant(day: ISODate): ISODateTime                   // 12:00 UTC of that day, for a time of which only the day is known
dayOf(at: unknown, homeTz: string): ISODate | null        // exactly 12:00:00.000 UTC: the UTC day; a bare date: itself; else the day at home
dayLabel(day: string, today: string): string               // "Mon, Dec 28"; with the year from 300 days away
placeOf(tz: string): string                                // the last part of the zone, "_" as a space
// status.ts
rankOf(value: unknown): number                             // a stored rank; 0 for what is no finite number
listOf<T>(value: T[] | undefined): T[]                     // a stored list; empty for what is none
// appliedOn.ts, a file of its own because other designs use it
type AppliedOn = { day: ISODate; about: boolean } | { unknown: true }
appliedOn(app: Application, settings: Settings): AppliedOn | null       // null: never applied
reachedApplied(app: Application, settings: Settings): boolean
// stage.ts
interface StageRules { status(id: string): StatusEntry | undefined; applied?: StatusEntry; offer?: StatusEntry }
stageRules(settings: Pick<Settings, "pickLists">): StageRules
type Progress = "notApplied" | "applied" | "inProgress"
progressOf(app: Application, rules: StageRules): Progress | null   // null: not open
interface Job { id: string; company: string; role: string; stage: string; rank: number }
jobOf(app: Application, companies: Record<string, Company>, rules: StageRules): Job   // "?" for a deleted company
byStage(a: Job, b: Job): number                            // furthest first, then by the name of the stage
byCompany(a: Job, b: Job): number                          // then by role
stepText(app: Application): string                         // trimmed, "" for none, survives a number
hasStep(app: Application): boolean                         // has text, or anything stored as its date
isWaiting(app: Application): boolean                       // nextActionWaiting === true and hasStep
```

`tests/domain/made.ts` produces, for all later tests: `TZ` ("America/Toronto"); `settings` (the defaults in that zone); `now` (2026-12-25 09:00 there, a Friday); `at(local, zone = TZ): DateTime`; `app(company, statusId = "saved", extra = {})`, a "Data Engineer" at a company of that name, created 2026-12-01T12:00Z, `maxStageRank` taken from the stage; `step(text?, due?, waiting?)`, `onDay(day, zone = TZ)` and `atTime(local, zone = TZ)` for `extra`; `round(company, local?, extra = {}, zone = TZ)`, a pending "system-design" interview; `person(name, lastContactedAt?, extra = {})`, a recruiter; `records(apps, interviews = [], contacts = [])`, with the companies; `stages(change)`, the settings with other stages; `withoutApplied`; `appliedArchived`. An id is the name with every run of other characters as "-", because a storage path takes no space. The id of a round is made from company and local time ("Noru-Bank-2026-12-28T16-00"), or the company alone without a time, so that one company can have several. The file sets luxon's `Settings.defaultLocale = "ko"`.

- [ ] **Step 1: Write `made.ts` and the failing test**

```ts
describe("how far a job is", () => {
  it.each<[string, Partial<Application>, string | null]>([
    ["saved", {}, "notApplied"], ["preparing", { appliedAt: "2026-12-20" }, "applied"], ["saved", { appliedAt: "12/20/2026" }, "notApplied"],
    ["applied", {}, "applied"], ["screening", {}, "inProgress"], ["rejected", { appliedAt: "2026-12-20" }, null], ["gone", {}, null],
  ])("%s with %j is %s, also when Applied is archived", (statusId, extra, expected) => {
    for (const set of [settings, appliedArchived]) expect(progressOf(app("a", statusId, extra), stageRules(set))).toBe(expected);
  });
  it("goes by the applied date alone when Applied was deleted", () => {
    const rules = stageRules(withoutApplied);
    expect([progressOf(app("a", "screening"), rules), progressOf(app("a", "saved", { appliedAt: "2026-12-20" }), rules)]).toEqual(["notApplied", "inProgress"]);
  });
  it("counts a stage with the rank of Applied as Applied, and a rank that is no number as 0", () => {
    const phoned = stages((l) => [...l, { id: "phoned", label: "Phoned", group: "open", stageRank: 3 }]);
    const odd = stages((l) => l.map((s) => ({ ...s, stageRank: "3rd" as never })));
    expect([progressOf(app("a", "phoned"), stageRules(phoned)), progressOf(app("a"), stageRules(odd))]).toEqual(["applied", "applied"]);
  });
});
describe("the day of applying", () => {
  const moves = (...list: [day: string, to: string][]) => list.map(([day, to]) => ({ at: `2026-12-${day}T03:00:00.000Z`, type: "status" as const, to }));
  const on = (statusId: string, extra: Partial<Application> = {}, set = settings) => appliedOn(app("a", statusId, extra), set);
  const activity = moves(["10", "applied"], ["12", "applied"], ["14", "screening"]);
  it("is the applied date, else the last move to Applied, both exact", () => {
    expect([on("screening", { appliedAt: "2026-12-05", activity }), on("screening", { activity }), on("screening", { activity: [...activity].reverse() })])
      .toEqual([{ day: "2026-12-05", about: false }, { day: "2026-12-11", about: false }, { day: "2026-12-11", about: false }]);
  });
  it("is about right from the first move past Applied, also straight to Accepted, else from the day the job was added", () => {
    expect([on("final", { activity: moves(["14", "screening"], ["16", "final"]) }), on("accepted", { activity: moves(["14", "accepted"]) }), on("applied", { appliedAt: "12/05/2026" }), on("rejected", { maxStageRank: 3, activity: moves(["14", "rejected"]) })])
      .toEqual([{ day: "2026-12-13", about: true }, { day: "2026-12-13", about: true }, { day: "2026-12-01", about: true }, { day: "2026-12-01", about: true }]);
  });
  it("is unknown when the record says so, unless a date or a move to Applied is there, or when the day it was added cannot be read", () => {
    const appliedDayUnknown = true as const;
    expect([on("screening", { appliedDayUnknown, activity: moves(["14", "screening"]) }), on("applied", { appliedDayUnknown, appliedAt: "2026-12-05" }), on("applied", { appliedDayUnknown, activity: moves(["12", "applied"]) }), on("applied", { createdAt: "yesterday" })])
      .toEqual([{ unknown: true }, { day: "2026-12-05", about: false }, { day: "2026-12-11", about: false }, { unknown: true }]);
  });
  it("is null for a job that never reached Applied, and goes by the applied date alone when Applied was deleted", () => {
    expect([on("saved"), on("preparing", { appliedDayUnknown: true }), on("rejected"), on("saved", { maxStageRank: 5 }), on("gone", { maxStageRank: 5 }), on("screening", { activity }, withoutApplied)]).toEqual([null, null, null, null, null, null]);
    expect([on("saved", { appliedAt: "2026-12-20" }), on("gone", { appliedAt: "2026-12-20" }), on("screening", { appliedAt: "2026-12-20" }, withoutApplied)]).toEqual(Array(3).fill({ day: "2026-12-20", about: false }));
    expect([on("screening", {}, appliedArchived), reachedApplied(app("a", "applied"), settings), reachedApplied(app("a"), settings)]).toEqual([{ day: "2026-12-01", about: true }, true, false]);
  });
});
it("keeps a day without a time the same day in every zone", () => {
  for (const zone of ["Pacific/Kiritimati", "Pacific/Auckland", "America/Toronto", "Pacific/Pago_Pago"]) expect([dayOf(dayAsInstant("2026-12-20"), zone), dayOf("2026-12-20", zone), dayOf("2026-12-20T07:00:00-05:00", zone)]).toEqual(["2026-12-20", "2026-12-20", "2026-12-20"]);
  expect([dayAsInstant("2026-12-20"), dayOf("2026-12-20T12:00:00.001Z", "Pacific/Auckland"), dayOf("2026-12-20T03:00:00.000Z", TZ), dayOf("12/20/2026", TZ), dayOf(undefined, TZ), dayOf(20261220, TZ)])
    .toEqual(["2026-12-20T12:00:00.000Z", "2026-12-21", "2026-12-19", null, null, null]);
});
it("survives records without their lists and with a rank that is no number, and mends the rank with the next change of stage", () => {
  const bare = app("a", "saved", { activity: undefined as never, maxStageRank: "3rd" as never });
  const next = applyStatusChange(bare, stageRules(settings).applied as StatusEntry, "2026-12-25T14:00:00.000Z");
  expect([next.maxStageRank, next.activity.length]).toEqual([3, 1]);
  const day = { day: "2026-12-01", about: true };
  expect([undefined, "Called", [null, "Called", { type: "status", to: "applied" }]].map((activity) => appliedOn({ ...bare, statusId: "applied", activity: activity as never }, settings))).toEqual([day, day, day]);
});
it("writes days and places in English, with the year when it is far away", () => {
  expect([dayLabel("2026-12-28", "2026-12-25"), dayLabel("2099-01-05", "2026-12-25"), placeOf("America/Argentina/Buenos_Aires")]).toEqual(["Mon, Dec 28", "Mon, Jan 5, 2099", "Buenos Aires"]);
  expect([daysFrom("2026-10-31", "2026-11-02"), daysFrom("2026-12-25", "2026-12-17")]).toEqual([2, -8]);
});
```

In `tests/domain/backup.test.ts`, with that file's own helpers: an application with `appliedDayUnknown: true` and `nextActionWaiting: true` comes out of a backup and a restore with both, in Merge and in Replace.

- [ ] **Step 2:** Run `tests/domain/stage.test.ts`. Expected: FAIL, no module `stage`.
- [ ] **Step 3:** Implement. `appliedOn` follows the order in [shared parts](../specs/2026-12-25-shared-parts.md), "Day of applying". Moves are taken by their time, not by their place in the list; an entry without a readable time or with a stage that does not exist is passed over. `applied` and `offer` are the entries with those ids, archived or not. All words use `.setLocale("en-US")`. `appendActivity` and `applyStatusChange` read through `listOf` and `rankOf`: today `Math.max("3rd", 3)` is stored as null, also from the board.
- [ ] **Step 4:** Run it, `tests/domain/status.test.ts` and `tests/domain/backup.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(domain): say how far an application is and on which day it was sent`.

### Task 1b: What was applied to stays applied to

Added after the review of Task 1. Three rules of the shared parts were wrong: a correction became the day of applying, other ranks in Settings turned old rejections into "never applied", and so did a rejection of a job without a stored highest stage. "Day of applying" there is rewritten and wins over Task 1.

**Files:** Modify `src/domain/stage.ts`, `src/domain/appliedOn.ts`, `src/domain/status.ts:7, 19-22`, `src/domain/dates.ts:18-22`, `src/domain/funnel.ts:42-47`, `src/features/assets/AssetEditor.tsx:40, 141-147`, `src/features/applications/OverviewTab.tsx:79`, `tests/domain/stage.test.ts`, `tests/domain/funnel.test.ts:43-46`, `tests/features/applicationDetail.test.tsx`.

**Interfaces, produced:**

```ts
// stage.ts
highestRank(app: Application, rules: StageRules): number          // how far a job ever got, by the ranks as they are now
// funnel.ts, in place of the old one
screenRate(apps: Application[], settings: Settings): { reached: number; rate: number } | null
```

`rankOf` now also takes a text that is a plain number: "5" is 5, "3rd" is 0. `readDate` takes only what begins with a whole date.

- [ ] **Step 1: Failing tests** in `stage.test.ts`. `log("saved", "applied@01", "rejected@20")` builds the entries `from` and `to` in a row, each on that day of December at home; `job(...)` is the job that went that way through `applyStatusChange`, added on November 20.

```ts
it.each([
  ["a rejection by mistake", ["saved", "applied@01", "rejected@20", "applied@21"], "2026-12-01", false],
  ["back from Screening", ["saved", "applied@01", "screening@05", "applied@20"], "2026-12-01", false],
  ["a slip to Saved", ["saved", "applied@01", "saved@20", "applied@20"], "2026-12-01", false],
  ["a slip to Applied", ["saved", "applied@01", "saved@01", "applied@20"], "2026-12-20", false],
  ["not a fit, then applied", ["saved", "rejected@01", "applied@20"], "2026-12-20", false],
  ["straight to Screening, then back", ["saved", "screening@05", "applied@20"], "2026-12-05", true],
  ["added at Screening, then back", ["screening", "applied@20"], "2026-11-20", true],
  ["added as rejected, then opened", ["rejected", "applied@20"], "2026-12-20", true],
])("%s", (_, way, day, about) => {
  expect(appliedOn(job(...way), settings)).toEqual({ day, about });
});
it("is not changed by closing, by another lost stage, or by opening it again", () => {
  for (const way of ways(4)) {                                                   // every way of up to 4 stages, on days of its own
    const open = job(...way), closed = to(open, "rejected"), moved = to(closed, "withdrawn"), again = to(moved, open.statusId);
    for (const after of [closed, moved, again]) expect([way, appliedOn(after, settings)]).toEqual([way, appliedOn(open, settings)]);
  }
});
it("is not changed by other ranks in the same order", () => {
  for (const way of ways(4)) expect([way, appliedOn(job(...way), apart)]).toEqual([way, appliedOn(job(...way), settings)]);      // apart: every rank times 10
  const asked = stages((l) => [...l.map((s) => (s.stageRank >= 3 ? { ...s, stageRank: s.stageRank + 1 } : s)), { id: "asked", label: "Referral asked", group: "open", stageRank: 3 }]);
  expect(appliedOn(job("saved", "applied@01", "rejected@20"), asked)).toEqual({ day: "2026-12-01", about: false });
});
it.each([0, undefined, "3rd"])("still knows that a job was applied to when its highest stage is stored as %j", (maxStageRank) => {
  const closed = to(app("a", "applied", { maxStageRank: maxStageRank as never }), "rejected");
  expect([reachedApplied(closed, settings), highestRank(closed, stageRules(settings))]).toEqual([true, 3]);
});
```

Also:
- a stage in the group "won" counts as sent with any rank, also one below Applied;
- the same moves without `from`: a second move to Applied is no new day, so the first test of "the day of applying" now expects December 9; a closing entry without `from` falls back to rule 4; a last move that does not lead to the stage the job is at does too;
- an open job at Saved with a move to Applied before is null, and stays null when it is closed;
- `appliedDayUnknown`: Screening, then back to Applied, is `unknown`; Saved, then Applied, is that day;
- `highestRank`: a job at Saved with a stored 5 gives 5; the rank of a lost stage it was at gives what its other stages say; a stored "5" gives 5; stages renumbered give the new rank;
- `reachedApplied` and `progressOf` agree on every open job of `ways(4)`;
- `readDate` gives null for "16:30", "2026", "2026-12", "2026-W50" and "2026-340", and still reads "2026-12-05", "20261205", a time with seconds, an offset and a year above 9999 as `toISOString` writes it; `formatDay("2026-12")` shows "2026-12";
- an activity that is a text is kept: the next change of stage stores `[{ at: createdAt, type: "note", text: "Called Noor Haddad" }, entry]`. The same goes for any other value that is there and no list, as the text `rawDate` gives. A missing one stays missing;
- `appliedDayUnknown: "yes"` does not count as the mark; a move to a stage of Applied's rank with another id is only about right; a stage whose rank is "3rd" stores 0 and not NaN; `placeOf("Asia/Ho_Chi_Minh")` is "Ho Chi Minh";
- in `applicationDetail.test.tsx`: writing "Applied on" removes `appliedDayUnknown` from the stored record;
- in `funnel.test.ts`: `screenRate` counts by `highestRank`: 1 of 2 gives `{ reached: 1, rate: 0.5 }`, no jobs or no stage Screening gives null.

- [ ] **Step 2:** Run it. Expected: FAIL, each for its own reason.
- [ ] **Step 3:** Implement by "Day of applying" in the [shared parts](../specs/2026-12-25-shared-parts.md). One walk over the moves gives both whether the job was sent and the move that made it so; `reachedApplied` and `appliedOn` both read it. The whole-date rule belongs in `readDate` alone, so that every page follows it. `AssetEditor` shows the same sentence as today, from `screenRate`. Leave `funnel` and `funnelBy`: the dashboard removes them.
- [ ] **Step 4:** Run `tests/domain`, `tests/store`, `tests/features/applicationDetail.test.tsx`, `tests/features/assets.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(domain): keep what was applied to when a job is closed, corrected or its stages get other ranks`.

### Task 1c: Exact only where it is exact

Added after the review of Task 1b. The shared parts, "Day of applying", changed again in the places below and win over Tasks 1 and 1b.

**Files:** Modify `src/domain/appliedOn.ts`, `src/domain/status.ts:25-30`, `src/domain/dates.ts:16`, `src/features/applications/OverviewTab.tsx:79`, `tests/domain/stage.test.ts`, `tests/domain/status.test.ts`, `tests/features/applicationDetail.test.tsx`.

**Interfaces, produced**, in `status.ts`:

```ts
capLog(list: ActivityEntry[]): ActivityEntry[]       // at most ACTIVITY_CAP, the only place that cuts the log
```

- [ ] **Step 1: Failing tests** in `stage.test.ts`, with `job` and `log` of Task 1b:

```ts
it.each([
  ["a slip put right the next day", ["saved", "applied@01", "saved@20", "applied@21"], "2026-12-21", true],
  ["a slip after a real one", ["saved", "applied@01", "saved@05", "applied@07", "saved@07", "applied@20"], "2026-12-20", true],
  ["two slips and then the real one", ["saved", "applied@01", "saved@01", "applied@03", "saved@03", "applied@20"], "2026-12-20", false],
  ["taken back from where its moves begin", ["applied", "saved@05", "applied@20"], "2026-12-20", true],
])("%s", (_, way, day, about) => expect(appliedOn(job(...way), settings)).toEqual({ day, about }));
it("does not lose an application at a stage that is gone", () => {
  expect(appliedOn(job("saved", "applied@01", "phoned@05"), settings)).toEqual({ day: "2026-12-01", about: false });
  expect(appliedOn(app("a", "phoned", { maxStageRank: 2 }), settings)).toBeNull();
});
it("is no later than the first move of a job that was added afterwards", () => {
  const late = app("a", "rejected", { createdAt: "2026-12-23T15:00:00.000Z", activity: [{ at: "2026-12-22T15:00:00.000Z", type: "status", from: "applied", to: "rejected" }] });
  expect(appliedOn(late, settings)).toEqual({ day: "2026-12-22", about: true });
});
it("reads every time in the home zone when it puts moves in order", () => {
  const activity = [{ at: "2026-12-20T13:00:00.000Z", type: "status" as const, from: "saved", to: "preparing" }, { at: "2026-12-20T09:00", type: "status" as const, from: "preparing", to: "applied" }];
  expect(appliedOn(app("a", "applied", { activity }), settings)).toEqual({ day: "2026-12-20", about: false });
});
it("takes an applied date with a time as the day at home", () => {
  expect(appliedOn(app("a", "applied", { appliedAt: "2026-12-06T03:00:00.000Z" }), settings)).toEqual({ day: "2026-12-05", about: false });
});
it("keeps the day through any number of notes", () => {
  let busy = job("saved", "applied@01");
  for (let n = 0; n < 250; n++) busy = appendActivity(busy, { type: "note", text: `Note ${n}` }, "2026-12-24T15:00:00.000Z");
  expect([busy.activity.length, appliedOn(busy, settings)]).toEqual([200, { day: "2026-12-01", about: false }]);
});
```

`job` must build the way with `phoned` while that stage exists, and `settings` does not have it. The row "a slip put right the next day" is new, and no row of Task 1b contradicts it.

Also:
- in `status.test.ts`: a log of 200 changes of stage and a new note keeps the note and loses the oldest change; a log of 205 mixed entries loses the six oldest that are no change of stage when one is added; the order of what stays is the same;
- the old test that a job at a gone stage was never applied to changes on purpose;
- `readDate("101530-0500")` is null, and everything Task 1b lists as readable still is;
- in `applicationDetail.test.tsx`: a job at Applied with a date, whose box is emptied, has no date and `appliedDayUnknown: true`; a job at Saved has neither; a date typed again removes the mark.

- [ ] **Step 2:** Run them. Expected: FAIL, each for its own reason.
- [ ] **Step 3:** Implement. Still one walk. "Each earlier time as sent began and ended on one day" needs one more thing to remember, not a second walk. A time as sent whose beginning is not known counts as longer than a day. `appendActivity` cuts with `capLog`.
- [ ] **Step 4:** Run `tests/domain`, `tests/store`, `tests/features/applicationDetail.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(domain): call a day of applying exact only where it is, and keep moves in a long log`.

### Task 1e: No exact day out of a stage that is gone

**Before Task 1d.** The review of Task 1c deleted a stage that jobs had only passed through. Settings allows that, although the activity still names the stage. A job taken back to Preparing and then rejected turned from "never applied" into an exact day, and other days moved by weeks and became exact. Two causes: Settings counts a stage as unused when no job stands at it, and the rule passed over a stage it does not know. The section "Day of applying" of the shared parts says both the new way.

**Files:** Modify `src/domain/pickLists.ts` (`referencedPickIds`), `src/domain/appliedOn.ts`, `src/domain/status.ts` (`capLog`), `src/features/settings/PickListEditor.tsx` (the hint of Delete), `src/features/applications/OverviewTab.tsx` (`setApplied`), `src/features/applications/ActivityTab.tsx`, and the tests beside them.

- [ ] **Step 1: Failing tests.** In `stage.test.ts`, each way with the stage there and then with it gone:

```ts
it.each<[string[], string, unknown, unknown]>([
  [["saved", "applied@01", "preparing@05", "rejected@08"], "preparing", null, { day: "2026-12-01", about: true }],
  [["saved", "applied@01", "preparing@05", "applied@20"], "preparing", { day: "2026-12-20", about: true }, { day: "2026-12-01", about: true }],
  [["saved", "phoned@05", "saved@10", "applied@20"], "phoned", { day: "2026-12-20", about: true }, { day: "2026-12-20", about: true }],
  [["saved", "preparing@02", "applied@05"], "preparing", { day: "2026-12-05", about: false }, { day: "2026-12-05", about: true }],
  [["saved", "applied@01", "phoned@05", "screening@08"], "phoned", { day: "2026-12-01", about: false }, { day: "2026-12-01", about: true }],
  [["saved", "preparing@05", "rejected@08"], "preparing", null, null],
])("%j without %s", (way, id, there, gone) => { /* appliedOn with withPhoned, then with the same stages without `id` */ });
it("never calls a day exact, and never loses an application, when a stage of the activity is gone", () => { /* ways(4), each of its stages but Applied deleted in turn: the answer is never about: false, and not null where it was a day */ });
```

  Rows that change on purpose, all to `about: true`: "added as rejected, opened, then applied"; the first and the last line of "does not lose an application at a stage that is gone"; `exact` in "goes the same way when the stage before was deleted"; and "is exact again once the job was at an open stage after that", which becomes "is about right from then on". No other row changes.

  In `pickLists.test.ts`: a stage that only the `from` or the `to` of a change of stage names counts as used; one that a note names does not; an activity that is missing, a text or holds `null` throws nothing. In `settings.test.tsx`: Delete is off for a stage that one job only passed through, and its hint says "In use by existing records or their history; archive it instead".

  In `applicationDetail.test.tsx`: emptying "Applied on" on a job whose move to Applied gives an exact day stores no mark, and the day of the move counts again; on one that went from Saved straight to Screening it stores the mark. The Activity tab of a job without a list, and of one with `[null, { type: "note", text: "Called" }]`, opens and shows what is there. An activity that is a text shows that text as one entry.

  In the tests of `capLog`: a text, `undefined` and `null` give an empty list.

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** In `sending`, one flag for the whole walk takes the place of `TimeSent.gap`: it is set by a visit at a stage that is gone, and by an open or won stage that follows a closed one of which the moves do not tell what it was before. It makes the day of the move only about right. A throwaway version did this with four changed lines. Put the comment on that line into plain words: "Coming back on a later day may be a slip put right or a new application, so the day is only about right. It is exact when every earlier time as sent began and ended on one day: those were slips." `ActivityTab` reads the list as `appendActivity` does, through one shared function in `status.ts` if that is simpler (Task 2 will export it as `logOf(record)`: build it here under that name, and Task 2 uses it).
- [ ] **Step 4:** The changed test files, `npm run typecheck`, then the whole suite once in two halves. Expected: PASS.
- [ ] **Step 5: Commit** `fix(domain): keep a stage that a history names, and call no day exact without it`.

### Task 1d: A new stage gets its place

Settings puts every new stage behind the last open one. "Referral asked" then stands after Negotiating, and each job there counts as applied to and as further than an offer.

**Files:** Modify `src/domain/pickLists.ts`, `src/features/settings/PickListEditor.tsx:18-66, 70-90`, `tests/domain/pickLists.test.ts`, `tests/features/settings.test.tsx`.

**Interfaces, produced**, in `pickLists.ts`:

```ts
type StagePlace = "first" | "won" | "lost" | `after:${string}`
stagePlaces(list: StatusEntry[]): { value: StagePlace; label: string }[]          // what Settings offers, open stages by rank
addStage(list: StatusEntry[], entry: Pick<StatusEntry, "id" | "label" | "color">, place: StagePlace): StatusEntry[]
```

- [ ] **Step 1: Failing tests**

```ts
const list = defaultPickLists().statuses, asked = { id: "asked", label: "Referral asked", color: "gray" as const };
const placed = (place: StagePlace, from = list) => { const next = addStage(from, asked, place), at = next.findIndex((s) => s.id === "asked"); return [next[at].group, next[at].stageRank, next[at - 1]?.id]; };
it.each<[StagePlace, unknown[]]>([
  ["first", ["open", 0.5, undefined]], ["after:preparing", ["open", 2.5, "preparing"]], ["after:negotiating", ["open", 9.5, "negotiating"]],
  ["won", ["won", 10, "ghosted"]], ["lost", ["lost", 0, "ghosted"]],
])("%s", (place, expected) => expect(placed(place)).toEqual(expected));
it("moves no other stage, and finds room again and again", () => {
  expect(addStage(list, asked, "after:applied").filter((s) => s.id !== "asked")).toEqual(list);
  const twice = addStage(list, { ...asked, id: "asked-2" }, "after:preparing");
  expect(placed("after:preparing", twice)).toEqual(["open", 2.25, "preparing"]);
});
it("offers the places in the order of the stages", () => {
  expect(stagePlaces(list).map((p) => p.label)).toEqual(["Before Saved", "After Saved", "After Preparing", "After Applied", "After Screening", "After Online assessment", "After Interviewing", "After Final round", "After Offer", "After Negotiating", "Closed, with the job", "Closed, without the job"]);
});
```

  In `settings.test.tsx`: with the list Statuses, "Where it belongs" stands beside "New entry" and starts with "Choose a place". Add without a place saves nothing, keeps the label and says "Choose where this stage belongs."; with "After Preparing" it stores group `open` and rank 2.5. The other lists have no such box. A label and a place that could not be saved come back together. The hint under the table: "Rank puts the stages in order. A job at Applied or a later stage counts as applied to."

Also: ranks that are texts or equal; an after-stage that was deleted meanwhile, in the same write: nothing is saved, and the message says that the stage is gone; a list without open stages.

- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement. The rank is halfway to the next higher rank of an open or won stage, else one more. `first` is half the lowest open rank, or one less when that is not above 0. `won` takes the highest rank of a won stage, else one more than the highest open one. The place is worked out inside the updater, on the list as it stands at write time, like `slugId`. The tests that add a status without a place change on purpose: they choose one first.
- [ ] **Step 4:** Run `tests/domain/pickLists.test.ts`, `tests/features/settings.test.tsx`, `tests/features/unsentText.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(settings): ask where a new stage belongs`.

### Task 2: What an action changed, and taking it back

**Files:** Create `src/domain/json.ts`, `src/domain/changes.ts`, `tests/domain/changes.test.ts`. Modify `src/domain/status.ts` (`logOf`).

**Interfaces.** Consumes from Task 1: `listOf`, `made.ts`. Produces:

```ts
// json.ts
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
sameJson(a: unknown, b: unknown): boolean          // by content; the order of names does not count, the order of a list does; a missing name equals undefined
// status.ts
logOf(record: { activity?: unknown; createdAt?: unknown }): ActivityEntry[]      // from Task 1e: the log an action starts from: the list, or a text as one note, as appendActivity keeps it
// changes.ts
const STAGE_FIELDS = ["statusId", "maxStageRank", "appliedAt", "appliedDayUnknown", "closedAt", "closedReasonId"] as const
const STEP_FIELDS = ["nextAction", "nextActionDue", "nextActionWaiting"] as const
const FIELD_GROUPS = [STAGE_FIELDS, STEP_FIELDS] as const       // fields that change together or not at all; nobody lists them a second time
interface FieldChange {
  fields: Record<string, { from: Json | undefined; to: Json | undefined }>;
  activity?: { entry: ActivityEntry; dropped?: ActivityEntry[] };   // whole entries; dropped: what the limit of 200 pushed out, one or, after an import, more
}
changeOf<T extends object>(before: T, after: T, fields: (keyof T)[]): FieldChange   // only the named fields that differ; finds the entries itself
takeBack<T extends object>(current: T, change: FieldChange): { next: T; kept: string[] }
storeChange(change: FieldChange): Json             // undefined becomes { none: true }: storage has no undefined
readChange(raw: unknown): FieldChange | null       // the way back; null for what is no change
```

- [ ] **Step 1: Write the failing test**

```ts
const NOW = "2026-12-25T14:00:00.000Z", LATER = "2026-12-25T15:00:00.000Z";
const STAGE = STAGE_FIELDS, STEP = STEP_FIELDS;
const find = (id: string) => findStatus(settings, id) as StatusEntry;
const freeze = <T,>(value: T): T => { if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze); return value; };
const sable = freeze(app("Sable Media", "preparing", step("Tailor resume", "2026-12-17")));
const applied = freeze({ ...applyStatusChange(sable, find("applied"), NOW), appliedAt: "2026-12-25" });
const change = freeze(changeOf(sable, applied, [...STAGE]));

it("names only the fields that differ, and the entry that came", () => {
  expect(change).toEqual({ fields: { statusId: { from: "preparing", to: "applied" }, maxStageRank: { from: 2, to: 3 }, appliedAt: { from: undefined, to: "2026-12-25" } }, activity: { entry: { at: NOW, type: "status", from: "preparing", to: "applied" } } });
  expect([changeOf(sable, sable, [...STAGE]), changeOf(sable, { ...sable, tags: [...sable.tags] }, ["tags"])]).toEqual([{ fields: {} }, { fields: {} }]);
});
it("takes all of it back, and a field that was not there is gone again", () => {
  const { next, kept } = takeBack(applied, change);
  expect([next, kept, "appliedAt" in next]).toEqual([{ ...sable, updatedAt: NOW }, [], false]);
});
it("keeps what was written since", () => {
  const note = { at: LATER, type: "note" as const, text: "They called" };
  expect(takeBack({ ...applied, notes: "New", activity: [...applied.activity, note] }, change)).toEqual({ next: { ...sable, notes: "New", activity: [note], updatedAt: NOW }, kept: [] });
});
it("moves stage, dates and closing back together or not at all", () => {
  const moved = applyStatusChange(applied, find("screening"), LATER);
  expect(takeBack(moved, change)).toEqual({ next: moved, kept: ["statusId", "maxStageRank", "appliedAt"] });
  const dated = { ...applied, appliedAt: "2026-12-24" };
  expect(takeBack(dated, change)).toEqual({ next: dated, kept: ["statusId", "maxStageRank", "appliedAt"] });
  const closed = applyStatusChange({ ...sable, closedReasonId: "no-reply" }, find("rejected"), NOW), reopened = applyStatusChange(closed, find("preparing"), LATER);
  expect(takeBack(closed, changeOf(sable, closed, [...STAGE])).next).toEqual({ ...sable, updatedAt: NOW });
  expect(takeBack(reopened, changeOf(sable, closed, [...STAGE])).next).toEqual(reopened);
});
it("moves a step, its date and its waiting mark back together or not at all, apart from the stage", () => {
  const both = { ...applied, nextAction: "Wait for a reply", nextActionDue: "2027-01-08", nextActionWaiting: true }, all = changeOf(sable, both, [...STEP, ...STAGE]);
  expect(takeBack(both, all)).toEqual({ next: { ...sable, updatedAt: NOW }, kept: [] });
  expect(takeBack({ ...both, nextActionDue: "2027-01-15" }, all)).toEqual({ next: { ...sable, nextAction: "Wait for a reply", nextActionDue: "2027-01-15", nextActionWaiting: true, updatedAt: NOW }, kept: [...STEP] });
  expect(takeBack({ ...both, statusId: "screening" }, all)).toEqual({ next: { ...both, statusId: "screening", nextAction: "Tailor resume", nextActionDue: "2026-12-17", nextActionWaiting: undefined }, kept: ["statusId", "maxStageRank", "appliedAt"] });
});
it("moves every other field back on its own, and an entry that is no stage only when all fields went back", () => {
  const entry = { at: NOW, type: "note" as const, text: "Sent: Noor Haddad" };
  const sent = { ...sable, referrerContactId: "noor", team: "Data", activity: [entry] }, it = changeOf(sable, sent, ["referrerContactId", "team"]);
  expect(takeBack(sent, it)).toEqual({ next: sable, kept: [] });
  expect(takeBack({ ...sent, team: "Platform" }, it)).toEqual({ next: { ...sable, team: "Platform", activity: [entry] }, kept: ["team"] });
  expect(takeBack(sent, changeOf(sable, { ...sable, activity: [entry] }, []))).toEqual({ next: { ...sent, activity: [] }, kept: [] });
});
it("works on any record, by content and not by the order of names", () => {
  const before = { id: "noor", lastContactedAt: "2026-11-22", comp: { min: 1, max: 2 } }, after = { ...before, lastContactedAt: "2026-12-25", comp: { min: 3, max: 4 } };
  expect(takeBack({ ...after, comp: { max: 4, min: 3 } }, changeOf(before, after, ["lastContactedAt", "comp"]))).toEqual({ next: before, kept: [] });
  expect([sameJson({ a: 1, b: undefined }, { a: 1 }), sameJson([1, 2], [2, 1]), sameJson(null, undefined), sameJson([], {}), sameJson("3", 3)]).toEqual([true, false, false, false, false]);
});
it("brings back what the limit of 200 pushed out, each entry in its place", () => {
  const full = (length: number): Application => freeze({ ...sable, activity: Array.from({ length }, (_, n) => ({ at: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString(), type: "note" as const, text: `Note ${n}` })) });
  const to = (a: Application, id: string, at: string) => applyStatusChange(a, find(id), at);
  const long = full(205), cut = to(long, "applied", NOW);
  expect([cut.activity.length, takeBack(cut, changeOf(long, cut, [...STAGE])).next.activity]).toEqual([200, long.activity]);
  const start = full(200), one = to(start, "applied", NOW), two = appendActivity(one, { type: "note", text: "They called" }, LATER);
  const first = takeBack(two, changeOf(start, one, [...STAGE])).next;
  expect([first.activity.length, takeBack(first, changeOf(one, two, [])).next.activity]).toEqual([200, start.activity]);
});
it("puts back values of the wrong kind as they were", () => {
  const odd = freeze({ ...sable, maxStageRank: "3rd" as never, activity: undefined as never }), next = applyStatusChange(odd, find("applied"), NOW);
  expect(takeBack(next, changeOf(odd, next, [...STAGE])).next).toEqual({ ...odd, activity: [], updatedAt: NOW });
  expect(takeBack({ ...applied, activity: "Called" as never }, change).next).toEqual({ ...sable, activity: "Called", updatedAt: NOW });
});
it("names only the entry of the action on a record whose activity is a text, and the text stays as a note", () => {
  const old = freeze({ ...sable, activity: "Called" as never }), next = applyStatusChange(old, find("applied"), NOW), came = changeOf(old, next, [...STAGE]);
  expect(came.activity).toEqual({ entry: { at: NOW, type: "status", from: "preparing", to: "applied" } });
  expect(takeBack(next, came)).toEqual({ next: { ...sable, activity: [{ at: sable.createdAt, type: "note", text: "Called" }], updatedAt: NOW }, kept: [] });
});
it("names the fields that belong together", () => {
  expect(FIELD_GROUPS).toEqual([["statusId", "maxStageRank", "appliedAt", "appliedDayUnknown", "closedAt", "closedReasonId"], ["nextAction", "nextActionDue", "nextActionWaiting"]]);
});
it("survives storage, and is null for what is no change", () => {
  const stored = JSON.parse(JSON.stringify(storeChange(change)));
  expect([stored.fields.appliedAt, readChange(stored), takeBack(applied, readChange(stored) as FieldChange)]).toEqual([{ from: { none: true }, to: "2026-12-25" }, change, takeBack(applied, change)]);
  expect(Object.keys(readChange(stored)?.fields.appliedAt ?? {})).toEqual(["from", "to"]);
  for (const raw of [null, undefined, "x", [], {}, { fields: [] }, { fields: { team: { from: "a" } } }, { fields: {}, activity: {} }, { fields: {}, activity: { entry: { at: 5, type: "note" } } }, { fields: {}, activity: { entry: { at: NOW, type: "note" }, dropped: "x" } }]) expect(readChange(raw)).toBeNull();
});
```

- [ ] **Step 2:** Run `tests/domain/changes.test.ts`. Expected: FAIL, no module `changes`.
- [ ] **Step 3:** Implement. `appendActivity` and `changeOf` both start from `logOf`, so a text that is kept as a note is not taken for something the action added. A group of `FIELD_GROUPS` goes back when each of its fields that is in the change still holds `to`. `kept` names every field that stayed, in the order of `change.fields`. An entry is the same when `at`, `type`, `text`, `from` and `to` are; the last such one goes out. A status entry goes with the first group, any other when `kept` is empty. An action adds at most one entry; more than one is a mistake in the calling code, so `changeOf` throws. Dropped is what `capLog` of Task 1c took out, not always the front of the list. Each dropped entry goes before the first one that is not older. Where the activity is no list, `takeBack` leaves it as it is. `updatedAt` is the caller's.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Run all of `tests/domain`. Expected: PASS. Commit `feat(domain): remember what an action changed and take only that back`.

### Task 2b: A group goes back whole or not at all

**After Task 2.** Its two reviewers found the same gap. A change named only the fields that differ, so nobody saw a later write to another field of the group. After a rejection the person picks a reason, then presses Undo: the job was open again and still carried the reason for closing it. The rules stand in the shared parts file under "Change of one record"; they were brought up to date for this task.

**Files:** Modify `src/domain/changes.ts`, `tests/domain/changes.test.ts`.

**Produces:** `FieldChange.beside?: Record<string, Json | undefined>`. All names and other types stay.

- [ ] **Step 1: Failing tests.** They ran once against a throwaway version, which in 20,000 random sequences of one to five actions never mixed a group, and gave the first record when all was taken back in reverse order:

```ts
const all = [...STAGE_FIELDS, ...STEP_FIELDS] as (keyof Application)[];
const undone = (now: Application, from: Application, to: Application) => takeBack(now, readChange(JSON.parse(JSON.stringify(storeChange(changeOf(from, to, all)))))!);
describe("a group goes back whole or not at all", () => {
  const rejected = applyStatusChange(applied, find("rejected"), "2026-12-26T12:00:00.000Z");
  const reopened = applyStatusChange(rejected, find("applied"), "2026-12-27T12:00:00.000Z");
  const tailor = { ...sable, nextActionDue: "2026-12-28" }, send = { ...tailor, nextAction: "Send the portfolio" };
  it.each([
    ["a reason was picked after the rejection", { ...rejected, closedReasonId: "no-reply" }, applied, rejected, ["statusId", "closedAt"]],
    ["the applied date was typed after the move", { ...rejected, appliedAt: "2026-12-24" }, applied, rejected, ["statusId", "closedAt"]],
    ["the new step got a date", { ...send, nextActionDue: "2027-01-15" }, tailor, send, ["nextAction"]],
    ["the new step was marked as waiting", { ...send, nextActionWaiting: true as const }, tailor, send, ["nextAction"]],
    ["the job went on and came back", reopened, sable, applied, ["statusId", "maxStageRank", "appliedAt"]],
  ])("stays when %s", (_, now, from, to, kept) => {
    const back = undone(now, from, to);
    expect(back.next).toEqual(now);
    expect([...back.kept].sort()).toEqual([...kept].sort());
  });
  it("goes back when only the other group or a note changed since", () => {
    const now = appendActivity({ ...rejected, nextAction: "Ask why" }, { type: "note", text: "Called" }, "2026-12-26T13:00:00.000Z");
    const { next, kept } = undone(now, applied, rejected);
    expect([next.statusId, next.closedAt, next.nextAction, next.activity.map((e) => e.type), kept]).toEqual(["applied", undefined, "Ask why", ["status", "note"], []]);
  });
  it("takes a field that is back already as back", () => {
    const { next, kept } = undone({ ...applied, appliedAt: undefined }, sable, applied);
    expect([next.statusId, next.appliedAt, next.activity, kept]).toEqual(["preparing", undefined, [], []]);
  });
  it("leaves the log alone when the person moved the job back by hand", () => {
    const byHand = applyStatusChange(rejected, find("applied"), "2026-12-26T14:00:00.000Z");
    expect(undone(byHand, applied, rejected)).toEqual({ next: byHand, kept: [] });
  });
  it("puts back an empty text, 0, false and null as they were", () => {
    const from = { ...sable, team: "", maxStageRank: 0, nextActionWaiting: false, desire: null } as unknown as Application;
    const to = { ...from, team: "Data", maxStageRank: 3, nextActionWaiting: true, desire: 4 } as Application;
    const change = changeOf(from, to, [...all, "team", "desire"]);
    for (const c of [change, readChange(storeChange(change))!]) expect(takeBack(to, c).next).toStrictEqual(from);
  });
  it("turns a stored change down that would reach into the record itself", () => {
    expect(readChange(JSON.parse('{"fields":{"__proto__":{"from":{"evil":true},"to":{}}}}'))).toBeNull();
  });
});
```

Also a random test of that kind, small enough for half a second: status changes, the applied date, the reason, the step's text and date, and a note with another field, each change through `storeChange` and `readChange`. For a group that went back, each field holds what it held before the action; taking all back in reverse order gives the first record; and the status lines that are left still follow one another.

One older test changes: "names only the fields that differ, and the entry that came" gets `beside: { appliedDayUnknown: undefined, closedAt: undefined, closedReasonId: undefined }`.

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** `changeOf` fills `beside` for each group it touches, whichever fields the caller named. `takeBack` goes through the change group by group, a field outside the groups being one of its own: all back already, changed since, or to be written. Whether a job went on is read from the activity: a status line behind the action's own. Where the log does not hold the action's own line any more, one that is not older counts. A change without `beside` is judged by its fields alone. The comment at `logWithout` says what a full log can lose when actions are taken back out of order: one line that was taken back comes in again, and one old note stays away.
- [ ] **Step 4:** `tests/domain`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(domain): take a group of fields back whole or not at all`.

### Task 1f: Stages and days, last points

**After Task 2b.** From the reviews of Tasks 1e and 1d.

**Files:** Modify `src/domain/stage.ts`, `src/domain/appliedOn.ts`, `src/domain/pickLists.ts`, `src/features/settings/PickListEditor.tsx`, `src/features/applications/OverviewTab.tsx`, `src/features/applications/ActivityTab.tsx`, and their tests (`tests/domain/stage.test.ts`, `tests/domain/pickLists.test.ts`, `tests/features/settings.test.tsx`, `tests/features/unsentText.test.tsx`, `tests/features/applicationDetail.test.tsx`).

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| Saved to Applied on Dec 1, then two moves at "soon" to Preparing and back | `{ day: "2026-12-01", about: true }`; with the applied date typed, still exact |
| own stages "Take-home" (open) and "Not a fit" (lost), both stored with rank 10; a job goes Saved, Take-home on the 5th, Not a fit on the 20th, stored rank 10; then Take-home is deleted | about right, not null |
| the same job, with Take-home still there and no move to it | null, as today |
| a job at the deleted stage "phoned" whose only move is Saved to Applied on Dec 1 | `{ day: "2026-12-01", about: true }` (nothing noticed when this broke) |
| default list with Applied archived, a new stage after Preparing | rank 2.5, and "After Applied" is still offered (nothing noticed when this broke) |
| A 1, B 3, Applied 3, D 4; a new stage after B | rank 3, right behind B in the list, so that the board shows B, New, Applied, D |
| a stage whose label is missing or the number 5 | "After" with its id or "5"; Add works |
| Settings, a stage that a job or its activity names | in "Group", a lost one offers only lost, and an open or won one no lost, with the title "In use by existing records or their history. Add a new stage and archive this one." |
| Settings, an unused lost stage set to open | gets the rank after the last open stage; set to won, the highest won rank; an unused open or won one set to lost gets 0 |
| add "Coffee chat" after Applied, choose the place for the next stage while it saves, the save fails | the label is back in its box with its own place |
| 1,000 jobs of 200 entries, typing a label | `referencedPickIds` runs once for a state, not for each key |
| the box "Applied on" is empty, and an exact move counts; a day that is about right counts; the day is not known; never applied | below the box: "Counts as applied on Dec 3, from the activity."; "Applied around Dec 3, from the activity."; "Counts as applied. The day is not known."; nothing |
| an entry `{ when: "Monday", what: "Called Noor Haddad" }`; `{}`, `{ type: "note" }` | the first shows what it holds; the two others show no line |

- [ ] **Step 2:** FAIL, except for the two rows that say so.
- [ ] **Step 3: Implement.** `highestRank` lets the stored rank count when the job or its activity names a stage that is gone. In `sending`, a status line that names a stage and has no readable time makes every day read from the others unsure. One function in `pickLists.ts` gives the rank for a group and a place, and both adding and changing the group use it. A place that is chosen without a label is kept by the editor and is no draft, so a label that could not be saved finds its box empty. The day below "Applied on" goes through `formatDay` or `dayLabel`, whichever the page uses for such a day, with the year when it is another one.
- [ ] **Step 4:** The changed test files, `tests/domain`, `npm run typecheck`, and the whole suite once. Expected: PASS.
- [ ] **Step 5: Commit** `fix(domain): be exact about a day of applying only where every move can be read` and `fix(settings): keep a stage that jobs name on its side of lost`.

### Task 3: Whether a list has arrived

Added on 2026-12-25: the dashboard and the new jobs list both need it, and each would otherwise build it in its own branch.

Offline or on a slow connection the first answer for a list comes from the browser's own copy, and for a list that this browser never held it is empty. Nothing may take that for "there are none". The tracker itself opens as fast as today and stays writable: many trackers have no prep items or answers at all, so an empty list from the copy is normal. So nothing waits, no timer starts and nothing becomes read-only. The store only says what it knows.

**Files:** Modify `src/store/store.ts:4-23`, `src/store/sync.ts:206-222`, `tests/store/sync.test.ts` (add at the end), and every test that builds a whole `StoreState` by hand.

**Interfaces, produced**, in `store.ts`:

```ts
StoreState.fromServer: Record<CollectionName, boolean>       // the storage itself has answered for this list since the page was opened
StoreState.fromCopy: Record<CollectionName, boolean>         // the browser's own copy held records of it as the page was opened
arrived(state: StoreState, name: CollectionName): boolean    // one of the two
```

- [ ] **Step 1: Write the failing tests**

```ts
describe("a list that has not arrived", () => {
  /** A storage where the test answers for one collection. Its first answer comes from the cache. */
  async function slow(name: CollectionName, seed: Record<string, object> = {}, cached: object[] = []) {
    const real = createFakeDb(), store = createStore(), timers = new Set<() => void>();
    for (const [path, body] of Object.entries({ "settings/main": defaultSettings("America/Toronto", NOW), "profile/main": { name: "Ada" }, ...seed })) await real.doc(path).set(body as Record<string, unknown>);
    const answer = (fromCache: boolean, list: object[] = []) => ({ docs: list.map((body) => ({ id: (body as { id: string }).id, data: () => body })), metadata: { fromCache, hasPendingWrites: false } });
    let next!: (snap: object) => void, fail!: (e: object) => void;
    const held = { ...real.collection(name), onSnapshot: (n: typeof next, f: typeof fail) => { next = n; fail = f; n(answer(true, cached)); return () => {}; } };
    const db = { ...real, collection: (n: string) => (n === name ? held : real.collection(n)) } as unknown as FakeDb;
    startSync(db, store, { homeTz: "America/Toronto", now: () => NOW, timer: (fn) => { timers.add(fn); return () => { timers.delete(fn); }; } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { db, store, state: () => { const s = store.getState(); return [s.ready, s.readOnly, COLLECTIONS.filter((c) => !arrived(s, c))]; },
      tell: (fromCache: boolean, ...list: object[]) => next(answer(fromCache, list)), refuse: () => fail({ code: "permission_denied", message: "" }), runOut: () => { [...timers].forEach((fn) => fn()); } };
  }
  it("holds nothing back, makes nothing read-only however long it takes, and arrives with the first real answer", async () => {
    const { state, tell, runOut } = await slow("interviews");
    expect(state()).toEqual([true, false, ["interviews"]]);
    runOut(); expect(state()).toEqual([true, false, ["interviews"]]);
    tell(false); expect(state()).toEqual([true, false, []]);
    tell(true); expect(state()).toEqual([true, false, []]);
  });
  it("counts as arrived when the cache has records of it", async () => {
    const { store, tell } = await slow("companies", {}, [{ id: "co_1", name: "Fernway" }]);
    expect([arrived(store.getState(), "companies"), store.getState().fromServer.companies]).toEqual([true, false]);
    tell(false); expect([arrived(store.getState(), "companies"), store.getState().companies]).toEqual([true, {}]);
  });
  it("does not take a job that was added here for the whole list", async () => {
    const { db, store, state, tell } = await slow("applications");
    const made = await new Repository(db, store).createApplication({ companyId: "co_1", title: "Data Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved" });
    expect([Object.keys(store.getState().applications), state()]).toEqual([[made.id], [true, false, ["applications"]]]);
    tell(true, made); expect(state()).toEqual([true, false, ["applications"]]);
    tell(false, made); expect(state()).toEqual([true, false, []]);
  });
  it("leaves a tracker writable whose prep list is empty in the cache", async () => {
    const { db, store, state, runOut } = await slow("prep", { "applications/app_1": { id: "app_1", title: "Data Engineer" } });
    runOut();
    const made = await new Repository(db, store).createCompany({ name: "Fernway" });
    expect([state(), store.getState().applications.app_1.title, store.getState().companies[made.id].name]).toEqual([[true, false, ["prep"]], "Data Engineer", "Fernway"]);
  });
  it("stays away after its subscription failed, and the others do not", async () => {
    const { state, refuse } = await slow("contacts");
    refuse(); refuse();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state()).toEqual([true, true, ["contacts"]]);
  });
});
```

- [ ] **Step 2:** Run `tests/store/sync.test.ts`. Expected: FAIL, no `arrived`.
- [ ] **Step 3:** Implement. All of `fromServer` and `fromCopy` start as false in `emptyState()`. Each snapshot of a collection sets at most one entry, in the same `setState` as the records: `fromServer` when it is not `metadata.fromCache`, `fromCopy` when it is, has records, and comes before the tracker is `ready`. Until then nobody can add a record here, and afterwards the cache shows the page's own new records as well. Nothing sets an entry back: a later gap in the connection does not make a known list unknown. `markReady`, `armDefinitive` and `fail()` stay as they are. A list that still arrives after `fail()` counts from then on.
- [ ] **Step 4:** Run `tests/store` and `tests/app`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(store): say whether a list has arrived from the storage`.

### Task 4: Words for a day and a time

Five plans need these, and each was going to build them. They have no owner but this.

**Files:** Modify `src/domain/dates.ts`, `tests/domain/dates.test.ts`.

**Produces** (`at` in UTC):

```ts
dayWords(at: string, homeTz: string, now: DateTime): string      // "today", "yesterday", "tomorrow", else "Wed, Dec 23"
timeOf(at: string, homeTz: string): string                       // "08:13"
atWords(at: string, homeTz: string, now: DateTime): string       // "today at 08:13"
shortDay(day: ISODate, today: ISODate): string                   // dayLabel without the weekday: "Dec 25", "Jan 5, 2026" from 300 days away
```

- [ ] **Step 1: Failing test,** with `at`, `now` and `TZ` of `tests/domain/made.ts` (Fri, Dec 25, 09:00 in Toronto):

```ts
const utc = (local: string) => at(local).toUTC().toISO()!;
it.each([
  ["2026-12-25T00:00", "today at 00:00"], ["2026-12-24T23:59", "yesterday at 23:59"], ["2026-12-26T08:13", "tomorrow at 08:13"],
  ["2026-12-23T08:13", "Wed, Dec 23 at 08:13"], ["2026-12-27T08:13", "Sun, Dec 27 at 08:13"], ["2025-12-25T08:13", "Thu, Dec 25, 2025 at 08:13"],
])("%s is %s", (local, words) => {
  expect(atWords(utc(local), TZ, now)).toBe(words);
  expect(`${dayWords(utc(local), TZ, now)} at ${timeOf(utc(local), TZ)}`).toBe(words);
});
it("goes by the day at home, not in UTC", () => {
  expect(atWords("2026-12-26T03:00:00.000Z", "America/Toronto", now)).toBe("today at 22:00");
  expect(atWords("2026-12-26T03:00:00.000Z", "Asia/Seoul", now)).toBe("tomorrow at 12:00");      // there it is still Friday, 23:00
});
it("uses the browser's zone for one that does not exist, and shows what cannot be read as it is stored", () => {
  expect(atWords(utc("2026-12-25T08:13"), "KST", now)).toBe(atWords(utc("2026-12-25T08:13"), browserTimeZone(), now));
  for (const raw of ["soon", "", "2026-12", 5, null]) expect(() => atWords(raw as string, TZ, now)).not.toThrow();
  expect([atWords("soon", TZ, now), dayWords("soon", TZ, now), timeOf("soon", TZ)]).toEqual(["soon", "soon", ""]);
});
it("writes a day short", () => {
  expect(["2026-12-01", "2026-01-05", "2027-12-20", "soon"].map((day) => shortDay(day, "2026-12-25"))).toEqual(["Dec 1", "Jan 5, 2026", "Dec 20, 2027", "soon"]);
});
```

- [ ] **Step 2:** FAIL. **Step 3: Implement** beside `dayLabel`, with its `YEAR_FROM_DAYS`. A day counts by the calendar at home, so a change of the clocks makes no difference. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(domain): say a day and a time in words`.

### Task 5: A question with its own words

**Files:** Modify `src/ui/Confirm.tsx`, its tests (find them: `tests/ui/`).

**Produces:** `ConfirmRequest` gains `cancelLabel?: string` and `also?: { label: string; onPress(): void | Promise<unknown> }`.

- [ ] **Step 1: Failing tests:** without the two, the box is as today, word for word. With `cancelLabel: "Keep it"` that button says so, has the focus, and answers false like Escape and a click beside the box. `also` stands between the two others, calls `onPress` on each press and leaves the question open with its typed words, the focus stays on it, and Enter on it does not confirm. While its promise runs the button is off, so that a double press does not save two files. If it throws or rejects, the question stays open, the button is on again, and no error is left uncaught (the caller shows its own). A second question asked while one is open resolves the first with false: today it would hang for ever.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** PASS, also `tests/ui`.
- [ ] **Step 5: Commit** `feat(ui): let a question name its own answers and offer one more step`.

### Task 6: Last points of the record rules

**After Task 5.** From the reviews of Tasks 1f, 2b and 4. All of it is in `src/domain`.

**Files:** Modify `src/domain/changes.ts`, `src/domain/appliedOn.ts`, `src/domain/dates.ts`, `src/domain/kanban.ts`, `src/domain/funnel.ts`, `src/domain/pickLists.ts`, and their tests.

**Interfaces**

```ts
// changes.ts, FieldChange["activity"] gains
later?: number;      // how many changes of stage stood behind the entry right after the action. Missing: none
// dates.ts
export function byWords(at: string, homeTz: string, now: DateTime): string;    // what is planned: "tomorrow by 09:00"
```

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| Applied on Dec 20, Screening on Dec 22, both by hand; on Dec 25 an action sets Rejected with an entry dated Dec 21, and the list is put in order; Undo at once | the job is at Screening again, the log is as it was, `kept` is empty |
| the same, and a later move is added before Undo | the stage stays and is named in `kept` |
| the first row, passed through `storeChange` and `readChange` | the same; a `later` that is no number makes `readChange` answer null |
| a later move whose time is earlier than that of the action (a clock that is behind) | the stage stays |
| `changeOf(applied, rejected, ["statusId"])` | names every field of the group that the action changed, as with `STAGE_FIELDS`; `beside` holds only what it did not change; the same for `["nextAction"]` and `STEP_FIELDS` |
| an action that changes no field of the stage and adds only a status line; Undo | the line goes, unless a later move stands behind it |
| a note equal to the one an action added stands in the log already; Undo twice | the second call changes nothing |
| tags and a deadline that somebody put back by hand, read from storage | not named in `kept` |
| Saved to Rejected on Dec 5, then Rejected to Applied and Applied to Rejected, both at "soon"; the job is at Rejected | the day of the first move, about right, not null |
| the same three moves, the last two at "2026-12" | the same |
| Saved to Preparing on Dec 1, Preparing to Rejected at "soon", stored rank below Applied | null, as today |
| `atWords(dayAsInstant("2026-12-25"), zone, now)` in Toronto, Seoul, Auckland and Kiritimati | the words of `dayWords`, without a time |
| `byWords` of 2026-12-26T12:00:00.000Z, now Dec 25 | Seoul: "tomorrow by 21:00"; Toronto: "tomorrow by 07:00"; a bare date is its day alone; what cannot be read shows as it is stored |
| "2026-12-25t12:30:00z" | read like the same time with capital letters |
| stages with the ranks 1, "soon", "2" and none | the board and the funnel show them in the order of `stagePlaces` |
| a stage of another name after the second of the ranks "1", "2", "2" | stands between the two of rank 2 (nothing noticed when this broke) |
| the stage with the id `applied` stored as lost with rank 0 and set to open | the rank after the last open stage; with a rank above 0 it keeps it, as today |

- [ ] **Step 2:** FAIL, except for the rows that say so.
- [ ] **Step 3: Implement.**
  - `changeOf` widens the fields it is given to their whole groups, and notes `later` only when it is not 0. `wentOn` counts the changes of stage behind the entry and asks for more than `later`; where the log does not hold the entry any more, it counts those that are not older, against the same number.
  - `takeBack` takes a status line out when it put the stage back, or when the change names no field of the stage and the job did not go on; any other entry when it put a field back or when the change names none. The comment says that a change is taken back once.
  - In `sending`, a move that names a stage and has no readable time leaves a gap for a job whose stage is lost or gone, so the stages it names and the stored rank decide. An open or won stage still speaks for itself.
  - `atWords` is for what happened. Noon in UTC to the millisecond is a day without a time there, as in `dayOf`. `byWords` is for what is planned and always names the time. The two share their code. The comment of `dayWords` says that a time without a zone is read in UTC, where `dayOf` reads it at home.
  - Whoever sorts stages by rank reads it with `rankOf`.
- [ ] **Step 4:** `tests/domain`, `npm run typecheck`, and every test outside it that uses the changed functions. Expected: PASS.
- [ ] **Step 5: Commit** `fix(domain): take an action back also where its line stands between others` and `fix(domain): never call a job unsent because its moves cannot be read`.

### Task 7: Last points of the page

**After Task 6.** From the reviews of Tasks 1f, 3 and 5.

**Files:** Modify `src/store/store.ts`, `src/store/sync.ts`, `src/features/settings/PickListEditor.tsx`, `src/features/applications/OverviewTab.tsx`, `src/ui/Confirm.tsx`, `src/styles/app.css`, and their tests.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| a list whose records are known; its subscription ends and begins again with an empty answer from the cache | the records stay until the storage answers; an empty answer from the storage empties the list |
| one list fails before the cached records of the others come | those others count as arrived; a list that never answered does not |
| ten more answers for a list that is known | `fromServer` and `fromCopy` are the same objects as before |
| Settings, before the storage itself has answered for every list | no entry can be deleted, and "Group" offers no change across lost; the title says "Not all records have arrived yet." |
| Settings, an unused stage; before the write runs, another window moves a job to it | setting it to lost, or deleting it, saves nothing and says `"Ghosted" was not changed: a job is at this stage now.` For the entries of other lists: `"Referral" was not deleted: a record uses it now.` |
| a job added with the status Applied, without a date and without a move | below the box "Applied on": "Applied around Dec 25, the day this job was added." |
| a day that a move gives | ends in ", from the activity.", as today, also when the job was added on that day |
| a failed save in the box "Applied on" of a job with a move to Applied | "Not saved yet." wins over that line |
| a question with `typed` and an extra step that takes time and then succeeds, or fails | the typed word and the focus stay; the question is still open |
| an extra step that throws before it returns a promise | one `console.warn`; the question stays open; nothing is uncaught |
| three long labels at a width of 320 px | all three buttons stand inside the box, one below the other where they do not fit (look at it in a browser; a rule in the style sheet has no test here) |

- [ ] **Step 2:** FAIL. **Step 3: Implement.**
  - The comment of `arrived` says what it is for and what not: it answers "may I say that there is nothing here". A copy can be old or a part, so whoever counts, looks for a twin or removes something asks `state.fromServer[name]`.
  - Cached records count as the browser's own copy until every list has answered or failed, because nobody can write before that.
  - The checks of Settings run inside the write, on the records as they are then.
  - The comment of `also` says that both answers stay on while the step runs, so what is to be saved is taken at the press and not after a wait, and that the caller's error is one short line.
- [ ] **Step 4:** the changed test files, `tests/app`, `tests/ui`, `npm run typecheck`, `npm run build`, and the whole suite once in two halves. Expected: PASS.
- [ ] **Step 5: Commit** `fix(store): keep known records until the storage itself says they are gone` and `fix(settings): look again whether a stage is in use as it is written`.

### Task 8: What the reviews of Tasks 6 and 7 left

**After Task 7, the last one.** Four other branches build on this one right after it.

**Files:** Modify `src/domain/changes.ts`, `src/domain/appliedOn.ts`, `src/domain/pickLists.ts`, `src/domain/funnel.ts`, `src/store/sync.ts`, `src/features/applications/ApplicationsPage.tsx`, `src/features/settings/PickListEditor.tsx` (its comment only), `src/ui/Confirm.tsx`, `src/styles/app.css`, and their tests.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| an import moves a job from Saved to Screening with a line at noon in UTC of today; by hand, earlier than that noon, it goes to Rejected and back to Screening; the activity is then sorted by time | Undo of the import keeps the stage: `kept` names the fields that differ, before and after the sorting |
| an import moves it to Applied at noon in UTC of today; by hand, before that noon, it is rejected; a mail adds a note and sorts the activity | Undo of the rejection puts the stage back |
| a mail adds a status line of last week without a change of stage, between the lines or before them | Undo of a later action works as before |
| after an action one more move that leaves the stage as it was, on a device whose clock is five minutes behind | Undo keeps the stage |
| a line behind the action's own was taken back before; the same line stands in the activity several times | the right line goes, and `later` counts the same way when it is noted and when it is asked |
| `changeOf(saved, applied with the team "Data", ["team"])`, where the action wrote a status line | the change holds the stage's fields too; stored, read and taken back, the job is at Saved, without the line |
| a call that puts nothing back: only a status line, and the job went on; or every field was put back by hand | `next` is `current` itself (`toBe`) and `kept` is empty |
| closed jobs with a move whose time cannot be read: Applied, back to Saved (unreadable), Rejected | never applied to |
| the same, where that move comes from a lost stage, from one that is gone, or names only the stage it led to | applied to, when a stage of Applied or later is named or the stored rank says so |
| all ways of up to four stages with any of the moves unreadable | no job that was sent when it was closed counts as never applied to |
| Applied, moved from the lost stages without a rank to the open ones | it stands before the first open stage that comes after Applied in the default list, and jobs at Screening and Offer without an applied date count as applied to; without such a stage it is the last one, as before |
| stages with the ranks 1, "soon", "2", none, 10 | the column "Status" sorts the jobs as the board does, and `funnel()` counts a stage without a rank, or with "soon", as rank 0 |
| a record saved while the connection has a gap; one more answer still shows it unconfirmed; the next one leaves it out | it stays on the page |
| a question whose extra step throws before it returns a promise | one `console.warn`, as before, and one line in the box with `role="alert"`: "That did not work. Try again." It goes when the step is pressed again |
| Settings: an entry that another window deleted is deleted once more; an entry without a label that is in use | no message; the message names its id |

  And a property from a fixed seed: 5,000 histories of one job, up to eight actions by hand, by an import and by a mail, the activity sorted by time after some of them, one taken back at a random moment. No stage that a later action wrote is lost, and Undo straight after an action always works.

- [ ] **Step 2:** FAIL. **Step 3: Implement.**
  - `later` counts the status lines whose time is at least that of the action's own line less 26 hours, without that line. When the activity does not hold that line any more, the count is the same without leaving one out. The place in the list no longer counts for this. The comment gives the reason: a day without a time stands at noon in UTC, up to 26 hours after it began, and an import sorts the activity.
  - The rule for a move that nobody can put in order asks where that move came from: a stage that is lost or gone, or none named.
  - `sync.ts`: an entry of `unconfirmed` remembers that the repository has saved its record, and later answers that still show it as unconfirmed keep that mark.
  - `.modal` is at most as high as the window less 16 px and scrolls inside (look at it in a browser at 568x320 with three long labels, a typed word and a message of 200 characters: the title and all buttons can be reached).
  - The comment of `mustBeFree` says what it cannot see: a record that another window has saved and that has not reached this one, and a change that still waits in this window. The deletion in the new jobs list closes that with `readAllNow`.
- [ ] **Step 4:** the changed test files, `tests/domain`, `tests/store`, `npm run typecheck`, `npm run build`, and the whole suite once in two halves, one after the other. Expected: PASS.
- [ ] **Step 5: Commit** `fix(domain): tell by its time whether a job went on after an action`, `fix(domain): count a job as sent only where its moves leave that open` and `fix(ui): keep a question inside the window and say when its extra step broke`; the rest goes with the one it fits best, or by itself.

### Task 9: A stage comes back to where it stood

**After the check of the whole branch, the last one.** A stage that is set to lost gets rank 0, and on its way back only Applied is looked up again. All others land behind Negotiating, so a job at "Saved" then counts as applied to. The list of the stages itself still holds their order.

**Files:** Modify `src/domain/pickLists.ts`, `src/features/companies/CompaniesPage.tsx`, `src/features/companies/CompanyEditor.tsx`, `tests/domain/pickLists.test.ts`, `tests/features/settings.test.tsx`, `tests/features/companies.test.tsx`.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| the default list; each open stage in turn: open, lost, open; open, won, open; open, lost, won, open; open, won, lost, open | the order of the open stages is as before, and `reachedApplied` says for a job at every stage what it said before |
| the same with "Referral asked" added after Preparing, "First call" added after Applied and "Found" added before Saved, for each of the three | the same |
| the same after the default stages got other ranks in another order by hand (Online assessment before Screening), open, won, open | the rank is the one it had |
| "Rejected" and an own stage added as lost, set to open | behind the last open stage, as today |
| Applied stored as lost with rank 0 and set to open; Applied stored as lost with a rank | before Screening; keeps its rank, as today |
| two neighbours set to lost one after the other, then back in either order | stand as before |
| the group box in the page, "Saved" to lost and back | "Saved" stands first, and a job at "Saved" is not counted as applied to |
| `referencedPickIds` and a reset with a company without `sponsorship`, and a profile with `null` in `salaryExpectations` and `workAuth` | nothing throws; the reset works |
| the page "Companies" and an open company, where that company has no `sponsorship` | both show it, with unknown policies; setting one writes only that one |

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** A stage that comes to the open ones from the lost ones, or from the won ones with a rank above every open one, goes before the first open stage that follows it, else behind the last. For a default stage "follows" goes by the default list, for one of the person's own by the list it stands in. Applied from the lost ones keeps a rank of its own, as today. Every other move keeps what it does now.
- [ ] **Step 4:** `tests/domain`, `tests/features/settings.test.tsx`, `tests/features/companies.test.tsx`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(settings): put a stage that comes back to open where it stood` and `fix(companies): show a company without a sponsorship field`.

### Task 9b: A stage keeps its rank

**After Task 9, in the place of its Step 3.** Task 9 works out where a stage stood from its rank, the list and the default order. Each of them is wrong for some trackers: the published version puts every new stage at the end of the list with the highest open rank + 1, and people type ranks. All of this is only needed because a stage that goes to the lost ones gets rank 0. That was right as long as lost stages counted in how far a job got. They no longer do: `isSent`, `rankReached` and the funnel leave them out. So the rank stays, as in the published version, and nothing has to be worked out.

**Files:** Modify `src/domain/pickLists.ts`, `src/features/companies/CompanyEditor.tsx`, `tests/domain/pickLists.test.ts`, `tests/features/settings.test.tsx`, `tests/features/companies.test.tsx`.

- [ ] **Step 1: Failing tests.** The rows of Task 9 stay but for those that name a rank or a place that this rule changes. New:

| What | Expected |
|---|---|
| an unused stage through any row of moves between open, won and lost, up to six, back in its first group | it is the same entry as at the start, and so is every other one |
| the same with one and two stages of one's own as the published version adds them: at the end of the list, open, rank 10 and 11 | the same; and `reachedApplied` says for a job at every stage what it said before |
| the same with an own stage at the end of the list with the typed rank 2.5, and with one of rank 10 pushed up below Preparing by the arrows | the same |
| a stage of rank 10 in use, open to won | open is offered again, and gives its rank back |
| two neighbours, one won and one lost, back in either order | stand as before |
| Applied typed 11.5, to won and back | 11.5, and no job changes its answer |
| Rejected and an own stage added as lost, both of rank 0, set to open; to won; to won and then to open | behind the last open stage; the rank of the last won one; behind the last open one |
| Applied, or another default open stage, stored as lost with rank 0, set to open | its rank of the default list |
| an open stage with the typed rank 0 or a negative one, to lost and back | it stands where it stood. Among the lost ones 0 means "no rank", so a 0 becomes a rank at the same place on the way there |
| 400 made-up jobs at used stages, any move of an unused stage | no answer of `appliedOn`, `reachedApplied` or `highestRank` changes |
| a company with CA {no, note} and US {yes}, then Korea is set to yes | all three stand there |
| an open company without `sources` | the page shows it, and adding a source works |

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** `moveToGroup` changes the group and nothing else. Only a stage without a rank (0 among the lost ones) gets one when it leaves them. `orderFor`, `openPlace`, `hasPlace` and `openRank` go, with every comment on them. `rankAt` and `addStage` stay for new stages. `groupsInUse` stays as it is. Look through the comments in `src/domain` and the hint in Settings for the words that a lost stage has rank 0.
- [ ] **Step 4:** `tests/domain`, `tests/features/settings.test.tsx`, `tests/features/companies.test.tsx`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(settings): let a stage keep its rank in every group` and `fix(companies): keep every policy, and show a company without sources`.

### Task 9c: A new stage keeps clear of the lost ones, and odd company records

**After the merge of master, the last one.** Since Task 9b a lost stage keeps its rank. A new stage that is put into its gap gets the middle of that gap, and in the default list that is exactly the rank of the lost one. Once that one is open again, both have the same rank, and the funnel counts jobs at stages they never reached.

**Files:** Modify `src/domain/pickLists.ts`, `src/domain/status.ts` (or the file where `textOf` stands, if that avoids a circle), `src/features/settings/PickListEditor.tsx`, `src/features/companies/CompanyEditor.tsx`, the files that use `TagInput`, `tests/domain/pickLists.test.ts`, `tests/features/settings.test.tsx`, `tests/features/companies.test.tsx` and the tests beside those files.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| each default open stage in turn is set to lost, a stage is added after the one before it (for Saved: with the place "first"), and the first one comes back | all ranks differ; the new stage stands right behind the one it was put after, and for "first" right before the one it was put before; the one that came back stands on the other side of it |
| the same by way of the page: Screening to lost, "Phone call" after Applied, Screening back, three jobs at Phone call | the dashboard says 3 reached for Phone call and 0 for Screening |
| Applied (not in use) is lost, "Referral asked" is added after Preparing, Applied comes back | a job at "Referral asked" does not count as applied to |
| a lost stage of rank 0 | is left out of this, as today: 0 is no rank there |
| the older row "takes the highest of several won stages, and no lost one for a next stage" | says the opposite of this task for a lost stage with a rank, and changes |
| a won stage of rank 0 stands before two open ones of rank 0 in the list, the first of these goes to lost and back | the order of the two stays |
| `moveToGroup` with a list that is missing, null or a text | an empty list |
| a company, an application, an asset, an answer and a prep item whose list of tags (or cities, tech stack) is missing, a text, or holds a number, an object, null and "" | the page shows it: a text as one entry, a number and an object as their text, null and "" not at all. Opening writes nothing. Adding a tag keeps what was shown, removing one removes only that one |
| a company with `sources: ["https://example.com/a", null, { url: 5 }]` | the first shows as its address, and removing it removes only that one |
| a company with `sponsorship: "yes"`, or `{ CA: "yes" }`, then a policy or a note is set | only policies that are rows are kept beside the new one, no single letters |

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** `rankAt` also looks at the lost stages that have a rank other than 0 when it searches the next higher rank, and for the place "first" the next lower one. `besideZero` compares only with stages of the same group and with Applied, and loses the filter that does nothing. One function `tagsOf(value: unknown): string[]` reads a stored list of short texts; every use of `TagInput` reads and writes by it. The hint in Settings becomes "Rank puts the open and the won stages in order. Lost ones stand as this list has them. A job at Applied or a later stage counts as applied to."
- [ ] **Step 4:** the tests of the changed files, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(settings): give a new stage no rank that a lost one holds` and `fix(ui): show and keep odd entries in lists of short texts`.

### Task 9d: No new stage gets the rank 0

**After Task 9c,** whose review found that the middle between two ranks can be exactly 0. Among closed jobs 0 means "never got anywhere", so the funnel counts every rejected job at such a stage.

**Files:** Modify `src/domain/pickLists.ts` (`rankBetween`, `rankAt`), `tests/domain/pickLists.test.ts`, `tests/app/oddTags.test.tsx`, `tests/features/companies.test.tsx`.

- [ ] **Step 1: Failing tests**, with `addStage`, `moveToGroup` and `stageCounts` or `funnel` as the tests beside them use them:
  - An own stage Found with the rank 0 before Saved goes to the lost ones, "Spotted" is added before Saved, Found comes back: Spotted has 0.5, and three rejected jobs that never got anywhere do not count at it.
  - "After Found" with Found at -1 and nothing above it gives 1, and with 1 above it 0.5.
  - The place "won" in a list whose won stages are all lost or gone takes the highest rank among the open and the lost ones, plus 1: with the default list, Accepted and Negotiating lost, a new "Signed" gets 11 (Accepted has 10), and with Accepted deleted 10. Negotiating comes back below it.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** `rankBetween` never gives 0: what would be 0 becomes half of the higher rank, or 1 when there is none. The place "won" without a won stage looks at the lost ones with a rank too. Nothing else changes: that "Before Screening" counts as applied to while Applied itself is lost, three stages typed as 0, and a stage without a known group stay as they are (known limits).
- [ ] **Step 4:** PASS, with every older row.
- [ ] **Step 5: Four tests that are missing,** each seen failing against a break made for it: two tags, two cities and two patterns typed right after each other, before the first is stored, are both kept (a writer that builds on the record as shown loses one); a source with spaces around it is stored without them; a source whose address is a number shows and can be removed; one of the two zeros in the row for two stages of rank 0 is stored as "0".
- [ ] **Step 6:** `npm run typecheck`. Commit `fix(settings): give no new stage the rank that means none`.

### Task 9e: A job that got nowhere counts at no stage

**After Task 9d,** whose review found that the funnel counts a rejected job at every stage whose rank is 0 or below, and not only at 0. The cause: `highestRank` answers 0 for a job that never got anywhere, and 0 is a rank that a stage can have. Task 9d keeps new stages away from 0; this one takes the double meaning away.

**Files:** Modify `src/domain/stage.ts` (`highestRank`), `src/domain/appliedOn.ts` (the guard for 0), the comment at `rankBetween` in `src/domain/pickLists.ts`, `tests/domain/stage.test.ts`, `tests/domain/pickLists.test.ts`, `tests/domain/funnel.test.ts` (or where `funnel` and `screenRate` are tested).

**Interfaces:** `highestRank(app, rules): number` keeps its name. It gives the highest rank among the open and won stages that the job is at or was at, and `maxStageRank`. A stored 0 says nothing: it is what a new record and a lost stage write. Where nothing is left, the answer is `-Infinity`, which is below every rank. Nothing stores or shows the number.

- [ ] **Step 1: Failing tests.**
  - `highestRank`: -Infinity for a closed job without a log, for one whose stored rank is 0, missing or no number, and for one whose stored rank comes from a lost stage. 0 for a job at an open stage of rank 0, and -2 for one at a stage of rank -2 whose stored rank is 0.
  - `funnel` with the ranks -3, -1, 0 and 1 typed for four open stages, one job at each and three rejected ones that never got anywhere: 4, 3, 2 and 1 reached. A rejected job whose log names the stage of rank -1 counts at the first two.
  - The case of the review: Found typed 0 and lost, "Spotted" before Saved, "Noticed" before Spotted, three rejected jobs: nobody reached any of them.
  - `screenRate` with Screening typed as 0: a rejected job without a log does not count.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. In `appliedOn.ts` the guard `highest > 0 &&` goes, if every test and a comparison over random records agree that it changes nothing for ranks above 0; the comment beside it says what the value now means. `rankReached` in `status.ts` and what is stored stay as they are. The comment at `rankBetween` gives the reason that is left: among the lost stages 0 means that a stage has no rank.
- [ ] **Step 4: Expectations that change on purpose,** because they held the fault: in `pickLists.test.ts`, "as many jobs as before got that far" expects 2 of the 3 jobs and not 3, and "a stage added in its place meanwhile" expects 0 at Found and not 3 (its name loses "at which every rejected job would count"). In `stage.test.ts`, 0 becomes -Infinity in the three rows for a job that got nowhere. No other expectation changes.
- [ ] **Step 5:** All of `tests/domain`, `tests/features` and `tests/app` pass, and `npm run typecheck`. Commit `fix(domain): count a job that got nowhere at no stage`.

### Task 9f: A typed applied date counts as applying everywhere

**After Task 9e.** The new counts by stage showed that two rules disagree. A person who enters an old application often does it in this order: Add job, status Rejected, then "Applied on". `progressOf` and `appliedOn` call that job applied to, `highestRank` does not, because no stage and no stored rank says so. So Analytics and the dashboard leave it out of "applied", and every share of those that applied comes out too high.

**Files:** Modify `src/domain/stage.ts` (`highestRank`, `progressOf` if both can ask one small function), `src/domain/dates.ts` (`formatForHome`, `toLocalInputValue`), `src/domain/agenda.ts` (`overdue`), `tests/domain/stage.test.ts`, `tests/domain/funnel.test.ts`, `tests/domain/dates.test.ts`, `tests/domain/agenda.test.ts`.

**Interfaces:** all names and types stay. `highestRank` also counts the rank that Applied has now, when the job has an applied date that can be read and Applied is an open or won stage. Without the Applied stage, or while it is a lost one, the date says nothing about ranks.

- [ ] **Step 1: Failing tests for the date.**
  - Saved, then Rejected, then an applied date: `highestRank` is 3. With "12/20/2026", an empty text or a number as the date it stays `-Infinity`.
  - Still at Saved with an applied date: 3, as `progressOf` says "applied". At Screening with one: 4. After Applied got the rank 7 in Settings: 7.
  - Applied set to lost, or deleted: the date changes nothing. Applied archived: it counts.
  - `appliedDayUnknown` alone changes nothing.
  - `funnel` with 10 jobs at Applied, 3 at Screening and 12 closed ones entered like that: 25 got to Applied and 3 to Screening, a conversion of 0.12.
  - For 500 made-up jobs of every kind: whenever `reachedApplied` says yes because of a date, `highestRank` is at least the rank of Applied, and `appliedOn` and `reachedApplied` give what they gave before this task.
- [ ] **Step 2: Failing tests for a deadline stored as a bare date,** `{ at: "2026-12-25", tz: "America/Toronto", dateOnly: true }`, also without `dateOnly`, seen from Toronto, Seoul and UTC: `formatForHome` says Dec 25, and `toLocalInputValue` gives "2026-12-25". It is that day in its own zone. `overdue` lists it only once that day is over there, and not during it.
- [ ] **Step 3: Rows that were missing since Task 9e.** `highestRank` is 10 for a job at Accepted with a stored 0, and for a rejected one whose activity names Accepted. The stored values "0", undefined, null, "3rd" and 0 also for a job at a stage that is gone (`-Infinity`), at a lost stage of rank -1 (`-Infinity`) and at Saved with rank -2 (-2).
- [ ] **Step 4:** FAIL, but for rows of Step 3, which must each fail when their rule is broken.
- [ ] **Step 5:** Implement. The comment at `highestRank` names the date, and says "another number than 0 may be the rank of that one". A test that held the old answer changes only where a job has an applied date and nothing else says that it was sent; the report lists each.
- [ ] **Step 6:** `tests/domain`, `tests/features` and `tests/app` pass, and `npm run typecheck`. Commit `fix(domain): count a typed applied date as applying everywhere`.

### Task 9g: The last readers of a day without a time

**After Task 9f.** Its reviewers found readers that go by another rule than the one Task 9f set: a stored date without a time is that whole day in its own zone, and a job with a readable applied date is one that used Applied.

**Files:** Modify `src/domain/dates.ts`, `src/domain/interviews.ts` (`roundsFor`), `src/domain/stage.ts` (export `hasAppliedDate`), `src/domain/pickLists.ts` (`referencedPickIds`), `src/features/applications/ApplicationsPage.tsx`, `src/features/applications/KanbanBoard.tsx`, `src/features/applications/DeadlineField.tsx`, `src/features/applications/InterviewsTab.tsx`, `src/features/interviews/InterviewsPage.tsx`, and their tests.

**Interfaces, produced:** `daysToDeadline(deadline: Deadline, homeTz: string, now?: DateTime): number` in `dates.ts`, which completes the deadline and then asks `daysUntil`; `hasAppliedDate(app)` from `stage.ts`. `roundsFor(applicationId, interviews, homeTz)` gets the home zone.

- [ ] **Step 1: Failing tests.**
  - The chip of a deadline has the same colour for `{ at: "2026-12-25", tz: "America/Toronto", dateOnly: true }` as for what `makeDeadline` writes for that day, on every day from Dec 17 to Dec 27, at 00:30, 09:00 and 23:30, at home in Toronto, Seoul and UTC: in the table and on the board.
  - `DeadlineField` with a bare date and `dateOnly: false`: the box shows "2026-12-25", "Date only" is ticked, and opening and leaving the form writes nothing. Another zone picked: stored is the end of that day in the new zone, and `overdue` does not list it on that day. A deadline with a time and `dateOnly: false` stays as it is.
  - `roundsFor` and the column "When" under All rounds: a round on "2026-12-25" stands behind one on Dec 24 at 20:00 in Toronto and behind one on Dec 25 at 09:00. An unreadable time stands where it stands today.
  - `referencedPickIds(records, "statuses")` holds `applied` when a job at Saved has a readable applied date and nothing names Applied. Not with "12/20/2026" or an empty text. Settings then does not offer "lost" for Applied, and says that it is in use.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. All callers of `roundsFor` hand in the home zone. No reader outside `dates.ts` and `interviews.ts` reads the `at` of a deadline or of a round by itself to compare or to order: name in the report any that is left, and why.
- [ ] **Step 4:** `tests/domain`, `tests/features`, `tests/app` and `tests/ui` pass, and `npm run typecheck`. Commit `fix(domain): read every day without a time as that whole day`.

### Task 9h: What the reviews of Task 9g left

**After Task 9g.** The last corrections before the final review. The shared parts have the rules.

**Files:** Modify `src/domain/dates.ts`, `src/domain/pickLists.ts`, `src/ui/ZonedTimeField.tsx`, `src/ui/sortRows.ts`, `src/features/settings/PickListEditor.tsx`, `src/features/applications/ApplicationsPage.tsx`, `src/features/interviews/InterviewsPage.tsx`, and their tests.

**Interfaces, produced:** `sortDate(value: unknown): string` in `dates.ts`: a readable date as UTC in the form the tracker writes ("2026-12-26T00:00:00.000Z"), anything else as `rawDate(value)`. `compareDates` compares these. One that already has that form is not parsed.

- [ ] **Step 1: Applied finds its way back, failing tests first.** Applied is lost. One job at Saved with the applied date "2026-12-20", then one at Applied, then one at Screening whose activity names Applied: Settings offers "Open" for it, choosing it is saved, and a reset opens it. The job then counts as applied to, and the funnel has the column Applied again. Every other lost stage that is in use stays lost, in Settings and after a reset. Applied that is open and in use is not offered "Lost".
  - The message for Applied reads "a job is or was at this stage, or has an applied date.", and for every other stage as it is. The comments at `moveToGroup` and `groupsInUse` say the same.
- [ ] **Step 2: A round without a time, failing tests first.** Stored is `{ at: "2026-12-25", tz: "America/Toronto" }`.
  - The box is empty and the line below reads "2026-12-25 (Fri), no time given". Opening, tabbing through and leaving stores nothing and changes no `updatedAt`.
  - America/Vancouver picked: stored is `{ at: "2026-12-25", tz: "America/Vancouver" }`, the round stays under its day, and the box stays empty.
  - A whole date with a time typed: stored as every other round. Half a date typed and the box left: nothing is stored, the day is still there and the field says so. "Clear" removes the day.
  - `toLocalInputValue("2026-12-25", tz, false)` gives "".
- [ ] **Step 3: Zones and order, failing tests first.**
  - With the home zone "KST", which does not exist, `daysToDeadline`, `daysUntil`, `todayIso` and `isPastDate` answer as with `browserTimeZone()`: no NaN and no null, the chip of a deadline long past is red, and `overdue` lists it. For a zone that exists nothing changes.
  - Rounds and deadlines at "2026-12-26T00:00:00.000Z", "2026-12-26T09:00:00+09:00" and on the bare date "2026-12-25" in Toronto stand in this order, the first two in the order they came in: in `roundsFor`, in `groupInterviews`, in `overdue`, and in the columns Deadline and When. Look at every other `sortValue` that hands out a time, and at every sort by the text of a date in `src/domain`, and name them in the report.
- [ ] **Step 4: Sorting asks once for each row.** A test counts the calls of `sortValue`: 300 rows, 300 calls. `sortRows` stays stable and keeps empty values last in both directions.
- [ ] **Step 5:** FAIL first, then implement. `tests/domain`, `tests/features`, `tests/app` and `tests/ui` pass, and `npm run typecheck`. Commit `fix: let Applied come back, and keep a round without a time without one`.

### Task 9i: Every record is whole when it comes in

The final review took pages down with one odd record in nine places, and each repair so far mended one reader. The cause is that a record goes from the storage to the pages as it stands there, while its type promises lists and texts. The profile is completed on its way in (`completeProfile` in `sync.ts`). Now every record is. The shared parts have the rules under "A record from outside".

**Files:** Create `src/domain/whole.ts`, `tests/domain/whole.test.ts`. Modify `src/store/sync.ts`, `src/store/repository.ts`, `src/ui/fields.tsx`, `src/ui/ZonedTimeField.tsx`, `src/domain/dates.ts`, `src/features/applications/ApplicationDetail.tsx`, `src/features/settings/BackupSection.tsx`, `src/features/settings/PickListEditor.tsx`, the drawers of companies, contacts, resumes and answers, `tests/app/oddRecords.test.tsx`, and the tests beside them.

**Interfaces, produced:** `whole<L extends CollectionName>(list: L, id: string, body: unknown): EntityMap[L]`. Its table has the type `{ [L in CollectionName]: Record<Exclude<keyof EntityMap[L], "id">, Kind> }`, so a field without a kind does not compile.

- [ ] **Step 1: `whole`, failing tests first.**
  - Every record that a factory builds, and every record of the fake data, comes back as the same object (`toBe`). `whole` of its own answer is that answer.
  - For each kind of field, each of: left out, null, 5, "a", true, [], [null], [5], ["a", "a", " "], {} and {a: 1}. The answer has the kind that the type promises, and what a person could read is still in it: `{ title: 2026 }` gives "2026", `{ tags: "baker" }` gives ["baker"], `{ prepChecklist: [null, { id: "a", text: "Loaf", done: true }] }` keeps the one item.
  - A list of texts that holds texts only stays as it is, with its doubles and blanks. A body that is no record gives a record with its id and empty parts. Fields that the table does not know stay. Dates, numbers and parts that are records stay as they are stored.
- [ ] **Step 2: Where records come in, failing tests first.** Through the real store: a snapshot, one from the cache, a write, and a restore of a backup with odd records all give whole records. A snapshot that only repeats what the page has saved changes nothing, also with an odd record beside it, and no write leaves the page by itself. All tests of `sync.test.ts` stay as they are.
- [ ] **Step 3: No page goes down, failing test first.** In `oddRecords.test.tsx`: two records of every kind. For each of the ten values above, put it into every field but `id` of the second one, all at once. Then walk through every page, every drawer and every tab of an application, with the search "a", and once with each kind alone. Nothing reads "could not be shown", and the first record of each list can be read. Where a part that stays as stored still takes a page down, mend its reader and name it in the report. Before the change, list in the report what went down.
- [ ] **Step 4: A select shows what is stored, failing test first.** A job with the stage "trial-day", the country "ZZ" and the channel "trial", and a round with a kind that is gone: the drawer shows each id. Without a stored channel it shows the empty entry. Choosing "Saved", the first of the list, stores it. Opening and leaving stores nothing. The board uses the same function.
- [ ] **Step 5: What is not known yet, failing tests first.**
  - "Download backup (JSON)" is off until the settings, the profile and every list that this person may see have come from the storage, with the reason "The tracker is not loaded yet, so a backup would not be complete." Today it saves a file with no jobs that looks whole, and "Replace everything" with it later deletes every job. The export as CSV waits for its own list.
  - The four drawers say "Not all records have arrived yet." in place of "None yet." and "No application uses this yet." for as long as their Delete button waits.
- [ ] **Step 6: Three leftovers of 9h, failing tests first.**
  - `ZonedTimeField`: the old day comes back only while a day alone is still what is stored. Stored is `{ at: "2026-12-25" }`; type 2026-12-28T10:00, begin to delete while it is saved, let it land, then empty the box: stored is nothing, as with every other round. And when the save reports a failure although the value is there, no message says "changed elsewhere".
  - The hint at the group of Applied while it is in use reads "Every job is measured by this stage. It can always be set back to open."
  - `sortDate` of a moment after the year 9999 is "9999-12-31T23:59:59.999Z": a deadline on 9999-12-31, which other tools write for "never", stands last and not first.
- [ ] **Step 7:** FAIL first, then implement. The whole suite passes in two halves, `npm run typecheck` and `npm run build`. Then measure `startSync` with 800 records in a list, before and after, and give both times. Commit in three parts: `fix(store): make every record whole where it comes in`, `fix(ui): show what is stored in a select`, `fix: offer no backup before everything has arrived, and the last corrections`.

### Task 9j: What the reviews of Task 9i left

The rules are in the shared parts, "A record from outside".

**Files:** Modify `src/domain/whole.ts`, `src/domain/stage.ts`, `src/domain/types.ts`, `src/store/sync.ts`, `src/ui/ZonedTimeField.tsx`, `src/ui/ZoneSelect.tsx`, `src/ui/fields.tsx`, `src/features/settings/SettingsPage.tsx`, `PickListEditor.tsx` and `BackupSection.tsx`, `src/features/companies/CompanyEditor.tsx`, `src/features/contacts/ContactEditor.tsx`, `src/features/assets/AssetEditor.tsx` and `AssetsPage.tsx`, `src/features/applications/OverviewTab.tsx`, every file that `git grep '?? "?"' src` names, and the tests beside them.

**Interfaces, produced:** `companyName(companies: Record<string, Company>, id: string | undefined): string` in `stage.ts`, which `jobOf` uses too. `wholeSettings(stored: Settings, usual: Settings): Settings` in `whole.ts`. `note?: string` in `Contact["reference"]` and `Contact["referral"]`.

- [ ] **Step 1: Names, failing tests first.** A company without a name reads "?" in the table and on the board of Applications, in Interviews, Contacts, the drawers of a resume, an answer and a contact, and on the dashboard. Its own row under Companies and the title of its own drawer read "?" too, so that it can be opened and named. A resume without a name reads "?" in the funnel, in lists and in choices. No `?? "?"` is left in `src`.
- [ ] **Step 2: Settings, failing tests first.**
  - For each pick list, each of: left out, null, 5, "a", {}, and `[null, 5, { label: "x" }, { id: "saved" }]`. Every page can be opened, for an editor and for a viewer, and nothing is written. The first five give the usual list. The last one keeps the entry with an id, which reads "saved" where a label is missing. An empty list stays empty.
  - The same values, and the wrong kind of number, in `homeTz`, `displayCurrency`, `fxRates`, `priorityWeights` and `followUpCadenceDays`: the usual part takes their place, except a time zone that is a text, which stays as it is stored.
  - Settings that are whole come back as the same object. The next change in Settings stores the completed list.
- [ ] **Step 3: Yes and no, failing test first.** `needsSponsorship` and `sponsorshipOffered` stored as "yes", " Yes", "no", "true", "false": the drawer, the filters and the export agree, and another choice stores a real yes or no. "later" stays a text, stands in the box as an entry of its own, and no filter counts it.
- [ ] **Step 4: Texts in place of a part, failing tests first.**
  - `sponsorship: { CA: "yes", US: "yes, for seniors", KR: { policy: "no" } }` reads "Sponsors" for Canada, and "Unknown" with the note "yes, for seniors" for the United States. A note typed for Korea changes neither.
  - `reference: "Agreed in May"` stands in a box "Reference note" in its part of the drawer, and the same for a referral with "Referral note". A change of another field of that part keeps it, the notes of the contact stay as they are, and the box can be emptied. It is there only for somebody whose contact has such a text, until the drawer closes. `strayToNotes` and the sentence about moving go.
- [ ] **Step 5: Zones, groups and days, failing tests first.**
  - A deadline, a round and the home zone stored as "KST", "gone" or 5 show that as an entry of its own, "KST (read as America/Toronto)", where the second name is the zone that the page counts with. Choosing America/Toronto stores it. A missing one shows the usual zone, as today. "PST", which browsers know, stays "PST".
  - The group of a stage in Settings shows "paused" when that is stored, and choosing "open" stores it.
  - `ZonedTimeField`, two writers: stored is `{ at: "2026-12-25" }`, a time is typed and on its way, the record becomes `{ at: "2026-12-26" }`, the box is emptied: stored is 2026-12-26, not nothing. The draft follows the stored day: `draft.day === "" || draft.day === dayAlone ? draft : { ...draft, day: dayAlone }`.
- [ ] **Step 6: "Replace everything" waits, failing test first.** It is off until everything has arrived, with "The tracker is not loaded yet, so some records would stay." Merge can be used at once, because it only writes.
- [ ] **Step 7: Words, failing tests first.** Pay without a currency reads "No currency yet", never "undefined". An asset whose file is only a name, without an id in the storage: it reads "file missing" as the list does, has no Download button, and the question before deleting leaves out the sentence about its file.
- [ ] **Step 8: Tests for what no test notices,** each seen failing with its line broken: an asset with only a file name (deleting the record, its line in the list, the sort by file), and pay stored as 90, as "90k" and as a list.
- [ ] **Step 9:** The whole suite in two halves, `npm run typecheck` and `npm run build`. Commit in two parts: `fix(store): complete the settings, and keep a text beside the part it stands in`, `fix(ui): name what is stored and wait for everything before replacing`.

### Task 9k: A change starts from what the storage holds

The settings and the profile are stored whole. Until now a change was put into the copy that the page had. When that was an old one from the browser, or another window had just saved, everything else in the document went back to the old copy. The same can happen to a record while its list is still the browser's copy.

**Files:** Modify `src/store/repository.ts`, `src/store/sync.ts`, `src/store/restore.ts`, `src/domain/whole.ts`, `src/domain/backup.ts`, `src/features/settings/BackupSection.tsx`, and the tests beside them.

**Interfaces, produced:** `wholeProfile(stored: object | undefined, usual: Profile): Profile` in `whole.ts` (today `completeProfile` in `sync.ts`). The settings step of `RestoreStep` becomes `{ kind: "settings"; settings: Settings; join: boolean }`. `modifySettings`, `modifyProfile`, `modify` and `update` keep their signatures.

- [ ] **Step 1: Failing tests for the settings and the profile.** One storage, two stores.
  - A holds an old copy without a level that B has added, and changes the follow-up cadence: the storage holds the new cadence and B's level. The same when A has not heard of B's write yet, and in every order of: old copy, answer of the storage, B's entry, two changes in A.
  - The same for the profile: a phone number added in B stays when A changes the headline.
  - What the storage holds is made whole and migrated before `fn` sees it, as when it arrives. A storage without the document, or with an empty one: `fn` sees what the page has.
  - The read fails, or its answer is `fromCache`: nothing is written, and the error is a `RepoError` "not_ready" with "The settings could not be read just now, so nothing was changed. Try again." (or "The profile ..."). A passing fault is tried once more, as for a write.
  - What was read is the same as on the page (`sameJson`): `fn` gets the page's own object, so rows keep their keys. Else the lists of the read one go through `adoptDocument`, and text typed into a row stays with its row.
- [ ] **Step 2: Failing tests for records.** `modify` and `update` of a record whose list is only the browser's copy (`fromCopy` and not `fromServer`): the change goes on top of what the storage holds, read once. The record is gone there: "not_found", and it is not made again. As soon as the list has arrived nothing is read before a write, as today.
- [ ] **Step 3: Failing tests for Merge.** `planRestore(..., "merge", ...)`, and a replacing file that leaves parts out, give `join: true`. Then the lists are joined with those in the storage at the moment of the write and not with those of the plan. An entry that another window adds between the question and the write is kept. A replacing file with everything gives `join: false` and is stored as it is. Merge needs no waiting.
- [ ] **Step 4:** Run the three test files. Expected: FAIL.
- [ ] **Step 5: Implement.** The read stands inside `serialize`, so two changes in one window follow each other. `runRestore` sends a joining step through `modifySettings` with `unionPickLists`.
- [ ] **Step 6:** Run `tests/store`, `tests/domain`, `tests/features` and `tests/app`. Expected: PASS. A test that counts the calls of the storage may need the new read in its list, and no other test changes.
- [ ] **Step 7:** Commit `fix(store): change what the storage holds and not an old copy`.

### Task 9l: Numbers written as text, and what else Task 9j left

**Files:** Modify `src/domain/status.ts`, `whole.ts` and `search.ts`, `src/features/applications/OverviewTab.tsx`, `src/ui/fields.tsx`, and the tests beside them.

**Interfaces, produced:** `numberIn(value: unknown): number | undefined` in `status.ts`: a finite number, or a text that is a plain number by the pattern of `rankOf`. `rankOf(value)` is `numberIn(value) ?? 0`.

- [ ] **Step 1: Numbers, failing tests first.** Settings with `fxRates: { USD: "1.36", KRW: " 0.001 " }`, `priorityWeights.desire: "0.8"` and `followUpCadenceDays: "10"`: the pages count with 1.36, 0.001, 0.8 and 10, and the next change of something else stores them as numbers. "7 days", "high", "", null, NaN and "1,36" give way to the usual value, and such a rate is left out, as today. The three rows in `tests/domain/whole.test.ts` that expect the loss change.
- [ ] **Step 2: Pick lists, failing tests first.** An entry that is a text, or a row with a label and no id, stays: it gets an id by `slugId`, which is free in that list. `["LinkedIn", "Referral", "LinkedIn"]` gives the ids "linkedin", "referral" and "linkedin-2". Null, a number and an empty row still go. One entry in place of the list is a list of that entry. An entry with an id never changes it, wherever it stands in the list.
- [ ] **Step 3: Words, failing tests first.**
  - The search shows "?" for the company of a job whose company is gone or has no name, and still finds by the stored name only. A contact at such a company shows their title.
  - Pay with an amount that is no number reads as pay without amounts does when the rate is there, and asks for a rate only when `fxRates` has none above 0.
  - A text of several lines in a one-line box shows a blank for each line break, and not the words joined. Leaving the box without a change stores nothing.
- [ ] **Step 4: Tests for what no test notices,** each seen failing with its line broken: a deadline and a round within the week at a company without a name; the order of nameless ones in the tables of Applications, Contacts and Assets; a cover letter without a name in its choice; the second look in `seed`, where settings without a version, written by another window between the lease and the reading, stay as they are, and the same for a profile.
- [ ] **Step 5:** The whole suite in two halves, `npm run typecheck` and `npm run build`. Commit `fix(domain): read a number that is written as text, and keep entries without an id`.

### Task 9m: One rule for every change, and what the reviews of 9k and 9l left

A job or a company is read again only while its list is the browser's copy. A page that has been open since yesterday, or lost its connection, has not heard of everything either, and then a new title puts the whole old record back. So every change of a stored document starts from the storage. Commit 4a17580 on master (`git show 4a17580`) repaired three things in the reading there. This branch has its own version of that code, so they are taken over by hand.

**Files:** Modify `src/store/repository.ts`, `src/store/rowKeys.ts`, `src/store/sync.ts`, `src/ui/RowsEditor.tsx`, `src/ui/useDraft.ts`, `src/ui/fields.tsx`, `src/features/settings/PickListEditor.tsx`, `src/features/applications/OverviewTab.tsx`, `src/domain/status.ts`, `src/domain/whole.ts`, `src/domain/money.ts`, `src/domain/backup.ts`, and the tests beside them.

**Interfaces, produced:** `modify`, `update`, `changeStatus`, `logActivity`, `modifySettings` and `modifyProfile` keep their signatures and all read first. `READ_LIMIT_MS = 10_000` in `repository.ts`. `rateOf(currency: unknown, settings: Pick<Settings, "displayCurrency" | "fxRates">): number | undefined` in `money.ts`: 1 for the display currency, else the rate above 0, whatever the case of the letters and the blanks around them.

- [ ] **Step 1: Records, failing tests first.** Another window has changed the notes of a job, and this page, whose list has arrived long ago, has not heard of it. A new title here keeps those notes. The same for a company, a change of stage, a note in the log, and a list that first answered empty from the browser's copy and then filled. Each change reads once when nothing else happens. A record that is gone in the storage is not made again.
- [ ] **Step 2: Reading, failing tests first.**
  - A read that never answers is given up after ten seconds, like one that fails, for settings, profile and records. Later changes, Reset and Restore go on then. A late answer changes nothing and is no unhandled rejection.
  - A job that is gone: "This was deleted in another window, so the change was not saved." The text that was typed can be copied from the message.
  - `fn` gives back the same object, but the storage holds a newer one than the page: the page shows what was read.
- [ ] **Step 3: Rows, failing tests first,** as in 4a17580, and further:
  - Remove on a row that is gone says "This row was changed or removed elsewhere, so nothing was removed." A second press counts as the first one while that is on its way. It says nothing for a row that this page itself has removed or is removing, also after leaving the page and coming back, and after Add was refused. An `onChange` that throws at once leaves the button working.
  - `adoptDocument` shortens `sent` only for news of the subscription and not for the answer to a read.
  - `tests/ui/randomRows.test.tsx` takes over the model of 4a17580. The keys start afresh for each play. Run 400 further seeds (`seed * 6101`) once.
- [ ] **Step 4: Labels, failing tests first.** A new or a changed label is checked against the stored list inside the change, too. Its own label in other letters is allowed.
- [ ] **Step 5: A save that fails after its field has left the screen,** failing test first: the message holds the text that was typed, with Copy, as for text that was overtaken.
- [ ] **Step 6: Numbers, failing tests first.** `numberIn` and the number box share one pattern: also "1e3", "5.3E-05", ".5", "5." and "+1.36", with blanks around them. "0x10", "1,36", "7 days" and "" are no numbers. `rateOf` decides for `normalizeAmount` and for the words "Set a rate".
- [ ] **Step 7: Stages and lists, failing tests first.**
  - Every stage has one of the three groups. A word such as "Lost" is that group in any letters, and any other word, or none, gives the group of the usual stage of that id or label, else open. A rank that is a number, or a text that is one, stays, also 0. A missing or unreadable one is made as today.
  - An open stage with a made rank that stands behind the last open one of the list gets its place right behind Applied: the end of a list says nothing about how far a job has come. In between two open ones it keeps its place.
  - One text or one entry in place of a pick list stands beside the usual entries, unless one of them has that id or label.
  - The tracker takes back its own backup for all of these. A file whose stages have a group or a rank that cannot be read is accepted and read by the same rules.
- [ ] **Step 8: Small ones, each with a test.** The "Open" link beside a URL box goes to the address that the box shows. The search shows the company of a contact who has a title as well. `modify` sets a new `updatedAt`. News during a read is not lost (the lines of `readFresh` that no test noticed).
- [ ] **Step 9:** The comments at `change`, `readFresh`, `modifyProfile` and in `rowKeys.ts` say what is true now, also that news during the last of the three readings can be lost, and that a second try sends the same document again on purpose because the first may have landed.
- [ ] **Step 10:** The whole suite in two halves at the same time, `npm run typecheck`, `npm run build`. Commit `fix(store): put every change on what the storage holds`.

### Task 9n: A choice shows at once

A change takes one read and one write, about 0.26 seconds. Until then a drop-down or a check box jumps back to the old value, and a card on the board to its old column. A text box does not, because `useDraft` keeps what was typed.

**Files:** Modify `src/ui/fields.tsx`, `src/features/applications/ApplicationDetail.tsx`, `src/features/applications/KanbanBoard.tsx`, `src/features/settings/PickListEditor.tsx`, `src/features/interviews/ChecklistEditor.tsx`. Create `src/ui/useChosen.ts` and `tests/ui/useChosen.test.tsx`.

**Interfaces, produced:** `useChosen<T>(stored: T): { shown: T; choose(next: T, outcome: CommitOutcome): void }`. `shown` is the last choice while its save is on its way, and what is stored as soon as that has ended, whichever way.

- [ ] **Step 1: Failing tests for the hook.** A choice shows at once and stays when the save lands. A refused one gives back what is stored. Of two quick choices the second shows until its own save has ended, also when the first one ends later or fails. News from elsewhere shows when nothing is on its way. A save without a promise shows what is stored next. Leaving the screen in between leaves no warning.
- [ ] **Step 2: Failing tests for the pages.** Every drop-down of `SelectField`, the stage of a job, the check boxes of a pick list and of a checklist, and a card that is moved on the board, by hand and by its menu: with a storage that answers late the choice shows at once, and it goes back with the usual message when the save is refused. Two quick clicks on Archive end archived and then not archived. A viewer's controls stay switched off.
- [ ] **Step 3: Implement.** `onChange` of `SelectField` gives back its outcome, as the other fields do. No other look changes, and no control is switched off while it saves.
- [ ] **Step 4:** Run `tests/ui`, `tests/features` and `tests/app`, `npm run typecheck`. Commit `fix(ui): show a choice at once while it is being saved`.

### Task 9o: Nothing is replaced that the person has not seen

A change on top of the storage keeps what others wrote in other fields. In the same field it still replaces their words without a sign: a page open since yesterday shows a job as Applied, the storage holds Rejected since the morning, and a move to Interviewing wipes that out. A text box already refuses to go over text that came in while somebody typed. The same holds from now on for what the page has not heard of.

**Files:** Create `src/domain/unseen.ts` and `tests/domain/unseen.test.ts`. Modify `src/store/repository.ts`, `src/store/restore.ts`, `src/ui/useSaver.ts`, `src/ui/useDraft.ts`, `src/features/settings/SettingsPage.tsx`, and the tests beside them.

**Interfaces, produced:** `replacesUnseen(seen: object, held: object, next: object, mine?: object): boolean` in `unseen.ts`. `seen`: what the page showed. `held`: what the storage holds. `next`: what would be stored. `mine`: what this window stored last. `RepoError` gets the code "changed_elsewhere". `modifySettings(fn, { replace: true })` leaves the check out.

- [ ] **Step 1: Failing tests for `replacesUnseen`, as a table.**
  - A field where `next` differs from `held`, and `held` differs from both `seen` and `mine`: true. When `next` holds the same as `held`: false.
  - Parts that are records themselves are compared field by field, so two different amounts in the pay are no conflict.
  - Lists: true when `next` lacks an entry that is new in `held`, or has one again that `held` no longer has. An entry added to what `held` has: false. Entries with an `id` are compared by it, field by field.
  - `updatedAt`, `closedAt`, `maxStageRank` and the version count for nothing: the app works them out.
  - Odd values throw nothing.
- [ ] **Step 2: Failing tests for the store.** Two stores on one storage. A stage, a title, a cadence and a phone number that another window has changed unheard are not replaced: nothing is written, the page takes over what the storage holds, and the error is "changed_elsewhere" with "This was changed elsewhere in the meantime. Nothing was saved, and you now see what is stored." Two quick changes of one field in one window both land, also when news of the first comes late. A note in the log, an entry in a pick list and a merge of a backup never meet the check. Replace and Reset go over everything, because the person was asked.
- [ ] **Step 3: Failing tests for the pages.** A drop-down shows the stored value and the message. A text box shows the stored text and gives the typed one back to copy, with its message for overtaken text and no second one. The person can make the same change again, and then it is saved.
- [ ] **Step 4: Implement,** inside the write chain between the read and the write. No further call to the storage.
- [ ] **Step 5:** 300 random runs of two windows that take turns, with news that comes late or not at all, in Settings, Profile, a job and a company: no word is lost without a message. Keep a test with 40 of them.
- [ ] **Step 6:** The whole suite in two halves at the same time, `npm run typecheck`, `npm run build`. Commit `fix(store): do not replace what the person has not seen`.

### Task 9p: The history of a job goes before the number stored with it

`highestRank` counts the stored `maxStageRank` also where the activity already says where the job was. That number is a rank of the day it was written. When somebody types other ranks in Settings, it means another stage, and "got this far" on the dashboard, the funnel of the Overview tab and the flow name stages that a job was never at. Tried with a few hundred jobs: after the stages were numbered anew in the same order, up to nine stages counted wrong; with the rule below one job in one stage, a closed one without a move.

**Files.** Modify `src/domain/stage.ts`, `tests/domain/stage.test.ts`, and `tests/domain/funnel.test.ts` where a case rests on the old rule.

**Interface, produced** in `stage.ts`:

```ts
/** Whether the activity tells the whole way of a job. */
export function tellsAll(app: Application, rules: StageRules): boolean;
```

- [ ] **Step 1: Write the failing tests.** `tellsAll` is true when all of these hold: the moves, in the order of their times, begin at an open or a won stage; each has a time that can be read, a `from` and a `to`; each `from` is the `to` of the move before; the last `to` is the stage the job is at; every stage they name is in Settings. Without a move it is true for a job at an open or a won stage, and false for one at a lost stage or at one that is gone. It is false for: a first move that comes from a lost stage; a move without `from`; without `to`; without a time; a gap between two moves; a last move that leads somewhere else than where the job is; a stage that is gone; an activity that is a text, a number or holds null.
- [ ] **Step 2:** `highestRank`:
  - saved > applied > oa > rejected with the stored rank 5, then Online assessment gets rank 4 and Screening 5: the rank of Online assessment;
  - an open job at Applied without a move, stored 3, and Screening typed as 3 with Applied as 2: the rank of Applied;
  - rejected without a move, stored 6: 6, as today;
  - rejected (from an import, stored 6) > applied > rejected: 6, as today, because the moves begin at a lost stage;
  - a job that names a stage that is gone: the stored number counts, as today;
  - an applied date still lifts a job to Applied.
- [ ] **Step 3: Nothing else moves.** 2,000 made-up histories by `applyStatusChange`, some with a move cut out or without its `from`: with the ranks as they are, `reachedApplied` gives the same answer before and after (write the old rule into the test as a small function to compare with), and nobody who `reachedApplied` says yes to is below Applied by `highestRank`. For the histories that `tellsAll` says yes to, giving the stages other ranks in the same order never changes which stages a job got to: ranks times ten, from 0 on, and halves.
- [ ] **Step 4: Implement.** `highestRank` leaves the stored number out when `tellsAll`. The rules about a stored 0 and the rank of a lost stage stay for the others. The comment of `highestRank` says why in one sentence.
- [ ] **Step 5:** Run `tests/domain`, `tests/features` and the typecheck, and commit `fix(domain): let a job's own history go before the number stored with it`.

### Task 9q: The last points of the shared base

From the reviews of Tasks 9m, 9n and 9o. With this task the rules for changes, choices and unseen words are closed: later findings about news that arrives later than a save takes (0.26 seconds; the real storage needs 0.09 at most) are written down and not repaired.

**Files.** Modify `src/domain/status.ts`, `whole.ts`, `money.ts`, `unseen.ts`, `src/store/repository.ts`, `src/ui/useSaver.ts`, `useDraft.ts`, `Toast.tsx`, `fields.tsx`, `src/features/settings/SettingsPage.tsx`, `src/features/applications/KanbanBoard.tsx`, `tests/setup.ts` and tests.

- [ ] **Step 1: Numbers.** The first part of `NUMBER` is `\d+(\.\d*)?`, so that 20,000 digits with an "x" behind them take less than 20 ms. The box for a new exchange rate and `normalizeAmount` read with `numberIn`: "0x10", "Infinity" and "1e400" are refused with the usual sentence, and pay stored as "1e5" or "+100000" counts in the home currency as its box shows it. A currency code is three letters.
- [ ] **Step 2: Settings from a spreadsheet.** A bare text in place of a pick list is also compared with the ids: "CA" for the countries and "company-site" for the channels add nothing. A blank `homeTz` becomes the usual zone, so the tracker takes back its own backup. One test for a won stage without a rank followed by an open one without a rank: Signed won 10, Blitz open 3.5.
- [ ] **Step 3: A refused change shows why.** When a change of a record, of the settings or of the profile ends in `NothingSaved` after its read, the page takes over what was read before the error goes on. Tests on pages that hear no news: the phone row that another window removed leaves at the first press on Remove; "An entry labelled "Job fair" already exists in this list." stands above a list that has it.
- [ ] **Step 4: The message names the field.** A choice that goes back says which one it was: "Work mode was not saved." and then the reason, as for typed text. A card: "Data Engineer, Fernway was not moved." and the reason.
- [ ] **Step 5: The board leaves the focus where it is.** A refused move takes the focus to the card only when it was the card's last one and the card really goes back. Tests: two moves, the first refused, the focus in the card's drop-down stays there; three moves, the first two refused, then the search box: the focus stays in it.
- [ ] **Step 6: The same meaning in another form is no change.** In `said`, `false` is nothing, and a sponsorship policy "unknown" is one that is missing. Tests: `archived: false` and `done: false` written by another window refuse nothing here. Turning a tick off that somebody else has just set is still refused.
- [ ] **Step 7: One's own words in another form.** What a field stores differs from what was typed: "Lima " is stored as "Lima", "eur" as "EUR". `known` in `useDraft.ts` holds the stored form from the moment the save lands, also when the box has left the page by then. Tests with one window: "Lima " in City, to the Notes tab and back, "Rome" typed while the first save is news: Rome is stored, no message. "eur" saved, then left again: no message.
- [ ] **Step 8: Messages end with their page.** The timer of a message is cleared when its provider goes, as Task 9m did for `useSaver`.
- [ ] **Step 9: Three plays that fail.** `tests/ui/randomFields.test.tsx` fails with DeadlineField seed 726032, TextField seed 1891319 and ZonedTimeField seed 1543567, on the commit before Task 9m too. Find out for each whether the field or the model of the test is wrong, mend what is wrong, and add the seeds.
- [ ] **Step 10: Tests that were missing.** In `useDraft`, a date that was typed and refused comes back as text, not as "[object Object]". `unseen.ts`: `replacesUnseen({t:["a"]}, {t:["b"]}, {t:["a","b"]}, {t:[]})` is false, `replacesUnseen({t:[{a:1,b:2}]}, {t:[{b:2,a:1},"x"]}, {t:["x"]})` is false, and a phone whose note became null is no change. The requirements panel: append, to the Notes tab and back, append again gives one list; a requirement with `$&` stays as it is. A tick in item 2 while item 1 is removed elsewhere; a tier that is cleared; the color of an entry without one; the focus in a moved card's drop-down as the save lands.
- [ ] **Step 11: Waits of the tests.** `configure({ asyncUtilTimeout: 5000 })` from `@testing-library/react` in `tests/setup.ts`, only where there is a document, so that tests in Node do not load it. The eight limits of 120_000 in `tests/app/viewer.test.tsx` become 600_000, as on `feat/dashboard-calm-list`, and the last-step test of `tests/app/lateLists.test.tsx` gets 60_000. Tests that wait on purpose for something not to come stay as quick as they are: compare the time of `tests/ui` and `tests/features` before and after.
- [ ] **Step 12:** Run the whole suite in two halves and the typecheck, and commit `fix(store): settle the last points of changes, choices and numbers`. More than one commit is welcome.

**Accepted, not to be repaired:** a choice on its way shows only in the control that made it; a write that never answers leaves it standing, with "Saving…" beside it; a reason for closing that another window chose unheard goes when the job moves on; a refused text gets no second message when the person has typed the former text again.

### Task 9r: A "No" is an answer, and what else Tasks 9p and 9q left

**Files.** Modify `src/domain/unseen.ts`, `src/domain/stage.ts`, `src/domain/appliedOn.ts`, `src/domain/funnel.ts`, `src/features/settings/SettingsPage.tsx`, `src/ui/useChosen.ts`, `src/ui/fields.tsx`, `src/features/applications/KanbanBoard.tsx`, `src/features/interviews/ChecklistEditor.tsx`, the page that appends to the notes, the profile's draft names, `vitest.config.ts`, and the tests of each.

- [ ] **Step 1: Only a tick that is not set says nothing.** `isUsual` in `unseen.ts` counts `false` as nothing for the ticks and for no other name: a policy of `false`, a bare `false` in place of a policy, `selfId: { veteran: false }` and every name that is not known are somebody's No. The list of ticks is held by the types: every field of a stored record whose type is `boolean` and not `boolean | null` is named, and one that is missing or too many fails the typecheck. Tests, with two windows: the other one stores `{CA:{policy:false}}`, `{CA:false}` or `{CA:{policy:false,note:"Told by the recruiter"}}` and this one picks Yes: nothing is stored, the page shows "no" and says why. The same with `selfId: { veteran: false }` and a typed "Yes". A new record with `archived: false`, `done: false` beside one without them is still no news.
- [ ] **Step 2: A rate for each currency.** The box for a new exchange rate takes what `isCurrency` takes, so "Set a rate for USDT in Settings" can be followed. Else it says "Enter a currency code such as USD and a rate above 0." Still refused: "", "ZZ", "K R W", "YEN1", "¥¥¥". A test goes the whole way: a job paid in USDT, the hint, the rate, the pay in the home currency.
- [ ] **Step 3: A message about a choice says what is true.**
  - The name of a choice and "was not saved" or "was not moved" stand only where the control goes back, so only for the last choice of that control. For an earlier one that is refused while a newer one is on its way, only the reason is said. The expectation in `choices.test.tsx` that holds the untrue sentence turns.
  - Nothing is said twice: "Application status was not saved. This was deleted in another window."
  - A rating names itself. An item without a text is "This item", a card without a title and a company "This job", one with only a title is called by its title alone.
- [ ] **Step 4: The rules of the stages in one place.**
  - `stageRules`, `funnel` and `funnelBy` ask for `Pick<Settings, "pickLists" | "homeTz">`, without `Partial`.
  - One function in `stage.ts` gives the moves of a job in the order of their times and says how many have none that can be read. `tellsAll` and `sending` both use it, and `appliedOn.ts` reads `rules.zone`.
  - `tellsAll` is also true when the moves tell the whole way in the order in which they are stored. A closing move that is stored as a day alone, as 12:00 UTC, can stand behind a move that the person makes on the same morning.
  - `stageRules` gives the same object for the same settings, and `highestRank` keeps its answer for each job there, as `appliedOn` does. A test counts: with 300 jobs, one saved contact asks for none again, one changed job for one.
  - The comment at `tellsAll` says what it cannot see: moves that are missing at the start, a loop that is missing in the middle, and that a record from the store never has a broken activity, because `whole` has put it right.
- [ ] **Step 5: A real failure is no busy machine.** `vitest.config.ts` gets `testTimeout: 20_000` and `hookTimeout: 20_000`, so that a wait of 5 seconds ends before the test does and says what was wrong. A limit that a test sets itself stays.
- [ ] **Step 6: Two seen on the way.** "Append to notes" adds no empty line when it replaces its list. The draft names of the profile hold the country's id and not its label, so two countries with the same label keep apart.
- [ ] **Step 7:** Undo each condition once and see a test fail. Whole suite in two halves, typecheck, and commit `fix: a "No" is an answer, and messages say only what is true`.

**Accepted, not to be repaired:** a box that the page fills with something usual (Currency, Version), emptied and typed in again before late news of the first save, can be refused; the message gives the text back.

### Task 9s: Keys pass through a drop-down, and only the last stop counts

In browsers on Windows and Linux the arrow keys change a closed drop-down with each press, and on every system a letter does. Each step is a change of its own. On "Application status" every stage on the way so goes into the job's history, and since Task 9p the funnel counts all of them as reached for good.

**Files.** Modify `src/ui/useChosen.ts`, `src/ui/fields.tsx`, `src/ui/ZoneSelect.tsx`, `src/features/applications/KanbanBoard.tsx` and every other drop-down whose change is saved at once (look for `<select` and `ZoneSelect` whose `onChange` saves). Those that only filter a page or fill a form that has a button of its own stay as they are. Tests in `tests/ui` and `tests/features/choices.test.tsx`.

**Interface, produced** in `src/ui/useChosen.ts`: one hook or helper for all of them, so that no page writes its own.

- [ ] **Step 1: Failing tests,** with real key events in front of the changes. Applied, then four steps with the arrow keys to Offer, 100 ms apart: one save, one entry in the activity, from Applied to Offer. The box shows each step at once.
- [ ] **Step 2: When a choice made by keys is saved.** A choice is made by keys when the last thing the person did in this drop-down before the change was a key and no press of a pointer. It shows at once and is saved when the first of these comes: Enter, the box loses the focus, a press of a pointer on the page, 1 second without another key, or the control leaves the page. Typed text is saved at the same moments but for the second; use what `useDraft` has for it where that is possible. Escape takes nothing back, as in browsers today. Whoever closes the tab within that second loses the last step, as with typed text (accepted). A choice made by a pointer, also from an opened list, is saved at once. **While the drop-down's own list is open, the person is still choosing:** opening it with a key or a press ends no wait and saves nothing, and the second begins to count when the list closes. Whether it is open the browser says (`:open`); where it cannot, a press on the drop-down itself, Enter, Space and an arrow with Alt count as opening it, until a change, a blur or Escape. The row "a press on the drop-down itself" in `tests/ui/lastStop.test.tsx` turns.
- [ ] **Step 3: What stands between.** Back at the stored one before it is saved: nothing is saved. News from another window while a choice waits: the choice stays in the box, and the rule of Task 9o decides at the save. Two drop-downs one after the other with Tab: each saves its own. A choice that is refused goes back and names itself, as in Task 9n. A choice that waits counts as unsaved wherever the page asks for that.
- [ ] **Step 4: On the board** "Move … to" does the same: the card moves when the choice is saved, not under the person's hands, and the focus stays with it. What the card's drop-down takes for stored is the stage that is stored, and not the one that a move on its way shows, also when the card is a new element by then.
- [ ] **Step 5: Look at it in a real browser.** The offline Chromium of this Mac (the path is in the coordinator's note) with letters, and with arrow keys where that build steps through a closed list. Say in the report what was seen there and what only in jsdom.
- [ ] **Step 6:** Whole suite in two halves, typecheck, and commit `fix(ui): save a choice made by keys once, at the last stop`.

### Task 9t: The order in which moves are stored counts where it tells the way

From the review of the flow view's Task 2b, and one test that fails now and then. **Files.** Modify `src/domain/stage.ts`, `src/domain/appliedOn.ts`, their tests, and `tests/features/unsentText.test.tsx`, `ai.test.tsx`, `profileRows.test.tsx` with one new helper beside them.

- [ ] **Step 1: One order for every rule.** `movesInOrder` says in which order the moves of a job stand and whether they tell the whole way: the order of their times where that tells it and each time can be read; else the stored order where that tells it, also with times that nobody can read; else the order of the times, as today. `tellsAll` and `appliedOn` both go by its answer. A day alone is stored as noon in UTC, which is 21:00 in Seoul, so a move that somebody makes by hand later on that day has the earlier time. Tests, home in Seoul:
  - Saved, to Applied (a day alone, `2026-12-27T12:00Z`), back to Saved (`01:00Z`), withdrawn (`02:00Z`): never applied, before the last move and after it.
  - Saved, rejected (`12:00Z`), opened again at Applied (`01:00Z`), rejected (`02:00Z`): applied, while it is open and once it is closed.
  - Applied, rejected, opened again at Saved with the time "soon": not applied while it is open, and not once it is closed.
  - Every way of up to four moves, each move with its own time or its day alone: closing a job and opening it again never changes whether it was applied to, and the answer is the one of the way as it was made. For moves in the order of their times, day and answer are what they were before this task.
- [ ] **Step 2: A move without a day is still a move.** In the stored order a move can have a time that nobody can read. It counts as a move that led to its stage, and only its day is not known, so every day read from the moves is then "about". The first day is the earliest one that can be read, and not the one of the first move.
- [ ] **Step 3: Tests that turn.** A job whose moves fit together as they are stored tells its way, also when a time is missing, a number or a word: the three lines of "is not so when" that say otherwise, and the closed job with a stored rank of 3 whose moves say Saved, Preparing, Rejected (null, and no longer the day it was added). The shared document says so already. Where the moves do not fit together in either order, nothing changes.
- [ ] **Step 4: Each time is read once.** The order is kept for each job and these rules, as the day of applying is (`oncePerJob`). The test that counts the reads for a whole tracker keeps its number.
- [ ] **Step 5: A test that waits for the page.** `go(hash)` in three test files sets the address and waits for one timer, and under load the page hears of it later. One helper for all: it returns at once when the address is that one already, and else waits for `hashchange`. Shown by running the three files ten times with four busy workers beside them.
- [ ] **Step 6:** Undo each condition once and see a test fail. `tests/domain`, `tests/features`, typecheck, and commit `fix(stage): let the stored order tell the way of a job`.

### Task 9u: Small points that the reviews of Tasks 9r and 9s left

**Files.** Modify `src/store/sync.ts`, `src/ui/useChosen.ts`, `src/domain/unseen.ts`, `src/features/ai/RequirementsPanel.tsx`, `src/features/companies/CompanyEditor.tsx` and their tests. No change of an interface.

- [ ] **Step 1: A record that did not change stays the same object.** Each time a list arrives, `sync.ts` puts new objects into the store for every record in it, also for those in which nothing changed. So whatever is kept for each job (`oncePerJob`) is worked out again for the whole tracker. Where `sameJson` finds no difference between the record that arrives and the one the page has, the page's object stays, in the store and in what is known. Test in `tests/store/oncePerJob.test.ts`: 300 jobs, one is changed and the list comes in again: one job is asked for, and with the list once more none. What the store holds after each arrival is the same as before this task, by content, for every test of `sync.test.ts`.
- [ ] **Step 2: What is said when an earlier choice fails.** A newer choice in the same drop-down is on its way, so of the earlier one only the reason is said (`RepoError.reason`), without "nothing was changed" and without "Try again.". When an earlier choice was refused because another window had changed the field, and the last choice then fails for another reason, the message of the last one says both reasons, each once. When the last one is refused for the same reason, there is one message as today. Test: another window stores "offer", "applied" is refused, "screening" cannot be read: the message names the field once and says that it was changed in another window and that the record could not be read.
- [ ] **Step 3: The list of ticks stays checked.** In `TickIn` a name that stands for any name (`Record<string, boolean>`) is left out, and the typecheck fails when one name is a tick in one record and a question with three answers (`boolean | null`) in another. A type test for each.
- [ ] **Step 4: "Append to notes".** With no requirement found the button is not offered. A list in the notes whose lines end in `\r\n` is recognised and replaced, and the person's other lines keep their ends.
- [ ] **Step 5: Notes of two countries.** The note boxes for each country in `CompanyEditor.tsx` are remembered by the id of the country, not by its label, as in the profile. Test: two countries both named "Home", text on its way in one, the page left and opened again: each box shows its own text.
- [ ] **Step 6: Lists that never arrive say so.** `tests/store/sync.test.ts` waits for the lists through one small helper that ends after 5 seconds and names the lists that have not come.
- [ ] **Step 7:** Undo each condition once and see a test fail. Whole suite in two halves, typecheck, and commit `fix: keep unchanged records, and say why an earlier choice failed`.

**Accepted, not to be repaired:** a drop-down that leaves the page between two choices forgets that the first one was followed, so its message names the field.

### Task 9v: News of a list, the last word on a row of choices, and the order of a log

From the reviews of Tasks 9s, 9t and 9u. The new jobs list will change many records with one press, so the first step matters before it is merged there.

**Files.** Modify `src/store/store.ts`, `src/store/sync.ts`, `src/store/repository.ts`, `src/ui/useChosen.ts`, `src/domain/unseen.ts`, the comments of `src/domain/stage.ts`, `src/domain/appliedOn.ts` and `src/domain/changes.ts`, `tests/features/go.ts`, and tests.

- [ ] **Step 1: Only what the sync brings is news.** `readFresh` reads a record again when the page has heard of its list meanwhile. It sees that by the list object, which is another one also after each save of this page to any other record of that list. The store gets one number for each list, `heard: Record<CollectionName, number>`, which `startSync` raises in the same `setState` that puts a list in, and nobody else. `change` asks for that number.

| the page is behind the storage | readings |
|---|---|
| on 20 jobs, all changed at once | 20 (55 to 57 before) |
| on 5 jobs, changed at once; another window saves the city "Lima" for the first while its last reading is on its way, and the page hears of it | one more for that job, and "Lima" stays |
| on one job, whose list comes in once more with the old record during the first reading | get, get, set, and no third reading (that `before = now` is not `before = shown`) |

  The cases of Task 9u Step 1 stay as they are.
- [ ] **Step 2: A row of choices says one thing at its end.** While a newer choice follows, the failure of an earlier one says nothing, whatever its reason. What is said comes with the last one:

| earlier choices | the last one | the message |
|---|---|---|
| fail for any reason | is saved | none |
| could not be read, or the storage was full | fails | its name and its own reason, once |
| one was refused because of somebody else | fails for another reason | its name, that reason and its own, as in Task 9u |
| one was refused because of somebody else | fails because the record is gone | its name and that it was deleted, nothing of "you now see what is stored" |
| one was refused because of somebody else | is back at what the person knew before the row | it is sent all the same, so the repository refuses it: "Application status was not saved. This was changed elsewhere in the meantime, and you now see what is stored." |
| all saved, or none refused | is back at what the person knew | as today: nothing is sent and nothing is said |

  The test "and is not said of a later one, where they went back and nothing was saved" turns with the fifth row; that a later choice does not repeat it stays. `onlyWhy` goes when nobody needs it.
- [ ] **Step 3: A press on the board that is held.** In a drop-down whose choice moves its card, the second ends while a press elsewhere is still held, and the card goes from under it. From the press on the wait stands still. It ends with the click, the start of a drag or the end of the press by the browser, as today, and a second after the pointer goes up where none of them comes. A press whose end the page never hears of holds it for ten seconds at most.
- [ ] **Step 4: A tick beside "any name".** `NamesOf` loses each real name of a record that also takes any name, the shape of `Company.sponsorship`. The index signature is dropped by its key before the names are collected, and what stands under it is looked into on its own. Type tests: `Record<string, { late: boolean }> & { agreed?: boolean }` asks for `late` and `agreed`; `& { done?: boolean | null }` in that place fails, because `done` is a tick elsewhere.
- [ ] **Step 5: Four conditions get a test**, each seen to fail with the condition undone: the board's list offers the stored stage also when that is archived; the held card keeps its place while news of it come in; an unknown home timezone stays in its list after one step; with two saves on their way, the older one landing does not make a way back to its value count as no change. In `lastStop`, a condition that no test and no reason needs goes.
- [ ] **Step 6: The words about the order.**
  - `appliedOn`: "the day the job was added or the earliest one that its moves name, whichever is earlier".
  - `movesInOrder`: two cases in which closing a job can still change whether it was applied to. A move entered later with an earlier day alone, and a way that begins at a lost stage or passes one that is gone while the time of a move cannot be read. Both are accepted; the comment names them in one sentence each.
  - `movesSince` in `changes.ts` says that an import and a mail sort the log. They put it in order by day and keep the stored order within a day (shared-parts.md, "The log"). The property of 5,000 histories sorts in that way too, and the first example of Task 9t (applied to or not) stands in a test after such a sorting: the answer is the same as before it.
- [ ] **Step 7: `go(hash)`** compares what the browser made of the address: `go("#/answers?q=two words")` and `go("#/answers?q=이력서")` each come back twice in a row. Its comment says that an address which a test has set by hand must be waited for by that test.
- [ ] **Step 8:** `npm test` in two halves, typecheck, build, and commit `fix: count only news of the storage, and say one thing about a row of choices`.

### Task 9w: What the page saves itself is no news

From the review of Task 9v. `heard` goes up with every answer of a list. But the storage shows a page its own writes at once (`src/types/claude/db.d.ts`: "Your own writes appear immediately"), so each save brings the list in, and every other change on its way takes that for news.

**Files.** Modify `src/store/store.ts`, `src/store/repository.ts`, `src/store/sync.ts`, `src/ui/useSaver.tsx`, `src/ui/useChosen.ts`, the comments of `src/domain/stage.ts` and `src/features/applications/KanbanBoard.tsx`, and tests.

- [ ] **Step 1: Failing tests** on a storage that shows own writes, in each of four ways: unconfirmed and then confirmed as a change; unconfirmed and then confirmed while `docChanges()` is empty; only confirmed, ahead of the answer to the write; never. News of others come only when the test says so. The page is behind the storage on every job.

| | today | right |
|---|---|---|
| 20 jobs changed at once, readings in the four ways | 58, 58, 52, 20 | 20 each |
| 5 jobs at once; another window saves the city "Lima" for the first during its last reading, and the page hears of it | "Oslo" is stored in the first three | one reading more, and "Lima" stays, in all four |

- [ ] **Step 2: Implement.** The repository says what it is about to send: a step `"saving"` with the body in `RecordWrite`, ahead of the write, beside the `"deleting"` that is there. `startSync` keeps for each record what this page has sent, until an answer shows it confirmed. An answer of a list is no news when it has changes and each of them is this page's own: a record that is unconfirmed here, one that is confirmed with a body that was sent, or one that is gone after a deletion of this page. Without any change it is no news only when a record that was unconfirmed before is so no longer. Everything else counts, also a list that comes in once more as the page has it (Task 9v, third row). What was sent and refused is forgotten, so that the same body from somebody else counts. Nobody else needs the new step: every other listener of `onWrite` leaves it alone.
- [ ] **Step 3: Tests that turn or are new.** In "counts how often it has come in", an own unconfirmed write leaves the number as it is. New: one's own write and one of another window in the same answer count once; a list of another kind that comes in during the reading costs a change nothing ("one number for each list"); a save that is refused, and then the same content from another window, counts.
- [ ] **Step 4: The save indicator of a row of choices.** When an earlier choice fails while a newer one follows, the page says nothing of it, and the indicator does not either: it stays at "Saving" while the newer one is on its way and is empty where nothing follows. Today it says "Failed, retry" without a reason, and that stays when the person went back to the start. A test for both, in the drawer and on the board.
- [ ] **Step 5: A second row in the same drop-down.** The test "and is said where they went back to what they knew" saves one choice first and runs its row after that. It fails when the drop-down keeps looking at its first row.
- [ ] **Step 6: Comments.** `movesInOrder` names its two cases with "for example": a clock a few minutes behind gives more. The comment on `held` in `KanbanBoard.tsx` and the name of its test say that the stage and the time are held, and that news of a job's ratings can still move the card within its column.
- [ ] **Step 7:** `npm test` in two halves, typecheck, build, and commit `fix(store): do not take the page's own saves for news`.

### Task 9x: Own deletions and refusals are no news either, and one word at the end of several saves

From the reviews of Task 9w. Two causes, each with more than one symptom.

**Files.** Modify `src/store/sync.ts`, the comment on `heard` in `src/store/store.ts`, the comment on `readFresh` in `src/store/repository.ts`, `src/ui/useSaver.ts`, and tests (`tests/store/gapDb.ts` and `deafDb.ts` where they have to say more).

**A. What an answer of a list without the name of a record says.** An own deletion that is confirmed brings an answer in which nothing has changed, and an own save that is refused brings the record back as it was. Both count as news today. So each costs a reading for every job that is being changed at that moment, just when the storage asks for less.

- [ ] **Step 1: Failing tests** on a storage that sends those answers, the page behind on every job that it changes:

| | today | right |
|---|---|---|
| 10 jobs changed beside 10 others deleted by this page | 28 readings | 10 |
| 10 jobs changed beside 20 deleted | 30 | 10 |
| 20 jobs changed, 5 of the saves refused | more than 20 | 20 |
| 5 jobs changed beside 10 deleted; another window saves the city "Lima" for the first during its last reading, and the page hears of it | "Lima" is gone | "Lima" stays |

- [ ] **Step 2: Implement.** An answer without a change is no news when the answer before it held something of this page that was not confirmed: a record, or the whole of it by `snap.metadata.hasPendingWrites`, which is how a deletion on its way shows. A record that the answer before showed unconfirmed, and that is confirmed now just as it was known before that save, is this page's own too. All else stays as Task 9w has it. The storages of the tests set `hasPendingWrites` of the whole answer while a deletion is on its way, as `src/types/claude/db.d.ts` says it. The tests "that is a deletion, before the storage has answered" turn where they hold that the next answer counts.
- [ ] **Step 3: What this gives up** stands in the comments of `heard` and `readFresh`, in two sentences: a record that another window changes and puts back just as this page has it is not noticed when that comes in together with the page's own echo.
- [ ] **Step 4: What was sent outlives a subscription.** A save, the subscription fails once and begins again, the list comes in with the save confirmed: no news. Today no test fails when it is forgotten there.

**B. Several saves on their way have one word at the end.** Each save writes its own ending into the one indicator. So it says "Saved" while the last choice is still on its way, and "Failed, retry" is wiped away by the clock of an earlier "Saved".

- [ ] **Step 5: Failing tests** for `useSaver`, and one in the drawer:

| What happens | Said, in this order |
|---|---|
| A lands while B is on its way, then B lands | Saving, Saved, nothing after 1.5 s |
| A lands, B is refused | Saving, Failed, and that stays |
| A lands, B is refused but C has followed it, C lands | Saving, Saved |
| A is refused with nothing that follows it while B is on its way, B lands | Saving, Failed, and that stays |
| A is refused, the person presses again, that lands | Saving, Failed, Saving, Saved |
| A is refused but followed by B, and B finds nothing left to write to | Saving, nothing |

- [ ] **Step 6: Implement.** While a save is on its way the indicator says "Saving", or "Failed" from a refusal on. When the last one ends: "Failed" when one was refused since the last start and no newer choice has followed it, else "Saved" when one has landed since nothing was on its way, else nothing. A new save begins with "Saving" and forgets an earlier refusal. The clock runs only from a "Saved" and is stopped by whatever comes next.
- [ ] **Step 7:** `npm test` in two halves, typecheck, build, and commit `fix(store): take no own deletion or refusal for news, and end several saves with one word`.

### Task 9y: What the review of Task 9x left

- [ ] **Step 1: A deletion that is refused.** `known` forgets no record whose deletion is still in `leaving` (the sweep in `src/store/sync.ts`). Between the refusal and the answer that shows the record again another answer can come in, such as the echo of a save. Then the record counted as news when it came back, and each job being changed was read once more (1,594 readings for 1,132 changes, 1,175 without it). Put an answer in between into the test of the refused deletion, for both orders.
- [ ] **Step 2: One end word, whatever the order.** With several saves on their way, one lands and another ends with a message that nothing was left to write to: the end is nothing, whichever came first. "Saved" beside such a message says two things at once. A save that starts after the message begins anew. The table of two and of three saves in every order, and the comment of `useSaver` says it.
- [ ] **Step 3: The comments** of `heard` (`src/store/store.ts`) and `readFresh` (`src/store/repository.ts`): a record that somebody else puts back exactly as it was goes unnoticed from a deletion of this page until nothing of this page is on its way any more, not only while the deletion is.
- [ ] **Step 4: The test of a subscription that begins again** has a second record in its list, as every real one has. There the first answer of the new subscription is news, and the one that confirms the save after it is none.
- [ ] **Step 5:** the whole suite, the typecheck, and commit `fix(store): forget no record whose deletion was refused, and end several saves alike in any order`.

### Task 9z: Words and times before the first push

From the reviews of Task 9y. No rule changes.

**Files.** Modify `src/store/sync.ts` (comments only), `tests/store/sync.test.ts`, `src/ui/useSaver.ts` (one comment), `tests/ui/useSaver.test.tsx`, `tests/app/twoWindows.test.tsx`, `tests/ui/randomRows.test.tsx`.

- [ ] **Step 1: What the comments leave out.** Above `stillLeaving`: a record that another window deletes in that time can come back from the browser's own copy until the storage answers; nothing in the answer tells the two cases apart. Above `saved`: an entry goes when the storage itself answers, except while the view still leaves the record out after a deletion of this page, or when an answer shows the record confirmed. The test "does not bring back a record whose deletion was refused here ..." says in its name that nothing of this page is on its way any more.
- [ ] **Step 2: An older save after a message.** One row in `useSaver.test.tsx`: a and b begin, a ends with the message, c begins, b lands, c finds nothing left, and the end is "saved". The comment says that from a new start on every save that lands counts, also an older one.
- [ ] **Step 3: `twoWindows.test.tsx` in small pieces.** Each play is a test of its own with a limit of 60 seconds, named by its page and its seed: 10 seeds for each page, and the 8 for the choices made with the keys. One more test for each group says that messages were seen, so that the two have met; it is skipped when a play of the group was left out, for example with `-t`. The same seeds and the same moves as today: compare the logs of all plays before and after. One play that runs out of time must not make the next one fail, so whatever `play` has put on the page or left running goes also then. `randomRows.test.tsx` takes 6 seconds alone and more than its limit of 20 on a busy Mac: 60 seconds.
- [ ] **Step 4:** the test files named above, typecheck, the whole suite once in two halves, and commit `test(store): split the plays of two windows, and say what a refused deletion leaves open`.

### Task 9za: A plan without a zone, and a card that goes back

From the last check of the whole branch. Two small things, no more.

**Files.** Modify `src/domain/dates.ts`, `src/domain/interviews.ts` if needed, `src/ui/useChosen.ts`, `tests/domain/dates.test.ts`, `tests/domain/interviews.test.ts`, `tests/features/choices.test.tsx`.

- [ ] **Step 1: One reading for a plan without a zone.** An import or Claude can write a deadline or an interview as `{ at: "2026-12-26T02:00:00", tz: "Asia/Seoul" }`. `byWords`, `timeOf` and `dayIn` read that time at home, `formatForHome` and `daysToDeadline` read it in UTC, so two pages would name two times. The record says itself which zone it means: its own `tz`, and home where it has none that a browser knows. `completeDeadline` already gives a bare date its end in that zone. It does the same for a time without a zone: `makeDeadline` with that time, in that zone, and `dateOnly` as it is stored. A time with "Z" or with an offset stays the same object. `formatForHome` asks it too, so that nobody has to think of it before.

| Stored | Home | `formatForHome` | `daysToDeadline`, `slotOf`, Due this week, the box in the drawer |
|---|---|---|---|
| `2026-12-26T02:00:00`, Asia/Seoul | America/Toronto | home "2026-12-25 (Fri) 12:00 EST", source "2026-12-26 (Sat) 02:00 GMT+9" | 2026-12-25T17:00:00.000Z |
| `2026-12-26T02:00:00`, no zone or "KST" | America/Toronto | home "2026-12-26 (Sat) 02:00 EST", no source | 2026-12-26T07:00:00.000Z |
| `2026-12-25T23:59:59`, Asia/Seoul, `dateOnly` | America/Toronto | home "2026-12-25 (Fri)" | the end of December 25 in Seoul |
| `2026-12-26T02:00:00Z` and `2026-12-26T02:00:00+09:00` | any | as before | as before, the same object |

  The words of the zones are those that the page writes today. What cannot be read stays as it is stored.
- [ ] **Step 2: A card stepped away and back is not saved.** On the board `DraftPlace` is the page and not a record, so a save of one card on its way makes `mayFollow` true for every other card. A card stepped by keys to another stage and back to its own is then saved without a change and jumps to the top of its column for a moment. The board keeps the past choices of each card itself (`moved.past`), so a drop-down that is given `moved` does not need the count of its page: `mayFollow` stays false there. In a drawer nothing changes.
  Failing test first, in the whole app: Baker, Miller and Cook in Saved, move Baker by a press while the storage waits, step Cook by keys to Preparing and back to Saved, then Enter. Nothing is written for Cook, the order in Saved stays Miller, Cook, and nothing reads Cook's record. The older test of a quick close and reopen in a drawer holds.
- [ ] **Step 3:** `tests/domain`, `tests/store`, `tests/ui`, `tests/features/choices.test.tsx`, typecheck, 0 patterns that explode in the changed files. Two commits: `fix(domain): read a plan without a zone in its own zone, everywhere` and `fix(board): leave a card alone that goes back to its stage`.

### Task 9zb: A choice counts for its job, and a day alone ends with its day

From the reviews of Task 9za. Step 2 of that task was wrong: it made the board forget a card's last choice once the board had been left. It is replaced here.

**Files.** Modify `src/ui/useChosen.ts`, `src/features/applications/KanbanBoard.tsx`, `src/domain/dates.ts`, `src/domain/interviews.ts`, `src/ui/ZonedTimeField.tsx`, `tests/features/choices.test.tsx`, `tests/domain/dates.test.ts`, `tests/domain/interviews.test.ts`, `tests/domain/agenda.test.ts`, the tests of the box for a round.

- [ ] **Step 1: Failing tests, in the whole app, on a storage whose saves wait.** Baker is moved from Saved to Applied. The board is left and opened again before that save has landed, so the card stands in Saved. It is stepped by keys to Preparing and back to Saved, then Enter. When all saves have landed, the job is stored in Saved. Nine rows: moved by the menu, by keys, by dragging; left for the table, for another page, for the job's own page and back. Also from the job's page to the board: a stage chosen in the drawer, then stepped back on the card before that save landed, and the other way round.
- [ ] **Step 2: Count by job, not by page.** `mayFollow` no longer asks for `moved`. The board puts each `MoveMenu` into a `DraftPlace` with the path of the job's own page (`/applications/<id>`), the place its drawer has already, so a choice counts for the job wherever it is made. The counting in `send` becomes `countAt(choosing, place, outcome)`, exported, and `onDrop` calls it too, because a dragged card goes past the drop-down. The test of Task 9za holds: while Baker is being saved, Cook, stepped away and back, is neither written nor read nor moved. The comment on `past` says how long it lives: as long as the board.
- [ ] **Step 3: One rule for a day alone.** A plan is a day alone when it is marked so (`dateOnly` is true) or has no time. Then it ends with that day in its own zone, whatever time stands in it, and `completeDeadline` gives it that end. One that has that end already, and one that cannot be read, stays the same object. `slotOf` keeps the mark of a round, which today it drops, so the words, the order, "Past" and Due this week say the same.

| Stored | Home | Words | Ends |
|---|---|---|---|
| `2026-12-30T00:00:00`, Asia/Seoul, `dateOnly` | America/Toronto | "2026-12-30 (Wed)" | 2026-12-30T14:59:59.999Z |
| `2026-12-29T15:00:00Z`, Asia/Seoul, `dateOnly` | America/Toronto | "2026-12-30 (Wed)" | 2026-12-30T14:59:59.999Z |
| `2026-12-30`, Asia/Seoul | America/Toronto | "2026-12-30 (Wed)" | 2026-12-30T14:59:59.999Z |
| `2026-12-30T02:00:00`, Asia/Seoul, no mark | America/Toronto | "2026-12-29 (Tue) 12:00 EST", there "2026-12-30 (Wed) 02:00 GMT+9" | 2026-12-29T17:00:00.000Z |

  The table holds for a deadline and for a round, on the Applications table, in Due this week, in the buckets of the interviews and in the drawer. The Applications table and Due this week put four deadlines of one day (one marked with midnight, one at 10:00, a bare date, one as the tracker writes it) into one order: 10:00 first.
- [ ] **Step 4: The box of a round that is a day alone.** `dayAloneOf(scheduledAt, homeTz)` in `interviews.ts` gives the day in the round's own zone, "" for one with a time. The box is empty for it, the line below names the day with ", no time given", and choosing another zone stores that day as a bare date in the new zone, never midnight as if somebody had named that time. `bucketFor` asks it too.
- [ ] **Step 5:** One test on `formatInstant` alone: `2026-12-26T02:00:00` in Asia/Seoul contains "02:00", with "Z" behind it "11:00". The test "leaves every other one as it is" keeps its rows for times, with `dateOnly: false`, and those that cannot be read.
- [ ] **Step 6:** `tests/domain`, `tests/store`, `tests/ui`, `tests/features`, typecheck, 0 patterns that explode. Two commits: `fix(board): count a choice for its job, wherever it is made` and `fix(domain): end a day alone with its day, however it is stored`.

### Task 9zc: The day the clocks change, and the last choice after the drawer

Two small corrections that the reviewers of Task 9zb tried in their copies. Touch nothing else.

**Files.** Modify `src/domain/dates.ts`, `src/ui/useChosen.ts`, `tests/domain/dates.test.ts`, `tests/domain/interviews.test.ts`, `tests/features/choices.test.tsx`.

- [ ] **Step 1: The end of a day comes from the day.** `makeDeadline` for a day alone makes the end from the day in its zone and not from the time that is stored: Luxon goes wrong by an hour beside a change of the clocks at midnight. Rows: `{ at: "2026-10-24T12:00:00Z", tz: "Atlantic/Azores", dateOnly: true }` reads "2026-10-24 (Sat)" as a deadline and as a round, and completing it twice changes nothing; the same for America/Havana, `2026-10-31T16:00:00Z`. Over the noon of every day of 2026 and 2027 in every zone that the runtime knows, words, `dayAloneOf` and the end name that day (a script of yours, not a test of minutes).
- [ ] **Step 2: The last choice counts.** Move a job on the board, open its drawer over the board and choose another stage, go back to the board, and step the card by keys back to the stage of its own first move, all before the first save lands: the last choice is written, and the job ends there with all three moves. Today it counts as "back at my own last move" and nothing is written. Each place remembers the outcome of the last choice beside the count, and a card follows when that is not its own.
- [ ] **Step 3: A test that is missing.** `dayAloneOf` of a marked round in a zone that no browser knows (`KST`) uses the home zone: a row that fails when the home zone is left out.
- [ ] **Step 4:** `tests/domain`, `tests/features/choices.test.tsx`, `tests/features/applications.test.tsx`, typecheck. Commit `fix(domain): take the end of a day from the day, and write the last choice after the drawer`.
