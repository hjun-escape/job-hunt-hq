# Job Hunt HQ — Design Spec

Date: 2026-09-11
Status: Approved design, pending user review of this document

## 1. Purpose

A private, single-user job-search tracker for a multi-market search (Canada, US, Korea) across many companies, roles, and channels. It replaces a flat 2023 Notion table with linked records so every reusable thing (resume version, referrer, answer, story, reference) is stored once and attached to many applications. Beyond tracking, it helps the user *get* the job: surfacing what is due, what is overdue, which channels and resume versions convert, and drafting tailored answers with Claude from the user's own answer bank.

Qualities required by the user: editable, useful, configurable, reusable, service grade.

## 2. Platform and architecture

- **Delivery:** one private hosted page published as a multi-file claude.ai Artifact. The page is organization-internal because it declares `db` and `assets`; it cannot be shared publicly.
- **Runtime capabilities declared:** `db` (document store), `assets` (PDF uploads), `downloads` (exports), `sample` (in-app Claude drafting), `user` (whether the viewer can edit). The exact declaration lives in `capabilities.json`. Each is obtained with `await claude.use(name)` and may resolve `null`; the page renders without it and lights the feature up when it resolves.
- **Stack:** React 18 + TypeScript, bundled by esbuild into `dist/app.js` and `dist/app.css` with no CDN dependency. Luxon for timezone math. Vitest for unit tests. Hash-based routing (`#/applications/<id>`) so deep links work with no server.
- **Published files:** `dist/index.html` is an HTML *fragment* (title, stylesheet link, root div, script tag — no doctype/html/head/body, per the Artifact tool contract). Supporting files are published as `app.js` and `app.css` referenced by relative path.
- **Theme:** light and dark palettes defined as CSS tokens on `:root`, overridden under `prefers-color-scheme: dark` guarded by `:root:not([data-theme="light"])` and again under `:root[data-theme="dark"]`. Body background is an explicit token.
- **State:** the page subscribes to each collection with `onSnapshot` (10 subscriptions, under the 64 cap) and keeps them in an in-memory store exposed through React context. All writes go through a repository layer that validates the document, stamps `updatedAt`, and appends activity where relevant.
- **Sharing, changing:** only Editors and the owner (`admin`) can write. The first `db` rule in `capabilities.json` is for the root, `{ "path": "", "read": "view", "write": "admin" }`: everyone who can open the page reads, and the server refuses every other write, also one that does not come from the page. Without a rule for the root the platform's default holds, which lets everyone write who can open the page. The rules belong to a published version, so a copy published without this one stays open to changes and deletions in `applications`, `companies`, `interviews`, `prep` and `settings` until it is published again with the new `capabilities.json`. The page asks one question before it offers a change, `Repository.readOnly`: true without storage, after storage failed, or when `user.canEdit()` is false. Controls that change something stay in place and are switched off. A text box that shows what is stored is read-only instead, because its text may be longer than the box and Tab passes over a box that is switched off. So is a box for something new while text stands in it, as when storage fails in the middle of the typing. There is no level that changes records without seeing the private pages.
- **Sharing, private pages (v0.3.4):** `db` access rules make `contacts`, `assets`, `answers` and `profile` readable and writable only by Editors and the owner (`admin`). Anyone below Editor gets those paths as if they were empty; the server enforces it, so the page cannot leak them. The page does not tell such a viewer that there are none: it says that contacts are hidden, "Hidden from you" where an application or a round holds the id of a hidden record, and how many attached answers are hidden. The Contacts, Assets, Answers and Profile tabs are hidden from such viewers and their routes say "This page is hidden from you", whether or not there is such a record. `dev.html?viewer` previews all this with the rules in `capabilities.json` themselves. Rules work per path, not per field, so free text elsewhere (application notes and next actions; interview notes, meeting links and interviewer names) stays visible to everyone the artifact is shared with. Showing a list of a hidden collection without its contents would need the record split into a visible part and a hidden part (for assets: name, kind and version visible; the file id hidden).
- **Concurrency:** a change reads the stored record first and is refused (`changed_elsewhere`) when it would replace something that the person has not been shown. Between that reading and the save the last writer wins. Schema migrations run once, guarded by an `acquire` lease on `settings/main`.
- **Capacity:** the store allows 5,000 documents and 256 KiB per document. Activity history is embedded inside each application (capped at 200 entries, of which the oldest that are no change of stage go first) so record counts stay far below the cap.

## 3. Data model

All collections are top-level so filters scan one collection. IDs are client-generated: a type prefix plus base36 timestamp plus 6 random chars (`app_l8x2k1_a9f3q2`). Every collection record carries `id`, `createdAt`, `updatedAt` (ISO UTC). The two singleton documents at fixed paths (`settings/main`, `profile/main`) carry only `updatedAt`: their path is their identity and nothing depends on when they were first created.

### 3.1 `settings/main` (single document)
- `schemaVersion: number`
- `homeTz: string` (IANA, default: browser timezone at first run)
- `displayCurrency: "CAD" | "USD" | "KRW" | string` (default `CAD`)
- `fxRates: Record<string, number>` — user-entered rate from currency to `displayCurrency` (e.g. `{USD: 1.36, KRW: 0.00099}`)
- `priorityWeights: {desire: number, fit: number, likelihood: number}` (default 0.4 / 0.35 / 0.25)
- `followUpCadenceDays: number` (default 7) — days after last contact before a contact is flagged
- `pickLists`: editable option lists, each entry `{id, label, color?, archived?}` plus type-specific fields:
  - `statuses` — adds `group: "open" | "won" | "lost"` and `stageRank: number` (funnel order). Defaults, in rank order: Saved, Preparing, Applied, Screening, Online assessment, Interviewing, Final round, Offer, Negotiating (all `open`); Accepted (`won`); Rejected, Withdrawn, Ghosted (`lost`). Won statuses carry the highest `stageRank` (one above Negotiating); the default lost statuses have `stageRank` 0. One that becomes lost later keeps its rank, and no lost status advances the funnel.
  - `channels` — Company site, LinkedIn, Referral, Recruiter inbound, Indeed, Glassdoor, Wanted, 사람인, JobKorea, 프로그래머스, 링커리어, Career fair, Cold outreach, Other
  - `countries` — CA, US, KR (extensible)
  - `workModes` — Remote, Hybrid, Onsite
  - `employmentTypes` — Full-time, Contract, Internship, New grad, Part-time
  - `hiringTracks` — 공채 (mass hiring), 수시 (rolling), Not applicable
  - `levels` — Intern, New grad, Junior, Mid, Senior, Staff, Lead, Manager
  - `roleFamilies` — Software Engineer, Backend, Frontend, Full-stack, Mobile, Data Engineer, ML Engineer, Product Manager, Other
  - `roundTypes` — Recruiter screen, Hiring manager screen, Online assessment, Coding interview, System design, Behavioral, Take-home, Onsite loop, 인적성검사, 임원면접, Final, Other
  - `contactRelationships` — Recruiter, Referrer, Hiring manager, Interviewer, Reference, Peer, Other
  - `assetKinds` — Resume, CV, Cover letter, Portfolio, Transcript, Certificate, Other
  - `answerKinds` — Answer, STAR story, Email template
  - `answerThemes` — Tell me about yourself, Why this company, Why this role, Strengths, Weaknesses, Conflict, Leadership, Failure, Salary expectations, Visa/authorization, Referral request, Reference request, Follow-up, Thank-you, 지원동기, 성장과정, 입사 후 포부
  - `prepKinds` — Coding, System design, Behavioral, Domain knowledge
  - `closedReasons` — No response, Rejected after screen, Rejected after OA, Rejected after interview, Position closed, Declined offer, Visa/sponsorship, Compensation, Location, Other
- Pick-list entries are referenced by `id` from records; renaming a label never breaks data. Entries can be archived (hidden from new selections, still rendered on old records) but not deleted while referenced.

### 3.2 `applications/{id}` — the hub
- `companyId: string`, `title: string`, `reqId?: string`, `url?: string`, `team?: string`
- `countryId`, `city?: string`, `workModeId?`, `employmentTypeId?`, `hiringTrackId?`, `levelId?`, `roleFamilyId?`
- `channelId`, `sourceNote?: string`
- `deadline?: {at: string (ISO UTC), tz: string, dateOnly: boolean}` — date-only deadlines are stored as 23:59:59 in `tz`
- `appliedAt?: string` (ISO date), `appliedDayUnknown?: boolean` (applied to, but nobody knows when)
- `statusId: string`, `closedReasonId?: string`, `closedAt?: string`
- `tier: "A" | "B" | "C" | null`, `desire: 1..5 | null`, `fit: 1..5 | null`, `likelihood: 1..5 | null`
- `comp?: {min?: number, max?: number, currency: string, period: "year" | "month" | "hour", note?: string}`
- `needsSponsorship: boolean | null`, `sponsorshipOffered: boolean | null`
- `resumeAssetId?`, `coverLetterAssetId?`, `referrerContactId?`, `recruiterContactId?`
- `answerIds: string[]` — answers used in this application
- `nextAction?: string`, `nextActionDue?: string` (ISO date), `nextActionWaiting?: boolean` (the next step is somebody else's)
- `jobDescription?: string` — pasted JD, used by AI drafting
- `tags: string[]`, `notes: string` (markdown)
- `activity: Array<{at: string, type: "status" | "note" | "interview" | "contact" | "file", from?: string, to?: string, text?: string}>` — appended on status change and by explicit "log" actions; capped at 200, the oldest that are no change of stage go first
- `maxStageRank: number`: highest `stageRank` ever reached, maintained on status change; a lost stage counts as 0. The funnel reads `highestRank`, which takes it into account ("Day of applying" in `2026-12-25-shared-parts.md`)

### 3.3 `companies/{id}`
- `name`, `website?`, `industry?`, `size?`, `hq?`, `cities: string[]`, `techStack: string[]`
- `sponsorship: Record<countryId, {policy: "yes" | "no" | "unknown", note?: string}>`, with a `note?: string` beside the countries for a text that an import wrote in place of all of them
- `interviewProcess: string` (markdown), `sources: Array<{label, url}>`, `notes: string`

### 3.4 `contacts/{id}`
- `name`, `companyId?`, `title?`, `relationshipId`, `email?`, `phone?`, `linkedin?`
- `lastContactedAt?: string`, `followUpEveryDays?: number` (overrides global cadence)
- `referral?: {status: "not_asked" | "asked" | "agreed" | "submitted" | "declined", askedAt?, submittedAt?, note?}`
- `reference?: {consentAt?: string, usedInApplicationIds: string[], lastNotifiedAt?: string, note?: string}`
- `notes: string`

### 3.5 `assets/{id}` — document records (the file itself lives in the `assets` capability)
- `kindId`, `name`, `version: string`, `targetCountryIds: string[]`, `targetRoleFamilyIds: string[]`
- `file?: {assetId: string, fileName: string, sizeBytes: number, contentType: string, uploadedAt: string}` — `assetId` is the durable pointer; display URL is `/_blob/<assetId>`
- `changelog: string` (markdown), `notes: string`

### 3.6 `answers/{id}`
- `kindId`, `title`, `question?: string`, `body: string` (markdown), `themeIds: string[]`, `language: "en" | "ko" | "other"`, `tags: string[]`
- Usage count is derived at render time from `applications.answerIds`; not stored.

### 3.7 `interviews/{id}`
- `applicationId`, `roundTypeId`, `scheduledAt?: {at: string (ISO UTC), tz: string}`, `durationMin?: number`
- `format: "video" | "phone" | "onsite" | "take_home" | "other"`, `location?: string`, `meetingUrl?: string`
- `interviewerContactIds: string[]`, `interviewerNames?: string`
- `prepChecklist: Array<{id, text, done: boolean}>`
- `questionsAsked: string`, `selfRating: 1..5 | null`, `outcome: "pending" | "passed" | "failed" | "cancelled"`
- `thankYouSentAt?: string`, `notes: string`

### 3.8 `prep/{id}`
- `kindId`, `title`, `sourceUrl?`, `patterns: string[]`, `difficulty: "easy" | "medium" | "hard" | null`, `companyTags: string[]`
- `lastAttemptedAt?: string`, `attempts: number`, `confidence: 1..5 | null`, `notes: string` (markdown, solution notes)

### 3.9 `profile/main` (single document)
- `name`, `email`, `phones: Array<{label, value}>`, `addresses: Array<{countryId, lines: string}>`
- `links: Array<{label, url}>` (GitHub, LinkedIn, portfolio)
- `education: Array<{school, degree, field, start, end, gpa?, notes?}>`
- `employment: Array<{company, title, start, end?, location?, summary}>`
- `salaryExpectations: Record<countryId, {min?, max?, currency, note?}>`; beside the countries a `note?: string`, as for `workAuth`, for a text that stood in place of all of them
- `noticePeriod?: string`, `earliestStart?: string`
- `workAuth: Record<countryId, {status: string, permitType?: string, expiresAt?: string, needsSponsorship: boolean | null, formSentence: string, notes?: string}>`
- `sensitiveNote: string` — where passport / SIN / SSN / 주민번호 live. The numbers themselves are never stored.

## 4. Domain rules (pure functions, unit-tested)

- **Priority score:** `score = 100 × (w.desire×desire + w.fit×fit + w.likelihood×likelihood) / (5 × (w.desire + w.fit + w.likelihood))`, rounded to an integer; `null` when any input is null. Tier stays manual; the app shows a suggested tier (A ≥ 75, B ≥ 50, else C).
- **Status change:** append an activity entry, set `closedAt` when moving into a `won`/`lost` status and clear it when moving back to `open`, and set `maxStageRank = max(maxStageRank, newStatus.stageRank)`, where a lost stage counts as 0.
- **Funnel:** for a set of applications, count how many reached each open stage using `highestRank ≥ stageRank` (`highestRank` in `stage.ts`); conversion between consecutive stages is `reached[n+1] / reached[n]`. Grouped by channel and by resume version. Never counts lost statuses as stages.
- **Due this week:** items whose date falls in `[startOfToday, startOfToday + 7 days)` in `homeTz`: deadlines and `nextActionDue` of open applications, and pending interviews' `scheduledAt` (interviews whose application was deleted are ignored). Items are merged into one list sorted by time.
- **Overdue:** open applications with `nextActionDue < today` (home tz), and open applications whose deadline has passed and that count as not applied to (`progressOf`).
- **Follow-up flags:** contacts linked as referrer or recruiter to an open application whose `lastContactedAt` is older than their cadence (the contact's own `followUpEveryDays`, else the settings default) or who have never been contacted.
- **Timezones:** all instants stored as ISO UTC with the source IANA zone. Display in `homeTz`; when the source zone differs, show the source time beside it. Date-only deadlines never shift dates when rendered.
- **Money:** `normalized = amount × fxRates[currency]` when `currency ≠ displayCurrency` and a rate exists; otherwise the normalized column shows a dash and a "set rate in Settings" hint.
- **CSV:** top-level scalar fields as columns; arrays joined with `"; "`; nested objects serialized as JSON; RFC 4180 quoting; UTF-8 with BOM so Excel opens Korean text correctly. Text cells that start with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` so spreadsheets never evaluate them (numbers are never prefixed; the apostrophe is visible on import and is the accepted cost).
- **Backup validation:** a backup is accepted when `schemaVersion ≤ current`, `settings` carries well-typed scalars (`homeTz`, `displayCurrency`, `followUpCadenceDays`, finite `fxRates`, `priorityWeights`, a numeric `schemaVersion` when present), `settings.pickLists` carries every list as an array of `{id, label}` entries, `profile` carries its list and map fields, and every collection is an array of objects whose string `id` fits the store's path grammar (letters, digits, `_ - . ~ : @ +`; never `.`, `..` or `/`); otherwise a list of human-readable problems is returned and nothing is written. A record may name a pick-list entry that is gone: a tracker can hold such records and takes its own file back. Restore still normalizes settings, profile and every document through their defaults and factories so absent optional fields get defaults.

## 5. Screens

Navigation: left rail (collapses to a bottom bar under 720 px) with Dashboard, Applications, Companies, Contacts, Interviews, Assets, Answers, Prep, Profile, Settings. Global search box matches company, title, contact name, answer title.

- **Dashboard:** "Due this week" list; "Overdue" list; pipeline count per open status; funnel chart (reached-stage bars) with a toggle for grouping by channel or by resume version; upcoming interviews in home tz; follow-up flags.
- **Applications:** table view with column chooser, sort, and filters (country, status, tier, channel, sponsorship, tag, text). Kanban view grouped by status with drag-to-move (moving triggers the status-change rule); applications whose status is gone share one last column. Quick-add form: URL, title, company (creates the company if new), country; files under Saved. Detail panel with tabs: Overview (all fields), Interviews (rounds for this application, add round), Answers (attach from bank, draft with AI), Activity (log plus manual note), Notes.
- **Companies:** list with search; detail editor including sponsorship-per-country matrix and interview-process notes; shows linked applications and contacts.
- **Contacts:** list with relationship filter and follow-up flags; detail editor; reference section appears when relationship is Reference.
- **Assets:** list grouped by kind; detail editor with PDF upload (drag-drop or picker), a "Download file" button that fetches the stored file in-frame and offers it through the downloads capability (the `/_blob/` path resolves only inside the artifact frame, so it is never opened in a new tab; the button is replaced by a note when downloads are unavailable), "Remove file" with confirmation; shows which applications use the asset and its screen-rate from the funnel.
- **Answers:** search by text and theme; detail editor with markdown preview and a Copy button; shows usage count and applications; "Tailor with AI" action.
- **Interviews:** calendar-style week list in home tz plus table; detail editor with prep checklist and post-interview fields.
- **Prep:** table with kind and pattern filters, confidence and last-attempted; detail editor.
- **Profile:** form-fill sheet with per-section copy buttons; work authorization per country with the paste-ready sentence.
- **Settings:** timezone, display currency, FX rates, weights, cadence; pick-list editor (add, rename, recolor, reorder, archive); Backup (download JSON), Restore (merge or replace, with typed confirmation for replace), CSV export per collection; storage meter for files.

Every editor autosaves on blur with a visible "Saved" / "Saving…" / "Failed, retry" indicator. Destructive actions (delete record, remove file, replace-all restore) require confirmation.

## 6. AI draft assist (`sample`)

Available only when `claude.use("sample")` resolves; otherwise the buttons are hidden. Every call happens on an explicit click; the first call triggers the platform's consent prompt; the viewer pays.

Two actions, one mechanism:
1. **Draft answer** (Application → Answers tab, and Answer editor "Tailor"): the page assembles the prompt from the target question, the application's `jobDescription`, the company name and role, the answers/stories the user ticks from the bank, an optional profile summary (employment summaries and links only, never contact details or sensitive notes), the output language (en/ko), and a target length. Output streams into an editable textarea via `onText`. Buttons: "Save as new answer", "Attach to application", "Discard". The Draft button is disabled, with a status line, when the assembled prompt would exceed `sample.limits().maxPromptBytes`; drafting again over text the user edited (including partial text kept after Stop or a failure) asks first; closing the drawer or leaving through a link while Claude is still writing asks before discarding the draft. A question or a draft that is neither saved nor discarded stays with its application or answer and is there again when the drawer is reopened. It is kept in memory only, so reloading the page clears it.
2. **Extract requirements** (Application → Overview): sends the `jobDescription` and asks for a JSON list of must-have and nice-to-have requirements via `sample.json`; the result is shown as a checklist the user can copy into notes or the interview prep checklist.

Error handling: `not_granted`/`sampling_disabled`/`not_declared`/`capability_disabled`/`capability_removed`/`queue_overflow` hide the feature for the rest of the page load (a page-wide flag, not per panel); `rate_limited` shows a toast and disables the button for 30 s; `refused`/`empty_completion` show a message; on any failure partial text already streamed is kept in the textarea. A `signal` lets the user cancel.

## 7. Files (`assets`)

- Accepted: PDF only for documents (the platform does not accept Word files); the UI says "export to PDF first" when a `.docx` is dropped. Images allowed for portfolio previews.
- Upload flow: pick file → `assets.upload(blob)` → write `file` block onto the asset record immediately. Show size and a storage meter from `assets.list().usage` in Settings.
- Errors map to messages: `too_large` (20 MiB), `unsupported_type`, `quota_or_state`, `rate_limited`; `store_unavailable` retries once.
- Delete: only via "Remove file" on the record; the record's `file` block is cleared in the same action, then `assets.delete(id)` is called.
- A pointer whose file returns 404 renders as "file missing".

## 8. Export and import (`downloads`)

- **Backup JSON:** `{app: "job-hunt-hq", schemaVersion, exportedAt, settings, profile, applications[], companies[], contacts[], assets[], answers[], interviews[], prep[]}`. Uploaded files are not included; their ids are. The file of somebody who may not edit names in `leftOut` which of `contacts`, `assets`, `answers` and `profile` are not in it, beside the empty lists and the blank profile (one that equals `defaultProfile` but for `updatedAt`), and is then named `job-hunt-hq-partial-backup-<day>.json`. For a viewer that is all four. Whoever holds one of them all the same, because their rights could not be read or the tracker has no rules, has it in the file, and it is not named. With all four there, the file is a backup like any other. The line under the export buttons goes by the same: it names the parts that are missing as hidden, says that an export holds the profile where that is not one of them, and with none missing it says what it says to an Editor.
- **CSV:** one file per collection, from the same flattening rules as the domain CSV function. Somebody who may not edit is offered each of `contacts`, `assets` and `answers` only while the page holds a record of it.
- **Restore:** file picker → validate (section 4) → choose Merge (upsert by id) or Replace (delete all then write). Settings always come from the file, and so does the profile unless `leftOut` names it. What `leftOut` names stays as it is in both modes: nothing of it is written, even where the file holds something, and nothing is deleted. The restore box says which parts these are, but not who saved the file, because an owner with a new tracker whose rights could not be read gets such a file too. It does not count them. With a file that leaves out a list, the second choice and the question that follows it are called "Replace the lists in this file" and not "Replace everything", and both the box and the question name the lists that Replace deletes from. Anything else in `leftOut` changes nothing. In Merge, pick-list entries added since the backup are kept (union by id, the file's entries first). So they are in Replace with a file that leaves something out, because a record that stays may name one; the label and the order of the file's own entries count there too. Writes proceed sequentially with a progress bar; `resource_exhausted` backs off and continues; `quota_exceeded`, and any other error storage refuses to retry, stops and reports how many documents were written (with the reason).
- A blank tracker for another person is the app itself with an empty store; a "Reset to defaults" action in Settings rewrites `settings/main` from defaults; entries that records use stay.

## 9. Degraded modes and errors

- `db` null: banner "Storage unavailable in this view", all editors read-only, dashboard renders from empty data.
- `assets` null: upload and remove hidden; a recorded file can still be downloaded (that goes through `downloads`, not `assets`).
- `downloads` null: export buttons hidden; the asset editor shows "Saving files is not available in this view." in place of the Download file button.
- `sample` null: AI buttons hidden.
- Viewer below Editor (`user.canEdit()` false): the private tabs are hidden, and everything that changes a record or asks Claude for a text to store is switched off. Searching, filtering, sorting, choosing columns, exporting, and opening and closing records work as for an Editor. A line above the page and in each open record says "You can look at this tracker but not change it. Only its owner and Editors can. If you are one of them, reload the page." (the platform answers `false` too when it could not find out who is looking); when storage is missing or fails, only the banner about storage stands there. Empty lists do not ask a viewer to add something. The repository refuses every write with the code `read_only` before it reaches storage. The page writes nothing on its own either: a missing `settings/main` or `profile/main` (a hidden path reads as missing) is kept as in-memory defaults instead of being seeded, and settings of an older schema version are migrated in memory only. `user` null keeps the editor behaviour.
- Store errors: `quota_exceeded` and `resource_exhausted` produce toasts with the action to take; `unavailable` retries once with jitter; `revoked` switches to read-only for the page load.
- Subscriptions pass an error callback; a terminated listener is re-subscribed once, then the banner shows.
- The two singleton subscriptions carry a watchdog: a cache-only miss arms it (15 s); a definitive snapshot (a miss seeds defaults) or any snapshot with data settles it; if none arrives the banner shows. The lists have the same 15 s: after them the page opens without a list that sends nothing, and that list says that it has not arrived yet. A cache-only hit renders like a definitive one but never triggers a write (seeding and migration writes wait for a definitive snapshot). A failed migration write is reported, not fatal: the page keeps the in-memory migrated settings and retries on the next load.

## 10. Testing

- **Unit (Vitest):** scoring, status-change rule, funnel, due-this-week and overdue selection across timezones, Luxon-based formatting for date-only vs timed deadlines, money normalization, CSV serialization with Korean text and commas, backup validation and merge/replace planning, id generation, migration runner.
- **Component smoke:** App renders with a fake capability layer (all `null`) and with an in-memory fake `db`; quick-add creates an application; status move appends activity.
- **Manual:** publish, open in the browser pane, exercise create/edit/upload/export, confirm light and dark themes, confirm mobile layout at 375 px.

TDD applies during implementation: failing test first for every domain rule.

## 11. Non-goals for v1

Email or calendar sync, push reminders, automatic FX rates, multi-user collaboration, Word file uploads, offline editing beyond the store's own cache.

## 12. Project layout

```
job-hunt-hq/
  package.json  tsconfig.json  vitest.config.ts
  scripts/build.mjs          # esbuild → dist/app.js, dist/app.css; copies public/index.html
  public/index.html          # artifact fragment: <title>, <link app.css>, <div id=root>, <script app.js>
  src/
    main.tsx
    capabilities/            # use() wrappers: db repo, assets, downloads, sample, fakes for tests
    domain/                  # types, defaults, scoring, status, funnel, dates, money, csv, backup, ids, migrate
    store/                   # subscriptions → context; repository with validation
    features/                # dashboard, applications, companies, contacts, assets, answers, interviews, prep, profile, settings, ai
    ui/                      # Table, Drawer, Select, TagInput, Markdown, Toast, Confirm, EmptyState
    styles/                  # tokens.css (light/dark), app.css
  tests/                     # vitest specs mirroring domain/ and store/
  docs/superpowers/specs/    # this document
```

Publish command: Artifact tool with `file_path: dist/index.html`, `files: {"app.js": "dist/app.js", "app.css": "dist/app.css"}`, `capabilities: {db: {}, assets: {}, downloads: true, sample: {}}`.
