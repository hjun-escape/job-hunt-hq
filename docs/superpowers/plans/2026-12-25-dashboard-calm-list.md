# Dashboard Calm List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the wall of boxes on the dashboard with one calm list that names the next thing to do, lets a person finish it with one click and take it back, and gives all pages the same look.

**Architecture:** Every rule is a pure function in `src/domain` that takes records, settings and a clock and returns rows with their words. The page only lays those rows out and holds finished ones in place. Each button is one read-change-write through the per-document queue of `Repository`, and its Undo is a second one. Three lists on the page are open: later parts add their lines in one file, `src/features/dashboard/added.ts`.

**Tech Stack:** React 19, TypeScript (strict), luxon 3.7, plain CSS, esbuild, vitest with jsdom and Testing Library.

**Spec:** [2026-12-25-dashboard-calm-list-design.md](../specs/2026-12-25-dashboard-calm-list-design.md), "the design" below. The [mockup](../specs/2026-12-25-dashboard-calm-list-mockup.html) gives look, spacing and words. Read both. The design wins where they disagree. [Shared parts](../specs/2026-12-25-shared-parts.md), "the shared parts" below, goes before both. It comes with Task 1.

## Global Constraints

- Work in this worktree on `feat/dashboard-calm-list`. The task message gives its full path, and commands use full paths. Never `cd` to the main checkout or touch another worktree.
- No new dependency, and no change to `package.json`, `package-lock.json`, `tsconfig.json` or `CONTRIBUTING.md`: other open branches change them. README changes only in Task 22. The library is ES2022: no `Map.groupBy`, no `findLastIndex`.
- `src/domain` never reads the clock, the browser or the store. The clock comes in as `now: DateTime`.
- Days follow `usableZone(settings.homeTz)`, except that a deadline without a time belongs to the date written in it. Dates are read with `readDate`; one that cannot be read counts as no date and never crashes the page.
- Every button is one write through the queue, and so is its Undo.
- Whoever writes a step writes its text, its date and its waiting mark together. Whoever writes an applied date clears `appliedDayUnknown`.
- Values: 3 large tasks; Undo for 8 seconds, answered from 400 ms on; next days 1 to 6; interviews today to day 6, or else the next 5; 5 late on a phone; 10 rows of an opened line, or of a list over 12; no reply after 30 days; shares from 10 applied; long text over 44 characters; activity limit 200.
- Widths: side column from 1360 px, phone up to 720 px. No sideways scrolling from 320 to 1920 px. Rows at least 44 px high on a phone.
- Text contrast at least 4.5 to 1, control edges at least 3 to 1, in both themes. Movement only when the system allows it.
- **The mockup's names for colours are not the app's.** Wherever its lines move into a stylesheet (Tasks 10, 11 and 19), `--page` becomes `--bg`, `--hover` `--surface-2`, `--active` `--pressed`, `--line` `--border`, `--muted` `--text-muted`, `--on-accent` `--accent-text` and `--float` `--shadow`. The sizes `--fs-lead`, `--fs-title`, `--fs-section`, `--fs-body` and `--fs-small` keep their names and stand in `tokens.css` from Task 9 on. A variable without a value shows nothing and breaks nothing, so tests look for them in both stylesheets.
- Until Task 23 the app uses the system font and must look right with it.
- The repository is public: made-up names only. No em dash in new text.
- Keep every literal string that `mobileCascade.test.ts`, `tokens.test.ts`, `fieldNote.test.ts` and `boxesThatTakeNoChange.test.ts` in `tests/styles` look for. `app.css` keeps exactly one `@media (max-width: 720px)`, last in the file.
- **`tests/app/viewer.test.tsx` guards that a viewer changes nothing and is asked for nothing.** It walks over every control of every page, so most tasks from 10 on change it on purpose, in their own commit and as their text says. A control that only looks goes into `MAY`, one that only an editor has into `EDITOR` (Task 10). No walk and no check is taken out or made weaker.

**Run X** means `npx vitest run X --maxWorkers=2 --minWorkers=1`. The whole suite runs once, in Task 24. **Commit** means `npm run typecheck` without an error, `git add` of the task's files by name, and `git commit -m` with the message given. Test code leaves out its imports: names come from the files under test, `tests/domain/made.ts`, `tests/store/gatedDb.ts` (`heldDb`, `failingDb`) and `tests/app/openAt.tsx`.

The test code of Tasks 2 to 8, 10 to 18 and 20, and the older tests that they and Task 21 change, passed against one throwaway build of all of it. That build stood on the shared base as of c1e7b78, which holds its tasks 1 and 1b, with a stand-in for `changes.ts` and `json.ts`, and before a viewer could change nothing. The store part of Task 17 has since moved to Task 3 of the shared base, with its tests. If a test fails, suspect the new code first. Not tried: the tests of Tasks 9, 11b, 19 and 23; what was added once the shared base was finished, which is the tests with Auckland, a lost `offer`, odd ranks and a storage that fails, and every change to `viewer.test.tsx`; each task alone before the next ones; how the page looks, the font, and the browser checks. A line number is that of commit 6b1969b, so go by the name beside it.

## Review Focus

1. **Two clicks on one job, then Undo of the first**, also when the second is sent before the first is stored: the second stays (Task 7).
2. **The window crosses 1360 px, or midnight comes, while an Undo shows**: the row, its place, its Undo and the focus stay (Tasks 14 and 15).
3. **Imported records with values of the wrong kind or without their lists**, such as rank "3rd", length "one hour", applied date "12/20/2026", or an activity that is missing or a text: nothing crashes, and Undo loses nothing (Tasks 2, 3 and 7).
4. **Opening offline or on a slow connection**: an empty list from the cache holds nothing back and makes nothing read-only, and it is not called empty before the storage has said so. A job that was added meanwhile does not make the list whole, and no job is shown or added before its companies are there (Tasks 17 and 18). The end of a slow first save neither closes a second Add job form nor moves the person (Task 10).
5. **A browser that is not in English**: days still read "Mon, Dec 28", not "12월 28". Every test with `made.ts` runs with Korean as the default.
6. **Jobs whose day of applying is a guess or not known**, after an import: a guess says "about", an unknown day is named and never counted, and a date ends both (Tasks 5 and 7; for a typed one, the shared base).

## Decisions made here

1. A deadline without a time that is open past the end of its own day here names both days: "Closes Fri, Dec 25 at 02:59, end of Dec 24 in Los Angeles". On the day it closes here, it starts with "Closes at 02:59".
2. 23:59 is midnight at home and adds no words, also once it has passed. A deadline at 00:00 stands on the day before, which is its last one (Task 6d): "Closes at midnight that night", on the day itself "Closes at midnight tonight".
3. Deadlines of today that have all closed do not count as something due. A closed one is never large.
4. The deadline of a job past Applied reads "Deadline".
5. The clash words stand on every row they touch, as the design says; the mockup has them on the later one only. In a chain of overlaps, each group that is on at one moment has its own fact.
6. A job in progress that waits without a date is in two lines, "nothing planned" and "waiting past your date": the design defines both so.
7. In Easy to forget, a job still at Applied counts as in progress once it has an interview. By the words of the design it would be in no line at all.
8. An applied date that cannot be read counts as none. Mark applied keeps its text in the activity.
9. The large task is chosen again only when no Undo shows on the page. A line that opens stays while one of its rows is held.
10. The page has the mockup's skip link, which the design does not mention.
11. Below 375 px the menu has three items and "More": four do not fit at 13 px.
12. Names of buttons and messages add the role when the company has another open application.
13. "60 applied, day not known" is a line of its own right after "no reply". It holds the jobs that line would look at if it knew their day, and opens like the others.
14. A day that was worked out reads "Applied about 25 days ago", or "Applied a day or so ago" when that would be today or yesterday.
15. Emptying the box "Applied on" is no date. The shared base then sets `appliedDayUnknown` on a job that still counts as applied to and whose moves give no exact day, and clears it on any other. This plan leaves that as it is.
16. Two fields say whether a list has arrived: `fromServer`, which the shared parts name for every collection, and `fromCopy`, for records that this browser held as the page was opened. The records alone do not say it, because one that was just added is there too. The shared base builds them, because the new jobs list needs them too.
17. While the interviews have not arrived, Today says "No task is due today.", because it cannot know more.
18. Until the companies are there, the page shows no job at all. It would have to name twenty jobs by their role alone, and a press could mark the wrong one.

## Files

```
from the shared base:          src/domain/dates.ts, status.ts, stage.ts, appliedOn.ts, json.ts, changes.ts,
                               src/store/store.ts, sync.ts (whether a list has arrived)
src/domain/tasks.ts            steps and deadlines, the list each belongs to, closing words
src/domain/upcoming.ts         interviews ahead, their window, clashes
src/domain/today.ts            Today, the large task, Late, passed, Due next
src/domain/forget.ts           facts and Easy to forget
src/domain/stageCounts.ts      Applications by stage
src/domain/quickActions.ts     Mark applied, Done, Contacted
src/store/repository.ts        + quick, undoQuick
src/ui/useNow.ts, useMedia.ts, OpenDrawers.ts
src/app/AddJob.tsx, Menu.tsx, Shell.tsx
src/features/dashboard/        TodayTitle, hold.ts, useHold.ts, HoldButton, rows.ts, Row, lists,
                               added.ts, Facts, StartLines, Interviews, StageSection, DashboardPage
src/styles/tokens.css, app.css, dashboard.css, font.css
```

---

### Task 1: Start from the shared base

**Files:** None of its own.

The branch `feat/shared-base` builds what later tasks stand on, with its tests: how far a job is, the day of applying, words for days, the two new fields, the records for tests, and what an action changed. The fix that lets a viewer change nothing is in it too. Its plan, [2026-12-25-shared-base.md](2026-12-25-shared-base.md), gives every signature. This plan starts once the whole shared base is in. Later tasks use these names:

| File | Names |
|---|---|
| `src/domain/types.ts` | `Application.nextActionWaiting`, `Application.appliedDayUnknown` |
| `src/domain/dates.ts` | `dayIn`, `daysFrom`, `dayAsInstant`, `dayOf`, `dayLabel`, `placeOf` |
| `src/domain/status.ts` | `rankOf`, `listOf` |
| `src/domain/appliedOn.ts` | `AppliedOn`, `appliedOn(app, settings)`, `reachedApplied(app, settings)` |
| `src/domain/stage.ts` | `StageRules`, `stageRules`, `Progress`, `progressOf`, `Job`, `jobOf`, `byStage`, `byCompany`, `stepText`, `hasStep`, `isWaiting`, `highestRank(app, rules)` |
| `src/domain/funnel.ts` | `openStages(settings)`, `screenRate(apps, settings)` |
| `src/store/store.ts` | `StoreState.fromServer`, `StoreState.fromCopy`, `arrived(state, name)` |
| `src/domain/changes.ts` | `FieldChange`, `changeOf(before, after, fields)`, `takeBack(current, change)`, `STAGE_FIELDS`, `STEP_FIELDS` |
| `src/store/repository.ts` | `Repository.readOnly`: true without a storage, after it failed, and for a viewer |
| `tests/domain/made.ts` | `TZ`, `settings`, `now`, `at`, `app`, `step`, `onDay`, `atTime`, `round`, `person`, `records`, `stages`, `withoutApplied`, `appliedArchived` |

`now` is 2026-12-25 09:00 in Toronto, a Friday. `app(company, statusId = "saved", extra = {})` was added on 2026-12-01. An id is the name with every run of other characters as "-". The id of a round has its local time ("Noru-Bank-2026-12-28T16-00"), or is the company alone without one.

- [ ] **Step 1:** Run `git merge-base --is-ancestor feat/shared-base HEAD`. If it fails, run `git merge feat/shared-base`. Expected: no conflict, because this branch has changed only this plan and its design.
- [ ] **Step 2:** Look for each name of the table with `git grep`, and compare the signatures with that plan. If one is missing or different, stop and say so: it is not written a second time here.
- [ ] **Step 3:** Run `tests/domain`, `tests/styles` and `tests/app`. Expected: PASS. Nothing to commit beside the merge.

### Task 2: Steps and deadlines as tasks

**Files:** Create `src/domain/tasks.ts`, `tests/domain/tasks.test.ts`.

**Interfaces.** Uses from Task 1: `stageRules`, `progressOf`, `jobOf`, `byStage`, `byCompany`, `stepText`, `hasStep`, `isWaiting`, `dayIn`, `daysFrom`, `dayLabel`, `placeOf`. Produced:

```ts
type Records = Pick<RecordSets, "applications" | "companies" | "contacts" | "interviews">
type TaskList = "today" | "late" | "passed" | "next" | "later" | "undated"
interface Task {
  key: string;                            // "<application id>:deadline" or "<application id>:step"
  kind: "apply" | "deadline" | "step";    // "apply": the deadline of a job that is not applied
  job: Job; list: TaskList; text: string; day: ISODate | null; days: number | null;
  closes: string; closesAt: number;       // the words, and the moment in ms for sorting
  over: boolean; button: boolean;
}
tasksOf(records: Records, settings: Settings, now: DateTime): Task[]
ORDER: Record<TaskList, (a: Task, b: Task) => number>
lateWords(days: number): string    agoWords(days: number): string    aheadWords(days: number): string
```

- [ ] **Step 1: Write the failing test**

```ts
const APPLY = "Apply before the deadline";
const one = (extra: Partial<Application>, statusId = "saved", when = now, set = settings) =>
  tasksOf(records([app("Sable Media", statusId, extra)]), set, when).map((t) => [t.list, t.text, t.days, t.closes, t.button]);

it.each<[Partial<Application>, unknown[]]>([
  [step("Call back", "2026-12-24"), ["late", "Call back", -1, "", true]], [step("Call back", "2026-12-25"), ["today", "Call back", 0, "", true]],
  [step("Call back", "2026-12-31"), ["next", "Call back", 6, "", true]], [step("Call back", "2027-01-01"), ["later", "Call back", 7, "", true]],
  [step("Apply or skip"), ["undated", "Apply or skip", null, "", true]], [step("Call back", "12/20/2026"), ["undated", "Call back", null, "", true]],
  [step("  ", "2026-12-25"), ["today", "Next step, no text", 0, "", true]],
])("step %j", (extra, expected) => { expect(one(extra)).toEqual([expected]); });
it("leaves out waiting steps, closed jobs and empty steps", () => {
  expect([one(step("Wait", "2026-12-20", true)), one(step("Call back"), "rejected"), one(step(" "))]).toEqual([[], [], []]);
});
it("changes the day at midnight at home", () => {
  expect(["2026-12-25T23:59", "2026-12-26T00:00"].map((t) => one(step("x", "2026-12-25"), "saved", at(t))[0][0])).toEqual(["today", "late"]);
});

const seoul = onDay("2026-12-25", "Asia/Seoul"), angeles = onDay("2026-12-24", "America/Los_Angeles");
it.each<[string, Partial<Application>, string, unknown[]]>([
  ["a day at home, its last minute", onDay("2026-12-25"), "2026-12-25T23:59", ["today", APPLY, 0, "", true]],
  ["a day at home, the next day", onDay("2026-12-25"), "2026-12-26T00:00", ["passed", "Deadline passed", -1, "", true]],
  ["a time, the next day", atTime("2026-12-25T14:00"), "2026-12-26T09:00", ["passed", "Deadline passed", -1, "Closed at 14:00", true]],
  ["a time, still ahead", atTime("2026-12-25T14:00"), "2026-12-25T13:59", ["today", APPLY, 0, "Closes at 14:00", true]],
  ["a time that has come", atTime("2026-12-25T14:00"), "2026-12-25T14:00", ["today", APPLY, 0, "Closed at 14:00", true]],
  ["the first minute of tomorrow", atTime("2026-12-26T00:00"), "2026-12-25T09:00", ["next", APPLY, 1, "Closes at 00:00", true]],
  ["a day in Seoul", seoul, "2026-12-25T09:00", ["today", APPLY, 0, "Closes at 09:59, end of Dec 25 in Seoul", true]],
  ["a day in Seoul, over there", seoul, "2026-12-25T10:00", ["today", APPLY, 0, "Closed at 09:59", true]],
  ["a day in Los Angeles", angeles, "2026-12-24T09:00", ["today", APPLY, 0, "Closes Fri, Dec 25 at 02:59, end of Dec 24 in Los Angeles", true]],
  ["the same, after midnight here", angeles, "2026-12-25T01:00", ["today", APPLY, -1, "Closes at 02:59, end of Dec 24 in Los Angeles", true]],
  ["the same, closed this morning", angeles, "2026-12-25T09:00", ["today", APPLY, -1, "Closed at 02:59", true]],
  ["day 6", onDay("2026-12-31"), "2026-12-25T09:00", ["next", APPLY, 6, "", true]], ["day 7", onDay("2027-01-01"), "2026-12-25T09:00", ["later", APPLY, 7, "", true]],
])("deadline: %s", (_name, extra, when, expected) => { expect(one(extra, "saved", at(when))).toEqual([expected]); });
it("asks nothing at the Applied stage, and past it shows only what is ahead, without a button", () => {
  expect([one(onDay("2026-12-27"), "applied"), one({ ...onDay("2026-12-27"), appliedAt: "2026-12-20" }), one(atTime("2026-12-25T08:00"), "oa")]).toEqual([[], [], []]);
  expect(one(onDay("2026-12-27"), "oa")).toEqual([["next", "Deadline", 2, "", false]]);
});
it("has no button when the Applied stage is archived or deleted", () => {
  for (const set of [appliedArchived, withoutApplied]) expect(one(onDay("2026-12-25"), "saved", now, set)).toEqual([["today", APPLY, 0, "", false]]);
});
it("takes a deadline at noon in UTC for the moment it is, not for a day without a time", () => {
  const when = at("2026-12-25T10:00", "Pacific/Auckland"), set = { ...settings, homeTz: "Pacific/Auckland" };
  expect(one(atTime("2026-12-25T21:00", "Asia/Seoul"), "saved", when, set)).toEqual([["next", APPLY, 1, "Closes at 01:00", true]]);
});
it("counts in words, and survives a deleted company and stored values of the wrong kind", () => {
  expect([lateWords(-1), lateWords(-8), agoWords(0), agoWords(-1), agoWords(-6), aheadWords(0), aheadWords(1), aheadWords(6)]).toEqual(["1 day late", "8 days late", "today", "yesterday", "6 days ago", "today", "tomorrow", "in 6 days"]);
  const odd = app("a", "saved", { nextAction: 7 as never, nextActionDue: 20261225 as never, deadline: "soon" as never });
  const all = tasksOf({ ...records([odd]), companies: {} }, stages((l) => l.map((s) => ({ ...s, stageRank: "3rd" as never }))), now);
  expect(all.map((t) => [t.job.company, t.list, t.text])).toEqual([["?", "undated", "7"]]);
});
it("sorts the same whatever the order of the records, and keeps a stage in one piece when two have one rank", () => {
  const phoned = stages((l) => [...l, { id: "phoned", label: "Phoned", group: "open", stageRank: 4 }]);
  const apps = ["screening", "phoned", "screening", "phoned"].map((statusId, i) => ({ ...app("Sable Media", statusId, step(`Step ${i}`, "2026-12-20")), id: `a${i}` }));
  for (const list of [apps, [...apps].reverse()]) expect(tasksOf(records(list), phoned, now).sort(ORDER.late).map((t) => `${t.job.stage} ${t.key}`)).toEqual(["Phoned a1:step", "Phoned a3:step", "Screening a0:step", "Screening a2:step"]);
});
```

- [ ] **Step 2:** Run `tests/domain/tasks.test.ts`. Expected: FAIL, no module `tasks`.
- [ ] **Step 3:** Implement. The day of a deadline at home comes from `dayIn`: `dayOf` reads noon in UTC as a day without a time, as in an import. A deadline is over when `at <= now`. Over: `today` while its closing day at home is today, then `passed`. Not over: `today` up to day 0, then `next` or `later`. `button` of a deadline needs an `applied` stage that is open and not archived. `ORDER`: `today` open before closed, deadlines before steps, then by closing time, then stage; `late` by stage, then longest late; `passed` latest first; `next` and `later` by day, then as `today`; `undated` by stage. Each ends with `byCompany` and then the key, so the order never depends on storage. Closing words follow decisions 1 and 2. `agoWords` of a day still ahead gives `aheadWords`: a typed date can be wrong.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat(domain): list steps and deadlines as tasks, with the time a deadline closes`.

### Task 3: Interviews that are ahead

**Files:** Create `src/domain/upcoming.ts`, `tests/domain/upcoming.test.ts`.

**Interfaces, produced:**

```ts
interface Upcoming {
  id: string; job: Job; round: string; day: ISODate; dayLabel: string; days: number;
  time: string; clock: string;            // "Now" and "02:00"; the same until it has started
  now: boolean; there: { day: string; time: string; place: string } | null;   // day "" when it is the same day
  night: string; prepDone: number; prepTotal: number; start: number; end: number; clash: string;
}
roundEnd(i: Interview): number | null     // ms; 60 minutes without a usable length
interviewsAhead(records: Records, settings: Settings, now: DateTime): Upcoming[]   // open jobs only, by time
interviewWindow(all: Upcoming[]): { shown: Upcoming[]; heading: string; more: number; lastDay: string }
clashes(all: Upcoming[]): { ids: string[]; same: boolean; text: string }[]       // one for each largest set that is on at one moment
andList(names: string[]): string          // "a, b and c"
```

- [ ] **Step 1: Write the failing test**

```ts
const ahead = (rounds: Interview[], when = now, status = "interviewing") => interviewsAhead(records(["Noru Bank", "Fernway", "Clover Legal"].map((n) => app(n, status)), rounds), settings, when);
const noru = (local: string, extra: Partial<Interview> = {}, zone?: string) => round("Noru Bank", local, extra, zone);

it("leaves out rounds that are answered, without a readable time, or of a job that is closed or gone", () => {
  const rounds = [noru("2026-12-28T10:00", { outcome: "passed" }), round("Noru Bank"), { ...round("Noru Bank"), id: "odd", scheduledAt: "soon" as never }, round("Gone", "2026-12-28T10:00")];
  expect([ahead(rounds), ahead([noru("2026-12-28T10:00")], now, "rejected")]).toEqual([[], []]);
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
  expect(list.map((i) => i.clash)).toEqual(["Same time as Noru Bank, overlaps with Clover Legal", "Same time as Fernway, overlaps with Clover Legal", "Overlaps with Fernway, Noru Bank"]);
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
```

- [ ] **Step 2:** Run `tests/domain/upcoming.test.ts`. Expected: FAIL, no module `upcoming`.
- [ ] **Step 3:** Implement. The day of a round comes from `dayIn`, never from `dayOf`, which reads noon in UTC as a day without a time. `there` compares the two wall clocks, not the zone names. One that has started counts as day 0. The heading is "Next 7 days" when no listed round is later than day 6, else the words for the first one.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat(domain): list the interviews ahead, with both clocks and what they clash with`.

### Task 4: The plan of the day

**Files:** Create `src/domain/today.ts`, `tests/domain/today.test.ts`.

**Interfaces, produced:**

```ts
type DayPlan = Record<TaskList, Task[]> & {
  interviews: Upcoming[]; nothingDue: boolean; lead: Task | null;
  alsoPassed: boolean;      // a late job also has a passed deadline, so the folded line says "more"
}
dayPlan(tasks: Task[], ahead: Upcoming[], keepLead?: string | null): DayPlan
leadWords(task: Task, today: string): string
lateNote(task: Task, tasks: Task[], ahead: Upcoming[], today: string): string
```

`keepLead` left out chooses the large task, a key keeps that one while it is still there, `null` takes none.

- [ ] **Step 1: Write the failing test.** Its helper `plan(applications, interviews?, keepLead?)` runs `tasksOf`, `interviewsAhead` and `dayPlan` with `settings` and `now`. It returns `{ tasks, ahead, p }`, the company names of each list (`today`, `late`, `passed`, `next`, `later`, `undated`), and `lead: [company, leadWords(...)]` or null.

```ts
const x = (name: string, due?: string, status = "saved") => app(name, status, step("x", due));

it("puts today's deadlines first, the first to close on top, then steps by stage, and closed ones last", () => {
  const { today, p } = plan([x("Early", "2026-12-25"), x("Final", "2026-12-25", "final"), app("Midnight", "saved", onDay("2026-12-25")), app("Two", "saved", atTime("2026-12-25T14:00")), app("Closed", "preparing", atTime("2026-12-25T08:00"))]);
  expect([today, p.nothingDue, p.lead]).toEqual([["Two", "Midnight", "Final", "Early", "Closed"], false, null]);
});
describe("the one thing to do when nothing is due", () => {
  const late = [x("Saved", "2026-12-01"), x("Final", "2026-12-17", "final"), x("Longer", "2026-12-10", "final")];
  it("is the first late step: furthest stage, then the longest late", () => { expect(plan(late)).toMatchObject({ lead: ["Longer", "15 days late"], late: ["Final", "Saved"] }); });
  it("is else the next dated task, however far away, and leaves its own list", () => {
    expect(plan([x("a", "2026-12-27"), x("b", "2026-12-28")])).toMatchObject({ lead: ["a", "Next, Sun, Dec 27"], next: ["b"] });
    expect([plan([x("a", "2026-12-26")]).lead, plan([x("a", "2027-02-01")]).lead]).toEqual([["a", "Next, tomorrow"], ["a", "Next, Mon, Feb 1"]]);
  });
  it("is not taken while an interview today is not over, and stays the same while a row is held", () => {
    expect(plan(late, [round("Final", "2026-12-25T08:30")])).toMatchObject({ lead: null, late: ["Longer", "Final", "Saved"] });
    expect(plan(late, [], null)).toMatchObject({ lead: null, p: { nothingDue: true } });
    expect(plan(late, [], "Final:step")).toMatchObject({ lead: ["Final", "8 days late"], late: ["Longer", "Saved"] });
  });
  it("comes also when today's deadlines have all closed, and is never a passed deadline or a step with no date", () => {
    expect(plan([...late, app("Closed", "saved", atTime("2026-12-25T08:00"))])).toMatchObject({ today: ["Closed"], lead: ["Longer", "15 days late"] });
    expect(plan([app("a", "saved", onDay("2026-12-20")), x("b")])).toMatchObject({ lead: null, passed: ["a"], undated: ["b"] });
  });
});
it("does not count a passed deadline again when its job is late, also when that job is the large one", () => {
  const both = app("Both", "saved", { ...step("x", "2026-12-17"), ...onDay("2026-12-19") });
  expect(plan([both, app("Only", "saved", onDay("2026-12-18")), app("Newer", "saved", onDay("2026-12-20"))])).toMatchObject({ lead: ["Both", "8 days late"], late: [], passed: ["Newer", "Only"], p: { alsoPassed: true } });
});
it("says below a late step what else its job has", () => {
  const note = (extra: Partial<Application>, rounds: Interview[] = [], status = "saved") => { const { p, tasks, ahead } = plan([app("a", status, { ...step("x", "2026-12-17"), ...extra })], rounds); return lateNote(p.lead!, tasks, ahead, "2026-12-25"); };
  expect([note({}), note(onDay("2026-12-19")), note(onDay("2026-12-24")), note(onDay("2026-12-31"))]).toEqual(["", "Deadline passed 6 days ago", "Deadline passed yesterday", "Deadline Thu, Dec 31"]);
  expect([note(onDay("2026-12-26"), [round("a", "2026-12-28T10:00")]), note(onDay("2026-12-26"), [], "final")]).toEqual(["Deadline tomorrow. Interview Mon, Dec 28", ""]);
});
it("orders what is next by date, and what has no date by stage", () => {
  expect(plan([app("t", "saved", onDay("2026-12-25")), x("c", "2026-12-27"), x("b", "2026-12-27", "final"), app("a", "saved", onDay("2026-12-27")), x("n"), x("f", undefined, "final")])).toMatchObject({ next: ["a", "b", "c"], undated: ["f", "n"] });
});
```

- [ ] **Step 2:** Run `tests/domain/today.test.ts`. Expected: FAIL, no module `today`.
- [ ] **Step 3:** Implement. The large task is the first of `late`, then `next`, then `later`. The note uses only a deadline of kind `apply`, and the first interview of the job.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat(domain): choose the one thing to do today and sort the rest around it`.

### Task 5: Facts and Easy to forget

**Files:** Create `src/domain/forget.ts`, `tests/domain/forget.test.ts`.

**Interfaces, produced:**

```ts
type QuietId = "fresh" | "planned" | "past" | "noTime" | "waits" | "noReply" | "dayUnknown"      // the calm list's own lines, in their order
interface QuietRow { key: string; job: Job; words: string; interviewId?: string; step?: string }   // step: only in "waits"
interface QuietLine { id: QuietId; text: string; rows: QuietRow[] }
quietText(id: QuietId, n: number): string
quietLines(records: Records, settings: Settings, now: DateTime, tasks: Task[], ahead: Upcoming[]): QuietLine[]   // only lines with rows
interface DayFact { key: string; label: string; strong: string; rest: string; warn: boolean;
  to: { applicationId: string } | { interviewId: string } | "interviews" | "people" }
facts(settings: Settings, ahead: Upcoming[], planned: QuietRow[]): DayFact[]
```

`QuietId` names this page's own lines only. Lines of other parts are not added here but on the page, as `ForgetLine` (Task 15): some of them read private records that this file cannot see.

- [ ] **Step 1: Write the failing test.** Its helper `look(applications, interviews?, set = settings)` returns `lines`, each `[text, "company: words", ...]`, and `facts`, each `label: strong + rest`.

```ts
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
it("names past rounds with no result, unless the job is waiting or closed, and rounds with no time", () => {
  const rounds = [round("a", "2026-12-23T10:00"), round("a", "2026-12-25T07:59"), round("a", "2026-12-25T08:01"), round("w", "2026-12-20T10:00"), round("a", "2026-12-19T10:00", { outcome: "passed" }), round("a"), round("Gone"), round("Shut", "2026-12-20T10:00"), round("Shut")];
  expect(look([on("a", "oa", "2026-12-20", step("x", "2026-12-28")), on("w", "oa", "2026-12-20", step("Wait", "2026-12-30", true)), on("Shut", "rejected", "2026-12-20")], rounds).lines)
    .toEqual([["2 past interviews with no result", "a: System design, today", "a: System design, 2 days ago"], ["1 interview with no time yet", "a: System design"]]);
});
it("names a waiting step past its date, and one with no date unless the job is at the Applied stage", () => {
  const w = (name: string, due?: string, status = "applied") => on(name, status, "2026-12-20", step("Wait", due, true));
  expect(look([w("One", "2026-12-24"), w("Eight", "2026-12-17"), w("Today", "2026-12-25"), w("None"), w("Odd", "soon", "oa"), app("Referral", "saved", step("Wait", undefined, true))]).lines).toContainEqual(["4 waiting past your date", "Eight: 8 days past", "One: 1 day past", "Odd: No date", "Referral: No date"]);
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
    ["a waiting step past its date", step("Wait", "2026-12-20", true), [], ["1 waiting past your date"]], ["a step with no date", step("x"), [], ["1 with no reply for over 30 days"]], ["a waiting step with no date", step("Wait", undefined, true), [], ["1 with no reply for over 30 days"]],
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
    "Negotiating: Oakline, Data Engineer. Nothing planned yet.", "Offer: Fernway, Data Engineer. Nothing planned yet.", "Interview: Noru Bank, Mon, Dec 28 at 02:00, late Sunday night (16:00 in Seoul). No prep yet.",
    "Same time: Clover Legal and Noru Bank are both at 16:00 on Fri, Dec 25.", "Overlap: Noru Bank at 02:00 and Clover Legal at 02:30 overlap on Mon, Dec 28.",
  ]);
  expect(look([app("a", "final")], [round("a", "2026-12-25T16:00")]).facts).toEqual([]);
  expect(look([app("Oakline", "negotiating")], [], stages((l) => l.filter((s) => s.id !== "offer"))).facts).toEqual([]);
  expect(look([app("Oakline", "negotiating")], [], stages((l) => l.map((s) => (s.id === "offer" ? { ...s, group: "lost" as const } : s)))).facts).toEqual([]);
});
```

- [ ] **Step 2:** Run `tests/domain/forget.test.ts`. Expected: FAIL, no module `forget`.
- [ ] **Step 3:** Implement. Row keys end in `:` and the line's id. Lines with a time sort by it, past rounds latest first and the others longest first, then by stage. "Not applied yet" lists what was added last first. "No deadline" means no readable one. The day comes from `appliedOn(app, settings)` alone: with `about` the words are those of decision 14, with `unknown` the job goes from "no reply" into "applied, day not known" (decision 13), whose rows need no words, and in "in progress" it reads "Applied, day not known". In these lines a job at the Applied stage with any interview record counts as in progress (decision 7). There is no offer fact without the stage `offer`, nor while it is a lost one: `stageRules().offer` gives that one too. The interview fact looks only after today, because today's stand above it. The clash facts look at all.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat(domain): find what is easy to forget and what could change the day`.

### Task 6: Applications by stage

**Files:** Create `src/domain/stageCounts.ts`, `tests/domain/stageCounts.test.ts`.

**Interfaces, produced:**

```ts
interface StageCount { id: string; label: string; now: number; got: number; share: number | null }   // share in whole percent
interface SplitRow { id: string; label: string; size: number; stages: StageCount[] }
shownStages(apps: Application[], settings: Settings): StatusEntry[]
stageCounts(apps: Application[], stages: StatusEntry[], settings: Settings): StageCount[]
splitBy(apps: Application[], settings: Settings, by: "channel" | "resume", assets: Record<string, AssetDoc>): SplitRow[]
stageSentence(apps: Application[], settings: Settings): string
```

- [ ] **Step 1: Write the failing test**

```ts
const many = (n: number, status: string, extra: Partial<Application> = {}) => Array.from({ length: n }, (_, i) => app(`${status} ${i}`, status, extra));
const count = (apps: Application[], set: Settings = settings) => Object.fromEntries(stageCounts(apps, shownStages(apps, set), set).map((s) => [s.id, [s.now, s.got, s.share]]));

it("counts who is there, who got this far, and from ten up the share of those that got to Applied", () => {
  const got = count([...many(5, "saved"), ...many(6, "applied"), ...many(3, "screening"), ...many(1, "rejected", { maxStageRank: 7 })]);
  expect([got.saved, got.applied, got.screening, got.final, got.offer]).toEqual([[5, 15, null], [6, 10, null], [3, 4, 40], [0, 1, 10], [0, 0, null]]);
  expect(count([...many(6, "applied"), ...many(3, "screening")]).screening).toEqual([3, 3, null]);
  expect(count(many(1, "saved", { maxStageRank: "3rd" as never })).saved).toEqual([1, 1, null]);
});
it("goes by the stages a job was at, with their ranks of today, and by no rank of a lost stage", () => {
  const to = (job: Application, id: string, set = settings) => applyStatusChange(job, findStatus(set, id) as StatusEntry, "2026-12-20T15:00:00.000Z");
  const asked = stages((l) => [...l.map((s) => (s.stageRank >= 3 ? { ...s, stageRank: s.stageRank + 1 } : s)), { id: "asked", label: "Referral asked", group: "open", stageRank: 3 }]);
  const noShow = stages((l) => [...l, { id: "noShow", label: "No show", group: "lost", stageRank: 9 }]);
  const got = (job: Application, set = settings) => { const c = count([job], set); return [c.saved, c.applied, c.screening].map(([, n]) => n); };
  expect(got(to(app("a", "applied"), "rejected"), asked)).toEqual([1, 1, 0]);
  expect(got(to(app("a", "screening", { maxStageRank: undefined }), "rejected"))).toEqual([1, 1, 1]);
  expect(got({ ...to(app("a"), "noShow", noShow), maxStageRank: 9 }, noShow)).toEqual([1, 0, 0]);
});
it("reads a rank that is a text as its number, and one that is missing or no number as 0", () => {
  const set = stages(() => [1, "soon", "2", undefined, 10].map((stageRank, i) => ({ id: `s${i}`, label: `Stage ${i}`, group: "open" as const, stageRank: stageRank as number })));
  const jobs = [0, 1, "2", 10, "soon", undefined].map((maxStageRank, i) => ({ ...app(`a${i}`, "s1"), maxStageRank: maxStageRank as number }));
  expect(stageCounts(jobs, openStages(set), set).map((s) => [s.id, s.got])).toEqual([["s1", 6], ["s3", 6], ["s0", 3], ["s2", 2], ["s4", 1]]);
});
it("shows an archived stage only while a job is in it, and shares of all when Applied was deleted", () => {
  expect(Object.keys(count(many(1, "saved"), appliedArchived))).not.toContain("applied");
  expect(count([...many(9, "applied"), ...many(1, "screening")], appliedArchived)).toMatchObject({ applied: [9, 10, null], screening: [1, 1, 10] });
  expect(count([...many(9, "saved"), ...many(1, "screening")], withoutApplied)).toMatchObject({ saved: [9, 10, 100], screening: [1, 1, 10] });
});
it("gives one row for each channel or resume, the largest first", () => {
  const assets = { r1: buildAsset({ kindId: "resume", name: "Backend resume" }, "r1", "2026-12-01T00:00:00.000Z") };
  const channelId = "linkedin", apps = [...many(2, "applied", { resumeAssetId: "r1", channelId }), app("gone", "applied", { resumeAssetId: "r9", channelId }), ...many(3, "screening", { channelId: "referral" })];
  const rows = (by: "channel" | "resume") => splitBy(apps, settings, by, assets).map((r) => [r.label, r.size, r.stages.find((s) => s.id === "screening")?.got]);
  expect([rows("resume"), rows("channel")]).toEqual([[["No resume linked", 3, 3], ["Backend resume", 2, 0], ["Deleted resume", 1, 0]], [["LinkedIn", 3, 0], ["Referral", 3, 3]]]);
});
it("ends with how many are open and how the others closed", () => {
  expect(stageSentence([...many(2, "saved"), ...many(4, "rejected"), ...many(1, "accepted"), ...many(3, "ghosted")], settings)).toBe("2 open, 8 closed: 1 accepted, 4 rejected, 3 ghosted.");
  expect(stageSentence([...many(2, "saved"), ...many(1, "gone")], settings)).toBe("2 open, 1 at a deleted stage.");
});
```

- [ ] **Step 2:** Run `tests/domain/stageCounts.test.ts`. Expected: FAIL, no module `stageCounts`.
- [ ] **Step 3:** Implement. `got`, and the number that got to Applied, count by `highestRank(app, rules)` of `stage.ts` and never read `maxStageRank` themselves. The order comes from `openStages` in `funnel.ts`, and a rank is read with `rankOf`. A stage nobody got to has no share. Each row of a split takes its share of its own applied ones. Applications at a stage that is no longer in the list are named.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat(domain): count applications by stage, with shares of those applied`.

### Task 6b: Deadlines and interviews as a person reads them

**After Tasks 2 to 5,** whose reviewers met these. The design has the rules.

**Files:** Modify `src/domain/tasks.ts`, `src/domain/upcoming.ts`, `src/domain/today.ts`, `src/domain/forget.ts` and their four test files.

- [ ] **Step 1: Deadlines, failing tests first.** Home is Toronto unless a row says otherwise.
  - Closed today: the text is "Deadline passed" and not "Apply before the deadline", and list, button and "Closed at 14:00" stay. The rows of Task 2 for that change on purpose.
  - `atTime("2026-12-26T00:00")`: on Dec 24 it is next and "Closes at 00:00"; on Dec 25 it is in Today from the morning on and "Closes at midnight tonight"; on Dec 26 it is passed. `day` stays Dec 26 (Task 6d changes that and the words).
  - An open deadline stands in Today when the day at home on which it closes is today, whatever day it names: home Pacific/Pago_Pago, Dec 26 in Kiritimati, at 09:00 on Dec 25: Today, "Closes at 22:59, end of Dec 26 in Kiritimati".
  - The note under a late step goes by the list of the deadline: an open one in Today is "Deadline today", also when its day is tomorrow.
  - "Days ago" of a closed deadline counts from the day at home on which it closed, in the note and in the row: Dec 24 in Los Angeles closes on Dec 25 at 02:59 in Toronto, so on Dec 26 both say "yesterday". `Task` gets a field for that day.
- [ ] **Step 2: Clashes, failing tests first.**
  - Three rounds of one application at 10:00, 10:45 and 11:30 without a length: no clash. With 60 stored at the first: it overlaps with the second. A round of another application at 10:30 with 15 minutes stored overlaps with the first only, and without a length with the second too. Two rounds of one application at the same minute are a clash. Whether a round is over goes by `roundEnd` as before; only `end` of an `Upcoming` is the earlier one.
  - Two roles at Noru Bank at 14:00: "Noru Bank, Data Engineer and Noru Bank, Product Manager are both at 14:00 on Mon, Dec 28.", and the row says "Same time as Noru Bank, Product Manager". The same role with two kinds of round names the kind in place of the role. Where the kind is the same too: "Noru Bank, System design stands twice at 14:00 on Mon, Dec 28.", and the rows say "Same time as another System design". A row names nobody twice, also when one overlaps and one starts with it.
- [ ] **Step 3: The list, failing tests first.** One round on Dec 28 and five on Jan 20: all six are shown and `more` is 0. One of them on Jan 21: `more` is 1 and `lastDay` "Wed, Jan 20".
- [ ] **Step 4: A result that is missing** (undefined, null or an empty text) counts as pending, by one function `isPending(interview)` in `upcoming.ts` that Task 5's line of past interviews uses too. Any other text is a result.
- [ ] **Step 5: What is planned, failing tests first.** A round without a result that is not over, or has a day ahead and no time, or no time at all, is a plan for its job. So the job is in neither of the two lines "nothing planned", and an offer with such a round has no "Nothing planned yet.":
  - `look([app("Fernway", "saved")], [round("Fernway", "2026-12-28T10:00")])` has no line. With a round that is over, or has a result, "1 not applied yet, nothing planned" stays.
  - A round stored as the bare date "2026-12-28" stands in "interview with no time yet" as "System design, Mon, Dec 28".
  - Rows of Task 5 in which one job stands both in "nothing planned" and in "no time yet" change on purpose.
- [ ] **Step 6: Words of the facts and lines, failing tests first.**
  - `clashes` returns `strong` (the names) and `rest`, and `text` is both together. `forget.ts` no longer searches the sentence. "Noru Bank, System design" is bold and " stands twice at 14:00 on Mon, Dec 28." is not.
  - The interview fact adds the role when its company stands more than once among the interviews ahead and the offers with nothing planned: "Noru Bank, Product Manager, Mon, Dec 28 at 10:00."
  - `upcoming.ts` exports the one function that names a kind of round; `forget.ts` drops its copy.
  - A guessed applied day more than one day ahead reads "Applied, day not known", not "Applied a day or so ago".
- [ ] **Step 7: Rows that were missing.** Each fails when its rule is broken:
  - `today.test.ts`: `next` and `later` are ordered by date with names that run against the dates (b on Dec 28, a on Dec 30, c on Dec 26 gives c, b, a), and the first of them is the large one. The kept key of a task that is not late stays large. After Done on "Ada:step" her deadline does not become large. A second role at one company keeps its own passed deadline, and a late step names no deadline and no interview of another role.
  - `forget.test.ts`: a round of 180 minutes that began at 07:30 is no past interview at 09:00; a round without a time of a waiting job is listed; so is a past round of a job that is not applied; a step's day counts at home and not in UTC.
  - `upcoming.test.ts`: rounds of a job at "accepted" and at a stage that is gone are not listed. A round with a zone that does not exist takes the home zone where that is not the browser's: the test takes Asia/Seoul as home, or Asia/Tokyo where the browser is in Seoul.
- [ ] **Step 8:** `tests/domain` passes, and `npm run typecheck`. Commit `fix(domain): say deadlines and clashes as a person reads them`.

### Task 6c: Shares and names as a person reads them

**After Task 6,** whose reviewers met these.

**Files:** Modify `src/domain/stageCounts.ts`, `tests/domain/stageCounts.test.ts`.

**Interfaces, produced for Task 16:** `shareWords(share: number): string` and `shareOf(settings: Settings): "of those that applied" | "of all"`. `StageCount` stays as it is.

- [ ] **Step 1: Failing tests.**
  - 200 at Applied and one at Offer: `share` is 0 there, and `shareWords(0)` is "under 1%". `shareWords(40)` is "40%". One at Applied and 250 at Screening: `share` is 99 and not 100, because one did not get there. Ten at Screening and nobody else: 100.
  - `shareOf(settings)` is "of those that applied", also while Applied is archived, and "of all" when it was deleted.
  - `stageSentence` makes only the first letter small, and none when the second letter is a capital too: a stage "Closed by HR" gives "closed by HR", one named "OA failed" stays.
  - Two jobs at a stage stored without a group: "0 open, 2 closed: 2 exam." (from Task 6e on "Exam 2", or as the stage is written)
- [ ] **Step 2:** FAIL, but for the last row, which must fail when such a job counts as open too, or as one at a deleted stage.
- [ ] **Step 3:** Implement, PASS, `npm run typecheck`. Commit `fix(domain): say small shares and stage names as a person reads them`.

### Task 6d: The last day on which something can be sent, and the rest of the reviews

**After Tasks 6b and 6c and the merge of the shared base** with `completeDeadline`, `slotOf` and `bySlot`. The design has the rules.

**Files:** Modify `src/domain/tasks.ts`, `src/domain/today.ts`, `src/domain/upcoming.ts`, `src/domain/forget.ts`, `src/domain/stageCounts.ts` and their five test files.

**Interfaces:** no name changes. `Task.day` and `Task.days` of a deadline go by the earlier one of the day it names and the last day at home on which it is open (`closesOn`).

- [ ] **Step 1: The day of a deadline, failing tests first.** Home is Toronto unless a row says otherwise.
  - `atTime("2026-12-26T00:00")`: on Dec 20 it is next, `day` is "2026-12-25", `days` 5 and `closes` "Closes at midnight that night"; on Dec 24 `days` is 1 and the note under a late step says "Deadline tomorrow"; on Dec 25 it is in Today with `days` 0 and "Closes at midnight tonight"; on Dec 26 it is passed, "Closed at midnight", and closed yesterday. As the large task on Dec 20: "Next, Fri, Dec 25". `atTime("2026-12-26T00:30")` on Dec 25: next, and "Closes at 00:30".
  - The end of Dec 26 in Kiritimati, home Pacific/Pago_Pago: on Dec 20 `day` is "2026-12-25" and the words are "Closes at 22:59, end of Dec 26 in Kiritimati", without a day of their own.
  - The end of Dec 24 in Los Angeles keeps `day` "2026-12-24", and before that day it still reads "Closes Fri, Dec 25 at 02:59, end of Dec 24 in Los Angeles".
  - For 500 made-up deadlines in ten zones and homes: no open one has a `day` after its `closesOn`, and none in Today has `days` above 0.
- [ ] **Step 2: Interviews, failing tests first.**
  - One application at 09:30 and 10:00 without lengths, seen at 10:16: the first shows "09:30" and its `now` is false, the second shows "Now". Both stay in the list, the first until 10:30.
  - A round stored as the bare date "2026-12-24", seen on Dec 25: no "interview with no time yet", but one of the "past interviews with no result", "System design, yesterday", unless the job waits. With the zone Asia/Seoul and the date "2026-12-25" it is over in Toronto from 10:00 on Dec 25, and then reads "System design, today". `upcoming.ts` and `forget.ts` ask `slotOf` and do not work this out by themselves.
  - Rows of a clash: "Same time as Noru Bank, Data Engineer and Noru Bank, Product Manager", "Overlaps with Fernway and Noru Bank", "Same time as Noru Bank, overlaps with Clover Legal". Rows of Tasks 3 and 6b that joined names by a comma change on purpose. The kind with the id `other` reads "Same time as another interview", and "Noru Bank, interview stands twice at 14:00 on Mon, Dec 28."; `round` of an `Upcoming` keeps the label.
  - The interview fact adds the role only when another **job** of its company is among the interviews ahead or the offers with nothing planned. Two rounds of one job give no role, so the rows that Task 6b changed for this alone go back.
- [ ] **Step 3: Applications by stage, failing tests first.**
  - A closed stage in a sentence gets a small first letter only when a small letter follows it directly and no later word has a capital with a small letter behind it: "closed by HR", "no reply", "(no reply)", and "élimé" for "Élimé". These stay as they are: "OA failed", "Offer Declined", "Closed by Google", "A사 탈락", "I withdrew", "Q4 freeze".
  - 23 of 40 is 58, since the share is `(got * 100) / base`. A stage with neither a label nor a text as id does not make the sentence throw.
- [ ] **Step 4: Rows that were missing.** Each fails when its rule is broken: two deadlines that closed at the same moment stand by name; two alike rounds at Fernway and one at Noru Bank give "Fernway, System design (twice) and Noru Bank are all at 14:00 on Mon, Dec 28."; a round with neither a result nor a time gives only "1 interview with no time yet", for a job at Saved and at Online assessment.
- [ ] **Step 5:** FAIL first, then implement. `tests/domain` passes with `TZ` set to America/Toronto, Asia/Seoul and UTC, and `npm run typecheck`. Commit `fix(domain): put a deadline on the last day on which it is open`.

### Task 6e: Names in a sentence as the person wrote them

**After Task 6d.** Its reviewers found names that a sentence spoils, because it takes them apart or changes their letters. So the sentences change and no rule about letters is added.

**Files:** Modify `src/domain/stageCounts.ts`, `src/domain/upcoming.ts`, `src/domain/tasks.ts` and their tests.

- [ ] **Step 1: The closed stages, failing tests first.** `stageSentence` gives "79 open, 61 closed: Rejected 41, Withdrawn 7, Ghosted 13.", each name as it is stored and the count behind it. `inSentence` goes away with its tests. Rows: "1차 면접 탈락" and "2차 탈락" give "0 open, 5 closed: 1차 면접 탈락 2, 2차 탈락 3."; "PhD required", "google said no" and "No reply, 2 months" stand as they are; "0 open, 1 at a deleted stage" stays.
- [ ] **Step 2: The names in a clash, failing tests first.** What stands behind a company stands in brackets, in rows and in facts:
  - "Same time as Fernway, Noru Bank (Data Engineer) and Noru Bank (Product Manager)"; "Clover Legal, Fernway, Noru Bank (Data Engineer) and Noru Bank (Product Manager) are all at 14:00 on Mon, Dec 28."; "Noru Bank (System design) stands twice at 14:00 on Mon, Dec 28."; "Fernway (System design, twice) and Noru Bank are all at 14:00 on Mon, Dec 28."; where the starts differ, "Noru Bank (Data Engineer) at 14:00 and Noru Bank (Product Manager) at 14:30 overlap on Mon, Dec 28." and "Fernway (System design, twice) at 14:00". `strong` is the names as before.
  - A round without a kind is "interview" in a sentence, like one of the kind Other: "Same time as another interview". Both together at Fernway beside one at Noru Bank: "Fernway (interview, twice)". `round` stays "Interview".
  - The row that was missing: one round of two hours at Fernway over System design at 14:15 and Behavioral at 15:00 for one job at Noru Bank reads "Overlaps with Noru Bank (System design) and Noru Bank (Behavioral)". It fails when `isAlike` does not compare the kind.
- [ ] **Step 3: "Now", failing tests first.** One application: 09:00 with 240 minutes, 09:30 with 45, 11:00 with 45. At 09:10 the first says "Now", at 09:40 only the second, at 10:20 the first again, at 11:10 only the third, at 12:30 the first. At 09:30 and 10:00 without lengths, seen at 10:16: only the second, as before; with 15 minutes stored at the second, seen at 10:20: no row says "Now", and the first is listed until 10:30 as before. A round is on until its `end`.
- [ ] **Step 4: The end of a day on which the clocks go back at midnight, failing tests first.** A deadline for the day 2027-10-30 in Atlantic/Azores, at home there: on that day it is in Today, `day` is "2027-10-30", `closes` is "" and it is passed on the next day. The same for 2027-11-06 in America/Havana, seen from Toronto. For every zone of `Intl.supportedValuesOf("timeZone")` and the days on which its clocks change in 2027 the closing equals `makeDeadline(day, zone, true).at`.
- [ ] **Step 5:** FAIL first, then implement. `tests/domain` passes with `TZ` set to America/Toronto, Asia/Seoul and UTC, and `npm run typecheck`. Commit `fix(domain): leave names in a sentence as the person wrote them`.

### Task 6f: What stands behind a name stands in brackets

**After Task 6e.** Its reviewers read the sentences with names as people write them. One rule for all of them now: what a sentence adds behind a name stands in brackets, whether it is a count, a role or a kind.

**Files:** Modify `src/domain/stageCounts.ts`, `src/domain/upcoming.ts`, `src/domain/forget.ts`, `src/domain/interviews.ts` and their tests.

- [ ] **Step 1: Failing tests first.**
  - `stageSentence`: "79 open, 61 closed: Rejected (41), Withdrawn (7), Ghosted (13).", "0 open, 5 closed: 1차 면접 탈락 (2), 2차 탈락 (3).", "0 open, 7 closed: Out in round 2 (3), No reply, 2 months (4)." A count of 1 is there too: "Rejected (1)".
  - The facts about an offer and the next interview: "Offer: Fernway (Data Engineer). Nothing planned yet.", "Interview: Noru Bank (Product Manager), Mon, Dec 28 at 10:00. No prep yet.", without a role as before. No sentence has two full stops: "Offer: Sable, Inc. Nothing planned yet.", and with a role "Offer: Sable, Inc. (Engineer, Payments). Nothing planned yet."
  - A kind with the id `other` is "interview" in a sentence only while its label is "Other", in any case, or empty. Renamed to "Coffee chat" it is "Noru Bank (Coffee chat)". A kind whose label is "Interview", in any case, counts as the same as no kind: "Fernway and Noru Bank (interview, twice) are all at 14:00 on Mon, Dec 28."
  - `bucketFor`: at home in Atlantic/Azores, at 23:30 on 2027-10-30, a round at 00:30 on the next day is not in `today`, and at 23:30 on the last evening of a week on which the clocks go back a round at 00:30 on the next day is not in `thisWeek`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** The end of a day or a week is taken from its start. The comment above `andList` says what stays: three names or more, of which one has a comma of its own, read as one more name.
- [ ] **Step 4:** `tests/domain` with `TZ` set to America/Toronto, Asia/Seoul and UTC, `tests/features` once, and `npm run typecheck`. Expected: PASS. Commit `fix(domain): put in brackets what a sentence adds behind a name`.

### Task 7: Mark applied, Done, Contacted and Undo as single writes

**Files:** Create `src/domain/quickActions.ts`, `tests/domain/quickActions.test.ts`, `tests/store/quick.test.ts`. Modify `src/store/repository.ts` (after `logActivity`).

**Interfaces.** Uses from Task 1: `changeOf`, `takeBack`, `FieldChange`, `STAGE_FIELDS`, `STEP_FIELDS`. Nothing here takes a change back by itself. Produced:

```ts
// quickActions.ts; null: the record is no longer the one the person saw
markApplied(app: Application, settings: Settings, now: string): Application | null
finishStep(app: Application, seen: { text: string; due: string }, now: string): Application | null
markContacted(contact: Contact, seen: string, settings: Settings, now: string): Contact | null
// Repository. fields: STAGE_FIELDS for Mark applied, STEP_FIELDS for Done, ["lastContactedAt"] for Contacted
quick<K extends "applications" | "contacts">(collection: K, id: string, fields: readonly (keyof EntityMap[K])[],
  act: (current: EntityMap[K], settings: Settings, now: string) => EntityMap[K] | null): Promise<FieldChange>
undoQuick(collection: "applications" | "contacts", id: string, change: FieldChange): Promise<void>
```

`seen` holds `stepText(app)` and `rawDate(app.nextActionDue)`, or `rawDate(contact.lastContactedAt)`, as they were on the page.

- [ ] **Step 1: Write the failing test of the rules**

```ts
/** 01:30 in UTC is still the evening of December 25 in Toronto. */
const NOW = "2026-12-26T01:30:00.000Z", LATER = "2026-12-26T01:31:00.000Z";
const sable = app("Sable Media", "preparing", { ...onDay("2026-12-25"), ...step("Tailor resume", "2026-12-17") });
const seen = { text: "Tailor resume", due: "2026-12-17" };
const applied = markApplied(sable, settings, NOW) as Application;
/** What Undo makes of the record as it is by then. */
const undo = <T extends object>(before: T, after: T, fields: readonly (keyof T)[], current = after) => takeBack(current, changeOf(before, after, [...fields]));

it("Mark applied writes the stage, today at home, the highest stage and one entry, and leaves the step", () => {
  expect(applied).toEqual({ ...sable, statusId: "applied", appliedAt: "2026-12-25", maxStageRank: 3, updatedAt: NOW, activity: [{ at: NOW, type: "status", from: "preparing", to: "applied" }] });
  expect(markApplied({ ...sable, maxStageRank: 7 }, settings, NOW)?.maxStageRank).toBe(7);
  expect(markApplied({ ...sable, appliedAt: "12/20/2026" }, settings, NOW)?.activity[0].text).toBe('Applied date was "12/20/2026"');
  expect(markApplied({ ...sable, activity: undefined as never }, settings, NOW)?.activity).toHaveLength(1);
  expect(Object.keys(markApplied({ ...sable, appliedDayUnknown: true }, settings, NOW) ?? {})).not.toContain("appliedDayUnknown");
});
it("Mark applied does nothing to a job that is past Applied, dated or closed, nor without an Applied stage in use", () => {
  for (const extra of [{ statusId: "screening" }, { appliedAt: "2026-12-20" }, { statusId: "withdrawn" }]) expect(markApplied({ ...sable, ...extra }, settings, NOW)).toBeNull();
  for (const set of [withoutApplied, appliedArchived]) expect(markApplied(sable, set, NOW)).toBeNull();
});
it.each([["Tailor resume", "2026-12-17", "Done: Tailor resume, due 2026-12-17"], ["", "2026-12-17", "Done: step due 2026-12-17"], ["Apply or skip", undefined, "Done: Apply or skip"], ["Call back", "next week", "Done: Call back, due next week"]])
  ("Done clears %j due %s with its waiting mark, and notes both", (text, due, note) => {
    const { nextAction, nextActionDue, nextActionWaiting, activity } = finishStep(app("Sable Media", "preparing", step(text, due, true)), { text, due: due ?? "" }, NOW) as Application;
    expect([nextAction, nextActionDue, nextActionWaiting, activity]).toEqual([undefined, undefined, undefined, [{ at: NOW, type: "note", text: note }]]);
  });
it("Done and Contacted do nothing when the record is no longer the one that was shown", () => {
  expect([finishStep({ ...sable, nextAction: "Call back" }, seen, NOW), finishStep(app("Sable Media", "preparing"), seen, NOW)]).toEqual([null, null]);
  const noor = person("Noor Haddad", "2026-11-22");
  expect(markContacted(noor, "2026-11-22", settings, NOW)).toEqual({ ...noor, lastContactedAt: "2026-12-25", updatedAt: NOW });
  expect(markContacted({ ...noor, lastContactedAt: "2026-12-24" }, "2026-11-22", settings, NOW)).toBeNull();
});
describe("Undo", () => {
  it("takes back all that a button wrote, also marks, a value of the wrong kind and an empty date", () => {
    for (const extra of [{}, { appliedDayUnknown: true }, { closedReasonId: "no-reply" }, { appliedAt: "12/20/2026" }, { maxStageRank: "3rd" }] as Partial<Application>[]) {
      const before = { ...sable, ...extra }, after = markApplied(before, settings, NOW) as Application;
      expect(undo(before, after, STAGE_FIELDS)).toEqual({ next: { ...before, updatedAt: NOW }, kept: [] });
    }
    const waiting = { ...sable, nextActionWaiting: true }, done = finishStep(waiting, seen, NOW) as Application;
    expect(undo(waiting, done, STEP_FIELDS)).toEqual({ next: { ...waiting, updatedAt: NOW }, kept: [] });
    for (const before of [person("Noor Haddad", "2026-11-22"), person("Noor Haddad")]) {
      const after = markContacted(before, before.lastContactedAt ?? "", settings, NOW) as Contact;
      expect(undo(before, after, ["lastContactedAt"])).toEqual({ next: { ...before, updatedAt: NOW }, kept: [] });
    }
  });
  it("names what was changed again, and then takes back nothing at all", () => {
    const done = finishStep(sable, seen, NOW) as Application, noor = person("Noor Haddad", "2026-11-22"), called = markContacted(noor, "2026-11-22", settings, NOW) as Contact;
    for (const [mine, change] of [
      [{ ...applied, statusId: "screening" }, changeOf(sable, applied, [...STAGE_FIELDS])], [{ ...applied, appliedAt: "2026-12-24" }, changeOf(sable, applied, [...STAGE_FIELDS])],
      [{ ...done, nextAction: "Call back" }, changeOf(sable, done, [...STEP_FIELDS])], [{ ...called, lastContactedAt: "2026-12-27" }, changeOf(noor, called, ["lastContactedAt"])],
    ] as const) expect(takeBack<object>(mine, change)).toEqual({ next: mine, kept: Object.keys(change.fields) });
  });
  it("keeps the second of two actions when the first is taken back, and the other way round", () => {
    const both = finishStep(applied, seen, LATER) as Application;
    const { next } = undo(sable, applied, STAGE_FIELDS, both);
    expect([next.statusId, next.nextAction, next.activity.map((e) => e.text)]).toEqual(["preparing", undefined, ["Done: Tailor resume, due 2026-12-17"]]);
    expect(undo(applied, both, STEP_FIELDS)).toEqual({ next: { ...applied, updatedAt: LATER }, kept: [] });
  });
});
```

  What `takeBack` does in general, with notes written since and with the limit of 200, is tested in `tests/domain/changes.test.ts`.

- [ ] **Step 2: Write the failing test of the writes**, in `tests/store/quick.test.ts`. `boot(record = sable)` stores `settings`, that record and `noor` (last contacted 2026-11-22) in a `createFakeDb()`, wraps its `doc().set` with a counting `vi.fn()` that is cleared after `startSync(...).ready`, and returns `{ repo, set, stored(path?) }`, with `NOW` as the clock of the repository. Here `sable` is at "saved" and `NOW` is 2026-12-25T14:00:00.000Z.

```ts
const apply = (repo: Repository) => repo.quick("applications", sable.id, STAGE_FIELDS, markApplied);
const finish = (repo: Repository) => repo.quick("applications", sable.id, STEP_FIELDS, (a, _settings, now) => finishStep(a, { text: "Tailor resume", due: "2026-12-17" }, now));

it("writes once for an action and once for its Undo", async () => {
  const { repo, set, stored } = await boot();
  const change = await apply(repo);
  expect([set.mock.calls.length, await stored()]).toMatchObject([1, { statusId: "applied", appliedAt: "2026-12-25", nextAction: "Tailor resume" }]);
  await repo.undoQuick("applications", sable.id, change);
  expect([set.mock.calls.length, await stored()]).toEqual([2, { ...sable, updatedAt: NOW }]);
});
it("does the same for a contact", async () => {
  const { repo, set, stored } = await boot();
  const change = await repo.quick("contacts", noor.id, ["lastContactedAt"], (c, set, now) => markContacted(c, "2026-11-22", set, now));
  expect((await stored(`contacts/${noor.id}`)).lastContactedAt).toBe("2026-12-25");
  await repo.undoQuick("contacts", noor.id, change);
  expect([set.mock.calls.length, (await stored(`contacts/${noor.id}`)).lastContactedAt]).toEqual([2, "2026-11-22"]);
});
it.each([["3rd"], [undefined]])("mends a highest stage stored as %j, and Undo puts it back", async (maxStageRank) => {
  const { repo, stored } = await boot({ ...sable, maxStageRank: maxStageRank as never });
  const change = await apply(repo);
  expect((await stored()).maxStageRank).toBe(3);
  await repo.undoQuick("applications", sable.id, change);
  expect((await stored()).maxStageRank).toBe(maxStageRank);
});
it("keeps a text that stands in place of the activity, through the action and its Undo", async () => {
  const { repo, set, stored } = await boot({ ...sable, activity: "Called Noor Haddad" as never });
  const change = await apply(repo);
  expect([set.mock.calls.length, (await stored()).statusId, change.activity?.entry.type]).toEqual([1, "applied", "status"]);
  await repo.undoQuick("applications", sable.id, change);
  expect([(await stored()).statusId, JSON.stringify((await stored()).activity)]).toEqual(["saved", expect.stringContaining("Called Noor Haddad")]);
});
it("clears the mark for an unknown day in storage, and Undo sets it again", async () => {
  const { repo, stored } = await boot({ ...sable, appliedDayUnknown: true });
  const change = await apply(repo);
  expect("appliedDayUnknown" in (await stored())).toBe(false);
  await repo.undoQuick("applications", sable.id, change);
  expect((await stored()).appliedDayUnknown).toBe(true);
});
it("keeps the second of two actions sent together when the first is undone", async () => {
  const { repo, stored } = await boot();
  const [first] = await Promise.all([apply(repo), finish(repo)]);
  await repo.undoQuick("applications", sable.id, first);
  expect(await stored()).toMatchObject({ statusId: "saved", activity: [{ text: "Done: Tailor resume, due 2026-12-17" }] });
  expect((await stored()).nextAction).toBeUndefined();
});
it("writes nothing over a newer change", async () => {
  const { repo, set, stored } = await boot();
  const change = await apply(repo);
  await repo.changeStatus(sable.id, "screening");
  for (const late of [() => repo.undoQuick("applications", sable.id, change), () => apply(repo)]) await expect(late()).rejects.toThrow("This was changed somewhere else in the meantime, so nothing was changed here.");
  expect([set.mock.calls.length, (await stored()).statusId]).toEqual([2, "screening"]);
});
```

- [ ] **Step 3:** Run both files. Expected: FAIL, no module `quickActions`.
- [ ] **Step 4:** Implement. `markApplied` builds on `applyStatusChange` and drops `appliedDayUnknown`; `finishStep` builds on `appendActivity`. `quick` and `undoQuick` run inside `serialize` and read the record there. `quick` works out the change before it writes, and answers with it once it is written. If `changeOf` threw after the write, the page would say "Not saved" about a record that is. `undoQuick` writes the `next` of `takeBack` with a new `updatedAt`. When `kept` names anything, it writes nothing. For that, for a null and for a missing record both throw `new RepoError("changed", ...)` with the sentence in the test. Each button writes one group of fields, so half an Undo cannot happen.
- [ ] **Step 5:** Run both. Expected: PASS.
- [ ] **Step 6:** Commit `feat(store): mark applied, done and contacted in one write each, and take it back`.

### Task 7b: Two presses in a row, guarded

**After Task 7,** whose reviewers took the queue out of `quick` and `undoQuick`: all 79 tests still passed. The code is right, and nothing notices when it stops being so.

**Files:** Modify `tests/store/quick.test.ts`, `tests/domain/quickActions.test.ts`, `src/store/repository.ts` (`undoQuick`), `src/domain/quickActions.ts`.

- [ ] **Step 1: Tests of the queue,** each seen failing against the break it is for, in the working copy and then put back:
  - "keeps the second of two actions sent together when the first is undone" looks at the record before the Undo too: `statusId` "applied", `appliedAt` "2026-12-25", no `nextAction`, both entries. It fails when `quick` reads the record before it enters the queue.
  - A new one with `heldDb` of `tests/store/gatedDb.ts` (store a profile as well, or `startSync` never gets ready): send Mark applied and Done, release the first save, send the Undo of the first, release the others. The record is at "saved" without a step, with the Done note only. It fails when `serialize` is missing in `quick`, and when it is missing in `undoQuick`.
- [ ] **Step 2: Failing tests of three rules.**
  - An Undo that finds nothing to take back writes nothing and ends well: Done, then the same step and date typed in again with `updateApplication` (or what the page uses), then the Undo; and two Undos of one press sent together make one write.
  - `markApplied` gives null when the Applied stage is in the group "lost" or "won". That is the rule by which `tasks.ts` hides the button.
  - "takes the day where the browser is when the home zone does not exist" expects the one day, `DateTime.fromISO(NOW).toISODate()`, and fails with a fallback to UTC.
- [ ] **Step 3:** Implement. `undoQuick` stops before the write when `takeBack` gives the record itself as `next`. It still answers nothing: the page says "Back on the list", and that is true then. The comment of `finishStep` says that it also takes a step off a job that was closed in the meantime, because the step was done all the same.
- [ ] **Step 4:** All of `tests/store` and `tests/domain` pass, and `npm run typecheck`. Commit `test(store): notice when two presses no longer wait for each other`.

### Task 8: "Waiting for them" on the application and in the table

The Overview tab also has the day of applying and the day of closing. Both follow the shared parts already, with tests in `tests/features/applicationDetail.test.tsx`: leave them as they are (decision 15).

**Files:** Create `tests/app/openAt.tsx`, `tests/features/waiting.test.tsx`. Modify `src/features/applications/OverviewTab.tsx` (the section "Timeline"), `src/features/applications/ApplicationsPage.tsx` (the column `next`).

**Interfaces, produced**, in `tests/app/openAt.tsx`:

```ts
interface Seed { apps?: Application[]; interviews?: Interview[]; contacts?: Contact[]; assets?: AssetDoc[];
  settings?: Settings; canEdit?: boolean; hash?: string; db?: (real: FakeDb) => unknown }
openAt(when: DateTime, seed?: Seed): Promise<FakeDb>      // vi.useFakeTimers({ now }), stores the seed, renders App, then pass(0)
pass(ms: number): Promise<void>                           // act(() => vi.advanceTimersByTimeAsync(ms))
go(hash: string): Promise<void>                           // sets the hash, dispatches hashchange, pass(0)
press(name: string): Promise<void>                        // clicks the button of that name, pass(0)
region(name: string): HTMLElement                         rowsOf(name: string): (string | null)[]   // the text of its <li>s
media(...matching: string[]): void                        // window.matchMedia for jsdom; a later call fires "change"
```

`openAt` also stores a `profile/main`: without one the app writes it first, and a held storage then never gets ready. Test files that use it end each test with `media(); vi.useRealTimers();`.

- [ ] **Step 1: Write the helper and the failing test**

```tsx
const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Waiting for them" });
const type = async (label: string, value: string) => { const field = screen.getByLabelText(label); field.focus(); fireEvent.change(field, { target: { value } }); fireEvent.blur(field); await pass(0); };
it("is ticked on the application, stays with a new date, and goes with a new step", async () => {
  const db = await openAt(now, { hash: "#/applications/Clover-Legal", apps: [app("Clover Legal", "applied", step("Wait for a reply", "2026-12-20"))] });
  const stored = async () => (await db.doc("applications/Clover-Legal").get()).data()?.nextActionWaiting;
  fireEvent.click(box()); await type("Next action due", "2026-12-29");
  expect([box().checked, await stored()]).toEqual([true, true]);
  await type("Next action", "Send thank-you note");
  expect([box().checked, await stored()]).toEqual([false, undefined]);
});
it("asks for a step first, and takes a tick that comes while the new step is still being stored", async () => {
  let held!: ReturnType<typeof heldDb>;
  await openAt(now, { hash: "#/applications/Fernway", apps: [app("Fernway")], db: (real) => (held = heldDb(real)).db });
  const land = async () => { const landing = held.release(); await pass(10); await landing; await pass(0); };
  fireEvent.click(box()); await pass(0);
  expect([box().checked, screen.queryByText("Write the next action first, then tick this.")]).toEqual([false, expect.anything()]);
  await type("Next action", "Wait for a reply"); fireEvent.click(box()); await land(); await land();
  expect(box().checked).toBe(true);
});
it("reads Waiting in the table, and its date is not red", async () => {
  await openAt(now, { hash: "#/applications", apps: [app("Clover Legal", "applied", step("Wait for a reply", "2026-12-20", true)), app("Fernway", "applied", step("Call back", "2026-12-20"))] });
  const cell = (text: RegExp) => screen.getByText(text).closest("td") as HTMLElement;
  expect([cell(/Wait for a reply/).textContent, cell(/Wait for a reply/).querySelector(".chip-red")]).toEqual(["Waiting Wait for a reply 2026-12-20", null]);
  expect(cell(/Call back/).querySelector(".chip-red")).toBeTruthy();
});
```

- [ ] **Step 2:** Run `tests/features/waiting.test.tsx`. Expected: FAIL, no checkbox "Waiting for them".
- [ ] **Step 3:** Implement. The box stands beside "Next action due", with its label around it. It is disabled only by `ro`: a click right after typing comes before the step is stored. A tick uses the function form of `patch`, which runs after that write, and throws `new NothingSaved("Write the next action first, then tick this.")` when there is still no step. Clearing the box stores no field (`undefined`). The boxes for the text, for the date and for the mark all use the function form of `patch` and name all three fields each time, taken from the record as it is at that moment. The mark goes only when the text really changed. Ask `isWaiting`, not the field, because an import can hold anything.
- [ ] **Step 4:** Run it, `tests/features/unsentText.test.tsx`, `tests/features/applicationDetail.test.tsx` and `tests/app/unreadableDates.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(applications): mark a next step as waiting for them`.

### Task 8b: The note beside "Waiting for them" can be read

**After Tasks 8 and 9,** whose reviewers measured it in a browser. The small text is 13 px since Task 9.

**Files:** Modify `src/features/applications/OverviewTab.tsx`, `src/styles/app.css`, `tests/styles/fieldNote.test.ts`, `tests/features/waiting.test.tsx`, `tests/app/openAt.tsx`.

- [ ] **Step 1: The notes.** The note `Stored as "12/20/2026", which this box cannot show.` under the due date has the whole width of its column and not the 140 px of the date box. That note, and the ones under "Applied on" ("Applied around Nov 28, the day this job was added."), can be read whole at 1280, 780, 721, 390, 375 and 360 px, light and dark, measured in the offline browser: no line is cut off, none loses the foot of its letters, and nothing beside them moves when they come or go. A phone gives them a second line. The rules that make it so have rows in `fieldNote.test.ts`.
- [ ] **Step 2: The tick box.** Its label is at least 44 px high up to 720 px. The inline styles of Task 8 become rules in `app.css`, with `input[type="checkbox"] { width: auto; }`, which also puts the older tick boxes ("Date only", "Include closed") beside their words. They stay on one line where there is room.
- [ ] **Step 3: Failing test, then the change.** A due date and the tick on an empty job, and then the first text: the tick stays (`stepText` of the record was empty). Another text in place of one that was there clears it, as now.
- [ ] **Step 4: Rows that are missing.** A job whose `nextAction` is stored as `{ text: "One" }` stands in the table and the page does not break. `media()` in `openAt.tsx` sends an event with `matches` and `media`, as a browser does. The comment of `openAt` says that a test lets every held write land, or uses a job name of its own, because typed text that is on its way is kept by name.
- [ ] **Step 5:** `tests/styles`, `tests/app`, `tests/features/waiting.test.tsx`, `tests/features/applicationDetail.test.tsx` and `npm run typecheck` pass. Commit `fix(applications): show the whole note beside a date that cannot be read`.

### Task 9: Colours, type and boxes on all pages

**Files:** Create `tests/styles/colours.test.ts`. Modify `src/styles/tokens.css`, `src/styles/app.css`, `public/dev.html:8`.

- [ ] **Step 1: Write the failing test.** It reads the values of the three blocks in `tokens.css` and computes contrast by the WCAG formula. For light, and for dark over light, with `rule(selector)` as in `fieldNote.test.ts`:

```ts
const TABLE = {   // the design's table: light, dark
  bg: ["#ffffff", "#141413"], surface: ["#ffffff", "#141413"], raised: ["#ffffff", "#252522"], "surface-2": ["#f6f5f2", "#1e1e1c"], pressed: ["#e9e8e3", "#2f2f2b"],
  border: ["#ecebe6", "#262623"], "line-run": ["#d6d4cd", "#3a3a35"], "line-strong": ["#b9b7ae", "#55544d"], control: ["#8b8981", "#79786f"],
  text: ["#1c1c1a", "#ecebe6"], "text-muted": ["#62615b", "#a9a89f"], accent: ["#2f6fed", "#7aa2ff"], danger: ["#b3261e", "#f2938f"], warn: ["#8a5200", "#e3b562"], radius: ["6px", "6px"],
};
expect(Object.fromEntries(Object.keys(TABLE).map((name) => [name, [light[name], dark[name]]]))).toEqual(TABLE);
const pairs = ["bg", "surface", "raised", "surface-2"].flatMap((g) => [["text", g, 4.5], ["text-muted", g, 4.5], ["danger", g, 4.5], ["warn", g, 4.5], ["control", g, 3]])
  .concat([["accent", "bg", 4.5], ["accent", "raised", 4.5], ["ok", "bg", 4.5], ["ok", "raised", 4.5], ["accent-text", "accent", 4.5], ["danger-text", "danger", 4.5], ["text", "pressed", 4.5], ["text-muted", "pressed", 4.5]]);
expect(pairs.filter(([a, b, least]) => !(contrast(t[a], t[b]) >= least))).toEqual([]);
expect(darkBySystem).toEqual(darkByChoice);
for (const selector of ["input, select, textarea", ".btn", ".tags", ".rating-dot", ".slot"]) expect(rule(selector)).toContain("1px solid var(--control)");
// a test of its own: "gives every variable in app.css a value"
const known = new Set([...(tokens + app).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
expect([...app.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]).filter((name) => !known.has(name))).toEqual([]);
for (const size of ["--fs-lead: 28px", "--fs-title: 20px", "--fs-section: 16px", "--fs-body: 14px", "--fs-small: 13px"]) expect(tokens).toContain(size);
```

  `tokens` and `app` are the two files without their comments. That test also guards what Tasks 10 and 11 move into `app.css`.

  Blue text on `--surface-2` has only 4.17 to 1, so links in rows that change on hover stay `--text`.

- [ ] **Step 2:** Run it. Expected: FAIL, `--raised` and `--control` are missing.
- [ ] **Step 3:** Put the values of the design's table into all three blocks of `tokens.css`, with the new names `--raised`, `--pressed`, `--line-run`, `--line-strong` and `--control`. The first block also gets the five sizes: `--fs-lead: 28px`, `--fs-title: 20px`, `--fs-section: 16px`, `--fs-body: 14px`, `--fs-small: 13px`. `--accent-text`, `--danger-text`, `--ok`, `--shadow` and the chips stay.
- [ ] **Step 4:** Change `app.css`, and nothing about where things stand:
  - `body` font family: `"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`.
  - `var(--raised)` as the ground of `.toast`, `.modal`, `.drawer`, `.drawer-head`, `.drawer-foot` and `.chooser-menu`. These keep their shadow, because they float.
  - `var(--control)` as the edge of `input, select, textarea`, `.btn`, `.tags`, `.rating-dot` and `.slot`, the full-width buttons of the Interviews page. A `.kanban-card` is a box and keeps the thin line: its text names it. `.btn:active` gets `var(--pressed)`.
  - `.kanban-col` loses its ground. `.brand` weight 600. Every `font-size: 12px` becomes 13px.
  - `.sr`, the visually hidden class of the mockup (line 76).
  - The rules for boxes that take no change stay as they are.
  - In `public/dev.html` drop `font:` from the inline style: it comes after `app.css` and would hide the app's font.
- [ ] **Step 5:** Run `tests/styles`. Expected: PASS, all files.
- [ ] **Step 6:** Commit `feat(ui): take the calm colours on every page`.

### Task 9b: Colours and edges that cannot get lost unseen

**After Task 9,** whose reviewers took colours out and saw every test pass.

**Files:** Modify `tests/styles/colours.test.ts`, `src/styles/app.css`, and `src/styles/tokens.css` if a value is missing.

- [ ] **Step 1: Tests that notice,** each seen failing against its break in the working copy, which is then put back:
  - "gives every variable in app.css a value" takes its known names from the first block of `tokens.css` and from what `app.css` sets for all. Every name in a dark block is also in the first one. Break: take `--chip-amber`, then `--shadow`, out of the first block only.
  - The rule for the smallest size also reads `font:` and halves. Breaks: `font: 12px/1.4 system-ui`, `font-size: 11.5px`.
  - The six chips have 4.5 to 1 for their text, the ring of a focused box uses `--accent`, and that has 3 to 1 on `--bg` and `--raised`. Breaks: a pale chip text in light, a dark one in dark, `outline: none` on a focused box.
  - The blue and the red button are compared with the last rule for hover and press, not the first.
- [ ] **Step 2: Failing tests, then the change.**
  - A button that is switched off (`disabled` or `aria-disabled="true"`) shows neither hover nor press. The condition stands in `:where()`, so that the order against the blue and the red button still decides.
  - A `.btn.ghost` and a `.slot` show both.
  - An unpressed `.chip-toggle` has the edge `var(--control)`, because it is pressed to choose.
  - The box for tags shows a ring while its text box has the focus.
  - A `.section` in a drawer has no ground of its own, so that boxes are flat there as on the page.
  - With forced colours (`@media (forced-colors: active)`), the current page in the menu, the open tab and a chosen chip each keep a mark that is no colour of ours, such as an outline in `Highlight`.
- [ ] **Step 3:** The comment at `.toast, .modal, .drawer, .chooser-menu` says that every new part that floats belongs in that list, or its thin line is lost in dark. The "More" menu (Task 11) and the message with Undo (Tasks 13 and 19) do.
- [ ] **Step 4:** Look at a dark and a light drawer, a page with chips and the menu in the offline browser. `tests/styles` and `npm run typecheck` pass. Commit `test(ui): notice when a colour or an edge goes missing`.

### Task 9c: What is chosen is not what has the focus

**After Task 9b.** Its reviewers looked at the pages with forced colours, by keyboard and on a phone.

**Files:** Modify `src/styles/app.css`, `src/features/settings/PickListEditor.tsx` (the cell "Archived"), `tests/styles/colours.test.ts`, `tests/styles/fieldNote.test.ts`, `tests/domain/quickActions.test.ts`, `tests/store/quick.test.ts`, `tests/features/settings.test.tsx`.

- [ ] **Step 1: Forced colours, failing tests first.** An outline is what the browser draws around what has the focus, so no mark is one. What is chosen gets a ground of the system: `forced-color-adjust: none; background: Highlight; color: HighlightText; border-color: Highlight`, for `.nav-item.active`, `.tab.active`, `.chip-toggle[aria-pressed="true"]`, `.btn[aria-pressed="true"]` and `.rating-dot.on`. The two rules with an outline go away, and with them the one for the focus on a chosen item: the browser's own ring stays. The test compares each chosen one with one that is not chosen, and with one that is not chosen and has the focus. An open row and an open card get no mark: their record lies over the page and says which one it is.
- [ ] **Step 2: The keyboard's ring, failing tests first.** `.btn:focus-visible, .rating-dot:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`, or nobody sees it on the blue and the red button. With forced colours it takes the system's colour by itself.
- [ ] **Step 3: On a phone, and for a viewer, failing tests first.** Up to 720 px `label.row { min-height: 44px; }`: since Task 8b a tick box stands beside its words, and the label was 20 px high. The box "Archived" in Settings stands in a `label` that fills its cell, centred under its heading, at least 44 px high on a phone, and a press anywhere in the cell changes it; its name stays `Archive <id>`. `.step-due .field` gets `min-width: 140px` (Safari lets it run over the edge of its column between 721 and 758 px). `.rating-dot:disabled { cursor: not-allowed; }`, one that is not filled with `color: var(--text-muted)`, and `.chip-x:disabled { visibility: hidden; }`.
- [ ] **Step 4: The style tests see what a window sees.** In place of single queries, `shown` and `taken` look at the page at 1440, 1200, 800 and 390 px, each with all `max-width` rules that hold there together, and once with forced colours. A new width in a query adds itself to the list. Steps of `@keyframes` are left out. A part of an edge can be `inline` or `block`, with `-start` or `-end`. The list of what floats holds at least everything in `app.css` that has a shadow, and may hold more. The size of a text is `inherit`, one of the five names, or at least 13 px, and nothing worked out from one. `.step-due` stays `flex`. **That is the end of this list:** what else a stylesheet can lose is seen in the pictures of Task 24.
- [ ] **Step 5: Two older tests.** "takes the day where the browser is when the home zone does not exist" sets the browser's zone to America/Toronto as `tests/ui/ZoneSelect.test.tsx` does, and expects "2026-12-25": run with `TZ=UTC`, it fails when the fallback is UTC. In `quick.test.ts`, with `heldDb`: typed notes and Mark applied sent together, and typed notes and an Undo sent together, are both stored; it fails when a press no longer waits for what is typed.
- [ ] **Step 6:** Look at the menu, a record with tabs and chips, a rating, Settings and Applications in the offline browser: light, dark and with forced colours, at 390 and 1280 px, with the focus on a neighbour of what is chosen. `tests/styles`, `tests/domain/quickActions.test.ts`, `tests/store`, `tests/features/settings.test.tsx`, `tests/app` and `npm run typecheck` pass. Commit `fix(ui): tell what is chosen from what has the focus`.

### Task 10: Search and Add job in the top bar of every page

**Files:** Create `src/app/AddJob.tsx`, `tests/app/addJob.test.tsx`. Modify `src/app/Shell.tsx`, `src/features/applications/QuickAdd.tsx` (the props and `submit` of `QuickAdd`, its title "Add job"), `src/features/applications/ApplicationsPage.tsx` (its `<QuickAdd>`), `src/styles/app.css` (`.topbar`, also in the phone block). Change on purpose: `tests/app/viewer.test.tsx`.

**Interfaces, produced:** `AddJobProvider({ page, children }: { page: string; children: ReactNode })`, `useAddJob(): (() => void) | null`. It is null for a viewer and before the app is ready. Without a storage it follows the rule of `QuickAddButton`: null, except while a title, a company or a link stands in the form, which could not be read or copied otherwise. `QuickAdd.tsx` keeps its `useForm` to itself and exports `useJobTyped(): boolean` for that, which `QuickAddButton` asks too. `QuickAdd` gains `opening?: number` and `onAdded: (app: Application, company: string, opening: number) => void`, which gets the number of the opening that was saved. It no longer closes or navigates by itself.

- [ ] **Step 1: Write the failing test**

```tsx
const add = () => press("Add job");
const fill = () => { for (const [label, value] of [["Role title", "Data Engineer"], ["Company", "Sable Media"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } }); };

it.each(["#/", "#/companies", "#/settings", "#/search?q=a"])("Add job opens the quick add form on %s", async (hash) => {
  await openAt(now, { hash, apps: [app("Fernway")] }); await add();
  expect(screen.getByRole("dialog").textContent).toMatch(/^Add job/);
});
it("closes when the page changes, keeps what was typed, and opens what was added", async () => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] }); await add(); fill();
  await go("#/prep");
  expect(screen.queryByRole("dialog")).toBeNull();
  await add(); await press("Create");
  expect(window.location.hash).toMatch(/^#\/applications\/app_/);
  expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
});
it.each(["#/", "#/companies", "#/applications"])("a save that lands after the form was opened again moves nobody on %s", async (hash) => {
  let held!: ReturnType<typeof heldDb>;
  await openAt(now, { hash, apps: [app("Sable Media")], db: (real) => (held = heldDb(real)).db });
  await add(); fill(); await press("Create"); await press("Close"); await add();
  const title = screen.getByLabelText("Role title"); title.focus();
  const landing = held.release(); await pass(10); await landing; await pass(0);
  expect([screen.getByLabelText("Role title"), document.activeElement, window.location.hash]).toEqual([title, title, hash]);
  expect(screen.getByText("Added Data Engineer, Sable Media.")).toBeTruthy();
});
it("is not there for a viewer, nor without a storage", async () => {
  await openAt(now, { canEdit: false, apps: [app("Fernway")] });
  expect(screen.queryByRole("button", { name: "Add job" })).toBeNull(); cleanup();
  await openAt(now, { db: () => null });
  expect(screen.queryByRole("button", { name: "Add job" })).toBeNull();
});
it("stays open when the storage fails, and opens again only while a text stands in it", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});   // the app logs why the storage failed
  for (const text of ["Tidewater", ""]) {
    let ending!: ReturnType<typeof failingDb>;
    await openAt(now, { apps: [app("Fernway")], db: (real) => (ending = failingDb(real)).db }); await add();
    const box = () => screen.getByLabelText<HTMLInputElement>("Company");
    if (text) fireEvent.change(box(), { target: { value: text } });
    act(() => { ending.fail(); }); await pass(0);
    const dialog = screen.getByRole("dialog");
    expect([box().value, box().readOnly || box().disabled, screen.getByRole<HTMLButtonElement>("button", { name: "Create" }).disabled, screen.getAllByRole("alert").map((line) => dialog.contains(line))]).toEqual([text, true, true, [true]]);
    await press("Close");
    expect(screen.queryAllByRole("button", { name: "Add job" })).toHaveLength(text ? 1 : 0);
    if (text) { await add(); expect(box().value).toBe(text); }
    cleanup();
  }
  warn.mockRestore();
});
it("the first link moves the focus to the page and leaves the address alone", async () => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] });
  fireEvent.click(screen.getByRole("link", { name: "Skip to the page" }));
  expect([document.activeElement?.id, window.location.hash]).toEqual(["main", "#/companies"]);
});
```

  In `viewer.test.tsx`, "finds switched on as an editor what is switched off for a viewer": what only an editor has in the top bar and on the new dashboard gets a list of its own, `EDITOR: Record<string, string[]>`, by stop like `MAY`, now with "button Add job" at each of the eight stops that are a page. The test takes these names out before it compares the rest with the exact list it has, and expects each of them to be there.
- [ ] **Step 2:** Run `tests/app/addJob.test.tsx`. Expected: FAIL, no button "Add job".
- [ ] **Step 3:** Implement. `Shell` wraps itself in the provider with `page={key}`. `<DrawersOverPage value={setDrawers}>` moves from around the page to around the provider, so that the form covers the page's line about viewers and storage like any record. The provider draws `QuickAdd` only once the settings are there. It numbers each opening, and a change of `page` closes any. When a save lands while its own opening is still on screen, `onAdded` closes it and opens the application, as today. Otherwise the person has gone on, so it only shows the message in the test. The Applications page passes an `onAdded` that does what it did, until Task 20 removes its form. It renders `QuickAdd` before its children, as the Applications page does, so an application that opens lies on top. `main` gets `id="main"` and `tabIndex={-1}`. The skip link calls `focus()` and `preventDefault()`, because the hash is the address of the page.
- [ ] **Step 4:** Style from mockup lines 77-78, 91-92, 95-105, 361, 367-370 and 386-389, with the names of colours from the Global Constraints: `.main:focus` without outline, the top bar at most 1360 px wide and the same on every page, one row with a line under it, search 352 px, button 36 px high, both 44 px under 720 px. Under 900 px a title takes a row of its own below. Keep `.topbar form { flex: 1; }` and `.topbar input { max-width: none; }` as they are written.
- [ ] **Step 5:** Run it, all of `tests/app`, `tests/features/search.test.tsx`, `tests/features/unsentText.test.tsx`, `tests/features/applicationDetail.test.tsx` (its storage fails while a page is open, and the button goes) and `tests/styles`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(shell): add a job from every page`.

### Task 11: A menu with four items and More on a phone

**Files:** Create `src/app/Menu.tsx`, `src/ui/useMedia.ts`, `tests/app/menu.test.tsx`. Modify `src/app/Shell.tsx` (its `<nav>`), `src/styles/app.css` (`.nav`, `.brand` and `.nav-item`, also in the phone block). Change on purpose: `tests/app/viewer.test.tsx`.

**Interfaces, produced:** `Menu({ items, current }: { items: typeof NAV; current: string })`, `useMedia(query: string): boolean` (false where `matchMedia` is missing).

- [ ] **Step 1: Write the failing test**

```tsx
const more = () => screen.getByRole("button", { name: "More" });
it("has four items and the others under More, which is marked when the page is one of them", async () => {
  await openAt(now, { hash: "#/prep", apps: [app("Fernway")] });
  expect(Array.from(document.querySelectorAll("#nav-rest a")).map((a) => a.textContent)).toEqual(["Interviews", "Assets", "Answers", "Prep", "Profile", "Settings"]);
  expect(more().classList.contains("active")).toBe(true);
  await go("#/contacts");
  expect(more().classList.contains("active")).toBe(false);
});
it("counts four of what a viewer can see, and three on the narrowest phones", async () => {
  await openAt(now, { canEdit: false, apps: [app("Fernway")] });
  const rest = () => Array.from(document.querySelectorAll("#nav-rest a")).map((a) => a.textContent);
  expect(rest()).toEqual(["Prep", "Settings"]);
  act(() => media("(max-width: 374px)"));
  expect(rest()).toEqual(["Interviews", "Prep", "Settings"]);
});
it("closes with Escape, with a press outside and with a choice", async () => {
  await openAt(now, { apps: [app("Fernway")] });
  for (const close of [() => fireEvent.keyDown(window, { key: "Escape" }), () => fireEvent.pointerDown(document.body), () => fireEvent.click(screen.getByRole("link", { name: "Answers" }))]) {
    fireEvent.click(more());
    expect(more().getAttribute("aria-expanded")).toBe("true");
    close();
    expect(more().getAttribute("aria-expanded")).toBe("false");
  }
});
```

  In `viewer.test.tsx` the constant `TOP` becomes `["button More", "input Search everything"]`: spread it wherever `MAY` holds it, and compare a hidden page with exactly this list.
- [ ] **Step 2:** Run `tests/app/menu.test.tsx`. Expected: FAIL, no button "More".
- [ ] **Step 3:** Implement. The menu also closes when the page changes in another way. All links stay in the document in the order of `NAV`: the first four, or three below 375 px, then `<div id="nav-rest">` with the others, then the button. `Menu` gets the items that this person may see: `Shell` keeps choosing them in the one place where it does today. Above 720 px `.nav-rest` is `display: contents` and the button is hidden. Style from mockup lines 82-90, 358-368 and 373-385, with the names of colours from the Global Constraints: 200 px, 152 px under 1430, 132 px under 900. On a phone differ from it: the bar has 4 px at each side, and its items share the width (`flex: 1 1 auto; padding: 0`), because with the mockup's padding the end of "More" lies outside a window of 360 or 375 px. The items under More are 16 px. The page's item is bold and no longer blue. The blocks for 1429 and 899 px stand before the one for 720 px.
- [ ] **Step 4:** Run it, all of `tests/app`, `tests/features/applications.test.tsx` (which checks the order of all ten links) and `tests/styles`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(shell): show four menu items and More on a phone`.

### Task 11b: The page behind an open record is out of reach

**After Task 11.** The review of the viewer fix, which came with Task 1, found that Tab leaves an open record: after its last field come the menu, the search box and the rows of the page behind the dark layer, although the record says `aria-modal="true"`. It has always been so, for editors too. The calm list opens records from many more places, so it is put right here.

**Files:** Create `src/ui/OpenDrawers.ts`, `tests/app/openRecord.test.tsx`. Modify `src/ui/Drawer.tsx`, `src/app/Shell.tsx`, `src/features/applications/QuickAdd.tsx`, `tests/ui/Drawer.test.tsx`, `tests/features/unsentText.test.tsx`.

**Interfaces, produced:** `OpenDrawers = createContext<(by: 1 | -1) => void>(() => {})`. Every open `Drawer` counts itself here, for everybody. `DrawersOverPage` counts something else and stays as it is: only drawers that show the line about viewers or storage, because its count draws the page once more. The page's own line keeps its `aria-hidden` too, because Testing Library does not know `inert`.

- [ ] **Step 1: Failing tests**
  - While a record or the Add job form is open, `.shell`, which holds the menu, the top bar and the page, has `inert`, for an editor and for a viewer. The dialog stands outside it. After closing by the button, by Escape and by a press on the dark layer, `inert` is gone. The same for an app that starts at `#/applications/<id>`, with the fake storage and without a storage: there the record and `.shell` appear in one step.
  - After closing, the focus is on the row, card, link or button that opened it. When that is gone, or was `document.body` (a record opened by its address, or by a press on something that takes no focus), it is on `#main`, and not nowhere. jsdom gives the focus also to what is inert, so listen for `focusin` and look at that moment that the target is not inside `[inert]`.
  - One record that opens another (an application and its round) leaves the page inert until the last one is closed. A record that is not found, and one that is closed while its question about unsaved text is open, behave alike.
  - A message that gives back a typed text, with Copy and Dismiss, stands outside `.shell`, and so does the question before deleting. Both work as before while a record is open. "More" of Task 11 opens again after closing.
  - Change on purpose in `Drawer.test.tsx`: "is what it always was for an editor with working storage" compares the `outerHTML` of `.drawer-backdrop`, because the drawer has left the container, and looks for the line in the dialog. "has the page count nothing for an editor…" stays as it is.
  - Change on purpose in `unsentText.test.tsx`: "shows a new application's form as it was left, and keeps what is typed while it is being saved" takes the first "Posting URL" of the document at its end, when the new record and the form are both open. With the portal the record stands first. Look inside the dialog of the form instead; what the test says stays the same. Any other test that takes the first match while two drawers are open is treated the same way.
- [ ] **Step 2:** Run both. Expected: FAIL, no `inert`.
- [ ] **Step 3: Implement.** `Drawer` draws itself with `createPortal` into `document.body`. It calls `OpenDrawers` with 1 and at its end with -1 in a layout effect. That end comes before the end of the normal effect that gives the focus back, and an inert element takes no focus. `Shell` gives the function, around `AddJobProvider`. It keeps the number in a ref and sets the attribute on the element of `.shell` itself, `toggleAttribute("inert", n > 0)`, so the page is not drawn again. A record that is there from the start counts itself before React has given `Shell` its element (tried: the element is still null then), so `Shell` also sets the attribute from the number in a layout effect of its own. The focus goes to `#main` when what opened the drawer is gone or is `document.body`, and only when `#main` is not inside `[inert]`, because another record can be open by then. `QuickAdd` loses its `autoFocus`: the drawer takes the focus right after it, and would remember that box as what opened it.
- [ ] **Step 4:** Run `tests/ui`, `tests/app` and `tests/features`, then `npm run build`. Expected: PASS. Whether Tab stays inside is checked in a real browser in Task 24.
- [ ] **Step 5:** Commit `fix(ui): keep the keyboard inside an open record`.

### Task 12: "Today" in the top bar, with a clock that moves

**Files:** Create `src/ui/useNow.ts`, `src/features/dashboard/TodayTitle.tsx`, `tests/app/todayTitle.test.tsx`. Modify `src/app/Shell.tsx`, `src/features/dashboard/DashboardPage.tsx` (its `now` and its `<h1>`). Change on purpose, from heading "Dashboard" to "Today": `tests/app/App.test.tsx:12`, `tests/app/degraded.test.tsx:28`, `open` in `tests/features/dashboard.test.tsx`. Also `tests/app/viewer.test.tsx`.

**Interfaces, produced:** `useNow(): DateTime`, the start of the current minute. `TodayTitle()` renders `<div class="title"><h1>Today</h1><span class="muted">...</span></div>`.

- [ ] **Step 1: Write the failing test**

```tsx
const title = () => document.querySelector(".title")?.textContent;
it("follows the clock, midnight at home, and a window that comes back", async () => {
  await openAt(at("2026-12-25T23:58"), { apps: [app("Fernway")] });
  expect(title()).toBe("TodayFri, Dec 25, 23:58 in Toronto");
  await pass(60_000); expect(title()).toBe("TodayFri, Dec 25, 23:59 in Toronto");
  await pass(60_000); expect(title()).toBe("TodaySat, Dec 26, 00:00 in Toronto");
  vi.setSystemTime(at("2026-12-27T08:00").toMillis()); act(() => { window.dispatchEvent(new Event("focus")); });
  expect(title()).toBe("TodaySun, Dec 27, 08:00 in Toronto");
});
it("is the only h1, and only on the dashboard", async () => {
  await openAt(now, { apps: [app("Fernway")] });
  expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Today"]);
  await go("#/companies");
  expect(title()).toBeUndefined();
});
```

  In `viewer.test.tsx` the line for a viewer keeps its place right below the top bar, so on the dashboard it follows the `h1`. "stands above every page of a viewer" says so for `/`, where the line still comes before all that the page itself shows, and stays as it is for every other page. "what somebody who may only look reads" gets the fixed date of the first `describe` (`toFake: ["Date"]`), because one of its tests reads the page twice and the title now holds the time.
- [ ] **Step 2:** Run `tests/app/todayTitle.test.tsx`. Expected: FAIL, the title is undefined.
- [ ] **Step 3:** Implement `useNow` with `useSyncExternalStore`. Its snapshot is the number of the minute, so the title and the page never disagree. It wakes at the next full minute, on `focus` and on `visibilitychange`, and removes all three when it unmounts. `Shell` shows the title only on the dashboard and once settings are there. The old page loses its `<h1>` and takes `useNow()`.
- [ ] **Step 4:** Run `tests/app` and `tests/features/dashboard.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(dashboard): call the page Today and keep its clock right`.

### Task 12b: What the reviews of the top bar, the menu and the form left

**After Task 11b.**

**Files:** Modify `src/styles/app.css`, `src/app/Menu.tsx`, `src/app/AddJob.tsx`, `src/app/Shell.tsx`, `src/features/applications/QuickAdd.tsx`, `tests/app/menu.test.tsx`, `tests/app/addJob.test.tsx`, `tests/app/todayTitle.test.tsx`, `tests/app/viewer.test.tsx`, `tests/styles/colours.test.ts`, `tests/styles/fieldNote.test.ts`.

- [ ] **Step 1: Failing tests, the menu:**
  - More, pressed from the keyboard or by a screen reader (a click with `detail` 0), opens the list and gives the focus to its first link. Pressed with a pointer (`detail` 1) it keeps the focus. Escape gives it back to More, as before. `fireEvent.click` has 0 unless told otherwise, so the older tests that mean a pointer say 1.
  - Below 375 px: the test "at 360 px" lets `(max-width: 374px)` hold too, and expects four words in the bar and seven in the list.
- [ ] **Step 2: Failing tests, the form.** Each with a save that is held back:
  - A letter is typed after Create and taken away again: once the save lands, the form is empty. It goes by the texts and not by the object, so that Create does not add the job twice.
  - Only the link is typed after Create, with role and company as they were: once the save lands, the form is empty, and a message with Copy says `Not saved with Data Engineer, Sable Media: "https://example.com/jobs/1".` It is an error message, so it stays. A choice that was changed alone says nothing: the job that opens shows its own.
  - Another role or company was typed: it stays in the form, as today.
  - The form closes with every change of the address and not only with another page. Opened on `#/companies` and gone to `#/companies/Fernway`, it is closed, its text is there when it opens again, and a save that lands then leaves the address alone and shows "Added …".
- [ ] **Step 3: Failing tests, the styles:**
  - With forced colours, whatever is chosen and has the focus has a ring of 2 px in `Highlight` with a gap of 2 px: menu item, tab, chip, view button and rating. The test compares the chosen one with and without the focus, and tries forced colours together with every other condition of the file, not alone.
  - "N shown" gets its 12 px below on a phone only where a tick box stands in the same bar (`.toolbar:has(> label.row) > .muted`).
  - The title of the dashboard stands before the search in the document (`viewer.test.tsx`, "/").
- [ ] **Step 4:** Run them. Expected: FAIL.
- [ ] **Step 5:** Implement. In `QuickAdd` a comment says that the setter of `useUnsent` runs its function at once, which is how the present text is read, and the parameter that hides the company's `name` gets another name.
- [ ] **Step 6: Look, in the headless Chrome and the WebKit that are on this Mac,** with made-up records and no network. Each of these is a measure and not a rule for how to write the CSS:
  - From 900 to 1430 px the top bar is 69 px high at every minute of a day, with "in Toronto", "in Buenos Aires" and "in ComodRivadavia", and nothing below it moves. The search box gives way before the date wraps, and the digits of the date have one width.
  - At 844 x 390 and 844 x 340 px every menu item can be reached by scrolling the menu and by Tab, also with the page scrolled to its end.
  - At 320 x 200, 375 x 220 and 640 x 200 px, the open list can be scrolled to its first and last item.
  - At 320, 360, 375 and 390 px with the text of the bar at 100, 130, 150 and 200 percent: More is whole and inside the window, the other words are cut with "…" where they must, and nothing scrolls sideways. A word is cut only when it does not fit.
  - With forced colours, light and dark, a picture of each chosen control with and without the focus: the ring can be told at a glance.
- [ ] **Step 7:** Run the tests of Steps 1 to 3 and `tests/app`, `tests/styles`, `tests/features/applications.test.tsx`, `tests/features/unsentText.test.tsx`. Expected: PASS.
- [ ] **Step 8: Commit** `fix(shell): reach every menu item, and empty the form once its job is saved`.

### Task 13: Finished rows that stay in place

**Files:** Create `src/features/dashboard/hold.ts`, `useHold.ts` and `HoldButton.tsx` beside it, `tests/features/hold.test.tsx`.

**Interfaces, produced:**

```ts
// hold.ts
HOLD_MS = 8000, GUARD_MS = 400, RECHECK_MS = 2000, SLOW_MS = 2000, LEAVE_MS = 190
interface Act { label: string; said: string; about: string; write: () => Promise<() => Promise<void>> }   // said: one or two sentences; write gives back its Undo
type HeldState = "done" | "saving" | "undoing" | "leaving"
heldWords(entry: { act: Act; state: HeldState }): string   // act.said, "Saving…" or "Undoing…"
heldOrder<T extends { key: string }>(frozen: T[], live: T[], held: ReadonlySet<string>): T[]
// useHold.ts
useHold<T extends { key: string }>(place: (list: string) => { busy: boolean }): Hold<T>
interface Hold<T> {
  held: Set<string>;                      // all keys that count as finished
  holding: boolean; message: string;
  entry(key: string): { act: Act; state: HeldState } | undefined;
  rows(list: string, live: T[]): T[];     // the rows to show, finished ones in their place
  finish(list: string, row: T, shown: T[], act: Act, pressedAt: number): void;
  undo(key: string, pressedAt: number): Promise<void>;
}
// HoldButton.tsx
HoldButton({ label, name, finished, onAct, onUndo }: { label: string; name: string; finished: boolean;
  onAct: (pressedAt: number) => void; onUndo: (pressedAt: number) => void })     // "<label>: <name>", then "Undo: <name>"
```

- [ ] **Step 1: Write the failing test.** It renders, with fake timers and inside `ToastProvider`, a list "Ada", "Ben", "Cho" with one `HoldButton` "Done" each. A finished row shows `heldWords`. Each write adds the name to `written` and waits for `land()`, or fails with "Storage is full." on `land(false)`, and then takes the name out of the list. Its Undo adds the name to `undone` and puts it back, or throws "Changed." while `refuse` is true. `said` is "Done: Ben", and for Cho it has a second sentence: "Done: Cho. Also late." `push(name)` is `pointerDown` and `click`, `hit(name, key, repeat?)` is `keyDown` and `click`, both on the button of that name; `done(name)` is `push` and `land()`; `items()` gives the text of the rows; `said()` gives the hold's message and the text of the toasts.

```tsx
it("keeps the order of the first click, and puts what came since at the end", () => {
  const rows = (s: string) => [...s].map((key) => ({ key }));
  const order = (frozen: string, live: string, held: string) => heldOrder(rows(frozen), rows(live), new Set(held)).map((r) => r.key).join("");
  expect([order("abc", "ac", "b"), order("abc", "xcab", ""), order("abc", "xca", "b"), order("abc", "", "a")]).toEqual(["abc", "abcx", "abcx", "a"]);
});

describe("a finished row", () => {
  it("says so in its place at once, and leaves with the others eight seconds after the last one", async () => {
    push("Done: Ben");
    expect([items(), said()[0]]).toEqual([["AdaDone", "Done: BenUndo", "ChoDone"], "Done: Ben. Undo is available."]);
    await land(); await pass(5000); await done("Ada"); await pass(7999);
    expect(items()).toEqual(["Done: AdaUndo", "Done: BenUndo", "ChoDone"]);
    await pass(300);
    expect(items()).toEqual(["ChoDone"]);
  });
  it("can say a second sentence, without a full stop too many", async () => {
    push("Done: Cho");
    expect([items()[2], said()[0]]).toEqual(["Done: Cho. Also late.Undo", "Done: Cho. Also late. Undo is available."]);
  });
  it("comes back with Undo, on the same button", async () => {
    const button = screen.getByRole("button", { name: "Done: Ben" });
    await done("Ben"); await pass(400);
    expect(screen.getByRole("button", { name: "Undo: Ben" })).toBe(button);
    push("Undo: Ben"); await pass(0);
    expect([items(), undone, said()[0]]).toEqual([["AdaDone", "BenDone", "ChoDone"], ["Ben"], "Back on the list: Ben"]);
  });
  it("does not take a double click or a held key for Undo, nor on Undo for the action", async () => {
    await done("Ben"); await pass(300); push("Undo: Ben"); await pass(200); hit("Undo: Ben", "Enter", true); await pass(0);
    expect(undone).toEqual([]);
    push("Undo: Ben"); await pass(180); push("Done: Ben"); await pass(300); hit("Done: Ben", "Enter", true); await pass(0);
    expect([items()[1], written, undone]).toEqual(["BenDone", ["Ben"], ["Ben"]]);
  });
  it("takes the first Undo from the keyboard, also after Tab, and a Space that was held long", async () => {
    hit("Done: Ben", "Enter"); await land(); await pass(200);
    const b = screen.getByRole("button", { name: "Undo: Ben" });
    b.focus(); fireEvent.keyDown(b, { key: "Tab" }); b.blur(); await pass(3000); b.focus();
    fireEvent.keyDown(b, { key: " " }); await pass(600); fireEvent.keyDown(b, { key: " ", repeat: true }); fireEvent.click(b); await pass(0);
    expect(undone).toEqual(["Ben"]);
  });
  it("says that it is still saving, and waits for its write before it leaves and before Undo", async () => {
    push("Done: Ben"); await pass(1999); expect(items()[1]).toBe("Done: BenUndo");
    await pass(1); expect(items()[1]).toBe("Saving…Undo");
    await pass(7000); push("Undo: Ben"); await pass(0);
    expect([items()[1], undone]).toEqual(["Undoing…Undo", []]);
    await land();
    expect([items()[1], undone]).toEqual(["BenDone", ["Ben"]]);
  });
  it("comes back when its write fails, and stays finished when Undo is refused, with a message that names it", async () => {
    push("Done: Ben"); await land(false);
    expect([items()[1], said()[1]]).toEqual(["BenDone", "Not saved: Ben. Storage is full."]);
    refuse = true; await pass(500); await done("Ben"); await pass(500); push("Undo: Ben"); await pass(0);
    expect([items()[1], said()[1]]).toEqual(["Done: BenUndo", "Not saved: Ben. Storage is full.Not undone: Ben. Changed."]);
  });
  it("does not leave while the keyboard focus is on it", async () => {
    screen.getByRole("button", { name: "Done: Ben" }).focus(); await done("Ben"); await pass(20_000);
    expect(items()).toHaveLength(3);
    act(() => (document.activeElement as HTMLElement).blur()); await pass(2200);
    expect(items()).toEqual(["AdaDone", "ChoDone"]);
  });
});
```

- [ ] **Step 2:** Run `tests/features/hold.test.tsx`. Expected: FAIL, no module `hold`.
- [ ] **Step 3:** Implement `heldOrder` and `useHold`. The first `finish` in a list freezes `shown` until its last held row has left. Each list has one timer, started again by every finish and Undo. When it ends, it waits `RECHECK_MS` more while a write is on its way or `place(list).busy`. Otherwise all held rows are marked `leaving` and dropped after `LEAVE_MS`. A write that has not answered after `SLOW_MS` reads "Saving…", and a pressed Undo reads "Undoing…" until it is stored. The message adds a full stop only where `said` has none. `finish` and `undo` ignore a press that began less than `GUARD_MS` after that row last changed, in either direction. Writes and Undos go through `useSaver().run`, which shows the usual message, with "Not saved: " or "Not undone: " and `act.about` before it: the person may be on another page by then. Read the latest state from a ref in timers. Clear all timers when the page unmounts.
- [ ] **Step 4:** Implement `HoldButton` as one `<button>` that stays mounted, so focus stays on it. The press that counts, by `Date.now()`, is the last `pointerdown`, or the first `keydown` of Enter or Space, since the last click or blur. If that `keydown` is a repeat, it counts as minus infinity. Without a press, as from a screen reader, the time of the click counts.
- [ ] **Step 5:** Run it. Expected: PASS.
- [ ] **Step 6:** Commit `feat(dashboard): hold a finished row in its place while it can be undone`.

### Task 13b: What the reviews of Tasks 6f and 13 left

**Files:** Modify `src/features/dashboard/hold.ts`, `useHold.ts`, `HoldButton.tsx`, `src/domain/forget.ts`, `tests/features/hold.test.tsx`, `tests/domain/forget.test.ts`, `tests/domain/interviews.test.ts`. No change of an interface, except that `said` of `Act` reads "Applied to Sable Media (Product Manager)" in its comment.

- [ ] **Step 1: Failing tests for the rows:**
  - After the last Undo, and after a write that failed, the order is kept for 8 seconds, and longer while `place(list).busy`: with Ada, Ben, Cho, finish and undo Ben, let Eve arrive first in the live list, busy all the time. After 20 seconds the rows still read Ada, Ben, Cho, Eve. Not busy any more, and 2 seconds later: Eve, Ada, Ben, Cho.
  - Rows that came after the first click keep the place in which they were first shown: with Ben finished, Xia arrives, then Yan, who comes before Xia in the live list, then Xia changes. The rows end with Xia, Yan each time. Finishing Yan moves nobody.
  - A write that takes 7,990 ms: the row reads "Done: Ben" for 8 seconds from the moment the write is stored, then it leaves. A write that is stored within `SLOW_MS` changes nothing about the time.
  - The clock of the computer goes back by an hour after Done: the next press on Undo counts, and so does the next press on Done after a write that failed. A key held since before the button had the focus still never counts.
  - A `keydown` of Enter without a click, then the row changes, then a real press of Enter: it counts. A Space that goes down 200 ms after Done and comes up at 700 ms does not undo.
  - The same list inside `StrictMode`: a finished row leaves after 8 seconds.
  - The button of an open row holds the icon of the mockup (its line 463), `aria-hidden`: a circle, and in it a check mark with the class `d-tick`. Undo has none. The name of the button stays the same.
- [ ] **Step 2: Failing tests for the sentences:** an offer without a role at "Fernway!", at "Is it Clover?" and at a company that is gone reads "Offer: Fernway! Nothing planned yet.", "Offer: Is it Clover? Nothing planned yet." and "Offer: ? Nothing planned yet.". These hold already and have no test: on Mon, Jan 4 a round on Sun, Jan 17 is next week; on Sun, Jan 10 one on Mon, Jan 11 is next week and one on Mon, Jan 18 is later.
- [ ] **Step 3:** Run both. Expected: FAIL, but for the last two.
- [ ] **Step 4:** Implement. A press whose age is below zero counts, as in `src/ui/Toast.tsx`, and one at minus infinity never does. Only a `keydown` that is a repeat keeps the time of the one before it. The rule that ends a sentence stands once, and `forget.ts` and `useHold.ts` both use it.
- [ ] **Step 5:** Run `tests/domain`, `tests/features/hold.test.tsx` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(dashboard): keep every row in its place until nobody is about to press`.

### Task 13c: A tap counts only where it began

The review of Task 13b tried the rows with a finger in headless Chrome. When rows move while a finger is down, the browser sends the click to the row that is under it by then: a tap on "Done: Cho" wrote "Done: Dan". That row's button saw no `pointerdown`, so the press looks like one of a screen reader. The hook cannot prevent this by waiting, because rows also move for other reasons, such as a change from another window. So the button asks where the press began.

**Files:** Modify `src/features/dashboard/HoldButton.tsx`, `useHold.ts`, `tests/features/hold.test.tsx`.

**Interfaces, produced:** `holding` of `Hold` is true as long as any list of the page keeps its order, so also for the 8 seconds after the last Undo.

- [ ] **Step 1: Failing tests for the button:**
  - `pointerdown` on "Done: Cho", then `pointerup` and `click` on "Done: Dan": nothing is written, in whatever state Dan's row is. The same from any other place of the page. The next press on Dan counts.
  - A bare `click`, as a screen reader or voice control sends it, counts: without any pointer before it, after a pointer press elsewhere that ended in its own click, after one that was cancelled (`pointercancel`, as when a finger scrolls), and after one that came up outside the button and gave no click. This last one holds also when the row changed in between: Done, the write is on its way, pointer down on Undo and pulled off, the write fails, one second later a bare click on "Done: Ben" writes Ben again.
  - Enter and Space count after each of these too.
- [ ] **Step 2: Failing tests for the lists:**
  - `holding` is true from the first Done until the order is free again.
  - The list is drawn by a component of its own that holds its rows, so the page with the hook is not drawn again: with Ben finished, Xia and Yan arrive, and Done on Yan moves nobody.
  - Two lists, `today` and `late`: with a finished row in each, a row that arrives in `today` leaves the order of `late` as it was; a write of 7,990 ms in `late` keeps its row for 8 seconds after it is stored and starts no time in `today`; while only `late` is busy, `today` leaves on time.
- [ ] **Step 3:** Run it. Expected: FAIL, but for the last line, which has no test today.
- [ ] **Step 4:** Implement. One listener for the whole document notes where a pointer went down, however many buttons there are, and forgets it after the click, with `pointercancel`, or when the pointer came up and no click followed. `finish` puts `shown` behind the kept order again, as in Task 13.
- [ ] **Step 5:** Run it, `tests/features` and `npm run typecheck`. Expected: PASS. Then try both cases of the review in the headless Chrome that is already on this Mac, with touch: finger down on "Done: Cho" while Ben's row closes, and just before the order is free.
- [ ] **Step 6: Commit** `fix(dashboard): count a tap only on the button where it began`.

### Task 13d: One pointer answers for a click

What the reviews of Task 13c left. A press counts when it began on the button or on the bare part of its row, where nothing else can be pressed: a phone sends a tap a little beside a button to the button.

**Files:** Modify `src/features/dashboard/HoldButton.tsx`, `tests/features/hold.test.tsx`.

- [ ] **Step 1: Failing tests:**
  - Fingers 1 and 2 go down on the bare part of Ada's and Dan's row and come up together without a click. 150 ms later finger 3 goes down on "Done: Cho" and comes up, and its click falls on "Done: Dan": nothing is written. The same when that click carries the number of a mouse that was never down.
  - Two pointers come up in the same millisecond, and the click has the number of neither: the one that came up last answers. This takes the place of "a click counts when one of those that just came up began there, whatever number it has".
  - A press that went down on an `input`, a `label`, a `select`, a `textarea` or a `summary` in the row does nothing, as with a link.
- [ ] **Step 2: Tests that pass today,** and have to fail when the line they protect is broken:
  - A `HoldButton` in a `<div>`, without an `<li>` around it: a press on it counts, and one that began beside it does nothing.
  - Fingers 1 and 2 are down, 2 is cancelled, and 1 slides from Cho to Dan: nothing is written.
  - In the test with two lists, two rows arrive one after the other in `today` as well, and the order of both lists stays.
- [ ] **Step 3:** Run it. Expected: the tests of Step 1 FAIL.
- [ ] **Step 4:** Implement. The pointer with the click's own `pointerId` answers if it came up less than 500 ms ago or is still down, else the one that came up last, by a running number and not by the clock. All others are left out.
- [ ] **Step 5:** Run it and `npm run typecheck`. Expected: PASS. Then repeat the random run of the review with touch in the headless Chrome that is on this Mac, a quarter of it with two fingers: no tap writes a row on which it did not begin.
- [ ] **Step 6: Commit** `fix(dashboard): let one pointer answer for a click`.

### Task 14: The page: Today, facts, Late, Due next

**Files:** Create in `src/features/dashboard/`: `rows.ts`, `Row.tsx`, `lists.tsx`, `Facts.tsx`, `added.ts`, `StartLines.tsx`. Create `tests/features/dashboardToday.test.tsx`. Modify `DashboardPage.tsx`. Change on purpose: in `tests/features/dashboard.test.tsx` delete "lists what is due this week and what is overdue…" and the line about "Due this week" in "keeps the pipeline cards…"; in `tests/app/unreadableDates.test.tsx`, "keeps the good entries on the dashboard…", expect `Due today` to contain "Call back" and `Due next` to contain "6 with no date" in place of "Overdue" and "Due this week"; and `tests/app/viewer.test.tsx`, see Step 1.

**Interfaces, produced:**

```ts
// rows.ts
interface RowData { key: string; run?: string;            // run: the stage or day, printed once
  look?: "big" | "long" | "day" | "person" | "quiet";    // long: a large row with a text over 44 characters
  lead?: string; task: string; href: string; company: string; role: string;
  warn?: string[]; note?: string;                        // small lines under the task: a clash, limits of the employer; anything else
  when?: string; below?: string;                         // the time; the other place's time under it
  side?: { text: string; strong: boolean }; act?: Act }  // the prep, or the button. A key is unique on the whole page
taskRow(task: Task, acts: Acts | null, more?: Partial<RowData>): RowData      // note: task.closes, unless more has one
interviewRow(i: Upcoming, large: boolean): RowData
interface Acts { task(task: Task): Act; step(job: Job, text: string): Act; contacted(flag: FollowUpFlag, company: string): Act }
actsOf(repo: Repository, state: StoreState): Acts
// lists.tsx
interface ListLimit { over: number; first: number; words: (hidden: number, all: number) => string }
interface Shown { open(list: string): boolean; all(list: string): boolean; toggle(list: string): void; showAll(list: string): void }
useShown(): Shown                                     // the lines that are open, the lists that are shown whole
Rows({ list, rows, hold, shown, limit, empty }: { list: string; rows: RowData[]; hold: Hold<RowData>; shown: Shown; limit?: ListLimit; empty?: string })
Fold({ list, what, who, rows, hold, shown }: { list: string; what: string; who: string; rows: RowData[]; hold: Hold<RowData>; shown: Shown })
Section({ title, count, aside, jump, children }: { title: string; count?: string; aside?: string; jump?: string; children: ReactNode })   // jump: where Facts moves the focus
// Facts.tsx
Facts({ list, people }: { list: DayFact[]; people: { n: number; first: string } | null })
// added.ts: the only file that a later part changes to add a line to this page
interface LineButton { label: string; go: string | (() => void) }  // an address, or what the button does
interface StartLine { id: string; text: string; rest?: string;     // text in bold, rest after it
  href?: string; buttons?: LineButton[] }                          // href: the whole line is a link. buttons: one or two. Neither: only a sentence
type StartPart = "fill" | "newJobs" | "mail" | "recurring"
START: Record<StartPart, () => StartLine[]>                        // in the order of the page; each is a hook, now () => []
useStartLines(): StartLine[]
// StartLines.tsx
StartLines({ lines }: { lines: StartLine[] })
PressButton({ button, primary }: { button: LineButton; primary?: boolean })      // a link or a button
```

A later part puts its hook in the place of its own entry, for example `newJobs: useNewJobLines`, and changes nothing else on this page. The order stands here once, so two branches that each add a line touch different lines of the file. The hook decides by itself for whom it gives lines, such as only for the owner, and gives `[]` when there is nothing to say. `Press` in the shared parts is a saved press with its steps, so a button here is a `LineButton`.

A row with Mark applied has room for the sentences of application limits, wherever it stands: Today, the large place, Due next and the lines that open. They come as `more.warn` of `taskRow`, one for each limit, because `note` holds the closing time. What a press led to ("That is 4 of 3 in 30 days.") is a second sentence in `said`.

| Entry of `START` | Comes from |
|---|---|
| `fill` | filling forms |
| `newJobs` | the new jobs list |
| `mail` | job mail |
| `recurring` | the tracker half of the local helper |

- [ ] **Step 1: Write the failing test**

```tsx
const has = (...parts: string[]) => expect.stringMatching(new RegExp(parts.join(".*")));
const late = (n: number) => Array.from({ length: n }, (_, i) => app(`Late ${10 + i}`, "saved", step(`Step ${10 + i}`, "2026-12-20")));
const sable = app("Sable Media", "saved", { title: "Product Manager", ...onDay("2026-12-25") });
const APPLY = "Apply before the deadline, Sable Media";

it("shows today's interview, then the first three tasks large, and those only", async () => {
  await openAt(now, { apps: [sable, ...["a", "b", "c"].map((n) => app(n, "saved", step("Email", "2026-12-25")))], interviews: [round("a", "2026-12-25T16:00")] });
  expect(Array.from(region("Due today").querySelectorAll("[data-row]")).map((li) => li.classList.contains("d-big"))).toEqual([true, true, true, true, false]);
  expect(rowsOf("Due today").slice(0, 2)).toEqual([has("16:00 System design", "No prep list"), has("Apply before the deadline", "Sable Media", "Product Manager")]);
  expect([screen.getByRole("link", { name: "16:00 System design" }).getAttribute("href"), region("Due today").querySelectorAll("li")[0].querySelector("button")]).toEqual(["#/interviews/a-2026-12-25T16-00", null]);
});
it("says when a deadline closes, and moves the closed ones below everything else, with their button", async () => {
  const early = app("Early", "saved", atTime("2026-12-25T08:00"));
  await openAt(now, { apps: [early, app("Two", "saved", atTime("2026-12-25T14:00")), app("Seoul", "saved", onDay("2026-12-28", "Asia/Seoul"))] });
  expect([rowsOf("Due today"), rowsOf("Due next")[0]]).toEqual([[has("Closes at 14:00", "Two"), has("Closed at 08:00", "Early", "Mark applied")], has("Mon, Dec 28", "Closes at 09:59, end of Dec 28 in Seoul")]); cleanup();
  await openAt(now, { apps: [early, app("Ada", "saved", step("Call", "2026-12-20")), app("Cho", "offer", onDay("2026-12-26"))] });
  expect(rowsOf("Due today")).toEqual(["Nothing is due today.", has("5 days late", "Call", "Ada"), has("Closed at 08:00", "Early")]);
  expect([rowsOf("Due next"), within(region("Due next")).queryByRole("button")]).toEqual([[has("Sat, Dec 26", "Deadline", "Cho")], null]);
});
it("uses the smaller type in the large place from 45 characters on, and keeps whole texts in tooltips", async () => {
  const text = (n: number) => "Write to the recruiter about the take home and ask".slice(0, n);
  await openAt(now, { apps: [app("Ada", "final", step(text(44), "2026-12-25")), app("Ben", "saved", step(text(45), "2026-12-25"))] });
  expect(Array.from(region("Due today").querySelectorAll("[data-row]")).map((li) => li.classList.contains("d-long"))).toEqual([false, true]);
  expect([text(45), "Ben", "Data Engineer"].map((title) => region("Due today").querySelectorAll(`[title="${title}"]`).length)).toEqual([1, 1, 2]);
});
it("names one thing to do when nothing is due, and counts the rest", async () => {
  await openAt(now, { apps: [app("Noru Bank", "final", step("Send thank-you note", "2026-12-17")), ...late(2)] });
  expect(rowsOf("Due today")).toEqual(["Nothing is due today.", has("8 days late", "Send thank-you note", "Noru Bank")]);
  expect(within(region("Late")).getByText("2 more")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Send thank-you note" }).getAttribute("href")).toBe("#/applications/Noru-Bank");
});
it("marks applied with one click, says so, and takes it back", async () => {
  const db = await openAt(now, { apps: [{ ...sable, ...step("Ask Ada", "2026-12-28") }] });
  const stored = async () => (await db.doc("applications/Sable-Media").get()).data();
  await press(`Mark applied: ${APPLY}`);
  expect(await stored()).toMatchObject({ statusId: "applied", appliedAt: "2026-12-25", nextAction: "Ask Ada" });
  expect(rowsOf("Due today")).toEqual(["Applied to Sable Media (Product Manager)Undo", "Today is done."]);
  expect(screen.getByText("Applied to Sable Media (Product Manager). Undo is available.")).toBeTruthy();
  await pass(500); await press(`Undo: ${APPLY}`);
  expect([(await stored())?.appliedAt, rowsOf("Due today")]).toEqual([undefined, [has("Apply before the deadline")]]);
});
it("keeps what was done when the page is left, without its Undo", async () => {
  const db = await openAt(now, { apps: [sable] });
  await press(`Mark applied: ${APPLY}`); await go("#/companies"); await go("#/");
  expect([(await db.doc("applications/Sable-Media").get()).data()?.statusId, screen.queryByRole("button", { name: /^Undo/ })]).toEqual(["applied", null]);
});
it("keeps the words of a finished row without its Undo when the storage fails", async () => {
  let ending!: ReturnType<typeof failingDb>;
  await openAt(now, { apps: [sable], db: (real) => (ending = failingDb(real)).db }); await press(`Mark applied: ${APPLY}`);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); act(() => { ending.fail(); }); await pass(0); warn.mockRestore();
  expect([rowsOf("Due today"), screen.queryByRole("button", { name: /^(Undo|Mark applied)/ })]).toEqual([["Applied to Sable Media (Product Manager)", "Today is done."], null]);
});
it("adds the role to the names when a company has two open applications", async () => {
  await openAt(now, { apps: [{ ...sable, id: "one" }, { ...sable, id: "two", title: "Designer" }] });
  expect(screen.getAllByRole("button", { name: /^Mark applied/ }).map((b) => b.getAttribute("aria-label"))).toEqual([`Mark applied: ${APPLY}, Designer`, `Mark applied: ${APPLY}, Product Manager`]);
});
it("chooses the next large task only when no Undo is left", async () => {
  await openAt(now, { apps: [app("Ada", "final", step("First", "2026-12-20")), app("Ben", "saved", step("Second", "2026-12-20")), app("Cho", "saved", step("Third", "2026-12-20"))] });
  await press("Done: First, Ada");
  expect([rowsOf("Due today"), rowsOf("Late").length]).toEqual([["Nothing is due today.", "Done: First, AdaUndo"], 2]);
  await pass(8300);
  expect([rowsOf("Due today")[1], rowsOf("Late")]).toEqual([has("Second"), [has("Third")]]);
});
it("keeps a finished row and its Undo when the window gets wider and when midnight comes", async () => {
  await openAt(at("2026-12-25T23:59"), { apps: [app("Ada", "saved", step("First", "2026-12-25")), app("Ben", "saved", step("Second", "2026-12-25")), app("Cho", "saved", step("Third", "2026-12-26"))] });
  await pass(55_000); await press("Done: First, Ada"); act(() => media("(min-width: 1360px)")); await pass(6000);
  expect(rowsOf("Due today")[0]).toBe("Done: First, AdaUndo");
  await press("Undo: First, Ada");
  expect([rowsOf("Due today"), rowsOf("Late")]).toEqual([[has("Third")], [has("First"), has("Second")]]);
});
it("keeps the height of a finished row until it leaves", async () => {
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(74);
  await openAt(now, { apps: [sable] }); await press(`Mark applied: ${APPLY}`);
  const row = region("Due today").querySelector<HTMLElement>("[data-row]") as HTMLElement;
  expect([row.style.minHeight, row.classList.contains("d-leaving")]).toEqual(["74px", false]);
  await pass(8000);
  expect([row.style.height, row.classList.contains("d-leaving")]).toEqual(["74px", true]);
  height.mockRestore();
});
it("prints a stage once, and opens the passed deadlines in place", async () => {
  await openAt(now, { apps: [sable, ...late(2), app("Gone", "saved", onDay("2026-12-19")), app("Both", "final", step("x", "2026-12-20")), app("Two", "saved", { ...step("y", "2026-12-20"), ...onDay("2026-12-19") })] });
  expect([Array.from(region("Late").querySelectorAll(".d-first .d-key")).map((k) => k.textContent), rowsOf("Late")[0], rowsOf("Late").find((text) => text?.includes("Two")), rowsOf("Late").at(-1)]).toEqual([["Final round", "Saved"], has("Final round", "x", "Both", "5 days late"), has("Deadline passed 6 days ago", "Two"), "1 more deadline passed, not appliedGoneShow"]);
  await press("Show: 1 more deadline passed, not applied");
  expect(rowsOf("Late").at(-1)).toEqual(has("Deadline passed", "Gone", "6 days ago", "Mark applied"));
});
it("shows twelve whole, ten of thirteen, then the rest with the focus on the first new one", async () => {
  await openAt(now, { apps: [sable, ...late(12)] }); expect(rowsOf("Late")).toHaveLength(12); cleanup();
  await openAt(now, { apps: [sable, ...late(13)] });
  await press("Show 3 more");
  expect([rowsOf("Late").length, document.activeElement?.textContent]).toEqual([13, "Step 20"]);
});
it("opens eleven rows as ten and one more, and hides them again", async () => {
  await openAt(now, { apps: [sable, ...late(11).map((a) => ({ ...a, nextActionDue: undefined }))] });
  await press("Show: 11 with no date"); expect(rowsOf("Due next").length).toBe(13);   // a sentence, the line, ten rows, the button
  await press("Show 1 more"); expect([rowsOf("Due next").length, document.activeElement?.textContent]).toEqual([13, "Step 20"]);
  await press("Hide: 11 with no date"); expect(rowsOf("Due next")).toHaveLength(2);
});
it("shows five on a phone, then all", async () => {
  media("(max-width: 720px)"); await openAt(now, { apps: [sable, ...late(11)] });
  expect(rowsOf("Late")).toHaveLength(6); await press("Show all 11 late");
  expect(rowsOf("Late")).toHaveLength(11);
});
it("shows no Late when nothing is late, and lists what is next by day", async () => {
  await openAt(now, { apps: [sable, app("Ada", "saved", step("Call", "2026-12-26")), app("Ben", "saved", step("Far", "2027-01-01")), app("Cho", "final", step("Someday")), app("Dee", "saved", step("One day"))] });
  expect([screen.queryByRole("region", { name: "Late" }), within(region("Due next")).getByText("Next 7 days")]).toEqual([null, expect.anything()]);
  expect(rowsOf("Due next")).toEqual([has("Sat, Dec 26", "Call", "Tomorrow"), "1 after that, from Fri, Jan 1BenShow", "2 with no date1 final round, 1 savedShow"]);
});
describe("lines of later parts below the facts", () => {
  const noLines = { ...START }, go = vi.fn(), copy = vi.fn(), seed = { apps: [app("Noru Bank", "offer", { appliedAt: "2026-12-01" }), ...late(2)] };
  const list = () => document.querySelector<HTMLElement>(".d-starts");
  afterEach(() => { Object.assign(START, noLines); });
  it("are none now", async () => { await openAt(now, seed); expect([list(), document.querySelector(".d-facts")]).toEqual([null, expect.anything()]); });
  it("stand right below them in a fixed order, as one or two buttons, a link or a sentence", async () => {
    START.recurring = () => [{ id: "check", text: "The morning check has not run since Wed, Dec 23.", buttons: [{ label: "I stopped this job", go }] }];
    START.mail = () => [{ id: "answers", text: "2 answers in your mail", href: "#/mail" }];
    START.newJobs = () => [{ id: "finds", text: "12 new jobs to look at", rest: "Oakline, Sable Media, 6 more.", href: "#/new" }, { id: "failed", text: "One page could not be read." }];
    START.fill = () => [{ id: "fill", text: "Handed to Claude at 14:02. Press Enter in the new session to begin.", buttons: [{ label: "Open it again", go }, { label: "Copy the text", go: copy }] }];
    await openAt(now, seed);
    expect(Array.from(list()?.children ?? []).map((li) => li.textContent)).toEqual(["Handed to Claude at 14:02. Press Enter in the new session to begin.Open it againCopy the text", "12 new jobs to look at Oakline, Sable Media, 6 more.", "One page could not be read.", "2 answers in your mail", "The morning check has not run since Wed, Dec 23.I stopped this job"]);
    expect([list()?.previousElementSibling?.className, list()?.nextElementSibling === region("Late")]).toEqual(["d-facts", true]);
    expect(within(list() as HTMLElement).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["12 new jobs to look at Oakline, Sable Media, 6 more.", "#/new"], ["2 answers in your mail", "#/mail"]]);
    fireEvent.click(screen.getByRole("button", { name: "Copy the text" }));
    expect([go.mock.calls.length, copy.mock.calls.length]).toEqual([0, 1]);
    fireEvent.click(screen.getByRole("button", { name: "Open it again" }));
    expect([go.mock.calls.length, copy.mock.calls.length]).toEqual([1, 1]);
  });
});
```

  In `viewer.test.tsx`:
  - `RECORDS` gets one more saved job with only a deadline that has passed, and one with only the step "Write to the team lead", without a date. So a viewer has lines that open. Two more cards join the exact list for the board.
  - "has something in every list of the dashboard…": Due today has "Ask about the team", Late has "1 more deadline passed, not applied", and Due next has "Finish the letter", "Apply before the deadline" and "1 with no date".
  - The names of these lines, "button Show: …", go into `MAY["/"]`. A new stop "/ opened" visits "/" and presses each button "Show: …" that is there. Its names in `MAY` are those of "/" with Hide in place of Show. It is a stop of its own because `pressEverything` gives up on what lies too many presses deep. "finds nothing else switched on in a tracker that is still empty" leaves out the names with Show and Hide, as it does with the rounds.
  - The names with "Done: " and "Mark applied: " go into `EDITOR`, for "/" and for "/ opened", which has "button Add job" too.
- [ ] **Step 2:** Run `tests/features/dashboardToday.test.tsx`. Expected: FAIL, no region "Due today".
- [ ] **Step 3: Implement the rows.** A row is `<li class="d-row" data-row={key}>`, directly around its button, because the button asks its `<li>` where a press began (Task 13c), with the parts and class names of the mockup (lines 108-256), each with the prefix `d-`. Where a row is looked up by its key, quote it with `JSON.stringify`: jsdom has no `CSS.escape`. The first row of a run has `d-first`; the others keep its label visually hidden. The task is the one link. Task, company and role have their whole text as `title`, because each is cut after two lines. Names of buttons and messages cut a step over 60 characters at a word, with "…". Rows in Late, and the large late one, have `lateNote` in `note`; an interview has its clash in `warn` and its night in `note`. Go by `list` and by `now`, never by `days` or by the clock: a deadline in Today can have `days` below 0 (the end of the day in a zone further west), and a round that has started shows its time and not "Now" while a later one of its application is on. All small lines of a row stand in one `<span class="d-note">`, each in a `<span>` of its own, warnings first with the class `d-clash`: on a phone they share one place of the grid. A finished row keeps the height it had as `min-height`, and sets its height before it gets `d-leaving`, so that it closes smoothly. The time reads "8 days late" in Late, "6 days ago" or "Yesterday" for passed deadlines (`closedAgo(task, today)`, never `agoWords(task.days)`: the days count from the closing), "Tomorrow" or "In 3 days" in Due next.
- [ ] **Step 4: Implement the lists.** `Fold` and the lists follow "Lists that open" in the design. The press on "Show 3 more" moves the focus to the first new link.
- [ ] **Step 5: Implement the page.**
  - One `useHold` and one `useShown` for the whole page, above everything that `useMedia` moves. When such a move takes the focus away, it goes back to the same row. The plan and all counts leave out `hold.held`. Call `hold.rows` while the page that has the hook is drawn, for every list each time. While `hold.holding`, which lasts until no list keeps its order any more, pass as `keepLead` the key of the task that was large before the first click, or null.
  - `Acts` is null while `repo.readOnly`, which is true for a viewer and once the storage has failed: ask it in a component that calls `useAppState()`, so that it is drawn again when that changes. `Row` asks the same, because a row of a later part brings its own `act`. Then no row has a button, except the lines that open a list. A finished row keeps its words but not its Undo, and a focus that was on it goes to the heading of its list. Who sees people and resumes goes by `state.canEdit`.
  - Busy: a held row of that list has `:focus-visible` in it, or, where `(hover: hover)` matches, that row or any row button of the page matches `:hover`, so that nothing slides under a pointer that is about to press. When a row leaves with the focus in it, the focus goes to the next row, else the one before, else the heading.
  - Order of Today: interviews, open tasks, the sentence as an item of its own, the large task, closed deadlines. A finished row stays where it was. "Today is done." once a task of today was finished here on that day.
  - Words the design does not give: the folded line names up to three companies, then "and 4 more"; the one for steps with no date counts stages instead. A row under Easy to forget can have its company as `task` and none in `company`: then `task` is the name. When only that line is left in Late, "Nothing is late.", or "Nothing else is late." under a late large task. An empty Due next: "Nothing is due in the next 7 days.", or "Nothing else is due in the next 7 days." when the large task came from it. "Furthest stage first" shows from two rows on.
  - `Facts` links to the application or the interview. Clash and people facts are buttons that scroll to the section and focus its heading, because a `#name` would change the page. The people fact, "**7** to contact, Noor Haddad first.", shows only below 1360 px and to those who see people (`state.canEdit`).
  - The heading Due next has the aside "Next 7 days".
  - `<StartLines lines={useStartLines()} />` right below the facts. `useStartLines` calls every entry of `START`, always all of them and in their order, because they are hooks. Without a line it renders nothing. The offer line under Facts links to `#/applications/<id>`.
  - `hold.message` in one visually hidden `role="status"`.
  - The old cards, interviews, follow-ups and funnel stay below until Tasks 15 and 16. The new parts have no styles until Task 19.
- [ ] **Step 6:** Run it, `tests/features/dashboard.test.tsx` and `tests/app`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(dashboard): show what to do today, what is late and what is next, and act on it`.

### Task 15: The page: Interviews, People to contact, Easy to forget

**Files:** Create `src/features/dashboard/Interviews.tsx`, `tests/features/dashboardSide.test.tsx`. Modify `DashboardPage.tsx`, `rows.ts`, `added.ts`, `src/domain/agenda.ts` (`today` in `followUpFlags`), `tests/domain/agenda.test.ts`. Delete `AgendaList.tsx`. Change on purpose: `tests/app/viewer.test.tsx`, see Step 1; in `tests/features/dashboard.test.tsx` delete "shows upcoming interviews in the home zone and follow-up flags"; and in `tests/app/unreadableDates.test.tsx` expect `Interviews` to contain "Mon, Jan 5, 2099", `People to contact` to be "Contact 4" and "Good contact", and `Easy to forget` to contain "7 interviews with no time yet".

**Interfaces, produced:**

```ts
// Interviews.tsx
Interviews({ all, compact, away, hold }: { all: Upcoming[]; compact: boolean; hold: Hold<RowData>;
  away: string })                                                  // the sentence in place of the list, always "" until Task 17
// rows.ts
personRow(flag: FollowUpFlag, state: StoreState, settings: Settings, acts: Acts | null): RowData
quietRow(row: QuietRow, acts: Acts | null): RowData
// added.ts
interface ForgetLine { id: string; text: (left: number) => string; rows: RowData[] }      // left: the rows not finished here
type ForgetPart = "limits" | "messages" | "thankYou"
FORGET: Record<ForgetPart, () => ForgetLine[]>                     // in the order of the page; each is a hook, now () => []
useForgetLines(): ForgetLine[]
```

Easy to forget shows one list of `ForgetLine`: those of `useForgetLines()` first, then one for each `QuietLine`, made with `quietText` and `quietRow`. A later part puts its hook in the place of its own entry, as under Task 14. It gives a line only when it has something to say. Without rows a line is a sentence and has no Show. The keys of its rows start with the name of its entry, because a key is unique on the page. While one of its rows is held, the page keeps the line with its words, also when the hook no longer gives it. Rows can have a button: their `Act` gives Undo as everywhere.

| Entry of `FORGET` | Comes from |
|---|---|
| `limits` | application limits |
| `messages`, `thankYou` | messages: copied but not marked as sent, and sent but not fully recorded; then interviews without a thank-you |

- [ ] **Step 1: Write the failing test**

```tsx
const seed = {
  apps: [app("Noru Bank", "final", { appliedAt: "2026-12-20", recruiterContactId: "Noor-Haddad" }), app("Clover Legal", "applied", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true) }), app("Fernway")],
  interviews: [round("Noru Bank", "2026-12-28T16:00", {}, "Asia/Seoul")], contacts: [person("Noor Haddad", "2026-11-22", { companyId: "Noru-Bank" })],
};
it.each([[[]], [["(max-width: 571px)"]], [["(min-width: 1360px)"]]])("shows both clocks, the night and the prep, with %j", async (queries) => {
  media(...queries); await openAt(now, seed);
  for (const part of ["Mon, Dec 28", "02:00", "Noru Bank", "ystem design", "16:00", "in Seoul", "No prep list", "Late Sunday night"]) expect(region("Interviews").textContent).toContain(part);
  expect([within(region("Interviews")).getByText("Next 7 days"), within(region("Interviews")).getByRole("link").getAttribute("href")]).toEqual([expect.anything(), "#/interviews/Noru-Bank-2026-12-28T16-00"]);
});
it.each([["Mon", "2026-12-28", []], ["today", "2026-12-25", []], ["Mon, side column", "2026-12-28", ["(min-width: 1360px)"]]])("says it on both rows when two are at the same time: %s", async (_n, day, queries) => {
  const prep = (...done: boolean[]) => ({ prepChecklist: done.map((d, i) => ({ id: `${i}`, text: "x", done: d })) });
  media(...queries); await openAt(now, { apps: seed.apps, interviews: [round("Noru Bank", `${day}T16:00`, prep(false)), round("Fernway", `${day}T16:00`, prep(true, false))] });
  const own = region(day === "2026-12-25" ? "Due today" : "Interviews");
  expect(["Same time as Fernway", "Same time as Noru Bank", "No prep yet", "Prep 1 of 2"].map((text) => within(own).getByText(text).tagName)).toEqual(["SPAN", "SPAN", "B", "SPAN"]);
  expect(screen.getByRole("button", { name: /Same time Fernway and Noru Bank are both at 16:00/ })).toBeTruthy();
});
it("says how many more interviews there are, and opens them", async () => {
  await openAt(now, { apps: seed.apps, interviews: [1, 2, 3, 4, 5, 6, 7].map((d) => round("Noru Bank", `${now.plus({ days: d }).toISODate()}T10:00`)) });
  expect(screen.getByRole("link", { name: "1 more after Thu, Dec 31" }).getAttribute("href")).toBe("#/interviews");
});
it("notes a contact with one click", async () => {
  const db = await openAt(now, seed);
  expect(rowsOf("People to contact")).toEqual([expect.stringMatching(/Noor Haddad.*Noru Bank.*Recruiter.*33 days ago/)]);
  const last = async () => (await db.doc("contacts/Noor-Haddad").get()).data()?.lastContactedAt;
  expect([screen.getByRole("link", { name: "Noor Haddad" }).getAttribute("href"), region("People to contact").textContent]).toEqual(["#/contacts/Noor-Haddad", expect.stringMatching(/^People to contact1Noor/)]);
  await press("Contacted: Noor Haddad, Noru Bank"); expect(await last()).toBe("2026-12-25");
  await pass(500); await press("Undo: Noor Haddad, Noru Bank"); expect(await last()).toBe("2026-11-22");
});
it("follows ten and more for thirteen people", async () => {
  const contacts = Array.from({ length: 13 }, (_, i) => person(`Person ${10 + i}`));
  await openAt(now, { apps: contacts.map((c, i) => app(`Co ${10 + i}`, "applied", { recruiterContactId: c.id })), contacts });
  await press("Show 3 more"); expect(rowsOf("People to contact")).toHaveLength(13);
});
it("opens each line in place, with Done only for what the person waits for, and keeps the line until its Undo is gone", async () => {
  await openAt(now, seed);
  expect(rowsOf("Easy to forget")).toEqual(["1 not applied yet, nothing plannedFernwayShow", "1 waiting past your dateClover LegalShow"]);
  await press("Show: 1 not applied yet, nothing planned"); await press("Show: 1 waiting past your date");
  expect(within(region("Easy to forget")).getByRole("link", { name: "Fernway" }).closest("li")?.querySelector("button")).toBeNull();
  await press("Done: Wait for a reply, Clover Legal");
  const undo = () => screen.getByRole("button", { name: "Undo: Wait for a reply, Clover Legal" });
  undo().focus(); act(() => media("(min-width: 1360px)")); act(() => media());
  expect([rowsOf("Easy to forget").at(-1), document.activeElement]).toEqual([expect.stringContaining("Done: Wait for a reply, Clover LegalUndo"), undo()]);
  undo().blur(); await pass(10_300);
  expect(rowsOf("Easy to forget")).toHaveLength(2);
});
it("opens the application, or the interview when the row has one, and the offer line opens the application", async () => {
  await openAt(now, { apps: [app("Fernway"), app("Ada", "offer", { appliedAt: "2026-12-01" })], interviews: [round("Fernway", "2026-12-20T16:00")] });
  await press("Show: 1 not applied yet, nothing planned"); await press("Show: 1 past interview with no result");
  expect(within(region("Easy to forget")).getAllByRole("link", { name: "Fernway" }).map((a) => a.getAttribute("href"))).toEqual(["#/applications/Fernway", "#/interviews/Fernway-2026-12-20T16-00"]);
  expect(screen.getByText(/Nothing planned yet\./).closest("a")?.getAttribute("href")).toBe("#/applications/Ada");
});
const noLines = { ...FORGET };
afterEach(() => { Object.assign(FORGET, noLines); });
it("puts lines of later parts first, in a fixed order, with rows that open and can be finished, or as a sentence", async () => {
  let sent = false;
  const back = vi.fn(async () => { sent = false; }), row = (part: string, more: Partial<RowData>): RowData => ({ key: `${part}:1`, look: "quiet", task: "Fernway", href: "#/companies/Fernway", company: "", role: "", ...more });
  FORGET.thankYou = () => sent ? [] : [{ id: "thankYou", text: (n) => `${n} interview without a thank-you`, rows: [row("thankYou", { task: "Ada Moss", company: "Noru Bank", act: { label: "Sent", said: "Thanked Ada Moss", about: "Ada Moss, Noru Bank", write: async () => { sent = true; return back; } } })] }];
  FORGET.messages = () => [{ id: "messages", text: () => "Your messages could not be loaded. Reload the page.", rows: [] }];
  FORGET.limits = () => [{ id: "limits", text: (n) => `${n} company at its limit`, rows: [row("limits", { warn: ["3 of 3 this half year", "1 of 1 this month"], note: "Closes Mon, Dec 28" })] }];
  await openAt(now, seed);
  expect(rowsOf("Easy to forget").slice(0, 4)).toEqual(["1 company at its limitFernwayShow", "Your messages could not be loaded. Reload the page.", "1 interview without a thank-youNoru BankShow", "1 not applied yet, nothing plannedFernwayShow"]);
  await press("Show: 1 company at its limit"); await press("Show: 1 interview without a thank-you");
  expect([rowsOf("Easy to forget")[1], rowsOf("Easy to forget")[4]]).toEqual([expect.stringMatching(/Fernway.*3 of 3 this half year.*1 of 1 this month.*Closes Mon, Dec 28/), expect.stringMatching(/Ada Moss.*Noru Bank.*Sent$/)]);
  await press("Sent: Ada Moss, Noru Bank"); await pass(500);
  expect(rowsOf("Easy to forget")[4]).toBe("Thanked Ada MossUndo");
  await press("Undo: Ada Moss, Noru Bank");
  expect([back.mock.calls.length, rowsOf("Easy to forget")[4]]).toEqual([1, expect.stringMatching(/Sent$/)]);
});
it("stands beside the list on a wide window, without the line about people, and jumps without changing the address", async () => {
  await openAt(now, { ...seed, apps: [...seed.apps, app("Ada", "saved", step("Call", "2026-12-20")), app("Ben", "saved", step("Call", "2026-12-20"))] });
  const order = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).slice(0, 5);
  const people = () => screen.queryByRole("button", { name: /1 to contact, Noor Haddad first\./ });
  fireEvent.click(people() as HTMLElement);
  expect([order(), document.activeElement?.textContent, window.location.hash]).toEqual([["Late", "Interviews", "Due next", "People to contact", "Easy to forget"], "People to contact", "#/"]);
  act(() => media("(min-width: 1360px)"));
  expect([order(), people()]).toEqual([["Late", "Due next", "Interviews", "People to contact", "Easy to forget"], null]);
});
```

  In `agenda.test.ts`, at the end of "flags contacts that are due for a follow-up…", add `expect(followUpFlags(records, { ...settings, homeTz: "KST" }, now).map((f) => f.contact.name)).toEqual(["Min", "Dana"]);`.

  In `viewer.test.tsx`:
  - The region "Upcoming interviews" is "Interviews" now, with "Tue, Jan 12". The lines "1 not applied yet, nothing planned" and "1 past interview with no result" join the names with Show and Hide.
  - "reads that contacts are hidden, not that there are none": the dashboard has no region "People to contact" for a viewer and no word about contacts. The companies stay as they are there.
  - "is the only one who reads it…": the region "People to contact" says "No one to contact.".
  - "Contacted: …" and the button of the fact about people go into `EDITOR`, for both stops of the dashboard.
- [ ] **Step 2:** Run `tests/features/dashboardSide.test.tsx` and `tests/domain/agenda.test.ts`. Expected: FAIL, no region "Interviews", and Dana is missing.
- [ ] **Step 3:** Implement. `followUpFlags` reads today through `usableZone`, as everything else on the page. From 1360 px Interviews, People and Easy to forget stand in an `<aside>`, else in the list in the order of the design. `compact` is true in that column and up to 571 px, and gives the mockup's short form (`.iv`, lines 210-217). Otherwise an interview is a normal row with its prep where the button would be. In both forms it opens `#/interviews/<id>`. Prep words: "Prep 2 of 5", "No prep yet" as `<b>`, "No prep list" in grey. After the heading stand the number of interviews listed, and the words of `interviewWindow`. A row under Easy to forget opens its interview when it has one, else the application. People come from `followUpFlags`, aside "By last contact" from two, "Never" for no contact yet, and are left out for a viewer. Their rows print the days twice, as `.d-when` and `.d-ago` like the mockup: CSS shows one of them. Empty: "No interviews planned." and "No one to contact.".
- [ ] **Step 4:** Run both and `tests/app`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(dashboard): show interviews, people to contact and what is easy to forget`.

### Task 16: The page: Applications by stage

**Files:** Create `src/features/dashboard/StageSection.tsx`, `tests/features/dashboardStages.test.tsx`. Modify `DashboardPage.tsx`. Delete `FunnelChart.tsx` and `tests/features/dashboard.test.tsx`. Change on purpose: in `tests/app/App.test.tsx` every wait for "Total" becomes one for the heading "Today", and the line about "Interviewing" goes; `tests/app/viewer.test.tsx` and `tests/features/settings.test.tsx`, see Step 1.

- [ ] **Step 1: Write the failing test**

```tsx
it("reads each stage in words, links to its list, and splits by resume", async () => {
  await openAt(now, { apps: [app("a"), app("b", "applied"), app("c", "rejected", { maxStageRank: 3 })] });
  expect(screen.getByRole("link", { name: "Applied, 1 now, 2 got this far" }).getAttribute("href")).toBe("#/applications?status=applied");
  expect(screen.getByText("2 open, 1 closed: Rejected (1).")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "By resume" }));
  expect(screen.getByRole("rowheader", { name: "No resume linked" })).toBeTruthy();
  expect(screen.getByText("How many got this far, and their share of those applied. 2 open, 1 closed: Rejected (1).")).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 2 }).at(-1)?.textContent).toBe("Applications by stage");
});
it("follows a changed list of stages, and has no Mark applied without that stage", async () => {
  const phoned = (l: StatusEntry[]) => [...l, { id: "phoned", label: "Phoned", group: "open" as const, stageRank: 4 }], usual = settings.pickLists.statuses.filter((s) => s.group === "open").length;
  const seen = () => { const section = region("Applications by stage"); return [section.querySelectorAll(".d-stage").length, section.style.getPropertyValue("--stages"), section.classList.contains("d-tall"), screen.queryAllByRole("button", { name: /^Mark applied/ }).length]; };
  for (const [set, n] of [[appliedArchived, usual - 1], [withoutApplied, usual - 1], [stages(phoned), usual + 1]] as const) {
    await openAt(now, { settings: set, apps: [app("a", "saved", onDay("2026-12-25"))] });
    expect(seen()).toEqual([n, String(n), n > 9, set.pickLists.statuses.some((s) => s.id === "applied" && !s.archived) ? 1 : 0]); cleanup();
  }
});
```

  In `viewer.test.tsx` the three waits for "Total" become the heading "Today" and then `settle()`. "input By resume version" leaves `MAY`, and "input By resume" goes into `EDITOR`, each for both stops of the dashboard. "reads in the funnel that a resume is hidden…" becomes "has no By resume". "is the only one who reads it…" presses "By resume" and finds "Deleted resume" in the region "Applications by stage".

  In `settings.test.tsx`, "counts no job at a stage that was lost while another one was added in its place" reads the names of the links in the region "Applications by stage": "Applied, 0 now, 3 got this far", "Phone call, 3 now, 3 got this far" and "Screening, 0 now, 0 got this far".
- [ ] **Step 2:** Run `tests/features/dashboardStages.test.tsx`. Expected: FAIL, no such link.
One more row, for `highestRank` of the shared base: 10 jobs at Applied, 3 at Screening and 12 rejected ones that have only an applied date give 25 for Applied and "3, 12%" for Screening.

- [ ] **Step 3:** Implement `StageSection()`. Three radios, "All", "By channel" and "By resume" (editors only, and from Task 17 on only when the resumes have arrived). All: an ordered list where the link's `aria-label` carries the words, with "40% of those that applied" after them when there is a share (`shareWords` and `shareOf` of Task 6c, on the screen too, and "their share of those applied" in the line above is "their share of all" where `shareOf` says so), and the numbers beside it are `aria-hidden`. A split is a real table with a header for each row, whose key is the `id`, because two deleted resumes have one name, plus one line of text for each row that CSS shows on a phone instead. A share follows its number: "4, 40%". The bar is the part of all applications. Guard against none. The section carries the number of stages as `--stages`, and the class `d-tall` when there are more than nine: Task 19 then uses the upright form and the text at every width.
- [ ] **Step 4:** Run it, `tests/app` and `tests/features/settings.test.tsx`. Expected: PASS. `git grep -nE '"(Funnel|Total|Follow-ups)"|funnel-count' -- tests` finds nothing.
- [ ] **Step 5:** Commit `feat(dashboard): show applications by stage in place of the counters and the funnel`.

### Task 16b: What the reviews of the page left

**After the shared base (4173378) is merged in.** Each step begins with its failing test.

**Files:** Modify `src/store/repository.ts` (`quick`, `undoQuick`), `src/domain/forget.ts` (`DayFact`, `facts`), in `src/features/dashboard/`: `HoldButton.tsx`, `DashboardPage.tsx`, `lists.tsx`, `added.ts`, `Facts.tsx`, `rows.ts`, `StageSection.tsx`, and their tests. Change on purpose: `tests/app/App.test.tsx`, `tests/app/viewer.test.tsx`.

- [ ] **Step 1: A press starts from what the storage holds.** `quick` and `undoQuick` go through `change` of the repository, like every other change of a record, and no longer read the copy of the page themselves. Tests in `tests/store/quick.test.ts`, with a list that is only the browser's own old copy (`tests/store/deafDb.ts` or its like in `repository.test.ts`): Mark applied keeps the notes that another window has written, and so does its Undo; a step that another window has replaced is not finished, nothing is written and the error is "changed"; a record that is gone gives the error of `change`, "not_found". An Undo with nothing left to take back still writes nothing.
- [ ] **Step 2: A pointer that is still down has not clicked.** In `HoldButton.tsx`, a click whose number belongs to a pointer that is still down is asked of the one that came up last, if that was less than 500 ms ago, and only else of the one that is down. WebKit gives a finger's click the number of the mouse. So: mouse down on the page, 5 s later a finger taps Cho, and its click with the number of the mouse falls on Dan because the rows moved: nothing is written. The older test "one that is still down answers for a click with its number, which counts then" expects nothing where the other one has just come up on the page, and still counts where none has. Two breaks that no test notices today get one each: the pointer that answered is used up also when the number was a wrong one (finger 1 down on Cho and up, a click with number 7 on the page, a second one on Dan: Dan counts), and a click after 499 ms still belongs to its pointer.
- [ ] **Step 3: "Today is done." is only said when it is.** A task counts as finished here from an accepted press on, and no longer once it was undone or its write was refused. Tests, each with one task due today and another window that moves it to the 28th afterwards: after Undo, and after a refused write, the sentence is "Nothing is due today.". A press that is too early to count adds nothing either.
- [ ] **Step 4: Nothing that stands there disappears behind "Show more" while an Undo shows.** While a list keeps its order, it shows at least as many rows as at the first press, and only rows that are new go behind the button. Tests: twelve late rows, one finished, a thirteenth arrives: all twelve stay, below them "Show 1 more"; six late and ten of today with an Undo in Late at midnight: the six stay. The focus stays where it was.
- [ ] **Step 5: The focus.** (a) The link of a row has the focus and its button is pressed without taking it, as voice control does: the focus goes to the button of the row, now Undo, and not to the heading. (b) The fact about people had the focus and goes, because the window became wide: the focus goes to the heading "People to contact".
- [ ] **Step 6: Names of lines cannot meet.** `useStartLines` and `useForgetLines` put the name of the entry before the id of each line (`messages:copied`). The comment at `id` says that it only has to differ within its entry. The keys of rows keep their rule. Test: two entries that both use the id "a" open, finish and undo each by itself, and React warns of nothing.
- [ ] **Step 7: Counts.** In a line that opens, the number behind a stage leaves out finished rows ("Final round (0), Saved (1)"), while the name stays, because it holds the height of the line. "and 2 more" behind companies stays as it is: it counts the companies that are not named. A comment says both.
- [ ] **Step 8: A clash is there where its fact leads.** The fact leads to the list Interviews when all its rounds are among those that `interviewWindow` shows, else to the page (`#/interviews`). Test with five rounds in the next days and a clash in twenty.
- [ ] **Step 9: What a share is of** (`StageSection.tsx`). In All, when at least one stage shows a share, "Shares are of those that applied." stands before the counts, or "Shares are of all." without an Applied stage. In a split, "How many got this far." when no cell shows a share, else "How many got this far, and their share of those applied.", or "How many got this far, and the share of all in that row." without an Applied stage. The line for a phone begins at Applied, as in the mockup, and names the stages before it only for a row in which nobody got to Applied. The tests of Task 16 that say otherwise change with it.
- [ ] **Step 10: Rules without a test.** `App.test.tsx`, "connects to a db and shows the dashboard…": one application is seeded, and the region "Applications by stage" is found, so that a page that is blank or never arrives fails it. The three choices are found as the radio group "Show the stages for" and share one name. With a storage that fails, the people stay without their buttons. In the middle form of an interview a round that falls on another day at its place says that day. Contacted compares with the date that the page showed. A person's row and "No prep yet" keep the classes that Task 19 styles (`look: "person"`, `d-none`). `personRow` takes the name of its company from `companyName`.
- [ ] **Step 11:** The limits of 120 seconds in `viewer.test.tsx` become 600. The long walk takes 60 to 200 seconds depending on what else the machine does, and when it runs out of time, every test behind it fails too and hides the reason.
- [ ] **Step 12:** Run `tests/store`, `tests/domain`, `tests/features`, `tests/styles` and `tests/app`. Expected: PASS. Commit in two: `fix(store): put a press on what the storage holds` (Step 1) and `fix(dashboard): keep rows, words and focus true while something is undone` (the rest).

Known, left: a tap in WebKit is lost when another finger comes up between its end and its click, or when two late clicks both carry the number of the mouse (nobody can tell them apart, and the next tap counts). A row of "waiting past your date" can move by one when another list finishes that very job while an Undo shows. Task 24 looks at both on a touch screen.

### Task 16c: A question keeps the keyboard, and what the reviews of the menu and the form left

**Files:** Modify `src/ui/Confirm.tsx`, `src/ui/Drawer.tsx`, `src/app/Shell.tsx`, `src/app/Menu.tsx`, `src/features/applications/QuickAdd.tsx`, `src/styles/app.css`. Create `src/ui/giveFocusBack.ts` (from `Drawer.tsx`). Tests: `tests/ui/`, `tests/app/openRecord.test.tsx`, `tests/app/menu.test.tsx`, `tests/app/addJob.test.tsx`, `tests/styles/colours.test.ts`.

**The rule for a question.** While one is open, nothing below it can be reached: neither the page nor an open record. When it goes, the focus returns to what asked, and where that is gone, to where the record gives it. When the address changes, the question goes and its answer is no. Today Tab walks out of "Delete Data Engineer at Fernway?" into the record, Cancel leaves the focus nowhere, and Back takes the record away but leaves the question on the screen, armed, over the list.

- [ ] **Step 1: Failing tests for the question,** with a record that was opened by a press and one that was opened by its address:
  - While it is open, `.shell` and every `.drawer-backdrop` are `inert`; afterwards only what still lies below a record is. The same for a question of a page without a record (Settings, Reset). A second question that takes the place of the first leaves nothing `inert` for good.
  - Cancel, Escape, a press beside it and Confirm each give the focus back to what asked while that is there. What had it is taken down when `confirm` is called: by the time the box is drawn, `autoFocus` has it.
  - Back, and any other change of the address: the question is gone, its promise gives `false`, nothing is deleted, and the focus is where the record gives it. After Delete was confirmed the focus is on the row or the page, as today.
- [ ] **Step 2:** Implement. The box stays where it stands in the document, because `.modal-backdrop.with-step ~ .toasts` counts on it. Messages stay in reach. The page must not be drawn anew because a question opens.
- [ ] **Step 3: The menu, failing tests first:**
  - Enter that is held down on More does not press the first link of the list (`onKeyDown` on the `<nav>`: a repeated Enter is prevented). WebKit opens Interviews today.
  - When the number of items in the bar changes while the list is open, the list closes and More has the focus if something in the list had it.
- [ ] **Step 4: The styles of the menu.** On a phone: 4 px between the items of the bar; with forced colours the ring of an item in the bar lies inside it (`outline-offset: -4px`, in `HighlightText` on the chosen one), because its lower side falls out of the window today. In the column: `scrollbar-width: thin`, and words that do not fit end in "…" like those of the bar, the brand too. Tests: the ring, and two lines that no test holds (`height: auto` of `.nav` on a phone, `min-width: 0` of `.topbar form`). Look at 320, 360, 375, 390, 740 x 300 and 844 x 390 px with the text at 100, 130, 150 and 200 percent, in Chrome and WebKit: More is whole, no two words touch, nothing scrolls sideways.
- [ ] **Step 5: The form, failing tests first:**
  - Enter in the role title is prevented (`fireEvent.keyDown` gives false). With a storage that answers at once, the same key press would open the form again.
  - A save that lands after the form was closed and opened again empties the texts, and a choice that was changed since Create was pressed stays: country and status of the next job do not fall back without a word.
- [ ] **Step 6:** Run `tests/ui`, `tests/app`, `tests/styles`, `tests/features`. Expected: PASS. Commit in two: `fix(ui): keep the keyboard inside a question, and close it with its record` and `fix(shell): hold the menu and the form to what was pressed`.

Known, left: a save that lands on the page of its own list opens the new record and closes the Add job form over it. The text is kept.

### Task 17: A list that has not arrived is not an empty one

Offline or on a slow connection the first answer comes from the cache, and for a list that this browser never held it is empty. The page would then call a full tracker new, or say that no interviews are planned. The tracker itself must open as fast as today and stay writable: many trackers have no prep items or answers at all, so an empty list from the cache is normal. Therefore it holds back nothing, starts no timer and never leads to read-only. Only what the page says about that list changes, until the storage has answered.

The jobs need their companies too. Without them every row would say "?", which means a deleted company, and Add job would save an employer a second time that is already there.

**Files:** Modify `src/features/applications/QuickAdd.tsx` (`canSubmit` and the footer), `DashboardPage.tsx`, `StageSection.tsx`. Create `tests/features/dashboardStates.test.tsx`.

**Interfaces.** Uses `arrived(state, name)` from Task 1: true when the storage itself has answered for this list since the page was opened, or when the browser's own copy held records of it as the page was opened.

- [ ] **Step 1: Write the failing tests** in `dashboardStates.test.tsx`

```tsx
const cut = (...names: string[]) => (real: FakeDb) => ({ ...real, collection: (name: string) => !names.includes(name) ? real.collection(name)
  : { ...real.collection(name), onSnapshot: (_next: unknown, fail: (e: object) => void) => { fail({ code: "permission_denied", message: "" }); return () => {}; } } });
/** These lists are empty in the cache until `answer()`. */
const waiting = (...names: string[]) => { const answers: (() => void)[] = []; return { answer: async () => { answers.splice(0).forEach((fn) => fn()); await pass(0); }, db: (real: FakeDb) => ({ ...real, collection: (name: string) => !names.includes(name) ? real.collection(name)
  : { ...real.collection(name), onSnapshot: (next: (snap: object) => void) => { let off = () => {}; next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } }); answers.push(() => { off = real.collection(name).onSnapshot(next as never); }); return () => off(); } } }) }; };
const seed = { apps: [app("Fernway", "offer", { appliedAt: "2026-10-01" }), app("Sable Media", "applied", { appliedAt: "2026-10-01" }), app("Oakline", "applied", { appliedDayUnknown: true }), app("Ada")], contacts: [person("Noor Haddad")], assets: [] };
const said = () => [rowsOf("Interviews"), rowsOf("People to contact"), rowsOf("Easy to forget"), !!screen.queryByText(/Nothing planned yet/), !!screen.queryByRole("radio", { name: "By resume" }), rowsOf("Due today")];

it("says so when interviews or people could not be loaded, and concludes nothing from it", async () => {
  await openAt(now, { ...seed, db: cut("interviews", "contacts", "assets") });
  expect(said()).toEqual([["The interviews could not be loaded."], ["The people could not be loaded."], ["1 not applied yet, nothing plannedAdaShow"], false, false, ["No task is due today."]]);
});
it("says that they have not arrived yet, and shows the real page as soon as they do", async () => {
  const { db, answer } = waiting("interviews", "contacts", "assets");
  await openAt(now, { ...seed, db }); await pass(60_000);
  expect(said()).toEqual([["The interviews have not arrived yet."], ["The people have not arrived yet."], ["1 not applied yet, nothing plannedAdaShow"], false, false, ["No task is due today."]]);
  expect([screen.queryByRole("alert"), screen.getByRole("button", { name: "Add job" })]).toEqual([null, expect.anything()]);
  await answer();
  expect(said()).toEqual([["No interviews planned."], ["No one to contact."], ["1 not applied yet, nothing plannedAdaShow", "1 in progress, nothing plannedFernwayShow", "1 with no reply for over 30 daysSable MediaShow", "1 applied, day not knownOaklineShow"], true, true, ["Nothing is due today."]]);
});
```

  The jobs and their companies, in the same file:

```tsx
const COMPANIES = "The companies have not arrived yet. The applications show here as soon as they do.";
it("shows no job before its companies are there, and says so when they could not be loaded", async () => {
  const { db, answer } = waiting("companies");
  await openAt(now, { ...seed, db }); await pass(60_000);
  expect([screen.queryAllByText(COMPANIES).length, screen.queryAllByRole("region").length, screen.queryByRole("alert"), document.querySelector(".main")?.textContent?.includes("?")]).toEqual([1, 0, null, false]);
  await answer();
  expect([screen.queryByText(COMPANIES), rowsOf("Easy to forget")[0]]).toEqual([null, "1 not applied yet, nothing plannedAdaShow"]); cleanup();
  await openAt(now, { ...seed, db: cut("companies") });
  expect([screen.queryAllByText("The companies could not be loaded. Reload the page to try again.").length, screen.queryAllByRole("region").length]).toEqual([1, 0]);
});
it("lets Create wait for the companies, so that none is saved twice", async () => {
  const { db, answer } = waiting("companies"), real = await openAt(now, { ...seed, db });
  const create = () => screen.getByRole<HTMLButtonElement>("button", { name: "Create" }), dialog = () => screen.getByRole("dialog").textContent;
  await press("Add job");
  for (const [label, value] of [["Role title", "Analyst"], ["Company", "sable media"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect([create().disabled, dialog()]).toEqual([true, expect.stringContaining("Your companies have not arrived yet.")]);
  await answer();
  expect([create().disabled, dialog()]).toEqual([false, expect.not.stringContaining("have not arrived yet")]);
  await press("Create");
  expect((await real.collection("companies").get()).size).toBe(4);
});
```

- [ ] **Step 2:** Run `tests/features/dashboardStates.test.tsx`. Expected: FAIL, the page calls the lists empty.
- [ ] **Step 3:** Implement the page, by `arrived(state, ...)`:
  - Companies: while there are applications and the companies have not arrived, one sentence stands in place of the whole page, in the look of "Connecting to storage…" (the class `boot`): the one in the test, or "The companies could not be loaded. Reload the page to try again." when `state.readOnly`. `<StartLines>` stands below it.
  - `QuickAdd`: beside all that Create waits for already, it waits for the companies, by `state.fromServer.companies` and not by `arrived`, because the browser's own copy may lack one that another device added. Until then the foot of the form says "Your companies have not arrived yet.", but not while `repo.readOnly`: nothing will arrive then. What is typed stays.
  - Interviews: in place of the list "The interviews have not arrived yet.", or "The interviews could not be loaded." when `state.readOnly`. Nothing is concluded from them then: no offer line, and none of the lines "in progress, nothing planned", "no reply" and "applied, day not known". When no task is due, Today says "No task is due today.".
  - People: the same two sentences with "people". There is no line about people under Facts, because the list is empty.
  - Resumes (`assets`): no By resume.
  - No timer and no other notice: the sentences go when the answer comes.
- [ ] **Step 4:** Run it, `tests/app`, `tests/features/applications.test.tsx` and `tests/features/unsentText.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(dashboard): do not take a list that has not arrived for an empty one`.

### Task 18: New tracker, viewers, and a storage that fails

**Files:** Modify `DashboardPage.tsx`, `added.ts`, `tests/features/dashboardStates.test.tsx`. Change on purpose: `tests/app/viewer.test.tsx`.

**Interfaces, produced**, in `added.ts`:

```ts
type NewTrackerPart = "add" | "paste" | "import"
NEW_TRACKER: Record<NewTrackerPart, () => LineButton | null>      // in the order of the page; each is a hook. Only add gives one now
useNewTracker(): LineButton[]                                     // empty for a person who cannot add
```

| Entry of `NEW_TRACKER` | Button | Comes from |
|---|---|---|
| `add` | Add job | here, from `useAddJob()` |
| `paste` | Paste links to jobs | the new jobs list |
| `import` | Bring in my tracker | bringing in a tracker |

- [ ] **Step 1: Write the failing test,** in the same file

```tsx
const NEW = "No applications yet. Add the first job you want to apply to, and this page will show what to do next.";
const start = () => screen.getByText(NEW).parentElement as HTMLElement;
const noLines = { ...START }, oneButton = { ...NEW_TRACKER }, waitingJobs = () => [{ id: "finds", text: "12 new jobs to look at", href: "#/new" }];
afterEach(() => { Object.assign(START, noLines); Object.assign(NEW_TRACKER, oneButton); });
it("a new tracker is a sentence and a list of buttons, and Add job opens the form", async () => {
  await openAt(now);
  expect([screen.queryAllByRole("region"), within(start()).getAllByRole("button").map((b) => b.textContent), start().nextElementSibling]).toEqual([[], ["Add job"], null]);
  fireEvent.click(within(start()).getByRole("button", { name: "Add job" }));
  expect(screen.getByRole("dialog").textContent).toMatch(/^Add job/);
});
it("a new tracker takes the buttons and the lines of later parts, in a fixed order", async () => {
  const go = vi.fn();
  NEW_TRACKER.import = () => ({ label: "Bring in my tracker", go: "#/settings" });
  NEW_TRACKER.paste = () => ({ label: "Paste links to jobs", go });
  START.newJobs = waitingJobs;
  await openAt(now);
  expect(Array.from(start().querySelectorAll("button, a")).map((b) => [b.textContent, b.classList.contains("primary")])).toEqual([["Add job", true], ["Paste links to jobs", false], ["Bring in my tracker", false]]);
  fireEvent.click(within(start()).getByRole("button", { name: "Paste links to jobs" }));
  expect([go.mock.calls.length, within(start()).getByRole("link").getAttribute("href"), start().nextElementSibling?.textContent]).toEqual([1, "#/settings", "12 new jobs to look at"]);
});
it("never calls the tracker new when its applications could not be read", async () => {
  START.newJobs = waitingJobs;
  for (const db of [() => null, cut("applications")]) {
    await openAt(now, { db });
    expect(screen.getByText("The applications could not be loaded. Reload the page to try again.").nextElementSibling?.textContent).toBe("12 new jobs to look at");
    expect([screen.queryByText(NEW), screen.queryByRole("button", { name: "Add job" }), screen.getAllByRole("alert").length]).toEqual([null, null, 1]);
    cleanup();
  }
});
it("never calls the tracker new before the applications have arrived, nor one new job the whole tracker", async () => {
  const { db, answer } = waiting("applications"), missing = () => screen.getByText("The applications have not arrived yet. They show here as soon as they do.");
  START.newJobs = waitingJobs;
  await openAt(now, { ...seed, db }); await pass(60_000);
  expect([missing().nextElementSibling?.textContent, screen.queryByText(NEW), screen.queryByRole("alert"), screen.getAllByRole("button", { name: "Add job" }).length]).toEqual(["12 new jobs to look at", null, null, 1]);
  await press("Add job");
  for (const [label, value] of [["Role title", "Analyst"], ["Company", "Fernway"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await press("Create"); await go("#/");
  expect([missing().tagName, screen.queryAllByRole("region")]).toEqual(["P", []]);
  await answer();
  expect([rowsOf("Due today"), rowsOf("Easy to forget")[0]]).toEqual([["Nothing is due today."], expect.stringMatching(/^2 not applied yet, nothing planned/)]);
});
it("a viewer sees no buttons, no people and no resumes, and one sentence when there is nothing", async () => {
  const apps = [app("a", "saved", { ...onDay("2026-12-25"), recruiterContactId: "Noor-Haddad" }), app("b", "saved", step("x", "2026-12-20"))];
  await openAt(now, { canEdit: false, apps, contacts: [person("Noor Haddad")] });
  expect(screen.queryAllByRole("button", { name: /Mark applied|Done|Contacted|Add job/ })).toEqual([]);
  expect([screen.queryByText(/to contact/i), screen.queryByRole("radio", { name: "By resume" })]).toEqual([null, null]); cleanup();
  START.newJobs = waitingJobs;
  await openAt(now, { canEdit: false });
  expect(screen.getByText("No applications yet.").nextElementSibling?.textContent).toBe("12 new jobs to look at");
});
```

  In `viewer.test.tsx`, "finds nothing else switched on in a tracker that is still empty" leaves out the radios of "/" and "/ opened" too, because a new tracker has only a sentence there, and expects "No applications yet." at "/".
- [ ] **Step 2:** Run it. Expected: FAIL, no `NEW_TRACKER`.
- [ ] **Step 3:** Implement, in this order:
  1. Applications that have not arrived, by `arrived` and not by whether there is one, in the look of the companies' sentence: "The applications could not be loaded. Reload the page to try again." when `state.readOnly`, else "The applications have not arrived yet. They show here as soon as they do.". Add job in the top bar stays in the second case, and this part has no button of its own.
  2. No application, and no button in `useNewTracker()`: "No applications yet.".
  3. No application: the new tracker, with the sentence, the buttons in the order of `NEW_TRACKER`, the first one as the main button, all through `PressButton`.
  4. Companies that have not arrived: their sentence from Task 17.
  5. Else the list.

  `<StartLines>` stands right below the sentence in 1 to 4 too, because new jobs can wait for a tracker without applications. A later part puts its hook in the place of its entry, as under Task 14; it gives null to a person who cannot use it.
- [ ] **Step 4:** Run it, the other dashboard files and `tests/app`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(dashboard): say what an empty dashboard means`.

### Task 18b: What has not been loaded is not called deleted, and a double click is one press

From the reviews of Tasks 17 and 18. The browser's own copy can be older than what the storage answers first: then a list counts as arrived and still lacks records that others point to.

**Files.** Create `src/domain/notLoaded.ts`, `tests/domain/notLoaded.test.ts`. Modify `src/features/dashboard/DashboardPage.tsx`, `rows.ts`, `StageSection.tsx`, `src/ui/Drawer.tsx`, `src/ui/Confirm.tsx` and their tests.

**Interface, produced** in `notLoaded.ts`: `withNotLoaded<T extends { id: string; name: string }>(records: Record<string, T>, ids: Iterable<string>, name: string): Record<string, T>` gives the records and, for each id that is not among them, a stand-in with that name. The same object comes back when none is missing. The page asks for it only while `state.fromServer[list]` is false. What is written never comes from it.

- [ ] **Step 1: A company that is still coming.** While `!state.fromServer.companies`, a company that an application or a person points to and that is not in the list reads "Company not loaded", in Today, Late, Due next, the interviews, the people, the facts and the lines. Such a row has its link and no button until the company is there. Once the storage has answered for the companies, one that is still missing reads "?", as now. The sentence in place of the whole page stays for a list of companies that has not arrived at all. Tests, with `deafDb` and a copy that holds only Fernway while the storage has answered for three applications: the rows read "Company not loaded", nothing on the page reads "?", no button is named "Done: …" for them, and Fernway's row has its button. Then the companies answer without one of them: Clover Legal has its name and its button, the deleted one reads "?". The same with a storage that fails for good.
- [ ] **Step 2: A resume that is still coming.** By resume says "Resume not loaded" while `!state.fromServer.assets`, all of them in one row, and "Deleted resume" only after that.
- [ ] **Step 3: Nothing is concluded from interviews that are missing.** "Not applied yet, nothing planned" goes into `WITHOUT_INTERVIEW` too, because its rule also asks for an interview ahead. The tests of Task 17 that expect this line while the interviews are missing change. Test: a saved job with an interview today at 10:00 and interviews that have not arrived: no line; they arrive: still none, and the interview stands in Today.
- [ ] **Step 4: Lists that arrive move no Undo.** While rows keep their place, the lists of interviews and people keep the sentence that stood there at the press, as the facts and the lines do. Test: both missing, Done on a row of "waiting past your date", both answer: the sentences stay until the last Undo is gone and its 8 seconds are over, then the lists come.
- [ ] **Step 5: While a restore runs.** With `state.restoring` and no application the page says "A restore is running. The applications show here as they come back.", in the frame of the other sentences, with the lines below it and without a button. Tests: "Replace everything" with a file that shares no application, and a restore into an empty tracker, with the writes of the companies held back.
- [ ] **Step 6: New only when the storage says so.** The new tracker, and "No applications yet." for a viewer, need `state.fromServer.applications`. Without it an empty list reads "The applications have not arrived yet. They show here as soon as they do.", or that they could not be loaded. Test: the copy holds one job, the storage two and has not answered; the one is deleted. The preview without a storage of its own (`dev.html`) still opens as a new tracker.
- [ ] **Step 7: A double click is one press.** A drawer, and a question, take no click of a row of clicks that began before they opened (`event.detail` above 1 without a first click of their own), neither on what lies behind them nor on their buttons. A double click that begins in them works as before, and so do the keyboard (`detail` 0) and a single click right after they opened. Tests: `detail: 2` on the backdrop of a drawer that has just opened leaves it open; on "Delete application" of a record that opened from Create it asks nothing; after a click of its own the backdrop closes it. Then look in headless Chromium and WebKit at 1440 and 390 px, with 60, 150 and 250 ms between the clicks: Add job of a new tracker, a row of the Applications table, a row of this page, Create in the form, Delete application. If one of the two browsers does not count the second click where the element below has changed, say so in the report and use the time since the opening, 500 ms, for that browser's case.
- [ ] **Step 8: Tests that were missing.** Only the interviews are missing, a person is due and a job waits past its date: the person's row, the fact about people and "1 waiting past your date" stand there. A tracker with one company and one interview of a deleted job and no application is a new tracker: the sentence, Add job and nothing else. The parent of the sentence is `.d-list` in `.d-page`, the buttons stand in `.d-start-buttons` in `.d-start`. The guard against a total of 0 in `StageSection.tsx` goes.
- [ ] **Step 9:** Run `tests/features`, `tests/ui`, `tests/domain/notLoaded.test.ts`, `tests/app/viewer.test.tsx` and the typecheck, and commit `fix(dashboard): call nothing deleted or new before the storage has answered`.

**Accepted, not to be repaired:** an old copy of the interviews can say "Nothing planned yet." until the storage answers, because an older copy is shown as it is, as everywhere. Pages other than this one still print "?" for a company that is still coming.

### Task 19: The look of the page at every width

**Files:** Create `src/styles/dashboard.css`, `tests/styles/dashboard.test.ts`. Modify `src/main.tsx` (import it after `app.css`).

- [ ] **Step 1: Write the failing test**

```ts
const css = readFileSync("src/styles/dashboard.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
it("uses only the app's colours, its own names, and variables that have a value", () => {
  expect(css.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
  expect([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]).filter((name) => !name.startsWith("d-"))).toEqual([]);
  const known = [...(css + readFileSync("src/styles/tokens.css", "utf8")).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]).concat("--stages");
  expect([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]).filter((name) => !known.includes(name))).toEqual([]);
  expect(css).not.toMatch(/\b15px/);
});
it("shows the keyboard focus in the accent colour, on this page only", () => {
  const focus = [...css.matchAll(/([^{}]*):focus-visible\s*\{([^}]*)\}/g)].filter((m) => m[2].includes("outline: 2px solid var(--accent)"));
  expect(focus.map((m) => [".d-page", ".d-foot"].filter((name) => m[1].includes(name)))).toEqual([[".d-page", ".d-foot"]]);
});
it("changes at the widths of the mockup, and stands still when the system asks for it", () => {
  for (const width of ["(min-width: 940px)", "(max-width: 819px)", "(max-width: 815px)", "(max-width: 679px)", "(max-width: 539px)"]) expect(css).toContain(`@container list ${width}`);
  for (const query of ["(min-width: 1360px)", "(max-width: 720px)", "(prefers-reduced-motion: reduce)"]) expect(css).toContain(`@media ${query}`);
});
```

- [ ] **Step 2:** Run `tests/styles/dashboard.test.ts`. Expected: FAIL, no such file.
- [ ] **Step 3:** Move the mockup's rules into the file: lines 108-256 (page, rows, facts, lines, stages), 263-347 (by the width of the list) and 350-403 (by the window, without the shell). Put `d-` before every class name. The names of colours change as in the Global Constraints.
- [ ] **Step 4:** Where the mockup is not enough:
  - `.d-page, .d-foot` carry the measures of mockup lines 43-45 (`--gap`, `--control-h`, `--row-pad`), the width of at most 1360 px, and the ground rules of lines 66-74 for what is in them (margins, bullets, links, buttons, and the outline of what has the keyboard focus: `:is(.d-page, .d-foot) :focus-visible`). `app.css` has others, for the other pages. The font itself stays with `body`, so `--font` is not carried over.
  - `.d-stages` has nine columns there. Use `repeat(var(--stages), minmax(0, 1fr))`, because people add and archive stages. `.d-tall` has the upright form (lines 297-308) at every width, and the text in place of the table.
  - The large text is 24 px, or 18 px for `.d-long`, up to 720 px: the mockup starts only at 571. Its 15 px is no size of the design, so company and role are 16 px there.
  - `word-break: keep-all; overflow-wrap: anywhere; font-variant-numeric: tabular-nums` belong to `.d-page` and `.d-foot` only, so tables on other pages keep their widths.
  - On a phone the whole row is the target of its link, and `.d-more`, `.d-fact`, `.d-pick label` and the button of `.d-start` are 44 px high.
  - A line of `StartLines` looks like a fact, with its one or two buttons at the right. When it is a link, the whole line is its target. Up to 720 px the buttons stand below the sentence, side by side with 8 px between them, each 44 px high, and the second one wraps when both do not fit.
  - A line that opens keeps its height when its number changes, down to 320 px: at 340 to 344 px "0 more deadlines passed, not applied" takes one line more than "1 more deadline passed, not applied" today, and the row below would slip away from under a second click.
  - `.d-note` holds all small lines of a row, one below the other. Its place in the grid of a phone (mockup line 320) then holds one thing.
  - The new tracker (mockup lines 254-256): its buttons stand in one row that wraps, 8 px apart. Only the first has the ground of `--accent`.
- [ ] **Step 5:** Run `tests/styles`, then `npm run build`, and compare `dist/dev.html` with the mockup at 1920, 1440 and 390 px. Work in the session's scratch folder:
  - Build `busy.json` with `tests/domain/made.ts` and the repository's esbuild: a tracker as busy as the mockup's, one JSON object of path to document, `settings/main` and `profile/main` included. Keep it for Task 24.
  - Serve `dist` on 127.0.0.1 at a free port, not with `npm run dev`: that always takes 5173, which another worktree may use.
  - Open the page with the playwright-core of the form filling worktree (the task message gives its path) and `{ channel: "chrome", headless: true }`, after `clock.install({ time: "2026-12-25T14:00:00Z" })` and with the content of `busy.json` in `localStorage["job-hunt-hq-dev"]`.

  Stop the server and Chrome. Expected: PASS, and the same page.
- [ ] **Step 6:** Commit `feat(dashboard): give the calm list its look from 320 to 1920 px`.

### Task 20: The Applications page takes a stage from its address

**Files:** Create `tests/features/applicationsAddress.test.tsx`. Modify `src/features/applications/ApplicationsPage.tsx` (the first `filter`, `adding`, `<QuickAddButton>`, `emptyText`, `<QuickAdd>`), `src/features/applications/QuickAdd.tsx` (`QuickAddButton` goes; its rule stays in `useAddJob`). Change on purpose, from "New application" to "Add job", every place that `git grep -n "New application" -- src tests` finds: in `tests/features/applications.test.tsx`, `tests/features/unsentText.test.tsx` and the table of applications in `tests/app/viewer.test.tsx`. The tests about opening the form after the storage failed keep their meaning: the button is there while a text stands in the form, and gone without one, where it was switched off before.

- [ ] **Step 1: Write the failing test**

```tsx
const box = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Filter by status" });
const apps = [app("Fernway", "applied"), app("Noru Bank", "screening")];
const seen = () => Array.from(document.querySelectorAll("tbody tr td:first-child")).map((td) => td.textContent);
it("?status= chooses the stage once, and it stays when a job is opened and closed and when the view changes", async () => {
  await openAt(now, { hash: "#/applications?status=applied", apps });
  expect([box().value, seen()]).toEqual(["applied", ["Fernway"]]);
  for (const hash of ["#/applications/Fernway", "#/applications", "#/applications?view=board", "#/applications"]) { await go(hash); expect(box().value).toBe("applied"); }
  fireEvent.change(box(), { target: { value: "" } });
  expect(seen()).toEqual(["Fernway", "Noru Bank"]);
});
it("?status= ignores a stage that does not exist, and takes an archived one", async () => {
  await openAt(now, { hash: "#/applications?status=nope", apps, settings: appliedArchived });
  expect(box().value).toBe("");
  await go("#/"); await go("#/applications?status=applied");
  expect(box().value).toBe("applied");
});
it("has no button of its own, and names Add job in the empty table only to those who can add", async () => {
  await openAt(now, { hash: "#/applications?status=offer", apps });
  expect([screen.queryByRole("button", { name: "New application" }), document.querySelector(".table-wrap")?.textContent]).toEqual([null, expect.stringContaining('No applications match. Add one with "Add job".')]); cleanup();
  await openAt(now, { hash: "#/applications?status=offer", apps, canEdit: false });
  expect(screen.getByText("No applications match.")).toBeTruthy();
});
```

- [ ] **Step 2:** Run it. Expected: FAIL, the box is empty.
- [ ] **Step 3:** Implement. Read `query.get("status")` in the initial value of the filter only, and only when that id is in the list. Remove the button, its state and the page's own `QuickAdd`. The empty table asks `repo.readOnly`, as before.
- [ ] **Step 4:** Run it, the two changed files beside it and `tests/app`. Expected: PASS, and "New application" stands only in the new test.
- [ ] **Step 5:** Commit `feat(applications): open the list at one stage, and add jobs from the top bar`.

### Task 21: Remove what the old dashboard left

**Files:** Modify `src/domain/agenda.ts` (keep `AgendaRecords`, `FollowUpFlag`, `followUpFlags`), `src/domain/funnel.ts` (keep `openStages` and `screenRate(apps, settings)`: `AssetEditor.tsx` uses the second, and that one the first), `src/styles/app.css` (the rules for `.cards`, `.card*`, `.dashboard-grid`, `.agenda*` and `.funnel*`, also `.funnel-row` in the phone block; `.problems` right after them stays). Change on purpose, in `tests/domain` and `tests/styles`:

- `agenda.test.ts`: keep only "flags contacts that are due for a follow-up…".
- `funnel.test.ts`: keep the two about `openStages` ("lists open stages in rank order…", "puts stages whose ranks are texts…") and the two that begin with "computes" and "counts for the screen-rate". From "counts by the ranks as they are now, like the screen-rate…" keep the records and the line with `screenRate`, as a test of its own. The rest goes.
- `pickLists.test.ts`: the helper `reached` uses `stageCounts(jobs, openStages(set(stages)), set(stages)).find((s) => s.id === id)?.got`.
- `mobileCascade.test.ts`: delete "spaces the dashboard stat cards from the section below them".
- `unreadableDates.test.ts`: its import from `agenda`, and Step 1.

- [ ] **Step 1:** In `unreadableDates.test.ts` keep the table of bad values working for the new page. The three checks of "is left out of the agenda, and the other entries stay", then the two about the agenda in "is left out of the agenda and counts as not scheduled", become:

```ts
expect(tasksOf(records, settings, now).filter((t) => t.day).map((t) => `${t.list}:${t.key}`)).toEqual(["late:late:step", "late:later:step", "next:good:step"]);
expect(interviewsAhead(records, settings, now).map((i) => i.id)).toEqual(["good"]);

expect([tasksOf(records, settings, soon), interviewsAhead(records, settings, soon)]).toEqual([[], []]);
```

  Delete the rest. The rules those tests held are in Tasks 2, 3, 5 and 6.
- [ ] **Step 2:** Run `git grep -nE "dueThisWeek|overdue\(|upcomingInterviews|funnelBy|groupKey|[ {(]funnel[(,} ]|AgendaList|FunnelChart|dashboard-grid|card-value|agenda-item|funnel-" -- src tests`. Expected: no output but the word "funnel" in a text.
- [ ] **Step 3:** Run `tests/domain`, `tests/styles` and `tests/features/assets.test.tsx`. Expected: PASS.
- [ ] **Step 4:** Commit `refactor(dashboard): remove the counters, the funnel and their rules`.

### Task 22: README

**Files:** Modify `README.md` only: the lines "Dashboard" and "Applications" under "Features", and "Sharing".

- [ ] **Step 1:** Replace the Dashboard line with: "- **Dashboard:** what to do today, what is late and what is next, with one click to mark a job applied, a step done or a person contacted, and Undo; the next interviews in both time zones, what is easy to forget, and how far applications get, overall or by channel or resume version." In the next line, "quick-add for a new application" becomes "Add job on every page". Under "Sharing", "the page switches off the buttons and fields for it" becomes "the page hides or switches off the buttons and fields for it", and "its buttons are off for a viewer" becomes "its buttons are gone or off for a viewer".
- [ ] **Step 2:** Commit `docs: describe the new dashboard`.

### Task 16d: The last points of the page and the questions

From the reviews of Tasks 16b and 16c. It runs after Task 22, with the shared base (up to 9q) merged in.

**Files.** Modify `src/features/dashboard/useHold.ts`, `lists.tsx`, `Facts.tsx`, `DashboardPage.tsx`, `src/ui/Confirm.tsx`, `src/features/assets/AssetEditor.tsx` and their tests.

- [ ] **Step 1: A row that stood there stays in view.** Found by two reviewers. While a list keeps its order it remembers the keys of the rows that stood on the page, not their number, and shows the rows up to the last one of them, with the usual number as the lower limit. Test: twelve late rows; "Done: Step 13" pressed, its Undo shows; another window moves Late 15 away; Oakline arrives and stands last; Late 15 comes back to its old place. Oakline is still in view and keeps the focus on its link.
- [ ] **Step 2: The focus stays near.** `data-jump` stands only on the fact about people, and only while its list stands beside the facts (the wide window). In one column, or when another fact is left, the neighbour rule holds. Test: four facts in one column, another window solves the clash: the focus is on the next fact and not on the H2 "Interviews". The last person contacted elsewhere: the same.
- [ ] **Step 3: A fact is found by its key.** Each fact has its key in the page, so that the focus finds the fact about a clash when it turns from a link into a button, or back. Test at midnight.
- [ ] **Step 4: Two tests that were missing.** A refused Undo leaves the day "done". The note of a stage with 200 applied and 1 screening begins with "Shares are of those that applied."
- [ ] **Step 5: Space held a second time.** A second Space that goes down within 600 ms of an answer and is held past them does nothing: a press that was stopped stays stopped until the key is up. The same for Enter, if the rule of 16c does not cover it already.
- [ ] **Step 6: After "Remove file"** is confirmed the focus is on the upload box, or on the record when there is none.

- [ ] **Step 7: What stands above an Undo waits, people too.** While rows keep their place, "People to contact" shows only people who were there at the press, as the interviews do. Tests with a copy that holds one of two interviews and one of two people, and a storage that then answers with both: the row with the Undo stays where it is, and the others come when the last Undo is gone.
- [ ] **Step 8: "Today is done." takes the place of the row.** It comes when the last finished row of today leaves, and stands where that row stood. Until then the row itself says what was done. So a press moves nothing on the page. When the task went in another window, and no Undo shows, the sentence comes at once. The older test that wants the sentence right after the press changes with this rule.
- [ ] **Step 9: A plain question for a new tracker.** `missing("applications", "applications", isEmpty ? fromServer.applications : arrived(state, "applications"))`, without a parameter that means something by being left out.

Not here: the sentence for a record that was deleted somewhere else, and reading before every press (both came with 9m).

### Task 18c: A quick tap counts where the browser counts taps

From the reviews of Task 18b. **Files.** Modify `src/ui/ownClicks.ts`, `tests/ui/clicks.ts` and the tests that use it.

- [ ] **Step 1: One tap right after the opening.** The time and the place decide only in a browser that does not count taps: WebKit, told by `"GestureEvent" in window` (also Chrome on an iPhone). Everywhere else `detail` decides alone, for fingers too. Test: with counted taps, "Delete application", then 200 ms later one tap on Delete: it is deleted. Without counted taps the same tap within 500 ms at the same place does nothing, and 60 px away it counts.
- [ ] **Step 2: A stopped press begins nothing.** `beganIn` changes only with a press that counts. Test: a tap that opens the form, a second one 30 px away with `detail` 1 where taps are not counted, a third with `detail` 2: nothing in the form is pressed.
- [ ] **Step 3:** Try both in headless Chromium with touch and in WebKit, at 390 px. Commit `fix(ui): one quick tap counts where taps are counted`.

### Task 19b: The look, what the reviews left

From the reviews of Task 19. **Files.** Modify `src/styles/dashboard.css`, `tests/styles/dashboard.test.ts`, `src/features/dashboard/StartLines.tsx` or `Row.tsx` only where a rule cannot do it alone.

- [ ] **Step 1: Larger text.** The columns that hold a time, a day or a button have their width in em, so that they grow with the text, and a clock never breaks. Measured in Chromium and WebKit with all font sizes and line heights at 115, 130, 150 and 200 percent, at 320, 390, 720, 1024 and 1440 px: no time breaks or touches the company, no button stands outside the list, the page does not scroll sideways. At 100 percent nothing moves by more than 1 px.
- [ ] **Step 2: Undo stands where the button was.** A finished row begins at its top at every width, so the button and the Undo share their upper edge. In the large row on a phone the Undo stands in the lower line, where the button stood. Measured for every kind of row at 320, 390, 540, 680, 816, 1024 and 1440 px, with short and long texts: the middle of Undo is at most 6 px from the middle of the button that was pressed. The comment says what is so.
- [ ] **Step 3: A line that opens keeps its height.** Its button is wide enough for "Show" and "Hide" alike. At 390 and 412 px the line has the same height open and closed, and the button does not move.
- [ ] **Step 4: Forced colours.** The bars of the stages and their filled part have system colours (`GrayText`, `CanvasText`), and the chosen one of All, By channel and By resume looks as every chosen thing does in app.css there.
- [ ] **Step 5: Safari cuts a letter.** The line of a person ("Tidepool, Referrer, 13 days ago") shows its last letter in WebKit at 320 to 1440 px, with 500 made-up names. A long company still ends in dots and never pushes the days out.
- [ ] **Step 6: Small ones.** The hidden label of a row does not break into letters (`white-space: nowrap`). Two start lines with buttons have 4 px between them on a wide window. Between 540 and 720 px only the lines that open have 12 px above and below, the other rows 9 as in the picture the owner chose, and at least 44 px in height.
- [ ] **Step 7: Tests that hold it.** Each of these broke without a test: the outline of the main link of a row (`.d-task:focus-visible::before`) and of a choice; a replacement for each `outline: none`; `.d-act` above `.d-task::before`; `.d-task::before` itself; the rule for 340 px; `:not(.d-tall)` on every rule that puts the stages side by side; no button lower than 44 px up to 720 px, also by a later rule; `main.tsx` imports `dashboard.css` after `app.css`.
- [ ] **Step 8:** Commit `fix(dashboard): times and buttons keep their place, also with larger text`.

### Task 20b: The list of a stage is the one that the address names

From the reviews of Tasks 20 to 22. **Files.** Modify `src/features/applications/ApplicationsPage.tsx`, `QuickAdd.tsx`, `src/app/AddJob.tsx`, `src/app/App.tsx` or the file that draws the page, `src/ui/Table.tsx`, `src/domain/stageCounts.ts`, `README.md`, and their tests.

- [ ] **Step 1: A stage that is gone filters nothing.** The stage is looked up at each drawing: one that is not in the list any more counts as "All open". Test: the page stands on Offer, another window deletes that stage, both open jobs show.
- [ ] **Step 2: The address wins when it names another stage.** The page remembers the last stage that the address gave, and takes a new one only when the address names a different one. What was chosen by hand stays when the person comes back to the same address. Test: Applied, the dashboard, Screening, then two steps back at once: Applied.
- [ ] **Step 3: One number for the opening of the form.** `AddJobProvider` numbers the openings, and `QuickAdd` compares with that one alone: for a changed choice and for whether the new job opens. The second count goes.
- [ ] **Step 4: Where reading goes on.** When the element with the focus leaves together with its page, the focus goes to the heading of the new page, without a ring after a mouse. A drawer that opens keeps the focus it takes. Test with the keyboard: Enter on a stage of the dashboard, then Tab reaches the first control of the applications page.
- [ ] **Step 5: The sentence of an empty table can be read on a phone.** It stands at the left edge of the part that is in view, and breaks there. Measured at 320 and 390 px: every word is inside the frame.
- [ ] **Step 6: Two resumes with one name.** "By resume" names a row as the job does: "Backend resume (v2)", without brackets where there is no version.
- [ ] **Step 7: Three tests that were missing.** An editor whose storage failed is not told to press "Add job". "People to contact" counts days at home: 21:00 in Toronto, last contact exactly the cadence before that day, nobody; an hour after midnight, one. A step stored with a time stands on its day at home: `2026-12-26T02:00:00.000Z` is today on Dec 25 in Toronto.
- [ ] **Step 8: README.** `an "Add job" button on every page`; `the next interviews, in your own time zone and in the interview's`; below "How it was built" also the design of the dashboard as it is now, `docs/superpowers/specs/2026-12-25-dashboard-calm-list-design.md`.
- [ ] **Step 9:** Commits: `fix(applications): show the stage that the address names`, `fix(ui): keep the focus when a page goes`, `docs: name the button and the time zones`.

### Task 18d: The other pages say "not loaded" as well

**Files.** Modify the pages and drawers below `src/features` that name a company, a job or a resume by its id, and their tests. Not the dashboard, which does it already.

- [ ] **Step 1: One way to name a record.** A record that another one points to is called deleted ("?", "Deleted resume") only when the storage has answered for its list (`state.fromServer`). Before that it reads "Company not loaded", "Application not loaded" or "Resume not loaded", through `src/domain/notLoaded.ts`. Look for every place that prints a name by an id: the table, the board, the detail of a job, interviews, contacts, assets, answers, preparation, the search and the titles of the drawers. The report lists all of them, with what each says before and after the answer.
- [ ] **Step 2: Sorting and searching.** A name that is not loaded sorts behind the others, and a search does not find it by the words "not loaded".
- [ ] **Step 3: Nothing is written by it.** A stand-in is never stored, never sent to Claude, and never in a file that the person takes out (backup, CSV, clipboard).
- [ ] **Step 4:** Tests: each page over an old copy that lacks one company, before and after the storage has answered; one that is really gone. Commit `fix(ui): say "not loaded" for what is still on its way, on every page`.

### Task 20c: What Today and the taps still owe

From the reviews of Tasks 16d, 18c, 19b and 20b (and 18d, where the coordinator adds to it). It runs after Task 18d, before Task 24. Where it differs from an earlier task, this counts.

**Files.** Modify `src/features/dashboard/DashboardPage.tsx`, `useHold.ts`, `src/ui/ownClicks.ts`, `src/ui/Confirm.tsx` and their tests.

- [ ] **Step 1: An interview of today never waits for an Undo.** Task 16d keeps interviews out while an Undo holds the page still, and that can last for hours when the pointer or the focus rests on it. An interview that is today by the live records and has not passed comes at once: behind the rows that stand there already, so that no row with an Undo moves. In the next drawing without an Undo the usual order is back. While there is such an interview, neither "Nothing is due today." nor "Today is done." stands on the page. The interviews of later days still wait, as 16d says. Tests: Contacted pressed by key at 22:50 and left open, another window adds an interview for the next day at 14:00, at 08:50 it stands in Today; the same in the daytime for an interview at 11:00; the row with the Undo has not moved in either.
- [ ] **Step 2: "Today is done." takes the place of the last row.** That row does not close to nothing with the sentence pushing everything down afterwards: it closes to the height of the sentence, and the sentence stands there in the same drawing in which the row goes. So the lists below move once, in one direction. With reduced motion it is one step. Checked in headless Chromium and WebKit at 390 and 1440 px by logging the height of the heading below in every frame: it never goes up and down again.
- [ ] **Step 3: The large task that became one of today.** A finished row stands below the sentence only if it was not one of today's tasks when it was pressed (`key === kept?.lead && !pressed.has(key)`). Test across midnight: Contacted in the evening, the page left open, Done in the morning on the task that was the large one: nothing moves at the press.
- [ ] **Step 4: Midnight and "People to contact".** The ids of the people who are due are kept at the press, so nobody comes in above a row with an Undo when the day changes either.
- [ ] **Step 5: Taps that a browser does not count.** Two reviewers measured that Chromium with a phone's own touch settings gives every tap `detail` 1, as WebKit does, and that it has no `GestureEvent`. So the name of the browser is not what tells. For a finger or a pen a press with `detail` 1 is the rest of a double tap when it comes near the place of the last press before a drawer or a question came or went: in WebKit and on Android (`"GestureEvent" in window`, or Android in the user agent) within 500 ms and 40 px as now, everywhere else within 300 ms and 20 px, the range in which a counting browser would have joined the two. The time and the place of a press that was stopped count as well, so the fourth of four quick taps is stopped too. Correct the comment. Tests with the finger's three ways of counting: 1 2 3 1 (counting), 1 1 1 1 with `GestureEvent`, 1 1 1 1 without it, each with 80, 200 and 350 ms between the taps, and one with a pen: Close twice, Cancel twice and Create twice are one press each. A single quick tap on something else, more than 40 px away, still counts.
- [ ] **Step 6: Space.** The time of an answer given with Space counts from the moment the key comes up. A test holds another key (Backspace) after a stopped press and expects that it goes on.
- [ ] **Step 7:** `npm test` in two halves, typecheck, build, and commit `fix(dashboard): show an interview of today at once and stop double taps on every phone`.

**Accepted, not to be repaired:** at a few sizes of larger text one large task's role ends in dots, as before Task 19b.

### Task 20d: Back leads to where one was, and no filter hides what it does not name

From the reviews of Task 20b. It runs after Task 18d, beside Task 20c, whose files it does not touch.

**Files.** Modify `src/app/Shell.tsx`, `src/ui/giveFocusBack.ts`, `src/features/applications/ApplicationsPage.tsx`, `QuickAdd.tsx`, `OverviewTab.tsx`, `src/domain/stageCounts.ts`, where `nameOf` is defined, and their tests.

- [ ] **Step 1: Back leads to where one was.** Task 20b gives the heading the focus on every new page, and guesses from the focus whether a link was followed. Instead: a click listener on `main` remembers the address of the link that was pressed, by mouse, finger or key, and is read and cleared when the next page stands there; then the page begins at its top with the focus on its heading, in Safari too, where a pressed link gets no focus. As a page is left, its scroll place and what had the focus (a link by its address, else the control's own key or id) are kept for that entry of the history. Back and Forward put the place back once the page is as long as it was, and the focus on the same thing if it is there again, else on the heading. A link inside an open record that leads to another page gives the focus to that page's heading and not to the unnamed `main`; the four tests that ask for `main` change. Tests in headless Chromium and WebKit at 390 and 1440 px: dashboard scrolled to 1,000 px, a stage pressed by key, by mouse and by finger, then Back: 1,000 px and the focus on that stage; Forward from there; two steps back; the same over an address that does not exist.
- [ ] **Step 2: No filter says Any while it hides jobs.** Country, channel and tag follow the rule of the stage from Task 20b, in the same place: one that is no longer offered counts as empty. Test for each: the last job with the tag loses it, a channel is deleted in another window. And one row that was missing: when a stage that was gone comes back, a list that was filtered by something else since then stays as it is.
- [ ] **Step 3: Three small ones.** `versionedName(asset)` stands beside `nameOf` and is used by "By resume" and by both lists of a job, so a resume without a version is never "Backend resume ()". In the Add job form a box that the person changed since the form was opened again keeps its value when the job before is saved, also when that value equals the one of that job. The heading that got the focus has `tabIndex` -1, and a test holds it.
- [ ] **Step 4:** `npm test` in two halves, typecheck, build, and commit `fix(app): go back to the place one came from and drop filters that are gone`.

**Accepted, not to be repaired:** an address without a stage changes nothing, so two steps back can leave a stage chosen that a reload would not; the box names the list, so nobody is misled.

### Task 18e: What this page saw deleted is gone, and no list is empty before it has arrived

From the reviews of Task 18d. The page says "has not arrived yet. It shows here as soon as it does." of a record that somebody has just deleted here, and beside the message "This was deleted in another window". It runs after Tasks 20c and 20d, before Task 24.

**Files.** Modify `src/store/store.ts`, `src/domain/notLoaded.ts`, `src/features/applications/AnswersTab.tsx`, `InterviewsTab.tsx`, `ApplicationsPage.tsx`, `src/features/ai/DraftPanel.tsx`, `src/features/interviews/InterviewsPage.tsx`, the pages of companies, contacts, assets, answers, prep and search, and their tests.

- [ ] **Step 1: The page remembers what it saw go.** `StoreState` gets `gone`, for each list the ids whose deletion began here or that a change found missing in the storage. It is filled in one place, `wrote` in `store.ts`: "deleting" and "deleted" put the id in, "saved" and "kept" take it out. A record that the storage sends again later is not gone: whoever has it in the list never looks at `gone`. `isOnItsWay` and `missingRecord` count such an id as gone, whatever `fromServer` says. Nothing is stored of it.

| before the list has answered | the page says |
|---|---|
| an old copy has a company that was deleted elsewhere; its HQ is changed, and the message says that it was deleted | "Company not found. This company no longer exists." |
| a job is deleted here and the deletion is on its way | "Application not found. This application no longer exists.", for a round and a prep item the same |
| the interviews and the contacts that name that job, until the list answers | "(deleted application)" |
| the deletion is refused | the job is back, and nothing says that it is gone |
| any other id that is missing | as in Task 18d |

- [ ] **Step 2: No list is called empty before it has arrived.** The sentences "No companies yet. …", "No contacts yet.", "No assets yet. …", "No answers yet.", "No interview rounds yet. …", "No rounds yet. …", those of applications and prep, and "The bank is empty; …" stand only when `arrived(state, list)`, as on the dashboard. Until then: "The companies have not arrived yet." with the name of the list ("The applications", "The contacts", "The assets", "The answers", "The interviews", "The prep items"). Search says "No matches for …" only when every list it looks in has arrived, else "No matches so far. Not all records have arrived yet." Who may only look and has no storage reads "could not be loaded" in place of "have not arrived yet", as in `missingRecord`.
- [ ] **Step 3: A draft waits for what it needs.** In "Draft with Claude", while the answers have not arrived from the storage (`fromServer.answers` is false) and a ticked one is missing, or the job's company is on its way, Draft is held back and the line beside it says "Waiting for the ticked answers." or "Waiting for the company." So no usage is spent on a draft without them, and no answer is stored as "Draft for the company". When they arrive the button works at once. A ticked answer that is really gone is left out as before.
- [ ] **Step 4: The entry stays the same element.** Attached answers and coming ones are drawn from one list with the id as the key, in the order in which they are attached. The focus on "Answer not loaded" is still on that entry when the answer has arrived.
- [ ] **Step 5: Two places without a test.** "Used by" in the drawer of a resume, and the choices of "Used for application" of a contact, go into the table of places in `tests/app/notLoaded.test.tsx`; with the old wording put back each fails.
- [ ] **Step 6:** `npm test` in two halves, typecheck, build, and commit `fix(ui): call a record gone once this page saw it go, and no list empty before it is here`.

### Task 19c: The arrow of a drop-down has room at its right

The owner: "arrow on the right side of filter boxes look odd. should come left a bit". A browser puts its own arrow at the edge of the box and takes no padding for it. Safari also draws the box only 22 px high, beside text boxes of 36. So the arrow is ours, in every drop-down of the tracker.

**Files.** Modify `src/styles/tokens.css`, `src/styles/app.css`, `tests/styles/boxesThatTakeNoChange.test.ts`. Create `tests/styles/dropDowns.test.ts`.

- [ ] **Step 1: Tests first.** Over the two style files: `select` has `appearance: none`, its own arrow and more padding at the right than at the left; `--chevron` is there in all three blocks of colours, and the colour of its line is the one of `--text-muted` in the same block; no rule that can meet a `select` sets the short `background:` after the arrow (that takes the arrow away); `.kanban-move`, whose padding is smaller, still has room for it; with forced colours a `select` has the browser's arrow and no picture. `boxesThatTakeNoChange` expects `background-color: var(--surface-2)`.
- [ ] **Step 2: The arrow.** `--chevron` in `tokens.css`: a picture of 12 by 12 px in a `data:` address, a line of 1.6 px with round ends as in the other icons, because a picture cannot read a variable. In `app.css`: `select { appearance: none; -webkit-appearance: none; padding-right: 28px; background-image: var(--chevron); background-repeat: no-repeat; background-position: right 9px center; text-overflow: ellipsis; }` after the rule of all boxes. `.kanban-move` has `padding: 4px 24px 4px 6px` and the arrow at `right 6px center`. The rule of the boxes that take no change sets `background-color`, so that the arrow stays there. With forced colours: `appearance: auto`, no picture, the padding of the other boxes.
- [ ] **Step 3: Room above the filters.** On Applications the labels of the filters stand close under the buttons "Table view" and "Board view". They get 12 px, in a rule that is there already for that row, and nothing on a phone comes closer together. A test over the style file as in Step 1.
- [ ] **Step 4: Measured in Chromium and WebKit** at 390 and 1440 px, light and dark: on Applications (table and board), Add job, Settings, Interviews and the drawer of a job no chosen text is cut that was not cut before, the six filters stand in one line at 1440 px in both browsers (with a padding of 32 px the last one fell into a second line in WebKit), and a drop-down is as high as the text box beside it, give or take 1 px.
- [ ] **Step 5:** Commit `fix(ui): the arrow of a drop-down has room at its right`.

### Task 20e: The page moves once

From the reviews of Task 20c. Each list ends its time for itself now, and works out what comes in the place of a row that closes. So the parts below can still go up and back down, or jump by a whole row, and a row that comes from another window takes an Undo away from under the pointer: the press meant for it then finishes another job.

**Rule:** while an Undo shows, nothing leaves. Eight seconds after the last press on the page everything that is over goes in one drawing, and all that has another place then glides there from where it is seen.

**Files.** Create `src/features/dashboard/useGlide.ts`. Modify `useHold.ts`, `hold.ts`, `Row.tsx`, `rows.ts`, `DashboardPage.tsx`, `Interviews.tsx`, `src/styles/dashboard.css`, and their tests.

- [ ] **Step 1: One time for the page.** `useHold` has one end instead of one for each list. It starts again with each press, each Undo, and each write that ends after "Saving…". While a write or an Undo is on its way, or `place` is busy in any list, it asks again after `RECHECK_MS`. Then all finished rows go and all orders are free, in one change. `"leaving"`, `ending`, `LEAVE_MS`, `RowData["next"]`, `nextOf`, `heightOf` and `.d-leaving` go, and with them each condition of the page that only a list that ends before another needs. Tests: a row finished in Today stays while one in Late is pressed 6 s later, and both go together 8 s after that one; a pointer that rests on a button in one list keeps the rows of all.
- [ ] **Step 2: One movement.** `useGlide(page)` looks after each drawing where the rows, lines, sentences, headings, facts and start lines stand, against the drawing before. What has moved starts where it was seen, also in the middle of a movement, and is at its new place after `GLIDE_MS = 190`. With less motion it is there at once. Nothing glides when the width of the window has changed, and nothing on opening or closing a line or on "Show N more": there it would lie over the rows that come. What a glide lies over must not take its presses. Check in Chromium and WebKit at 390 and 1440 px, frame by frame, with five made-up days: five tasks today and one large one done; the last late one; the only one of Due next; the last of today and a late one 100 ms apart; the only one of today with a late one that becomes large. Nothing goes up and then down, or down and then up, and nothing moves further than half its way in one frame of 16 ms.
- [ ] **Step 3: A press is for what stood there.** A press on a button of a row that has another place since less than `GUARD_MS` does nothing, like one on a button that has just changed. It counts from the drawing that moved it, for Done and Undo alike, whatever the cause was: an interview of today that comes, a task that another window moves, the end of the time. Scrolling is no move. Test with places that the test sets: an interview comes above a row in Late with an Undo, a press at the same point 300 ms later marks nothing, one 450 ms later counts.
- [ ] **Step 4: What the waiting list says.** While an Undo shows, Interviews keeps its rows and their order, but each says what holds by now: its new time, or "Called off" where it was cancelled or deleted. With no row and an interview that came since it says "New interviews show here once no Undo does." and not that none is planned.
- [ ] **Step 5: Two rows of today.** The words of a clash of the rounds that stood in Today at the press are worked out without those that came since, also for one that was moved to today. A round that has left Today meanwhile and comes back counts as one that came since, and stands behind the others.
- [ ] **Step 6:** the whole suite, the typecheck, the build, and commit `fix(dashboard): let everything move once, and count no press on what has just moved`.

### Task 20f: Back finds what was open and chosen

From the reviews of Task 20d. Somebody who opens "16 with no reply for over 30 days" and works through it has to scroll down and open the line again after each job, because which lines are open goes with the page.

**Files.** Create `src/app/wayBack.ts`. Modify `src/app/Shell.tsx`, `src/ui/giveFocusBack.ts`, `src/features/dashboard/lists.tsx`, and the pages Applications, Companies, Contacts, Answers and Prep.

- [ ] **Step 1: A file of its own.** `useWayBack` and its helpers move to `src/app/wayBack.ts` as they are.
- [ ] **Step 2: `useAtEntry<T>(name: string, initial: T | (() => T)): [T, (next: T) => void]`** in that file is a `useState` that also notes its value at the entry of the history that is open, in memory, for each store. A page that is drawn anew by Back or Forward begins with what was noted at that entry, and any other with `initial`. A record that opens or closes over a page is a new entry of the same page, and takes the value along. The tab of a job, which has a map of its own today, uses it too.
- [ ] **Step 3: Who uses it.** `useShown`; the filter, the stage taken from the address and the sorting of Applications; the search, the filters and the sorting of Companies, Contacts, Answers and Prep. A text that was typed to be saved is no such value. Test in the app: a line with 16 jobs is opened, its last job is pressed, Back leads to the open line, that far down, with the focus on that job; the same after "Show all 12 late"; a filter and a sorting on Applications are there after Companies and Back, and not there after a press on Applications in the menu.
- [ ] **Step 4: Small ones.** (a) Back to an entry with the address that is open already puts the focus and the place back as well. (b) Steps that come faster than the page is drawn note no place for the pages in between. (c) When what opened a record has left the page, closing the record gives the focus to the heading of the page and not to the part around it. (d) Tests for a browser that refuses `replaceState`, for a page that grows after one second, and for an archived country and channel, which still filter. (e) The comment on a reload says what happens: the place of the browser, cut to the length of the page that was left.
- [ ] **Step 5:** the whole suite, the typecheck, and commit `feat(app): find lines, filters and sorting again on the way back`.

### Task 18f: Only the storage says that something is not there

From the reviews of Task 18e. The browser's own copy can hold a part of a list. Then the search says "No matches" and a job says "No rounds yet" about records that exist.

**Files.** Modify `src/store/store.ts`, `src/domain/notLoaded.ts`, `SearchPage.tsx`, `InterviewsTab.tsx`, `ApplicationsPage.tsx`, `ContactsPage.tsx`, `CompaniesPage.tsx`, `AssetsPage.tsx`, `DashboardPage.tsx`, and their tests.

- [ ] **Step 1: `maySayNone(state, ...lists)`** in `store.ts` is true when the storage has answered for each of these lists and no restore is running. Whoever looks for something in particular and finds nothing asks it: the search for the lists it looks in; the rounds of one job; a page whose search or filter hides everything, for its own list, and for the companies too where a text also looks in their names. Until then: "No matches so far. Not all records have arrived yet.", and for the rounds "No rounds so far. The interviews have not arrived yet.", with "could not be loaded" where the storage failed. Tests with a copy that has another record of the list, before and after the storage answers.
- [ ] **Step 2: While a restore runs** `mayCallEmpty` is false, and an empty list says "A restore is running. The contacts show here as they come back.", each with its own word.
- [ ] **Step 3: One rule.** The dashboard uses `mayCallEmpty` and `missingList` for applications, companies, interviews and people, and only the word "people" is its own.
- [ ] **Step 4: Counts.** The columns Applications of Companies and "Used by" of Assets show the dash that other columns show for nothing until the storage has answered for the applications, and sort as empty until then.
- [ ] **Step 5: Tests** that delete the open contact and the open asset in another window, and read what their drawers say.
- [ ] **Step 6:** the whole suite, the typecheck, and commit `fix(ui): let only the storage say that something is not there`.

### Task 20g: The second tap of a finger, and two messages at once

From the reviews of Task 20c.

**Files.** Modify `src/ui/ownClicks.ts`, `tests/ui/clicks.ts`, `src/ui/Toast.tsx`, and their tests.

- [ ] **Step 1: One rule for a finger or a pen,** in every browser and without asking which one it is. A press is the rest of a double one when it comes less than 500 ms after a drawer or a question came or went, or after a press that was stopped, and less than 40 px from the press before it. A press that was stopped only counts for that until 1,500 ms after the drawer or question came or went, so steady taps get through. The browser's count of clicks (`detail`) decides nothing for a finger, and all for a mouse, as now. Table for the tests, with the counts 1 1 1 1, 1 2 1 2 and 1 2 3 1: four taps at 100, 200, 350 and 450 ms on one spot open one drawer and press nothing in it; a second tap 50 px away after 200 ms counts; one on the same spot after 600 ms counts; eight taps at 300 ms press what lies there by the seventh at the latest.
- [ ] **Step 2: Each message has its own number.** `Toast.tsx` counts up instead of `Date.now() + Math.random()`: two messages in one millisecond share an id about once in 3,900 times, and then "Could not save." goes after 4 s instead of 8.
- [ ] **Step 3:** the whole suite, the typecheck, and commit `fix(ui): treat the second tap of a finger alike in every browser`.

### Task 19d: Boxes that can be read, and tests that see a missing arrow

The arrow of Task 19c takes room in a drop-down. Four things follow from it or were found with it.

- [ ] **Step 1: The filters stay in one line.** In `.toolbar` the field of a text box gives way before a filter falls into a second line: it starts at 140 px, takes the room that is left, and gets no wider than 200 px. At 1440 px the six filters and the search stand in one line in both browsers, also with a scroll bar of 15 px, and from 1345 px on. (Before: two lines in WebKit at 1440 px with a scroll bar and up to 1374 px.)
- [ ] **Step 2: The lists of Settings can be read.** In a table a drop-down is at least 84 px wide and a text box at least 130 px, so that "purple", "gray" and the names of the stages can be read, also at 390 px. There the table is moved sideways in its own box. The page itself never moves sideways, from 320 px on. A number box in a table keeps its 70 px.
- [ ] **Step 2b: A date stands in one piece.** In every table a cell that holds only a day ("2026-12-01") is not broken at its hyphens: the column says so (`whole: true` in `Column`, which `Table` turns into `white-space: nowrap`), for "Updated" and "Added" on each page and for every other column of days. At 1440 px, 102 of 131 dates of the Applications table broke, and without that the table is about 6 percent lower. At 1024 px the table may move sideways by about 20 px more in its own box. A day inside a longer text may still break.
- [ ] **Step 3: A box that Chrome has filled in by itself** has a ground of its own without a picture. There the arrow is the browser's (`select:autofill`), as with forced colours.
- [ ] **Step 4: The tests of the arrow see what they miss today.** (a) The picture is an SVG by its namespace, and its path is exactly the one of Task 19c. (b) The classes of drop-downs are read up to the end of the opening tag, over several lines and not beyond it. (c) Room, side and appearance are also checked for a drop-down in a `.field` of a `.toolbar`, in `.zoned-row` and in a cell of a table, in every window. Each of these is undone once in a scratch copy and noticed: the namespace taken out, a class with a short `background` on the second line of a tag, `.toolbar select { padding: 7px 9px; }`, `.field select { appearance: auto; }`, `.toolbar select { background-position: left 9px center; }`.
- [ ] **Step 5: One reader of stylesheets.** `cut`, `weight` and the loop that reads the rules stand in one helper, `tests/styles/rules.ts`. `dropDowns.test.ts`, `colours.test.ts` and `dashboard.test.ts` use it. It skips the steps of keyframes and cuts nested brackets rightly. No test loses what it checks.
- [ ] **Step 6:** the tests of `tests/styles` and `tests/features/settings*`, the typecheck, measured in Chromium and WebKit at 320, 390, 721, 800, 900, 1024, 1360 and 1440 px, and commit `fix(ui): filters in one line, and lists in Settings that can be read on a phone`.

### Task 20h: Presses and movement, the last points

From the reviews of Tasks 20e and 20g.

**Files.** Modify `src/features/dashboard/useGlide.ts`, `useHold.ts`, `HoldButton.tsx`, `Row.tsx`, `src/ui/ownClicks.ts`; tests `tests/features/glide.test.tsx`, `tests/features/dashboard*.test.tsx`, the tests of taps that use `tests/ui/clicks.ts`, and that file.

- [ ] **Step 1: Which presses wait for a movement.**
  1. `movedAt` counts for a press of a pointer alone. A key, a screen reader and voice control press the thing that has the focus, which has not gone anywhere: for them only `changedAt` counts. Test: a row above leaves, and Enter 150 ms later on the button that had the focus all along marks its task.
  2. The link of a row covers the whole row. A click of a pointer on it less than `GUARD_MS` after `movedAt` of its row opens nothing, as its button does nothing. One with Ctrl, Cmd, Shift or the middle button does not lead away from the page and is left alone. Test: rows move, a click on the link after 200 ms leaves the address as it is, one after 450 ms opens the record.
  3. When the words of a row's button (`act.about`) change between two drawings while it is not finished, the time for its button starts anew, as after a change. No other row is held for it. Test: another window writes the next step, a press after 200 ms marks nothing, one after 450 ms the new step.
- [ ] **Step 2: How the page moves.**
  1. The place to which the page is scrolled is taken together with `before`, while the page is drawn, and that one is asked instead of `root.scrollTop > 0`: WebKit can have cut it to 0 by the time of the effect.
  2. Before the glides start the scroll place is written once more (one pixel off and back), or Chromium goes back to the old one for the first frames.
  3. What glides has the ground of the page while it glides, so that no text is printed over another. Read the colour from the page, in both themes. A row under the pointer keeps its own ground.
  4. Tests that fail without the rule: a part below the window does not take the page along; the layer of a gliding part holds until the end of the glide; a part that has ended one glide starts the next one from where it is seen.
  - Accepted: an interview that is moved to another day while an Undo shows brings a new day label, and what stands below it moves by a row.
- [ ] **Step 3: The second tap.**
  1. The time of a tap is that of the event itself, `e.timeStamp`, against `performance.now()` at the moment when a drawer or a question came or went. A tap made before that moment and heard after it counts as within the time. So a page that hangs for half a second lets no double tap through, and a clock that is set back changes nothing.
  2. A press of a finger or a pen that counted, and that lay elsewhere, ends the row of taps: what is tapped after it at the same place counts. Test: Cancel in a question, after 150 ms a tick box 63 px away, after another 250 ms the same box again: the box is pressed twice.
  3. The answer for one press holds for the events that this press still sends, for a second at most.
  4. A mouse press opens a drawer, and a finger taps the same place 200 ms later: nothing is pressed. That needs a test, there is none.
  5. The comment in `tests/ui/clicks.ts` on how browsers count says what was measured: Chromium 1 2 1 2 or 1 2 3 1 by its settings, and 1 1 1 1 where what was tapped has gone.
- [ ] **Step 4:** In Chromium and WebKit at 390 and 1440 px, one page at a time: finish, undo, let rows leave, let an interview come, with the page scrolled to its top, by 20 px and to its end. Nothing goes there and back, nothing is printed over something else, and the scroll place stays. Commit `fix(dashboard): hold back only a pointer after a movement, and let nothing glide through a text`.

### Task 20i: The way back, the last points

From the reviews of Task 20f.

**Files.** Modify `src/app/wayBack.ts`, `src/ui/giveFocusBack.ts`, `src/features/applications/ApplicationsPage.tsx`, `src/features/dashboard/StageSection.tsx`, `src/features/interviews/InterviewsPage.tsx`, `src/features/assets/AssetsPage.tsx`; tests `tests/app/wayBack.test.tsx` and the test of each page.

- [ ] **Step 1:** The first entry of a tab has its mark before the first drawing, so its filters are noted too. Test: open `#/applications` with an entry without a mark, filter nothing, open a record, filter there, go Back: the filter is empty.
- [ ] **Step 2:** A step to an entry with the same address is drawn at once and not in a later turn: the browser scrolls to a place of its own only after that, so the place is still set last. Test: two steps on and two back between entries that all have `#/applications`, with no time between them, end with the filter of the first.
- [ ] **Step 3:** "Show the stages for", and the sorting of Interviews and Assets, come back as all others do (`useAtEntry`). If nobody uses `useSort` without it any more, it goes.
- [ ] **Step 4:** Somebody works through a line of the dashboard or a filtered table: open a job, deal with it, Back. The job has left the list, and its link with it. Then the focus goes to the job that stood behind it, or to the one before it when it was the last. The note for this holds only texts: the addresses of up to ten links behind and one before it in the same list or table body. If none of them is there, the heading, as now. The page is as far down as it was, and what has the focus is in view.
- [ ] **Step 5:** The second copy of the rule for a hidden sorting column goes (`chooseColumns`). An archived relationship, answer kind, answer theme and prep kind go on filtering after Back: a row for each in the table of that test. In the test with the hidden column, sort downwards first.
- [ ] **Step 6:** Commit `fix(app): go on with the next job when the last one has left the list`.

### Task 18g: No false "none" from a part of a list, nor during a restore

From the reviews of Task 18f. Two of the findings are about the same sentence: the storage has an interview today, the browser's own copy has only a past one, and the dashboard says "No interviews planned.", also after the storage has failed for good.

**Files.** Modify `src/store/store.ts`, `src/domain/notLoaded.ts`, `src/features/dashboard/DashboardPage.tsx`, the editors of companies, contacts, assets, answers and interviews, `CompaniesPage.tsx`, `AssetsPage.tsx`, `AnswersPage.tsx`; tests `tests/features/dashboardStates.test.tsx`, `tests/app/notLoaded.test.tsx`.

- [ ] **Step 1: The sentences of the dashboard about nothing.** As long as the page may not say it for sure (`maySayNone`), it does not. What the copy has shows as before.

| | The storage has answered | It has not answered yet, the list has records | It has failed (`readOnly`), the list has records |
|---|---|---|---|
| Interviews | No interviews planned. | No interviews planned so far. | The latest interviews could not be loaded. |
| People to contact | No one to contact. | No one to contact so far. | The latest contacts could not be loaded. |
| Today | Nothing is due today. | Nothing is due today so far. | Nothing is due today in what could be loaded. |
| Due next | Nothing is due in the next 7 days. | Nothing is due in the next 7 days so far. | Nothing is due in the next 7 days in what could be loaded. |

  Today and Due next go by the applications, Today by the interviews as well. "Nothing else is due …" and "No task is due today." get the same endings. "Today is done." stays. An empty list that has not arrived says what it says now. After a failure "Easy to forget" draws no conclusion from what is missing: without the interviews no line says "nothing planned", and none about people without the contacts. Before the answer these lines stay, or they would come late at every start.
  The words change where they stand, on the same number of lines at 390 and 1440 px, so that nothing moves when the answer comes.
- [ ] **Step 2: During a restore.** The drawers of a company, a contact, an asset and an answer ask `maySayNone` for "None yet." and for their Delete button, with the words for a restore. `missingRecord` knows `restoring`: no record "no longer exists" while one runs. The dashboard holds the jobs back as long as one of them names a company that is not there, not only while there is none at all. Test for each with a write that is held back.
- [ ] **Step 3: Each section asks for its own list.** The applications in the drawer of a company wait for the applications alone, those of a contact as well, and its interviews for the interviews. Delete waits for all lists that can name the record. After a failure the words are those of a failure.
- [ ] **Step 4: Smaller ones.** The interviewers of a round say "No options" only once the contacts may be called empty (`MultiPick` gets the sentence). The dash of the three counts has a title, "Not all applications have arrived yet." (or the list that is counted). "A restore is running" and "have not arrived yet" on the dashboard end with the restore and the answer, also while an Undo shows: then "New people show here once no Undo does." The comment on `arrived` says what it answers: whether anybody has given this list since the page was opened; for a sentence about nothing it points to `mayCallEmpty` and `maySayNone`. The existing test of Noor Haddad's drawer with late applications also reads that "Remove use for" is held back before the answer and free after it.
- [ ] **Step 5:** Commit `fix(dashboard): do not deny an interview that has only not been loaded`.

### Task 19e: Filters that stand still, and names that stay in sight

From the reviews of Task 19d.

**Files.** Modify `src/styles/app.css`, `src/styles/dashboard.css`, `src/ui/Table.tsx`, `src/features/contacts/ContactsPage.tsx`, `src/features/prep/PrepPage.tsx`, `src/features/applications/ApplicationsPage.tsx`, `src/features/interviews/InterviewsPage.tsx`, the tabs of the drawer; tests `tests/styles/dropDowns.test.ts`, `tests/app/dateColumns.test.tsx`.

- [ ] **Step 1:** Typing in the search box moves nothing. The count beside it ("140 shown") takes the same room for every number up to 9,999, in figures of one width. At every window width from 320 to 1920 px, in both browsers, the search box and the filters stand at the same place for 0, 5, 58, 140 and 2,000 shown.
- [ ] **Step 2:** The search box gives way for a filter, and for the tick box and the count only as far as its hint can still be read. A hint or text that is cut all the same ends in dots. Its widths follow the letters (em), so that larger text is not cut at every width. The six filters of Applications still stand in one line from 1345 px on.
- [ ] **Step 3:** Below 720 px the first column of the tables in Settings stays in sight while the table is moved sideways, on a ground of its own in both themes and in forced colours: one press on Delete takes an entry away, and its name has to stand beside it.
- [ ] **Step 4:** Only a cell that holds a day stays in one piece. An imported value that is no day ("met at the autumn career fair …", an object, a time with its zone) breaks as before, and moves no other column out of view. A date alone in Next action, and a round without a time in Interviews, are not broken at their hyphens either.
- [ ] **Step 5:** `.drawer-title` lets a long word break, so that the close button stays in the window (`min-width: 0; overflow-wrap: anywhere`; an 88-letter name at 390 px). A drop-down that Chrome has filled in is as high as the others.
- [ ] **Step 6:** The tests of the arrow look at a card of the board and at a field in a drawer as well, and stop at `background-position-x`. Each of these rules, put into app.css alone, makes one fail: `.kanban-card select { appearance: auto; }`, `.drawer-body select { padding: 7px 9px; }`, `.grid-2 select { appearance: auto; }`, `.rows-row select { background-position: left 9px center; }`, `.toolbar select { background-position-x: 9px; }`.
- [ ] **Step 7:** The tabs of a record fit a phone. At 390 px "Notes" runs 11 px out of the window and is cut, and at 320 px "Activity" as well: `.tabs` neither wraps nor scrolls. At 390 px all five stand in the window in one line; where they do not fit (320 px, larger text, a sixth tab of a later part), the line scrolls sideways by itself, and the chosen tab is in view, also one that an address or the keyboard has opened. The box "Posting URL" is as wide as those above and below it while it is empty (it is 6 px narrower now).
- [ ] **Step 8:** Two tests of `tests/app/addJob.test.tsx` fail since Task 19d ("leaves Create free for the next job when the save of the first one lands" and "… is refused": 16 px where more than 61 are needed). The app is right and jsdom reads it wrong: once it has met `:has(> input)`, it no longer finds what `body:has(.drawer-foot) .toasts` says. Give the search field of a bar a class of its own and use that. Write the two other rules with `:has(> …)` without it as well (`.toolbar:has(> label.row)` in app.css, `.d-starts li:where(:has(> :nth-child(2)))` in dashboard.css), and let a style test say that no stylesheet holds `:has(>`, with the reason. Run the whole of `tests/app` once for this task.
- [ ] **Step 9:** At 390 px with a `text-size-adjust` of 150 and 200 percent the dashboard is 8 and 42 px wider than the window, and the bottom menu slides out of view with it. The cause is the heading "Got this far" of the stages, which may not break. Let the headings of that table break there (tried: `white-space: normal; overflow-wrap: anywhere` gives 390 px at 200 percent). At 100 percent they stay in one line from 320 px on. At 320 px and 200 percent Interviews is 14 px too wide by a time and a chip: let these break too. No page is wider than the window at 320 and 390 px with 130, 150 and 200 percent.
- [ ] **Step 10:** Look at every page at 320, 390, 720, 768, 1024, 1360 and 1440 px in both themes and both browsers. Commit `fix(ui): let filters stand still while somebody types, and keep names in sight`.
  - Accepted: at some widths between 1190 and 1360 px the table of applications is up to a tenth higher than before Task 19d, because its dates stand in one piece.

### Task 20j: Where the focus goes on, and what slides under a finger

**Files.** Modify `src/app/wayBack.ts`, `src/ui/giveFocusBack.ts` (only if Step 4 needs it), `src/ui/ownClicks.ts`, `src/features/dashboard/useGlide.ts`, `src/features/dashboard/Facts.tsx`, `src/features/dashboard/DashboardPage.tsx`, and their tests.

Tests first, each failing without its step.

- [ ] **Step 1: The last shown row.** A list that shows a part ("Show N more", late on a phone) hides the jobs behind its last row, so the note of the way back does not know them. The note also holds the place of the row among the rows of its own `data-list`, or of its table body or column. After Back the order is: the row itself, the links behind it in the same list, then whatever now stands at that same place in that same list, then the row before it, and only then rows of another line. Rows: the 10th of 14 dealt with, no other line open; the same with another line open below; the 5th late one on a phone.
- [ ] **Step 2: Closing a record goes on like Back.** With Escape, the cross or a press beside the record the focus goes where Back would lead: to what opened it, or once that has left its list, to the next one there. The older tests that ask for the heading in that case change; the page keeps its place. A record that was opened by an address alone still gives the heading.
- [ ] **Step 3: The board.** A card counts as a row, its column as its list. A card that has gone to another column has left its list: the focus goes on at the next card of the column where the person was working, and the page does not jump.
- [ ] **Step 4: Nothing left in the list.** The heading of the section or column that held the list gets the focus, if it is still there, and else the heading of the page. The page keeps its place.
- [ ] **Step 5: An address of the same page.** A typed address or a bookmark that draws another view of the page (`?view=board`, another filter) and takes away what had the focus gives it to the heading. What still stands keeps it.
- [ ] **Step 6: A press from before.** A press of a finger or a pen that began before a drawer or a question came or went is stopped wherever it lies, not only within 40 px of the one before. The 40 px hold for presses made after that moment.
- [ ] **Step 7: What slides under a finger opens nothing.** The links and buttons of the facts, the lines of "Easy to forget" (open and close, show all) and the start lines follow the rule of the rows: a pointer whose press began before, or less than 400 ms after, the thing moved does nothing; a key, a screen reader and voice control count at once; Ctrl, Cmd and Shift with a click stay with the browser. Example: the large task above closes in another window while a finger is down on "Done" of the second one, and the fact that slides there opened its job.
- [ ] **Step 8: One edge.** `useGlide` counts `top` and `place` from the same edge of a list, so a fact that is moved again in the middle of its glide does not start 1 px off (`.d-facts` has a border).
- [ ] **Step 9: A test that is missing.** The focus on the button of a late row, another page, the job gets a new date meanwhile, Back: the next late row has the focus and not the same job in another list.
- [ ] **Step 10:** The tests of these files, typecheck, build. Commit `fix(app): go on where the person was working, and open nothing that slid under a finger`.

### Task 18h: The last sentences about records that are not here

**Files.** Modify `src/features/dashboard/DashboardPage.tsx`, `src/features/dashboard/StageSection.tsx`, `src/features/companies/CompaniesPage.tsx`, `src/features/assets/AssetsPage.tsx`, `src/features/answers/AnswersPage.tsx`, `src/ui/WhyReadOnly.tsx`, and their tests.

- [ ] **Step 1: One line beside the rows.** "New people show here once no Undo does." becomes "New people wait for the Undo." and "New interviews show here once no Undo does." becomes "New interviews wait for the Undo." At 288 px, the width of the side column, each stays on one line, so a row with an Undo below keeps its place when the answer comes or midnight passes.
- [ ] **Step 2: Counts during a restore.** The three counts "Applications", "Used by" (assets) and "Used by" (answers) ask `maySayNone(state, "applications")` and not `fromServer.applications`: while a restore runs they show the dash with its title, as the drawers do.
- [ ] **Step 3: The stages.** The sentence below "Applications by stage" ends as the others do while a part of the applications is missing: "4 open so far.", "4 open in what could be loaded."
- [ ] **Step 4: Old records.** Where the storage has failed and the page shows what the browser kept, the banner says so: "Storage is unavailable in this view. What you see may be out of date, and changes will not be saved." With nothing kept it stays as it is.
- [ ] **Step 5:** The tests of these files, typecheck, build. Commit `fix(ui): say that kept records may be out of date, and count nothing while a restore runs`.

### Task 19f: Larger text, and boxes that stay in sight

**Files.** Modify `src/styles/app.css`, `src/styles/dashboard.css`, `src/features/applications/ApplicationsPage.tsx` (only the column of the deadline), the component that draws the tables with `keep-names`, `tests/styles/*`, and their tests.

- [ ] **Step 1: The menu of a phone.** Its row is 52 px high with a line height of 52 px. A browser that makes text larger multiplies a line height in px too, so at 150 percent the words slide down and at 200 percent they are cut in half. The words of the bar keep their size: `.nav > .nav-item, .nav-more` get `text-size-adjust: 100%` (with `-webkit-`), as five words fit the bar at one size only. The entries that More opens do grow: no fixed height and no line height in px there, at least 48 px high. Measured in Chromium as a phone (`isMobile`) with `html, body { text-size-adjust: N% }` at 100, 130, 150 and 200 percent, 320 and 390 px: every word of the bar is whole and inside, and so is every word of More.
- [ ] **Step 2: Widths that follow the letters.** The search box and the row of filters have their widths in `ch`, because `em` does not follow `text-size-adjust`. At 100 percent nothing moves by more than 2 px in either browser. At 150 percent the hint of the search is cut at no more than 4 of 46 widths from 320 to 1366 px on Applications, Contacts, Answers and Prep.
- [ ] **Step 3: Buttons of a row.** With text of 130, 150 and 200 percent the dashboard and Interviews are no wider than the window at 600, 720, 768 and 1024 px either: the button goes below its text or breaks. At 100 percent "Mark applied" stays on one line from 572 to 720 px in a font whose words are 90 px wide, so its column gets the room.
- [ ] **Step 4: Tab in a table of Settings.** A box that gets the focus is moved clear of the names that stay in place and of the edge of the frame. A press with a pointer moves nothing.
- [ ] **Step 5: A deadline that is no day.** A sentence stored as a deadline breaks in its chip in the table, as the other date columns do. Readable days look as before.
- [ ] **Step 6: Tabs with a scroll bar.** Where scroll bars take room and the tabs of a record do not fit, the line above the panel does not run through their scroll bar.
- [ ] **Step 7: Tests that see it.** The panel "Draft with Claude" is in PLACES of `tests/styles/dropDowns.test.ts`, and the test of the names looks at `overflow` and `overflow-x` of the frame with its real classes. Both rules that went unnoticed (`.keep-names { overflow: visible; }`, `.ai-panel select { appearance: auto; }`) fail then.
- [ ] **Step 8:** The style tests and the tests of these files, typecheck, build. Commit `fix(ui): let larger text fit the menu, the filters and the buttons`.

### Task 20k: The last small points, with the shared base in

**After the merge of the shared base** (10a8d028). Left by the reviews of that merge and of Tasks 20j, 18h and 19f.

**Files.** Modify `src/features/applications/ApplicationDetail.tsx`, `src/features/interviews/InterviewEditor.tsx`, `src/features/dashboard/DashboardPage.tsx`, `src/domain/notLoaded.ts`, `src/ui/WhyReadOnly.tsx`, `src/store/sync.ts`, `src/store/store.ts`, `src/styles/dashboard.css`, and the tests `tests/app/oddRecords.test.tsx`, `tests/app/notLoaded.test.tsx`, `tests/app/wayBack.test.tsx`, `tests/features/choices.test.tsx`, `tests/features/hold.test.tsx`, `tests/features/settings.test.tsx`, `tests/styles/`.

- [ ] **Step 1: The drawer of a job or a round without a title.** Its heading ends in "?" as every other label does ("Fernway · ?"), from one function for the heading and the question before deleting. Both headings are among the places of `oddRecords.test.tsx`, on each tab that is tried there.
- [ ] **Step 2: A press on the dashboard counts as a choice for its job.** What changes the stage there counts as the board and the drawer count theirs (`countAt` with the path of the job), and so does its Undo. Row: writes take 4 seconds, "Mark applied" on the dashboard, the drawer of the job opened while that is on its way, by keys to Screening and back to Saved: the job ends as Saved, and nothing is lost without a word. The same with the Undo on its way.
- [ ] **Step 3: The links of the stages at the foot.** They open when they slide under a finger or a mouse. `.d-foot` joins `NO_ROWS`, so the rule of the facts holds for them: a pointer that comes less than 400 ms after they have moved opens nothing.
- [ ] **Step 4: Sentences that hold and take one line at 288 px.** In the two lists beside the page: "New people are not shown yet." and "New interviews are not shown yet." in place of "... wait for the Undo.", which also stands there for the 8 seconds after an Undo. During a restore "A restore still brings the people." and "A restore still brings the interviews." in place of the two sentences of `missingList`, only in these two lists. A test measures nothing, so it holds the exact words; the reviewer looks in a browser whether the row with the Undo stands still through a restore at 320, 390, 1024, 1360 and 1440 px.
- [ ] **Step 5: What counts as old.** One line speaks for the whole app, on purpose: people go from page to page, and it says "may". It counts a list only for a person who may see it: a viewer does not hear of contacts, assets and answers. It also counts the profile and the settings when what is shown of them came from the browser's own copy and the storage never answered for them, and not when they are only the defaults. Rows: an old profile alone, old settings alone, the defaults alone, a viewer with old contacts alone.
- [ ] **Step 6: Quiet rows keep their room.** From 572 to 720 px the button column is 112 px wide for larger text. Rows without a button (`.d-quiet` without one) keep 104 px, so no role is cut that was whole before Task 19f. At 592, 596 and 600 px the rows of the page cut no more roles than at 41d250a.
- [ ] **Step 7: Three rules without a test.** (a) After the only job of an open line has left, Back leads to the line above that is open (`beside("previousElementSibling", ...)` in `wayBack.ts`). (b) In the table of Settings a box at a place that is no whole px: the table moves by the next whole px. (c) The four listeners of that table are gone after leaving the page. Each fails when its line is taken out.
- [ ] **Step 8:** All of `tests/app`, `tests/styles`, `tests/ui`, the dashboard's tests, `choices`, `settings` and `tests/store/sync.test.ts`, typecheck, build. Commit `fix(dashboard): count a press for its job, and say only what holds`.

### Task 20l: The focus goes on when a row leaves later

**After Task 20k.** **Files.** Modify `src/app/wayBack.ts`, `src/ui/giveFocusBack.ts` or where the table and the board are drawn, `tests/app/wayBack.test.tsx`.

A record is closed while a change of its stage is still being saved. The focus goes to its row, which is right. Then the save lands, the row leaves the list, and the focus is nowhere: a keyboard starts at the top of the page again. The same happens when another window closes the job whose row or card has the focus. The dashboard has `useKeptFocus` for that, the table and the board have nothing.

- [ ] **Step 1: Failing tests,** on the table, on a filtered table and on the board. The row or card that has the focus leaves after its record was closed (Escape, Back, the cross), and without any record, by another window: the focus is on the next one at that place, else the one before, else the heading above, by the same note as Back goes by. The page does not scroll. A card that only changes its column keeps the focus as today.
- [ ] **Step 2: What it must not do.** Rows: the person has pressed or tabbed somewhere else since; a record, a question or the menu lies over the page; the row that left did not have the focus; the window is not in front; the list goes empty; all rows are drawn anew by a new sorting. In each the focus is where it is without this task.
- [ ] **Step 3: Implement** with the rule of `useKeptFocus`: note what has the focus and its neighbours after each drawing, and act only when that element has left the page and the focus is on nothing. Share its code if that makes both shorter, else say in the report why not. No timer.
- [ ] **Step 4:** `tests/app`, `tests/features/applications.test.tsx`, the board's and the dashboard's tests, typecheck. Commit `fix(app): go on beside a row that leaves the list after its record was closed`.

### Task 23: The font

**This task starts only after the owner has said yes to the download.** Ask with the names, the source and the sizes: `IBMPlexSans-Regular-Latin1.woff2` (21,300 bytes), `IBMPlexSans-Medium-Latin1.woff2` (22,304) and `IBMPlexSans-SemiBold-Latin1.woff2` (22,736) from `packages/plex-sans/fonts/split/woff2/`, and `packages/plex-sans/LICENSE.txt` (4,456), all in IBM's own repository `github.com/IBM/plex`, as listed there on 2026-12-25. Without a yes, skip it. Nothing else depends on it.

**Files:** Create `src/styles/fonts/` with the four files unchanged, `src/styles/font.css`, `tests/styles/font.test.ts`. Modify `src/main.tsx` (import it first), `scripts/build.mjs:12-23` (`loader: { ".woff2": "dataurl" }`).

- [ ] **Step 1: Write the failing test.** Its first line is `// @vitest-environment node`, because esbuild does not run in jsdom.

```ts
it("builds the font and its licence into the stylesheet", async () => {
  const out = await build({ entryPoints: ["src/styles/font.css"], bundle: true, write: false, minify: true, outdir: "out", loader: { ".woff2": "dataurl" } });
  const css = out.outputFiles[0].text;
  expect([out.outputFiles.length, css.match(/@font-face/g)?.length, css.match(/url\(["']?data:font\/woff2;base64,/g)?.length, css.match(/font-weight:(400|500|600)/g)]).toEqual([1, 3, 3, ["font-weight:400", "font-weight:500", "font-weight:600"]]);
  expect(css).toContain("SIL OPEN FONT LICENSE Version 1.1");
  expect(css).not.toMatch(/url\(["']?https?:/);
});
```

- [ ] **Step 2:** Run `tests/styles/font.test.ts`. Expected: FAIL, no `font.css`.
- [ ] **Step 3:** Write `font.css`: the whole licence text in one `/*! ... */` comment, which esbuild keeps, then three `@font-face` rules for "IBM Plex Sans" with `font-display: swap` and the `unicode-range` that IBM's own stylesheet gives for Latin1. Korean then comes from the system font.
- [ ] **Step 4:** Run it, then `npm run build`. Expected: PASS, and `dist` still holds only `index.html`, `dev.html`, `app.js` and `app.css`.
- [ ] **Step 5:** Commit `feat(ui): ship IBM Plex Sans with the app`.

### Task 24: Checks in a real browser

**Files:** None in the repository. The script and its pictures live in the session's scratch folder. Nothing is installed.

- [ ] **Step 1:** Run `npm run typecheck`, `npm test -- --maxWorkers=2 --minWorkers=1` and `npm run build`, once each. Expected: no error, all tests pass. `viewer.test.tsx` may take eight minutes on a busy machine. Two older tests in `tests/ui/randomFields.test.tsx` need about 4 of their 5 seconds: if they run out of time on a busy machine, run that file alone with `--testTimeout=60000`.
- [ ] **Step 2:** Write `check.mjs`. It serves `dist` on 127.0.0.1 at a free port, imports `chromium` from the playwright-core of the form filling worktree (the task message gives its path) and launches `{ channel: "chrome", headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] }`. Before `dev.html` loads, each page gets `clock.install({ time: "2026-12-25T14:00:00Z" })` and its records in `localStorage["job-hunt-hq-dev"]`, a JSON object of path to document. Four seeds, built from `tests/domain/made.ts` with the repository's esbuild: a tracker as busy as the mockup's (`busy.json` from Task 19, if it is still there), 500 applications, paragraph-long steps with Korean text and long company names, and twelve open stages.
- [ ] **Step 3:** At 320, 390, 768, 1024, 1360 and 1440 px, in both themes, for each seed, check and take a picture:
  - `document.documentElement.scrollWidth <= innerWidth`, also at 1920 px. No text is cut except by the two-line clamp.
  - Up to 720 px every link and button of the page is at least 44 px high. At 320, 360, 375 and 390 px the words of the menu are at least 8 px apart and end inside the window.
  - Every visible text has a contrast of at least 4.5 to 1 with the ground behind it, also on hover.
  - With `text-size-adjust` of 130, 150 and 200 percent at 390 px no line of a note is cut through (known from Task 8b: the second line of a note in the last row of a section is).
  - No error on the console, and no request to another host.
- [ ] **Step 4:** At 1440 and 390 px, use the page:
  - One click finishes a row, and no other row moves by a pixel. A real double click and a held Enter do not undo it. It leaves after 8 seconds, but not under the pointer or the keyboard focus, nor while the pointer is on any button of a row. Focus left in it by the mouse goes to the next row.
  - By touch at 390 px, with rows that move while the finger is down (a row above closes, one arrives from another window): a tap on a button writes its own row or nothing, one on the title of the large task opens it or does nothing, and one 3 or 8 px beside a button never writes another row.
  - With two fingers, and with a mouse button held down while a finger taps, in WebKit too: no row is written that nobody pressed (Task 16b).
  - The coordinator repeats the last line in Safari of the iOS Simulator, if this Mac has one: whether Safari sends a tap beside a button to the button is only known by hearsay (Task 13c).
  - Tab reaches every row and button in reading order, with a visible outline. More works with the keyboard.
  - A record opened with the keyboard from the table, the board and the dashboard keeps the focus, with Tab in both directions, and gives it back when it closes. So does the Add job form.
  - With `reducedMotion: "reduce"` nothing moves. With `locale: "ko-KR"` days stay in English. `dev.html?viewer` shows no action button.
  - The first paint with 500 applications takes no longer than on `master`. Measure it in pages without `clock.install`, which replaces `performance` with one that has no entries, and with the seed dated from the real day: the middle of five values of `first-contentful-paint`, and an error when there is none. For `master`, unpack `git archive master` into the scratch folder, link this worktree's `node_modules` into it, run `node scripts/build.mjs` there and serve its `dist` at a second free port.
- [ ] **Step 5:** Open every other page once in both themes, with a drawer and a dialog. Only colours, type, menu and top bar differ from `master`.
- [ ] **Step 6:** Fix what is found, with a test where a test can hold it, as `fix(...)` commits. Stop the server and Chrome, and delete the scratch files.
- [ ] **Step 7:** Tell the owner what was not checked: a real screen reader, Safari, Firefox, opening the published page offline, and the font on it. The artifact host allows fonts as `data:` URIs, but only a published page proves it.
