# Job Hunt HQ

Keep every job application on one private page that tells you what to do today. A second part, which you can use on its own, answers which employers in the US and Canada have sponsored foreign workers.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img src="docs/images/dashboard-light.png" alt="The dashboard: two tasks for today, three late steps, and interviews of the next seven days, in your own time and, where it differs, in the local time of the interview." width="1280">
</picture>

*Example data: the companies are real, but the jobs, people and dates are made up.*

- **Know what to do today.** The dashboard shows deadlines, late steps, people to contact and interviews, and one click marks a step done.
- **Never mix up an interview time.** You see your own time and theirs, and a warning when two interviews are at the same time.
- **Apply in several countries at once.** It starts with Canada, the United States and Korea, including Korean hiring tracks (공채, 수시). You can change the countries, stages, job boards and other lists in Settings, and note for each company and country whether it sponsors visas.
- **Write with Claude.** It drafts answers from the ones you saved, your job history and the job description, and only when you click.
- **Keep it to yourself.** The tracker is an artifact: a web page that Claude hosts in your account. It is private until you share it.

It is free and open source.

## Get your own tracker

You need [Claude Code](https://code.claude.com/docs) with a paid Claude plan ([Pro, Max, Ultra, Team or Enterprise](https://code.claude.com/docs/en/artifacts)), and [Git](https://git-scm.com) and [Node](https://nodejs.org) on your computer. We test with Node 24.

1. Open Claude Code in a folder of your choice and paste this:

   ```text
   Clone https://github.com/hjun-escape/job-hunt-hq and run npm install and npm run build in it.
   Then publish dist/index.html as a new artifact, with dist/app.js and dist/app.css
   as app.js and app.css, and the capabilities in capabilities.json.
   ```

2. Open the link that Claude gives you. The page is empty and private to you.
3. Press **Add job**. Your home timezone comes from your browser, and you can change it under **Settings**.

**Want to look first?** Paste this instead:

```text
Clone https://github.com/hjun-escape/job-hunt-hq, run npm install and npm run dev in it,
and tell me when I can open http://localhost:5173/dev.html.
```

That copy is only for trying things out. It starts empty, your records stay in that browser, files you upload are gone when you reload, and the Claude buttons give a sample text. Ask Claude to stop it before you build the real one.

**Want to give a friend a tracker?** Send them this page, not the link to your own: whoever you share your tracker with sees your applications.

## Use it from Claude Code

Ask Claude Code which US and Canadian employers have sponsored foreign workers, and it answers from the [public dataset](#data) below, with the date and the source. You need Node 18 or later. You do not need the tracker, an API key or another account.

    /plugin marketplace add hjun-escape/job-hunt-hq
    /plugin install job-hunt-hq@job-hunt-hq

Then ask in your own words: "Does Databricks sponsor visas?", "Who hires data engineers on H-1B in Seattle?" or "Compare Stripe and Databricks". The answer to the first one, from the data built 2026-12-21:

> **Yes, Databricks has sponsored foreign workers in the US, and its filings are rising.** In Canada the data shows very little.
>
> - **H-1B and similar visas (LCA):** 650 certified filings in fiscal 2026 (October 2025 to September 2026), up 71.5% from 379 in fiscal 2025. At least 337 were for software engineers. The San Francisco metro area had at least 170, Seattle at least 147 and San Jose at least 135. Median offered pay, using the lower end of a range, was 164,000 USD a year.
> - **Green cards (PERM):** 185 certified filings in fiscal 2026, up 63.7% from 113.
> - **Canada (LMIA):** the data has nothing for 2025, and 3 approved positions in the first half of 2026. Many Canadian work permits need no LMIA, so this says little.
>
> The US figures are past filings, renewals included: steps toward a visa or green card, not approvals. A positive LMIA is not a work permit, and the list counts positions later cancelled. None of this shows whether the company will sponsor you.
>
> Source: [the Databricks file](https://hjun-escape.github.io/job-hunt-hq/data/v1/companies/databricks.com.json)

It covers the United States and Canada only, and it is not legal advice.

**Privacy:** the lookup script contacts one site, `hjun-escape.github.io` (GitHub Pages), to download files of the dataset. As with any download, GitHub can see your IP address and which files are requested: `meta.json` (the data's date, labels and notes) for every lookup, the whole name index when you ask about a company, and the file of each company or role you look up. The script sends nothing else, not even the name you typed. Copies of the files are saved in your system's temporary folder and reused for a day. The script does not delete them, so they stay until your system clears that folder. A copy older than a day is used only when the site cannot be reached, and the answer says so.

## Features

This is what the tracker has, page by page.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" alt="The board view of the applications: a column for each stage, here from Saved to Online assessment, with a card for each job." width="1280">
</picture>

*Example data again.*

- **Dashboard:** what to do today, what is late and what is next, with one click to mark a job applied, a step done or a person contacted, and Undo; the next interviews, in your own time zone and in the interview's; what is easy to forget; and how far applications get, overall or by channel or resume version.
- **Applications:** a table with a column chooser and filters for country, status, tier (A, B or C), channel (where you found the job), sponsorship and tag, a board view you can drag cards on (or move with the "Move to" select), or a flow view that shows how your jobs started, how they moved from stage to stage and where they ended, and saves it as a picture; an "Add job" button on every page; a page for each job, where Claude can draft answers and pull the requirements out of the job description.
- **Companies:** a list of companies with their applications and a note for each country on whether they sponsor visas.
- **Contacts:** recruiters, referrers, interviewers and references, with follow-up-due tracking and referral status.
- **Interviews:** interview rounds grouped by upcoming and past, with scheduling and per-round prep checklists.
- **Assets:** resume and cover letter versions, grouped by kind, with file uploads, per-country targeting and a screen rate showing what share of applications using a resume reached the Screening stage.
- **Answers:** reusable answers, STAR stories and email templates, searchable by kind, theme and language, with a "Tailor with Claude" action to draft a new one.
- **Prep:** coding, system design and behavioral prep items with pattern, difficulty and confidence tracking.
- **Profile:** a form-fill sheet (identity, links, education, employment, salary, work authorization, voluntary self-identification) with copy-to-clipboard sections.
- **Settings:** home timezone, exchange rates, priority weights, pick-list editing, a JSON backup download and restore (merge or replace), a per-collection CSV export, a storage meter, and a reset-to-defaults action. Restores report how far they got if storage refuses a document.
- **Search:** one search box that finds companies, applications, contacts and answers at once.

## AI drafting

Claude drafting (answer drafts and job-description requirement extraction) is only available inside the claude.ai artifact viewer. Every call happens on an explicit click; nothing is sent in the background. The first call in a session asks for your consent, and each call spends the viewer's own Claude usage, not a separate account. Prompts include the question, the job description, any bank answers you've ticked, and an optional background summary built from your employment history and links; they never include your contact details, your self-identification answers or the sensitive note field. Draft is disabled when the prompt would exceed Claude's input limit, and drafting again asks before replacing text you edited.

## Your data

Everything you enter lives in your own artifact's database and file store, never in this repository. Backups are JSON files you download from Settings. The profile is for filling in application forms; keep government ID numbers out of it and note where the documents are instead.

## Sharing

An artifact is private until you share it, and keeping it private is the safe default. People you share it with can look at everything except the private pages, and change nothing.

- **What stays private:** contacts, assets (resume records), answers and the profile are visible only to you and Editors. Their tabs are hidden for everyone else, and the server returns nothing for those records.
- **What everyone it is shared with can see:** everything else, including free text on those records: application notes and next actions, and interview notes, meeting links and interviewer names.
- **What they can change:** nothing. The server refuses it, whatever they try, and the page hides or switches off the buttons and fields for it, the ones that ask Claude included. Long texts can still be reached with the keyboard, scrolled and copied. A line above each page and in each open record says why nothing can be changed.
- **To let somebody change records,** make them an Editor. Editors then see the private pages too.

**A copy that is already online needs the new rule.** The rule is the one with the path `""` in `capabilities.json`. A copy that was put online without it does not get it by itself: everybody who can open that copy can change and delete its applications, companies, interviews, prep items and settings. A copy from before version 0.3.4 also leaves contacts, assets, answers and the profile open. Until the rule is in place, you can turn sharing off, so that nobody but you can open the tracker. Not sure which one you have? Do step 4 first. To put the rule in place:

1. Get the new version: run `git pull` and `npm install` in your clone of this repository.
2. Stop `npm run dev` first if it is running, because it writes its own builds into the same folder. Then run `npm run build`.
3. Ask Claude Code to put it online under the same link as before, for example: "Publish dist/index.html to my tracker at this link, as a new version of it, with dist/app.js and dist/app.css as app.js and app.css, and the capabilities in capabilities.json." Give it the link. A new link would be a second, empty tracker, and the old one would stay open to changes.
4. Ask Claude Code to read back the rules of the tracker that is online, for example: "Show me the database rules of my tracker at this link, as they are online now." Check that the one with the path `""` says `"write": "admin"`. The page cannot show you this: its buttons are gone or off for a viewer with the rule and without it, and the version number does not tell either. If you turned sharing off, you can turn it on again now.

Preview what a viewer sees locally at `dev.html?viewer`. It has the records you entered at `dev.html`, and its storage follows the rules in `capabilities.json`: it does not hand out what they hide, and it refuses a change that they do not allow.

## Data

This repository also builds a public company dataset: which US and Canadian employers have sponsored foreign workers, from the US Department of Labor's LCA and PERM disclosure files and Canada's positive LMIA employers list, plus hand-written profiles of companies (mission, values, application rules, hiring process, reported waiting periods), each fact with its sources. It covers the three most recent complete years and the current year to date (US fiscal years run October to September; Canada uses calendar quarters). The build publishes static JSON files that anyone can read:

    https://hjun-escape.github.io/job-hunt-hq/data/v1/

`v1` only ever gains fields; a breaking change would be published as `v2` alongside it.

### Files

| Path under `data/v1/` | What it holds |
| --- | --- |
| `meta.json` | Schema version, build time, the years covered, the source files (with checksums), totals, warnings, the caveats and licences below, and display labels for every role id and place key used. |
| `index/<A to Z, or 0>.json` | The search list, split by the first letter of the normalised name (`0` for anything else). Each entry has `id`, `name`, `also` (other names), `c` (countries), `h` (a headline count for sorting) and, for profiled companies, `p`. |
| `index/profiles.json` | The profiled companies only. |
| `companies/<domain>.json` | A profiled company: its profile, the legal names its filings were made under, and its sponsorship. |
| `employers/<us or ca>/<3 characters>.json` | Employers without a profile, keyed by id. The file name is characters 4 to 6 of the id, so `us-1a2b3c4d5e` is in `employers/us/1a2.json`. |
| `reverse/<us or ca>/<role>.json` | The top 50 sponsors of one role in each place, for the latest complete year (LCA for the US, LMIA for Canada), ranked by filings (US) or positions (Canada). |
| `report.json` | The largest sponsors without a profile, and possible matches for existing profiles. |
| `schema/profile.json` | The JSON Schema of a profile file. |
| `helper.json` | The newest released version of the [helper](helper/README.md), a small program for the Claude app. |

The shard is the first letter of the name after `normalizeName` (in `pipeline/normalize/names.ts`): accents removed, upper-cased, punctuation dropped and a leading "THE" removed. A name that then starts with anything other than A to Z, such as a digit or a non-Latin letter, is in `index/0.json`.

A profiled company's id is its website domain, such as `google.com`. Any other employer's id is `us-` or `ca-` and 10 hexadecimal characters, the same in every build. A `us-` id is a short hash of the employer's FEIN (its federal tax ID); a filing without a FEIN is hashed from the normalised name and state instead. A `ca-` id is a hash of the normalised name and province. The hash keeps URLs short but does not hide the FEIN, which the DOL files already publish. The published files never show the FEIN of an employer without a profile.

A yearly per-employer summary (`data/summary/<lca, perm or lmia>-<year>.csv` in this repository: id, name, region, filings and headline) is committed after each good build, so changes show in the history. Its `headline` is the headline described below, so for LCA and PERM it equals `filings`. A field that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is written with a leading apostrophe, so a spreadsheet never runs it as a formula.

### Reading the numbers

- Each program (`lca`, `perm`, `lmia`) has one block per year with filings. `total` covers the whole employer; `cells` break it down by role and place. `partial` marks the current year, and `through` says how far it goes (fiscal months for the US, quarters for Canada). `months` gives the headline per fiscal month (US) or quarter (Canada), and is left out when any entry is 1 or 2.
- The headline is certified filings for LCA and PERM, and approved positions for LMIA. The LCA trend and every LCA ranking (`h` in the index, the reverse files, `report.json`) use certified filings. `h` adds the latest complete LCA year's filings and the latest complete LMIA year's positions.
- One LCA can cover many positions (a single filing can cover dozens), so worker counts can far exceed filings. `workers` on an LCA total or cell counts positions, and the total splits them into new hires (`newHires`), changes of employer (`changeEmployer`) and continuing staff (`continuing`: renewals, changes for the same employer and amendments), as published detail. A `TOTAL_WORKER_POSITIONS` of 0 or blank counts as 1.
- DOL lists an LCA certified in one quarter and withdrawn in a later one again, as "Certified - Withdrawn", in the later quarter's file. Such a relisting is counted once, in the quarter it was certified (a case first listed before the years covered is not counted).
- Numbers below 3 are withheld. When any part of a group that adds up to a known total is 1 or 2 (the hire types, the wage levels, the program streams), the whole group is withheld. An employer with fewer than 3 filings in a year (approved LMIAs in Canada) shows only `tooFew` for that year.
- Pay (median and quartiles, rounded to the nearest 1,000) needs at least 10 salaries. It is the offered rate (the lower end of a range) made annual: hourly x 2,080, weekly x 52, bi-weekly x 26, monthly x 12. An annual figure under 15,000 or over 1,500,000, or an hourly rate over 1,000, is left out of pay but still counted as a filing.
- Breakdowns by role and place show filing counts and pay only: filings (and workers for LCA) and pay in the US, LMIAs and positions in Canada. Detailed counts (denials, withdrawals, hire types, wage levels, program streams) are per employer, on `total`.
- Breakdown cells do not add up to the total: the difference is filings in groups too small to show.
- A place key is a metro area (`cbsa:<code>` in the US, `cma:<code>` in Canada) or a state or province (`US-CA`, `CA-ON`; `US` or `CA` alone when it is unknown). A state or province key in a breakdown holds what is left over for that region: worksites outside the metro areas or not matched to one, plus counts under 3 inside a metro area, which are moved up. It is not a total for the region, and it does not say where in the region they are. Role `all` in a breakdown means roles too small to show on their own in that place; `all` on the total means everything. `meta.json` has a label for every other key; `all` has no label in `meta.json`.
- Connecticut worksites are placed in one of the state's metro areas only when the source file names a planning region. LCA files mostly do from the second quarter of fiscal 2026, and PERM files rarely do. The rest are at state level, so figures for Connecticut's metro areas are too low and cannot be compared between years.
- PERM starts at fiscal year 2025, the first year whose file uses the layout of the new form (ETA-9089); older files use a legacy layout.
- LMIA counts include positions that employers later cancelled.
- Other names (`also`) leave out filler typed into the trade-name field, such as "N/A", "SAME AS ABOVE" or "UNKNOWN", and any name holding an address: a part that starts with a house number, has a street word such as ST, PARKWAY or SUITE and no corporate word such as INC or LLC; a floor or suite on its own; a US state and ZIP; or a Canadian postal code. An address appended to an employer's name ("ACME LTD, 100 KING ST W, TORONTO") is removed from the name.
- US employers that look named after a person, including a practice in a person's own name such as "Jane Smith, P.C.", are left out, much as Canada's list leaves them out at source. A profile, or for less certain names at least 10 filings, brings one back. A name of two people joined by "and" or "&" ("John Doe and Jane Roe") counts as less certain in both countries; in Canada it needs at least 10 approved LMIAs.
- Trends compare the headline over the same period a year apart (full years, or the year to date against the same months a year earlier). A trend appears only when both years have a block with at least 3 filings (approved LMIAs in Canada) and the earlier one is not 0; a year-to-date trend also needs `months` in both years.
- The government source files themselves list every case. This dataset summarises them; it does not replace them.

### Caveats

The same words are stored in `meta.json`, so every consumer shows them:

- LCA: "A Labor Condition Application (LCA) is a step before an H-1B, H-1B1 or E-3 visa petition, not an approved visa. Counts are certified filings, renewals included. One LCA can cover many positions, so worker counts can far exceed filings."
- PERM: "A certified PERM labour certification is one step toward a green card, not the green card itself."
- LMIA: "A positive LMIA is not a work permit. The list counts positions later cancelled by employers and leaves out businesses whose names include a person's name."
- All: "These figures show past filings, not whether a company will sponsor you."

### Licences

- Company profiles: CC BY 4.0.
- US-derived tables: US government work, public domain.
- Canada-derived tables: Contains information licensed under the Open Government Licence – Canada.
- Canadian metro areas: Adapted from Statistics Canada, Geographic Attribute File (catalogue no. 92-151-X), 2021 Census. This does not constitute an endorsement by Statistics Canada of this product.
- US metro areas: US government works (OMB delineations and Census Bureau files), public domain.
- Code: MIT.

Details are in [DATA-LICENSE.md](DATA-LICENSE.md).

### Request or add a company

[Request a company](https://github.com/hjun-escape/job-hunt-hq/issues/new?template=request-company.yml) with the issue form, or write the profile yourself: [CONTRIBUTING.md](CONTRIBUTING.md) explains the file format and the checks.

## Develop

    npm install
    npm run dev        # http://localhost:5173/dev.html (localStorage-backed fake store)
    npm test
    npm run typecheck
    npm run build      # dist/index.html (artifact fragment) + dist/app.js + dist/app.css

## Publish

Artifact tool: `file_path: dist/index.html`, `files: {"app.js": "dist/app.js", "app.css": "dist/app.css"}`, `capabilities`: the object in `capabilities.json` (it restates every capability, because a non-empty declaration replaces the stored one).

Stop `npm run dev` before building to publish: its watcher writes development builds (unminified, with inline source maps) into the same `dist/` folder. After publishing, compare the live `app.js` with `dist/app.js` to confirm the production build went out.

## How it was built

- Spec: [`docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md`](docs/superpowers/specs/2026-09-11-job-hunt-hq-design.md)
- Dashboard as it is now: [`docs/superpowers/specs/2026-12-25-dashboard-calm-list-design.md`](docs/superpowers/specs/2026-12-25-dashboard-calm-list-design.md)
- Other designs: [`docs/superpowers/specs/`](docs/superpowers/specs/)
- Plans: [`docs/superpowers/plans/`](docs/superpowers/plans/), each built test-first with Claude Code and reviewed before merging. The project has more than 8,000 tests.

## License

MIT. See [LICENSE](LICENSE). The dataset's profiles and tables carry their own licences: see [DATA-LICENSE.md](DATA-LICENSE.md).
