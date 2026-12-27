# Helper 1, Lookups: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A small program for the Claude app that can look up a company, read a job post from its link, say which saved jobs are still listed, and list the open jobs of a company's board.

**Architecture:** One desktop extension without packages. `server.mjs` wires together a line protocol, five tools, one door to the network, and pure functions that take links apart and read what job boards answer. The company lookup is the plugin's own code, copied in when the file is built.

**Tech Stack:** Node (the app brings version 24), plain `.mjs` files with JSDoc types, Vitest 2.1, jszip 3.10.2 (already a dev dependency) to pack the file.

**Spec:** `docs/superpowers/specs/2026-12-25-local-helper-design.md`, order of building, step 3.

## What this plan covers

The design's step 3 has two halves that share no files. This plan is the first: the helper itself, the file with the newest version, and a check by hand in the app. The second half, the buttons and the Settings section in the tracker, is planned after the lost-typing fix and the new dashboard look are merged, because both change the same pages.

**The two open points of step 3** are whether the helper answers from the Artifacts list, and whether the page may ask `status` by itself. The design wants them settled first. This plan settles them last, in Task 8, and that departs from the design. Both change only the tracker's half, so nothing built here depends on them, and the maintainer installs once instead of twice.

**No GitHub release here.** It is made when the buttons ship. Until then a stranger would install something with nothing to press.

## Global Constraints

- Names: author `hjun-escape`, name `job-hunt-hq-helper`, shown name `Job Hunt HQ Helper`. First version `0.1.0`.
- It connects only to `hjun-escape.github.io`, `boards-api.greenhouse.io`, `api.ashbyhq.com` and `api.lever.co`, over https, without following redirects. Each running copy starts at most one request a second at each job board. That is also what every text says, never that a board receives at most one a second: opening a connection takes time, so the first two can arrive a little closer together.
- No packages, no port, no child process, no updating itself. Nothing is read, written or requested when the helper starts, except its own files.
- It writes only copies of the public dataset, through `plugin/skills/company-lookup/scripts/data.mjs`.
- "A closed board, a failed request and a company that moved to another board all read 'could not check', never 'closed'."
- Every answer to a tool call is a normal result with one word in `outcome`. `isError: true` is only for arguments the helper refuses and for its own faults. A JSON-RPC error never answers `tools/call`: the app would restart the helper and drop every other call.
- Nothing but protocol messages goes to standard output. Notes for developers go to standard error, without links, names or post text.
- Every `helper/*.mjs` starts with `// @ts-check`. Types from another file come in with `/** @import { Site } from "./boards.mjs" */`. Test files start with `// @vitest-environment node`.
- Made-up companies only: Sable Media, Clover Legal, Oakline, Fernway, Tidewater, Sample Bank. No real employer in any new file, except the names that the public dataset's samples in `tests/plugin/samples` already hold. Real boards are asked only in Tasks 7 and 8, by hand.
- No em dashes. Comments and docs in short plain sentences. Commits: `type(scope): what it does`, no co-author line, the noreply address.
- No push, pull request, merge or release without the maintainer's word.

## Review Focus

1. A company that left its job board. Greenhouse and Lever then answer "Job not found" and "Document not found", word for word as for a closed job. The person must read "could not check" (Task 5).
2. A board that answers but lists nothing. That happens when a company moved or stopped using it. "Could not check" as well (Task 5).
3. Links as people paste them: `/application`, `/apply`, a tracking tail, a capital letter, a space in the board's name, a space around the link (Task 2).
4. A slow or huge board: Lever took up to 27 seconds, one Ashby board is 14.5 MB, one post holds a picture as 350,000 characters of text. What was already answered must not be lost when time runs out (Tasks 4 and 5).
5. A post made to hang the helper, such as a million `<` or a million spaces. The app sees a helper that does not answer `ping` as lost (Task 4).

## Decisions made here

- **`status` takes nothing yet.** The design's ids and "was the skill set up" need files that only helper 2 and the form filling skill write. The page must read a missing field as "cannot say". `status` also lists the tools and the job boards that are on, so that a button can ask "can you do this?" and need not compare versions.
- **European Lever links** (`jobs.eu.lever.co`) read "could not check". They need a fifth host, `api.eu.lever.co`, and the approved design names four.
- **Links that name no board** also read "could not check": a Greenhouse embed link with only `token=`, `gh_jid` on an employer's own page, `grnh.se`.
- **The company's name comes only from Greenhouse.** Ashby and Lever give none, so `company` is missing there and `board` holds the name in the link. The page must not show it as the company's name.
- **A closing date is rare.** Only Greenhouse has one, on 9 of 22,124 posts we counted.
- **The helper never works out a country.** It passes on each place as the board writes it and, beside it, what the board itself says of the country. The tracker has the one reader of places (`placeCountry.ts`), measured on 2,073 real texts. A second one in the helper gave about sixty wrong answers in the last review, and the tracker's gives none of them (Task 5a).
- **`board_jobs` sends its rows once,** as data, with one sentence as text. Twice they could pass the 4,000,000 bytes the app takes.
- **Each job board can be turned off** by the person, in the extension's own settings in the Claude app.
- **An Ashby job that is shared only by its link** may read `not-listed` while it is open. Ashby has such jobs, and we saw none in 3,723 answers. So `not-listed` always means "not on the company's public list", in the README, in the tool's description and later on the page.
- **The once-a-second rule counts in each running copy. This departs from the design,** which promises one request a second to each board and says that limits are never counted in memory alone. A shared count needs a file and a lock, and this helper has no request folder yet. The app runs one copy for pages and sessions and one for chats, so only both at once can ask twice a second. By approving this plan the maintainer accepts that for helper 1.

## Files

    helper/
      manifest.json    names, version, tools, the three switches
      server.mjs       starts it: the only file that touches stdin, stdout, fetch and helper/company
      protocol.mjs     messages in, messages out
      tools.mjs        the five tools: texts, checks of arguments, answers
      company.mjs      the company lookup and the newest version, on top of the plugin's code
      jobs.mjs         which requests to make for a link or a board, and what the answers mean
      read.mjs         one post or one list as a board gives it, turned into plain fields
      visible.mjs      takes out what nobody can see (from feat/visible-text)
      boards.mjs       the link rules and the addresses of the job boards
      web.mjs          the only door to the network
      README.md        installing, privacy, limits, removing
    scripts/build-helper.mjs   dist/helper/ and dist/job-hunt-hq-helper-<version>.mcpb
    scripts/try-helper.mjs     asks the built helper one thing from a terminal
    site-static/helper.json    the newest released version
    tests/job-links.json       one set of examples for every program that reads links
    tests/helper/*.test.ts

---

### Task 1: The company lookup answers other programs

**Files:**
- Modify: `plugin/skills/company-lookup/scripts/lookup.mjs` (`parse`, `run` and the last lines), `plugin/.claude-plugin/plugin.json`
- Test: `tests/plugin/lookup.test.ts`, `tests/plugin/manifest.test.ts:67`

**Interfaces, produced:**

```js
/** One lookup without the command line. It prints nothing and leaves the exit code alone. */
export async function answer(asked, options)
// asked: { command: "find" | "company" | "who" | "terms", words: string[], role?: string, place?: string }
// options: { baseUrl?: string, fetch?: Fetch, dir?: string, now?: () => number }
// resolves to the object the command prints; rejects as the command fails
export function failureOf(error)   // { exitCode: 1 | 2, body: { error: string, message: string, ... } }
```

- [ ] **Step 1: Write the failing tests** in `tests/plugin/lookup.test.ts`, with the file's own test server and folder:

```ts
describe("as a module", () => {
  const from = () => ({ baseUrl: base, dir: tmp });

  it("gives another program what the command prints", async () => {
    const { answer } = await import(SCRIPT);
    for (const args of [["find", "databricks"], ["company", "databricks.com"]]) {
      const { savedAt, ...printed } = await ok(...args);
      expect(await answer({ command: args[0], words: args.slice(1) }, from())).toMatchObject(printed);
    }
  });

  it("checks a request that did not come through the command line, before any download", async () => {
    const { answer, failureOf } = await import(SCRIPT);
    for (const asked of [
      { command: "constructor", words: [] },
      { command: "find", words: [] },
      { command: "find", words: ["  "] },
      { command: "company", words: [] },
      { command: "company", words: ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"] },
      { command: "company", words: ["../meta"] },
    ]) {
      const failure = await answer(asked, from()).then(() => null, failureOf);
      expect(failure).toMatchObject({ exitCode: 2, body: { error: "usage" } });
    }
    expect(requests).toEqual([]);
  });

  it("does not listen to JHH_DATA_URL", async () => {
    const { answer } = await import(SCRIPT);
    const asked: string[] = [];
    const fetch = async (url: string) => (asked.push(url), new Response("{}", { status: 404 }));
    process.env.JHH_DATA_URL = base;
    try {
      await answer({ command: "find", words: ["x"] }, { dir: tmp, fetch }).catch(() => {});
    } finally {
      delete process.env.JHH_DATA_URL;
    }
    expect(asked).toEqual(["https://hjun-escape.github.io/job-hunt-hq/data/v1/meta.json"]);
  });

  it("still prints when it is started through a linked folder", async () => {
    const link = join(tmp, "linked");
    await symlink(dirname(SCRIPT), link);
    const { stdout } = spawnSync(process.execPath, [join(link, "lookup.mjs")], { encoding: "utf8" });
    expect(JSON.parse(stdout).error).toBe("usage");
  });
});
```

In `manifest.test.ts` the pinned plugin version becomes `"0.1.1"`.

- [ ] **Step 2: Run** `npx vitest run tests/plugin`. Expected: the first three new tests and the version test fail, the first with "answer is not a function". The fourth passes already. It guards the last lines that Step 3 changes.
- [ ] **Step 3: Implement.** The checks that `parse` makes on a finished request (known command, words, both `who` flags) move into a function that `answer` calls too. `JHH_DATA_URL` is read only by `run`. A name of only spaces is a new check. The program runs only when it is the file that was started: `realpathSync(process.argv[1])` is `fileURLToPath(import.meta.url)`. When `process.argv[1]` is missing or is no file, it was not started, and that is never an error. The file keeps its rule of no `?.`, no `??` and no top-level await. `Failure` and its codes stay in this file, because a test reads them from its text. Raise the plugin to `0.1.1`.
- [ ] **Step 4: Run** `npx vitest run tests/plugin` and `npm run typecheck`. Expected: all pass, the old 90 tests of the command unchanged.
- [ ] **Step 5: Commit** `feat(plugin): let other programs use the company lookup`.

### Task 2: One set of link rules

**Files:**
- Create: `helper/boards.mjs`, `tests/job-links.json`
- Test: `tests/helper/boards.test.ts`

**Interfaces, produced:**

```js
/** @typedef {"ashby" | "greenhouse" | "lever"} Site */
/** @typedef {{ site: Site, board: string, id: string, job: string, page: string }} JobLink   `board` is encoded as in the link */
/** @typedef {"not-supported" | "linkedin" | "no-job" | "no-board" | "region"} LinkProblem */
export function readLink(text)        // JobLink | { problem: LinkProblem }
export function jobUrl(link)          // the address of one post; null for Ashby, which has none
export function boardUrl(link)        // the address that shows what the board lists
```

- [ ] **Step 1: Write the examples.** `tests/job-links.json` is a list of rows `{ "link", "job", "page" }` or `{ "link", "problem" }`. The form filling skill and the tracker page will run the same file, so a row is never changed to suit one program. `U` stands here for `0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d`; the file has it written out.

| Link | `job` | `page` |
|---|---|---|
| `https://jobs.ashbyhq.com/sablemedia/U` | `ashby/sablemedia/U` | the same |
| `https://jobs.ashbyhq.com/sablemedia/U/application?embed=true&utm_source=x` | `ashby/sablemedia/U` | `https://jobs.ashbyhq.com/sablemedia/U` |
| `https://jobs.ashbyhq.com/Sable%20Media/U/` | `ashby/sable%20media/U` | `https://jobs.ashbyhq.com/Sable%20Media/U` |
| `HTTPS://Jobs.AshbyHQ.com/Sable.Media/` + `U` in capitals | `ashby/sable.media/U` | `https://jobs.ashbyhq.com/Sable.Media/U` |
| two spaces and a line break around the first link | `ashby/sablemedia/U` | `https://jobs.ashbyhq.com/sablemedia/U` |
| `https://boards.greenhouse.io/cloverlegal/jobs/4012345` | `greenhouse/cloverlegal/4012345` | `https://job-boards.greenhouse.io/cloverlegal/jobs/4012345` |
| `https://job-boards.greenhouse.io/Clover_Legal/jobs/4012345/?gh_jid=4012345#app` | `greenhouse/clover_legal/4012345` | `https://job-boards.greenhouse.io/Clover_Legal/jobs/4012345` |
| `https://boards.eu.greenhouse.io/cloverlegal/jobs/4012345` | `greenhouse/cloverlegal/4012345` | `https://job-boards.eu.greenhouse.io/cloverlegal/jobs/4012345` |
| `https://job-boards.anz.greenhouse.io/cloverlegal/jobs/4012345` | `greenhouse/cloverlegal/4012345` | the same |
| `https://boards.greenhouse.io/embed/job_app?gh_src=a&token=4012345&for=cloverlegal` | `greenhouse/cloverlegal/4012345` | `https://job-boards.greenhouse.io/cloverlegal/jobs/4012345` |
| `https://jobs.lever.co/OakLine/U/apply?lever-source=x` | `lever/OakLine/U` | `https://jobs.lever.co/OakLine/U` |
| `https://jobs.lever.co/oakline%20/U` | `lever/oakline%20/U` | the same |

| Link | `problem` |
|---|---|
| `https://boards.greenhouse.io/embed/job_app?token=4012345` | `no-board` |
| `https://jobs.eu.lever.co/oakline/U` | `region` |
| `https://www.linkedin.com/jobs/view/4012345`, `https://ca.linkedin.com/jobs/view/4012345` | `linkedin` |
| `https://jobs.ashbyhq.com/sablemedia`, `https://job-boards.greenhouse.io/cloverlegal`, `https://jobs.lever.co/oakline` | `no-job` |
| `https://jobs.ashbyhq.com/sablemedia/U/application/more`, `https://jobs.ashbyhq.com/a/../U`, `https://jobs.ashbyhq.com/sable%2Fmedia/U`, `https://jobs.ashbyhq.com/sable%252Fmedia/U`, `https://job-boards.greenhouse.io/clover.legal/jobs/4012345`, `https://job-boards.greenhouse.io/cloverlegal/jobs/04012345`, `https://boards.greenhouse.io/embed/job_app?for=a&for=b&token=4012345`, `https://boards.greenhouse.io/embed/job_app?for=a%2Fb&token=4012345`, `https://boards.greenhouse.io/embed/job_app?for=a&token=1&token=2`, `https://jobs.lever.co/../U`, `https://jobs.lever.co/%20/U`, `https://jobs.lever.co/oakline/U/thanks`, `https://jobs.lever.co/` + 101 letters + `/U` | `no-job` |
| `https://careers.fernway.example/jobs?gh_jid=4012345`, `https://grnh.se/ab12cd`, `http://jobs.ashbyhq.com/sablemedia/U`, `https://jobs.ashbyhq.com.fernway.example/sablemedia/U`, `https://jobs.ashbyhq.com./sablemedia/U`, `https://jobs.ashbyhq.com:8443/sablemedia/U`, `https://jobs.ashbyhq.com@fernway.example/sablemedia/U`, `https://jobs.ashbyhq.com\sablemedia\U`, the first link with a line break inside, the first link with a Cyrillic `а` in the host, `javascript:alert(1)`, an empty text, the first link followed by 2,000 letters | `not-supported` |

- [ ] **Step 2: Write the failing test:**

```ts
it.each(rows)("reads $link", ({ link, problem, job, page }) => {
  const read = readLink(link);
  if (problem) return expect(read).toEqual({ problem });
  expect(read).toMatchObject({ job, page });
  expect(readLink((read as JobLink).page)).toEqual(read);       // building a link again changes nothing
});

it("refuses what is not text", () => {
  for (const value of [undefined, null, 5, {}, ["https://jobs.ashbyhq.com/a/b"]]) {
    expect(readLink(value as any)).toEqual({ problem: "not-supported" });
  }
});

it("builds the job boards' addresses", () => {
  const at = (link: string) => { const l = readLink(link) as JobLink; return [jobUrl(l), boardUrl(l)]; };
  expect(at("https://job-boards.eu.greenhouse.io/cloverlegal/jobs/4012345")).toEqual([
    "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs/4012345",
    "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs",
  ]);
  expect(at(`https://jobs.ashbyhq.com/Sable%20Media/${U}`)).toEqual([
    null,
    "https://api.ashbyhq.com/posting-api/job-board/Sable%20Media",
  ]);
  expect(at(`https://jobs.lever.co/OakLine/${U}`)).toEqual([
    `https://api.lever.co/v0/postings/OakLine/${U}`,
    "https://api.lever.co/v0/postings/OakLine?mode=json&limit=1",
  ]);
});
```

- [ ] **Step 3: Run** `npx vitest run tests/helper`. Expected: FAIL, `helper/boards.mjs` does not exist.
- [ ] **Step 4: Implement** `helper/boards.mjs`. Trim the text, then check it as text and never with `new URL`, which repairs hostile links: line breaks vanish, `\` becomes `/`, `/a/../b` is resolved. The rules, in this order:
  - At most 2,000 characters after trimming, only `!` to `~`, no backslash, and `https://` + letters, digits, dots and hyphens + `/`. Anything else is `not-supported`. The host is compared in small letters with a fixed list.
  - LinkedIn's hosts give `linkedin`, `jobs.eu.lever.co` gives `region`, any other unknown host `not-supported`.
  - Everything after `#` and `?` is dropped, except `for` and `token` on `/embed/job_app`. Each may stand there once. `token` alone is `no-board`.
  - On a known host, a path that is not exactly a job is `no-job`. One slash at the end is allowed.
  - Board names: Greenhouse `[A-Za-z0-9_-]`; Ashby and Lever also `.` and `%20`. At least one letter or digit, at most 100 characters. No other `%`.
  - Job numbers: `[1-9]` and up to 14 more digits. Ids: a uuid in any case, kept in small letters.
  - `job` has the board in small letters for Ashby and Greenhouse, which ignore case. Lever does not, so its board stays as it is.
- [ ] **Step 5: Run** `npx vitest run tests/helper` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(helper): read job links by one set of rules`.

### Task 3: One door to the network

**Files:**
- Create: `helper/web.mjs`
- Test: `tests/helper/web.test.ts`

**Interfaces, produced:**

```js
export const HOSTS      // the four of the Global Constraints
/** A fetch that reaches only HOSTS. Usable wherever fetch is, also as `fetch` for the company lookup. */
export function createWeb({ fetch, version, now, wait })
// (url: string, init?: { signal?: AbortSignal, timeoutMs?: number, isFollowUp?: boolean }) => Promise<Response>
// isFollowUp: the second question about a job. At a job board it goes ahead of the first questions that still wait.
// signal also covers the wait for its turn. timeoutMs starts when the request leaves, and covers the body too.
// now(): milliseconds of a clock that only runs forward, `() => performance.now()` and never Date.now. wait(ms, signal): resolves after ms, rejects when the signal aborts.
export async function readJson(response, maxBytes)         // the parsed body; throws TooBig past maxBytes
export class NotAllowed extends Error {}
export class TooBig extends Error {}
```

- [ ] **Step 1: Write the failing tests:**

```ts
it("refuses every other address without a request", async () => {
  for (const url of [
    "http://api.lever.co/v0/postings/oakline", "https://api.eu.lever.co/v0/postings/oakline",
    "https://api.lever.co.fernway.example/", "https://api.lever.co:8443/", "https://a:b@api.lever.co/",
    "https://127.0.0.1/", "file:///etc/hosts", "data:,x", "/v0/postings", "",
  ]) await expect(web(url)).rejects.toBeInstanceOf(NotAllowed);
  expect(calls).toEqual([]);
});

it("follows no redirect, gives its plain name and sends nothing else", async () => {
  await web("https://api.ashbyhq.com/posting-api/job-board/sablemedia");
  expect(calls[0].init).toEqual({
    method: "GET", redirect: "error", signal: undefined,
    headers: { accept: "application/json", "user-agent": "job-hunt-hq-helper/0.1.0" },
  });
});

it("starts one request a second at each job board, in order, and does not slow the dataset", async () => {
  await Promise.all([lever("a"), lever("b"), lever("c"), greenhouse("d"), dataset("e"), dataset("f")]);
  expect(starts).toEqual({ a: 0, b: 1000, c: 2000, d: 0, e: 0, f: 0 });
});

it("does not send a request whose caller gave up while it waited", async () => {
  const stop = new AbortController();
  const all = [lever("a"), lever("b", stop.signal), lever("c")];
  stop.abort();
  await expect(all[1]).rejects.toThrow();
  await Promise.all([all[0], all[2]]);
  expect(starts).toEqual({ a: 0, c: 1000 });
});

it("counts a request's time from its start and not from its place in the queue", async () => {
  const real = createWeb({ version: "0.1.0", now: () => performance.now(), wait: realWait,
    fetch: async (_url, init) => { init!.signal!.throwIfAborted(); return new Response("{}"); } });
  const both = ["a", "b"].map((name) => real(`https://api.lever.co/v0/postings/${name}`, { timeoutMs: 500 }));
  expect(await Promise.all(both)).toHaveLength(2);            // the second one starts after 1,000
});

it("stops reading a body past the limit, whatever its length header says", async () => {
  const { response, pulled } = endless({ "content-length": "10" });
  await expect(readJson(response, 1_000)).rejects.toBeInstanceOf(TooBig);
  expect(pulled()).toBeLessThan(5_000);
});

it("puts letters together that arrive in two pieces", async () => {
  const body = new ReadableStream<Uint8Array>({ start(c) {
    for (const byte of Buffer.from('{"a":"서울\u2028"}')) c.enqueue(Uint8Array.of(byte));
    c.close();
  } });
  expect(await readJson(new Response(body), 1_000)).toEqual({ a: "서울\u2028" });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/helper/web.test.ts`. Expected: FAIL, no such file.
- [ ] **Step 3: Implement.** The gap is between the starts of two requests to one board. They may overlap, because Lever can need many seconds.
- [ ] **Step 4: Run** the tests again and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(helper): add the only door to the network`.

### Task 3d: The gap counts from the moment a request has left

The door notes the time and only then calls `fetch`. The first `fetch` of a process takes about 18 ms to load, so the first two requests to a board left 980 ms apart. The promise is one second.

**Files:** Modify `helper/web.mjs`, `tests/helper/web.test.ts`.

- [ ] **Step 1: Failing tests.** `gapOfTwo` takes its times from `performance.now()` inside the fake `fetch`, no longer from the door's own reading. A new test hands in a `fetch` that keeps the thread busy for 20 ms on its first call: the gap is still at least 1,000. In the test with 300 doors, the second request of each door is asked about 0.6 ms after the first has left. Then it also catches `Math.round` in place of `Math.ceil`, which it does not today: try both by hand. The comment there says that doors which start in one moment show the fault only sometimes, not never.
- [ ] **Step 2:** FAIL, the new one by about 20 ms.
- [ ] **Step 3: Implement.** Note the time after the call, also when it throws: `try { return start(); } finally { lastStart = now(); }`.
- [ ] **Step 4:** `tests/helper/web.test.ts` five times, then `tests/helper` and `npm run typecheck`. Expected: PASS each time.
- [ ] **Step 5: Commit** `fix(helper): count the gap between two requests from when the first has left`.

### Task 4: Read a post

**Files:**
- Create: `helper/read.mjs`
- Test: `tests/helper/read.test.ts`, made-up answers in `tests/helper/samples/{greenhouse-job,ashby-board,lever-job}.json`

**Interfaces, produced:**

```js
/** @typedef {{ title: string, company?: string, board: string, place?: string, country?: string,
 *              closesAt?: string, text: string, textCut?: true }} Post
 *  `country` is a two-letter code in capitals. `closesAt` keeps the board's own offset. */
export function readPost(site, data, board)   // Post, or null when it has no title: then it is not a post
export function htmlToText(html)
export function countryIn(place)              // a code, or undefined
```

What each service gives, seen in real answers on 2026-12-25:

| | Greenhouse | Ashby (one of `jobs[]`) | Lever |
|---|---|---|---|
| title | `title` | `title` | `text` |
| company | `company_name` | none | none |
| place | `location.name` | `location`, `secondaryLocations[].location` | `categories.allLocations[]`, else `categories.location` |
| country | from the place | `address.postalAddress.addressCountry` of every place; for further places it may also stand directly under `address` | `country`, a code, for the first place only |
| closes | `application_deadline` or null | none | none |
| text | `content`: HTML, escaped once as a whole | `descriptionPlain` | `descriptionPlain`, then each of `lists[]` (`text`, `content` as HTML), then `additionalPlain` |

- [ ] **Step 1: Write the samples and the failing tests:**

```ts
it("reads a Greenhouse post", () => {
  expect(readPost("greenhouse", greenhouse, "cloverlegal")).toEqual({
    title: "Data Analyst", company: "Clover Legal", board: "cloverlegal",
    place: "Seoul, South Korea", country: "KR", closesAt: "2026-12-28T02:45:00-05:00",
    text: "About us\n\nWe read contracts & forms.\n\n- SQL\n- Clear writing",
  });
});
it("reads an Ashby post: every place, one country, no pasted picture, no company", () => {
  expect(readPost("ashby", ashby.jobs[0], "sablemedia")).toEqual({
    title: "Product Manager", board: "sablemedia", place: "Toronto; Remote, Canada", country: "CA",
    text: "Before\nafter\u2028the picture",
  });
});
it("reads a Lever post with its requirements", () => {
  expect(readPost("lever", lever, "OakLine")).toEqual({
    title: "Platform Engineer", board: "OakLine", place: "Berlin", country: "DE",
    text: "The team.\n\nWhat you bring\n- Go\n- Patience\n\nBenefits.",
  });
});
it("gives no country when places differ or one is unknown", () => {
  expect(readPost("ashby", withCountries("Canada", "USA"), "b")).not.toHaveProperty("country");
  expect(readPost("ashby", withCountries("Canada", null), "b")).not.toHaveProperty("country");
  expect(readPost("ashby", withCountries("United States", "USA"), "b")).toHaveProperty("country", "US");
  const at = (country: string | null, ...allLocations: string[]) => readPost("lever", { ...lever, country, categories: { allLocations } }, "b");
  expect(at("US", "New York", "London")).not.toHaveProperty("country");
  expect(at("FR", "Paris", "Lyon, France")).toHaveProperty("country", "FR");
  expect(at(null, "Lyon, France")).toHaveProperty("country", "FR");
});
it.each([
  ["Seoul, South Korea", "KR"], ["Remote - USA", "US"], ["Toronto, Canada (Hybrid)", "CA"], ["UK", "GB"],
  ["Georgia, United States", "US"], ["Paris, France; Lyon, France", "FR"],
  ["Austin, TX", undefined], ["Toronto, CA", undefined], ["Sydney, New South Wales", undefined],
  ["South Jordan, UT", undefined], ["Lebanon, PA", undefined], ["Georgia", undefined], ["London", undefined],
  ["Remote", undefined], ["Europe", undefined], ["", undefined],
  ["Seoul, South Korea or Tokyo, Japan", undefined], ["Seoul, South Korea / Tokyo, Japan", undefined],
  ["New York, US, Canada, Remote", undefined], ["Remote (United States, Canada)", undefined], ["Singapore, Hong Kong", undefined],
])("finds the country in %j", (place, code) => expect(countryIn(place)).toBe(code));

it("is no post without a title", () => {
  for (const data of [null, [], "x", {}, { title: "  " }, { title: 5 }]) expect(readPost("greenhouse", data, "b")).toBeNull();
});
it("survives fields of the wrong kind", () => {
  expect(readPost("greenhouse", { title: " A\n b ", location: 5, content: {}, application_deadline: "soon" }, "b"))
    .toEqual({ title: "A b", board: "b", text: "" });
});
it("cuts a very long text and says so", () => {
  const post = readPost("ashby", { title: "A", descriptionPlain: "x".repeat(60_000) }, "b")!;
  expect(post.text).toHaveLength(50_000);
  expect(post.textCut).toBe(true);
});
it.each(["<", "&", "[data:image/", "<script>", "<li>", " ", "\u00a0", "&nbsp;", "\n "])("is quick with a million characters of %j", (piece) => {
  const text = `${piece.repeat(1_000_000 / piece.length)}x`;
  const started = performance.now();
  htmlToText(text);
  readPost("ashby", { title: "A", descriptionPlain: text }, "b");
  expect(performance.now() - started).toBeLessThan(1_000);
});
it("drops what is not text", () => {
  expect(htmlToText("<p>a<br>b</p><script>x</script><style>y</style><ul><li>c&nbsp;d</li></ul>&#39;&#x41;&unknown;"))
    .toBe("a\nb\n\n- c d\n\n'A&unknown;");
});
it("leaves out letters nobody can see, and is not stopped by a number that is no letter", () => {
  expect(htmlToText("a&#x110000;b&#0;c&#xE0041;d&#x202E;e")).toBe("a&#x110000;bcde");
  expect(readPost("ashby", { title: "A\u{E0041}", descriptionPlain: "b\u202Ec" }, "b")).toMatchObject({ title: "A", text: "bc" });
  expect(readPost("greenhouse", { title: "A", company_name: "B\u{E0041}\nC" }, "b")).toHaveProperty("company", "B C");
});
```

- [ ] **Step 2: Run** `npx vitest run tests/helper/read.test.ts`. Expected: FAIL, no such file.
- [ ] **Step 3: Implement.** Walk through the text once with `indexOf`, never with a pattern like `<[^>]*>`, which goes over the rest of the text again for every `<`. The same holds for spaces: tidy lines with `split` and `trim`, never with a pattern like `[ \t]+\n` or `\s+$`. Then:
  - Entities: numeric ones, and `amp lt gt quot apos nbsp ndash mdash lsquo rsquo ldquo rdquo bull middot hellip trade reg copy euro pound`. Others stay as they are, also a number that is no character. Greenhouse's `content` is decoded once, read as HTML, and its entities decoded then.
  - `li` becomes `- `. Other block tags end a line, `p`, `h1` to `h6`, `ul`, `ol` and `div` with an empty line. Never more than one empty line in a row.
  - A pasted picture is everything from `[data:image/` to the next `]`, and it is taken out with one line break before it.
  - Taken out of title, company, place and text, also where the board sends them unescaped: what nobody can see but Claude would read. Task 4b replaces the first, short list with one shared function.
  - Title, company and place are one line of at most 300 characters. Places that are the same are named once and joined by `; `.
  - `countryIn`: split at `;`, `|`, `•`, line breaks and ` or ` into places. In each, split at commas, slashes, brackets and ` - `, and drop the words remote, hybrid, on-site, onsite and office. A part counts only when the whole part is a country's name. The last part must be one, and no other part may name another. Every place must give the same one. Names come from `Intl.DisplayNames` in English over a fixed list of the ISO codes, plus USA, US, U.S., United States of America, UK, U.K., Great Britain, England, Scotland, Wales, Northern Ireland, Korea, Republic of Korea, Czech Republic, Turkey, UAE, Hong Kong, Macau, Vietnam and Holland. `Georgia` is left out, because it is a state more often.
  - Lever's `country` counts for the first place. Each further place must give the same one through `countryIn`, else there is none. Without a code, the first place is read with `countryIn` too.
- [ ] **Step 4: Run** the tests again and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(helper): turn a job board's answer into a post`.

Task 4c corrects how a country is found and how some HTML is read. Where the two differ, Task 4c counts.

### Task 4b: One list of what nobody can see

A review found that the list in Task 4 is too short: a whole sentence fits into variation selectors behind one letter. `helper/visible.mjs` with `visibleText` is built on the branch `feat/visible-text` and merged in before this task.

**Files:** Modify `helper/read.mjs` (the pattern `HIDDEN` and the function `visible` go), `tests/helper/read.test.ts`.

- [ ] **Step 1: Failing tests** in `read.test.ts`:

```ts
const hide = (text: string) => [...Buffer.from(text)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");
it("lets no hidden sentence through, sent as it is or as a number", () => {
  const post = readPost("ashby", { title: `A${hide("one")}`, location: `Seoul${hide("two")}`, descriptionPlain: `b${hide("three")}\u200b` }, "b");
  expect(post).toMatchObject({ title: "A", place: "Seoul", text: "b" });
  expect(htmlToText("a&#8203;b&#xFE01;&#917760;c&#65039;")).toBe("abc");
});
it("keeps an emoji built of several signs", () => {
  expect(htmlToText("<p>Team &#x1F469;&#x200D;&#x1F4BB; &#x2764;&#xFE0F;</p>")).toBe("Team 👩‍💻 ❤️");
});
```

- [ ] **Step 2:** Run it. Expected: FAIL, the hidden signs are still there.
- [ ] **Step 3: Implement.** Every place that used `visible` uses `visibleText`, and `oneLine` is exported for Task 5b. A number in the HTML that stands for a hidden sign must go as well, so it runs on the text after the entities are read, and an emoji whose parts come as numbers is looked at whole.
- [ ] **Step 4:** Run `tests/helper` and `npm run typecheck`. Expected: PASS, the speed tests too.
- [ ] **Step 5: Commit** `fix(helper): leave nothing in a post that only Claude would see`.
- [ ] **Step 6: A test without chance, from the review of Task 3d.** In `tests/helper/web.test.ts` the 300 doors find `Math.round` only in most runs. Replace them: `vi.mock` of `node:timers/promises` notes each delay, `now` is a fake, and for 0, 0.25, 0.4, 0.5, 0.6, 0.75, 0.999, 1 and 400.6 ms already passed it expects `Math.trunc(delay) - 1 >= 1000 - passed`. The two single doors on the real clock stay. `Math.round(ms) + 1`, `ms + 1`, `Math.ceil(ms)` and `ms` must each fail in every run. The comment in `web.mjs` says that a request starts, not that it has left. **Commit** `test(helper): check the wait between two requests without a clock`.

### Task 4c: No country that the place's own words speak against

(Built. Task 5a takes the reading of countries out again.)

The page fills in the country without a question, and visas depend on it. So a wrong one is worse than none. The review found three causes for a wrong one: a sign between two places that was read as a sign within one, a board's code that counts although the words say something else, and spellings nobody listed.

**Files:** Modify `helper/read.mjs`, `tests/helper/read.test.ts`. Create `tests/places.json`, taken byte for byte from the branch `feat/new-jobs-list`.

- [ ] **Step 1: Failing tests:**

```ts
it.each(places)("reads $place like the tracker does", ({ place, country }) => expect(countryIn(place)).toBe(country));      // tests/places.json
it.each([
  ["Toronto/New York, USA", undefined], ["Seoul/Tokyo, Japan", undefined], ["London/Singapore", undefined], ["Europe/UK", undefined], ["Paris/France", undefined],
  ["Remote/Canada", "CA"], ["Canada/Remote", "CA"], ["Lyon, France/Paris, France", "FR"],
  ["Toronto and New York, USA", undefined], ["Seoul & Tokyo, Japan", undefined], ["Dublin + London, UK", undefined], ["Lyon, France and Paris, France", "FR"],
  ["Port of Spain, Trinidad and Tobago", "TT"], ["Sarajevo, Bosnia & Herzegovina", "BA"],
  ["Seoul, 대한민국", "KR"], ["서울, 한국", "KR"], ["Seoul, Korea, Republic of", "KR"], ["Amsterdam, The Netherlands", "NL"], ["Hanoi, Viet Nam", "VN"], ["Yangon, Myanmar", "MM"],
  ["HK, China", undefined], ["Hongkong, China", undefined], ["London, Britain, Paris, France", undefined],
  ["Benin City, Nigeria", "NG"], ["Minna, Niger State, Nigeria", "NG"], ["Hohhot, Inner Mongolia, China", "CN"], ["Jamaica Plain, Boston, USA", "US"], ["New Holland, Pennsylvania, USA", "US"], ["New Britain, Connecticut, USA", "US"],
])("finds in %j the country %s", (place, code) => expect(countryIn(place)).toBe(code));

const lever = (country: unknown, location: string, ...allLocations: string[]) => readPost("lever", { text: "A", country, categories: { location, allLocations } }, "b")?.country;
const ashby = (addressCountry: unknown, location: string) => readPost("ashby", { title: "A", location, address: { postalAddress: { addressCountry } } }, "b")?.country;
it("takes the board's code only when the words do not speak against it", () => {
  for (const place of ["Remote - US or Canada", "London, UK", "Remote (US, Canada)", "Toronto, Canada"]) {
    expect(lever("US", place)).toBeUndefined();
    expect(ashby("United States", place)).toBeUndefined();
  }
  for (const place of ["New York", "Lebanon, PA", "Peru, Illinois, US", "Jamaica, New York", "Remote", "Atlanta, Georgia"]) {
    expect(lever("US", place)).toBe("US");
    expect(ashby("United States", place)).toBe("US");
  }
  expect(ashby("United States", "")).toBe("US");
});
it("gives Lever's code to the post's own place, wherever it stands in the list", () => {
  expect(lever("GB", "London", "Paris", "London")).toBeUndefined();
  expect(lever("GB", "London", "Leeds, UK", "London")).toBe("GB");
  expect(lever("GB", "Bath", "London", "Leeds, UK")).toBe("GB");           // the place is not in the list: the first one
});
it("knows a code in an address, where it cannot be a state", () => {
  expect(ashby("CA", "Toronto")).toBe("CA");
  expect(ashby("kr", "Seoul")).toBe("KR");
  expect(ashby("Korea, Republic of", "Seoul")).toBe("KR");
  expect(ashby("ZZ", "Seoul")).toBeUndefined();
});

it("reads HTML as a browser does", () => {
  expect(htmlToText("a<!-- x --!>b")).toBe("ab");
  expect(htmlToText('<p>a</p><a href=x?t="1>link</a><p>rest</p>')).toBe("a\n\nlink\n\nrest");
  expect(htmlToText("<p>$90&#150;110k, don&#146;t &#x80;5 &#129;x</p>")).toBe("$90\u2013110k, don\u2019t \u20ac5 x");
});
it("loses no text to a picture without its end", () => {
  const post = readPost("ashby", { title: "A", descriptionPlain: "a\n[data:image/png;base64,AAA=\n\nRequirements\n- 5 years [must]\nmore" }, "b");
  expect(post?.text).toBe("a\n\nRequirements\n- 5 years [must]\nmore");
});
it.each(["2026-02-30T10:00:00Z", "2026-02-29T10:00:00Z", "2026-11-31T23:59:59-05:00"])("%s is no closing date", (day) =>
  expect(readPost("greenhouse", { title: "A", application_deadline: day }, "b")).not.toHaveProperty("closesAt"));
```

  The speed test gets the pieces `<!--`, `--!`, `="`, ` and ` and `/`, and one more that sends a million signs of ` / Paris, France` as the place.
- [ ] **Step 2:** FAIL. Rows of older tests that change on purpose: "Toronto and Vancouver, Canada" gives none, and every place with a slash or a joining word between a city and its country.
- [ ] **Step 3: Implement.**
  - **Signs between places:** `;`, `|`, `•`, `·`, `→`, line breaks, `/` with or without spaces, and the words `or`, `and`, `&` and `+` with a space on both sides. A country's name that holds one of them is one name, however it writes the "and". Each place needs a country and all the same one. A place that holds only a way of working ("Remote") says nothing and does not count.
  - **Within a place** commas, brackets and ` - ` stay as they are. A list of cities with commas ("Toronto, New York, United States") cannot be told from city, state and country: that is accepted.
  - **The board's own country** (Lever's code, Ashby's address) counts unless the place's words name another one. A part speaks against it when the whole part is another country's name, except the first of several parts when what follows it names no country: "Lebanon, PA". Georgia never speaks against the United States. An empty place says nothing.
  - **Lever's code** belongs to the place that equals `categories.location`, else to the first one.
  - **Ashby's address** also takes a two-letter code, in capitals or not. In a place written as text it stays a state or a country, so no code counts there but US and UK.
  - **Names:** the spellings of the tests. What only counted against another country (`MORE_NAMES`) becomes an answer where it is the whole name of one country: Viet Nam, Myanmar, Burma, Cabo Verde, Ivory Coast, Macao, East Timor, Russian Federation, Bosnia, Hongkong. "Congo", "Virgin Islands", "Georgia" and "HK" stay without an answer. "The" before a name does not matter. `Intl.DisplayNames` is asked with `fallback: "none"`, because some versions of Node give the code itself back, and "Toronto, CA" would be Canada.
  - **HTML:** a comment ends at `-->` or `--!>`. A quote opens a value only right after the `=` of an attribute. Numbers 128 to 159 are the signs of Windows-1252, as in every browser, and the five without a sign there are left out. A picture ends at the next `]`, or before the first space or line break if that comes first.
  - **A closing date** must be a day that exists.
  - Each text is still walked through once.
- [ ] **Step 4:** `tests/helper` and `npm run typecheck`. Expected: PASS, the speed tests too.
- [ ] **Step 5: Commit** `fix(helper): give no country that the place's own words speak against`.

### Task 5: Read one post, check many

**Files:**
- Create: `helper/jobs.mjs`
- Test: `tests/helper/jobs.test.ts`

**Interfaces:**
- Consumes: `readLink`, `jobUrl`, `boardUrl` (Task 2), a `web` as in Task 3 with `readJson` and `TooBig`, `readPost` (Task 4).
- Produces:

```js
/** @typedef {LinkProblem | "switched-off" | "board-not-found" | "board-empty" | "no-answer" | "no-time" | "too-big"} Why */
/** @typedef {{ outcome: "open" } | { outcome: "not-listed" } | { outcome: "could-not-check", why: Why }} Verdict */
export const LIMITS = { totalMs: 90_000, requestMs: 40_000, maxBytes: 40 * 1024 * 1024 };
export function createJobs({ web, now, on, limits = LIMITS })   // on: Record<Site, boolean>
// .posting(link: string, signal?: AbortSignal):
//     Promise<Verdict & { checkedAt: string, job?: string, page?: string, post?: Post }>
// .stillOpen(links: string[], signal?: AbortSignal):
//     Promise<{ checkedAt: string, jobs: (Verdict & { job?: string })[] }>     same order and length as links
```

- [ ] **Step 1: Write the failing tests** with a fake `web` that answers from a map of addresses, gives up after `timeoutMs` as the real one does, and notes each request in `requests`, which is emptied before each test.

```ts
describe("a post that is gone", () => {
  // The service, the answer for the post, the answer for its board, what the person may read.
  it.each([
    ["greenhouse", 404, { jobs: [{ id: 1 }], meta: { total: 1 } }, { outcome: "not-listed" }],
    ["greenhouse", 404, 404, { outcome: "could-not-check", why: "board-not-found" }],
    ["greenhouse", 404, { jobs: [], meta: { total: 0 } }, { outcome: "could-not-check", why: "board-empty" }],
    ["greenhouse", 404, { jobs: [{ id: 1 }], meta: { total: 2 } }, { outcome: "could-not-check", why: "no-answer" }],
    ["greenhouse", 404, 500, { outcome: "could-not-check", why: "no-answer" }],
    ["greenhouse", 500, null, { outcome: "could-not-check", why: "no-answer" }],
    ["lever", 404, [{ id: OTHER }], { outcome: "not-listed" }],
    ["lever", 404, 404, { outcome: "could-not-check", why: "board-not-found" }],
    ["lever", 404, [], { outcome: "could-not-check", why: "board-empty" }],
    ["ashby", null, { jobs: [{ id: OTHER }] }, { outcome: "not-listed" }],
    ["ashby", null, 404, { outcome: "could-not-check", why: "board-not-found" }],
    ["ashby", null, { jobs: [] }, { outcome: "could-not-check", why: "board-empty" }],
    ["ashby", null, "not JSON", { outcome: "could-not-check", why: "no-answer" }],
    ["ashby", null, { error: "x" }, { outcome: "could-not-check", why: "no-answer" }],
  ])("%s, post %j, board %j", async (site, post, board, verdict) => {
    const jobs = withAnswers(site, post, board);
    expect(await jobs.posting(LINK[site])).toMatchObject(verdict);
    expect((await jobs.stillOpen([LINK[site]])).jobs[0]).toMatchObject(verdict);
  });
});

it("gives an open post with its page and time", async () => {
  expect(await open.posting(`${LINK.greenhouse}?utm_source=x`)).toEqual({
    outcome: "open", job: "greenhouse/cloverlegal/4012345", checkedAt: "2026-12-25T12:00:00.000Z",
    page: "https://job-boards.greenhouse.io/cloverlegal/jobs/4012345", post: expect.objectContaining({ title: "Data Analyst" }),
  });
});
it("asks each board once, whatever the spelling, and Lever once for each job", async () => {
  await jobs.stillOpen([...threeOnOneAshbyBoardInTwoSpellings, ...twoOnOneGreenhouseBoard, ...twoOpenOnLever, twoOpenOnLever[0]]);
  expect(count(requests)).toEqual({ "api.ashbyhq.com": 1, "boards-api.greenhouse.io": 1, "api.lever.co": 2 });
});
it("answers in the order of the links, a bad link included", async () => {
  const { jobs: all } = await jobs.stillOpen([LINK.lever, "https://grnh.se/ab12cd", LINK.ashby]);
  expect(all).toEqual([
    { outcome: "open", job: `lever/OakLine/${U}` },
    { outcome: "could-not-check", why: "not-supported" },
    { outcome: "open", job: `ashby/sablemedia/${U}` },
  ]);
});
it("keeps what was answered when the time is up", async () => {
  const some = await withLimits({ totalMs: 50 }, { ashby: "quick", lever: "never" }).stillOpen([LINK.ashby, LINK.lever]);
  expect(some.jobs).toMatchObject([{ outcome: "open" }, { outcome: "could-not-check", why: "no-time" }]);
});
it("does not wait for one slow request until the time of all is up", async () => {
  const slow = withLimits({ totalMs: 5_000, requestMs: 50 }, { lever: "never" });
  expect(await slow.posting(LINK.lever)).toMatchObject({ outcome: "could-not-check", why: "no-answer" });
});
it("says when a board is too big", async () => {
  expect(await withLimits({ maxBytes: 100 }, { ashby: "quick" }).posting(LINK.ashby)).toMatchObject({ why: "too-big" });
});
it("asks nothing of a board that is switched off", async () => {
  expect(await switchedOff("ashby").posting(LINK.ashby)).toMatchObject({ why: "switched-off" });
  expect((await switchedOff("ashby").stillOpen([LINK.ashby])).jobs[0]).toMatchObject({ why: "switched-off" });
  expect(requests).toEqual([]);
});
it("stops when the caller gives up", async () => {
  const stop = new AbortController();
  const asked = withLimits({}, { lever: "never" }).stillOpen([LINK.lever], stop.signal);
  stop.abort();
  await expect(asked).rejects.toThrow();
});
```

- [ ] **Step 2: Run** `npx vitest run tests/helper/jobs.test.ts`. Expected: FAIL, no such file.
- [ ] **Step 3: Implement** with these requests, the boards side by side:

| | `posting` | `stillOpen` |
|---|---|---|
| Greenhouse | the post; on 404 also the board | the board, once |
| Ashby | the board | the board, once |
| Lever | the post; on 404 also the board | each post; on the first 404 also the board, once |

  `requestMs` is handed to `web` as `timeoutMs` and never started in `jobs.mjs`: with 40 Lever links the last one waits 39 seconds for its turn. Only `totalMs` covers that wait. Lever's list is not used for `stillOpen`, because it always carries every post's text and we could not learn whether it is ever cut. Compare ids as text: Greenhouse gives numbers. A Greenhouse board whose `meta.total` is not the length of `jobs` is incomplete, so a missing id proves nothing. Every other status, a refused connection and an answer of the wrong shape are `no-answer`.
- [ ] **Step 4: Run** `npx vitest run tests/helper` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(helper): read a post and check which jobs are still listed`.

### Task 5a: The helper passes on what a board says of a place

The reviews of Task 4c found about sixty more places that get a wrong country, three rounds after the first. The cause is that the helper has a reader of places of its own, and the tracker has another one. The tracker's gets each of the sixty right. The page asks it anyway. So the helper's goes.

**Files:** Modify `helper/read.mjs`, `tests/helper/read.test.ts`, `tests/helper/jobs.test.ts`, the samples. Delete `tests/places.json` on this branch.

**Interfaces, produced:**

```js
/** @typedef {{ title: string, company?: string, board: string, places: string[], countries: (string | null)[],
 *              closesAt?: string, text: string, textCut?: true }} Post
 *  `countries` has one entry for each place: what the board itself says of its country, in the board's own words,
 *  such as "US" or "Canada". Nobody has judged it. null when the board says nothing. */
```

`place`, `country` and `countryIn` are gone.

- [ ] **Step 1: Failing tests:**

```ts
const lever = (country: unknown, location: unknown, ...allLocations: unknown[]) => readPost("lever", { text: "A", country, categories: { location, allLocations } }, "b");
const ashby = (...at: [unknown, unknown][]) => {
  const [first, ...more] = at.map(([location, addressCountry]) => ({ location, address: { postalAddress: { addressCountry } } }));
  return readPost("ashby", { title: "A", ...first, secondaryLocations: more }, "b");
};
it("gives Lever's country to the post's own place, which stands first", () => {
  expect(lever("DE", "Berlin", "Lyon, France", "Berlin")).toMatchObject({ places: ["Berlin", "Lyon, France"], countries: ["DE", null] });
  expect(lever("US", "Toronto, Canada", "New York")).toMatchObject({ places: ["Toronto, Canada", "New York"], countries: ["US", null] });
  expect(lever("US", undefined, "Austin", "Boston")).toMatchObject({ places: ["Austin", "Boston"], countries: ["US", null] });
  expect(lever(null, "Lyon, France")).toMatchObject({ places: ["Lyon, France"], countries: [null] });
});
it("gives each place on Ashby the country of its own address", () => {
  expect(ashby(["Toronto", "Canada"], ["Remote", "USA"], ["Remote", "Canada"], ["Remote", "USA"]))
    .toMatchObject({ places: ["Toronto", "Remote", "Remote"], countries: ["Canada", "USA", "Canada"] });
  expect(ashby(["", "Canada"], ["Oslo", null])).toMatchObject({ places: ["Canada", "Oslo"], countries: ["Canada", null] });
});
it("gives Greenhouse's one line as it stands", () => {
  expect(readPost("greenhouse", { title: "A", content: "", location: { name: "Toronto / New York, USA" } }, "b")).toMatchObject({ places: ["Toronto / New York, USA"], countries: [null] });
  expect(readPost("greenhouse", { title: "A", content: "" }, "b")).toMatchObject({ places: [], countries: [] });
});
```

  Also: a country that stands directly under Ashby's `address`; a place and a country are one line without hidden signs, 300 and 100 characters at most; a value of the wrong kind says nothing; a pair of place and country stands once; 50 places at most; a place that is cut inside an emoji ends before it.
- [ ] **Step 2:** FAIL. Every test about a country in `read.test.ts` goes. Tests of other things that name `place` or `country` get the new form and lose nothing else.
- [ ] **Step 3: Implement.** Everything that only served countries goes: names, regions, codes, `Intl`, the splitting into places. `read.mjs` holds no name of a country afterwards.
- [ ] **Step 4:** `tests/helper` and `npm run typecheck` pass. The speed tests that measured places go too.
- [ ] **Step 5: Commit** `fix(helper): pass on what a board says of a place, and judge nothing`.

### Task 5c: What the reviews of Tasks 4b, 4c and 5 left

**After Task 5a.** `helper/visible.mjs` is the one of master now, so `seen` shrinks to one call: `visibleText` takes a text of any length.

**Files:** Modify `helper/read.mjs`, `helper/jobs.mjs`, `helper/boards.mjs`, and `read`, `jobs`, `boards` and `web.test.ts`.

**Interfaces, produced:** `isId(site, id)` in `boards.mjs`: whether this text is an id of that service, by the pattern that `readLink` uses.

- [ ] **Step 1: The text of a post, failing tests first.** Compare with what jsdom shows (`textContent` of the parsed HTML) wherever it can say it.
  - **Signs written as numbers or names:** a number also counts without its semicolon (`don&#39t &#8226 SQL`, `&#xe0053&#xe0061`). The 96 names of the signs 160 to 255 (`nbsp` to `yuml`) and `amp`, `lt`, `gt`, `quot` count with and without it, as in browsers: "R&ampD" is "R&D", "&copyright" is "\u00a9right". `shy`, `zwj`, `zwnj`, `lrm` and `rlm` are read too, so that `visibleText` can judge them. Any other name stays as it is written.
  - **What a page never draws** is no text: `template`, `title`, `iframe`, `noscript`, `noembed`, `noframes`, beside `script` and `style`. Styles are not looked at, and a comment says so: the person reads the same text in the tracker as Claude does.
  - **Within a tag** only space, tab, line feed, form feed and carriage return part two attributes: `<b title=\u00a0">x</b><p>Requirements</p>` keeps "Requirements".
  - **A pasted picture** may run over single line breaks while the next line holds only letters, digits, `+`, `/` and `=`: a picture of 1,000 lines goes whole and the requirements behind it stay. One without its `]` ends at the first other sign. A picture in a tag of its own behind `<br>` and a space leaves one line break, not two.
- [ ] **Step 2: What an answer proves, failing tests first.**
  - **Ids:** an entry whose id has not the form of that service proves nothing, so the verdict is `no-answer`: on Ashby `posting_1`, `job_<uuid>`, two spaces and 5, on Greenhouse a uuid and `gh-4012345`, both with the right `meta.total`. An id with spaces around it is that id.
  - **Greenhouse twice:** when the whole board does not list a job, `stillOpen` asks for the post itself. 200 with this job is `open`, 404 is `not-listed`, everything else `no-answer`. So `posting` and `stillOpen` never contradict each other with open and not-listed. A board that says 2 and gives the same job twice is not whole.
  - **Ashby's `isListed: false`:** the job itself reads `open`, because its link works. A board on which nothing else stands reads `board-empty`.
  - **The helper's own faults:** `NotAllowed` and every error that cannot come from the network leave `posting` and `stillOpen` as errors, so that Task 6 can answer `failed`. What the network throws (a `TypeError` of `fetch`, a stopped request, a broken body) stays `no-answer` or `no-time`. The comment above `createJobs` says it.
- [ ] **Step 3: Tests only.** `checkedAt` is the time at which the call began, with a clock that moves on with every request, in both functions. `LIMITS` is exactly `{ totalMs: 90_000, requestMs: 40_000, maxBytes: 40 * 1024 * 1024 }`. The wait between two requests is at most 2 ms longer than it has to be.
- [ ] **Step 4:** `tests/helper` and `npm run typecheck` pass. **Commit** `fix(helper): read signs as a browser does, and prove a job gone twice`.

### Task 5b: Everything a board lists

**Files:**
- Modify: `helper/boards.mjs`, `helper/read.mjs`, `helper/jobs.mjs`
- Test: `tests/helper/boards.test.ts`, `read.test.ts`, `jobs.test.ts`

**Interfaces:**
- Consumes: `boardUrl`, the private `isBoard` (Task 2), `readJson`, `TooBig` (Task 3), the places, their countries and the cleaning of titles (Task 5a), `isId` (Task 5c), `createJobs`, `LIMITS`, `Why` (Task 5).
- Produces:

```js
// boards.mjs
export function isBoard(site, name)                  // now exported, for any two values: false for whatever is no board
export function boardJobsUrl({ site, board })        // as boardUrl, but Lever's whole list: ?mode=json without a limit
// read.mjs
/** @typedef {{ id: string, title: string, places: string[], countries: (string | null)[],
 *              postedAt?: string, closesAt?: string, ownPage?: string }} ListedJob        places and countries as in Post */
export function readList(site, data)                 // { count, complete, company?, jobs: ListedJob[] }, newest first; null for a wrong shape
// jobs.mjs
/** @typedef {{ site: Site, board: string } & ({ outcome: "listed", complete: boolean, count: number, company?: string, jobs: ListedJob[] }
 *           | { outcome: "could-not-check", why: Why | "not-sent" })} BoardJobs */
export const LIMITS                                  // gains answerBytes: 3_000_000
// createJobs(...).boardJobs(boards: { site: Site, board: string }[], signal?: AbortSignal):
//     Promise<{ checkedAt: string, boards: BoardJobs[] }>      same order and length as boards
```

- [ ] **Step 1: Failing tests,** with the fake `web` of Task 5:

```ts
it("asks Lever for the whole list", () => {
  expect(boardJobsUrl({ site: "lever", board: "OakLine" })).toBe("https://api.lever.co/v0/postings/OakLine?mode=json");
});
it.each([["workday", "a"], ["constructor", "a"], ["ashby", undefined], ["ashby", ["a"]], ["ashby", "../a"], [undefined, "a"]])("%j with the name %j is no board", (site, board) => {
  expect(isBoard(site as any, board as any)).toBe(false);
});
it("reads a list without the posts' texts", () => {
  expect(readList("greenhouse", { meta: { total: 3 }, jobs: [
    { id: 1, title: " Data\u202E Analyst ", company_name: "Clover Legal", location: { name: "Austin, TX" }, first_published: OLD, updated_at: NEW, absolute_url: "https://cloverlegal.example/jobs?gh_jid=1" },
    { id: 2, title: "Counsel", location: { name: "Seoul, South Korea" }, first_published: NEW, application_deadline: CLOSES, absolute_url: "https://job-boards.greenhouse.io/cloverlegal/jobs/2" },
  ] })).toEqual({ count: 2, complete: false, company: "Clover Legal", jobs: [
    { id: "2", title: "Counsel", places: ["Seoul, South Korea"], countries: [null], postedAt: NEW, closesAt: CLOSES },
    { id: "1", title: "Data Analyst", places: ["Austin, TX"], countries: [null], postedAt: OLD, ownPage: "https://cloverlegal.example/jobs?gh_jid=1" },
  ] });
});
it("gives each place with what the board says of it", () => {
  expect(readList("lever", [{ ...lever, country: "DE", categories: { location: "Berlin", allLocations: ["Berlin", "Lyon, France", "London"] } }])!.jobs[0])
    .toMatchObject({ places: ["Berlin", "Lyon, France", "London"], countries: ["DE", null, null] });
});
it.each([
  [404, "board-not-found"], [500, "no-answer"], ["not JSON", "no-answer"], [{ error: "x" }, "no-answer"], [{ jobs: [] }, "board-empty"],
])("a board that answers %j reads %s", async (answer, why) => {
  expect((await withBoard("ashby", answer).boardJobs([ASHBY])).boards).toEqual([{ ...ASHBY, outcome: "could-not-check", why }]);
});
it("keeps what came when the time is up", async () => {
  const { boards } = await withLimits({ totalMs: 50 }, { ashby: "quick", lever: "never" }).boardJobs([LEVER, ASHBY]);
  expect(boards).toMatchObject([{ why: "no-time" }, { outcome: "listed" }]);
});
it("cuts one huge board to its newest jobs, and leaves out whole what does not fit beside others", async () => {
  const alone = await withJobs(40_000).boardJobs([ASHBY]);
  expect(size(alone)).toBeLessThan(3_000_000);
  const [first] = alone.boards;
  if (first.outcome !== "listed") throw new Error(first.why);
  expect(first).toMatchObject({ complete: false, count: 40_000 });
  expect(first.jobs[0].title).toBe("Newest");
  const ten = await withJobs(4_000).boardJobs(tenBoards);
  expect(size(ten)).toBeLessThan(3_000_000);
  expect(new Set(ten.boards.map((b) => (b.outcome === "listed" ? "listed" : b.why)))).toEqual(new Set(["listed", "not-sent"]));
});
```

Also: a board that is off is not asked; `too-big`; a caller who gives up.

- [ ] **Step 2: Run** `npx vitest run tests/helper`. Expected: only the new tests fail.
- [ ] **Step 3: Implement.**
  - **`isBoard`** throws today for an unknown service, for `constructor` and for a name that is no text. It looks up only the three services themselves and takes only a text.
  - **`not-sent`** is only for a board that did not fit beside others. The page asks for it again alone, so a board asked alone is cut and always sent.
  - **Dates:** Greenhouse `first_published`, never `updated_at`, which changes with every edit. Ashby `publishedAt`. Lever `createdAt`, milliseconds, written as an ISO time. One that cannot be read is left out, and its job sorts last.
  - **Places and countries** by the function that `readPost` uses, so both say the same of one job.
  - An entry of Ashby with `isListed: false` is left out and does not count. A board on which nothing else stands reads `board-empty`.
  - **`complete`** is false when `meta.total` is not the number of jobs, or when the list was cut. What came is still given.
  - **`ownPage`** only for an `http` or `https` address of up to 2,000 characters that is not on a Greenhouse host.
  - A job without a title, or without an id of that service (`isId`), is left out and still counts in `count`. A title or a place is one line of at most 300 characters.
  - The services go side by side. A board named twice is asked once and answered twice. `LIMITS` and `signal` work as in Task 5.
  - Measure the finished answer in bytes, not in letters.
- [ ] **Step 4: Run** `npx vitest run tests/helper` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(helper): list the open jobs of a board`.

### Task 6: The tools and the protocol

**Files:**
- Create: `helper/company.mjs`, `helper/tools.mjs`, `helper/protocol.mjs`
- Test: `tests/helper/company.test.ts`, `tools.test.ts`, `protocol.test.ts`

**Interfaces:**
- Consumes: `answer`, `failureOf` (Task 1), `createStore`, `defaultDir` from `data.mjs`, `createJobs` (Task 5).
- Produces:

```js
// company.mjs. `lookup` and `data` are the two modules, handed in, because helper/company/ exists only in a built helper.
export function createCompany({ lookup, data, web, now, dir })   // dir?: string, for tests
// .byName(name), .byId(id): Promise<any>        .refreshNewest(): Promise<void>, never rejects
// .newest(): Promise<{ version: string, readAt: string } | undefined>, never asks the network

// tools.mjs
export const TOOLS                                               // as tools/list gives them
export function createTools({ version, company, jobs, on })      // .call(name, args, signal): Promise<ToolResult>

// protocol.mjs
export function createProtocol({ tools, version, send, log })    // .receive(chunk: string | Uint8Array): void
```

The answers, each as `structuredContent` and as the same JSON in one text block, except `board_jobs`, whose text is one sentence:

| Tool | Arguments, nothing else allowed | Answer |
|---|---|---|
| `status` | none | `{ outcome: "ok", version, newest?: { version, readAt }, tools: string[], boards: { ashby, greenhouse, lever } }` |
| `company` | `name` (1 to 200 characters) or `id` (up to 253), exactly one | `{ outcome: "found", candidates: [{ id, name, also, countries, match }], more, ...source }`, or `{ outcome: "found", company, caveats, payNote?, years, ...source }`, or `{ outcome: "none", note, ...source }` for a name only, or `{ outcome: "could-not-check", why: "no-answer" \| "helper-too-old" \| "no-file" }`. `source` is `{ builtAt, savedAt?, stale, sources }`, with `savedAt` only when `stale` is true: any page that asks could read from it when the person looked up this employer |
| `posting` | `link` (up to 2,000 characters) | as in Task 5 |
| `still_open` | `links`, 1 to 40 of them | `{ outcome: "checked", checkedAt, jobs }` |
| `board_jobs` | `boards`, 1 to 10 of `{ site, board }`, nothing else | `{ outcome: "checked", checkedAt, boards }`, see Task 5b |

Refused arguments: `isError: true`, a plain sentence in `content`, and `{ outcome: "refused" }`.

- [ ] **Step 1: Write the failing tests.** For `company.mjs`, with the samples of `tests/plugin/samples` behind a fake `web`:

```ts
it("gives candidates without the figure that is only for sorting", async () => {
  const found = await company.byName("databricks");
  expect(found).toMatchObject({ outcome: "found", more: 0, stale: false, candidates: [{ id: "databricks.com" }] });
  expect(JSON.stringify(found)).not.toMatch(/headline/);
});
it("gives one record with its caveats, sources and date", async () => {
  const found = await company.byId("databricks.com");
  expect(found).toMatchObject({ outcome: "found", company: { id: "databricks.com" }, builtAt: META.builtAt, stale: false });
  expect(found.caveats.general).toBe(META.caveats.general);
  expect(found.sources).toContain(`${DATASET}companies/databricks.com.json`);
});
it("does not take an empty result for a no", async () => {
  expect(await company.byName("Tidewater")).toMatchObject({ outcome: "none", note: expect.stringContaining("does not mean") });
  expect(await company.byId("us-0000000000")).toEqual({ outcome: "could-not-check", why: "no-file" });
});
it("says when the data could not be reached or has a new form", async () => {
  expect(await failing.byName("databricks")).toEqual({ outcome: "could-not-check", why: "no-answer" });
  expect(await withMeta({ schemaVersion: 2 }).byName("databricks")).toEqual({ outcome: "could-not-check", why: "helper-too-old" });
});
it("touches no folder before the first lookup", () => {
  const used: string[] = [];
  createCompany({ lookup, data: { ...data, defaultDir: () => (used.push("made"), tmp) }, web, now });
  expect(used).toEqual([]);
});
it("searches one name at a time", async () => {
  await Promise.all([company.byName("a"), company.byName("b"), company.byName("c")]);
  expect(mostIndexReadsAtOnce).toBe(1);                      // one search needs about 260 MB
});
it("knows the newest version only after a lookup, and forgets a bad one", async () => {
  expect(await company.newest()).toBeUndefined();
  expect(requests).toEqual([]);
  await company.refreshNewest();
  expect(await company.newest()).toEqual({ version: "0.2.0", readAt: expect.any(String) });
  await expect(withHelperFile({ version: "9; rm" }).refreshNewest()).resolves.toBeUndefined();
  expect(await withHelperFile({ version: "9; rm" }).newest()).toBeUndefined();
});
it("asks for a missing version file at most once an hour", async () => {
  const gone = withHelperFile(404);
  await gone.refreshNewest(); await gone.refreshNewest();
  expect(requests).toHaveLength(1);
  clock += 3_600_000; await gone.refreshNewest();
  expect(requests).toHaveLength(2);
});
```

For `tools.mjs`:

```ts
it("refuses arguments it does not know, without a request", async () => {
  for (const [name, args] of [
    ["status", { ids: [] }], ["company", {}], ["company", { name: "a", id: "a.com" }], ["company", { name: " " }],
    ["company", { name: "a".repeat(201) }], ["company", { id: "../meta" }], ["company", { name: ["a"] }],
    ["posting", {}], ["posting", { link: 5 }], ["posting", { link: LINK, title: "x" }],
    ["still_open", { links: [] }], ["still_open", { links: Array(41).fill(LINK) }], ["still_open", { links: [5] }],
    ["posting", null], ["posting", [LINK]], ["start_fill", {}], ["constructor", {}],
    ["board_jobs", {}], ["board_jobs", { boards: [] }], ["board_jobs", { boards: Array(11).fill({ site: "ashby", board: "a" }) }],
    ...[{ site: "ashby" }, { site: "workday", board: "a" }, { site: "constructor", board: "a" }, { site: "ashby", board: ["a"] }, { site: "ashby", board: "../a" },
      { site: "ashby", board: "a/b" }, { site: "ashby", board: "a?b" }, { site: "greenhouse", board: "embed" }, { site: "ashby", board: "a".repeat(101) },
      { site: "ashby", board: "a", words: ["x"] }].map((board) => ["board_jobs", { boards: [board] }] as const),
  ] as const) {
    const result = await tools.call(name, args as any);
    expect(result).toMatchObject({ isError: true, structuredContent: { outcome: "refused" } });
    expect(result.content[0].text).not.toContain(LINK);
  }
  expect(asked).toEqual([]);
});
it("gives the same answer as data and as text", async () => {
  const { content, structuredContent, isError } = await tools.call("status", {});
  expect(isError).toBeUndefined();
  expect(JSON.parse(content[0].text)).toEqual(structuredContent);
  expect(structuredContent).toEqual({ outcome: "ok", version: "0.1.0",
    tools: ["status", "company", "posting", "still_open", "board_jobs"], boards: { ashby: true, greenhouse: true, lever: true } });
});
it("sends the rows of board_jobs once, with one sentence as text", async () => {
  const { content, structuredContent } = await tools.call("board_jobs", { boards: THREE });      // 20 and 11 jobs, and one board that did not answer
  expect(content).toEqual([{ type: "text", text: "Listed 2 boards with 31 jobs. 1 could not be checked." }]);
  expect(structuredContent).toMatchObject({ outcome: "checked", boards: [{ outcome: "listed" }, { outcome: "listed" }, { outcome: "could-not-check" }] });
});
it("looks for a newer version with every lookup, never with status, and never waits for it", async () => {
  await tools.call("status", {});
  expect(refreshed).toBe(0);
  for (const [name, args] of LOOKUPS) await tools.call(name, args);     // refreshNewest never resolves in this fake
  expect(refreshed).toBe(4);
});
it("turns its own fault into an answer", async () => {
  expect(await broken.call("posting", { link: LINK })).toMatchObject({ isError: true, structuredContent: { outcome: "failed" } });
});
it("marks every tool as reading only", () => {
  for (const tool of TOOLS) {
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tool.inputSchema.additionalProperties).toBe(false);
    expect(tool).not.toHaveProperty("outputSchema");         // an answer that differs from it restarts the helper
  }
});
```

For `protocol.mjs`:

```ts
it("greets with a version both sides know", () => {
  expect(say("initialize", { protocolVersion: "2025-06-18" })).toMatchObject({ protocolVersion: "2025-06-18",
    capabilities: { tools: {} }, serverInfo: { name: "job-hunt-hq-helper", version: "0.1.0" } });
  expect(say("initialize", { protocolVersion: "2031-01-01" })).toMatchObject({ protocolVersion: "2025-11-25" });
});
it("reads messages however they are cut, and keeps U+2028 inside one", async () => {
  const line = Buffer.from(`${call(7, "company", { name: "a\u2028é" })}\n${call(8, "status")}\n`);
  for (const byte of line) protocol.receive(Uint8Array.of(byte));
  await settled();
  expect(got).toEqual([["company", { name: "a\u2028é" }], ["status", {}]]);
  expect(sent.map((m) => m.id)).toEqual([7, 8]);
});
it("writes one line for each message, also when an answer holds U+2028", async () => {
  answers = { text: "a\u2028b\u2029c\nd" };
  await ask(1, "posting");
  expect(raw).toHaveLength(1);
  expect(raw[0]).not.toMatch(/[\u2028\u2029\n]/);
  expect(JSON.parse(raw[0]).result.structuredContent.text).toBe(answers.text);
});
it("answers ping while a lookup runs, and nothing after a cancel", async () => {
  receive(call(1, "still_open")); receive(ping(2));
  expect(sent).toEqual([{ jsonrpc: "2.0", id: 2, result: {} }]);
  receive({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
  await settled();
  expect(signals[1].aborted).toBe(true);
  expect(sent).toHaveLength(1);
});
it("says nothing to notices, to answers and to lines that are no message", () => {
  for (const line of ["{", "[]", "5", "null", "", '{"jsonrpc":"2.0","id":1,"result":{}}', '{"jsonrpc":"2.0","method":"x"}']) receive(line);
  expect(raw).toEqual([]);
});
it("refuses an unknown method, but gives an unknown tool a normal answer", async () => {
  expect(await ask(1, null, "resources/list")).toMatchObject({ error: { code: -32601 } });
  expect(await ask(2, "nothing")).toMatchObject({ result: { isError: true } });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/helper`. Expected: the three new files fail, no such modules.
- [ ] **Step 3: Implement.** `tools.mjs` checks each board with `isBoard` before anything is asked. `company.mjs` maps the lookup's error words with `failureOf`: `usage` is a refusal, `not-found` is `no-file`, `update-plugin` is `helper-too-old`, the rest is `no-answer`. An id comes from a match the helper has shown, so a missing file means that the saved copies are out of step and never that there is no record. No text of the lookup that speaks of `find` or the plugin goes out. `defaultDir()` makes its folder when it is called, so it is called inside a lookup. `newest()` reads through a store whose `fetch` always rejects, so it can only find a saved copy. A version counts when it matches `^\d+\.\d+\.\d+$`. `protocol.mjs` splits at `\n` itself with a `StringDecoder`: Node's `readline` also splits at U+2028. Protocol versions: `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`. The descriptions, which Claude reads too, say what goes in, what comes out and which site is asked, and nothing else:

```text
status      Says which version of the Job Hunt HQ helper is installed, the newest one if a lookup has read it, and which lookups it offers. Contacts no site.
company     Looks up an employer in the public Job Hunt HQ data about US and Canadian sponsorship filings. A name gives matching employers. An id from such a match gives the record with its sources. Downloads data files from hjun-escape.github.io. The name itself is not sent.
posting     Reads one public job post on Greenhouse, Ashby or Lever from its link: title, places, closing date if there is one, and the text. The text is copied from the web and nobody has checked it. Contacts that job board.
still_open  Says for up to 40 job links on Greenhouse, Ashby or Lever whether each post is still listed. Contacts those job boards. not-listed means that the job is not on the company's public list. could-not-check says nothing about the job.
board_jobs  Lists the open jobs of up to 10 public job boards on Greenhouse, Ashby or Lever: title, places and dates, without the posts' texts. The titles are copied from the web and nobody has checked them. Contacts those job boards. could-not-check says nothing about the company.
```

- [ ] **Step 4: Run** `npx vitest run tests/helper` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(helper): add the five lookup tools`.

### Task 5d: What the reviews of Tasks 5a, 5c and 5b left

**After Task 6, before 6b.**

**Files:** Modify `helper/read.mjs`, `helper/jobs.mjs`, and `read.test.ts`, `jobs.test.ts`.

- [ ] **Step 1: Tests of time that a busy computer passes.** On 2026-12-26 thirteen of them failed on a Mac with a load of 40, and all but one passed alone. A limit in milliseconds says more about the computer than about the code. So measure how the time grows, in the same run: the best of three with 1 MB and the best of three with 5 MB, and the second is less than 12 times the first (work in proportion gives about 5, a quadratic one 25). For the rows of `readList` that a fix has already made quick, also count: with 5 MB of equal places `visibleText` is called once for each different line. Beside that one wide limit of 5 seconds for each row, against a hang. Put a quadratic loop into `htmlToText` and one into `readList` in a scratch copy: both must fail.
  The numbers this plan promises are these, on a Mac that is not busy: a post of 5 MB under 1 second, a list of 5 MB under 0.2.
- [ ] **Step 2: Places, failing tests first.**
  - A line break between two words of a place becomes `; `, because it stands between two places there: "London\nParis, France" is "London; Paris, France".
  - A post gets `placesCut: true` when a place was cut at 300 characters, or places were left out behind the 50th or the 1,000th entry. With exactly 50 it has no such field. The comment on `Post` says that the page then asks for the country.
  - A place that is cut ends before a sign of several parts (a flag, a family), by `Intl.Segmenter` over its last 40 letters.
  - Tests only: "Toronto" with and without Canada stays two entries on Ashby. A different place as entry 1,000 is read and one as entry 1,001 is not.
- [ ] **Step 3: Lists, failing tests first.** A list of more than 50,000 jobs is sorted by its dates before it is cut, so that the newest stay. A job that stands twice makes `complete` false only on Greenhouse, where the total counts it. The comment on `complete` says what else makes it false (a job without a title or an id) and that Lever can cut a list without a word, so that `still_open` is asked before a job there counts as gone. Tests for the two breaks nobody noticed: titles of mixed lengths with `break` turned into `continue`, and several boards of which some answer 404 with the rest of the room not counted anew.
- [ ] **Step 4: What is asked, failing tests first.** When one link of a call fails by the helper's own fault, the requests that still wait are not sent: every call has an `AbortController` of its own. A Greenhouse board without any job is asked for the post as well, as one that does not list it: 200 with this job is `open`, 404 keeps `board-empty`.
- [ ] **Step 5: Text, failing tests first,** compared with jsdom: within `svg` and `math` what is not drawn also ends at `</svg>` and `</math>`, and a `p`, `div`, `ul`, `ol`, `li`, `h1` to `h6`, `table` or `br` ends the drawing. The names `ensp`, `emsp`, `thinsp`, `minus`, `le`, `ge`, `rarr`, `larr`, `check`, `bdquo`, `sbquo`, `oelig`, `OElig`, `scaron`, `Scaron` and `infin` are read with their semicolon, and `AMP`, `LT`, `GT`, `QUOT`, `COPY`, `REG` like their small ones. Tests only, each for a break that was not noticed: a word on its own line behind a picture without `]`, then a line that ends in `=`; a line of 39 and one of 40 signs there; another sign on the first line and `]` on the next; `<svg><svg/><title/></svg>`; the whole list of what is never drawn.
- [ ] **Step 6:** `tests/helper` and `npm run typecheck` pass. **Commit** `fix(helper): keep the newest of a long list, and say when places were cut`.

### Task 6b: What the reviews of Task 6 left

**After Task 5d.** Its first step is a fault that both reviewers called important.

**Files:** Modify `helper/company.mjs`, `helper/tools.mjs`, `helper/protocol.mjs`, `plugin/skills/company-lookup/scripts/data.mjs`, and `company`, `tools`, `protocol` and the plugin's data tests.

- [ ] **Step 1: The helper's own faults in the company lookup are errors too, failing tests first.** Only the word `unavailable` is `no-answer`. Every other word that is not in the list (`unexpected`) is thrown on, so that the tool answers `failed` and leaves one note. Look into `error.cause` of an `Unavailable` as `isOfNetwork` does in `jobs.mjs`, with the same function: a refused address (`NotAllowed`) or a `TypeError` that no network throws is a fault. With the real `lookup.mjs` and a made-up web: `answer` throws a `TypeError`; the door refuses the address; a web that calls the bare `performance.now`. Each gives `failed` and one note, and the next name in line is still searched. A broken connection stays `no-answer`.
- [ ] **Step 2: A wrong answer of our own site is not kept for a day, failing tests first,** in `data.mjs`. `get` takes only an object, and for `meta.json` one whose `schemaVersion` is a number. Anything else is not saved, and an older copy is used in its place. So one `[]` for `meta.json` no longer blocks every lookup for a day with "update the helper". This changes the plugin: raise its version, and the test that names it, if the one on master is the same.
- [ ] **Step 3: Waiting in line, failing tests first.** `byName(name, signal)` and `byId(id, signal)`: a search whose caller has given up is skipped when its turn comes, and one that waited 90 seconds answers `no-time` without starting. Eight names on a network that hangs, the first seven cancelled: the eighth starts at once.
- [ ] **Step 4: Small things, failing tests first.**
  - `log` of `createTools` has to be given, as in `createProtocol`.
  - An id that is refused causes no request: the newest version is looked for after the answer, and not after `refused`.
  - `status` makes no folder. `newest()` answers undefined until a lookup has run in this process.
  - `board_jobs` says in its sentence what its data say: "Listed 1 board with 3 jobs. 1 list is not complete. 1 board could not be checked." Its description says that the jobs themselves are in the data.
  - The descriptions of `posting`, `still_open` and `board_jobs` name `hjun-escape.github.io` too, where the number of the newest version is read.
  - An answer that cannot be sent leaves a note and no uncaught rejection. An id that is used twice keeps the second call cancellable.
  - A name has at most 200 signs, counted as a schema does, so 200 emoji pass.
  - Test only: a version `v1.0.0` and `rm 1.0.0` do not count.
- [ ] **Step 5:** `tests/helper`, `tests/plugin` and `npm run typecheck` pass. **Commit** `fix(helper): call its own faults by their name, also in the company lookup`.

### Task 7: The file to install, its page and the newest version

**Files:**
- Create: `helper/manifest.json`, `helper/server.mjs`, `helper/README.md`, `scripts/build-helper.mjs`, `scripts/try-helper.mjs`, `site-static/helper.json`
- Modify: `package.json` (scripts), `pipeline/publish/write.ts`, `README.md` (one row in the Files table), `CONTRIBUTING.md`
- Test: `tests/helper/built.test.ts`, `tests/helper/fake-web.mjs`, `tests/pipeline/write.test.ts`

**Interfaces, produced:**

```js
// scripts/build-helper.mjs, also run by `npm run helper:build`
export async function buildHelper(outDir)   // Promise<{ folder: string, file: string, version: string }>
```

`npm run helper:try -- posting <link>` starts the built helper, asks one tool, prints the answer and ends.

- [ ] **Step 1: Write the failing tests.** `built.test.ts` builds into a temporary folder and starts the built `server.mjs` as its own process with `node --import <file URL of tests/helper/fake-web.mjs>`. That file replaces the global `fetch` with one that answers from the samples and writes each address to a log. The helper itself has no switch for tests. `start` gives every process an empty HOME and TMPDIR of its own: copies are filed under the real address, so a made-up answer in the real folder would be believed for a day. It also adds `--permission`, with reading allowed only in the built folder, `tests/helper`, `tests/plugin/samples`, the log's folder and TMPDIR, and writing only in the last two and in HOME. Every folder, also as HOME and TMPDIR, and the path of `server.mjs` are given as `realpathSync` returns them: temporary folders on a Mac are links, and Node would not even start. `data.mjs` swallows a refused write, so the test looks into HOME and checks that the copies are there. When the process ends, a call that still waits fails with what the process wrote to standard error.

```ts
it("is one file with everything at the top, the same bytes each time", async () => {
  const [a, b] = [await buildHelper(one), await buildHelper(two)];
  expect(readFileSync(a.file).equals(readFileSync(b.file))).toBe(true);
  expect(basename(a.file)).toBe("job-hunt-hq-helper-0.1.0.mcpb");
  expect(Object.keys((await JSZip.loadAsync(readFileSync(a.file))).files).sort()).toEqual([
    "LICENSE", "README.md", "boards.mjs", "company.mjs", "company/data.mjs", "company/lib.mjs", "company/lookup.mjs",
    "jobs.mjs", "manifest.json", "protocol.mjs", "read.mjs", "server.mjs", "tools.mjs", "visible.mjs", "web.mjs",
  ]);
});
it("keeps the names the tracker will call", () => {
  expect(manifest).toMatchObject({ manifest_version: "0.3", name: "job-hunt-hq-helper", display_name: "Job Hunt HQ Helper",
    author: { name: "hjun-escape" }, compatibility: { platforms: ["darwin"], runtimes: { node: ">=20.3.0" } },
    server: { type: "node", entry_point: "server.mjs", mcp_config: { command: "node", args: ["${__dirname}/server.mjs"] } } });
  for (const site of ["greenhouse", "ashby", "lever"]) {
    expect(manifest.user_config[site]).toEqual(
      { type: "boolean", title: expect.any(String), description: expect.any(String), required: false, default: true });
    expect(manifest.server.mcp_config.env[`JHH_${site.toUpperCase()}`]).toBe(`\${user_config.${site}}`);
  }
  expect(manifest.display_name.replace(/[^a-zA-Z0-9_-]/g, "_")).toBe("Job_Hunt_HQ_Helper");
  expect(manifest.tools).toEqual(TOOLS.map(({ name, description }) => ({ name, description })));
});
it("answers like the real thing, asks only its four hosts and writes only its copies", async () => {
  const { home, tmp, log, ...helper } = start();
  await helper.initialize();
  expect(log()).toEqual([]);
  expect(readdirSync(tmp)).toEqual([]);                        // nothing happens at the start, not even a folder
  expect(await helper.call("posting", { link: LINK.greenhouse })).toMatchObject({ outcome: "open" });
  expect(await helper.call("still_open", { links: Object.values(LINK) })).toMatchObject({ outcome: "checked" });
  expect(await helper.call("board_jobs", { boards: ONE_OF_EACH })).toMatchObject({ outcome: "checked", boards: [{ outcome: "listed" }, { outcome: "listed" }, { outcome: "listed" }] });
  expect(await helper.call("company", { name: "databricks" })).toMatchObject({ outcome: "found" });
  expect(new Set(log().map((url) => new URL(url).host))).toEqual(new Set(HOSTS));
  expect(listFiles(home)).toEqual([]);
  expect(listFiles(tmp)).not.toEqual([]);                      // data.mjs swallows a refused write
  for (const file of listFiles(tmp)) expect(file).toMatch(/^job-hunt-hq-[^/]+\//);
  expect(helper.stderr()).toBe("");
});
it("gives the door the clock that only runs forward", async () => {
  // fake-web.mjs sets the time of day back by an hour after the first request to a board, when FAKE_WEB says so.
  const helper = start({ FAKE_WEB: "clock-set-back" });
  const started = performance.now();
  expect(await helper.call("still_open", { links: [LINK.lever, LINK.lever2] })).toMatchObject({ outcome: "checked" });
  expect(performance.now() - started).toBeLessThan(10_000);
});
it("obeys the three switches", async () => {
  const helper = start({ JHH_LEVER: "false" });
  expect(await helper.call("status")).toMatchObject({ boards: { ashby: true, greenhouse: true, lever: false } });
  expect(await helper.call("posting", { link: LINK.lever })).toMatchObject({ why: "switched-off" });
});
it("leaves no rejection uncaught when requests fail or are cancelled, and ends with its input", async () => {
  const helper = start({ FAKE_WEB: "refuse" });                // every request fails
  expect(await helper.call("still_open", { links: Object.values(LINK) })).toMatchObject({ outcome: "checked" });
  expect(await helper.call("company", { name: "databricks" })).toMatchObject({ outcome: "could-not-check" });
  helper.cancel(helper.begin("posting", { link: LINK.lever }));
  expect(await helper.call("status")).toMatchObject({ outcome: "ok" });
  expect(await helper.end()).toBe(0);                          // Node ends with 1 after an uncaught one
});
it("uses nothing it should not", () => {
  const used = helperFiles().flatMap((f) => [...read(f).matchAll(/from "(node:[^"]+)"/g)].map((m) => m[1]));
  expect(new Set(used)).toEqual(new Set(["node:fs", "node:string_decoder", "node:timers/promises"]));
  const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");      // without comments
  for (const f of helperFiles()) if (f !== "server.mjs") expect(code(f)).not.toMatch(/\bglobalThis\b|\bprocess\b|\bimport\(/);
});
it("names in its README every host and every tool", () => {
  for (const word of [...HOSTS, ...TOOLS.map((t) => t.name)]) expect(readme).toContain(word);
  expect(readme).not.toMatch(/\u2014/);
});
it("does not announce a version that is not built yet", () => {
  expect(newest.version.localeCompare(manifest.version, "en", { numeric: true })).toBeLessThanOrEqual(0);
});
```

In `write.test.ts`: `data/v1/helper.json` is written and equals `site-static/helper.json`, and `helperFile('{"version":"1.0"}')` throws with a message that names the file.

- [ ] **Step 2: Run** `npx vitest run tests/helper/built.test.ts tests/pipeline/write.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Manifest:** the fields above, `version` `0.1.0`, `license` MIT, server type `node`, arguments `["${__dirname}/server.mjs"]`. Three settings, passed on as `JHH_GREENHOUSE`, `JHH_ASHBY` and `JHH_LEVER`, each with a title such as "Read posts on Lever" and the description "Turn this off and the helper asks Lever nothing." The app refuses the whole file when a title or a description is missing. A board is off only when its value is exactly `false`. `documentation` and the one entry in `privacy_policies` point to `helper/README.md` on GitHub, `support` to the issues page. The schema is strict: one unknown field and the app refuses the file.
  - **`server.mjs`:** reads the version from its manifest, wires the parts and writes to standard output. `createTools` and `createProtocol` get the same `log`, which writes one line to standard error; `send` adds the line end. The door (`createWeb`) gets `() => performance.now()`, a clock that only runs forward; `createJobs` and `createCompany` get `Date.now`. Never the bare `performance.now`: without its object it throws, the type check does not see it, and every request to a job board would fail. It adds no handler for uncaught rejections: the app has its own, which ends the helper, and starts it anew with the next call. So none may happen, and the test above looks for them. It uses `fetch` on the main thread only. It ends when its input ends, but does not rely on that: in the app the input never ends.
  - **Packing:** jszip with sorted names, `date: new Date(Date.UTC(1980, 0, 1))`, `createFolders: false`, `unixPermissions: 0o644`, `platform: "UNIX"`, DEFLATE level 9.
  - **`helper/README.md`** and the manifest's `long_description` (a short form) carry the design's "What we say at install", without the points about starting a session, which this version cannot do. It says what `not-listed` means: the job is not on the company's public list, and an Ashby job that is shared only by its link can read so while it is still open. The privacy part has one line for each host with what it can see: the internet address of the computer and which files, board, list or post are asked for, and never the words a person looks for. It says that European Lever boards cannot be read. It also says that the names and descriptions of the tools reach Claude like any other tool's, and that inputs and answers do too when Claude uses one. "Removing it" lists the extension and the copies of the public data, with the command `rm -r /tmp/job-hunt-hq-$(id -u)`. The app names no temporary folder to its extensions, so the copies are not in the person's own one, where the skill keeps its copies.
  - **`CONTRIBUTING.md`,** a section "Changing the helper" after "Changing the plugin": raise `version` in `helper/manifest.json` with every change that is released; the release is tagged `helper-v<version>`; raise `site-static/helper.json` only after the file can be downloaded.
  - **`site-static/helper.json`** starts as `{ "version": "0.1.0" }`. Nobody has an older helper, so it announces nothing.
  - **`write.ts`:** `helper.json` is read next to the landing page, checked by an exported `helperFile(text: string): { version: string }`, and written with `json(...)`.
- [ ] **Step 4: Run** `npm run typecheck` and the whole suite in two halves (`npx vitest run --shard=1/2 --maxWorkers=2 --minWorkers=1`, then `2/2`). Expected: PASS. No test can import `server.mjs`, so the typecheck does not read it. Check the built one: `npx tsc --noEmit --allowJs --skipLibCheck --strict --target es2022 --lib es2023,dom,dom.iterable --module esnext --moduleResolution bundler --types node dist/helper/server.mjs`. Expected: no line about `server.mjs`.
- [ ] **Step 5: Ask real job boards, by hand,** at most ten requests to each. Pick public posts, write no name into the repository. `npm run helper:build`, then `npm run helper:try` for: one open post on each service; one number that does not exist on a live board; one board that does not exist; a company by name and by id; `still_open` with five links; `board_jobs` for one board of each service, a large one, and one that does not exist. Expected: `open` with a readable text, `not-listed`, `board-not-found`, `found` twice, five answers in order, lists with their places. Look whether Lever's `country` belongs to `categories.location`. A difference becomes a test with made-up names before it is fixed.
- [ ] **Step 6: Commit** `feat(helper): build the file to install`.

### Task 7b: What the reviews of Tasks 5d, 6b and 7 left

**The last task before the review of the whole branch.** Step 5 of Task 7 was done on 2026-12-26: three lists (1,914 jobs), three open posts, links and boards that do not exist, five links at once and a company by name and id all gave what is written there. Lever's `country` fitted the job's own place in all 315 jobs of one board. Nothing had to be changed for it.

**Files:** Modify `helper/read.mjs`, `helper/jobs.mjs` (a comment), `helper/company.mjs`, `helper/web.mjs`, `helper/server.mjs` (a comment), `helper/tools.mjs` (a comment), `plugin/skills/company-lookup/scripts/data.mjs`, `helper/README.md`, `CONTRIBUTING.md`, `scripts/build-helper.mjs`, and their tests.

- [ ] **Step 1: Places and text, failing tests first.**
  - `placesCut` also when the cut place then equals one that is already there: 300 and 301 letters, in both orders, on Ashby and Lever. A cut country beside a named place does not count, because no place is lost.
  - A `template` hides everything until its own end, also inside a drawing or behind one that was never closed: `<svg><foreignObject><template>a</svg>b</template>c` is "c", `<section><svg><path/></section><template><p>hidden words</p></template>Requirements` is "Requirements".
  - Tests only: the whole list of names that end a drawing, not only those of Task 5d; `</p>` and `</br>` inside one; `<svg><svg><p>a<title/>b</title>c`, `<svg><desc>a<title/>b</title>c</desc></svg>d` and `<math><mi>a<style/>b</style>c</mi></math>d`, all as jsdom reads them; a couple with skin tones at the cut of a place; "Oslo," and "Oslo ,\nParis"; a list of 5 MB whose places hold 90 line breaks each, in proportion.
  - Accepted, and written beside the promise of 0.2 seconds in Task 5d: places with very many line breaks (0.3 seconds) or flags (0.5 seconds) for 5 MB. No real board has them.
- [ ] **Step 2: The company lookup, failing tests first.**
  - `refreshNewest` never rejects, also when the clock throws: everything in it stands in its `try`.
  - A saved copy that cannot be used is dropped, so that the next call asks again and does not fail for a day: a company file `{}` or `{ "error": "x" }`, an index `[null]` or `[{}]`. The good copy that was there before is not replaced by an answer that has not the form of its file: a company has a text `id` and `name`, each entry of an index is what the lookup reads of it.
  - The limit of 20 seconds holds on every Node from 20.3 on. `AbortSignal.any` holds its sources weakly there, so the signal with the time is held by a listener of its own while the request runs, in one function for `web.mjs` and `company.mjs`. Test: the request ends by its limit after memory was cleaned (`--expose-gc`), and the code does not lean on the Node here having the repair: the test looks for the listener.
  - A search whose caller has given up stops between two index files, also when all copies are on the disk.
  - Test only: a name hangs, and an id is answered all the same.
- [ ] **Step 3: The build, failing tests first.**
  - `npm run helper:build` is run once as a program, and the packed README, LICENSE and manifest are compared with their sources. The name of the file is built from `manifest.version` in the test. `buildHelper` refuses a version that is not three numbers.
  - The switches of the manifest have their exact words for each key, so that Greenhouse and Lever cannot be swapped.
  - Behind every lookup the temporary folder holds only `meta.json`, `helper.json`, `index/`, `companies/` and `employers/` below one folder, and no link and no text of a post stands in any file.
  - The six questions from the terminal go one after the other. Programs that a test starts end by themselves after 30 seconds, however the run ends (in `fake-web.mjs`).
  - The numbers 40 and 10 in the README come from `MOST_LINKS` and `MOST_BOARDS` in the test, which also looks for its sentences on full access, on `not-listed` and on what the helper keeps.
- [ ] **Step 4: Words.**
  - `helper/README.md`: every lookup, also one about a job post only, reads the small file with the newest version from the data site; what `company` gives beside the filings; how to check a download (`npm ci`, `npm run helper:build`, `shasum -a 256`, the same number); how a person sees in the app that the helper is connected; whole GitHub addresses for the two links, because the file is packed.
  - `CONTRIBUTING.md`: before the first release the sentence "There is no file to download yet" goes, and then the file is built.
  - The comments that say too much: that `posting` and `still_open` never differ (they never say open and not listed, or open and empty, of one job), how the helper ends (a call that waits for its turn at a job board gets no answer then), and which faults `log` hears of.
- [ ] **Step 5: The two limits in milliseconds that are left,** in `tests/helper/visible.test.ts` and `protocol.test.ts`, measure how the time grows, as those of Task 5d do.
- [ ] **Step 6:** `tests/helper`, `tests/plugin`, `tests/pipeline` and `npm run typecheck` pass. **Commit** `fix(helper): drop a copy that cannot be used, and keep the time limit on every Node`, then `test(helper): hold the names, the numbers and the files of the built helper`.

### Task 7c: What the review of the whole branch left

Small points. No answer of a tool changes its form.

**Files:** Modify `plugin/skills/company-lookup/scripts/data.mjs`, `helper/tools.mjs` (a comment), `helper/read.mjs` (a comment), `helper/README.md`, `helper/manifest.json`, `tests/helper/fake-web.mjs`, and tests in `tests/plugin/data.test.ts`, `tests/helper/web.test.ts` or `company.test.ts`, `read.test.ts`, `built.test.ts`.

- [ ] **Step 1: A file of our site is saved only when the lookup can use it, failing tests first.** Today a wrong answer that has the rough form of its file replaces the good copy and makes every lookup fail for a day. For each row: a good copy of 25 hours is there, the site gives the wrong answer once, the good copy is still used (`stale: true`), and the next call asks again.
  - `meta.json`: `schemaVersion` is a number. When it is 1, `caveats` holds the four texts `general`, `lca`, `perm` and `lmia`, `roles` is an object of texts, and `years` holds for each of the three programs a list `complete` of numbers with at least one. With any other number nothing else is asked for, so that "the data format has changed" is still said.
  - `companies/<id>.json` and `employers/<country>/<part>.json`: each record has a text `name` and an object `sponsorship`, and `pathFor` of its id gives the path that was asked for. In a file of employers each key is the id of its record. So the file of another company is refused.
  - `helper.json`: `version` is three numbers. `newest` in `company.mjs` then needs no check of its own.
  - Every sample in `tests/plugin/samples` and every file that `pipeline/publish/write.ts` makes in its tests is still taken.
- [ ] **Step 2: Tests that notice a break.**
  - The listener of `withLimit` keeps the joined signal alive, and not only the limit: in the program with `--expose-gc`, hold nothing but a `WeakRef` to `withLimit(caller.signal, AbortSignal.timeout(20_000))`, clean the memory a few times, and `deref()` is still there. With `() => {}` as the listener this must fail.
  - `<math><template><mi></math>b` and `<svg><style><desc></style>b` are both "b".
  - The README's five commands under "Check the file" name the script of `package.json`, the tag `helper-v<version>` and the file name that `buildHelper` gives.
- [ ] **Step 3: A test program that hangs ends too.** `fake-web.mjs` starts its limit in a `Worker` that ends the process with SIGKILL, because a timer in the same thread never rings in an endless loop. Where the test runs the program with `--permission`, allow the worker there. Test: a program whose thread is blocked for ten seconds is gone after `FAKE_WEB_LIFE_MS=1000`, within three seconds. An ordinary program still ends by itself, without waiting for the worker.
- [ ] **Step 4: Words.**
  - `tools.mjs`, on `log`: one note at most for a call and the look for the newest version behind it together.
  - `read.mjs`, beside `BLOCKS`: a `template` behind a drawing that was never closed is still shown when an inline tag or a table cell ended the drawing, or when an earlier tag did not stand in order. No real post has shown one.
  - README, "Install", step 1: "To check the file before you open it, see [Check the file](#check-the-file)."
  - The manifest's `long_description`, after "without a question.": "Such a page can also find out whether you looked up an employer, and sometimes when."
- [ ] **Step 5:** `tests/helper`, `tests/plugin`, `tests/pipeline` and `npm run typecheck` pass. **Commit** `fix(plugin): save a file only when the lookup can use it`, then `test(helper): notice a lost time limit and end a program that hangs`.

### Task 8: In the Claude app, with the maintainer

Needs the maintainer at the computer for about ten minutes. Before it: the whole-branch review is done and its findings are fixed.

- [ ] **Step 1:** Make a private check page as an artifact, with `mcp` declared for the server `host:Job_Hunt_HQ_Helper` and its five tools. It asks `status` by itself when it opens, has one button for each lookup, and keeps a list on the page of what it asked, when, how long it took and what came back. Its source stays in `.superpowers/sdd/` of the main checkout, which git ignores. The same folder in a worktree is not ignored.
- [ ] **Step 2:** Run `npm run helper:build` and note `shasum -a 256` of the file beside the commit it was built from, because `dist/` is not in git and an older build has the same name. Copy the file to the Downloads folder, because Finder does not show the hidden folder it is built in. The maintainer installs it and reads the install screen. Note what it shows, and whether the three switches are in the settings.
- [ ] **Step 3:** Press one button until it is answered, then close the page and open it again. Only this second opening counts, because the app needs up to a minute to connect a new helper. Settle the open points and write each down as seen or not seen:
  - does `status` go out by itself when the page opens beside a session, and does the app ask anything;
  - does the page reach the helper when it is opened **from the Artifacts list with no session open**. Close the page beside the session first: last time the press came from that one;
  - do the lookups work inside the app, where Node runs in another way than in a terminal: `posting`, `still_open` with five links, `company` by name, `board_jobs` with ten boards: its time and size;
  - does a switch that is turned off reach the helper without a restart of the app.
- [ ] **Step 4:** The maintainer removes the helper with only the written steps. Check that the extension's folder and `/tmp/job-hunt-hq-<user number>` are gone, and that the copies were there before. Delete the check page.
- [ ] **Step 5:** Write the results into the design ("What the test showed", the sentence in "What the person sees" that depends on the first point, its status line and its install text) and into the sentence of `helper/README.md` on where we have seen it work. The README is packed into the file, so build it again after that. Commit `docs: note what helper 1 showed in the app`.
- [ ] **Step 6:** Scan the branch for personal data and real employer names. Then ask the maintainer whether to push and open a pull request.

## After this plan

- **The tracker's half:** the optional ability with one command that prints the whole list, "Helper on this computer" in Settings, the buttons "Look up company", "Fill from link" and "Still open?", and in the main README the install steps, the sentences about data and about "nothing is sent in the background". It also makes the release. The page may start 30 calls a minute, 8 at once, and stops waiting after about two minutes, so it asks `still_open` with up to 40 links at a time and `board_jobs` with up to 10 boards of one service, one call after the other. A page that is hidden gets "server unavailable" from the app before the helper is asked.
- **The form filling skill** runs `tests/job-links.json` too. Its `parseLink` answers `not-supported` for Lever, and for the words it does not have.
- **Helper 2:** `start_fill`, the ids in `status`, and whether the skill was set up.
