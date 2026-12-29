# Shared parts: names and rules

Date: 2026-12-25. It goes before each design where they differ.

Seven designs use these (dashboard, new jobs list, application limits, messages, job mail, resumes, import), and so does the tracker half of the helper. Each part has one owner who builds it, and everybody else uses it as it is. If a branch already has the function under another name, it gets the name written here; never write a second one. All pure parts are tested without a page. No name, path or limit is written in two places.

**Order:**

1. The whole shared base, on its own, before the rest of the calm list.
2. The shared tasks of the new jobs list: Tasks 1 to 12 and 22 of its plan. The application limits branch starts from them.
3. Every other design starts once the parts it names are in.

| Part | File | Owner |
|---|---|---|
| Day of applying | `src/domain/appliedOn.ts`, `src/domain/stage.ts` | shared base |
| The log and its limit, a place for a new stage | `capLog` in `src/domain/status.ts`, `stagePlaces` and `addStage` in `src/domain/pickLists.ts` | shared base |
| A day without a time | `src/domain/dates.ts` (`dayAsInstant`, `dayOf`) | shared base |
| A deadline or a round without a time | `completeDeadline`, `daysToDeadline` (`src/domain/dates.ts`), `slotOf`, `bySlot` (`src/domain/interviews.ts`) | shared base, Tasks 9f and 9g |
| Words for a day and a time | `src/domain/dates.ts` (`dayWords`, `timeOf`, `atWords`, `byWords`, `shortDay`) | shared base, Tasks 4 and 6 |
| A question with its own words | `src/ui/Confirm.tsx` (`cancelLabel`, `also`) | shared base, Task 5 |
| Whether a list has arrived | `src/store/store.ts` (`fromServer`, `fromCopy`, `arrived`) | shared base |
| Who may change something | `Repository.readOnly` in `src/store/repository.ts`, `src/ui/WhyReadOnly.tsx` | shared base |
| A list of short texts that can hold anything | `tagsOf` in `src/domain/stage.ts` | shared base |
| Open records and the page behind them | `src/ui/OpenDrawers.ts`, `src/ui/Drawer.tsx` | calm list, Task 11b |
| Change of one record and its way back (pure) | `src/domain/changes.ts`, `src/domain/json.ts`, `logOf` in `src/domain/status.ts` | shared base |
| Message with a button | `src/ui/Toast.tsx` | application limits, release 1 |
| Limits of an employer | `src/domain/limits.ts` (`limitState`), `Company.limits` | application limits |
| Same job | `src/domain/sameJob.ts`, `tests/same-job.json` | new jobs list |
| Company names | `pipeline/normalize/names-pure.ts`, `src/domain/companyMatch.ts` | new jobs list |
| Country of a place | `src/domain/placeCountry.ts` | new jobs list |
| Words in a title | `src/domain/titleWords.ts` (`foldTitle`, `hasWords`) | new jobs list |
| Hash | `src/domain/hash.ts` (`hash`, `fileHash`) | new jobs list |
| Private groups of records | `src/store/privateGroups.ts` | new jobs list |
| Optional parts of the backup | `src/domain/backupParts.ts` | new jobs list |
| One press, several records | `src/store/press.ts`, `readNow`, `readAllNow` and `writeNow` in `src/store/repository.ts` | new jobs list |
| Work above the pages | `src/store/pressRunner.ts`, `src/store/background.ts` | new jobs list |
| Does anything point at this? | `src/domain/pointsAt.ts` | new jobs list |
| Deleting a record and what goes with it | `src/store/deletion.ts` | new jobs list |
| Tick list | `src/ui/TickList.tsx`, `src/ui/ticks.ts` | new jobs list |
| Pages and rules for editors or for the owner only | `src/app/access.ts` | new jobs list |
| Calling a connector | `src/types/claude/mcp.d.ts`, `src/capabilities/connector.ts` | new jobs list, Task 22 |
| Asking the helper | `src/capabilities/helper.ts` | new jobs list, Task 22 |
| Whether the helper is there, and its words | `src/capabilities/helperWatch.ts`, `src/domain/helperWords.ts` | tracker half of the helper, Tasks 6 and 7 |
| Taking out what nobody can see | `helper/visible.mjs` (`visibleText`) | its own branch, `feat/visible-text` |
| Text compared with facts | `src/domain/facts.ts` (`compareWithFacts`) | messages |
| Dates, times and zones in a text | `src/domain/readWhen.ts` | first of messages and job mail |
| Optional parts of publishing | `scripts/abilities.mjs`, `abilities/<part>.json` | tracker half of the helper, Task 1 |
| What went wrong with Claude, in words | `src/domain/messages/troubles.ts` (`troubleOf`) | messages, Task 10, which can be merged alone |
| Hidden ids of the Profile's rows | `src/store/rowKeys.ts` | resumes, Task 14 |
| Private pages for a trial | `scripts/build-trial.mjs`, `trials/<name>/` | job mail, Task 6 |
| Run records of recurring jobs | `src/domain/runs.ts`, `src/store/runs.ts` | tracker half of the helper, Tasks 2 and 5 |

The tracker half's plan is `2026-12-25-helper-tracker-half.md`. If the new jobs list needs `helperWords.ts` first, it builds it as that plan describes. Whoever comes second keeps what is there and adds only what is missing. The optional parts of publishing come before part 4 of the new jobs list and release 3 of job mail. The run records come before release 5 of job mail and before the scheduled Claude task that may later find jobs for the new jobs list. Its daily check (part 5) runs in the page and leaves no run record.

## Who may change something

`repo.readOnly` is the one rule, for buttons, boxes, menus, messages with a button and writes that nobody pressed for. It is true without a storage, after the storage failed, and for a viewer. A component that asks it also calls `useAppState()`, so that it is drawn again when the answer changes. There is no second hook and no second condition beside it. `state.canEdit` only decides whether private records show (people, resumes, answers, the profile). The line that says why nothing can be changed comes from `WhyReadOnly` alone. `tests/app/viewer.test.tsx` walks over every control of every page as a viewer: a new control that only looks joins its list `MAY`, one that only an editor has joins `EDITOR`.

From the calm list's Task 11b on, a `Drawer` is drawn into `document.body` and the page behind it is `inert`. A test looks for it on the screen, and a test with two of them open looks inside the dialog it means.

## Text by strangers

```js
export function visibleText(text)      // helper/visible.mjs: the text without what nobody can see
```
A post, a mail, a message or a found job can carry sentences in characters that show nothing. `visibleText` takes them out, makes every kind of line break `\n`, and puts one space where some programs show a gap or a box and others nothing. It cuts no spaces and no empty lines. Whoever stores such a text, compares it, or shows it to be confirmed passes it through `visibleText` first: the helper for what a board gives, the page for what is pasted. `useSample` does it once more for everything that goes to Claude, and "Copy for Claude" does it for what it copies. A question that does not go through `useSample` (`mailAsk` of job mail) does it itself. Nobody writes a second list of such characters. No sign for the direction of a text is left, so a text comes out the same with and without them.

## Day of applying

```ts
export type AppliedOn = { day: ISODate; about: boolean } | { unknown: true };
/** null: never applied. */
export function appliedOn(app: Application, settings: Settings): AppliedOn | null;
export function reachedApplied(app: Application, settings: Settings): boolean;
```
**Closing a job, moving it from one lost stage to another, opening it again, and giving the stages other ranks in the same order never change whether or when it was applied to.** The activity names stages and goes before `maxStageRank`, which is only a number and means another stage after a renumbering. So this holds for every job whose activity names its stages. Some rare cases are left, and accepted, among them a move entered later with an earlier day alone, moves written by two devices of which one has a clock that is a few minutes off, and a job that began at a lost stage or passed one that is gone while the time of one of its moves cannot be read. A closed job without a move has only that number: **whoever creates a job that is closed already writes its closing move, with the furthest stage known as `from`.** Whoever writes a move always writes `from`.

*Sent* is an open stage of Applied's rank or higher, or any won stage.

`reachedApplied`, in this order:

1. an applied date that can be read: yes;
2. an open or won stage: whether it is sent;
3. a lost stage: whether the last stage before the job was closed is sent, read from the activity over any lost stages in between. Only an unbroken end counts: the last move leads to the stage the job is at, each move into a lost stage names a stage that still exists, and no lost stage turns up that no move led to;
4. a lost stage whose activity does not tell that: yes if the activity names a sent stage, or if `maxStageRank` is Applied's rank or higher. The second goes by `highestRank`: a stored 0 never counts, and the rank of a lost stage the job is or was at does not either, unless the job or its activity names a stage that is gone: then it may have been sent there;
5. a stage that is gone: as 4;
6. a lost stage, or one that is gone, with a move whose time cannot be read, where the activity does not tell the whole way as it is stored (`movesInOrder`): as 4.

`appliedOn` is null when `reachedApplied` says no. Else, in this order:

1. the applied date (`about: false`);
2. the move that made the job sent, if it led to Applied (`about: false`);
3. `appliedDayUnknown: true` gives `unknown`;
4. the move that made the job sent, if it led to a later or a won stage (`about: true`);
5. the day the job was added, or the earliest day that one of its moves names if that is earlier (`about: true`), or `unknown` if neither can be read.

The move that made the job sent: walk the moves in the order that `movesInOrder` in `src/domain/stage.ts` gives, and never in one of your own. That is the order of their times, read in the home zone like their day, unless the moves make one way only as they are stored: what somebody does by hand on a day that an import wrote as a day alone has the earlier time. A move whose time cannot be read is left out, except where the stored order tells the whole way. When there is such a move, no day read from the others is exact. Each move first says where the job was (`from`), then where it went. The stage the job is at now is the last word, like the `from` of one more move.

- Lost stages change nothing. A job that was Applied, Rejected by mistake and Applied again keeps its first day. Whoever applies again on the same record sets the applied date.
- **A stage that is gone says nothing:** the job may have been sent there, or taken back. Where the moves pass through one, their day is only about right, and whether the job was applied to goes by 4. Settings lets a stage that a job or its activity names be archived and not deleted, and a reset of the settings keeps it, as it keeps every entry that a record uses. So this meets only stages deleted before that rule, restored backups, and records written from outside.
- **What a stage says about its jobs does not change while a job or its activity names it.** Settings then offers only the groups in which it says the same: a lost one stays lost, and one before Applied does not become won. A readable applied date names Applied too. **Applied itself always finds its way back:** every job is measured by it, so a lost Applied is a mistake or came with a restored backup. Settings always offers "open" for it, and a reset opens it. An unused stage that is set to lost or won by mistake and back stands again where it stood. It keeps its rank in every group, so nothing has to be worked out; among the lost ones, 0 means that a stage has none. Whoever reads a rank leaves lost stages out.
- A move between sent stages changes nothing, so going back from Screening to Applied is no new application.
- Back to an open stage below Applied means not sent, and the day is dropped. The next move to a sent stage gives a new day. If the job comes back on the same home day it left, that was a slip and the old day stays. If it comes back later, nobody can tell a slip from a new application: the new day counts, but only as about right. It is exact only when each earlier time as sent began and ended on one home day.
- A job that was sent already where the activity begins has no such move, so 3 or 5 answers.
- Where the moves do not tell what a closed job was before, it may have been applied to already: a job added as closed, or a move without `from` right after a lost stage. Once such a job is opened again, every day read from its moves is only about right.

`highestRank(app, rules)` in `stage.ts` says how far a job ever got: the highest rank among the stage it is at, the stages its activity names, the rank of Applied when the job has an applied date that can be read and Applied is no lost stage, or when it was at a won stage, also while Applied is a lost one, and `maxStageRank` where the activity does not tell the whole way (`tellsAll(app, rules)` says no). That number is a rank of the day it was written and means another stage once somebody types other ranks. The activity tells the whole way when, in the order of its times or as it is stored, it begins at an open or a won stage, each move starts where the one before ended, the last one ends where the job is now, and all these stages are in Settings; a job without a move tells it at an open or a won stage. Lost stages say nothing, and neither does a stored 0 or a `maxStageRank` that is the rank of a lost stage the job is or was at, unless the job or its activity names a stage that is gone and the number is not 0. A job that never got anywhere gives `-Infinity`, below every rank: 0 and less are ranks that a stage can have. Nobody stores or shows that number, and nobody subtracts two of them: it is only for comparing. Whoever counts "got this far" reads this and never `maxStageRank` itself.

Every job is measured by the stage with the id `applied`, so Settings lets it be archived and never deleted. Where it is gone all the same, from an older version or a restored backup, only the applied date counts, and without one both say never applied. Moves and the day added are days in the home time zone, read with `dayOf`. A home zone that does not exist counts as the browser's, as on every page. A stored date counts as readable only when it begins with a whole date: "2026-12", "2026" and "16:30" are shown as they are stored and never counted.

`Application.appliedDayUnknown?: true` is a new optional field. The import sets it, and job mail for "I do not know". **Every write of an applied date clears it:** the Overview tab, Mark applied, job mail and the helper's Mark applied. Emptying the box "Applied on" is no date: where the moves give an exact day, that day counts again, and else it sets the mark on a job that still counts as applied to. Unknown days are named and never counted, neither in a window nor in "no reply for over 30 days".

**The log** holds 200 entries (`ACTIVITY_CAP`). `capLog(list)` in `status.ts` is the only place that cuts it: the oldest entries that are no change of stage go first, then the oldest changes of stage, and never the last in the list, which is the one just added. Whoever hands in a whole list puts it in order first: by the day of each entry at home, and within one day as it was stored, new entries last. Never by the time: a day alone stands at noon in UTC, and a sorting by time would put what was done by hand on that day before it, so a job never applied to could count as applied. So notes cannot push out the move to Applied.

**A new stage** gets its place in Settings: the person says after which stage it comes, and it gets a rank between the two. No other stage changes its rank. A stage that a job or its activity names never moves between lost and the two other groups, because that would change whether those jobs were applied to. Only Applied can always be opened again (see "Day of applying").

## A day without a time

```ts
export function dayAsInstant(day: ISODate): ISODateTime;                 // 12:00 UTC of that day
export function dayOf(at: unknown, homeTz: string): ISODate | null;  // exactly 12:00:00.000 UTC: the UTC day; a bare date: itself; else the day at home
```
For `createdAt` and `closedAt` when only a day is known. Import and job mail write them, limits, `appliedOn` and the Overview tab read them. Otherwise the day is one too late from UTC+12 on.

**A deadline or a round that is a day alone** (it is marked `dateOnly`, or an import left out the time) is that whole day in its own zone, whatever time stands in it. `completeDeadline(deadline, homeTz)` in `dates.ts` gives it as `makeDeadline` writes one, `slotOf(scheduledAt, homeTz)` in `interviews.ts` does the same for a round and says `dateOnly: true`, and `bySlot(homeTz)` orders rounds. A round without a time stands under the day its line names, and is over when that day is over in its own zone. Whoever compares, orders or counts days to one asks these and never reads `at` by itself. The box for a round shows such a day as empty, with the day and "no time given" in the line below, and never as 00:00, a time nobody chose. Another zone picked keeps the day and stays without a time.

**Dates are ordered by the moment and not by their text**, because a record from outside can hold "2026-12-26T09:00:00+09:00": `compareDates` in `dates.ts`, and `sortDate(value)` for the value of a column. A date that cannot be read is ordered by its text.

## A record from outside

A record can come from an import, from Claude or from an older version, with a part missing or with something else in its place. `whole(list, id, body)` in `src/domain/whole.ts` makes it whole once, where it comes in: in `startSync`, and where the repository writes a record. Whoever reads the storage past the store asks it too. So no page has to protect itself from a missing list or from a number in place of a text.

- `id` is the name of the document.
- A text that has to be there is `textOf` of what stands in its place, so "" when nothing does. One that may be missing is missing when it holds null, else its text.
- A list of short texts is `tagsOf`. A list of rows keeps its rows (`isRow`), a bare text in it becomes a row that shows it, and an item of a checklist without an id of its own gets a free `row-1`, `row-2` and so on. The activity keeps every entry but an empty one, because its readers allow for odd ones. One entry in place of a list is that entry alone.
- "yes", "no", "true" and "false" in place of a yes or no are that answer. Any other text there stays.
- Dates, numbers, and parts that are records themselves stay as they are stored: `readDate`, `rankOf`, `appliedOn` and their like say what an odd one means.
- A record that is whole comes back as the same object. Nothing is written because of this: the storage keeps the odd record until somebody changes it, and a viewer sees it whole as well.

Whoever adds a field to a record names its kind in the table of `whole.ts`. The type check asks for it.

A text in place of a part that is a record itself is shown as the note of that part, and stays there when the part changes: pay, a country's sponsorship, a reference and a referral each have a `note`. So has the sponsorship of a company as a whole (`sponsorship.note`): whoever goes through the countries in it leaves out what is no row.

The settings are made whole in the same place, by `wholeSettings(stored, usual)`, and the profile by `wholeProfile`. A part that is missing is the usual one. In the profile a text in place of a country's salary or work authorization, or of one of these parts as a whole, is its note, and the page shows a note once there is one. Of the entries of a pick list with one id only the first counts. A number written as text is that number (`numberIn` in `status.ts`, with the same pattern as the number box). An entry of a pick list without an id gets a free one from its label and its place, which is settled when the settings are next stored, so an import gives its entries ids itself. One entry in place of a pick list stands beside the usual ones. Every stage has a group and a rank: an unknown word in place of its group reads as the usual stage of that name, else as open, and a made rank at the end of the list stands right behind Applied. Settings that do not say their version count as the oldest, so a migration must leave alone what already has the new form.

**A change starts from what the storage holds.** `modifySettings`, `modifyProfile`, `modify`, `update`, `changeStatus` and `logActivity` read the document inside the write, because it is stored whole and the page can have missed something, also long after it was opened. A read is given up after ten seconds, and then nothing is changed. Nobody writes a stored document whole from the page's copy.

**Nothing is replaced that the person has not seen.** When the storage holds something else in the same field than the page showed, the change is refused ("changed_elsewhere") and the page shows what is stored (`replacesUnseen` in `unseen.ts`). Whoever asked the person first, as Replace and Reset do, passes `{ replace: true }`. Only a tick that is not set says nothing when it is `false`; everywhere else `false` is somebody's No. A new tick on a record joins the list of ticks in `unseen.ts`, which the typecheck asks for.

**A choice counts for its record, not for the page it is made on:** a drop-down outside the record's own page stands in a `DraftPlace` with the path of that page, as on the board, so what was chosen a moment before is known wherever the person goes on. **A choice shows at once.** A drop-down, a check box or a card shows what was chosen while its save is on its way (`useChosen`). **A choice made by keys is saved once, at the last stop:** at Enter, when the box is left, at a press elsewhere, after a second without a key, or when the page is hidden, closed or loaded again. With a slow storage a page that is closed or loaded again right behind the choice can still lose it. Every drop-down that saves at once uses what `useChosen.ts` has for that. Chips, and a zone beside a date, name themselves too when they are refused.

**A company's name on a page** is `companyName(companies, id)` in `stage.ts`, "?" for one that is gone or has no name. Nobody writes `?.name ?? "?"`, because a missing name is "". A contact is `nameOf`, the title of a job alone `titleOf`, both with the same "?".

**A select shows what is stored**, also when no list has it: the stored id stands in it as an entry of its own, or the empty entry when nothing is stored. It never shows the first entry of the list for something else. The group of a stage is the exception: it is always one of the three. A time zone that no browser knows reads "KST (read as America/Toronto)".

## Words for a day and a time

```ts
export function dayWords(at: string, homeTz: string, now: DateTime): string;   // "today", "yesterday", "tomorrow", else "Wed, Dec 23"
export function timeOf(at: string, homeTz: string): string;                    // "08:13"
export function atWords(at: string, homeTz: string, now: DateTime): string;    // what happened: "today at 08:13"
export function byWords(at: string, homeTz: string, now: DateTime): string;    // what is planned: "tomorrow by 09:00"
export function shortDay(day: ISODate, today: ISODate): string;                // "Dec 25", with the year from 300 days away: "Jan 5, 2026"
```
In all of them a time without a zone is one at home, and every other `at` is in UTC. A deadline or an interview without a zone in its `at` is a time in its own `tz`: `completeDeadline` and `slotOf` say which moment that is. `atWords` is for every line that says when something happened. A day without a time (`dayAsInstant`) is its day alone there, so an import never shows a time nobody wrote down. `byWords` is for what is planned and always names the time, because noon in UTC is an ordinary time for a plan (21:00 in Seoul). Whoever sorts or groups plans takes the day of that instant in the home zone and not `dayOf`, which gives noon in UTC its own day: in Auckland the two differ. Nobody joins `dayWords` and `timeOf` by hand. `shortDay` is `dayLabel` without the weekday, for a day inside a sentence.

## A question with its own words

```ts
export interface ConfirmRequest { /* as today */ cancelLabel?: string; also?: { label: string; onPress(): void | Promise<unknown> } }
```

`cancelLabel` stands in place of "Cancel" where that word does not say what happens ("Keep it"). `also` is a third button that leaves the question open, such as "Download a backup first". Both answers stay on while it runs, so what is to be saved is taken at the press and not after a wait. Its error is one short line.

## Change of one record

```ts
// json.ts
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export function sameJson(a: unknown, b: unknown): boolean;               // by content; a missing name equals undefined
// status.ts
export function logOf(record: { activity?: unknown; createdAt?: unknown }): ActivityEntry[];   // the log an action starts from: the list, or a text as one note
// changes.ts
export const STAGE_FIELDS = ["statusId", "maxStageRank", "appliedAt", "appliedDayUnknown", "closedAt", "closedReasonId"] as const;
export const STEP_FIELDS = ["nextAction", "nextActionDue", "nextActionWaiting"] as const;
export const FIELD_GROUPS = [STAGE_FIELDS, STEP_FIELDS] as const;
export interface FieldChange {
  fields: Record<string, { from: Json | undefined; to: Json | undefined }>;
  beside?: Record<string, Json | undefined>;                         // what the action left in the other fields of a group it changed in part
  activity?: { entry: ActivityEntry; dropped?: ActivityEntry[]; behind?: number[]; later?: number };   // whole entries, `from` and `to` of a status line included
}
export function changeOf<T extends object>(before: T, after: T, fields: (keyof T)[]): FieldChange;      // finds the added and the dropped entry itself
export function takeBack<T extends object>(current: T, change: FieldChange): { next: T; kept: string[] };
export function storeChange(change: FieldChange): Json;                                  // for a change that is kept in a record
export function readChange(raw: unknown): FieldChange | null;                            // null for what is no change
```
- A field that still holds `to` gets `from` back. One that holds `from` is back already and is not named. Any other was changed since: it stays and is named in `kept`.
- **Fields that belong together** stand in `FIELD_GROUPS`, and nobody lists them a second time. A group goes back whole or not at all, and a press writes it so too. All other fields go one by one. `changeOf` takes the whole group, whichever of its fields the caller names, and the stage's group also when the action wrote a status line and the caller names none of them, and notes in `beside` what the action left in those it did not change. A group stays, and those of its changed fields that are not back are in `kept`, when one of them was changed since, when a field in `beside` holds something else now, or, for `STAGE_FIELDS`, when the activity holds more changes of stage from the action's time on than right after the action (`later`). They are counted by their time and not by their place, because an import and a mail sort the activity: every one that is no more than 26 hours older than the action's own line. A day without a time stands at noon in UTC, which is up to 26 hours after that day began, so a move by hand can carry an earlier time than the line before it. So a reason for closing that was picked after the rejection, or a job that went on and came back to the same stage, keeps the stage as it is. The page says that the stage stays because it, or something that belongs to it, was changed since: `kept` names what stays, not what was changed. When nothing went back, `next` is `current` itself, also with an empty `kept`: then the page says so and not that the action was undone.
- **The activity entry** is found by all it holds. A status line goes when this call puts `STAGE_FIELDS` back, or when the action changed none of them and the job did not go on. Any other entry goes when no field is kept and this call put one back, or when the action changed none. A change is taken back once. A job that the person moved back by hand keeps both lines. `dropped` is what `capLog` took out: one, or more in a record that an import made too long. It comes back, to its place by its time, or where `behind` says (how many entries stood behind it, without those behind the action's own line) in a log that is not in order.
- The three `STEP_FIELDS` are always written together. Whoever writes a task clears the waiting mark.
- `storeChange` writes `undefined` as `{ none: true }`, because storage has no `undefined`; no field holds that as a value. `readChange` turns a change down that names `__proto__`. None of these touches `updatedAt`; the writer sets it.

Undo for a status change (dashboard, board, status box) is this function too.

## One press, several records

```ts
export type StepState = "open" | "done" | "left" | "back" | "stays";   // left: not written, with a reason; back: undone; stays: Undo left it alone
export type Step = { path: string; name: string; state: StepState; why?: PressStop; says?: string } & (   // why, says: what of it was left, and the reason. On an open step: see rule 8
  | { kind: "create"; record: Json; ignore?: string[] }
  | { kind: "create"; print: string; ignore?: string[] }               // only once done, when `memory.every` is set
  | { kind: "change"; change: FieldChange }                            // once done: the change that was really written
  | { kind: "delete"; before: Json | null });                          // null once done: it was gone already, so Undo leaves it
export interface Press { v: 1; id: string; at: string; state: "new" | "running" | "stopped" | "done" | "undoing" | "undone"; steps: Step[] }   // new: it never ran
export type PressStop = "exists" | "changed" | "in-use" | "kept" | "skipped" | "refused" | "storage-full" | "read-only" | "no-answer" | "cannot-see" | "stopped";
/** Where the press is remembered: in memory, in a message, in a part of an import. `path`: the record that holds it. */
export interface PressMemory { save(press: Press): Promise<void>; every?: number; path?: string }
export interface PressResult { press: Press; left: { path: string; name: string; why: PressStop; says?: string }[]; cannotSee: string[]; stoppedBy?: PressStop }
export interface PressDeps {
  repository: Pick<Repository, "readNow" | "writeNow">; memory: PressMemory;
  uses(step: Step): Pointed;                                           // from pointsAt
  mustSeeAll?: true; mayDelete?: true; stopAfterRefused?: number;      // refused records in a row, 1 if not given
  before?(step: Step): Promise<void | Step | { skip: string }>;        // see rule 7
  keep?(step: Step): Promise<null | { says: string; set?: Record<string, Json> }>;
  together?: number;                                                   // 1 if not given, at most 4, see rule 13
  onProgress?(done: number, of: number): void;                         // of the steps this call has to do
  signal?: AbortSignal; wait?(ms: number): Promise<void>;
}
export function runPress(press: Press, deps: PressDeps): Promise<PressResult>;      // also finishes a stopped one; rejects "undoing" and "undone"
export function undoPress(press: Press, deps: PressDeps): Promise<PressResult>;     // takes any other, and finishes a stopped Undo
export function printOf(record: Json, ignore?: string[]): Promise<string>;          // the print of rule 3, for whoever compares a record with its step
export function storePress(press: Press): Json;                                     // for a press that is kept in a record
export function readPress(raw: unknown): Press | null;                              // null for one wrong step
// Repository. None of the three repeats by itself
readNow(path: string): Promise<Json | null>;                           // after this page's own earlier writes to that path; {} is null
readAllNow(collection: string): Promise<Record<string, Json>>;
writeNow(path: string, decide: (stored: Json | null) => { set: Json } | { merge: Json } | { remove: true } | { leave: true }): Promise<boolean>;   // false: left alone
```

1. **Every press starts as `new`.** `memory.save` runs before the first write, after each step, and at every stop. With `every`, steps that create a record are saved only once in that many; one that changes or deletes a record is saved at once. A refused save waits and stops like a write, and `save` is called again on every try. If it rejects with something that does not come from storage, the press stops with `stopped`: so a caller can give up a lease it has lost. If the first one fails for good, nothing is written, and the press comes back in the state it had. The save at a stop is tried once, and the result comes back whatever happens to it. A new press of the same caller replaces `steps` whole (it is a list), never merges into an old one.
2. Every step reads its record fresh from the server first. A cache answer does not count. Records are compared without `updatedAt` and the `ignore` fields.
3. **create:** the id is made beforehand (`hash` of a stable key and a secret). If a record with that id exists and equals `record`, the step is done. If it exists and differs, it is left alone and named, unless this press may have sent it (rule 8) and `createdAt` is that of the step: then it is this press's own, done, and Undo names it as changed. Nothing is ever written over. `print` is the `hash` of the record with sorted names, without `updatedAt` and the `ignore` fields. `ignore` counts when finishing and in Undo.
4. **change:** only the named fields, on the record just read, through the repository's chain for that path. What remains is the moment between reading and writing; the design says so and does not claim more.
   - A field that holds neither `from` nor `to` is left and named in `says`, with `changed`. It keeps back its whole group from `FIELD_GROUPS`. If nothing is left to write, or the record is gone, the step is `left`.
   - A status line that comes with `statusId` is added only when the stage is really changed. In a change without `statusId` it is an entry like any other.
   - Two steps on one record may have the same entry. It is written once, with the first of them.
   - `capLog` cuts the list on the record just read.
   - A record that holds every `to` before a `new` press wrote is somebody else's change: the step is done, and Undo takes nothing back.
   - Several steps may share one path. A value that may have to stay alone is a step of its own. A step with only an activity entry is done when that entry is there.
5. **delete:** only with `mayDelete`, which `deletion.ts` and Replace pass, and only the record it saw. One that differs from `before` is `left` with `changed`. One that was gone already is done, and Undo leaves it alone. A deletion whose answer got lost is this press's own, and Undo brings the record back.
6. **Undo** goes backwards, over the steps that are `done` and those still `open`, because an open one may have been written without an answer. Steps on the same record are judged together: they went out in their order, so when an earlier one did not arrive, no later one did.
   - A created record goes only if it is unchanged and nothing uses it, whatever `then` says; the record at `memory.path` never counts as a use. A change goes back with `takeBack`. A value that already stands as Undo would write it is not named.
   - `keep` says why a value must stay, for example because another sent message rests on it. With `set` the field gets that value in place of `from`. Before it answers, the caller may hand the step to the other record's press.
   - What `uses` has not loaded waits like a short outage and stops with `no-answer`. With `mustSeeAll`, what cannot be seen stops with `cannot-see`. In both cases the step stays `done`, so a second Undo can take it back.
   - A stopped Undo stays `undoing`, and `stopped` is only for a run. So a page offers Finish for `stopped`, and for `running` when the tab was closed. For `undoing` it offers only to finish the Undo.
7. **`before`** runs ahead of every try, also after each wait and in Undo, so a lease of 30 seconds cannot end in the middle. It may give back a changed step (another company id), which is saved and run, or a reason to leave the step out (`skipped`). If storage rejects in it, that waits or stops like a write. Any other rejection stops with `stopped`.
8. "Too many changes", short outages and codes nobody knows: wait 1, 2, 4, 8 and 8 seconds, then stop with `no-answer`. Storage full stops at once. So do `revoked`, `read_only`, `not_granted`, `capability_disabled` and `capability_removed`, as `read-only`. A record that storage refuses (`invalid_argument`, `transform_error`) becomes `left` with `refused`, and the press goes on until `stopAfterRefused`. A stop leaves its steps `open`. One that was sent and got no answer keeps `why: "no-answer"` until a later run or an Undo settles it, because it may have been written. "Too many changes" is an answer. **Only a step with that mark may have been sent.** A press that is read as `running` comes from a closed tab, so all its open steps get the mark first. Undo looks at an open step only with the mark, and all others are `back` at once: what stands there now was written by somebody else. A `left` step is not tried again. `left` in the result names everything not written, also what an earlier run left.
9. The buttons of a message (Undo, Copy, Dismiss) answer only to a press that begins 600 ms after it appeared. A press with a pointer must also begin 600 ms after its message last moved. When a message goes, its place stays empty for the same 600 ms, so that a second click there presses nothing.
10. One runner above the pages, one press of each kind at a time. It goes on when another page of the tracker opens. Its `undo` also takes a press that was read from a record. Several presses under one button are a loop of the caller, one after another.
11. Lists in Settings are never a step. They change through `modifySettings` and are taken out last, after `pointsAt` finds nothing.
12. Stored files are written before the press starts and deleted after `undoPress` or after their record. Files that nothing names are listed in Settings and go only by a press.
13. Steps run one after another. With `together`, neighbouring `create` steps of the same collection on different paths run side by side; every other step waits for all before it. So a caller puts all new companies first and then the jobs. A stop lets the steps under way end, then saves, so an `open` step can stand before a done one. Undo works the same way for created records. Measured on 2026-12-25 with one read and one write each: 263 ms for a step, 600 steps in 158 seconds one after another and in 53 seconds four at once, without a refusal. Only import asks for it.
14. A press that is kept in a record goes in through `storePress` and comes out through `readPress`. That takes only documents of the tracker's collections or below `PRIVATE_ROOT`, never `settings`. It accepts a step with an empty `name` and a press without steps, because a finished part of an import looks like that. Nobody may write such a record who may not write the records it names.

**A write of the Profile** (`writeNow` on `profile/main`) also changes the page's own copy at once and hands over the row keys, as every other write of it does. Else a cell that is left before storage answers writes its row back without the new id. `rowKeys.ts` does not count a row's `id` when it compares rows, because giving a row an id must not make it a new row. Resumes, Task 14, builds both.

**Room.** The platform's text says that a database holds 5,000 records, a check on 2026-12-25 showed 25,000. Everybody builds for 5,000. The figure stands in the code once, `MOST_RECORDS` in `src/store/repository.ts`, built by the new jobs list with `writeNow`. Whoever writes many records at once counts first and keeps 500 free.

## Work above the pages

```ts
// pressRunner.ts, in AppServices as `presses`
export interface PressRunner {
  start(kind: string, press: Press, deps: PressDeps): Promise<PressResult>;     // rejects while one of this kind runs
  undo(kind: string, press: Press, deps: PressDeps): Promise<PressResult>;      // takes the place of the last one; rejects as `start` does
  // A `start` that wrote nothing leaves the last one, and its Undo, in place: no step done, and none with "no-answer".
  forget(kind: string): void;                                                   // ends its Undo; does nothing while it runs
  current(kind: string): { press: Press; done: number; of: number; running: boolean; result?: PressResult } | null;     // `result`: of the last end, none while one runs
  subscribe(listener: () => void): () => void;
}
// background.ts, in AppServices as `background`
export interface Background {
  start(kind: string, work: (signal: AbortSignal, show: (now: unknown) => void) => Promise<void>): boolean;   // false: one of this kind runs
  shown(kind: string): unknown; running(kind: string): boolean; stop(kind: string): void; stopAll(): void;
  keep<T>(name: string, first: T): { get(): T; set(next: T): void };            // until the tab closes
  subscribe(listener: () => void): () => void;
}
// context.tsx
export function useKept<T>(name: string, first: T): [T, (next: T) => void];
```

## Message with a button

`show(message, kind?, text?)` for a text that goes back to the person, or `show(message, kind, undefined, action: { label: string; onPress(): void | Promise<unknown>; focus?: boolean })`. Never both in one message: an action takes its message away before it runs, and the text would go with it. A message with a text stays until Dismiss. A message with an action stands at least 8 seconds in which the page can be seen, longer while the pointer or the focus is on it. The button follows rule 9.

- `focus`: the button takes the focus, for a press that came from the keyboard. It does not take it from a box for text or an open question. A caller whose own button goes away with the press moves the focus to a heading first.
- When the message goes, the focus goes back to where it came from, before `onPress` runs. Escape on the message takes it away without the action. Escape on a message with a text only gives the focus back. With a question open the focus stays in it, and with a drawer open in the drawer on top.
- After Enter or Space on one of its buttons, a second one within 600 ms presses nothing, whatever has the focus by then.
- `onPress` shows its own errors, through the same run as every other press. If it throws or rejects anyway, a new message says "Undo did not work."

## Same job

```ts
export type JobKey = { kind: "number" | "page"; key: string };
export function sameJobKey(link: string): JobKey | null;
/** "same": the same number, or the same page and the same title. "page": the same page with another title. */
export function compareJobs(a: { link?: string; title: string }, b: { link?: string; title: string }): "same" | "page" | null;
/** What an application's id is made from: the key for a number, the key and the title for a page. */
export function idText(link: string, title: string): string | null;
```
`number`: Greenhouse number, Ashby id, Lever id, LinkedIn or Amazon number, without the board. `page`: the cleaned address with its question-mark part and, unless it only names a place on the page such as `#apply`, the part after `#`. Many people keep the same careers page in several rows, so a page alone never makes two jobs the same.

## Company names

`normalizeName` and `companyIdFromUrl` move out of `pipeline/normalize/names.ts` into `names-pure.ts`, which imports nothing from Node, and `names.ts` exports them again, so no employer id and no public file changes (a test compares the built dataset's ids before and after). `companyMatch.ts` adds the Korean company forms.

```ts
export interface CompanyCandidate { id: string; name: string; otherNames?: string[]; hosts: string[] }
export type CompanyMatch = { kind: "one"; id: string } | { kind: "several"; ids: string[] } | { kind: "none" };
export function companyMatch(asked: { name: string; link?: string }, candidates: CompanyCandidate[]): CompanyMatch;
/** For a job, whose link only helps. "perhaps": only the site fits, so ask. */
export function companyInTracker(asked: { name: string; link?: string }, companies: Company[]): CompanyMatch | { kind: "perhaps"; ids: string[] };
export function cleanName(name: string): string;            // the form in which names are compared, for a caller that keeps an index
export function hostKind(host: string): "hiring" | "board" | "page" | "mailbox" | null;   // null: somebody's own site
export function ownSite(link: string): string | null;       // the host, or null for a hiring system, a job board, a page host or a free mailbox
export function mainDomain(host: string): string;           // "careers.oakline.com.tw" gives "oakline.com.tw"
```
- **`companyMatch`:** the caller turns tracker companies, built-in employers or a sender's domain into these. The main domain of a website or an official host goes before the name. A website that points elsewhere beats an equal name. It asks `ownSite` itself for the link and every host, so a hiring system is nobody's site, whoever calls.
- **`companyInTracker`:** the name is asked alone. One saved company with exactly the typed name, spaces at the ends aside, is it, whoever else is alike, unless the link is on the own site of another one with the same name but for capitals and forms: then it is `several`. Of `several` the link picks the one on whose own site it is. `one` only for the same name (capitals, spaces at the ends, commas, forms such as "Inc." and marks on Latin letters aside), or for one that is equal by `cleanName` alone when the link is on that company's own site and not on the site of another one as well. An exact name whose own site holds the link is `one`, also when a second company shares that site. Equal by `cleanName` alone is `perhaps`, and so are those on whose own site the link is when no company has the name. A link never rules a company out.
- **Add job uses `companyInTracker`:** `one` is used and named, with [No, a new company] beside it, `several` asks "Which one is it?", `perhaps` asks "Is this Fernway?" [Yes]. Beside every question stands [No, a new company]. Create waits for the answer, and the answer stays until the job is saved: when a company was made and its job was not saved, that company is the answer.
- The one list of hiring systems, job boards, page hosts and free mailboxes is the one behind `hostKind`. `ownSite` is null for each kind. A new entry joins with its kind and a row in the tests.
- A large list asks through an index: `cleanName` and `mainDomain` find a few candidates, and only those go to `companyMatch`.
- None of these throws on a company without a name or with a website that is no address.

**Add job** opens from other pages too: `useAddJob(): ((start?: { title: string; company: string; onAdded?(app: Application): void }) => void) | null` in `src/app/AddJob.tsx`. The calm list builds it without `start`, job mail adds it.

## Country of a place

```ts
export type PlaceCountry = { codes: string[] } | { either: string[] } | null;      // either: ask. It holds each country that is possible, one or more
export function placeCountry(text: string, by?: { board?: string | null; words?: Record<string, string[]> }): PlaceCountry;      // for a field with one place. codes only when every place of the text is settled
export function placesIn(text: string, by?: { board?: string | null; words?: Record<string, string[]> }): { text: string; country: PlaceCountry; differs?: true }[];      // for a text that can hold several
export function countryCode(entry: PickEntry): string | null;          // the code of a country in the person's list
export function countryName(code: string): string;                     // English
```
`board`: what a job board says of the place's country, a code or a name. It never overrules the place's own words: where they differ, the answer is `either`, with `differs`. They differ too when the text names only a part of the world that does not hold the board's country, "EMEA" with US, or rules that country out, "Remote (Non-US)". When no place of a text says otherwise, all of them take the word, unless one names the country itself: then a place that can only be there is settled too, and the others stand by their own words. Worldwide and a part of the world beside a place that takes the word stay open (null). When one does, the word goes to the place that can only be there, and a loose word stays null. Whoever takes one place of a text looks for `differs` in all of them first. `words`: the person's own words for each country. For `either` and `null` the person picks. The names it knows are English, those of large places in Korean, Japanese and Chinese (캐나다 토론토, 도쿄, 上海), and a dozen European countries in their own languages. Others come in through `words`, as import hands them over.

## Hash

`hash(text)`: the first 32 hex characters of the SHA-256, for ids. `fileHash(bytes)`: all 64, for files. Both give the same in the page and in Node, because the form filler compares files by it. An id that viewers can read and that is made from a link, a name or a text includes a secret, that of its group (made with `once`) or of its import.

## Dates, times and zones in a text

```ts
export interface When { words: string; at: number; year?: number; month?: number; day?: number; swapped?: true; weekday?: number;   // weekday 1 is Monday
  inDays?: [number, number]; whole?: ["week" | "weekend" | "month", number];               // whole: 0 this one, 1 the next, -1 the last
  part?: "morning" | "afternoon" | "evening"; time?: string; openHalf?: true; zones?: string[] }
export const ZONES: Record<string, string[]>;                                            // the only table of zone words
export function readWhen(text: string): When[];
/** The same, with the pieces each one is made of. One moment can reach over a bracket or a line, "Tuesday (45 minutes) at 2 PM":
 * whoever takes dates out of a text takes out the spans, never all of `words`. */
export function readMoments(text: string): (When & { spans: { at: number; end: number }[] })[];
```
English and Korean from the first release. `swapped`: day and month could also be the other way round. `inDays`: "tomorrow" is `[1, 1]`. `part` only without an hour. `openHalf`: "3:30" can also be 15:30. `zones`: one, or several for an ambiguous word such as CST, from `ZONES`. **A bracket** that repeats something the words before it already say, such as a second day or a second time, is a moment of its own, and nothing in it belongs to those words: "Mon 28 Dec, 10:00 KST (Sun 27 Dec, 20:00 EST)" is two moments. A bracket that only adds something belongs to them: "10 AM KST (Dec 28)" is one. The missing year, an open zone and an open order stay with the caller. Used by `compareWithFacts`, job mail and import.

## Private groups of records

```ts
export const PRIVATE_ROOT = "profile";
export interface PrivateGroup<T> { name: string; path: string; who: "editor" | "owner"; read(raw: unknown, id: string): T | null }
export type GroupState<T> = { state: "loading" | "cache" | "server" | "failed"; records: Record<string, T>; unreadable: number; error?: string };
export interface Groups {                                              // in AppServices as `groups`
  get<T>(group: PrivateGroup<T>): GroupState<T> | null;                // the first call subscribes; null: this person may not read it
  subscribe(listener: () => void): () => void;
  readAll<T>(group: PrivateGroup<T>): Promise<{ records: Record<string, T>; unreadable: number }>;   // whole, from the server
  merge(path: string, fields: Json): Promise<void>;
  once(path: string, field: string, make: () => string): Promise<string>;                            // a value that is made once, such as a secret
  lease(path: string, ttlMs: number): Promise<{ mine: boolean; until: string }>;                     // asked again, it renews
  stop(): void;
}
// context.tsx
export function useGroup<T>(group: PrivateGroup<T>): GroupState<T> | null;
export function usePointsAt(): (target: Target) => Pointed;            // draws again when a record or a group arrives
```
**A `path` with an even number of parts is one record,** such as `profile/search`. It stands in `records` under the last part of its path (`search`), and `read` gets that as `id`. Any other path is a collection.

Each group has its own subscription and its own error text. For anyone below `who` it is not subscribed, and no page shows it as empty. A failure never makes the tracker read-only. A record that cannot be read is counted, never shown half and never written over. An empty record counts as missing (a lease leaves one).

**First write of a record:** `merge` and `once` look first. Only when the record is missing, or for `once` the field, do they take a lease, for 15 seconds, so that a slow answer does not outlive it, and cut it to one second as soon as the write has landed. They never cut a longer lease of this page short. No lease is needed where the id is made from the content (`hash` of a stable key), because two windows then write the same record. **Later writes:** merge of the fields that changed. A merge cannot remove a field and joins nested objects, so what must be emptied is a text (`""`), a list or `false`.

`StoreState` gains `isOwner: boolean`. From the shared base it has `fromServer` and `fromCopy`, for every collection, and `arrived(state, name)` in `store.ts` answers one question: may the page say that there is nothing here. **It does not say that the list is whole.** The browser's own copy can be old, or a part. Whoever counts, calls a limit free, looks for a twin, or removes something because nobody uses it asks `maySayNone(state, name)`, which is false during a restore too, and says until then why with `notAllHere(state, name)`. `state.fromServer[name]` alone is not enough: it stays true while a restore still writes.

Paths: `profile/search`, `profile/search/finds/<id>`, `profile/search/refused/<year>` (new jobs list); `profile/messages/items/<id>`; `profile/career/...` (resumes); `profile/imports/list/<id>/parts/<n>`; `profile/runs/jobs/<job id>` and `profile/runs/forms/<application id>` (helper); `profile/mail/...` with a stricter rule of its own (read and write `owner`). All others lie below the rule of `profile`, which is live. Tried on a private page on 2026-12-25 with the lower roles of the db tools: a viewer and a person who may only interact read nothing below `profile`, and the latter can write nothing there; with the stricter rule an editor reads and writes nothing at `profile/mail` or below it. Not tried with a second person's account. A record somebody may not see looks exactly like one that is missing, and a list leaves it out without a word: so nobody below `who` is ever told that something is empty. `PRIVATE_ROOT` stays the one place to change.

## Optional parts of the backup

```ts
export interface BackupPart<T> {
  key: string;
  here(): Promise<T>;                                                  // the whole group, from the server
  collect(here: T): Json;                                              // what goes into the file
  describe(raw: unknown, mode: RestoreMode, here: T): string[];        // "This file has no messages. The 5 here stay."
  plan(raw: unknown, mode: RestoreMode, here: T): Press | null;
}
export function registerBackupPart<T>(part: BackupPart<T>, words: { who: Access; notInFile: string; leftAlone: string }): void;   // the words for a `here` that fails
```
The version stays 1. If `here` fails, a backup leaves the part out with a sentence, and a restore leaves the group alone with one. A file without the part loads and leaves the group alone, in Merge and in Replace. A bad entry is left out and counted, it never refuses the file. Merge: what is here wins, unless the design of the part says otherwise. Mail, `profile/runs` and imports stay out.

`planRestore` holds the Merge rules for public records: `Company.limits` (limits), sent jobs and files, and the hidden ids of the Profile's rows, which a row keeps or gets in both modes (resumes). `restoreSays(backup, current, mode): string[]` in `src/domain/backup.ts` says what it will do. The restore box and the question before Replace show one list, made of `restoreSays` and every `describe`, and no fixed sentence such as "Every current record is deleted". Owner of the box: new jobs list.

## Does anything point at this?

```ts
export type Target = { kind: "application" | "company" | "contact" | "interview" | "asset" | "fact" | "status" | "country" | "channel"; id: string };
export interface Use { what: string; id: string; path?: string; file?: string; then: "goes" | "stays" | "blocks" }     // when the target is deleted
export type PublicRecords = RecordSets & { settings: Settings | null; profile: Profile | null; canEdit: boolean };
export interface Pointed { uses: Use[]; cannotSee: string[]; notLoaded: string[] }
export function registerUses(name: string, find: (target: Target, records: PublicRecords) => Use[] | "cannot see" | "not loaded"): void;
export function pointsAt(target: Target, records: PublicRecords): Pointed;
```
It does not import the store. A registration closes over its own private group. It answers only for kinds of target it can point at: `"cannot see"` when this person may not read the group, `"not loaded"` until the group has come from the server. Asking subscribes to the group, so a second try works, and `usePointsAt` draws the page again once it has come. `notLoaded` blocks every Undo of a created record (as `no-answer`), every deletion, and in Settings the button of a status, country or channel. `cannotSee` blocks only with `mustSeeAll` (as `cannot-see`), which Undo of an import passes, so only the owner can press that one. Everyone else gets it as a sentence.

## Deleting a record

```ts
export function planDeletion(target: Target, services: AppServices): Promise<{ says: string[]; run(): Promise<PressResult> } | { refused: string }>;
```
One question and one order for jobs, companies, contacts, rounds, file records and facts, on top of `pointsAt` and `runPress`. `says` names what the record itself holds (a company's limits), what goes and what stays. `blocks` and `notLoaded` refuse, with the reason. The steps: what goes, then the record, then the stored files. Each is compared with what stood there when the question was asked. Stopped before the record: "Not deleted yet. Press Delete again." If something that goes with it was changed since, both stay: "The note was changed since. Press Delete again." There is no Undo. For a file record the applications are read fresh from the server first, because another device may just have sent it. Messages, job mail and the new jobs list only register. Resumes registers too, and adds what is said and done for `asset` and `fact`.

## Tick list

```tsx
export interface TickRow { id: string; name: string; canTick: boolean; startsTicked: boolean }          // name: what its box is called
export type Below = "never" | "as-they-start";                                                          // rows that are not on screen
export interface TickGroup<R extends TickRow = TickRow> { id: string; title?: string; rows: R[]; open: boolean; shown: number }   // shown: each group counts its own 40
export function onScreen<R extends TickRow>(groups: TickGroup<R>[]): R[];                               // the first `shown` of every open group
export function tickedOf(groups: TickGroup[], set: Record<string, boolean>, below: Below): string[];    // set: what the person did
export function TickList<R extends TickRow>({ groups, set, onSet, onShown, onOpen, below, allIn, children }: {
  groups: TickGroup<R>[]; set: Record<string, boolean>; onSet(set: Record<string, boolean>): void;
  onShown(group: string, rows: number): void; onOpen(group: string, open: boolean): void;
  below: Below; allIn?: string;                                                                         // the group that "All on screen" works on
  children(row: R): ReactNode });
```
The list keeps no state of its own. The caller holds `set`, and `open` and `shown` of each group. With `"as-they-start"` (import) a row that is not on screen counts as the person set it, else as it starts, also in a closed group, and a line says how many ticked rows are not in view. With `"never"` (new jobs list) such a row is never ticked.

The list writes the number of rows in front of `title`: "that may not suit" shows as "4 that may not suit". So a title holds no number and reads on from one, and the caller changes it when one row needs other words ("looks the same", "look the same"). Every row has a `name`, and no two rows of a list have the same id. A caller that puts rows on top of an open group raises its `shown` by their number, else the last rows slip out of sight and, with `"never"`, out of the press.

## Pages and rules for editors or for the owner

`access.ts` gives each page one of `"all" | "editor" | "owner"`. The menu, pages outside it and every section of Settings that shows private records use this check. The same file holds `DB_RULES: { path: string; read: "view" | "admin" | "owner"; write: "admin" | "owner" }[]`, and a test compares it with `capabilities.json`. Its first rule has the path `""`, read by everyone and written by editors (since `fix/viewer-read-only`): without it anybody who can open the page may write each path that no rule names. A deeper rule wins over it. `repo.readOnly` is true for a viewer too, and the repository refuses their writes, so a page that asks `repo.readOnly` needs no question about `canEdit` for its buttons. Whatever writes past the repository (a sync, a move to a new version, `writeNow`) asks for itself. Rules of the storage stand in `capabilities.json` alone, never in an optional part. A new rule goes live before the code that uses it. `isOwner()` comes from the platform's `user` part; without that part the person counts as the owner, as today for `canEdit`.

## Calling a connector

```ts
export type Connector = (server: string, tool: string, args: object, signal?: AbortSignal) =>
  Promise<{ payload: unknown } | { problem: string; waitMs?: number; says?: string }>;   // problem: the platform's own code. says: the app's own sentence, one line, for small print only
export function createConnector(mcp: McpLike): Connector;
// Capabilities gains   connector: Promise<Connector | null>            null: no way to call one from here
```
Nothing is taken from a cache. The helper's `ask` and job mail's Gmail are built on it.

## Asking the helper

```ts
// helper.ts
export const HELPER_SERVER = "host:Job_Hunt_HQ_Helper";
export const HELPER_TOOLS = ["status", "company", "posting", "still_open", "board_jobs"] as const;       // type HelperTool
export type AskProblem = "not-reachable" | "not-now" | "too-slow" | "too-many-calls" | "not-allowed" | "stopped";
export type Ask = (tool: HelperTool, args: object, signal?: AbortSignal) =>
  Promise<{ answer: { outcome: string } & Record<string, unknown> } | { problem: AskProblem; waitMs?: number; says?: string }>;
export interface HelperFound { version: string; newest?: { version: string; readAt: string }; tools: string[]; boards: Partial<Record<"ashby" | "greenhouse" | "lever", boolean>> }
// helperWatch.ts, in AppServices as `helper`
export type HelperState = { state: "no-way" } | { state: "not-asked" } | { state: "looking" } | ({ state: "there" } & HelperFound) | { state: "problem"; problem: AskProblem; says?: string };
export interface HelperWatch { get(): HelperState; subscribe(listener: () => void): () => void; look(): Promise<HelperState>; ask: Ask }
export function useHelper(): HelperState;                                                                // context.tsx
// helperWords.ts
export function whyText(why: string): string;            // why one board, post or company could not be checked
export function problemText(problem: AskProblem): string;
```
- `not-reachable`: no helper is there, or not yet. `not-now`: the tracker is out of view or the chat covers it, or the helper is just starting. `not-allowed`: the person or the app said no, or nothing that a repeated question clears. `stopped`: our own `signal`. **Only the first two are asked again without a press,** by `lookForHelper` and for half a minute at most, and `too-many-calls` once its `waitMs` is over. After `not-allowed` the page offers no way to ask until it is opened again.
- One `HelperWatch` for the app. Pages ask through `helper.ask` and `helper.look` and make no search of their own.
- Only the owner's page has a way to ask. For everyone else, and in a view without connectors, the state is `no-way`.
- `readLink` of `helper/boards.mjs` is the only way a link leaves the page, also in a text to copy. Nothing goes out as it was typed.

## Run records of recurring jobs

```ts
// src/domain/runs.ts
export interface Run { startedAt: string; finishedAt?: string; result?: string }                         // result: "done", "mail-unreadable" or "failed"
export interface RunRecord { title: string; nextBy?: string; runs: Run[]; unreadable?: true }            // newest first, 14 at most. nextBy: when the next run should be finished
export function readRun(raw: unknown, id: string): RunRecord;
// src/store/runs.ts
export const RUNS: PrivateGroup<RunRecord>;                                                              // profile/runs/jobs, for the owner
export function stopJob(repo: Pick<Repository, "writeNow">, id: string, shown: RunRecord): Promise<"gone" | "wrote-since">;
```
The recurring job writes its own record at `profile/runs/jobs/<job id>`. The page only shows it, to the owner alone, and removes it after a question. An Editor who reads the storage can see it, so it holds no sender, subject, name or number of mails. Notes about forms that were handed over lie at `profile/runs/forms/<application id>`. There is no collection `runs` and no rule for one.

## Optional parts of publishing

`node scripts/abilities.mjs <parts>` prints what the tracker declares: `capabilities.json`, which everyone publishes with, and the parts that were named. A part is a file `abilities/<part>.json` and may add only `mcp`: `{ "mcp": { "servers": [{ "server": "...", "tools": ["..."] }] } }`. Two parts may name one server, their tools are joined. Parts so far: `helper` (tracker half of the helper), `gmail` (job mail, release 3) and `gmail-drafts` (job mail, release 6). A publish without a part takes it away again, so every text that says how to publish asks for the other parts too.

## Order on the dashboard

A later part adds a line in one file, `src/features/dashboard/added.ts`, and changes nothing else on the page. It replaces its own entry with a hook:

- `START`, the lines below the facts: `fill`, `newJobs`, `mail`, `recurring` (type `StartLine`: `id`, a `text` in bold, `rest` after it, and `href` or one or two `buttons`);
- `FORGET`, the lines that come first in Easy to forget: `limits`, `messages`, `thankYou` (type `ForgetLine`: `id`, a text and its rows). The page keeps a line while one of its rows can still be undone;
- `NEW_TRACKER`, the buttons of an empty tracker: `add`, `paste`, `import` (type `LineButton`).

Small lines under a task, such as the sentences about limits beside Mark applied, go into `warn` of its row, a list. `note` holds the closing time.

- **Below the facts:** filling forms, new jobs, job mail, recurring jobs. The recurring line shows no counts of mail.
- **Easy to forget:** application limits; messages that were copied and not marked as sent, and sent ones that are not fully recorded; interviews without a thank-you; then the calm list's own six. "60 applied, day not known" stands right after "no reply". The calm list builds it, for the jobs with `appliedDayUnknown`.
- **New tracker:** Add job, Paste links to jobs, Bring in my tracker, each once its part is there.

## README

The first release that sends something new turns "AI drafting" into two lists. Each later release adds or changes only its own bullet.

- **What Claude gets,** with the fixed opening: "Claude never gets your self-identification answers or the sensitive note, and the page adds no contact details of its own." One bullet for each part, today's answer drafts and requirement extraction first.
- **What happens without a click,** with the fixed opening: "Nothing is sent without a click, except what is listed here." One bullet for each part that does so. The helper's bullet names both the question to the helper and the app's question to Anthropic.

## For tests

Shared too, and never written a second time: `tests/domain/made.ts` (shared base), `tests/app/openAt.tsx` (calm list), `tests/store/troubledDb.ts` (new jobs list), `tests/app/withHelper.tsx` (tracker half of the helper).

- **`Seed` of `openAt`** gains a field with the first plan that needs it, always under these names: `runs`, `isOwner` (true unless `canEdit` is false), `mail`, `sample`, `connector`, `profile`, `career`, `imports`, `downloads` (null when it is not given). So do its small helpers: `choose(label, option)`, `type(label, text)`, `typeInto(label, text)` (without leaving the box), `leave(label, text?)`, `upload(label, file)`, `stored(db, path)`.
- **`troubledDb`** gains `elsewhere(db, path, fields)` with the first plan that needs it: it writes as another device would, without telling the page.
- **A trial page** is `trials/<name>/main.tsx` with a `capabilities.json` beside it. `npm run trial <name>` builds it into `dist-trials/`, which git ignores. It holds made-up people only and is published by the coordinator alone, after the owner's yes.
