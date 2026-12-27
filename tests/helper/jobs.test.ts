// @vitest-environment node
import { createServer, type AddressInfo, type Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Site } from "../../helper/boards.mjs";
import { createJobs, LIMITS } from "../../helper/jobs.mjs";
import { createWeb, NotAllowed, type Web } from "../../helper/web.mjs";
import ashbyBoard from "./samples/ashby-board.json";
import greenhousePost from "./samples/greenhouse-job.json";
import leverPost from "./samples/lever-job.json";

/** The job of the samples on Ashby and on Lever, and jobs beside it. */
const U = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const OTHER = "11111111-2222-4333-8444-555555555555";
const THIRD = "66666666-7777-4888-9999-aaaaaaaaaaaa";

const LINK: Record<Site, string> = {
  greenhouse: "https://job-boards.greenhouse.io/cloverlegal/jobs/4012345",
  ashby: `https://jobs.ashbyhq.com/sablemedia/${U}`,
  lever: `https://jobs.lever.co/OakLine/${U}`,
};
const POST = {
  greenhouse: "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs/4012345",
  lever: `https://api.lever.co/v0/postings/OakLine/${U}`,
};
const BOARD: Record<Site, string> = {
  greenhouse: "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs",
  ashby: "https://api.ashbyhq.com/posting-api/job-board/sablemedia",
  lever: "https://api.lever.co/v0/postings/OakLine?mode=json&limit=1",
};
/** Where all the jobs of the same boards stand. */
const LIST: Record<Site, string> = { ...BOARD, lever: "https://api.lever.co/v0/postings/OakLine?mode=json" };

/** The same boards, as `boardJobs` takes them. */
const GREENHOUSE = { site: "greenhouse", board: "cloverlegal" } as const;
const ASHBY = { site: "ashby", board: "sablemedia" } as const;
const LEVER = { site: "lever", board: "OakLine" } as const;

/**
 * What stands at an address: a status, a body as text or as JSON, a whole response, "never" for no answer at all,
 * and null for a refused connection.
 */
type Answer = unknown;
/** A board of each service that lists the job of its link, and the post itself where it has an address. */
const ALL_OPEN: Record<string, Answer> = {
  [POST.greenhouse]: greenhousePost,
  [BOARD.greenhouse]: { jobs: [{ id: 4012345 }], meta: { total: 1 } },
  [BOARD.ashby]: ashbyBoard,
  [POST.lever]: leverPost,
  [BOARD.lever]: [leverPost],
  [LIST.lever]: [leverPost],
};

/** The address of every request, in order. */
let requests: string[] = [];
/** The time each request was given. */
let timesGiven: (number | undefined)[] = [];
beforeEach(() => {
  requests = [];
  timesGiven = [];
});
afterEach(() => vi.restoreAllMocks());

/** The door to the network, without a network and without turns. */
const webWith = (answers: Record<string, Answer>): Web => async (url, { signal, timeoutMs } = {}) => {
  signal?.throwIfAborted();
  requests.push(url);
  timesGiven.push(timeoutMs);
  const answer = answers[url] ?? null;
  if (answer === null) throw new TypeError("fetch failed");
  if (answer === "never") {
    const timeout = AbortSignal.timeout(timeoutMs!);
    const over = signal ? AbortSignal.any([signal, timeout]) : timeout;
    return new Promise((_, reject) => over.addEventListener("abort", () => reject(over.reason)));
  }
  if (answer instanceof Response) return answer;
  if (typeof answer === "number") return new Response(answer === 204 ? null : `{"error":"Job not found"}`, { status: answer });
  return new Response(typeof answer === "string" ? answer : JSON.stringify(answer));
};

const NOON = Date.UTC(2026, 11, 25, 12);
const ON: Record<Site, boolean> = { ashby: true, greenhouse: true, lever: true };
/** The jobs of ALL_OPEN, except where `answers` says otherwise. */
const jobsWith = (
  answers: Record<string, Answer> = {},
  options: { limits?: Partial<typeof LIMITS>; on?: typeof ON } = {},
) =>
  createJobs({
    web: webWith({ ...ALL_OPEN, ...answers }),
    now: () => NOON,
    on: options.on ?? ON,
    ...(options.limits && { limits: { ...LIMITS, ...options.limits } }),
  });

const withAnswers = (site: Site, post: Answer, board: Answer) =>
  jobsWith({ ...(site !== "ashby" && { [POST[site]]: post }), [BOARD[site]]: board });
const switchedOff = (site: Site) => jobsWith({}, { on: { ...ON, [site]: false } });
/** Services that answer at once and services that never do. */
const withLimits = (limits: Partial<typeof LIMITS>, how: Partial<Record<Site, "quick" | "never">>) => {
  const silent = Object.entries(how).filter(([, speed]) => speed === "never").map(([site]) => site as Site);
  const addresses = silent.flatMap((site) => [BOARD[site], LIST[site], ...(site === "ashby" ? [] : [POST[site]])]);
  return jobsWith(Object.fromEntries(addresses.map((url) => [url, "never"])), { limits });
};

/** What `posting` and `stillOpen` say about the same link. */
async function bothSay(jobs: ReturnType<typeof createJobs>, link: string) {
  const { post, page, checkedAt, ...posting } = await jobs.posting(link);
  return { posting, stillOpen: (await jobs.stillOpen([link])).jobs[0] };
}
const unsure = (why: string) => ({ outcome: "could-not-check", why });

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
  ] as [Site, Answer, Answer, object][])("%s, post %j, board %j", async (site, post, board, verdict) => {
    const jobs = withAnswers(site, post, board);
    expect(await jobs.posting(LINK[site])).toMatchObject(verdict);
    expect((await jobs.stillOpen([LINK[site]])).jobs[0]).toMatchObject(verdict);
  });
});

describe("an answer that proves nothing", () => {
  // The board is asked only where there is no post, or its post is 404.
  it.each([
    ["greenhouse, a list that does not say how long it is", "greenhouse", 404, { jobs: [{ id: 1 }] }],
    ["greenhouse, an empty list that says there are jobs", "greenhouse", 404, { jobs: [], meta: { total: 3 } }],
    ["greenhouse, more jobs than it says there are", "greenhouse", 404, { jobs: [{ id: 1 }, { id: 2 }], meta: { total: 1 } }],
    ["greenhouse, jobs without an id", "greenhouse", 404, { jobs: [{ id: 1 }, { title: "Data Analyst" }], meta: { total: 2 } }],
    ["greenhouse, a list that is none", "greenhouse", 404, { jobs: { 0: { id: 1 } }, meta: { total: 1 } }],
    ["ashby, jobs without an id", "ashby", null, { jobs: [{ id: OTHER }, null] }],
    ["ashby, null in place of the first job", "ashby", null, { jobs: [null, { id: OTHER }] }],
    ["ashby, a job whose id is no id", "ashby", null, { jobs: [{ id: { is: OTHER } }] }],
    ["ashby, a bare list", "ashby", null, [{ id: OTHER }]],
    ["ashby, null", "ashby", null, "null"],
    ["ashby, no body", "ashby", null, ""],
    ["lever, an error with the status of an answer", "lever", 404, { ok: false, error: "Document not found" }],
    ["lever, a post without an id", "lever", 404, [{}]],
    ["lever, the board refuses", "lever", 404, null],
    ["lever, a post that is an error", "lever", { ok: false, error: "Document not found" }, [{ id: OTHER }]],
    ["lever, a post without a title", "lever", { id: U }, [{ id: OTHER }]],
    ["lever, another post", "lever", { ...leverPost, id: OTHER }, [{ id: OTHER }]],
    ["lever, a post that is null", "lever", "null", [{ id: OTHER }]],
    ["lever, a post that is a list", "lever", [leverPost], [{ id: OTHER }]],
    ["lever, a post that is no JSON", "lever", "<html>", [{ id: OTHER }]],
    ["lever, a post whose connection is refused", "lever", null, [{ id: OTHER }]],
  ] as [string, Site, Answer, Answer][])("%s", async (_, site, post, board) => {
    const said = { ...unsure("no-answer"), job: expect.stringContaining(site) };
    expect(await bothSay(withAnswers(site, post, board), LINK[site])).toEqual({ posting: said, stillOpen: said });
  });

  it.each([
    ["ashby", "posting_1"], ["ashby", `job_${OTHER}`], ["ashby", "  "], ["ashby", 5],
    ["greenhouse", OTHER], ["greenhouse", "gh-4012345"], ["greenhouse", 0], ["greenhouse", 1e21],
    ["lever", "posting_1"], ["lever", 5],
  ] as [Site, unknown][])("%s, a job whose id is %j, which is none of that service", async (site, id) => {
    const good = { id: site === "greenhouse" ? 1 : OTHER };
    const board = site === "lever" ? [{ id }] : { jobs: [good, { id }], ...(site === "greenhouse" && { meta: { total: 2 } }) };
    const said = { ...unsure("no-answer"), job: expect.stringContaining(site) };
    expect(await bothSay(withAnswers(site, 404, board), LINK[site])).toEqual({ posting: said, stillOpen: said });
  });

  it("greenhouse, the same job twice where the board says that it has two", async () => {
    for (const same of [[{ id: 1 }, { id: 1 }], [{ id: 1 }, { id: " 1 " }], [{ id: 1 }, { id: 2 }, { id: 2 }]]) {
      const jobs = withAnswers("greenhouse", 404, { jobs: same, meta: { total: same.length } });
      expect(await bothSay(jobs, LINK.greenhouse)).toMatchObject({ posting: unsure("no-answer"), stillOpen: unsure("no-answer") });
    }
  });

  it("ashby, a board on which every job is shared only by its link", async () => {
    const board = { jobs: [{ id: OTHER, isListed: false }, { id: THIRD, isListed: false }] };
    expect(await bothSay(withAnswers("ashby", null, board), LINK.ashby)).toMatchObject({
      posting: unsure("board-empty"), stillOpen: unsure("board-empty"),
    });
    // One job that is listed is enough, and only a clear false takes one off the list.
    for (const isListed of [true, undefined, null, "false", 0]) {
      const some = { jobs: [...board.jobs, { id: "77777777-8888-4999-8aaa-bbbbbbbbbbbb", isListed }] };
      expect(await bothSay(withAnswers("ashby", null, some), LINK.ashby)).toMatchObject({
        posting: { outcome: "not-listed" }, stillOpen: { outcome: "not-listed" },
      });
    }
  });

  it.each([204, 206, 301, 401, 403, 410, 429, 500, 503])("status %i of a post or a board", async (status) => {
    // Every body reads like a real one: only the status speaks against it.
    const answer = (body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status });
    for (const site of ["ashby", "greenhouse", "lever"] as const) {
      const board = answer({ jobs: [{ id: 1 }], meta: { total: 1 } });
      expect(await withAnswers(site, 404, site === "lever" ? answer([{ id: 1 }]) : board).posting(LINK[site]), site)
        .toMatchObject(unsure("no-answer"));
    }
    for (const site of ["greenhouse", "lever"] as const) {
      expect(await withAnswers(site, answer(ALL_OPEN[POST[site]]), ALL_OPEN[BOARD[site]]).posting(LINK[site]), site)
        .toMatchObject(unsure("no-answer"));
    }
  });

  it("does not ask the board when the post gave no clear answer", async () => {
    for (const post of [500, null, "<html>", { id: 1 }]) await withAnswers("greenhouse", post, 404).posting(LINK.greenhouse);
    expect(requests).toEqual(Array(4).fill(POST.greenhouse));
  });

  it("believes neither side when a board lists a post that its service does not find", async () => {
    expect(await jobsWith({ [POST.greenhouse]: 404 }).posting(LINK.greenhouse)).toMatchObject(unsure("no-answer"));
    const lever = await bothSay(jobsWith({ [POST.lever]: 404 }), LINK.lever);
    expect(lever).toMatchObject({ posting: unsure("no-answer"), stillOpen: unsure("no-answer") });
  });
});

describe("a Greenhouse job that its whole board does not list", () => {
  const board = { jobs: [{ id: 1 }, { id: 2 }], meta: { total: 2 } };

  it.each([
    [greenhousePost, { outcome: "open" }],
    [404, { outcome: "not-listed" }],
    [500, unsure("no-answer")],
    [410, unsure("no-answer")],
    [null, unsure("no-answer")],
    ["<html>", unsure("no-answer")],
    [{ ...greenhousePost, id: 1 }, unsure("no-answer")],
    [{ id: 4012345 }, unsure("no-answer")],
  ])("is asked for by itself: %j", async (post, verdict) => {
    const jobs = withAnswers("greenhouse", post, board);
    expect((await jobs.stillOpen([LINK.greenhouse])).jobs).toEqual([{ ...verdict, job: "greenhouse/cloverlegal/4012345" }]);
    expect(requests).toEqual([BOARD.greenhouse, POST.greenhouse]);
    expect(await jobs.posting(LINK.greenhouse)).toMatchObject(verdict);
  });

  it("is not asked for when its board lists it, or when the board proves nothing", async () => {
    const answers = [ALL_OPEN[BOARD.greenhouse], { ...board, meta: { total: 3 } }, { jobs: [], meta: { total: 3 } }, { jobs: [] }, 404, 500, null];
    for (const answer of answers) await jobsWith({ [BOARD.greenhouse]: answer }).stillOpen([LINK.greenhouse]);
    expect(requests).toEqual(Array(answers.length).fill(BOARD.greenhouse));
  });

  it.each([
    [greenhousePost, { outcome: "open" }],
    [404, unsure("board-empty")],
    [500, unsure("no-answer")],
    [null, unsure("no-answer")],
    [{ ...greenhousePost, id: 1 }, unsure("no-answer")],
  ])("is asked for by itself too when its board lists no job at all: %j", async (post, verdict) => {
    const jobs = withAnswers("greenhouse", post, { jobs: [], meta: { total: 0 } });
    expect((await jobs.stillOpen([LINK.greenhouse])).jobs).toEqual([{ ...verdict, job: "greenhouse/cloverlegal/4012345" }]);
    expect(requests).toEqual([BOARD.greenhouse, POST.greenhouse]);
    expect(await jobs.posting(LINK.greenhouse)).toMatchObject(verdict);
  });

  it("is asked for once, however often it is named, and its board as well", async () => {
    const other = "https://job-boards.greenhouse.io/cloverlegal/jobs/77";
    const jobs = jobsWith({ [BOARD.greenhouse]: board, [`${BOARD.greenhouse}/77`]: 404 });
    const read = await jobs.stillOpen([LINK.greenhouse, other, `${LINK.greenhouse}?gh_src=x`, other]);
    expect(read.jobs.map(({ outcome }) => outcome)).toEqual(["open", "not-listed", "open", "not-listed"]);
    expect(requests).toEqual([BOARD.greenhouse, POST.greenhouse, `${BOARD.greenhouse}/77`]);
  });

  it("says that the time is up when it ends before the post has answered", async () => {
    const jobs = jobsWith({ [BOARD.greenhouse]: board, [POST.greenhouse]: "never" }, { limits: { totalMs: 50 } });
    expect((await jobs.stillOpen([LINK.greenhouse])).jobs[0]).toMatchObject(unsure("no-time"));
  });
});

it("never says open of a job in one function and not-listed in the other", async () => {
  const id = { greenhouse: 4012345, ashby: U, lever: U };
  for (const site of ["greenhouse", "ashby", "lever"] as const) {
    const own = { id: id[site] };
    const good = { id: site === "greenhouse" ? 1 : OTHER };
    const lists: any[][] = [[], [own], [good], [good, own], [good, good], [good, { id: "x" }], [{ ...own, isListed: false }], [{ ...good, isListed: false }]];
    const boards = site === "lever" ? lists : lists.flatMap((jobs) => [0, 1, 2].map((total) => ({ jobs, meta: { total } })));
    const posts = site === "ashby" ? [null] : [ALL_OPEN[POST[site]], 404, 500, good, own];
    for (const post of posts) {
      for (const board of [...boards, 404, 500]) {
        const { posting, stillOpen } = await bothSay(withAnswers(site, post, board), LINK[site]);
        const said = new Set([posting.outcome, stillOpen.outcome]);
        expect([post, board, said.has("open") && said.has("not-listed")]).toEqual([post, board, false]);
      }
    }
  }
});

describe("a post that is open", () => {
  it("gives an open post with its page and time", async () => {
    expect(await jobsWith().posting(`${LINK.greenhouse}?utm_source=x`)).toEqual({
      outcome: "open", job: "greenhouse/cloverlegal/4012345", checkedAt: "2026-12-25T12:00:00.000Z",
      page: "https://job-boards.greenhouse.io/cloverlegal/jobs/4012345", post: expect.objectContaining({ title: "Data Analyst" }),
    });
    expect(requests).toEqual([POST.greenhouse]);
  });

  it("reads the right one of a board's posts, and a Lever post without its board", async () => {
    const [job] = ashbyBoard.jobs;
    const board = { jobs: [{ ...job, id: OTHER, title: "Counsel" }, job, { ...job, id: THIRD, title: "Editor" }] };
    const jobs = jobsWith({ [BOARD.ashby]: board });
    expect(await jobs.posting(LINK.ashby)).toMatchObject({ outcome: "open", post: { title: "Product Manager" } });
    expect(await jobs.posting(LINK.lever)).toMatchObject({ outcome: "open", post: { title: "Platform Engineer" } });
    expect(requests).toEqual([BOARD.ashby, POST.lever]);
  });

  it("gives each place with what its board says of the country", async () => {
    const jobs = jobsWith();
    const at = async (site: Site) => {
      const { post } = await jobs.posting(LINK[site]);
      return [post?.places, post?.countries];
    };
    expect(await at("greenhouse")).toEqual([["Seoul, South Korea"], [null]]);
    expect(await at("ashby")).toEqual([["Toronto", "Remote, Canada"], ["Canada", "Canada"]]);
    expect(await at("lever")).toEqual([["Berlin", "Lyon, France"], ["DE", null]]);
  });

  it("gives the board's name as people read it, and the link's form everywhere else", async () => {
    const address = "https://api.ashbyhq.com/posting-api/job-board/Sable%20Media%20Lab";
    expect(await jobsWith({ [address]: ashbyBoard }).posting(`https://jobs.ashbyhq.com/Sable%20Media%20Lab/${U}`)).toMatchObject({
      job: `ashby/sable%20media%20lab/${U}`,
      page: `https://jobs.ashbyhq.com/Sable%20Media%20Lab/${U}`,
      post: { board: "Sable Media Lab" },
    });
    expect(requests).toEqual([address]);
  });

  it("knows a job whose id is written in capitals or as text", async () => {
    const jobs = jobsWith({
      [BOARD.ashby]: { jobs: [{ ...ashbyBoard.jobs[0], id: U.toUpperCase() }] },
      [POST.lever]: { ...leverPost, id: U.toUpperCase() },
      [BOARD.greenhouse]: { jobs: [{ id: "4012345" }], meta: { total: 1 } },
    });
    expect(await jobs.posting(LINK.ashby)).toMatchObject({ outcome: "open", post: { title: "Product Manager" } });
    expect(await jobs.posting(LINK.lever)).toMatchObject({ outcome: "open", post: { title: "Platform Engineer" } });
    expect((await jobs.stillOpen(Object.values(LINK))).jobs.map((job) => job.outcome)).toEqual(["open", "open", "open"]);
  });

  it("knows an id with spaces around it, of the job itself and of another one", async () => {
    const [job] = ashbyBoard.jobs;
    const at = (id: string) => jobsWith({ [BOARD.ashby]: { jobs: [{ ...job, id }] }, [POST.lever]: { ...leverPost, id } });
    const jobs = at(` ${U}\n`);
    expect(await jobs.posting(LINK.ashby)).toMatchObject({ outcome: "open", post: { title: "Product Manager" } });
    expect(await jobs.posting(LINK.lever)).toMatchObject({ outcome: "open", post: { title: "Platform Engineer" } });
    expect((await jobs.stillOpen([LINK.ashby, LINK.lever])).jobs.map((read) => read.outcome)).toEqual(["open", "open"]);
    expect(await bothSay(at(`\t${OTHER} `), LINK.ashby)).toMatchObject({
      posting: { outcome: "not-listed" }, stillOpen: { outcome: "not-listed" },
    });
  });

  it("reads an Ashby job that is shared only by its link, because that link works", async () => {
    const jobs = jobsWith({ [BOARD.ashby]: { jobs: [{ ...ashbyBoard.jobs[0], isListed: false }] } });
    expect(await jobs.posting(LINK.ashby)).toMatchObject({ outcome: "open", post: { title: "Product Manager" } });
    expect((await jobs.stillOpen([LINK.ashby])).jobs[0]).toHaveProperty("outcome", "open");
  });

  it("finds a job on a list that is not whole", async () => {
    const jobs = jobsWith({ [BOARD.greenhouse]: { jobs: [{}, { id: 4012345 }], meta: { total: 90 } } });
    expect((await jobs.stillOpen([LINK.greenhouse])).jobs[0]).toHaveProperty("outcome", "open");
  });

  it("does not read a listed Ashby post that has no title", async () => {
    expect(await jobsWith({ [BOARD.ashby]: { jobs: [{ id: U }] } }).posting(LINK.ashby)).toMatchObject(unsure("no-answer"));
  });
});

describe("many links at once", () => {
  const leverLinks = (...ids: string[]) => ids.map((id) => `https://jobs.lever.co/OakLine/${id}`);
  const leverPosts = (...ids: string[]) =>
    Object.fromEntries(ids.map((id) => [`https://api.lever.co/v0/postings/OakLine/${id}`, { ...leverPost, id }]));

  /** How many requests each host got. */
  function count(urls: string[]) {
    const hosts: Record<string, number> = {};
    for (const { host } of urls.map((url) => new URL(url))) hosts[host] = (hosts[host] ?? 0) + 1;
    return hosts;
  }

  it("asks each board once, whatever the spelling, and Lever once for each job", async () => {
    const threeOnOneAshbyBoardInTwoSpellings = [
      LINK.ashby, `https://jobs.ashbyhq.com/SableMedia/${OTHER}/application`, `https://jobs.ashbyhq.com/SABLEMEDIA/${U}`,
    ];
    const twoOnOneGreenhouseBoard = [LINK.greenhouse, "https://boards.greenhouse.io/CloverLegal/jobs/77"];
    const twoOpenOnLever = leverLinks(U, OTHER);
    const gone = { "https://boards-api.greenhouse.io/v1/boards/CloverLegal/jobs/77": 404 };
    const { jobs } = await jobsWith({ ...leverPosts(U, OTHER), ...gone }).stillOpen([
      ...threeOnOneAshbyBoardInTwoSpellings, ...twoOnOneGreenhouseBoard, ...twoOpenOnLever, twoOpenOnLever[0],
    ]);
    // Greenhouse is asked once more, for the job that its board does not list.
    expect(count(requests)).toEqual({ "api.ashbyhq.com": 1, "boards-api.greenhouse.io": 2, "api.lever.co": 2 });
    expect(jobs.map(({ outcome }) => outcome)).toEqual([
      "open", "not-listed", "open", "open", "not-listed", "open", "open", "open",
    ]);
  });

  it("asks Lever's board once, after the first post that is gone", async () => {
    const gone = Object.fromEntries([OTHER, THIRD].map((id) => [`https://api.lever.co/v0/postings/OakLine/${id}`, 404]));
    const { jobs } = await jobsWith(gone).stillOpen(leverLinks(OTHER, U, THIRD));
    expect(jobs.map(({ outcome }) => outcome)).toEqual(["not-listed", "open", "not-listed"]);
    expect(requests.filter((url) => url === BOARD.lever)).toHaveLength(1);
    expect(requests).toHaveLength(4);
  });

  it("does not take two Lever boards for one because only their capitals differ", async () => {
    const small = "https://api.lever.co/v0/postings/oakline";
    const gone = { [POST.lever]: 404, [BOARD.lever]: [{ id: OTHER }], [`${small}/${U}`]: 404, [`${small}?mode=json&limit=1`]: 404 };
    const { jobs } = await jobsWith(gone).stillOpen([LINK.lever, `https://jobs.lever.co/oakline/${U}`]);
    expect(jobs).toEqual([
      { outcome: "not-listed", job: `lever/OakLine/${U}` },
      { ...unsure("board-not-found"), job: `lever/oakline/${U}` },
    ]);
  });

  it("answers in the order of the links, a bad link included", async () => {
    const { checkedAt, jobs: all } = await jobsWith().stillOpen([LINK.lever, "https://grnh.se/ab12cd", LINK.ashby]);
    expect(checkedAt).toBe("2026-12-25T12:00:00.000Z");
    expect(all).toEqual([
      { outcome: "open", job: `lever/OakLine/${U}` },
      { outcome: "could-not-check", why: "not-supported" },
      { outcome: "open", job: `ashby/sablemedia/${U}` },
    ]);
  });

  it("does not let one board that fails speak for another", async () => {
    const { jobs } = await jobsWith({ [BOARD.ashby]: null, [BOARD.greenhouse]: 404 })
      .stillOpen([LINK.ashby, LINK.greenhouse, LINK.lever]);
    expect(jobs).toMatchObject([unsure("no-answer"), unsure("board-not-found"), { outcome: "open" }]);
  });

  it("asks again the next time", async () => {
    const jobs = jobsWith();
    for (let i = 0; i < 2; i++) await jobs.stillOpen([LINK.ashby, LINK.lever]);
    expect(requests).toEqual([BOARD.ashby, POST.lever, BOARD.ashby, POST.lever]);
  });

  it("asks 40 Lever links a second apart through the real door, and stops with the caller", async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `${U.slice(0, -2)}${10 + i}`);
    const stop = new AbortController();
    let time = 0;
    const starts: number[] = [];
    const web = createWeb({
      version: "0.1.0",
      now: () => time,
      wait: async (ms) => void (time += ms),
      fetch: async (url) => {
        if (starts.push(time) === 45) stop.abort();
        return Response.json({ ...leverPost, id: url.slice(url.lastIndexOf("/") + 1) });
      },
    });
    const jobs = createJobs({ web, now: () => NOON, on: ON });
    const all = await jobs.stillOpen(leverLinks(...ids));
    expect(all.jobs).toEqual(ids.map((id) => ({ outcome: "open", job: `lever/OakLine/${id}` })));
    expect(starts).toEqual(ids.map((_, i) => i * 1000));

    await expect(jobs.stillOpen(leverLinks(...ids), stop.signal)).rejects.toThrow();
    expect(starts).toHaveLength(45);
  });

  describe("that share one line at a job board", () => {
    /** The real door, on a clock of its own: when that shows 90 seconds, the time of every call is up. */
    function throughTheDoor(reply: (url: string) => Response) {
      const calls: AbortController[] = [];
      vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
        const limit = new AbortController();
        if (ms === LIMITS.totalMs) calls.push(limit);
        return limit.signal;
      });
      let time = 0;
      const sent: string[] = [];
      const web = createWeb({
        version: "0.1.0",
        now: () => time,
        wait: async (ms) => {
          // Until the answers that are there have been read.
          for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
          time += ms;
          if (time >= LIMITS.totalMs) for (const call of calls) call.abort(new DOMException("x", "TimeoutError"));
        },
        fetch: async (url) => (sent.push(url), reply(url)),
      });
      return { sent, jobs: createJobs({ web, now: () => NOON, on: ON }) };
    }
    /** No post is there, and every board lists another job. */
    const allGone = (url: string) => {
      if (/\/(jobs\/\d+|[0-9a-f-]{36})$/.test(url)) return new Response("{}", { status: 404 });
      return Response.json(url.includes("lever") ? [{ id: OTHER }] : { jobs: [{ id: 1 }], meta: { total: 1 } });
    };

    it.each([
      ["lever", (i: number) => `https://jobs.lever.co/OakLine${i}/${U}`],
      ["greenhouse", (i: number) => `https://job-boards.greenhouse.io/oakline${i}/jobs/4012345`],
    ])("answers the first links in full when two calls at once run out of time: %s", async (_, linkOf) => {
      const { sent, jobs } = throughTheDoor(allGone);
      const links = Array.from({ length: 80 }, (_, i) => linkOf(i));
      const read = await Promise.all([jobs.stillOpen(links.slice(0, 40)), jobs.stillOpen(links.slice(40))]);
      const said = read.map((call) => call.jobs.map((job) => ("why" in job ? job.why : job.outcome)));
      // Each job that is gone needs two requests, and 90 seconds have room for 90.
      expect(said).toEqual([Array(40).fill("not-listed"), [...Array(4).fill("not-listed"), ...Array(36).fill("no-time")]]);
      expect(sent).toHaveLength(90);
    });

    it.each(["lever", "greenhouse"] as const)("asks for the board of a post that is gone ahead of links that wait: %s", async (site) => {
      const { sent, jobs } = throughTheDoor(allGone);
      const links = Array.from({ length: 5 }, (_, i) => (site === "lever" ? `https://jobs.lever.co/Fernway${i}/${U}` : `https://job-boards.greenhouse.io/fernway${i}/jobs/1`));
      const [read] = await Promise.all([jobs.posting(LINK[site]), jobs.stillOpen(links)]);
      expect(read).toHaveProperty("outcome", "not-listed");
      expect([sent[0], sent[2]]).toEqual([POST[site], BOARD[site]]);
    });
  });

  it("answers no link with no job", async () => {
    expect(await jobsWith().stillOpen([])).toEqual({ checkedAt: "2026-12-25T12:00:00.000Z", jobs: [] });
  });
});

describe("the time of an answer", () => {
  it("is the time at which the call began, however long its requests take", async () => {
    let time = NOON;
    const answers = webWith({ ...ALL_OPEN, [POST.greenhouse]: 404, [BOARD.greenhouse]: { jobs: [{ id: 1 }], meta: { total: 1 } } });
    const web: Web = (url, init) => {
      time += 60_000;
      return answers(url, init);
    };
    const jobs = createJobs({ web, now: () => time, on: ON });
    expect(await jobs.posting(LINK.greenhouse)).toHaveProperty("checkedAt", "2026-12-25T12:00:00.000Z");
    expect(time).toBe(NOON + 120_000);
    expect(await jobs.stillOpen(Object.values(LINK))).toHaveProperty("checkedAt", "2026-12-25T12:02:00.000Z");
    expect(time).toBe(NOON + 360_000);
  });
});

describe("a fault", () => {
  /** What both functions do when the door to the network behaves like this. */
  async function bothWith(web: Web, limits = LIMITS) {
    const jobs = createJobs({ web, now: () => NOON, on: ON, limits });
    const failed = (error: unknown) => ({ failed: error });
    return Promise.all([
      jobs.posting(LINK.lever).catch(failed),
      jobs.stillOpen([LINK.lever, LINK.ashby]).then((read) => read.jobs[0], failed),
    ]);
  }

  it.each([
    new NotAllowed("The helper does not ask this address."),
    new TypeError("Cannot read properties of undefined (reading 'status')"),
    Object.assign(new TypeError('Value of "this" must be of type Performance'), { code: "ERR_INVALID_THIS" }),
    new TypeError("Failed to parse URL from x", { cause: new TypeError("Invalid URL") }),
    new RangeError("Maximum call stack size exceeded"),
    new ReferenceError("x is not defined"),
    new Error("fetch failed"),
    new DOMException("x", "DataCloneError"),
    "no error at all",
  ].map((error) => [String(error), error]))("of the helper itself goes to the caller as it is: %s", async (_, error) => {
    const web: Web = async () => {
      throw error;
    };
    const [posting, stillOpen] = (await bothWith(web)) as { failed: unknown }[];
    expect(posting.failed).toBe(error);
    expect(stillOpen.failed).toBe(error);
  });

  it("in the clock of the door is one of the helper", async () => {
    const now = () => {
      throw new TypeError("Illegal invocation");
    };
    const web = createWeb({ version: "0.1.0", now, fetch: async () => Response.json(leverPost) });
    const fault = { failed: expect.objectContaining({ message: "Illegal invocation" }) };
    expect(await bothWith(web)).toEqual([fault, fault]);
  });

  it.each([
    new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") }),
    new TypeError("terminated"),
    new DOMException("The operation was aborted due to timeout", "TimeoutError"),
    new DOMException("This operation was aborted", "AbortError"),
  ].map((error) => [String(error), error]))("of the network proves nothing, before an answer and within its body: %s", async (_, error) => {
    const broken = () => new Response(new ReadableStream({ pull: (body) => body.error(error) }));
    const webs: Web[] = [async () => Promise.reject(error), async () => broken()];
    for (const web of webs) expect(await bothWith(web)).toMatchObject([unsure("no-answer"), unsure("no-answer")]);
  });

  describe("in one of many requests", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `${U.slice(0, -2)}${10 + i}`);
    const links = ids.map((id) => `https://jobs.lever.co/OakLine/${id}`);
    const boards = ids.map((_, i) => ({ site: "lever", board: `OakLine${i}` }) as const);
    const rounds = async (count: number) => {
      for (let i = 0; i < count; i++) await new Promise((resolve) => setImmediate(resolve));
    };

    /** The real door, whose requests start some rounds of the program apart. `reply` gives the answers. */
    function behindTheDoor(reply: (url: string) => Response) {
      let time = 0;
      const sent: string[] = [];
      const web = createWeb({
        version: "0.1.0",
        now: () => time,
        wait: async (ms) => {
          await rounds(10);
          time += ms;
        },
        fetch: async (url) => {
          sent.push(url);
          return reply(url);
        },
      });
      return { sent, jobs: createJobs({ web, now: () => NOON, on: ON }) };
    }
    const postAt = (url: string) => Response.json({ ...leverPost, id: url.slice(url.lastIndexOf("/") + 1) });

    type Call = (jobs: ReturnType<typeof createJobs>, signal?: AbortSignal) => Promise<unknown>;
    /** The function, a call of it, and an answer to its first request in which this job stands. */
    it.each<[string, Call, (job: object) => unknown]>([
      ["stillOpen", (jobs, signal) => jobs.stillOpen(links, signal), (job) => job],
      ["boardJobs", (jobs, signal) => jobs.boardJobs(boards, signal), (job) => [job]],
    ])("sends none of those that still wait: %s", async (_, call, answerWith) => {
      const fault = new RangeError("Maximum call stack size exceeded");
      for (const signal of [undefined, new AbortController().signal]) {
        // The third request fails at the door.
        const atTheDoor = behindTheDoor((url) => {
          if (atTheDoor.sent.length === 3) throw fault;
          return url.includes("mode=json") ? Response.json([leverPost]) : postAt(url);
        });
        await expect(call(atTheDoor.jobs, signal)).rejects.toBe(fault);
        await rounds(200);
        expect(atTheDoor.sent).toHaveLength(3);

        // The first answer comes, and the helper fails while it reads it.
        const broken = Object.defineProperty({}, "id", { get: () => { throw fault; } });
        vi.spyOn(JSON, "parse").mockReturnValueOnce(answerWith(broken));
        const whileReading = behindTheDoor(postAt);
        await expect(call(whileReading.jobs, signal)).rejects.toBe(fault);
        const sent = whileReading.sent.length;
        expect(sent).toBeLessThan(3);
        await rounds(200);
        expect(whileReading.sent).toHaveLength(sent);
        expect(signal?.aborted).not.toBe(true);
      }
    });

    it("ends no other call", async () => {
      const fault = new RangeError("Maximum call stack size exceeded");
      const { jobs, sent } = behindTheDoor((url) => {
        if (url.endsWith(ids[1])) throw fault;
        return postAt(url);
      });
      const [failed, whole] = await Promise.allSettled([jobs.stillOpen(links.slice(0, 6)), jobs.stillOpen(links.slice(6))]);
      expect(failed).toEqual({ status: "rejected", reason: fault });
      expect(whole).toMatchObject({ status: "fulfilled", value: { jobs: Array(6).fill({ outcome: "open" }) } });
      expect(sent.map((url) => ids.indexOf(url.slice(url.lastIndexOf("/") + 1)))).toEqual([0, 1, 6, 7, 8, 9, 10, 11]);
    });
  });

  describe("with Node's own fetch", () => {
    // A server on this computer stands in for the job boards. It answers every request with these bytes.
    const HEAD = "HTTP/1.1 200 OK\r\n";
    const cut = `${HEAD}content-length: 100\r\n\r\n{"jobs":`;
    it.each<[string, (socket: Socket) => unknown, string]>([
      ["a connection that is closed", (socket) => socket.destroy(), "no-answer"],
      ["a connection that is reset", (socket) => socket.resetAndDestroy(), "no-answer"],
      ["an answer that is no HTTP", (socket) => socket.end("hello\r\n\r\n"), "no-answer"],
      ["half a head", (socket) => socket.end(`${HEAD}content-le`), "no-answer"],
      ["half a body", (socket) => socket.end(cut), "no-answer"],
      ["a broken piece of a body", (socket) => socket.end(`${HEAD}transfer-encoding: chunked\r\n\r\nzz\r\n{}`), "no-answer"],
      ["a body that is not packed as it says", (socket) => socket.end(`${HEAD}content-encoding: gzip\r\ncontent-length: 2\r\n\r\n{}`), "no-answer"],
      ["a redirect", (socket) => socket.end("HTTP/1.1 302 Found\r\nlocation: /b\r\ncontent-length: 0\r\n\r\n"), "no-answer"],
      ["silence", () => {}, "no-time"],
      ["a body that stops", (socket) => socket.write(cut), "no-time"],
      ["nobody there", (socket) => socket.destroy(), "no-answer"],
    ])("takes %s for the network's", async (what, reply, why) => {
      const sockets: Socket[] = [];
      const server = createServer((socket) => {
        sockets.push(socket.on("error", () => {}));
        socket.once("data", () => reply(socket));
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as AddressInfo;
      if (what === "nobody there") server.close();
      let time = 0;
      const web = createWeb({
        version: "0.1.0", now: () => time, wait: async (ms) => void (time += ms),
        fetch: (_, init) => fetch(`http://127.0.0.1:${port}/`, init),
      });
      try {
        const read = await bothWith(web, { ...LIMITS, totalMs: why === "no-time" ? 200 : 4_000 });
        expect(read).toMatchObject([unsure(why), unsure(why)]);
      } finally {
        for (const socket of sockets) socket.destroy();
        server.close();
      }
    });
  });
});

it("has the limits that the design names", () => {
  expect(LIMITS).toEqual({ totalMs: 90_000, requestMs: 40_000, maxBytes: 40 * 1024 * 1024, answerBytes: 3_000_000 });
});

describe("time and size", () => {
  // The tools always pass a signal. A call that misses its own time still says "no-time" once its request ends, after
  // 40 seconds here. So the test holds by its own limit of 5 seconds, and `requestMs` has to stay above that.
  it.each([
    ["a caller who can give up", new AbortController().signal],
    ["a caller who cannot", undefined],
  ])("keeps what was answered when the time is up, for %s", async (_, signal) => {
    const jobs = withLimits({ totalMs: 50 }, { ashby: "quick", lever: "never" });
    const some = await jobs.stillOpen([LINK.ashby, LINK.lever], signal);
    expect(some.jobs).toMatchObject([{ outcome: "open" }, { outcome: "could-not-check", why: "no-time" }]);
    expect(await jobs.posting(LINK.lever, signal)).toMatchObject(unsure("no-time"));
  }, 5_000);

  it("asks the services side by side, so a silent one costs the others nothing", async () => {
    const some = withLimits({ totalMs: 50 }, { lever: "never", greenhouse: "never" });
    expect((await some.stillOpen([LINK.lever, LINK.greenhouse, LINK.ashby])).jobs)
      .toMatchObject([unsure("no-time"), unsure("no-time"), { outcome: "open" }]);
  });

  it("says that the time is up when it ends between the post and its board", async () => {
    const jobs = jobsWith({ [POST.greenhouse]: 404, [BOARD.greenhouse]: "never" }, { limits: { totalMs: 50 } });
    expect(await jobs.posting(LINK.greenhouse)).toMatchObject(unsure("no-time"));
  });

  it("does not wait for one slow request until the time of all is up", async () => {
    const slow = withLimits({ totalMs: 5_000, requestMs: 50 }, { lever: "never" });
    expect(await slow.posting(LINK.lever)).toMatchObject({ outcome: "could-not-check", why: "no-answer" });
  });

  it("does not count the wait for a turn as time of the request", async () => {
    const answers = webWith(ALL_OPEN);
    const web: Web = async (url, init) => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return answers(url, init);
    };
    const jobs = createJobs({ web, now: () => NOON, on: ON, limits: { ...LIMITS, requestMs: 20 } });
    expect(await jobs.posting(LINK.lever)).toHaveProperty("outcome", "open");
  });

  it("gives one request 40 seconds and everything together 90", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await jobsWith().stillOpen(Object.values(LINK));
    expect(timesGiven).toEqual([40_000, 40_000, 40_000]);
    expect(timeout.mock.calls).toEqual([[90_000]]);
  });

  it("says when a board is too big", async () => {
    expect(await withLimits({ maxBytes: 100 }, { ashby: "quick" }).posting(LINK.ashby)).toMatchObject({ why: "too-big" });
    const { jobs } = await withLimits({ maxBytes: 100 }, {}).stillOpen([LINK.ashby, LINK.lever, LINK.greenhouse]);
    expect(jobs).toMatchObject([unsure("too-big"), unsure("too-big"), { outcome: "open" }]);
  });

  it("does not hold the connection of an answer that it does not read", async () => {
    let closed = 0;
    const body = () => new ReadableStream({ cancel: () => void closed++ });
    const unread = (status: number) => new Response(body(), { status });
    await withAnswers("lever", unread(404), unread(500)).posting(LINK.lever);
    expect(closed).toBe(2);
  });

  it("stops when the caller gives up", async () => {
    const stop = new AbortController();
    const asked = withLimits({}, { lever: "never" }).stillOpen([LINK.lever], stop.signal);
    stop.abort();
    await expect(asked).rejects.toThrow();
  });

  it("gives the caller's own reason, also when others have answered and when only the board is left", async () => {
    const reason = new Error("gone");
    const jobs = jobsWith({ [BOARD.ashby]: "never", [POST.greenhouse]: 404, [BOARD.greenhouse]: "never" });
    for (const ask of [
      (signal: AbortSignal) => jobs.stillOpen([LINK.lever, LINK.ashby, LINK.greenhouse], signal),
      (signal: AbortSignal) => jobs.posting(LINK.greenhouse, signal),
    ]) {
      const stop = new AbortController();
      setTimeout(() => stop.abort(reason), 20);
      await expect(ask(stop.signal)).rejects.toBe(reason);
    }
  });

  it("asks nothing for a caller who had given up before", async () => {
    const reason = new Error("gone");
    for (const link of [LINK.ashby, "https://grnh.se/ab12cd"]) {
      await expect(jobsWith().posting(link, AbortSignal.abort(reason))).rejects.toBe(reason);
      await expect(jobsWith().stillOpen([link], AbortSignal.abort(reason))).rejects.toBe(reason);
    }
    expect(requests).toEqual([]);
  });
});

describe("a link that is not asked", () => {
  it("asks nothing of a board that is switched off", async () => {
    expect(await switchedOff("ashby").posting(LINK.ashby)).toMatchObject({ why: "switched-off" });
    expect((await switchedOff("ashby").stillOpen([LINK.ashby])).jobs[0]).toMatchObject({ why: "switched-off" });
    expect(requests).toEqual([]);
  });

  it("still asks the others, and names the job and the page of the one that is off", async () => {
    const jobs = switchedOff("lever");
    expect((await jobs.stillOpen([LINK.lever, LINK.ashby])).jobs).toEqual([
      { ...unsure("switched-off"), job: `lever/OakLine/${U}` }, { outcome: "open", job: `ashby/sablemedia/${U}` },
    ]);
    expect(await jobs.posting(LINK.lever)).toEqual({
      ...unsure("switched-off"), checkedAt: "2026-12-25T12:00:00.000Z", job: `lever/OakLine/${U}`, page: LINK.lever,
    });
    expect(requests).toEqual([BOARD.ashby]);
  });

  it.each([
    ["https://www.linkedin.com/jobs/view/4012345", "linkedin"],
    [`https://jobs.eu.lever.co/OakLine/${U}`, "region"],
    ["https://boards.greenhouse.io/embed/job_app?token=4012345", "no-board"],
    ["https://jobs.ashbyhq.com/sablemedia", "no-job"],
    ["https://fernway.example/careers/1", "not-supported"],
  ])("%s: %s", async (link, why) => {
    expect(await jobsWith().posting(link)).toEqual({ ...unsure(why), checkedAt: "2026-12-25T12:00:00.000Z" });
    expect((await jobsWith().stillOpen([link])).jobs).toEqual([unsure(why)]);
    expect(requests).toEqual([]);
  });
});

describe("what boards list", () => {
  const AT = "2026-12-25T12:00:00.000Z";
  const withBoard = (site: Site, answer: Answer) => jobsWith({ [LIST[site]]: answer });
  /** The bytes of an answer as it goes out. */
  const size = (answer: unknown) => Buffer.byteLength(JSON.stringify(answer));
  const uuid = (n: number) => `0a1b2c3d-4e5f-4a6b-8c7d-${String(n).padStart(12, "0")}`;

  /** A list of Ashby with this many jobs, the newest one last. */
  const manyJobs = (count: number, title = "Data Analyst") => ({
    jobs: Array.from({ length: count }, (_, i) => ({
      id: uuid(i), title: i === count - 1 ? "Newest" : `${title} ${i}`, location: "Toronto",
      publishedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
    })),
  });
  const ashbyAt = (board: string) => `https://api.ashbyhq.com/posting-api/job-board/${board}`;
  const tenBoards = Array.from({ length: 10 }, (_, i) => ({ site: "ashby" as const, board: `sablemedia${i || ""}` }));
  /** Ten boards on Ashby, each of them with this list. */
  const withList = (list: Answer, limits?: Partial<typeof LIMITS>) =>
    jobsWith(Object.fromEntries(tenBoards.map(({ board }) => [ashbyAt(board), list])), { limits });
  const withJobs = (count: number) => withList(manyJobs(count));

  it("gives the jobs of each board, in the order of the boards", async () => {
    const greenhouse = { jobs: [greenhousePost], meta: { total: 1 } };
    expect(await jobsWith({ [LIST.greenhouse]: greenhouse }).boardJobs([LEVER, ASHBY, GREENHOUSE])).toEqual({ checkedAt: AT, boards: [
      { ...LEVER, outcome: "listed", complete: true, count: 1, jobs: [
        { id: U, title: "Platform Engineer", places: ["Berlin", "Lyon, France"], countries: ["DE", null], postedAt: "2026-12-01T09:00:00.000Z" },
      ] },
      { ...ASHBY, outcome: "listed", complete: true, count: 1, jobs: [
        { id: U, title: "Product Manager", places: ["Toronto", "Remote, Canada"], countries: ["Canada", "Canada"], postedAt: "2026-12-01T09:00:00.000+00:00" },
      ] },
      { ...GREENHOUSE, outcome: "listed", complete: true, count: 1, company: "Clover Legal", jobs: [
        { id: "4012345", title: "Data Analyst", places: ["Seoul, South Korea"], countries: [null], postedAt: "2026-12-01T04:00:00-05:00", closesAt: "2026-12-28T02:45:00-05:00" },
      ] },
    ] });
    expect(new Set(requests)).toEqual(new Set(Object.values(LIST)));
    expect(requests).toHaveLength(3);
  });

  it.each([
    [404, "board-not-found"], [500, "no-answer"], ["not JSON", "no-answer"], [{ error: "x" }, "no-answer"], [{ jobs: [] }, "board-empty"],
  ])("a board that answers %j reads %s", async (answer, why) => {
    expect((await withBoard("ashby", answer).boardJobs([ASHBY])).boards).toEqual([{ ...ASHBY, outcome: "could-not-check", why }]);
  });

  it.each([
    ["greenhouse", { jobs: [], meta: { total: 0 } }, "board-empty"],
    ["greenhouse", { jobs: [], meta: { total: 3 } }, "no-answer"], // it has jobs and gives none
    ["greenhouse", { jobs: [] }, "no-answer"],
    ["greenhouse", { jobs: { 0: { id: 1 } }, meta: { total: 1 } }, "no-answer"],
    ["lever", [], "board-empty"],
    ["lever", { ok: false, error: "Document not found" }, "no-answer"],
    ["lever", [{}], "no-answer"], // nothing in it can be read
    ["ashby", { jobs: [{ id: U, title: "A", isListed: false }] }, "board-empty"],
    ["ashby", { jobs: [null, { id: "x", title: "A" }, { id: U }] }, "no-answer"],
    ["ashby", null, "no-answer"],
    ["ashby", "", "no-answer"],
  ] as [Site, Answer, string][])("%s, %j: %s", async (site, answer, why) => {
    const board = { greenhouse: GREENHOUSE, ashby: ASHBY, lever: LEVER }[site];
    expect((await withBoard(site, answer).boardJobs([board])).boards).toEqual([{ ...board, ...unsure(why) }]);
  });

  it("gives what came of a list that is not whole", async () => {
    const jobs = withBoard("greenhouse", { jobs: [{ id: 1, title: "Counsel" }], meta: { total: 9 } });
    expect((await jobs.boardJobs([GREENHOUSE])).boards).toMatchObject([{ outcome: "listed", complete: false, count: 1, jobs: [{ id: "1" }] }]);
  });

  it("asks nothing of a service that is off, and still asks the others", async () => {
    const { boards } = await switchedOff("lever").boardJobs([LEVER, ASHBY]);
    expect(boards).toMatchObject([{ ...LEVER, ...unsure("switched-off") }, { ...ASHBY, outcome: "listed" }]);
    expect(requests).toEqual([LIST.ashby]);
  });

  it("asks a board once that is named twice, and answers twice", async () => {
    const capitals = { site: "ashby", board: "SableMedia" } as const;
    const { boards } = await jobsWith().boardJobs([ASHBY, LEVER, capitals, ASHBY]);
    expect(boards.map(({ site, board, outcome }) => [site, board, outcome])).toEqual([
      ["ashby", "sablemedia", "listed"], ["lever", "OakLine", "listed"], ["ashby", "SableMedia", "listed"], ["ashby", "sablemedia", "listed"],
    ]);
    expect(boards[2]).toEqual({ ...boards[0], board: "SableMedia" });
    expect(requests).toHaveLength(2);
    // On Lever another name is another board.
    const other = { site: "lever", board: "oakline" } as const;
    expect((await jobsWith({ [LIST.lever.replace("OakLine", "oakline")]: 404 }).boardJobs([LEVER, other])).boards)
      .toMatchObject([{ outcome: "listed" }, { ...other, ...unsure("board-not-found") }]);
  });

  it("answers no board with no board", async () => {
    expect(await jobsWith().boardJobs([])).toEqual({ checkedAt: AT, boards: [] });
  });

  it("keeps what came when the time is up", async () => {
    const { boards } = await withLimits({ totalMs: 50 }, { ashby: "quick", lever: "never" }).boardJobs([LEVER, ASHBY]);
    expect(boards).toMatchObject([{ why: "no-time" }, { outcome: "listed" }]);
  });

  it("gives one request 40 seconds and everything together 90", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await jobsWith().boardJobs([LEVER, ASHBY, GREENHOUSE]);
    expect(timesGiven).toEqual([40_000, 40_000, 40_000]);
    expect(timeout.mock.calls).toEqual([[90_000]]);
  });

  it("says when a board is too big, and ends its request", async () => {
    let ended = 0;
    const endless = new ReadableStream({ pull: (body) => body.enqueue(new Uint8Array(50)), cancel: () => void ended++ });
    const jobs = jobsWith({ [LIST.ashby]: new Response(endless), [LIST.lever]: [] }, { limits: { maxBytes: 100 } });
    expect((await jobs.boardJobs([ASHBY, LEVER])).boards).toMatchObject([unsure("too-big"), unsure("board-empty")]);
    await vi.waitFor(() => expect(ended).toBe(1));
  });

  it("stops with the caller, for the caller's own reason", async () => {
    const reason = new Error("gone");
    await expect(jobsWith().boardJobs([ASHBY], AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(requests).toEqual([]);
    const stop = new AbortController();
    const asked = withLimits({}, { lever: "never" }).boardJobs([ASHBY, LEVER], stop.signal);
    setTimeout(() => stop.abort(reason), 20);
    await expect(asked).rejects.toBe(reason);
  });

  it("reads no further board for a caller who gave up while they were read", async () => {
    const reason = new Error("gone");
    const stop = new AbortController();
    const { parse } = JSON;
    const read = vi.spyOn(JSON, "parse").mockImplementation((text) => {
      stop.abort(reason);
      return parse(text);
    });
    await expect(withJobs(1).boardJobs(tenBoards, stop.signal)).rejects.toBe(reason);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("reads no further board when it has failed on one", async () => {
    const fault = new RangeError("Maximum call stack size exceeded");
    const read = vi.spyOn(JSON, "parse").mockImplementation(() => Object.defineProperty({}, "jobs", { get: () => { throw fault; } }));
    const failed = await withJobs(1).boardJobs(tenBoards).catch((error: unknown) => error);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const count = read.mock.calls.length;
    read.mockRestore(); // Vitest needs it to show what went wrong.
    expect(failed).toBe(fault);
    expect(count).toBe(1);
  });

  it("gives a fault of the helper to the caller as it is", async () => {
    const fault = new NotAllowed("The helper does not ask this address.");
    const jobs = createJobs({ web: async () => Promise.reject(fault), now: () => NOON, on: ON });
    await expect(jobs.boardJobs([ASHBY])).rejects.toBe(fault);
  });

  // The helper has one thread, and the app takes one that does not answer for a while as lost.
  it("reads one board after the other and lets other work in between, when all have answered at once", async () => {
    let round = 0;
    let next = setImmediate(function count() {
      round++;
      next = setImmediate(count);
    });
    const done: string[] = [];
    vi.spyOn(JSON, "parse").mockImplementation((text) => {
      done.push(`parse ${text} in ${round}`);
      return { get jobs() {
        done.push(`read ${text} in ${round}`);
        return [];
      } };
    });
    const texts = tenBoards.map(({ board }, i) => [ashbyAt(board), `${i}`]);
    try {
      await jobsWith(Object.fromEntries(texts)).boardJobs(tenBoards);
    } finally {
      clearImmediate(next);
    }
    const rounds = done.map((line) => Number(line.split(" in ")[1]));
    expect(done.map((line) => line.split(" in ")[0])).toEqual(texts.flatMap(([, i]) => [`parse ${i}`, `read ${i}`]));
    expect(new Set(rounds).size).toBe(10);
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
    // Those that were sent are whole.
    for (const board of ten.boards) if (board.outcome === "listed") expect(board).toMatchObject({ complete: true, count: 4_000, jobs: { length: 4_000 } });
  });

  // For each list that goes out, the count still holds the words "not-sent", whose place it took.
  const SPARE = 50;

  it("counts bytes and not letters, and leaves no room for one more job", async () => {
    for (const title of ["Data Analyst", "데이터 분석가", "\"\\\" 👩‍💻"]) {
      const list = manyJobs(100, title);
      for (let answerBytes = 2_000; answerBytes < 2_300; answerBytes += 7) {
        const answer = await withList(list, { answerBytes }).boardJobs([ASHBY]);
        const [read] = answer.boards;
        if (read.outcome !== "listed") throw new Error(read.why);
        expect(read).toMatchObject({ complete: false, count: 100 });
        const more = size({ id: uuid(0), title: `${title} 50`, places: ["Toronto"], countries: [null], postedAt: AT });
        expect(size(answer)).toBeLessThan(answerBytes);
        expect(size(answer) + more + SPARE).toBeGreaterThan(answerBytes);
      }
    }
  });

  it("ends a list before a long title for which there is no room, also when shorter ones stand behind it", async () => {
    const letters = [5, 5, 290, 5, 200, 5, 5, 290, 5, 5];
    const list = {
      jobs: letters.map((count, i) => ({ id: uuid(i), title: "x".repeat(count), publishedAt: new Date(NOON - i * 60_000).toISOString() })),
    };
    const ask = async (limits?: Partial<typeof LIMITS>) => {
      const answer = await withList(list, limits).boardJobs([ASHBY]);
      const [read] = answer.boards;
      if (read.outcome !== "listed") throw new Error(read.why);
      return { bytes: size(answer), jobs: read.jobs };
    };
    const whole = (await ask()).jobs;
    const sent = new Set<number>();
    for (let answerBytes = 250; answerBytes < 2_800; answerBytes += 23) {
      const { bytes, jobs } = await ask({ answerBytes });
      sent.add(jobs.length);
      expect(jobs).toEqual(whole.slice(0, jobs.length));
      expect(bytes).toBeLessThanOrEqual(answerBytes);
    }
    expect([...sent]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("does not cut a list that just fits, and says that it is whole", async () => {
    const jobs = (limits?: Partial<typeof LIMITS>) => withList(manyJobs(20), limits);
    const whole = await jobs().boardJobs([ASHBY]);
    expect(whole.boards).toMatchObject([{ complete: true, jobs: { length: 20 } }]);
    expect(await jobs({ answerBytes: size(whole) + SPARE }).boardJobs([ASHBY])).toEqual(whole);
    expect((await jobs({ answerBytes: size(whole) }).boardJobs([ASHBY])).boards).toMatchObject([{ complete: false, count: 20, jobs: { length: 19 } }]);
  });

  it("always sends a board that is asked alone, and never cuts one beside others", async () => {
    const answers = { [LIST.ashby]: manyJobs(20), [LIST.lever]: 404 };
    const jobs = (answerBytes: number) => jobsWith(answers, { limits: { answerBytes } });
    expect((await jobs(10).boardJobs([ASHBY])).boards).toEqual([{ ...ASHBY, outcome: "listed", complete: false, count: 20, jobs: [] }]);
    expect((await jobs(1_000).boardJobs([ASHBY, LEVER])).boards).toEqual([{ ...ASHBY, ...unsure("not-sent") }, { ...LEVER, ...unsure("board-not-found") }]);
  });

  it("never goes over the limit with several boards, and leaves none out for which there is room", async () => {
    const boards = tenBoards.map(({ site }, i) => ({ site, board: `${"a".repeat(98)}${i}` }));
    const lists = Object.fromEntries(boards.map(({ board }) => [ashbyAt(board), manyJobs(5)]));
    const { site, board, ...list } = (await jobsWith(lists).boardJobs(boards)).boards[0];
    const sent = new Set<number>();
    for (let answerBytes = 3_000; answerBytes < 13_000; answerBytes += 97) {
      const answer = await jobsWith(lists, { limits: { answerBytes } }).boardJobs(boards);
      const listed = answer.boards.filter(({ outcome }) => outcome === "listed");
      sent.add(listed.length);
      expect(size(answer)).toBeLessThan(answerBytes);
      if (listed.length < 10) expect(size(answer) + size(list) + SPARE * (listed.length + 1)).toBeGreaterThan(answerBytes);
    }
    expect([...sent]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("counts the room anew when some boards could not be read, because their answers are longer", async () => {
    for (const lists of [1, 2]) {
      const answers = Object.fromEntries(tenBoards.map(({ board }, i) => [ashbyAt(board), i < lists ? manyJobs(3) : 404]));
      const sent = new Set<number>();
      for (let answerBytes = 1_200; answerBytes < 2_600; answerBytes += 5) {
        const answer = await jobsWith(answers, { limits: { answerBytes } }).boardJobs(tenBoards);
        sent.add(answer.boards.filter(({ outcome }) => outcome === "listed").length);
        expect(size(answer)).toBeLessThanOrEqual(answerBytes);
      }
      expect([...sent]).toEqual(Array.from({ length: lists + 1 }, (_, i) => i));
    }
  });

  it("makes room for as many boards as it can, so that few are asked again", async () => {
    // The first one fits too, but then only one of the others would.
    const lists = [40, 10, 5, 10].map((count, i) => [ashbyAt(tenBoards[i].board), manyJobs(count)]);
    const { boards } = await jobsWith(Object.fromEntries(lists), { limits: { answerBytes: 9_000 } }).boardJobs(tenBoards.slice(0, 4));
    expect(boards.map((board) => (board.outcome === "listed" ? board.count : board.why))).toEqual(["not-sent", 10, 5, 10]);
  });
});
