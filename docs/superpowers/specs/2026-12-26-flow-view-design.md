# The Flow view of Applications

Date: 2026-12-26
Status: the owner asked for it on 2026-12-26, chose the Applications page as its place, and corrected two drawings of it (below)
Builds on: [the shared parts](2026-12-25-shared-parts.md) and [the calm list](2026-12-25-dashboard-calm-list-design.md)

Jobs and companies in here are made up.

## Why

The dashboard says how many jobs are at a stage and how many got that far. It does not say what became of them: how many rejections came right after applying and how many after an interview, or what still waits. A flow chart (Sankey) shows that at one look.

## What the owner said

1. "Can we add something like this?", with a picture of a flow chart by levels, whose boxes tell on hover what came in and went out.
2. It belongs on the Applications page.
3. "Shouldn't rejected join the bottom red?" All rejections end in one box, at the bottom. The same goes for every other stage: one box each.
4. "Shouldn't the further stage be on the right side?" Each further stage stands further to the right.
5. A button that saves the flow as a picture: yes.

## Goals

1. Where jobs end is seen at one look, and from which stage they got there.
2. How many are at a stage now is what the board says for it, and every sum adds up. The number of a box is another one: how many jobs went through it.
3. A box leads to its jobs.

## Not goals

- Time. How long a job stood at a stage is another question.
- Levels without names, or a second place for the counts by stage of the dashboard.
- A chart library. The shapes are about a hundred lines.

## Failure even if it technically works

- A band runs back to the left, or a stage has a second box although no job came to it after a further stage.
- The numbers do not add up, or, with "Every job", a box has another number of jobs at its stage now than the board.
- On a phone the names are too small to read, or a box is too small to press.

## Approaches

- **One box for each stage, and another one where a job came to it after a further stage (picked on 2026-12-28).** A recruiter call can come after an online test. It then stands to the right of the test, so the flow reads from left to right as it happened. The second box is only there while such a job is.
- One box for each stage, in the order of the board. Picked at first. It draws the call before the test, whatever came first, and an open job that is at the call cannot be counted at its test too without the numbers going wrong.
- One box for each step of the way, by time. True to every detour, but rejections stand in as many boxes as there are steps. The owner did not want that: all rejections meet in one box at the bottom.
- A chart library (d3-sankey). It places boxes by its own rule, not by the stage, and adds a dependency to a page that has none for charts.

## What the person sees

A third button, "Flow view", beside "Table view" and "Board view", at `#/applications?view=flow`. The dashboard's "Applications by stage" links to it.

```
Start with [Every job] [Applied]                                [Save as picture]

█ Added ===█ Applied ===█ Screening ==█ Online ======█ Interviewing
█ 40    ===█ 25      ===█ 3           █ assessment   █ 1      \
█       ===█         \                  3                      \
█       ===█          ==█ Waiting for a reply                   \
█       ===█            █ 10                                     \
█       ===█ \                                                    █ Rejected
█          █  \==================================================█ 12
█ =========█ Not applied yet
█       \  █ 11
█        \=======================================================█ Withdrawn
                                                                  █ 5

Rejected (12 jobs)
  Came from               (no "Went on to": this is the end)
    Applied          9
    Screening        2
    Interviewing     1
  Oakline      Data Engineer
  Noru Bank    Product Analyst
  [Show 2 more]

> As a table
```

- **Pointing at a box** shows a small card with its first jobs and the stage each is at. It is an extra for a mouse: nothing stands only there, because a phone has no pointer.
- **A press shows all of it.** A press on a box marks its bands and fills the part below: where its jobs came from, where they went on to, how many are still at that stage ("Still here"), and the jobs themselves. A tap does the same. The page moves up with the press until as many of the jobs are in sight as fit beside the pressed box, because on many windows they are below the edge. The jobs that got furthest stand first, those that still wait at Applied at the bottom. A closed job says from which stage it ended: "Rejected after Screening", or "Withdrawn before applying". They keep that order until the next press, so that a job rejected from the list stays in its place. Only one that nobody sees yet, behind "Show N more", comes up when it gets past Applied. The box where the flow starts is chosen at the start, so the part is never empty and needs no sentence on how to use it: "Added", "Applied", or the largest channel.
- **When the chosen box is gone,** by a filter or by "Start with", the box where the flow starts takes its place, and a line above the heading says so: "Offer: no jobs here now" after a filter, "Applied has no box with this start." after "Start with". When the box is back, it is the chosen one again.
- **Its jobs** are links that open the record. Closing it leads back to the flow. Those that got past Applied come first and are all there at once, however many there are and also where they are closed by now. At least ten jobs are there, the rest with "Show N more", but never five or fewer. The view opens with Added and not with Applied: a job to which a recruiter wrote first is not in Applied, and would be missing from the first list (owner, 2026-12-29). Beside each stands where the job is now, except in the box of an end, where it is the same for all.
- **"Hide job titles"** above the list leaves the company and the stage of each job, for somebody who shows the flow to others (owner, 2026-12-29). It holds for the card too, and for every box and start. The browser remembers it, on that device only. The button then says "Show job titles". Two jobs at one company look alike then, and a click still opens the right one. "Save as picture" never holds any job.
- **Start with** "Every job", "Applied" (by its name in Settings) or "How it started". The second leaves out what was never applied to, so the rest gets the room. The third begins with one box for each channel, so that one sees whether referrals get further than the rest.
- **The filters** of the page work: search, country, tier, channel, sponsorship and tag. "Filter by status" and "Include closed" are not shown and do nothing here, because a flow without the closed jobs has no ends. They keep their values for the other two views. "N shown" is not there either: the boxes say how many, and with "Applied" it would count jobs that the flow leaves out.
- **As a table:** the same numbers as From, To and Jobs, in the order in which the stages stand from left to right. Closed until asked for.
- **Save as picture:** see below.

## The picture

People like to show such a chart, and that brings others to the tool. "Save as picture" stands at the right of "Start with", on a phone below it. It gives a PNG file, `job-flow-2026-12-26.png` with the person's own day. The view that shows the page asks once more before it saves, as with a backup.

- **What is in it:** the boxes with their names and numbers, the bands, and "Job Hunt HQ" small in the lower right corner. No company, no job, no date, no name of a person. The names of stages are the person's own words from Settings.
- **What it shows** is what the page shows at that moment: the same filters and the same start, in light or in dark. It does not mark the chosen box.
- **Its size** does not depend on the window. One column is always 144 px from the next, so that the names stay large when somebody sees the picture on a phone, and it is at least 1,600 dots wide. A name that is too long ends in "…", as on the page.
- **Drawn on a canvas,** not as a photo of the page or an SVG file: it needs no package, no file from anywhere and no font in the file, and a PNG can be shown everywhere.
- **Where nothing can be saved,** and where there is no flow, there is no button. A picture that the person declines leaves no message. When it cannot be made or saved, a message says so.
- The page has the right to save files already, for backups. Nothing new is asked for.

## Rules

**The boxes.** "Added" (all), Applied, one for each later open stage a job was at, another one for a stage that a job came to after a further one, "Not applied yet", "Waiting for a reply" (open and at Applied), and one for each won or lost stage. Jobs at a stage that is gone from Settings share "Unknown status", as on the board. A stage in Settings without a group that anybody knows is an end too, so that no job is without a box. A box without jobs is not there.

**Whose way.** A job goes through each stage it was at once, where it came to it last. A stage further on the board than all before it has its usual box. One that comes after a further stage has a box of its own to the right of that one, named "Recruiter call after Online assessment". So no band ever runs back, and the flow is in the true order.

- Open: it ends where it is now. Moved back on a later day to a stage after Applied, it went through both. Moved back to Applied or before, what lay further than all it reached since is left out. A move put right only on a later day is therefore drawn: nothing in the record tells it from a real step.
- A stage can say in Settings that every job that gets further went through it, such as "Passed resume": it then stands on their way without a move. Or that only some do, such as "Recruiter call": "Got this far" on the dashboard then counts only those that were there.
- **A slip is left out,** in an open job and in a closed one: a stage after Applied that the job came to on the home day on which it was back at an earlier open one, or back at the open stage that it had left. The shared parts read the day of applying the same way. So a card dropped too far back and put right the same day changes no order. From a closed stage and back on one day is no slip: that is the only way to add a stage later on. Nobody can edit the activity, so a card dropped on Offer by mistake would stay there for good, and its rejection would seem to follow an offer that nobody made. Back on a later day is no slip, a stage that the job was at another time too stays, and so does one where nobody can tell the day it came there.
- An applied date counts as applied, also for a job at an earlier stage or one entered as closed.
- Closed: it ends at its stage, and every stage it was at counts, also one that was left out while the job was open and further back. An assessment that came after an interview stands after it. Where its moves do not tell its whole way (`tellsAll`) and its stored rank says it got further, the one open stage of that rank is added. If two stages have that rank, or the job names a stage that is gone and may have had it, none is: nothing is guessed.
- Lost stages on the way say nothing. Only the last end counts.
- `reachedApplied` of the shared parts decides who was applied to, for open and closed jobs alike. So closing a job whose moves tell its whole way never changes it, and a job that was at Applied only by a slip was not applied to. Where the moves do not tell it, as in some records from outside, a closed job counts by the stages that it names or its stored rank. There is no second rule.

**A recruiter who wrote first.** Such a job (channel "Recruiter inbound", no applied date and no move to Applied but a slip) goes from Added to a box of its own and on to its call. It was never applied to, so it does not go through Applied.

**What a number says.** The number of a box counts the jobs that went through it. "Got this far" on the dashboard counts everybody who got to that stage or past it, also those who skipped it and those who were there only by a slip. So a box can show less than the dashboard does, and no text says that the two are the same.

**No stage Applied,** or one that is not among the open stages: the page says "The flow starts from the stage Applied, and your open stages have none."

**The place of a box.**

- Added, then Applied with "Not applied yet" under it, then one column for each later stage in the order of the board, each followed by the boxes of stages that jobs came to after it although they lie before it on the board, and in the last column all ends. "Waiting for a reply" stands beside Applied, under the first later stage.
- From top to bottom: won, the furthest stage first, not applied yet, waiting, lost in the order of the board, stages without a known group, unknown.
- An end stands level with the lowest band that leads there, and the lost ends together reach down to the bottom of the flow. So all rejections meet in one box at the bottom, wherever they came from.
- A name stands to the right of its bar, in every box, and the box takes the whole column. A name on the left would lie on the box before it.
- A band that passes a column has room of its own in it. It never runs through the bar of a box, and once down it does not climb before its end. It can lie on a name beside a bar, and in an ordinary tracker at least one does. So every name and number has an edge in the colour of the page around it, on the page and in the picture.

**The size.** All jobs together are 260 px tall, one job at most 24. A box is at least 4 px and a band 2, or nobody sees them. That is measured straight down, and where a band drops steeply it is much thinner across: one job of a hundred came to 0.6 px. So each band also has a line of 1 px around it in its own colour, on the page and in the picture. The row of a box is at least 44 px, so that a thumb hits it.

**Colour.** Each box and its incoming bands take the colour that Settings gives the stage: the one of the text in its chip, in full for the bar and thinned for the bands, stronger for those of the chosen box. The ground of a chip is so close to the page that a thin band in it could not be seen. "Waiting for a reply" is amber, Added and "Not applied yet" grey, and so is a stage without a colour that the chips have. No new colour. The name and number stand at every box, so colour is never the only sign.

## A phone, the keyboard, a screen reader

- A column is at least 130 px wide, so that a tracker with a job at each of the usual stages fits on a page of 1,440 px. If the page is narrower, the flow scrolls sideways inside itself, and the page does not.
- A box is no wider than the room kept beside the last column. A wider one pushed the whole flow to the left as soon as it had the focus.
- A box that gets the focus or a press comes wholly into sight, with its name and number. The focus stays on it. After a press the jobs below come into sight too, as many as fit. In a window too low for both, the heading and the first jobs win.
- A name that is too long for its column ends in "…". The part below has it in full.
- The boxes are real buttons, from left to right and from top to bottom. Their names hold the number: "Rejected (12 jobs)". The bands are hidden from a screen reader, which has the part below and the table.
- The name of the chosen box and its number are said once, not the whole part. That it has no jobs here now is said and can be read.
- With forced colours the bars take the colour of text.

## Where it is in the code

- `src/domain/flow.ts`: who goes where (`flowOf`).
- `src/domain/flowLayout.ts`: where it stands (`layoutFlow`). Both are pure and know no browser.
- `src/features/applications/FlowView.tsx`: draws them.
- `src/features/applications/flowPicture.ts`: draws them once more, on a canvas.
- `ApplicationsPage.tsx`: the third view.

## What was tried

On 2026-12-26 a first trial ran over made-up histories and over the counts of a real tracker, which stay on the owner's Mac. Three readers then looked at the plan and at that trial. They found names that lay on one another, bands that could hardly be seen, a box that stayed half out of sight after a press, and rejections that did not end at the bottom. The rules above answer them, and were tried again in a second copy, with made-up jobs only: how many are at each stage agreed with the board in 300 made-up trackers, and Chrome showed the flow at 1440, 1000 and 390 px, in light and in dark, and saved the same picture at 1440 and at 390 px. Safari, a real phone and a screen reader were not tried.
