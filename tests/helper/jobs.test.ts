// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Site } from "../../helper/boards.mjs";
import { createJobs, LIMITS } from "../../helper/jobs.mjs";
import { createWeb, type Web } from "../../helper/web.mjs";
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
    for (const link of [LINK.ashby, LINK.lever]) expect(await jobs.posting(link)).toHaveProperty("outcome", "open");
    expect((await jobs.stillOpen(Object.values(LINK))).jobs.map((job) => job.outcome)).toEqual(["open", "open", "open"]);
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
    const { jobs } = await jobsWith(leverPosts(U, OTHER)).stillOpen([
      ...threeOnOneAshbyBoardInTwoSpellings, ...twoOnOneGreenhouseBoard, ...twoOpenOnLever, twoOpenOnLever[0],
    ]);
    expect(count(requests)).toEqual({ "api.ashbyhq.com": 1, "boards-api.greenhouse.io": 1, "api.lever.co": 2 });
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

  it("answers no link with no job", async () => {
    expect(await jobsWith().stillOpen([])).toEqual({ checkedAt: "2026-12-25T12:00:00.000Z", jobs: [] });
  });
});

describe("time and size", () => {
  /** Services that answer at once and services that never do. */
  const withLimits = (limits: Partial<typeof LIMITS>, how: Partial<Record<Site, "quick" | "never">>) => {
    const silent = Object.entries(how).filter(([, speed]) => speed === "never").map(([site]) => site as Site);
    const addresses = silent.flatMap((site) => [BOARD[site], ...(site === "ashby" ? [] : [POST[site]])]);
    return jobsWith(Object.fromEntries(addresses.map((url) => [url, "never"])), { limits });
  };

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
