// @ts-check
// Which requests to make for a link to a job, and what the answers mean.
// A person decides by this whether a job is gone. The services answer 404 for a closed job and, word for word the
// same, for a company that left. So a job is "not-listed" only when its board answers, lists jobs and does not hold
// this one, and when the address of its post, where it has one, answers 404. Every doubt is "could-not-check", with its
// reason.

import { boardUrl, isId, jobUrl, readLink } from "./boards.mjs";
import { readPost } from "./read.mjs";
import { readJson, TooBig } from "./web.mjs";

/** @import { JobLink, LinkProblem, Site } from "./boards.mjs" */
/** @import { Post } from "./read.mjs" */
/** @import { Web } from "./web.mjs" */
/**
 * `no-answer` stands for everything that is no clear answer: another status, a refused connection, one slow request
 * or a body of the wrong shape. `no-time` means that the time of the whole call was up.
 * @typedef {LinkProblem | "switched-off" | "board-not-found" | "board-empty" | "no-answer" | "no-time" | "too-big"} Why
 */
/** @typedef {{ outcome: "could-not-check", why: Why }} Unsure */
/** @typedef {{ outcome: "open" } | { outcome: "not-listed" } | Unsure} Verdict */

/** `not-found` is a 404. What it means depends on the address. */
/** @typedef {{ data: any } | { why: "not-found" | "no-answer" | "no-time" | "too-big" }} Answer */
/** @typedef {(url: string) => Promise<Answer>} Ask */
/**
 * What a board holds, or only the ids of it: "" stands for each that is no id of the service. `complete` is false when
 * the board says that it has another number of jobs. `empty` is true when it is complete and lists none.
 * @typedef {{ ids: Set<string>, complete: boolean, empty: boolean }} Listed
 * @typedef {Listed & { jobs: any[] }} Board
 */

/** `totalMs` is for one whole call, `requestMs` for one request from its start, `maxBytes` for one answer. */
export const LIMITS = { totalMs: 90_000, requestMs: 40_000, maxBytes: 40 * 1024 * 1024 };

/**
 * `checkedAt` is when the call began: no answer is older. Both functions reject when the caller gives up, and when the
 * helper itself is at fault: a refused address (NotAllowed) or any other error that cannot come from the network. To
 * call that "no-answer" would hide it for ever. What the network throws is no fault: see `isOfNetwork`.
 * @param {object} options
 * @param {Web} options.web it also gives every request its turn
 * @param {() => number} options.now milliseconds since 1970
 * @param {Record<Site, boolean>} options.on the services that may be asked
 * @param {typeof LIMITS} [options.limits]
 */
export function createJobs({ web, now, on, limits = LIMITS }) {
  /**
   * The way one call asks. Its time starts now.
   * @param {AbortSignal} [signal] the caller's
   * @returns {Ask}
   */
  function startCall(signal) {
    signal?.throwIfAborted();
    const timeUp = AbortSignal.timeout(limits.totalMs);
    const until = signal ? AbortSignal.any([signal, timeUp]) : timeUp;

    return async function ask(url) {
      try {
        // The request's own time is counted by `web`, because a request can wait for its turn longer than that.
        const response = await web(url, { signal: until, timeoutMs: limits.requestMs });
        if (response.status === 200) return { data: await readJson(response, limits.maxBytes) };
        response.body?.cancel().catch(() => {}); // Nobody reads it, and it would hold the connection.
        return { why: response.status === 404 ? "not-found" : "no-answer" };
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof TooBig) return { why: "too-big" };
        if (!isOfNetwork(error)) throw error;
        return { why: timeUp.aborted ? "no-time" : "no-answer" };
      }
    };
  }

  return {
    /**
     * Reads one post.
     * @param {string} text the link
     * @param {AbortSignal} [signal]
     * @returns {Promise<Verdict & { checkedAt: string, job?: string, page?: string, post?: Post }>}
     */
    async posting(text, signal) {
      const ask = startCall(signal);
      const checkedAt = new Date(now()).toISOString();
      const link = readLink(text);
      if ("problem" in link) return { ...unsure(link.problem), checkedAt };
      const answer = on[link.site] ? await readJob(link, ask) : unsure("switched-off");
      return { ...answer, checkedAt, job: link.job, page: link.page };
    },

    /**
     * Says for each link whether its job is still listed, in the order of the links.
     * @param {string[]} texts the links
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ checkedAt: string, jobs: (Verdict & { job?: string })[] }>}
     */
    async stillOpen(texts, signal) {
      const ask = startCall(signal);
      const checkedAt = new Date(now()).toISOString();
      /** @type {Map<string, Promise<Verdict>>} */
      const verdicts = new Map();
      // Only the ids are kept, because one board can be many megabytes.
      /** @type {Map<string, Promise<Listed | Unsure>>} */
      const boards = new Map();

      /** @param {JobLink} link */
      const boardOf = (link) =>
        once(boards, link.job.slice(0, -link.id.length), async () => idsOn(await readBoard(link, ask)));
      /** @param {JobLink} link @returns {Promise<Verdict>} */
      const check = async (link) => {
        // One board answers for all of its jobs at once. Not on Lever: there the list carries the text of every post,
        // and nobody could say whether it is ever cut.
        if (link.site !== "lever") {
          const verdict = verdictOf(link, await boardOf(link));
          if (verdict.outcome !== "not-listed" || link.site === "ashby") return verdict;
        }
        // Greenhouse is asked again for a job that its board does not list, so that `posting` never says it is open.
        const answer = await readByAddress(link, ask, () => boardOf(link));
        return answer.outcome === "open" ? { outcome: "open" } : answer;
      };

      const jobs = await Promise.all(
        texts.map(async (text) => {
          const link = readLink(text);
          if ("problem" in link) return unsure(link.problem);
          const verdict = on[link.site] ? await once(verdicts, link.job, () => check(link)) : unsure("switched-off");
          return { ...verdict, job: link.job };
        }),
      );
      return { checkedAt, jobs };
    },
  };
}

/**
 * Whether an error of `web` or `readJson` comes from the network: from the request, its body or its time. Node's fetch
 * gives a TypeError with one of these two texts for everything that goes wrong on the way. So the text decides, because
 * a TypeError is also what most faults of a program are.
 * @param {unknown} error
 */
function isOfNetwork(error) {
  if (error instanceof DOMException) return error.name === "TimeoutError" || error.name === "AbortError";
  if (error instanceof TypeError) return error.message === "fetch failed" || error.message === "terminated";
  return error instanceof SyntaxError; // The body is not JSON.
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

/** One job with its post. @param {JobLink} link @param {Ask} ask @returns {Promise<Verdict & { post?: Post }>} */
async function readJob(link, ask) {
  if (link.site !== "ashby") return readByAddress(link, ask, async () => idsOn(await readBoard(link, ask)));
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

/** The only place that reads a board. @param {JobLink} link @param {Ask} ask @returns {Promise<Board | Unsure>} */
async function readBoard(link, ask) {
  const answer = await ask(boardUrl(link));
  if ("why" in answer) return unsure(answer.why === "not-found" ? "board-not-found" : answer.why);
  const { data } = answer;
  const jobs = link.site === "lever" ? data : data?.jobs;
  if (!Array.isArray(jobs)) return unsure("no-answer");
  const ids = new Set(jobs.map((job) => idOf(link.site, job)));
  // Only Greenhouse says how many jobs there are. When it gives one of them twice, another one is missing.
  // Lever is asked for one post alone: it has already answered that the job is not there, and only has to show that the
  // company still lists jobs.
  const complete = link.site !== "greenhouse" || (data.meta?.total === jobs.length && ids.size === jobs.length);
  // Ashby also gives jobs that are open but not listed, for those who have the link.
  const empty = complete && jobs.every((job) => job?.isListed === false);
  return { jobs, ids, complete, empty };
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

/** A job's id as `readLink` gives it, or "" when it has none of this service. @param {Site} site @param {any} job */
function idOf(site, job) {
  const written = job?.id;
  // Greenhouse gives numbers.
  const id = typeof written === "number" || typeof written === "string" ? String(written).trim().toLowerCase() : "";
  return isId(site, id) ? id : "";
}
