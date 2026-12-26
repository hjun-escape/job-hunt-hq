# Viewers Cannot Change a Shared Tracker: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Somebody who can only view a shared tracker can change nothing in it, neither through the page nor around it.

**Architecture:** One rule in `capabilities.json` makes the storage refuse every write of a viewer. The page asks one question, `repo.readOnly`, which now also knows who is looking, and every control follows it.

**Tech Stack:** React 19, TypeScript, Vitest. No new package.

**Spec:** this file. It corrects the Sharing line in `docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md`.

## What was found

`capabilities.json` has rules for `contacts`, `assets`, `answers` and `profile` only. For every other path the platform's default holds: anybody signed in who can open the page may write. Tried on 2026-12-25 on a private page with made-up records: the viewer's role created a record in `applications`. With the rule below as the first in the list the same role could not create, change or delete there, could not write `settings`, and read what it had read before. An editor still wrote, and the private paths stayed private.

The page did not stop it either. `Repository.readOnly` asks only whether storage works, never whether the person may edit, and some controls ask nothing at all.

## Global Constraints

- A viewer reads exactly what they read today. The rules of the four private paths stay as they are.
- Without the platform's `user` ability the person counts as an editor, as today.
- For an editor and the owner nothing changes, not even a word.
- Buttons stay where they are and are switched off, as the page does today without storage. No redesign.
- The repository is public: made-up people and companies only. No em dash in any text.

## Review Focus

- A control added later that forgets to ask: the walk through all pages in the test must fail.
- A write that does not go through the repository, such as the move to a new version of the settings.
- Text that a viewer types into a box and that then cannot be saved.
- Something a viewer could do and should still be able to: search, filter, sort, choose columns, export, copy, open and close records.
- The owner whose storage fails sees the banner about storage, not the one for viewers.

---

### Task 1: A viewer can look and not change

**Files:** Modify `capabilities.json`, `src/store/repository.ts:41-50`, `src/store/sync.ts` (`migrateWithLease` and its caller), `src/app/Shell.tsx:33-37`, `src/features/applications/ApplicationDetail.tsx`, `src/features/ai/RequirementsPanel.tsx`, `src/features/settings/SettingsPage.tsx`, `src/features/settings/PickListEditor.tsx` and every other place the test of Step 1 finds, `README.md` ("Sharing"), `docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md` ("Sharing" in section 2, and section 9 where it says what a viewer below Editor gets). Tests: `tests/capabilities/manifest.test.ts`, `tests/store/repository.test.ts`, `tests/store/sync.test.ts`, create `tests/app/viewer.test.tsx`.

**Interfaces, produced:** `Repository.readOnly` is true without a database, after storage failed, or when the store's `canEdit` is false. Later parts ask `repo.readOnly` and nothing else before they offer a change.

- [ ] **Step 1: Write the failing tests**
  - `capabilities.json`: the first rule is `{ "path": "", "read": "view", "write": "admin" }`. The four private rules follow, and there is no other. No rule gives a write to a level below `admin`.
  - The repository of a viewer refuses every method that writes, with `RepoError` code `read_only` and the message `Only the owner and Editors of this tracker can change it.`, and the database is not touched. The test goes through all methods of `Repository.prototype` and names those that only read, so that a new method that writes is caught. For an editor whose storage failed the message stays as it is.
  - A viewer opens a tracker whose settings have an old `schemaVersion`: the page shows the moved settings, and nothing is written, not even a lease. A viewer opens a tracker without settings: defaults in memory, nothing written, no error (this holds today).
  - `tests/app/viewer.test.tsx`: the whole app with `canEdit: false`, a database with one application (job description, deadline, notes, tags, compensation), one interview with a checklist, one prep item, one company and a `sample` ability that answers. It goes through every page a viewer has, both forms of the applications page (table and board), every tab of the application, every editor, and the search. On each it lists all `input`, `select`, `textarea`, `button` and `[draggable="true"]` that are not switched off. Each must be in a list in the test of what a viewer may use, by its accessible name. A control that is not in the list fails the test and is named with its page.
  - The same walk as an editor finds the controls that change records switched on. So the walk is known to see them.
  - The test presses every control a viewer may use, drops a card on another column of the board, and sends every form with Enter. The database gets no write and no lease, and no error message appears.
  - A viewer sees one line above the page: `You can look at this tracker but not change it. Only its owner and Editors can.` An editor sees none. Without storage only the line about storage stands there, for both.
- [ ] **Step 2:** Run them. Expected: FAIL, among others on the status and tier of an application, on the general settings and the pick lists.
- [ ] **Step 3:** Implement. Start with the repository and the rule, then switch off what the walk names. Two controls that ask Claude for a text that a viewer could not store are switched off too. The line for viewers is `<div className="banner" role="note">`, with the classes that exist.
- [ ] **Step 4: Documents.** README, "Sharing": people the page is shared with can look at everything except the private pages, and change nothing; to let somebody change records, make them an Editor, who then sees the private pages too; a copy that was put online before this change keeps the old rule until it is put online again together with the new `capabilities.json`. Say plainly that until then everybody who can open it can change and delete its applications, companies, interviews, prep items and settings. The design document gets the same in its own words.
- [ ] **Step 5:** Run `tests/app`, `tests/store`, `tests/features`, `tests/capabilities`, then the whole suite in two halves, `npm run typecheck` and `npm run build`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(sharing): let viewers look at a shared tracker without changing it`.

### Task 2: A viewer reads everything, and sees why nothing can be changed

**After Task 1.** Its review found that switched-off text boxes cannot be reached with the keyboard: Tab passes over them, so whatever lies below the last visible row of the notes or the job description cannot be read that way. And an open record covers the line that explains why nothing can be changed, while its fields look usable.

**Files:** Modify `src/ui/fields.tsx` (`TextField`, `TextArea`), `src/ui/Drawer.tsx`, `src/app/Shell.tsx`, `src/styles/app.css`, `src/features/applications/KanbanBoard.tsx`, the empty texts of `ApplicationsPage.tsx`, `CompaniesPage.tsx`, `InterviewsPage.tsx`, `InterviewsTab.tsx` and `PrepPage.tsx`, the places of `src/features` that name contacts, assets or answers (`CompanyEditor.tsx`, `OverviewTab.tsx`, `AnswersTab.tsx`, `InterviewEditor.tsx`), `README.md`, `tests/app/viewer.test.tsx`, `tests/store/repository.test.ts`, the test of the fields.

**Interfaces:** the props stay as they are. `disabled` on `TextField`, `UrlField` and `TextArea` now means: the box can be reached, scrolled and copied from, and takes no change. All other fields stay switched off, because they show their whole value.

- [ ] **Step 1: Failing tests**
  - `TextField`, `UrlField` and `TextArea` with `disabled`: the box has `readOnly` and not `disabled`, Tab reaches it, and a change event, Enter and leaving it call neither `onCommit` nor leave a draft behind.
  - The walk through the app counts such a box as off, and expects no `textarea` of a viewer to be `disabled`. A box that is neither fails it, as today.
  - A viewer opens an application, a company, an interview and a prep item by its address: inside the drawer stands `You can look at this tracker but not change it. Only its owner and Editors can.` An editor whose storage failed reads the line about storage there. An editor with working storage reads neither, and the drawer is as it was.
  - An empty column of the board says "Drop here" to an editor and nothing to a viewer. No empty text asks a viewer to add something. A viewer reads nothing about records that are hidden from them as if there were none: no "No contacts at this company yet", no "None yet" for a resume that the application has, no link to a page they cannot open. Where a hidden record is named by an application or a round, the place says `Hidden from you`. Without one it stays as it is.
  - The test that presses every control also presses `[role="button"]`, `[contenteditable]`, `a[href]`, `tr[tabindex]` and `article[tabindex]`, without a list of names: nothing is written.
  - The own fields of a new `Repository` are exactly the known ones, so that a method written as a field is caught as well.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** One small component says why nothing can be changed. It reads the state, and `Shell` and `Drawer` both show it. Boxes that take no change get a muted look with the colours that exist: `input`, `select` and `textarea` when `:disabled`, and `input` and `textarea` with `[readonly]`, in one rule. The text keeps the contrast of normal text, because it is there to be read.
- [ ] **Step 4: README.** The part about a copy that is already online says in steps what to do: get the new version, run `npm run build`, ask Claude to put it online under the same link as before (a new link would be a second, empty tracker, and the old one would stay open to changes), with what stands in `capabilities.json`. Until that is done, sharing can be turned off. "It is the one with the path" becomes "The rule is the one with the path".
- [ ] **Step 5:** `tests/app`, `tests/ui`, `tests/store`, `tests/features`, then the whole suite in two halves, `npm run typecheck`, `npm run build`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(sharing): let viewers read long texts with the keyboard, and say why nothing can be changed`.

### Task 3: What the review of Task 2 found

**After Task 2.** Nothing here lets a viewer write. It is about what they read, what the owner can check, and about tests that would not notice a new mistake.

**Files:** Modify `tests/app/viewer.test.tsx`, `src/app/Shell.tsx`, `src/features/search/SearchPage.tsx`, `src/features/settings/BackupSection.tsx`, `src/features/applications/ActivityTab.tsx`, `src/features/interviews/ChecklistEditor.tsx`, `src/features/companies/CompanyEditor.tsx`, `src/styles/app.css`, `src/capabilities/resolve.ts`, `src/capabilities/fakeDb.ts`, `README.md`, `tests/styles/boxesThatTakeNoChange.test.ts`, and the tests of these files.

- [ ] **Step 1: Failing tests**
  - **The walk finds everything that can be pressed.** In place of the list of selectors it takes each element whose React props (`__reactProps$...`) have `onClick`, `onDoubleClick`, `onMouseDown`, `onPointerDown` or `onKeyDown`, and links and `[contenteditable]` as today. Buttons, fields and forms have their own test. It also fires `mouseDown`, `pointerDown` and `doubleClick`. To be tried by hand, one at a time, and named in the report: a `span` with `onClick` that writes, a `li` with `tabIndex`, a heading with `onDoubleClick`, a board card with `onMouseDown`. The test fails for each and names it. It also fails when React's own name for the props is no longer found, so that it can never pass because it saw nothing.
  - **Hidden pages.** A viewer who opens `#/contacts`, `#/contacts/ct_1`, `#/assets/as_1`, `#/answers/an_1` or `#/profile` reads the heading `This page is hidden from you` and the text `Only the owner and Editors of this tracker can open it.`, with the link to the dashboard. It says the same for a record that does not exist. An address that is no page keeps `Nothing at ...`, for everybody.
  - **Search.** Without a match a viewer reads `No matches for “noor” in companies and applications.` An editor reads what they read today.
  - **Export.** A viewer is offered no contacts, assets or answers for the CSV file.
  - **Typed text stays in reach.** The boxes for a new note, a checklist item, and the label and address of a source: when the storage fails while text stands in one, it is read-only and not switched off, so Tab reaches it and the text can be copied. An empty one is switched off, as today. Look for other raw boxes in `src/features` that hold typed free text and treat them alike.
  - **Looks.** A chip that is switched off keeps its full colour (`opacity: 1`), because it can be the only thing that says who interviews. The frame of a tag field that takes no change is muted as a whole, not only the box inside it. The rule for muted boxes keeps `-webkit-text-fill-color: currentcolor`, with the reason: Safari pales such a box with it.
  - **The preview tells the truth.** `dev.html?viewer` applies the rules of `capabilities.json` itself, not a second list: contacts, assets, answers and the profile are not handed out, and a write is refused with the error that `db.d.ts` names. Without `?viewer` nothing changes. Take the first rule out of the file: the preview lets the write through, so an owner sees a missing rule there.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** The rules are judged in the fake database, in a small function of its own that takes the rules and a path: the deepest rule that fits decides.
- [ ] **Step 4: README.** The sentence about turning sharing off stands before the three steps. Step 2 says to stop `npm run dev` first. A fourth step: ask Claude Code to read back the rules of the tracker that is online, and check that the one with the path `""` says `"write": "admin"`. The page cannot show this: its buttons are off for a viewer with and without the rule.
- [ ] **Step 5:** `tests/app`, `tests/features`, `tests/styles`, `tests/capabilities`, then the whole suite in two halves, `npm run typecheck`, `npm run build`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(sharing): tell a viewer what is hidden, and let the preview apply the real rules`.

### Task 4: A backup says truly what is not in it

**After the check of the whole branch.** Two points came out of its corrections. A restore still writes the records of a list that the file says it leaves out. And the page can save such a file itself: `buildBackup` names all four parts as soon as `canEdit` is false, but it copies what the store holds. Somebody whose rights could not be read for a moment, and a viewer of a copy without the rules, hold real contacts and a real profile, and a restore would drop them.

**Files:** Modify `src/domain/backup.ts`, `src/features/settings/BackupSection.tsx`, the lines on backups in `docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md`, and `tests/domain/backup.test.ts`, `tests/features/settings.test.tsx`.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| `buildBackup` with `canEdit: false`, hidden lists empty, profile blank | `leftOut` is `["contacts", "assets", "answers", "profile"]`, as today |
| the same with one contact and a profile with a name | `leftOut` is `["assets", "answers"]`; the contact and the profile stand in the file, and a restore into an empty tracker brings both back |
| the same with all four filled | no `leftOut`, and the usual file name |
| `canEdit` true or missing | no `leftOut`, also with empty lists |
| a file that names `contacts` in `leftOut` and holds contacts anyway, merge and replace | no step writes, changes or deletes a contact; the same for each hidden list and the profile |
| the restore box, file without all four parts | "This file was saved by a viewer. Contacts, assets, answers and the profile are not in it, so a restore leaves yours as they are.", as today |
| the restore box, file without some of them | names only those: "Assets and answers are not in this file, so a restore leaves yours as they are."; for the profile alone "The profile is not in this file, so a restore leaves yours as it is." |
| the counts in the restore box and the question before Replace | count nothing of a list that is left out |
| Replace with a file that leaves a part out, while the tracker has a contact with a relationship, an asset and an answer with a kind that the file's pick lists do not know | the entries of both pick lists are kept, as in Merge, so no kept record names an entry that is gone |
| unknown names, numbers or `null` inside `leftOut` | change nothing, in either mode |

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.** One function in `backup.ts` says which of the four parts a file really leaves out, and the plan of a restore, the box, the question and the file name all ask it. A profile is blank when it equals `defaultProfile` but for its times.
- [ ] **Step 4:** `tests/domain`, `tests/features/settings.test.tsx`, `tests/app/viewer.test.tsx`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(backup): say truly what a file leaves out, and leave that alone in a restore`.

### Task 5: The words around a backup are true

**After Task 4, the last one.** Task 4 made the file true. Three sentences beside it are not true in every case.

**Files:** Modify `src/domain/backup.ts`, `src/features/settings/BackupSection.tsx`, the lines on backups in `docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md`, and `tests/domain/backup.test.ts`, `tests/features/settings.test.tsx`.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| the line under the export buttons, `canEdit: false`, all four parts missing | "An export holds the records you can see and the settings. Contacts, assets, answers and the profile are hidden from you.", as today |
| the same, while the page holds a contact and a profile with a name | "An export holds the records you can see and the settings. Assets and answers are hidden from you." |
| the same, for the profile alone; with nothing missing | "The profile is hidden from you."; "The backup holds every record, your settings and profile. Uploaded files are not included; their ids are." |
| "Collection to export", `canEdit: false` | offers a hidden list as soon as the page holds a record of it |
| the restore box, all four parts left out | "Contacts, assets, answers and the profile are not in this file, so a restore leaves yours as they are." No word about who saved it: an owner with a new tracker gets such a file too |
| the restore box, a file that leaves out at least one list | "Replace also deletes current records of the other lists that the file does not contain." |
| the restore box, a full file, or one without the profile only | the paragraph as today; and no empty paragraph for a full file |
| the question before Replace, a file without contacts | names "application, company, asset, answer, interview and prep item" |
| Replace with a partial file, one pick-list entry with another label in the tracker | the label and the order of the file, as in Merge |

- [ ] **Step 2:** FAIL, but for the last two rows, which hold what is there: break the line once and see them fail.
- [ ] **Step 3: Implement.** One function says which parts are missing in a state, and `buildBackup`, the line and the list of collections ask it.
- [ ] **Step 4:** `tests/domain/backup.test.ts`, `tests/features/settings.test.tsx`, `tests/app/viewer.test.tsx`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(backup): say what an export and a restore really hold and leave`.

### Task 6: What Replace deletes cannot be misread

**After Task 5, the last one.** The review of Task 5 read "Replace also deletes current records of the other lists that the file does not contain" as its opposite: that the lists missing in the file are the ones emptied. Three wordings, no change in what is written, kept or deleted.

**Files:** Modify `src/features/settings/BackupSection.tsx`, the lines on backups in `docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md` if they quote a changed sentence, and `tests/features/settings.test.tsx`.

- [ ] **Step 1: Failing tests**

| What | Expected |
|---|---|
| the restore box, a file that leaves out at least one list | "In the other lists, Replace also deletes current records that the file does not contain." in the place of today's sentence |
| the same file: the second choice, and the title of the question | "Replace the lists in this file" and "Replace the lists in this file?" |
| a full file, or one without the profile only | "Replace also deletes current records the file does not contain.", "Replace everything" and "Replace everything?", as today |
| the line under the export buttons, something missing, but not the profile | "An export holds the records you can see, the settings and the profile. Assets and answers are hidden from you." |
| the same, with the profile missing | "An export holds the records you can see and the settings. ...", as today |
| the CSV after the chosen list is gone | its content holds the title of an application that stands in the tracker, not only its name says so |

- [ ] **Step 2:** FAIL, but for the last row, which holds what is there: take the rows of the file from the list that is gone once and see it fail.
- [ ] **Step 3: Implement.** Rename the test block "a backup saved by a viewer" to "for somebody who does not get everything".
- [ ] **Step 4:** `tests/domain/backup.test.ts`, `tests/features/settings.test.tsx`, `tests/app/viewer.test.tsx`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(backup): say what Replace deletes so that it cannot be misread`.

### Task 6b: The Replace sentence names the lists

**After Task 6.** Its first row was wrong: beside a choice called "Replace the lists in this file", "in the other lists" reads as the lists that are NOT in the file. This task takes the place of that row. No word may point at a group of lists by "other", "these" or "that": the sentence names them, as the question before Replace does.

**Files:** Modify `src/features/settings/BackupSection.tsx`, the line on Restore in `docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md`, and `tests/features/settings.test.tsx`.

- [ ] **Step 1: Failing tests**

| A file that leaves out | Expected in the restore box |
|---|---|
| assets and answers | "Replace also deletes current applications, companies, contacts, interviews and prep items that the file does not contain." |
| contacts | "Replace also deletes current applications, companies, assets, answers, interviews and prep items that the file does not contain." |
| contacts, assets, answers and the profile | "Replace also deletes current applications, companies, interviews and prep items that the file does not contain." |
| nothing, the profile only, or only names that the app does not know (`leftOut: ["letters"]`) | "Replace also deletes current records the file does not contain." and the choice "Replace everything", as today |

- [ ] **Step 2:** FAIL for the first three rows. The last holds what is there: read the raw `leftOut` in `sparesAList` once and see it fail.
- [ ] **Step 3: Implement.** The names come from the same list of lists as the question. Everything else in the box, both choices and the question stay word for word. The design document says that the box names the lists.
- [ ] **Step 4:** `tests/domain/backup.test.ts`, `tests/features/settings.test.tsx`, `tests/app/viewer.test.tsx`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(backup): name the lists that Replace deletes from`.
