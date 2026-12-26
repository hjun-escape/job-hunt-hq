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
