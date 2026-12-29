# Dashboard: the calm list

Date: 2026-12-25
Status: the owner said on 2026-12-25 to build it now
Mockup: [2026-12-25-dashboard-calm-list-mockup.html](2026-12-25-dashboard-calm-list-mockup.html) (one file, made-up data, open it in a browser)

The mockup shows the look, the spacing, the words and the behaviour. This document gives the rules behind it and what the mockup cannot show. Where the two disagree, this document wins.

Parts that this page has in common with other designs are defined in [Shared parts](2026-12-25-shared-parts.md), which goes before this document.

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
- The page must not depend on another server to look right. So a font either ships with the app or is the one of the system. Until the owner has decided on IBM Plex Sans, it is the one of the system.
- **It starts from the shared base (`feat/shared-base`)**, which holds the parts named under "Left to the builder" and is merged first and alone, because every other design starts from them too.
- **It is built on top of the lost typing fix (`fix/lost-typing`)**, which is part of this branch and is merged before the shared base. That branch rewrites `agenda.ts`, `contacts.ts`, `dates.ts`, `interviews.ts` and parts of `Shell.tsx`, which this design builds on. Dates are read with its `readDate`. A date that cannot be read counts as no date and never crashes the page: such a step is listed with the steps with no date, and such an interview with those that have no time yet.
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
Offer      Fernway (Data Engineer). Nothing planned yet.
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
- **Applied on**: what `appliedOn(app, settings)` says, by the rules under "Day of applying" in the shared parts. It gives a day, a day that is only **about** right, or says that the day is **not known**. The app does not fill in the applied date when the status changes, so an empty one is common. "About" is always said: "Applied about 25 days ago", or "Applied a day or so ago" for today and yesterday. A day that is not known is never counted from: "Applied, day not known".
- **At the Applied stage**: the stage is Applied, or it is an earlier one and an applied date is filled in.
- **Not applied**: no applied date, and a stage before Applied.
- **In progress**: open, and past the Applied stage.
- **Task**: a next step with text or a date that is not marked waiting; a deadline of a job that is not applied; or a deadline still ahead of a job past the Applied stage (a test to hand in, an offer to answer). A row of the last kind has no button. A step with a date and no text reads "Next step, no text".
- **Waiting step**: a next step marked "Waiting for them".
- **Upcoming interview**: result pending, a readable time, and not over yet. It is over when its length has passed, or one hour after its start when no length is stored. For a clash, a round without a length ends at the latest when the next round of the same application starts, so an interview day with rounds at 10:00, 10:45 and 11:30 warns of nothing. One that has started says "Now" while it is on. Where several rounds of one application are on, only the one that started last says it, and a long one says it again once the short one inside it is over. A round stored as a day without a time is that whole day in its own zone: it has "no time yet" until that day is over, and is a past interview after it.
- Everything on this page except Applications by stage looks only at open applications: tasks, waiting steps, interviews and people.

### Today

1. Interviews today come first, by time, and with them those of the coming night, before 06:00 ("01:00", "Late Friday night"), each as a large row with its time and no button. They are not repeated in the facts. Then the tasks due today: deadlines first, the first to close on top, then steps, furthest stage first.
2. The first three tasks are large. Any more use the normal row.
3. If nothing is due today, one sentence says so ("Nothing is due today.", or "Today is done." once the last one was finished here). That sentence comes when the finished row leaves, in its place, so that a press moves nothing on the page. An interview today or in the coming night that is not over counts as something due: whoever reads in the evening that today is done goes to bed. Under the sentence one task takes the large place, so the page always names one thing to do: an application whose deadline closes within 24 hours, because what is late can still be done tomorrow; else the first late step, labelled "8 days late"; else the next dated task, labelled "Next, Sun, Dec 27". It leaves its own list, and the heading there then counts the rest ("Late 10 more").
4. A deadline says when it closes, here and in every other list, unless that is midnight at home: "Closes at 14:00", or "Closes at 09:59, end of Dec 25 in Seoul". If its date is over at home and it has not closed yet, it stays in Today until it closes.
5. A deadline that closes during the day stays in Today until midnight, below the open tasks, as "Deadline passed" with "Closed at 14:00" and its button. The next day it joins the passed deadlines under Late. **A deadline stands on the last day at home on which something can still be sent,** when that is before the day it names. So one at 00:00 on Dec 26 stands on Dec 25 in every list and in every sentence and says "Closes at midnight that night", on Dec 25 itself "Closes at midnight tonight". So does the end of a day in a place that is far ahead: at home in Pago Pago, the end of Dec 26 in Kiritimati stands on Dec 25 with "Closes at 22:59, end of Dec 26 in Kiritimati".

### Facts

Short lines under Today, each only when true: an application at the Offer stage or later with nothing planned; the next upcoming interview with its prep; interviews that overlap; and, in one column only, how many people to contact.

"Nothing planned" means in progress with no next step (a waiting step counts as a plan only when it has a date), no upcoming interview and no task. The offer line needs a status with id `offer` that is not a lost one.

**Below the facts** is the place for what other parts of the tracker can start or have found, one line each, in this order: filling forms, new jobs, job mail, recurring jobs. A line is a sentence, or a sentence that is a link as a whole, or a sentence with one or two buttons ("Open it again", "Copy the text"). This design brings none of them, so now there is nothing between the facts and Late. The lines show on a tracker without applications too.

### Late

1. Late steps, furthest stage first, then the longest late first. The stage is printed once for each group.
2. A late step says so in a small line below when its job has an upcoming interview, or has a deadline and is not applied.
3. Passed deadlines of jobs that are not applied are one line that opens, because they are usually lost and not work to do. A job already listed in Late is not counted there again.
4. If there is nothing late and no passed deadline, the section is not shown.
5. A phone shows five, then "Show all 11 late".

### Interviews

All upcoming interviews from today to 6 days after it. If there are fewer than five, the next five, however far away, and any more on the day of the fifth. The heading says which it is: "Next 7 days", or "First one today", "First one tomorrow" or "First in 13 days". When more are planned than are listed, a last line says so and opens the Interviews page: "7 more after Thu, Dec 31".

Each shows the home time first and the other place's time under it when the two differ, the prep count ("No prep yet" in bold when there is a checklist and nothing on it is ticked, "No prep list" in grey when there is none, which is how every interview starts), "Late Sunday night" when the home time is before 06:00, and on a clash "Same time as Fernway", or "Overlaps with Fernway" when the starts differ. When a company stands in a clash more than once, its role stands behind it in brackets, or the kind of round when the role is the same: "Same time as Fernway, Noru Bank (Data Engineer) and Noru Bank (Product Manager)". So a list of names reads as a list. The kind "Other", or none at all, is called "interview" in a sentence.

### Due next

Tasks due in the next 6 days after today, by date. Then two lines that open: tasks after that, and **steps with no date**, furthest stage first. Steps with no date are not shown anywhere on today's dashboard, so a decision such as "apply or skip" is easily lost.

### People to contact

The same rule as today (`followUpDue`): linked to an open application and never contacted, or not within their number of days. Never contacted first, then the longest ago.

### Easy to forget

One line each, only when it is not zero, each opens in place. The list has room to grow: lines of other parts come first, in this order: application limits; messages that were copied but not marked as sent, and sent ones that are not fully recorded; interviews without a thank-you. This design brings none of those. A line of another part opens the same way, its rows can have a button with Undo, and a line without rows is a plain sentence, such as that its records could not be loaded. Then come the lines of this page:

- not applied yet, nothing planned: no applied date, a stage before Applied, no next step, no deadline and no interview ahead (every job added with Add job starts here; a recruiter's call can come before an application). What was added last comes first;
- in progress, nothing planned. In both lines an interview without a time, or with a day and no time, is a plan too: it has a line of its own;
- past interviews with no result: pending and over, and the application has no waiting step;
- interviews with no time yet: pending, and no time;
- waiting past your date: a waiting step whose date is before today, or one with no date on a job that is not at the Applied stage;
- no reply for over 30 days: at the Applied stage, Applied on more than 30 days ago, with no task that has a date, no interview at all, and not in the line above. Where the day is about right, the row says "about";
- applied, day not known: the jobs that the line above would look at, but whose day is not known. "60 applied, day not known" stands right after it, because the day of an import is not the day of applying, and these jobs must not vanish.

A waiting step with a date of today or later is not listed. It is on the application.

### Applications by stage

- **All**: for each open stage, how many are there now, a thin bar, and how many got this far (`highestRank` of the shared parts, never `maxStageRank` itself).
- **By channel** and **By resume**: a table with one row for each channel or resume and how many got this far. On a phone, one line of text for each, from the Applied stage on. A row in which nobody got that far names the earlier stages.
- The share after a number is the share of those that got to Applied. It is shown only when at least ten did, because "1 of 2, 50%" says nothing. A stage nobody got to shows 0 without a share. A share below half a percent reads "under 1%", and none reads 100% while somebody did not get there. Where the Applied stage was deleted, the words say "of all". What a share is of stands in the sentence below, and only while a share shows. This replaces today's share of the previous stage, which made late stages look better than they are.
- Below: "79 open, 61 closed: Rejected (41), Withdrawn (7), Ghosted (13)." The names stand as the person wrote them, with the count behind in brackets: a name can begin with a number ("1차 면접 탈락"), end with one, or begin with somebody's name. The same brackets hold the role or the kind of round behind a company, in every sentence.
- A stage name opens the Applications page showing only that stage, through a new `?status=` in its address. The address sets the "Filter by status" box once, on arrival. After that the box works as today: the stage stays chosen when a job is opened and closed and when the view changes, and a stage that does not exist is ignored.

This replaces the row of counters and the funnel chart. Nothing they showed is lost.

### Lists that open

A line shows its count, a few company names, and Show or Hide. Opened, it shows ten rows, then "Show 60 more", which moves the focus to the first new row. Late, People and Due next follow the same rule once they pass twelve rows. What is open is not remembered between visits. Only the Back button finds the page as it was left: what was open or chosen, and the place on it.

## Actions

| Button | Where | What it writes, in one write |
| --- | --- | --- |
| **Mark applied** | a deadline of a job that is not applied | status Applied, applied date today, the mark "day not known" cleared, highest stage raised, one status entry in the activity |
| **Done** | a next step, also a waiting one in the line "waiting past your date" | clears the step, its date and the waiting mark, and adds the note "Done: (the step), due 2026-12-17" to the activity, so neither the text nor the date is lost. Without text: "Done: step due 2026-12-17" |
| **Contacted** | a person | last contacted today |

The text of a step, its date and its waiting mark are always written together, here and on the application. Mark applied leaves the next step alone. The other rows of this page under Easy to forget have no button.

A row with Mark applied has room in its small lines for what application limits have to say about it, one sentence for each limit, beside the time a deadline closes. After the click, the row can say a second sentence, such as "That is 4 of 3 in 30 days." This design writes neither.

**After a click**

1. The write happens at once. The row stays in its place for 8 seconds, says what was done ("Applied to Sable Media (Product Manager)") and offers Undo. Focus stays on that button. It does not leave while the pointer or the keyboard focus is on it. Rows finished in the same list leave together, 8 seconds after the last one, so nothing moves under an Undo. Undo answers only to a new press that starts at least 400 ms after the first, so a double click or a held key does not take the action back.
2. The click remembers what it changed (`changeOf` of the shared parts), and Undo takes exactly that back (`takeBack`): the fields, and the activity entry, found by all it holds. What the limit of 200 entries pushed out (`dropped`) comes back too. A note added in the meantime stays and does not stop Undo. The board, the status box, messages and mail use the same two functions.
3. Fields that belong together go back together or not at all. One group is the stage, the highest stage, the applied date, the mark "day not known", and the day and reason of closing. The other is the step, its date and its waiting mark. Each button writes one group, or the one field of a person. So if a field that the button changed was changed again somewhere else in the meantime, Undo changes nothing and says so. It never overwrites newer work.
4. If the write fails, the row comes back as it was and the usual error message shows.
5. Leaving the page keeps what was done. Undo is gone then. A press on a record that the person changed a moment ago in this window, and that is saved only since, says "You changed this a moment ago. Look at it and press again."
6. Counts change at once. Other rows do not move while an Undo is showing in their list, nor for 8 seconds after an Undo was pressed. Rows that arrive in that time stand at the end, in the order in which they came. No row that stood there goes behind "Show more" meanwhile. What stands above a row with a button waits for the last Undo: the facts, the lines of Easy to forget whose rows have no button, and the lists of interviews and people that arrive meanwhile. Else the press itself would move the row under the finger. A double click is one press: a record, a form or a question that the first click opened takes no second one that began before it.

A screen reader hears the result and that Undo is available, once.

**Who sees buttons**: people who can edit. Someone who can only view sees no action button, no Add job, no People to contact and no By resume, because contacts and resumes are hidden from them. `repo.readOnly` is true for them (since `fix/viewer-read-only`). The older pages keep their buttons, switched off. When storage cannot be used, the buttons are gone as well and the usual banner shows. A finished row then keeps its words, without Undo. Only Add job stays while a title, a company or a link stands in its form, because that text could not be read or copied otherwise.

## The new fields

`Application.appliedDayUnknown?: true`, for a job that was applied to on a day nobody knows, as after an import. Missing means no. This page never sets it. Whoever writes an applied date clears it: Mark applied, and the box "Applied on" on the application. Emptying that box is no date: it sets the mark on a job that still counts as applied to, unless the moves in its activity give the exact day.

`Application.nextActionWaiting?: boolean`, with a tick box "Waiting for them" beside "Next action due" on the application. Missing means no. Clearing the next step or changing its text clears it, so a new step is a task until someone ticks the box again. Writing the first text of a step that was only a date keeps it, because that is still the same step.

- No record needs to change, and a backup from before still loads.
- The Applications table shows "Waiting" in grey before such a step, and its date is not red.
- Nothing is marked by itself. Steps written before this stay tasks until someone ticks the box.
- The application also shows its day of closing with `dayOf` of the shared parts. Some closings are stored as noon in UTC of a day, and east of UTC+12 that would read as the day after.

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

**Type.** The system font for now, in 400, 500 and 600. `app.css` names IBM Plex Sans first, so a computer that has it shows it. If the owner decides for it, it ships with the app: the three Latin1 woff2 files that IBM publishes, unchanged, because its licence (SIL Open Font License) keeps the name for unchanged files. They are kept in the repository with the licence text and built into `app.css` as data, so publishing still takes the same three files. The licence text is also a comment in the built `app.css`. Korean and other scripts use the system font. Sizes: 28 px for today (24 on a phone), 20, 16, 14 and 13.

**Long text.** Real next steps can be a whole paragraph. A step over 44 characters uses 20 px in the large place (18 on a phone). Steps, companies and roles stop after two lines. The full text is on the application and in the tooltip.

**Shell, on all pages.** The menu stays on the left (200 px, narrower on smaller windows) and at the bottom under 720 px, now with four items and "More". The search field and "Add job" sit in the top bar of every page. Add job opens the quick add form that the Applications page has. That page loses its own "New application" button, and the form's title and the empty table say "Add job". On the dashboard the title "Today" shares that row. The menu still says "Dashboard".

**Other pages.** Boxes lose their grey ground and shadow and get a thin line. Nothing else moves.

## States

- **New tracker**: one sentence and a list of buttons: "Add job", "Paste links to jobs" and "Bring in my tracker", in this order, each once its part is there. Now that is "Add job" alone. "No applications yet. Add the first job you want to apply to, and this page will show what to do next." Below it stand the lines that otherwise stand below the facts. A viewer sees "No applications yet." and no button.
- **A list has not arrived**: when the page opens offline or on a slow connection, the first answer comes from the browser's own copy, and a list that this browser never held is empty there. The tracker opens at once all the same and stays writable, because an empty list is normal: many trackers have no prep items or no answers. But this page must not call such a list empty before the storage itself has answered for it. A list counts as arrived when the storage has answered for it since the page was opened, or when the browser's copy held records of it as the page was opened. A record that was added since then does not make it so: one new job is not the whole tracker. Once arrived, a list stays so when the connection drops.
  - Applications: "The applications have not arrived yet. They show here as soon as they do." This is never the new tracker, because the tracker may not be empty. It also stands there when the last job of the browser's copy was deleted before the storage answered. While a restore runs in this window and there is no application: "A restore is running. The applications show here as they come back."
  - Companies: "The companies have not arrived yet. The applications show here as soon as they do." in place of the whole page, when there are applications. Without them each job would read "?", which means a deleted company, and naming twenty jobs by their role alone could lead to a click on the wrong one. When the browser's copy held only some of them, a company that is missing reads "Company not loaded" until the storage has answered for the companies, and its row has no button until then. Create in the Add job form waits for them too and says "Your companies have not arrived yet.", so that no employer is saved twice. What was typed stays.
  - Below these two sentences, and below the ones that they could not be loaded, stand the lines that otherwise stand below the facts.
  - Interviews and people: "The interviews have not arrived yet." and "The people have not arrived yet." in the place of their lists. From interviews that are not there nothing is concluded: no "Nothing planned yet" for an offer, and no lines "in progress, nothing planned", "not applied yet, nothing planned", "no reply" and "applied, day not known". With no task today the sentence is "No task is due today."
  - Resumes: no By resume. One that the browser's copy lacks reads "Resume not loaded", and "Deleted resume" only once the storage has answered.
  - The sentences go by themselves when the answer comes. There is no banner and no time limit.
  - A sentence that says there is nothing says how far that holds before the storage has answered for the lists it rests on: "Nothing is due today so far.", and once the storage has failed "Nothing is due today in what could be loaded."
  - A list that has records but failed to load says so: "The latest interviews could not be loaded." While an Undo keeps rows in their place: "New interviews are not shown yet." and "New people are not shown yet." In the lists beside the page a restore says "A restore still brings the interviews."
  - A record that this page saw deleted counts as deleted. It is not "not loaded".
- **Storage could not be read**: the usual banner shows and nothing can be changed. It says "What you see may be out of date, and changes will not be saved." when the page shows records from the browser's copy that the storage has not confirmed. In place of a list that did not arrive the page says "The applications could not be loaded. Reload the page to try again.", the same of the companies, "The interviews could not be loaded." or "The people could not be loaded."
- **A page left open**: the clock moves each minute and when the window comes back into view. After midnight in the home zone, the day changes on its own. While an Undo shows, the rows of Today keep their place all the same, and where no task is due any more it says "A new day has begun."
- **A company or application that was deleted**: "?" for the company, as today. Records of a deleted application are skipped.
- **When the stages were changed**: an archived stage shows only while an application is in it. If the `applied` status is archived or deleted, there is no Mark applied button. If it was deleted, a job counts as not applied when it has no applied date and as in progress when it has one, the no reply line is not shown, and shares are of all applications.

## Accessibility

- Text contrast of at least 4.5 to 1 and control edges of at least 3 to 1, in both themes.
- Every row is one link with a target of at least 44 px on a phone. The button is separate and named in full ("Done: Tailor resume, Clover Legal").
- One h1, and an h2 for each section. The lists are real lists, and the split view is a real table. In the All view each stage is read with its words ("Applied, 34 now, 120 got this far"), because those words are printed only once.
- While a record or the Add job form is open, the page behind it is out of reach of the keyboard, and closing gives the focus back to what opened it.
- Movement only when the system allows it.
- No sideways scrolling from 320 to 1920 px.

## Checks

Tests first, in the project's own style:

- The rules as plain functions on made-up records with a fixed clock: every rule above, each at its edge (day 6 and day 7, day 30 and day 31, midnight in the home zone, a timed deadline earlier today, a deadline without a time set in Seoul and one set in Los Angeles, both seen from Toronto, an interview that has started, a job moved to Applied on the board with no applied date, one dragged past Applied, one whose day is not known, a job with a late step and a passed deadline).
- Each action: what it writes, that it is one write, Undo, Undo after someone else's change, a failed write, a job already past Applied.
- The storage: an empty list from the browser's copy holds nothing back and makes nothing read-only, however long the real answer takes, and a record can be saved meanwhile. That record does not make its list count as arrived.
- The page: a new tracker, a viewer, no storage, storage that fails before the records arrive, lists that have not arrived and then do, companies that come later than the applications, a very busy day, a changed stage list, the day changing while it is open. A line of another part in each open list, at its place.
- Existing tests that name the old headings and counters are changed on purpose, one by one. The tests for colours, the drawer and the phone menu stay.
- In a real browser: both themes at 320, 390, 768, 1024, 1360 and 1440 px, with the made-up tracker, with 500 applications, and with paragraph-long steps. Every other page is looked at once in both themes, because the colours change there too.

Not covered: a real screen reader, and Safari and Firefox, unless the owner tries them.

## Left to the builder

- How files and components are split. The rules should stay in `src/domain`, apart from the page. Fixed are the names in the shared parts, which the shared base builds: `src/domain/appliedOn.ts`, `highestRank` in `src/domain/stage.ts`, `src/domain/changes.ts` with `json.ts`, and `dayAsInstant` and `dayOf` in `src/domain/dates.ts`. Also fixed is where a later part adds a line to this page: the file `src/features/dashboard/added.ts`, where `START` holds the lines below the facts (type `StartLine`), `FORGET` those that come first under Easy to forget (`ForgetLine`), and `NEW_TRACKER` the buttons of a new tracker (`LineButton`; `Press` is the shared parts' name for a saved press). Each part has its own entry there, already in its place in the order, and replaces only that.
- The message with a button is not part of this design. Application limits builds it. Undo stays in the row here.
- How a finished row is held in its place while the data changes.
- How the title shares the row with the search.
- The exact widths, taken from the mockup.

## Calls made here, not by the owner

1. The page title is "Today" and the menu says "Dashboard".
2. Passed deadlines are folded away from the next day on, and late steps are not. With nothing due today, an application that closes within 24 hours takes the large place, else the first late step.
3. Interviews go beyond 7 days when there are few.
4. Shares are of those applied, and only from ten up.
5. The system font, until the owner decides on IBM Plex Sans.
6. "Waiting for them" is a tick box, and nothing is marked by itself.
7. A deadline still ahead on a job past Applied stays on the page, as today, because that is where a test or an offer date is kept. It does not come before a late step, also when it closes within 24 hours.
