// @ts-check
// The company lookup for the helper, on top of the plugin's own code, and the newest version of the helper, which is
// published beside the company data.
// The lookup's own words are for its command line and for the plugin. A person who asks the helper has neither, so its
// messages stay here and only a word for each goes out.

import { LIMITS } from "./jobs.mjs";
import { isOfNetwork, withLimit } from "./web.mjs";

/** @import { Web } from "./web.mjs" */
// The types are comments only: a built helper holds these two files in company/.
/** @typedef {Pick<typeof import("../plugin/skills/company-lookup/scripts/lookup.mjs"), "answer" | "failureOf">} Lookup */
/** @typedef {Pick<typeof import("../plugin/skills/company-lookup/scripts/data.mjs"), "createStore" | "defaultDir">} Data */
/** `readAt` is when it was read from the site. @typedef {{ version: string, readAt: string }} Newest */
/** Is told of a fault of the helper, also when the answer does not show it. @typedef {(fault: unknown) => void} Note */

/** Also handed to the lookup, so that everything here is kept in one place and comes from one site. */
const DATASET = "https://hjun-escape.github.io/job-hunt-hq/data/v1/";
const HOUR_MS = 60 * 60 * 1000;

/** `no-time` means that the search waited too long for its turn and was never made. */
/** @typedef {"no-answer" | "no-file" | "helper-too-old" | "no-time"} Why */
/**
 * What an error word of the lookup means here. Every other one but `usage` is a fault of the helper. An id comes from a
 * match that the helper has shown, so a missing file means that the saved copies are out of step, and never that there
 * is no record.
 * @type {Map<string, Why>}
 */
const WHY = new Map([
  ["unavailable", "no-answer"],
  ["not-found", "no-file"],
  ["update-plugin", "helper-too-old"],
]);

/**
 * `byName` and `byId` reject when the caller gives up, and when the helper itself is at fault: see `whyNot`.
 * A `note` can be told of one fault several times.
 * @param {object} options
 * @param {Lookup} options.lookup handed in, because its place is another one in a built helper
 * @param {Data} options.data
 * @param {Web} options.web
 * @param {() => number} options.now milliseconds since 1970
 * @param {string} [options.dir] where copies are kept, for tests
 */
export function createCompany({ lookup, data, web, now, dir }) {
  /** Where copies are kept, once a lookup has run in this process. @type {string | undefined} */
  let usedFolder;
  /** The usual folder is made when it is asked for. So only a lookup asks. */
  const folder = () => (usedFolder ??= dir ?? data.defaultDir());
  /** Resolves when the last search in line is over. @type {Promise<unknown>} */
  let line = Promise.resolve();
  /** When the newest version was last looked for. */
  let lookedAt = -Infinity;

  /**
   * `web` for a store, which gives an old copy, if it has one, whatever ends a request. Its answer then says only that
   * the copy is old, so a fault of the helper is told from here.
   * @param {Note} [note]
   * @returns {Web}
   */
  const webNoting = (note) => async (url, init) => {
    try {
      return await web(url, init);
    } catch (error) {
      if (!isOfNetwork(error)) note?.(error);
      throw error;
    }
  };

  /**
   * @param {"find" | "company"} command
   * @param {string} word
   * @param {(found: any) => object} read
   * @param {AbortSignal} [signal] the caller's. It ends the requests, and the lookup before its next file.
   * @param {Note} [note]
   * @returns {Promise<any>}
   */
  async function ask(command, word, read, signal, note) {
    signal?.throwIfAborted();
    const door = webNoting(note);
    // The store gives each request a signal with its time limit.
    /** @type {(url: string, init: { signal: AbortSignal }) => Promise<Response>} */
    const fetch = (url, init) => door(url, { signal: withLimit(signal, init.signal) });
    try {
      const options = { baseUrl: DATASET, fetch, dir: folder(), now, signal };
      const found = await lookup.answer({ command, words: [word] }, options);
      const { builtAt, savedAt, stale, sources } = found;
      // The time of a copy that is not old says nothing of the data. But any page that asks could read from it when the
      // person looked up this employer.
      return { ...read(found), builtAt, ...(stale && { savedAt }), stale, sources };
    } catch (error) {
      signal?.throwIfAborted();
      return whyNot(error);
    }
  }

  /**
   * What an error of the lookup says to the caller. A fault of the helper is thrown on: called "no-answer", it would have
   * people try again for ever.
   * @param {any} error
   */
  function whyNot(error) {
    const word = lookup.failureOf(error).body.error;
    if (word === "usage") return { outcome: "refused" };
    const why = WHY.get(word);
    if (!why) throw error;
    // The store takes whatever ends a request for a site that cannot be reached, and keeps the error in `cause`.
    if (error.cause !== undefined && !isOfNetwork(error.cause)) throw error.cause;
    return unsure(why);
  }

  /**
   * Notes the fault behind an error of the store, if there is one, for a question whose answer goes on without it.
   * @param {any} error
   * @param {Note} [note]
   */
  function noteFaultIn(error, note) {
    if (error?.name === "NotFound") return; // The site has no such file.
    try {
      whyNot(error);
    } catch (fault) {
      note?.(fault);
    }
  }

  /**
   * Starts a search when all before it are over, because each needs about 260 MB. One that has waited as long as a whole
   * call of the other lookups may take is told so at once, and is skipped when its turn comes.
   * @param {() => Promise<any>} search it ends at once when its caller has given up
   * @returns {Promise<any>}
   */
  function inLine(search) {
    const timeUp = AbortSignal.timeout(LIMITS.totalMs);
    let isWaiting = true;
    const noTime = new Promise((resolve) => {
      timeUp.addEventListener("abort", () => isWaiting && resolve(unsure("no-time")), { once: true });
    });
    const found = line.then(() => {
      if (timeUp.aborted) return unsure("no-time");
      isWaiting = false;
      return search();
    });
    line = found.catch(() => {}); // The next one starts all the same.
    return Promise.race([found, noTime]);
  }

  /** Where the file with the newest version is read. @param {string} dir @param {Web} fetch */
  const store = (dir, fetch) => data.createStore({ baseUrl: DATASET, dir, fetch, now });

  return {
    /**
     * The employers that this can be the name of. One search at a time.
     * @param {string} name
     * @param {AbortSignal} [signal]
     * @param {Note} [note]
     */
    byName: (name, signal, note) => inLine(() => ask("find", name, candidatesIn, signal, note)),

    /**
     * The record of one employer, by the id of a candidate.
     * @param {string} id
     * @param {AbortSignal} [signal]
     * @param {Note} [note]
     */
    byId: (id, signal, note) => ask("company", id, recordIn, signal, note),

    /**
     * Reads the newest version from the site, if its copy is over a day old. Whatever comes of it, the next look is an
     * hour away: the store keeps no copy of a missing file and would ask with every lookup.
     * @param {Note} [note]
     * @returns {Promise<void>} it never rejects
     */
    async refreshNewest(note) {
      try {
        const passed = now() - lookedAt;
        if (passed >= 0 && passed < HOUR_MS) return; // Below zero the clock was set back.
        lookedAt = now();
        await store(folder(), webNoting(note)).get("helper.json");
      } catch (error) {
        noteFaultIn(error, note); // Nobody asked for it. `newest` goes on with the copy that it has.
      }
    },

    /**
     * The newest version, if a lookup has run in this process and a copy is there. It asks nobody and makes no folder.
     * @param {Note} [note]
     * @returns {Promise<Newest | undefined>}
     */
    async newest(note) {
      if (usedFolder === undefined) return undefined;
      const nobody = async () => Response.error(); // A site that does not answer: only a saved copy counts.
      try {
        const { data: file, savedAt } = await store(usedFolder, nobody).get("helper.json");
        const version = file?.version;
        if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return undefined;
        return { version, readAt: new Date(savedAt).toISOString() };
      } catch (error) {
        noteFaultIn(error, note);
        return undefined;
      }
    },
  };
}

/** @param {Why} why */
const unsure = (why) => ({ outcome: "could-not-check", why });

/** What a search has found. The lookup's `headline` is left out: it is only for sorting. @param {any} found */
function candidatesIn({ matches, moreMatches, note }) {
  if (!matches.length) return { outcome: "none", note };
  /** @param {any} match */
  const candidate = ({ id, name, also, countries, match }) => ({ id, name, also, countries, match });
  return { outcome: "found", candidates: matches.map(candidate), more: moreMatches ?? 0 };
}

/** What the lookup of one id has found. @param {any} found */
function recordIn({ companies: [company], caveats, payNote, years }) {
  return { outcome: "found", company, caveats, ...(payNote && { payNote }), years };
}
