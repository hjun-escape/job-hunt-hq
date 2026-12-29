# Dashboard: the calm list

Date: 2026-12-25
Status: the owner said on 2026-12-25 to build it now
Mockup: [2026-12-25-dashboard-calm-list-mockup.html](2026-12-25-dashboard-calm-list-mockup.html) (one file, made-up data, open it in a browser)

The mockup shows the look, the spacing, the words and the behaviour. This document gives the rules behind it and what the mockup cannot show. Where the two disagree, this document wins.

## Why

The dashboard is the first page people see, and today it is a wall of equal boxes: ten counters, four lists and a chart, all the same size. It does not say what to do now, and nothing on it can be done from there. Every item is a link to a form.

The owner asked for a better looking dashboard, saw three mockups, and picked the calm list.

## Goals

1. Within five seconds of opening the page, a person knows the one thing to do next.
2. The common actions (applied, done, contacted) take one click on the page and can be undone.
3. Nothing in the tracker that needs attention is invisible. What is less urgent takes one line until it is opened.
4. It stays calm with 5 applications and with 500.
5. It works on a phone, with a keyboard, and in light and dark.

## Not goals

- No drag and drop, no widgets to arrange, no settings for the dashboard.
- No new layout for the other pages. They take the new colours, type, menu and top bar, and keep the rest.
- No buttons that start skills or scheduled jobs. That is a design of its own (the local helper). Rows here keep one action each, so a second one can be added later.
- No import and no first-time setup guide.

It would be a failure if the page looked calm because it hid something, or if one click lost something a person typed.

## Constraints

- React, plain CSS and esbuild, as today. No new runtime dependency.
- The page must not depend on another server to look right, so the font ships with the app.
- **It is built on top of the lost typing fix (`fix/lost-typing`)**, which is part of this branch and is merged first. That branch rewrites `agenda.ts`, `contacts.ts`, `dates.ts`, `interviews.ts` and parts of `Shell.tsx`, which this design builds on. Dates are read with its `readDate`. A date that cannot be read counts as no date and never crashes the page: such a step is listed with the steps with no date, and such an interview with those that have no time yet.
- All dates and "today" follow the home time zone in Settings, as today. One exception, also as today: a deadline without a time belongs to the date written in it, whatever its zone, so this page and the application never name different days.
- Every write goes through the per-document queue in `Repository`, as one write.

## Approaches

| | What it is | Trade-off |
| --- | --- | --- |
| **A. Calm list (picked)** | One column in order of urgency: today large, then late, then next. Interviews and people beside it on wide screens. | Fastest to act on. Shows less about how the whole search is going. |
| B. Week planner | Seven day columns with tasks and interviews in them. | Best with many interviews. Empty most weeks, and weak on a phone. |
| C. Whole search | Stages across the top with every application under its stage. | Good overview, but close to the board that the Applications page already has. |

The owner picked A on 2026-12-25.

For steps that are really "wait for a reply", three ways were weighed:

| | Trade-off |
| --- | --- |
| **A tick box "Waiting for them" on the next step (picked)** | One new optional field. Exact, and a person can see and change it. |
| Guess from the words ("wait", "watch") | No new field, but wrong in other languages and hard to understand when it is wrong. |
| Treat every step on an applied job as waiting | No new field, but hides real tasks such as "Send thank-you note". |

## The page, top to bottom

On a window of 1360 px or more, Interviews, People to contact and Easy to forget sit in a column on the right. Below that everything is one column in this order: Today, facts, Late, Interviews, Due next, People to contact, Easy to forget, Applications by stage.

```
Today  Fri, Dec 25, 09:00 in Toronto        [search]  [+ Add job]
-------------------------------------------------- Interviews 7
Apply before the deadline       (o Mark applied)   Mon, Dec 28
Sable Media, Product Manager                       02:00 Noru Bank
--------------------------------------------------
Offer      Fernway, Data Engineer. Nothing planned yet.
Interview  Noru Bank, Mon, Dec 28 at 02:00 ...
                                                   People to contact 7
Late 11                      Furthest stage first  Noor Haddad  o Contacted
Final round  Send thank-you note  Noru Bank  ...
...                                                Easy to forget
3 more deadlines passed, not applied       v Show  9 in progress, nothing planned
Due next                             Next 7 days
...
7 after that, from Fri, Jan 1              v Show
5 with no date                             v Show

Applications by stage            All  By channel  By resume
```

### Words used in the rules

- **Open**: the application's status is in the open group.
- **Applied stage**: the status whose id is `applied`, archived or not. If it was deleted, see "When the stages were changed".
- **Applied on**: the applied date. If it is empty, the day that `appliedOn` works out from the activity or from the day the job was added ("Day of applying" in `2026-12-25-shared-parts.md`). The app does not fill in the date when the status changes, so an empty one is common.
- **At the Applied stage**: the stage is Applied, or it is an earlier one and an applied date is filled in.
- **Not applied**: no applied date, and a stage before Applied.
- **In progress**: open, and past the Applied stage.
- **Task**: a next step with text or a date that is not marked waiting; a deadline of a job that is not applied; or a deadline still ahead of a job past the Applied stage (a test to hand in, an offer to answer). A row of the last kind has no button. A step with a date and no text reads "Next step, no text".
- **Waiting step**: a next step marked "Waiting for them".
- **Upcoming interview**: result pending, a readable time, and not over yet. It is over when its length has passed, or one hour after its start when no length is stored. One that has started says "Now".
- Everything on this page except Applications by stage looks only at open applications: tasks, waiting steps, interviews and people.

### Today

1. Interviews today come first, by time, each as a large row with its time and no button. They are not repeated in the facts. Then the tasks due today: deadlines first, the first to close on top, then steps, furthest stage first.
2. The first three tasks are large. Any more use the normal row.
3. If nothing is due today, one sentence says so ("Nothing is due today.", or "Today is done." once the last one was finished here). An interview today that is not over counts as something due. Under the sentence one task takes the large place, so the page always names one thing to do: the first late step, labelled "8 days late", or if nothing is late the next dated task, labelled "Next, Sun, Dec 27". It leaves its own list, and the heading there then counts the rest ("Late 10 more").
4. A deadline says when it closes, here and in every other list, unless that is midnight at home: "Closes at 14:00", or "Closes at 09:59, end of Dec 25 in Seoul". If its date is over at home and it has not closed yet, it stays in Today until it closes.
5. A deadline that closes during the day stays in Today until midnight, below the open tasks, marked "Closed at 14:00", with its button. The next day it joins the passed deadlines under Late.

### Facts

Short lines under Today, each only when true: an application at the Offer stage or later with nothing planned; the next upcoming interview with its prep; interviews that overlap; and, in one column only, how many people to contact.

"Nothing planned" means in progress with no next step (a waiting step counts as a plan only when it has a date), no upcoming interview and no task. The offer line needs a status with id `offer`.

### Late

1. Late steps, furthest stage first, then the longest late first. The stage is printed once for each group.
2. A late step says so in a small line below when its job has an upcoming interview, or has a deadline and is not applied.
3. Passed deadlines of jobs that are not applied are one line that opens, because they are usually lost and not work to do. A job already listed in Late is not counted there again.
4. If there is nothing late and no passed deadline, the section is not shown.
5. A phone shows five, then "Show all 11 late".

### Interviews

All upcoming interviews from today to 6 days after it. If there are fewer than five, the next five, however far away. The heading says which it is: "Next 7 days", or "First one today", "First one tomorrow" or "First in 13 days". When more are planned than are listed, a last line says so and opens the Interviews page: "7 more after Thu, Dec 31".

Each shows the home time first and the other place's time under it when the two differ, the prep count ("No prep yet" in bold when there is a checklist and nothing on it is ticked, "No prep list" in grey when there is none, which is how every interview starts), "Late Sunday night" when the home time is before 06:00, and on a clash "Same time as Fernway", or "Overlaps with Fernway" when the starts differ.

### Due next

Tasks due in the next 6 days after today, by date. Then two lines that open: tasks after that, and **steps with no date**, furthest stage first. Steps with no date are not shown anywhere on today's dashboard, so a decision such as "apply or skip" is easily lost.

### People to contact

The same rule as today (`followUpDue`): linked to an open application and never contacted, or not within their number of days. Never contacted first, then the longest ago.

### Easy to forget

One line each, only when it is not zero, each opens in place:

- not applied yet, nothing planned: no applied date, a stage before Applied, no next step and no deadline (every job added with Add job starts here);
- in progress, nothing planned;
- past interviews with no result: pending and over, and the application has no waiting step;
- interviews with no time yet: pending, and no time;
- waiting past your date: a waiting step whose date is before today, or one with no date on a job that is not at the Applied stage;
- no reply for over 30 days: at the Applied stage, Applied on more than 30 days ago, with no task that has a date, no interview at all, and not in the line above.

A waiting step with a date of today or later is not listed. It is on the application.

### Applications by stage

- **All**: for each open stage, how many are there now, a thin bar, and how many got this far (`highestRank`, see "Day of applying" in the shared parts).
- **By channel** and **By resume**: a table with one row for each channel or resume and how many got this far. On a phone, one line of text for each.
- The share after a number is the share of those that got to Applied. It is shown only when at least ten did, because "1 of 2, 50%" says nothing. This replaces today's share of the previous stage, which made late stages look better than they are.
- Below: "79 open, 61 closed: 41 rejected, 7 withdrawn, 13 ghosted."
- A stage name opens the Applications page showing only that stage, through a new `?status=` in its address. The address sets the "Filter by status" box once, on arrival. After that the box works as today: the stage stays chosen when a job is opened and closed and when the view changes, and a stage that does not exist is ignored.

This replaces the row of counters and the funnel chart. Nothing they showed is lost.

### Lists that open

A line shows its count, a few company names, and Show or Hide. Opened, it shows ten rows, then "Show 60 more", which moves the focus to the first new row. Late, People and Due next follow the same rule once they pass twelve rows. What is open is not remembered between visits.

## Actions

| Button | Where | What it writes, in one write |
| --- | --- | --- |
| **Mark applied** | a deadline of a job that is not applied | status Applied, applied date today, highest stage raised, one status entry in the activity |
| **Done** | a next step, also a waiting one in the line "waiting past your date" | clears the step, its date and the waiting mark, and adds the note "Done: (the step), due 2026-12-17" to the activity, so neither the text nor the date is lost. Without text: "Done: step due 2026-12-17" |
| **Contacted** | a person | last contacted today |

Mark applied leaves the next step alone. The other rows under Easy to forget have no button.

**After a click**

1. The write happens at once. The row stays in its place for 8 seconds, says what was done ("Applied to Sable Media, Product Manager") and offers Undo. Focus stays on that button. It does not leave while the pointer or the keyboard focus is on it. Rows finished in the same list leave together, 8 seconds after the last one, so nothing moves under an Undo. Undo answers only to a new press that starts at least 400 ms after the first, so a double click or a held key does not take the action back.
2. Undo puts back exactly the fields that button changed, the highest stage included, and removes the activity entry it added, found by its time, kind and text. If the limit of 200 entries pushed out the oldest one, that comes back too. A note added in the meantime stays and does not stop Undo.
3. If one of those fields was changed somewhere else in the meantime, Undo changes nothing and says so. It never overwrites newer work.
4. If the write fails, the row comes back as it was and the usual error message shows.
5. Leaving the page keeps what was done. Undo is gone then.
6. Counts change at once. Other rows do not move while an Undo is showing in their list.

A screen reader hears the result and that Undo is available, once.

**Who sees buttons**: people who can edit. Someone who can only view sees no action button, no Add job, no People to contact and no By resume, because contacts and resumes are hidden from them. This is new: today's pages check only whether storage works (`repo.readOnly`), so these also need `canEdit`. When storage cannot be used, the buttons are gone as well and the usual banner shows.

## The new field

`Application.nextActionWaiting?: boolean`, with a tick box "Waiting for them" beside "Next action due" on the application. Missing means no. Clearing the next step or changing its text clears it, so a new step is a task until someone ticks the box again.

- No record needs to change, and a backup from before still loads.
- The Applications table shows "Waiting" in grey before such a step, and its date is not red.
- Nothing is marked by itself. Steps written before this stay tasks until someone ticks the box.

## The look

**Colours.** The names in `tokens.css` stay, so all pages follow. New values and new names:

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--bg`, `--surface` | #ffffff | #141413 | page |
| `--raised` (new) | #ffffff | #252522 | drawers, menus, messages |
| `--surface-2` | #f6f5f2 | #1e1e1c | hover |
| `--pressed` (new) | #e9e8e3 | #2f2f2b | pressed |
| `--border` | #ecebe6 | #262623 | thin lines |
| `--line-run` (new) | #d6d4cd | #3a3a35 | line between groups |
| `--line-strong` (new) | #b9b7ae | #55544d | under headings |
| `--control` (new) | #8b8981 | #79786f | edges of fields and buttons |
| `--text` | #1c1c1a | #ecebe6 | text |
| `--text-muted` | #62615b | #a9a89f | second text |
| `--accent` | #2f6fed | #7aa2ff | the one action, focus |
| `--danger` | #b3261e | #f2938f | late |
| `--warn` | #8a5200 | #e3b562 | clash |
| `--radius` | 6px | 6px | |

Chip colours stay. Colour is never the only sign: late says "8 days late", a clash says "Same time".

**Type.** IBM Plex Sans in 400, 500 and 600: the three Latin1 woff2 files that IBM publishes, unchanged, because its licence (SIL Open Font License) keeps the name for unchanged files. They are kept in the repository with the licence text and built into `app.css` as data, so publishing still takes the same three files. The licence text is also a comment in the built `app.css`. Korean and other scripts use the system font. Sizes: 28 px for today (24 on a phone), 20, 16, 14 and 13.

**Long text.** Real next steps can be a whole paragraph. A step over 44 characters uses 20 px in the large place (18 on a phone). Steps, companies and roles stop after two lines. The full text is on the application and in the tooltip.

**Shell, on all pages.** The menu stays on the left (200 px, narrower on smaller windows) and at the bottom under 720 px, now with four items and "More". The search field and "Add job" sit in the top bar of every page. Add job opens the quick add form that the Applications page has. That page loses its own "New application" button, and the form's title and the empty table say "Add job". On the dashboard the title "Today" shares that row. The menu still says "Dashboard".

**Other pages.** Boxes lose their grey ground and shadow and get a thin line. Nothing else moves.

## States

- **New tracker**: one sentence and an "Add job" button, and nothing else. "No applications yet. Add the first job you want to apply to, and this page will show what to do next." A viewer sees only "No applications yet."
- **Storage could not be read**: when no applications arrived, the page says "The applications could not be loaded. Reload the page to try again." It never shows the new tracker sentence then, because the tracker may not be empty.
- **A page left open**: the clock moves each minute and when the window comes back into view. After midnight in the home zone, the day changes on its own.
- **A company or application that was deleted**: "?" for the company, as today. Records of a deleted application are skipped.
- **When the stages were changed**: an archived stage shows only while an application is in it. If the `applied` status is archived or deleted, there is no Mark applied button. If it was deleted, a job counts as not applied when it has no applied date and as in progress when it has one, the no reply line is not shown, and shares are of all applications.

## Accessibility

- Text contrast of at least 4.5 to 1 and control edges of at least 3 to 1, in both themes.
- Every row is one link with a target of at least 44 px on a phone. The button is separate and named in full ("Done: Tailor resume, Clover Legal").
- One h1, and an h2 for each section. The lists are real lists, and the split view is a real table. In the All view each stage is read with its words ("Applied, 34 now, 120 got this far"), because those words are printed only once.
- Movement only when the system allows it.
- No sideways scrolling from 320 to 1920 px.

## Checks

Tests first, in the project's own style:

- The rules as plain functions on made-up records with a fixed clock: every rule above, each at its edge (day 6 and day 7, day 30 and day 31, midnight in the home zone, a timed deadline earlier today, a deadline without a time set in Seoul and one set in Los Angeles, both seen from Toronto, an interview that has started, a job moved to Applied on the board with no applied date, a job with a late step and a passed deadline).
- Each action: what it writes, that it is one write, Undo, Undo after someone else's change, a failed write, a job already past Applied.
- The page: a new tracker, a viewer, no storage, storage that fails before the records arrive, a very busy day, a changed stage list, the day changing while it is open.
- Existing tests that name the old headings and counters are changed on purpose, one by one. The tests for colours, the drawer and the phone menu stay.
- In a real browser: both themes at 320, 390, 768, 1024, 1360 and 1440 px, with the made-up tracker, with 500 applications, and with paragraph-long steps. Every other page is looked at once in both themes, because the colours change there too.

Not covered: a real screen reader, and Safari and Firefox, unless the owner tries them.

## Left to the builder

- How files and components are split. The rules should stay in `src/domain`, apart from the page.
- How a finished row is held in its place while the data changes.
- How the title shares the row with the search.
- The exact widths, taken from the mockup.

## Calls made here, not by the owner

1. The page title is "Today" and the menu says "Dashboard".
2. Passed deadlines are folded away from the next day on, and late steps are not. With nothing due today, the first late step takes the large place.
3. Interviews go beyond 7 days when there are few.
4. Shares are of those applied, and only from ten up.
5. The font ships with the app.
6. "Waiting for them" is a tick box, and nothing is marked by itself.
7. A deadline still ahead on a job past Applied stays on the page, as today, because that is where a test or an offer date is kept.
