# Job Hunt HQ Helper

A small program for the Claude app on a Mac. It looks things up for your [Job Hunt HQ](https://github.com/hjun-escape/job-hunt-hq#readme) tracker that the tracker page cannot reach itself: public job posts, and our public data about employers.

It only reads public pages. It cannot send an application, and it changes nothing in your tracker.

## What it does

| Tool | What you get |
| --- | --- |
| `company` | Which employers a name can mean, and what our public data says of one of them: its past filings to sponsor foreign workers in the United States and Canada, by year, with the most frequent roles and places and the pay offered on the American ones. For some companies we also have a profile: their mission and values, how they hire, their rules for applications, and how long to wait before you apply again, each with its source. |
| `posting` | One job post, from its link: title, places, closing date if there is one, and the text. |
| `still_open` | For up to 40 job links, whether each job is still listed. |
| `board_jobs` | The open jobs on up to 10 company job boards: titles, places and dates. |
| `status` | The helper's version, the newest version once a lookup has read it, and which job boards are turned on. This asks no site. |

It can read job posts on Greenhouse, Ashby and Lever, and nowhere else. European Lever boards, with links that begin with `jobs.eu.lever.co`, cannot be read.

The text of a post is copied from the web. Nobody has checked it.

### What the answers mean

- **`open`**: the job board still shows the job.
- **`not-listed`**: the job is not on the company's public list. It is probably closed. But an Ashby job that is shared only by its link can read so while it is still open.
- **`could-not-check`**: this says nothing about the job or the company. The board may not have answered, or the company may have moved to another one. Open the link and look yourself.

## Before you install it

- It runs with the same access to your computer as you have. Claude does not fence it in.
- It works in the Claude app, on the computer where you install it. It does not work in a web browser. We have used every lookup from a private page that was open beside a Code session, and from the same page after it was moved away from the session. We have not tried a page that was opened without a session.
- It cannot tell which page is asking. The Claude app may ask you when a page first uses the helper, but do not count on it. A page that may use it can use every lookup without another question. Such a page can also find out whether you looked up an employer, and sometimes when. So say yes only to a page you trust.
- Whoever you let **edit** your tracker can change the page itself, and so use the helper as you. Give edit rights only to someone you would trust with that.
- We do not promise that a tracker with the helper can be shared by a link that anyone can open.
- Claude in your other sessions can see its tools too.
- Lookups that the tracker page makes do not use your Claude plan.

## Install

**There is no file to download yet.** The first one comes out together with the buttons in the tracker that use it. Then:

1. Download the file `job-hunt-hq-helper-<version>.mcpb` from the [releases](https://github.com/hjun-escape/job-hunt-hq/releases). To check the file before you open it, see [Check the file](#check-the-file).
2. Double-click it. The Claude app opens and shows what you are about to install. Confirm it there.
3. Wait up to a minute. The app needs that long to connect it.
4. See whether it is connected: start a new chat in the Claude app and ask for the status of the Job Hunt HQ Helper. When it is, Claude finds the tool `status` and tells you the helper's version and which job boards are turned on. If Claude knows no such tool, wait a little and ask in another new chat.

The helper never updates itself. To get a newer version, download the new file and install it in the same way.

### Check the file

The file holds nothing but what is in this repository, and the same sources always give the same file. So you can build it yourself and compare the two. You need Git and Node 24. In the Terminal app, with the version of your file in place of `<version>`:

    git clone --branch helper-v<version> https://github.com/hjun-escape/job-hunt-hq.git
    cd job-hunt-hq
    npm ci
    npm run helper:build
    shasum -a 256 dist/job-hunt-hq-helper-<version>.mcpb ~/Downloads/job-hunt-hq-helper-<version>.mcpb

The last command prints a long number for each file. Install yours only when the two numbers are the same.

### Turn a job board off

In the Claude app, the settings of the extension have three switches: "Read posts on Greenhouse", "Read posts on Ashby" and "Read posts on Lever". Turn one off and the helper asks that service nothing.

## Privacy

### What leaves your computer

The helper connects to four sites and to nothing else. It gives each one its own name and version. This is what each can see:

| Site | What it can see |
| --- | --- |
| `hjun-escape.github.io` (our public data, on GitHub) | The internet address of your computer, and which files are downloaded: one about the data as a whole, the list of all names when you look for a name, and the file that holds the employer you pick. Never the name you look for. Every lookup, also one about a job post only, reads the small file with the number of the newest version there, unless its copy is less than a day old. |
| `boards-api.greenhouse.io` | The internet address of your computer, and which company's list or which post is asked for. |
| `api.ashbyhq.com` | The internet address of your computer, and which company's board is asked for. A board always comes as a whole, so Ashby does not see which post you mean. |
| `api.lever.co` | The internet address of your computer, and which company's list or which post is asked for. |

It starts at most one request a second at each job board. Each running copy counts by itself, and the Claude app can run two: one for pages and Code sessions, one for chats.

**Claude** gets the names and descriptions of the helper's tools, like those of any other tool. When Claude itself uses one, what it asked and the answer reach Claude too.

**The Claude app** asks Anthropic, each time a page wants to use the helper, whether that page may. The helper has no part in that.

### What stays on your computer

With the first lookup the helper makes a folder for copies of our public data: `/tmp/job-hunt-hq-` and your user number. It does not make it when it starts, and `status` does not make it either.

A copy is used again for a day. An older one is used when no new one could be downloaded, and the answer says so. The names of the copies can show which employers you looked up. A page that uses the helper can find that out too: an answer from a copy comes faster, and an old copy goes out with the time at which it was saved. The helper saves nothing else: no links, no posts and nothing from your tracker. It never deletes the copies.

## Removing it

1. In the Claude app, open Settings, then Extensions. Pick Job Hunt HQ Helper and remove it.
2. Delete the copies of the public data. Open the Terminal app, paste this line and press Enter:

       rm -r /tmp/job-hunt-hq-$(id -u)

   "No such file or directory" means that there are none.

If you also use the company lookup skill in Claude Code, its copies stay. They are in another place, your own temporary folder.

## Questions and problems

Write to us on the [issues page](https://github.com/hjun-escape/job-hunt-hq/issues). It is public, so leave out anything private. How to build the helper yourself is in [CONTRIBUTING.md](https://github.com/hjun-escape/job-hunt-hq/blob/master/CONTRIBUTING.md#changing-the-helper).
