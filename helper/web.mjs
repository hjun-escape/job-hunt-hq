// @ts-check
// The only door to the network. Links come from strangers, so this is the last place that keeps every request
// on the helper's own hosts, whatever the rest of the helper asks for.

import { setTimeout as sleep } from "node:timers/promises";

/**
 * @typedef {(url: string, init?: { signal?: AbortSignal, timeoutMs?: number, isFollowUp?: boolean }) => Promise<Response>} Web
 */
/**
 * Resolves once `ms` have passed and never before. Rejects as soon as the signal aborts.
 * @typedef {(ms: number, signal?: AbortSignal) => Promise<void>} Wait
 */

const DATASET = "hjun-escape.github.io";
const JOB_BOARDS = ["boards-api.greenhouse.io", "api.ashbyhq.com", "api.lever.co"];
export const HOSTS = Object.freeze([DATASET, ...JOB_BOARDS]);

/** At one job board, from the end of one call of fetch to the start of the next. */
const GAP_MS = 1000;

/** The address is not on one of our hosts. */
export class NotAllowed extends Error {
  name = "NotAllowed";
}

/** The body is longer than the caller allows. */
export class TooBig extends Error {
  name = "TooBig";
}

/**
 * A fetch that reaches only HOSTS and starts at most one request a second at each job board.
 * It can be used wherever fetch is. `signal` also ends the wait for a turn. `timeoutMs` counts from the start of the
 * request until its body is read. `isFollowUp` is for a request without which the answer to an earlier one is of no use:
 * it goes ahead of the others that wait. So when time runs out, some questions are answered whole and not all by half.
 * @param {object} options
 * @param {(url: string, init: RequestInit) => Promise<Response>} options.fetch
 * @param {string} options.version the helper's own, for the name it gives to each host
 * @param {() => number} options.now milliseconds of a clock that only runs forward, such as `() => performance.now()`;
 *   only differences are used
 * @param {Wait} [options.wait]
 * @returns {Web}
 */
export function createWeb({ fetch, version, now, wait = pause }) {
  const queues = new Map(JOB_BOARDS.map((host) => [host, createQueue({ now, wait })]));

  return async function web(url, { signal, timeoutMs, isFollowUp = false } = {}) {
    const { host, href } = allowed(url);
    const start = () =>
      fetch(href, {
        method: "GET",
        redirect: "error",
        headers: { accept: "application/json", "user-agent": `job-hunt-hq-helper/${version}` },
        signal: timeoutMs === undefined ? signal : withLimit(signal, AbortSignal.timeout(timeoutMs)),
      });
    const inTurn = queues.get(host);
    if (inTurn) return inTurn(start, isFollowUp, signal);
    signal?.throwIfAborted();
    return start();
  };
}

/** The address taken apart. What is checked here is what is sent, not the text it came from. @param {string} url */
function allowed(url) {
  const address = URL.canParse(url) ? new URL(url) : null;
  // `host` names the port too, unless it is the usual one.
  if (address?.protocol !== "https:" || !HOSTS.includes(address.host) || address.username || address.password) {
    throw new NotAllowed("The helper does not ask this address.");
  }
  return address;
}

/**
 * A signal that ends with the caller's, and with the time limit at the latest.
 * `AbortSignal.any` holds its sources weakly. Some versions of Node then clean a limit away that nobody else holds, and
 * it never rings. So a listener holds it until it has rung, and with it the signal that waits for it. Neither keeps the
 * program alive, and the caller's signal, which can live long, gets no listener.
 * @param {AbortSignal | undefined} signal the caller's
 * @param {AbortSignal} limit made by `AbortSignal.timeout`
 */
export function withLimit(signal, limit) {
  const first = signal ? AbortSignal.any([signal, limit]) : limit;
  limit.addEventListener("abort", () => first.aborted, { once: true });
  return first;
}

/**
 * Starts requests one by one, each at least GAP_MS after the start of the one before is over. They may overlap.
 * Follow-ups go first, and otherwise they start in the order they came. Whoever has the turn keeps it, also while it
 * waits for the rest of its second.
 * @param {{ now: () => number, wait: Wait }} options
 */
function createQueue({ now, wait }) {
  let lastStart = -Infinity;
  /** Whether somebody has the turn. While nobody has it, nobody waits. */
  let isTaken = false;
  /** What gives the turn to each one that waits, in the order they came. @typedef {Set<() => void>} Line */
  /** @type {Line} */
  const followUps = new Set();
  /** @type {Line} */
  const others = new Set();

  /**
   * Resolves when the turn is the caller's, who then has to pass it on. Rejects as soon as the signal aborts.
   * @param {Line} line
   * @param {AbortSignal} [signal]
   */
  function turn(line, signal) {
    signal?.throwIfAborted();
    if (!isTaken) {
      isTaken = true;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const take = () => {
        signal?.removeEventListener("abort", leave);
        resolve(undefined);
      };
      const leave = () => {
        line.delete(take);
        reject(signal?.reason);
      };
      line.add(take);
      signal?.addEventListener("abort", leave, { once: true });
    });
  }

  /** Gives the turn to the next one, if anybody waits. */
  function passOn() {
    const line = followUps.size ? followUps : others;
    const [take] = line;
    isTaken = line.delete(take);
    take?.();
  }

  /** @param {() => Promise<Response>} start @param {boolean} isFollowUp @param {AbortSignal} [signal] */
  return async function inTurn(start, isFollowUp, signal) {
    await turn(isFollowUp ? followUps : others, signal);
    try {
      const passed = now() - lastStart;
      if (passed < GAP_MS) await wait(GAP_MS - passed, signal);
      signal?.throwIfAborted();
      try {
        return start(); // Not awaited here: the next in line waits for this start and not for its answer.
      } finally {
        lastStart = now(); // Not before the call: the first fetch of a process has to load before its request starts.
      }
    } finally {
      passOn();
    }
  };
}

/** Does not keep the program alive. @type {Wait} */
async function pause(ms, signal) {
  // Rounded up, because Node drops what is less than a millisecond.
  // One more, because its timers can ring up to a millisecond early.
  // The sleep fails only when the signal aborts, and the caller then gets the signal's own reason, as from fetch.
  await sleep(Math.ceil(ms) + 1, undefined, { signal, ref: false }).catch(() => signal?.throwIfAborted());
}

/**
 * The parsed body. Its bytes are counted as they arrive, because a length header can be missing or wrong.
 * @param {Response} response
 * @param {number} maxBytes
 * @returns {Promise<any>}
 */
export async function readJson(response, maxBytes) {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      reader.cancel().catch(() => {}); // Ends the request. Nobody has to wait for that.
      throw new TooBig(`The answer is longer than ${maxBytes} bytes.`);
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    // The parser's own error quotes the answer, and errors end up in notes.
    throw new SyntaxError("The answer is not JSON.");
  }
}

/**
 * Whether an error of `web` or `readJson` comes from the network: from the request, its body or its time. Node's fetch
 * gives a TypeError with one of these two texts for everything that goes wrong on the way. So the text decides, because
 * a TypeError is also what most faults of a program are.
 * @param {unknown} error
 */
export function isOfNetwork(error) {
  if (error instanceof DOMException) return error.name === "TimeoutError" || error.name === "AbortError";
  if (error instanceof TypeError) return error.message === "fetch failed" || error.message === "terminated";
  return error instanceof SyntaxError; // The body is not JSON.
}
