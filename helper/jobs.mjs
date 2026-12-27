// @ts-check
// Which requests to make for a link to a job or for a board, and what the answers mean.
// A person decides by this whether a job is gone. The services answer 404 for a closed job and, word for word the
// same, for a company that left. So a job is "not-listed" only when its board answers, lists jobs and does not hold
// this one, and when the address of its post, where it has one, answers 404. Every doubt is "could-not-check", with its
// reason.

import { setImmediate as nextRound } from "node:timers/promises";
import { boardJobsUrl, boardUrl, jobUrl, readLink, sameBoard } from "./boards.mjs";
import { idOf, isListed, jobsIn, readList, readPost } from "./read.mjs";
import { isOfNetwork, readJson, TooBig } from "./web.mjs";

/** @import { JobLink, LinkProblem, NamedBoard, Site } from "./boards.mjs" */
/** @import { ListedJob, Post } from "./read.mjs" */
/** @import { Web } from "./web.mjs" */
/**
 * `no-answer` stands for everything that is no clear answer: another status, a refused connection, one slow request
 * or a body of the wrong shape. `no-time` means that the time of the whole call was up.
 * @typedef {LinkProblem | "switched-off" | "board-not-found" | "board-empty" | "no-answer" | "no-time" | "too-big"} Why
 */
/** @typedef {{ outcome: "could-not-check", why: Why }} Unsure */
/** @typedef {{ outcome: "open" } | { outcome: "not-listed" } | Unsure} Verdict */
/**
 * What a board lists, as `readList` gives it. `complete` is false too when the list was cut to its newest jobs.
 * `not-sent` says that it did not fit beside the other boards: asked for alone it is always sent.
 * @typedef {{ outcome: "listed", complete: boolean, count: number, company?: string, jobs: ListedJob[] }} List
 * @typedef {NamedBoard & (List | { outcome: "could-not-check", why: Why | "not-sent" })} BoardJobs
 */

/** `not-found` is a 404. What it means depends on the address. */
/** @typedef {{ data: any } | { why: "not-found" | "no-answer" | "no-time" | "too-big" }} Answer */
/** @typedef {(url: string) => Promise<Answer>} Ask */
/**
 * What a board holds, or only the ids of it: "" stands for each that is no id of the service. `complete` is false when
 * the board says that it has another number of jobs. `empty` is true when it is complete and lists none.
 * @typedef {{ ids: Set<string>, complete: boolean, empty: boolean }} Listed
 * @typedef {Listed & { jobs: any[] }} Board
 */

/**
 * `totalMs` is for one whole call, `requestMs` for one request from its start, `maxBytes` for one answer of a service.
 * `answerBytes` is for what `boardJobs` gives. The app takes 4,000,000 bytes with everything around it.
 */
export const LIMITS = { totalMs: 90_000, requestMs: 40_000, maxBytes: 40 * 1024 * 1024, answerBytes: 3_000_000 };

/**
 * `checkedAt` is when the call began: no answer is older. All functions reject when the caller gives up, and when the
 * helper itself is at fault: a refused address (NotAllowed) or any other error that cannot come from the network. To
 * call that "no-answer" would hide it for ever. What the network throws is no fault: see `isOfNetwork`.
 * @param {object} options
 * @param {Web} options.web it also gives every request its turn
 * @param {() => number} options.now milliseconds since 1970
 * @param {Record<Site, boolean>} options.on the services that may be asked
 * @param {typeof LIMITS} [options.limits]
 */
export function createJobs({ web, now, on, limits = LIMITS }) {
  /** The turn of the last answer in line. */
  let turn = Promise.resolve();

  /**
   * The same answer, but its body ends only when its turn has come. It takes a while to parse and read a long one, and
   * several can arrive together. Each is then read as a whole, and between two of them the helper does its other work,
   * such as telling the app that it is still there.
   * @param {Response} response
   * @param {AbortSignal} over
   */
  function endingInTurn(response, over) {
    const flush = async () => {
      turn = turn.then(() => nextRound());
      await turn;
      over.throwIfAborted();
    };
    return new Response(response.body?.pipeThrough(new TransformStream({ flush })));
  }

  /**
   * One call, whose time starts now: the two ways it asks, and the way it waits for its parts.
   * @param {AbortSignal} [signal] the caller's
   */
  function startCall(signal) {
    signal?.throwIfAborted();
    const failed = new AbortController();
    const over = signal ? AbortSignal.any([signal, failed.signal]) : failed.signal;
    const timeUp = AbortSignal.timeout(limits.totalMs);
    const until = AbortSignal.any([over, timeUp]);

    /** @param {string} url @param {boolean} isFollowUp @returns {Promise<Answer>} */
    async function request(url, isFollowUp) {
      try {
        // The request's own time is counted by `web`, because a request can wait for its turn longer than that.
        const response = await web(url, { signal: until, timeoutMs: limits.requestMs, isFollowUp });
        if (response.status === 200) return { data: await readJson(endingInTurn(response, over), limits.maxBytes) };
        response.body?.cancel().catch(() => {}); // Nobody reads it, and it would hold the connection.
        return { why: response.status === 404 ? "not-found" : "no-answer" };
      } catch (error) {
        over.throwIfAborted();
        if (error instanceof TooBig) return { why: "too-big" };
        if (!isOfNetwork(error)) throw error;
        return { why: timeUp.aborted ? "no-time" : "no-answer" };
      }
    }

    /**
     * What each part gives. With the first that fails the call is over: a request that still waits for its turn is
     * never sent, and no other answer is read.
     * @template T
     * @param {Promise<T>[]} parts
     */
    async function together(parts) {
      try {
        return await Promise.all(parts);
      } catch (error) {
        failed.abort(error);
        throw error;
      }
    }

    /** @type {Ask} */
    const ask = (url) => request(url, false);
    /** For the second question about a job: without it the answer to the first proves nothing. @type {Ask} */
    const askNext = (url) => request(url, true);
    return { ask, askNext, together };
  }

  return {
    /**
     * Reads one post.
     * @param {string} text the link
     * @param {AbortSignal} [signal]
     * @returns {Promise<Verdict & { checkedAt: string, job?: string, page?: string, post?: Post }>}
     */
    async posting(text, signal) {
      const { ask, askNext } = startCall(signal);
      const checkedAt = new Date(now()).toISOString();
      const link = readLink(text);
      if ("problem" in link) return { ...unsure(link.problem), checkedAt };
      const answer = on[link.site] ? await readJob(link, ask, askNext) : unsure("switched-off");
      return { ...answer, checkedAt, job: link.job, page: link.page };
    },

    /**
     * Says for each link whether its job is still listed, in the order of the links.
     * @param {string[]} texts the links
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ checkedAt: string, jobs: (Verdict & { job?: string })[] }>}
     */
    async stillOpen(texts, signal) {
      const { ask, askNext, together } = startCall(signal);
      const checkedAt = new Date(now()).toISOString();
      /** @type {Map<string, Promise<Verdict>>} */
      const verdicts = new Map();
      // Only the ids are kept, because one board can be many megabytes.
      /** @type {Map<string, Promise<Listed | Unsure>>} */
      const boards = new Map();

      // On Lever the post is asked for first and then the board, on the others the board first.
      /** @param {JobLink} link */
      const boardOf = (link) =>
        once(boards, sameBoard(link), async () => idsOn(await readBoard(link, link.site === "lever" ? askNext : ask)));
      /** @param {JobLink} link @returns {Promise<Verdict>} */
      const check = async (link) => {
        // One board answers for all of its jobs at once. Not on Lever: there the list carries the text of every post,
        // and nobody could say whether it is ever cut.
        if (link.site !== "lever") {
          const verdict = verdictOf(link, await boardOf(link));
          const isMissing = verdict.outcome === "not-listed" || ("why" in verdict && verdict.why === "board-empty");
          if (!isMissing || link.site === "ashby") return verdict;
        }
        // Greenhouse is asked again for a job that its board does not list, also when that lists none at all. So of
        // one job the two functions never say open and not listed, or open and that its board is empty.
        const answer = await readByAddress(link, link.site === "lever" ? ask : askNext, () => boardOf(link));
        return answer.outcome === "open" ? { outcome: "open" } : answer;
      };

      const jobs = await together(
        texts.map(async (text) => {
          const link = readLink(text);
          if ("problem" in link) return unsure(link.problem);
          const verdict = on[link.site] ? await once(verdicts, link.job, () => check(link)) : unsure("switched-off");
          return { ...verdict, job: link.job };
        }),
      );
      return { checkedAt, jobs };
    },

    /**
     * Lists the open jobs of each board, in the order of the boards.
     * @param {NamedBoard[]} boards names that `isBoard` knows
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ checkedAt: string, boards: BoardJobs[] }>}
     */
    async boardJobs(boards, signal) {
      const { ask, together } = startCall(signal);
      const checkedAt = new Date(now()).toISOString();
      const asked = boards.map(({ site, board }) => ({ site, board }));
      /** @type {{ checkedAt: string, boards: BoardJobs[] }} */
      const answer = { checkedAt, boards: asked.map((board) => ({ ...board, outcome: "could-not-check", why: "not-sent" })) };
      // A list that needs more room than this fits neither alone nor beside others, so no more of it is kept.
      const room = limits.answerBytes - bytesOf(answer);
      /** @type {Map<string, Promise<Fitted | Unsure>>} */
      const lists = new Map();
      const read = await together(
        asked.map(async (board) => {
          if (!on[board.site]) return unsure("switched-off");
          return once(lists, sameBoard(board), async () => {
            const found = await listOn(board, ask);
            return "why" in found ? found : fitted(found, room);
          });
        }),
      );

      /** @type {(Fitted & { at: number })[]} */
      const listed = [];
      read.forEach((found, at) => {
        if ("list" in found) listed.push({ ...found, at });
        else answer.boards[at] = { ...asked[at], ...found };
      });
      // The smallest first, so that as few as possible have to be asked for again.
      let left = limits.answerBytes - bytesOf(answer);
      for (const { list, bytes, isCut, at } of listed.sort((a, b) => a.bytes - b.bytes)) {
        if (asked.length > 1 && (isCut || bytes > left)) continue;
        answer.boards[at] = { ...asked[at], ...list };
        left -= bytes;
      }
      return answer;
    },
  };
}

/** @param {Why} why @returns {Unsure} */
function unsure(why) {
  return { outcome: "could-not-check", why };
}

/**
 * What `make` gave the first time that somebody asked for this key.
 * @template T
 * @param {Map<string, Promise<T>>} made
 * @param {string} key
 * @param {() => Promise<T>} make
 */
function once(made, key, make) {
  const before = made.get(key);
  if (before) return before;
  const first = make();
  made.set(key, first);
  return first;
}

/**
 * One job with its post.
 * @param {JobLink} link
 * @param {Ask} ask
 * @param {Ask} askNext for a second question
 * @returns {Promise<Verdict & { post?: Post }>}
 */
async function readJob(link, ask, askNext) {
  if (link.site !== "ashby") return readByAddress(link, ask, async () => idsOn(await readBoard(link, askNext)));
  // A post on Ashby has no address of its own. The board holds every post in full.
  const board = await readBoard(link, ask);
  const job = "why" in board ? undefined : board.jobs.find((each) => idOf(link.site, each) === link.id);
  return job ? postIn(link, job) : verdictOf(link, board);
}

/**
 * A job by the address of its post, on Greenhouse and Lever. When there is no post, the board has to answer too.
 * @param {JobLink} link
 * @param {Ask} ask
 * @param {() => Promise<Listed | Unsure>} askBoard
 * @returns {Promise<Verdict & { post?: Post }>}
 */
async function readByAddress(link, ask, askBoard) {
  const answer = await ask(/** @type {string} */ (jobUrl(link)));
  if ("data" in answer) return postIn(link, answer.data);
  if (answer.why !== "not-found") return unsure(answer.why);
  const verdict = verdictOf(link, await askBoard());
  // The board lists a post that the service does not find. One of the two is out of date.
  return verdict.outcome === "open" ? unsure("no-answer") : verdict;
}

/** @param {JobLink} link @param {any} data @returns {Verdict & { post?: Post }} */
function postIn(link, data) {
  const post = idOf(link.site, data) === link.id ? readPost(link.site, data, link.board.replaceAll("%20", " ")) : null;
  return post ? { outcome: "open", post } : unsure("no-answer");
}

/** What a board holds, asked for the sake of one of its jobs. @param {JobLink} link @param {Ask} ask @returns {Promise<Board | Unsure>} */
async function readBoard(link, ask) {
  const answer = await askBoard(boardUrl(link), ask);
  if ("why" in answer) return answer;
  const { data } = answer;
  const jobs = jobsIn(link.site, data);
  if (!jobs) return unsure("no-answer");
  const ids = new Set(jobs.map((job) => idOf(link.site, job)));
  // Only Greenhouse says how many jobs there are. When it gives one of them twice, another one is missing.
  // Lever is asked for one post alone: it has already answered that the job is not there, and only has to show that the
  // company still lists jobs.
  const complete = link.site !== "greenhouse" || (data.meta?.total === jobs.length && ids.size === jobs.length);
  const empty = complete && !jobs.some(isListed);
  return { jobs, ids, complete, empty };
}

/** The answer at the address of a board. @param {string} url @param {Ask} ask @returns {Promise<{ data: any } | Unsure>} */
async function askBoard(url, ask) {
  const answer = await ask(url);
  if ("data" in answer) return answer;
  return unsure(answer.why === "not-found" ? "board-not-found" : answer.why);
}

/** Every job of a board. @param {NamedBoard} board @param {Ask} ask @returns {Promise<List | Unsure>} */
async function listOn(board, ask) {
  const answer = await askBoard(boardJobsUrl(board), ask);
  if ("why" in answer) return answer;
  const list = readList(board.site, answer.data);
  if (list?.jobs.length) return { outcome: "listed", ...list };
  // A list without a job that can be read is empty only when it says so itself.
  return unsure(list?.complete ? "board-empty" : "no-answer");
}

/**
 * A list with as many of its newest jobs as there is room for, and the room that it takes at most.
 * @typedef {{ list: List, bytes: number, isCut: boolean }} Fitted
 * @param {List} whole
 * @param {number} room in bytes
 * @returns {Fitted}
 */
function fitted(whole, room) {
  let bytes = bytesOf({ ...whole, complete: false, jobs: [] });
  let kept = 0;
  for (const job of whole.jobs) {
    const more = bytesOf(job) + 1; // with its comma
    if (bytes + more > room) break;
    bytes += more;
    kept++;
  }
  const isCut = kept < whole.jobs.length;
  return { list: isCut ? { ...whole, complete: false, jobs: whole.jobs.slice(0, kept) } : whole, bytes, isCut };
}

/** How long this is as JSON, as it goes out. @param {unknown} value */
function bytesOf(value) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** @param {Board | Unsure} board @returns {Listed | Unsure} */
function idsOn(board) {
  return "why" in board ? board : { ids: board.ids, complete: board.complete, empty: board.empty };
}

/** @param {JobLink} link @param {Listed | Unsure} board @returns {Verdict} */
function verdictOf(link, board) {
  if ("why" in board) return board;
  if (board.ids.has(link.id)) return { outcome: "open" };
  // An empty board proves nothing: the company may have moved to another service.
  if (board.empty) return unsure("board-empty");
  // A list that was cut can leave out this job, and one without an id of this service can be this one.
  return board.complete && !board.ids.has("") ? { outcome: "not-listed" } : unsure("no-answer");
}
