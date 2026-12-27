# Local helper and buttons: design

Status: approved by the maintainer on 2026-12-25. The way of building it was picked on 2026-12-25 (see [Approaches](#approaches)). Helper 1, the five lookups, is built. The tracker's half of it and helper 2 are not. A throwaway test on 2026-12-25 showed that the start works on a Mac, with the page open beside a Code session: a press on a private page reached a helper, and the helper opened a Claude session with the text filled in. The way back to the page was not part of it. On 2026-12-27 the maintainer installed helper 1, and every lookup worked from a private page in the app (see [What the test showed](#what-the-test-showed)).

## Intent

The tracker shows what to do next, but the work itself happens somewhere else: a Claude session, a mailbox, a job board. Today the person has to remember which skill does what, copy links by hand and come back to write down the result.

With this design, a button sits where the work is. A press starts it, and the result comes back to the same place. Where the tracker page can do the job itself, it does. Where it cannot, a small program on the person's computer, the helper, does the missing step.

## Goals

- **A button where it is needed.** Nobody has to know a skill's name.
- **The result comes back.** After six forms were sent, the tracker offers "Mark 6 applied".
- **Nothing extra to trust unless it is needed.** Most buttons work without the helper.
- **Honest about recurring jobs.** The tracker says when a job last finished, and says so when it did not run.
- **Useful to a stranger.** The page lists what each button needs and ticks what it can check. Without the helper, every button still leads somewhere.

## Not in this version

- "Run now" for recurring jobs. We found no supported way for another program to start one, and imitating a run would do the same work twice.
- Claude working unseen in the background. In its plain form, a run that meets a permission question is refused on the spot and still ends as a success, so it can look done when it is not. A form that can pass questions on exists. We did not choose it, because such a run may also be signed in to another account than the app, without the mailbox or the tracker. That was the case on our computer.
- The helper writing to the tracker, or changing itself.
- Phones, and browsers other than the Claude app. Buttons there offer the text to copy.
- Windows, until someone has run the test there. Only the Mac app was read and tried.
- The insides of checking email, writing messages, resumes and finding jobs. Each gets its own design. This one settles where they run and the rules they share.

## Failure even if it technically works

- A button that says something started when nothing did.
- A press that submits an application, ticks a consent, or counts as the person's yes to filling.
- A dead button for someone who has no helper.
- A recurring job that looks healthy although it has not run.
- Another page or a website using the helper to do something the person did not ask for.
- A tracker that says "applied" because a form was filled, or that moves an interview back to "applied".
- A resume sent to a stranger because someone changed a link.

## Approaches

1. **A link that opens Claude with the request filled in.** Nothing to install. Nothing comes back, and the page cannot reach a job board or the public dataset. In the test such a link opened nothing when it was pressed in the page beside a Code session. The same link worked when the helper opened it.
2. **A local helper (picked by the maintainer).** A small program the page can call through the Claude app. It can look things up, hand a list to Claude, and report how far it is. It must be installed, works only in the Claude app on that computer and only for the tracker's owner, and depends on a feature that is new and that Anthropic can switch off.
3. **Jobs in the cloud.** Good for a daily email check with the computer off. They cannot use the person's own Chrome, so they cannot fill forms.

The helper uses the link of approach 1 to open the session, and "Copy for Claude" stays as the way out when there is no helper.

## Where each job runs

The maintainer asked for form filling, checking email, drafting email, finding jobs and updating resumes. The page comes first because it needs no install, and because the Claude it asks for text has no tools: a hostile email or job post can at worst produce a wrong suggestion.

| Job | Where | Why |
|---|---|---|
| Draft a message (thank-you, follow-up, referral, reply, withdrawal) | page | Claude writes the text in the page. The person copies and sends it. |
| Check email | page, with the person's own Gmail connector. Documented, not tried. | The page's code can be limited to reading. A session with Gmail can also send. |
| Check email every morning | a scheduled Claude task, in the cloud first, on the computer as fallback | A page does nothing while it is closed. A task on the computer runs only while the Claude app is open. |
| Check, reword or update a resume, one job at a time | page. Whether it can make a good PDF is not tried. | It needs the saved job post and the person's confirmed facts. |
| Add found jobs to the tracker | page | Only the page writes to the tracker. |
| Look up a company, read a job post from its link, see whether saved jobs are still open | helper, no Claude | The page may not reach other sites. A plain script does it in seconds and uses no Claude allowance. |
| Find jobs that fit | helper, no Claude | The same, for many boards. |
| Fill application forms | a Claude session, opened by the helper | It needs the person's Chrome. |
| Fit resumes to many jobs at once | later: a Claude session, opened by the helper with a tool of its own | One press may not ask Claude in a loop. |

## Rules for every button

1. **Only the page writes to the tracker**, except a recurring job's own run record at `profile/runs/jobs/<job id>`, and the finds that a scheduled job may leave below `profile/search/finds` (see the new jobs list's design). The page saves whole records, so a second writer would be overwritten without anyone noticing. A recurring job therefore leaves suggestions and never changes an application. Where suggestions are kept, and the rule that protects them, is settled in the email design.
2. **Starting is never approving.** A press opens the work. The skill still asks for its own yes, in the person's typed words, and Claude never presses Submit.
3. **A draft is not a sent message, and a filled form is not an application.** Only the person's own press ("I sent it", "Mark applied", "Record") changes a stage or a date.
4. **The page says what it knows.** "Handed to Claude at 14:02" and not "Filling 6 forms", until the skill reports more. Every state shows how old it is.
5. **No dead buttons.** When the helper is missing, too old, or lacks the tool a button needs, the button becomes "Copy for Claude", or is not shown when there is nothing useful to copy. While the page is still looking for the helper, the button says so. One "not connected" does not count as missing (see [Settings](#settings)).
6. **Only the owner gets the helper,** because the platform allows it to nobody else. Editors who are not the owner get "Copy for Claude" and no Settings section. People who can only view see no buttons and no states. The lines about recurring jobs show for the owner alone, because the job runs in the owner's Claude and nobody else can look there or stop it.
7. **One action per row stays.** Buttons that start work sit on a record's own page or on one line for a group.
8. **A recurring job that reads mail holds nothing it does not need:** no other connectors, and sending, forwarding and deleting are blocked. Its setup shows this. The README promises today that Claude is asked only after a click, so that sentence changes before such a job ships.

## What the person sees

### Filling forms

On an application, beside the posting link:

    Posting    jobs.ashbyhq.com/sablemedia/...     [Fill this form]

On the dashboard, one line below the facts, outside "Easy to forget", whose lines keep their own counts:

    Claude can fill the form for 6 saved jobs        [Fill forms]

It counts open jobs that have no applied date, are at a stage before Applied, whose closing date has not passed, whose link leads to a form the skill can fill, and that are not with Claude already. The press opens a list:

    Fill forms with Claude

    [x] Sable Media    Product Manager   ashbyhq.com/sablemedia        closes Mon, Dec 28
    [x] Clover Legal   Data Analyst      greenhouse.io/cloverlegal
        ... 4 more
    Not from here (3)  Fernway, Oakline, Tidewater

    Check that each address belongs to the company. Claude opens it, reads
    every form and asks you before it types. You send each application yourself.
                                                          [Start with 6 jobs]

**The address is always shown,** because the company name comes from the tracker and the link may not. Someone who can change the tracker could point a job at a form of their own. Up to forty jobs are ticked, soonest closing date first. The list does not change while it is open. "Not from here" has one line below it: "If the page holds a Greenhouse or Ashby form, paste its link to Claude yourself."

After the press, up to two questions follow: the Claude app asks whether this page may use the helper, unless the person ticked "Don't ask again", and it asks whether to trust the folder, perhaps every time. Then it shows a new session with one line waiting in it. **The person presses Enter there.** Back in the tracker:

    Handed to Claude at 14:02. Press Enter in the new session to begin.
    [Open it again]  [Copy the text]

Later:

    As of 15:10: 3 ready for you to check and send, 1 needs you, 2 not filled
                                                          [I sent these]

And after the person told Claude which ones went out:

    As of 16:30: 4 sent, 2 not filled                     [Mark 4 applied]

| What happened | Word the helper passes on | What the line says |
|---|---|---|
| the request was made, no session took it | `waiting` | Handed to Claude at 14:02. Press Enter in the new session. After an hour: "No sign that it started", with Start again. |
| taken, listed, read, planned, approved, started | `working` | Claude is working on 6. It may be waiting for your answers in its session. After an hour without news: "Last news from Claude at 14:20. Its session may be closed", with Start again. |
| needs you, resume needed; or handed over or unlocked while the form still differs from the plan or is not finished | `needs-you` | 1 needs you, look at its note first |
| checked, handed over or unlocked, and the last comparison was clean | `ready` | 3 ready for you to check and send. From the next day: "3 were ready on Dec 25. Their tabs may be gone." |
| sent | `sent` | 4 sent |
| maybe sent | `maybe-sent` | 1 may have been sent. Was it? [Yes, mark applied] [No] |
| set aside, dropped | `not-filled` | 2 not filled, see Claude |
| the skill stopped before it saved the list | `stopped` | Claude stopped before it began, with Start again |
| anything else | as it came | 1: see Claude. Never counted as ready or sent. |
| the helper answers but does not know the job, or does not answer | none | Handed to Claude on Dec 25. How far it is cannot be seen from here. No Start again, because Claude may well have started. |

**When one job is in several batches,** `sent` counts over everything. Otherwise the newest word counts, and `stopped` never hides a batch that did begin.

**The first call of an opening comes from a press.** When helper 1 was tried, the app asked the person once, as soon as the page called without a press. Whether it asks again at the next opening is not known. So a page that was just opened shows its last note with its time and a button "Ask the helper", and Settings has "Look for the helper". After an answer the page asks again by itself while something is with Claude: when it comes back to the front, and once a minute while it is in view. With nothing there, only a press asks, because the app asks Anthropic before each call whether the page may make it. Once it is seen that no question comes back, the page may also ask by itself when it is opened.

**"Mark 4 applied"** leaves out every job that is deleted, closed, at Applied or later, or already has an applied date. The tracker's own stage always wins, and such jobs leave the line. The date is the day the skill noted the job as sent. It is shown and can be changed, because people often tell Claude later. Records are written one at a time, a failed one is named, and each has its own Undo. "I sent these" and "Yes, mark applied" open the same list, with today's date. After "I sent these" it holds only the jobs that are `ready` or `needs-you`, each with an empty box, and the person ticks the ones that went out. Both buttons are there so that someone who sends from the Chrome tabs and never goes back to the session is not told to send again.

**Jobs already handed over are not offered again,** also on another computer. Just before the call the page saves a private note for each job, at `profile/runs/forms/<application id>`: its tracker id, the time and the rebuilt link. It corrects the note with the helper's answer. **When the call itself fails,** because the helper was not reached or the person said no to the app's question, nothing was started: the page puts the note back as it was and says that nothing started. Only when the call went out and no answer came does the note stay. If the note cannot be saved, nothing starts and the page says so. The list then says "6 were handed to Claude on Dec 25, perhaps on another computer", with a way to add them back. The dashboard line stays while such jobs exist, also when nothing else is on offer.

A job is offered again when its request was replaced or never taken, when the word is `stopped` or `not-filled`, when its link has changed since, when the person answered "No", or when they add it back. "No" is kept in the note, and the skill asks once more before it fills. The note ends when the job is applied, closed or deleted. When the link has changed, "Mark applied" shows both links first.

Of the helper's answers about forms, the page saves only this note. A date is saved when the person presses "Mark applied". That press also takes away `appliedDayUnknown`, as every way of writing an applied date does.

### Lookups

| Button | Where | What "Use this" writes |
|---|---|---|
| Look up company | company page | A dated line with its source in that country's sponsorship note, below what stands there. When several employers have the name, the person says which one it is first. It never sets the policy to yes or no, because past filings do not say whether the company will sponsor this person. |
| Fill from link | the new application form, beside the link | Title, company, place, country, closing date and the text of the post, into empty fields only. A field that is not empty shows both and lets the person choose. The form gets boxes for place, closing date and post text, which it does not have today. Its country is chosen in advance today; a country nobody chose counts as empty, and the person is asked when the post does not settle it. |
| Still open? | Applications page, for jobs not applied yet | Nothing. It shows open, not listed any more, or could not check, with the time. |

Results show their source and date. Text from a job post is shown as plain text. A closed board, a failed request and a company that moved to another board all read "could not check", never "closed".

### Settings

One section, "Helper on this computer", with what each group of buttons needs. It ticks only what the page can know:

| For | Needed |
|---|---|
| lookups | the helper installed, and the tracker published again with the helper in its abilities |
| filling forms | the same; the plugin with the form filling skill; that skill's setup, run once in Claude, with the text to copy; Node 18 or later and Claude in Chrome, marked "cannot be checked from here" |

The helper can say whether the skill was set up: yes, no, or too old. For an old one the line reads "Update the plugin, then run it once", because the skill notes its new version only when it runs.

**Looking for the helper takes patience.** The first call took 12 seconds in the test, because the app connects its extensions only then. A press 22 seconds after the install still got "not connected", at once, and one 25 seconds later worked. So the page says "Looking for the helper" and asks `status`. It gives a slow answer up to half a minute. When the answer is "not connected", it asks again a few times over the next half minute before it gives up, and it keeps a "Try again" button. In a view that can call no program at all, that button could change nothing, so the page says instead: "Published it with the helper just now? Open the tracker again." **Only `status` and the lookups are ever repeated by the page itself.** `start_fill` is called once for each press, without a time limit, because the app's question may still be open and a second call could open a second session.

If the helper still does not answer, the section says "Not reachable from here", never "not installed", because the app gives the page the same error code in each case. Only the app's own sentence differs, and nobody promises that it stays as it is, so the page shows that sentence in small print and decides nothing by it. The section lists the three usual reasons: not installed, the tracker published without the helper part, or opened in a view that cannot use it.

**The install step comes first and publishing with the helper second.** Both stay open until the helper answers, because it cannot answer before both are done. The plugin and the skill's setup stay open too, because "Copy for Claude" needs them. Only what the helper itself reports, its version and whether the skill was set up, waits for its answer. In the first try of the test the page let the person go on without the helper, and every call to it failed.

The section also shows the version, whether a newer one exists ("not checked yet" until a lookup has read it), and [what stays after removing it](#removing-it), also when no helper is found.

## The helper

A desktop extension for the Claude app: one `.mcpb` file attached to a GitHub release, installed with a double click and a confirmation. The app brings Node for it. It cannot be part of the plugin, because a page cannot reach a plugin's programs.

    helper/
      manifest.json      the names, the version, the tools below
      server.mjs         answers the app, checks every value
      boards.mjs         Greenhouse, Ashby and Lever: take a link apart, build an address
      requests.mjs       the request and state files
      company/           the company lookup skill's own scripts, copied at build
    tests/helper/

**Names are chosen once:** author `hjun-escape`, name `job-hunt-hq-helper`, shown name `Job Hunt HQ Helper`. The shown name becomes the address the page calls, so changing it would break every published tracker.

| Tool | Takes | Gives | The app asks first |
|---|---|---|---|
| `status` | nothing, or up to 40 tracker ids | its version, the newest one if a lookup has read it, and whether the skill was set up; for each id it knows, one word from the table above and a time | no |
| `company` | a name, or an employer id | candidates, or the public record with its source and date | no |
| `posting` | one job link | title, company, places, closing date, the text of the post, and beside each place what the board itself says of its country | no |
| `still_open` | up to 40 job links | for each: open, not listed any more, or could not check | no |
| `board_jobs` | 1 to 10 job boards | the open jobs of each: title, places, dates, without the posts' texts | no |
| `start_fill` | how many jobs, and 1 to 40 pairs of tracker id and link | the request's number, the ids it accepted, refused and replaced, or why nothing started | yes |

A page that asks `status` without ids learns only the versions and whether the skill was set up. The ids have a random part, so another page cannot guess them.

### Starting a session

`start_fill` first checks that the skill is there. The skill's setup writes its version to `~/job-hunt-hq-private/requests/skill.json`. If that is missing or too old, nothing starts and the page shows the step that is missing. Without this check, someone without the plugin would hand a list of links to a session that has none of the skill's safety rules.

It then takes each link apart, writes the accepted ids and rebuilt links to `requests/<number>.json`, and opens the Claude app through its own link, with that private folder and this text filled in, nothing more:

    /job-hunt-hq:fill-applications request 12

The request files are always in that folder, also when the person keeps their own files elsewhere. The skill's setup makes the folder, readable by its owner only. The helper never does.

- **The session is an ordinary one of the person's own.** It starts with their usual model and permission mode, which may be one that asks little. So the skill's own question, answered in the person's typed words, is what guards the forms, and never a permission prompt.
- **The newest press wins.** It replaces a request nobody has started, and the skill refuses the old number. So a second press always opens what the person just chose, and a closed session is no dead end. The jobs it replaced are back in the list at once. A double click counts once.
- **The page marks only the ids the helper says it accepted.**
- **"Open it again"** sends the same ids. While request 12 is untouched, the helper opens number 12 again and does not count a new start. Once it was taken, the answer is "already started" and nothing opens. "Copy the text" copies the whole line with its number.
- **The skill marks a request as taken as its very first step,** before it asks anything. The hour below therefore ends with Enter, not with the first answer.
- **A request ends** when the skill has saved the list in its own batch folder, and only then is it deleted. After that a new one can start. **"Start again" always makes a new request,** which counts as a start. The helper makes a new one for the same ids when the old request is more than an hour old and nobody took it, or when it was taken and an hour has passed without news. Before that, the same ids open the untouched request again or get "already started". If another session is still at work, the skill itself says so.
- **An hour after it was made,** a request nobody took is refused. Its file stays for fourteen days, so the page can say that it never started. After that it is deleted the next time the helper or the skill runs.

The skill's script writes one small state file per batch into `requests/`, with only ids, words and times. The helper reads nothing else of the skill's. It never opens the profile, the answers, the resumes or a batch.

### Its limits

- **`start_fill` takes no free text.** Unknown fields, titles, notes and folders are refused, so an order hidden in a job title goes nowhere. When a job goes with a certain resume, the page names the file by its code alone: exactly 64 signs of 0 to 9 and a to f, the SHA-256 of its contents. `status` can give back the code, size and name of the resume that was attached. The name is cut to 120 characters and only ever shown as text. Whether it is passed back at all is for the owner to decide before helper 2.
- **Links are taken apart and built again:** https, exact host, exact path. Whatever follows a `?` is dropped, except the board and the job number on Greenhouse's embed address, which are checked like the others. `start_fill` takes Ashby and Greenhouse. The lookups also take Lever. No address from the page is ever opened as it came.
- **It connects only to** `hjun-escape.github.io`, `boards-api.greenhouse.io`, `api.ashbyhq.com` and `api.lever.co`, and it starts at most one request a second at each job board. It opens no port and has no background service.
- **Programs are started with a fixed list of arguments,** never through a shell.
- **At most one start a minute and ten a day.** The page says when the next one is possible. The app may run two copies of the helper at once, so numbers and limits are claimed in the request folder and never counted in memory alone.
- **No packages, no updating itself.** The files in the release are the files in this repository. With a lookup it also reads the newest version number from a small new file on our public site, and the page then says that a newer helper exists.
- **It keeps little:** request and state files, readable by their owner only, and copies of the public dataset in the system's temporary folder, as the company lookup skill does.

**The job boards.** Lever's documentation says that published postings are open to others. Greenhouse and Ashby describe their addresses for an employer's own site, and we found neither a permission nor a ban for other readers. So the helper gives its own plain name, asks slowly, republishes nothing, and each service can be turned off. The README's privacy part names all four hosts and what each one can see.

### What we say at install

- It runs with the same access to your computer as you have. Claude does not fence it in.
- It can look up public pages and open a Claude session for jobs you chose. It cannot send an application.
- It works in the Claude app on the computer where it is installed. We have used every lookup from a private page that was open beside a Code session, and from the same page after it was moved away from the session. We have not tried a page that was opened without a session. In a web browser it does not work, and the buttons there give you text to copy.
- We do not promise that a tracker with the helper can be shared by a link that anyone can open.
- It cannot tell which page is calling. The Claude app may ask you when a page first uses the helper, but do not count on it. A page that may use it can use every lookup without another question. Such a page can also find out whether you looked up an employer, and sometimes when. So say yes only to a page you trust.
- Claude in your other sessions can see its tools too. The one that starts a session is marked so that Claude Code asks every time before it uses it. An ordinary chat may not ask. Either way a start only opens a session that waits for you.
- If you tick "Don't ask again", the app stops asking for that button, probably also after the page or the helper changes. We found no place to undo it.
- People you share the tracker with may be able to change its links. Check the address before you start.
- Whoever you let **edit** the tracker can change the page itself, and so use the helper as you. Give edit rights only to someone you would trust with that.
- Each filled form uses your Claude plan. Lookups do not.

`start_fill` carries the marker that makes Claude Code ask every time, for the point about your other sessions.

### Removing it

A short list in Settings and in the README, with the steps for each, in this order: a scheduled job, and only then its run record, because a job that still runs writes it again; the page's declaration of the helper and its notes in the tracker; the helper and its copies of public data; the private folder with any request and state files; the plugin together with `requests/skill.json`; and the app's "Don't ask again". For the last one we know no steps yet, and the list says so. Nothing is deleted by itself once the helper and the skill are no longer used.

**Its place in Anthropic's terms.** The helper opens the Claude app the person already has. It never sees or uses their sign-in. Anthropic's terms forbid other programs from handling Claude logins. By our reading this does not. That is a reading, not a ruling.

## The tracker page

- **Declaring the helper is optional.** `capabilities.json` stays the list everyone publishes with. Optional parts, the helper now and Gmail later, are small files of their own, and one command prints the whole list for the parts a person chose. A publish without the part removes it again, so the README says which command to use each time. Tests check each part and that the tools match the helper's.
- **"Copy for Claude"** copies the skill's name and the links, one per line, **built again by the shared rules, never the text in the field.** Pasted text counts as the person's own words, so a hostile line in a link field must not get in. A board's name can still be made of words. We accept that here, because the address is shown first and the skill asks before it types. No states come back that way, and the text under the button says so.
- **Below `profile`, in `profile/runs`,** lie the notes about handed-over jobs (`forms/<application id>`) and the run records below (`jobs/<job id>`). The rule of `profile` has been live since the first release and covers them, so no new rule is needed, and a test holds that. They stay out of backups, and older backups still load. A new version is always published to the tracker that is there, never as a second one: the texts to copy ask for its link, and for the parts it declares now.

## What the form filling skill needs

None of this is in its first plan, so it goes into the second one, and its design gets the same additions:

- `request <number>` as a way to give the list, next to pasted links and a tracker backup;
- marking a request as taken before the first question, refusing one that was replaced or that nobody took within an hour, and deleting it only after the list is saved;
- an optional tracker id for each job, and the state file with the words above, `stopped` included. `ready` is written only when the last comparison was clean, and a job set aside because it was sent, or may have been, keeps that word;
- its version in `requests/skill.json`, written at setup and kept current;
- keeping "sent" and "maybe sent" in the state files when it cleans up after fourteen days, so the tracker can still learn of them. A form that was begun and never reported on becomes "maybe sent" then, as in the skill's own rule. The files hold only an id, a word and a time.

## Recurring jobs

A stranger has none today, so nothing is shown until one is set up. Then the owner sees one quiet line per job, below the facts:

    Email check finished today at 08:13.
    Email check started today at 08:13 and has not finished.
    Email check could not read your mail today. Connect Gmail again in Claude.
    No word from Email check since Wed, Dec 23. A run was due yesterday
    by 09:00. Look at its runs in Claude.                 [I stopped this job]

The job itself writes the record: its title, when a run started and finished, one word for the result, when the next run should be finished, and its last fourteen runs. No email text, names or addresses go in.

- **The setup writes the first record,** with the time the first run is due. A job that never got going is then visible too.
- **It writes at the start and at the end,** also when it found nothing. Each run has its own number, and a finish closes only its own start. A later run that finished replaces the line about one that did not. If the same job runs on two computers, one that never starts is not noticed while the other is healthy.
- **The last line matters most.** Users report that their unattended Claude jobs broke this month, when the tools for writing to a page changed without notice. "I stopped this job" asks, then removes the record, unless the job has written since. A job that still runs simply writes a new one.
- **A line never looks healthy when it cannot know.** A start or a finish in the future, a next run that is not noted or is more than 40 days away, and a record that cannot be read each have a sentence of their own, with the same button.
- **Settings lists every recurring job** with the same way to remove its record, so a healthy job that was stopped does not have to be called silent first.
- **Until our own setup exists,** the README has two short texts: one for a Claude session that makes the first record, and one for the job's own instructions. Neither empties a record that is there.
- **The line shows no counts of mail.** What a mail check found has a line of its own on the dashboard, from the job mail design, where it can be opened. This line only says whether the job ran.

A job someone already runs that changes applications by itself should move to suggestions once the page can show them, and not before, or its findings would have nowhere to go. The maintainer has one. Until the email design is built it keeps working as today and only adds its run record, and even that only after asking.

## What the test showed

The sources disagreed on the base of this design, so a throwaway test came before any plan: a helper with two tools, a private page with made-up jobs, and a small scheduled job. The maintainer pressed the buttons on 2026-12-25, on a Mac with version 20.3155.1 of the Claude app.

| Question | What we saw | What follows |
|---|---|---|
| Can a page be published with the helper declared, and does a press reach it? | Yes. The answer came back in 0.1 seconds. | The helper can be built. |
| In which views does it work? | Beside a Code session: yes. In Chrome: no. From the Artifacts list: not confirmed, because the press meant to show it came from the page that was still open beside the session. As its own Mac app and on a phone: not tried. | The install text names the views that work. |
| Can the page ask `status` when it opens, without a question each time? | After a press: yes, a tool marked as reading only was used without a question. By itself on opening: not seen, because the helper was not connected yet when the page opened. | The page asks on a visit to Settings or after a press. By itself on opening only while something is with Claude, and only if that turns out to work. |
| Does the session open with the whole text and the right folder? | Yes. All three starts went through. The text, the folder and the wait for Enter were noted once, for the session that was then run. | `start_fill` stays. |
| Does Enter run the skill with its number, and is Chrome ready? | Yes, once, with a small skill that lay in the test folder itself. The Claude in Chrome tools were listed in the session, and nothing was done with them. The session started in the person's own default permission mode. | See [Starting a session](#starting-a-session). That a skill from the plugin starts the same way in the private folder is tried first when helper 2 is built. |
| What does the app ask? | Whether the page may start it, all three times. It also asked about the folder, and saved its trust after each start. | As described above. |
| Can the page open the session by itself, without the helper? | Not beside a Code session: nothing opened. In a browser: not tried. | Without the helper we offer only "Copy for Claude". |
| Does "Copy for Claude" work? | Yes, in the app. Not tried in a browser or on a phone. | The text can also be selected by hand. |
| Can a scheduled job write its start and end to the page? | Yes, once, from a one-time task on this Mac with nobody present. | The line for recurring jobs can be built. A job in the cloud is tried before the email check relies on it. |
| Can the page still be shared? | Not settled. In Chrome the menu offers "Only people invited" and "Anyone with the link". Neither was used. In the app the maintainer noted "Uses connectors" as a reason against the public link. | We promise no public link for a tracker with the helper, and the install text says so. |

**Helper 1 in the app.** On 2026-12-27 the maintainer installed version 0.1.0 and used it from a private check page, with version 20.3155.1 of the Claude app. The page kept its own record of 20 steps, all from one opening.

| Question | What we saw | What follows |
|---|---|---|
| Does `status` go out by itself when the page opens? | Yes. The app then asked the person, once. The answer came after 4.3 seconds, a later one after 0.1. | The first call of an opening comes from a press. |
| Do the lookups work inside the app? | Yes, all of them, twice. Ten boards with 4,101 jobs took 4.3 seconds and 0.9 MB, one post less than a second, five links 3 seconds, an employer by name 1.3 seconds with the download and 0.5 without. | The page's waiting times are long enough. |
| Does a switch reach the helper without a restart of the app? | Yes. The app starts the helper anew when a setting changes. Four seconds later `status` named the board as off. | Nothing to add. |
| Does it work without a session beside the page? | The page was moved away from the session while it was open, and every lookup went on working. A page that was opened without a session was not tried. | The install text says both. |
| Where are the copies of public data? | In `/tmp/job-hunt-hq-<user number>`, made with the first lookup of an employer, for this user only. | The steps for removing them name the right folder. |
| Can a person remove it with the written steps alone? | Yes. The app removed the extension with its settings and ended the program at once, without a restart, and the one line in the Terminal removed the copies. What stays is the app's own log, which says when the helper started and stopped. No lookup stood in it. | The steps stay as they are. |

**Not tried,** and written here as the worse case:

- whether the app's question about the helper comes back at the next opening of the page, or after a new version of it, and what exactly it says. The tracker gets new versions often, so this is looked at when the tracker first has the helper;

- whether "Don't ask again" ends with a new version of the page or the helper;
- whether Claude Code really asks each time before it uses the start tool, and whether an ordinary chat does. The first rests on the documentation of the marker and is tried before helper 2 is released. The marker was on the test's start tool, and the page's own button worked with it;
- a scheduled job in the cloud, and a run stopped halfway;
- a skill that is not installed. The version check in `start_fill` covers someone who never set the skill up. It does not cover someone who removed or switched off the plugin and left `requests/skill.json` behind: a session would then open in the folder with the links and without the skill's rules. So the removal steps name the plugin and that file together, and this case is tried before helper 2 is released.

Anthropic's public page still says that a published page cannot call local servers, while a Claude Code maintainer's reply of 2026-12-25 and this test say it can. **The feature is new and can be switched off,** so "Copy for Claude" stays for every button that starts work.

## Order of building

1. **The test.** Done on 2026-12-25.
2. **Without the helper:** the line for recurring jobs with the texts that make a job write its record. "Copy for Claude" comes with the lookups, and for forms once the form filling skill can take a list.
3. **Helper 1, lookups only:** `status`, `company`, `posting`, `still_open`, and `board_jobs` for the new jobs list. Tried in the app on 2026-12-27. One point is left open: a page that is opened from the Artifacts list with no session. No Claude, and little at risk: they read public pages, although a job board does see which jobs someone asks about. It proves the path before anything private uses it. The file with the newest version number goes on our public site in the same step.
4. **Helper 2:** `start_fill` and the way back, after the form filling skill has passed a small real batch. Everyone installs the new file and publishes the tracker again.

Buttons go in after the dashboard's new look and the lost-typing fix, since both change the same pages.

## Designs that follow

Each is its own piece of work, in this order unless the maintainer says otherwise:

1. **Add jobs from a list** (page): new records only, a check for doubles, Undo. Finding jobs ends here, so it comes first. "More jobs at this company", through the helper, belongs to it.
2. **Messages** (page): one panel for thank-you notes, follow-ups, referrals, replies and withdrawals. Copy, then "I sent it".
3. **Check email** (page): first a pasted email, then Gmail with a press to record, then every morning. Before Gmail is added, that design must answer one question: someone with edit rights can change the page, and could then read the owner's mail through it.
4. **Resumes** (page, and later the helper for many jobs at once, which needs a new tool and a new version): keep the version that was sent, a list of confirmed facts, a check against a job, then fitting.
5. **Find jobs** (helper): which employers with a sponsorship record have an open job board, and what fits there. It needs a new part of the public dataset.

## How we know it works

- Helper tests feed it hostile input: look-alike hosts, links with odd characters or line breaks, unknown fields, too many jobs, a wrong count, a double press, the same request opened again, a replaced, a taken and an expired request, one job in several batches, a missing and an old skill. Tools, fields, labels and names are pinned by a test. Two copies started together make one request, and a message holding the rare line separator U+2028, which pasted text can contain, still gets its answer.
- A test proves the helper reads and writes only in `requests/` and its own copies of the public dataset, and calls no host outside its four.
- The page is tested with the helper connected, missing, not connected at first and there on a later try, installed but in the wrong view, too old, refused by the person and slow; as an owner, an editor and a viewer; and with every word in the state table, an unknown one included.
- "Mark applied" is tested on jobs that moved on, were closed, were deleted or got another link meanwhile, and when one of several writes fails. The hand-over note is tested on a second computer, after a lost session, and after three weeks away.
- The link rules are one set of examples, run against the page, the helper, the skill and the copied text.
- By hand, once per release: install on a clean Mac account, fill two made-up jobs from press to "Mark applied", then remove everything using only the written steps. The first release has no forms: there it is one lookup of each kind.

## Left to the builder

How the shared link rules are kept in one place, the exact error texts, the layout of the list and the Settings section, the shape of the records in `profile/runs`, and how a state file is written safely while the helper reads it.

## Calls made while writing

- **Lookups come before form filling in the helper,** because the form filler does not exist yet and lookups risk little.
- **The helper may run plain lookups without starting Claude.** It is faster and uses none of the person's allowance.
- **Forty jobs per request, one start a minute and ten a day** are our own limits, and guesses.
- **The newest press wins,** where most tools would refuse a second one.
- **Recurring jobs suggest and never change an application.**
- **The dashboard line for forms stands below the facts,** apart from "Easy to forget".
- **Mac first.**
- **Notes and run records stay out of backups.**
