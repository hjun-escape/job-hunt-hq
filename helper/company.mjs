// @ts-check
// The company lookup for the helper, on top of the plugin's own code, and the newest version of the helper, which is
// published beside the company data.
// The lookup's own words are for its command line and for the plugin. A person who asks the helper has neither, so its
// messages stay here and only a word for each goes out.

/** @import { Web } from "./web.mjs" */
// The types are comments only: a built helper holds these two files in company/.
/** @typedef {Pick<typeof import("../plugin/skills/company-lookup/scripts/lookup.mjs"), "answer" | "failureOf">} Lookup */
/** @typedef {Pick<typeof import("../plugin/skills/company-lookup/scripts/data.mjs"), "createStore" | "defaultDir">} Data */
/** `readAt` is when it was read from the site. @typedef {{ version: string, readAt: string }} Newest */

/** Also handed to the lookup, so that everything here is kept in one place and comes from one site. */
const DATASET = "https://hjun-escape.github.io/job-hunt-hq/data/v1/";
const HOUR_MS = 60 * 60 * 1000;

/**
 * What an error word of the lookup means here. Every other one is "no-answer". An id comes from a match that the
 * helper has shown, so a missing file means that the saved copies are out of step, and never that there is no record.
 * @type {Map<string, "no-file" | "helper-too-old">}
 */
const WHY = new Map([
  ["not-found", "no-file"],
  ["update-plugin", "helper-too-old"],
]);

/**
 * @param {object} options
 * @param {Lookup} options.lookup handed in, because its place is another one in a built helper
 * @param {Data} options.data
 * @param {Web} options.web
 * @param {() => number} options.now milliseconds since 1970
 * @param {string} [options.dir] where copies are kept, for tests
 */
export function createCompany({ lookup, data, web, now, dir }) {
  /** The usual folder is made when it is asked for. So nobody asks before there is something to read or to keep. */
  const folder = () => dir ?? data.defaultDir();
  /** Resolves when the last search in line is over. @type {Promise<unknown>} */
  let line = Promise.resolve();
  /** When the newest version was last looked for. */
  let lookedAt = -Infinity;

  /**
   * @param {"find" | "company"} command
   * @param {string} word
   * @param {(found: any) => object} read
   * @returns {Promise<any>}
   */
  async function ask(command, word, read) {
    try {
      const found = await lookup.answer({ command, words: [word] }, { baseUrl: DATASET, fetch: web, dir: folder(), now });
      const { builtAt, savedAt, stale, sources } = found;
      return { ...read(found), builtAt, savedAt, stale, sources };
    } catch (error) {
      const word = lookup.failureOf(error).body.error;
      return word === "usage" ? { outcome: "refused" } : { outcome: "could-not-check", why: WHY.get(word) ?? "no-answer" };
    }
  }

  /** Where the file with the newest version is read. @param {Web} fetch */
  const store = (fetch) => data.createStore({ baseUrl: DATASET, dir: folder(), fetch, now });

  return {
    /**
     * The employers that this can be the name of. One search at a time, because each needs about 260 MB.
     * @param {string} name
     */
    byName(name) {
      const found = line.then(() => ask("find", name, candidatesIn));
      line = found; // It never rejects: see `ask`.
      return found;
    },

    /** The record of one employer, by the id of a candidate. @param {string} id */
    byId: (id) => ask("company", id, recordIn),

    /**
     * Reads the newest version from the site, if its copy is over a day old. Whatever comes of it, the next look is an
     * hour away: the store keeps no copy of a missing file and would ask with every lookup.
     * @returns {Promise<void>} it never rejects
     */
    async refreshNewest() {
      const passed = now() - lookedAt;
      if (passed >= 0 && passed < HOUR_MS) return; // Below zero the clock was set back.
      lookedAt = now();
      try {
        await store(web).get("helper.json");
      } catch {
        // Nobody asked for it. `newest` goes on with the copy that it has.
      }
    },

    /** The newest version, if a lookup has read it. It asks nobody. @returns {Promise<Newest | undefined>} */
    async newest() {
      const nobody = () => Promise.reject(new Error("Only a saved copy counts."));
      try {
        const { data: file, savedAt } = await store(nobody).get("helper.json");
        const version = file?.version;
        if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return undefined;
        return { version, readAt: new Date(savedAt).toISOString() };
      } catch {
        return undefined;
      }
    },
  };
}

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
