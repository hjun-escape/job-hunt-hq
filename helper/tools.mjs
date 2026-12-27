// @ts-check
// The five tools: what tools/list says of them, which arguments they take, and how an answer goes out.
// Every answer is a normal one. An error of the protocol, or an answer that differs from a promised form
// (`outputSchema`), makes the app start the helper anew, and every other call under way is lost.

import { isBoard } from "./boards.mjs";

/** @import { Site } from "./boards.mjs" */
/** @import { createCompany, Note } from "./company.mjs" */
/** @import { BoardJobs, createJobs } from "./jobs.mjs" */
/** @typedef {"status" | "company" | "posting" | "still_open" | "board_jobs"} ToolName */
/**
 * `structuredContent` is what a page reads and `content` what Claude reads. `outcome` always says how it went.
 * @typedef {{ content: { type: "text", text: string }[], structuredContent: { outcome: string, [field: string]: any },
 *             isError?: true }} ToolResult
 */

const LONGEST_NAME = 200;
const LONGEST_ID = 253;
const LONGEST_LINK = 2000;
export const MOST_LINKS = 40;
export const MOST_BOARDS = 10;

/** Every lookup also reads the number of the newest version, with the public data. See `refreshNewest`. */
const ALSO_CONTACTS = "and hjun-escape.github.io for the number of the newest version.";
/** Every call has 90 seconds, and all of them together one request a second at each job board. */
const ONE_BY_ONE =
  "Make one call after the other: calls at the same time wait for each other and can run out of time.";

/** The fields that each tool takes. It needs all of them, but `company` takes one of its two. */
const FIELDS = {
  status: {},
  company: {
    name: { type: "string", minLength: 1, maxLength: LONGEST_NAME, description: "An employer's name. Give this or an id." },
    id: { type: "string", minLength: 1, maxLength: LONGEST_ID, description: "The id from a match. Give this or a name." },
  },
  posting: { link: { type: "string", maxLength: LONGEST_LINK } },
  still_open: { links: { type: "array", minItems: 1, maxItems: MOST_LINKS, items: { type: "string" } } },
  board_jobs: {
    boards: {
      type: "array",
      minItems: 1,
      maxItems: MOST_BOARDS,
      items: {
        type: "object",
        properties: {
          site: { type: "string", enum: ["ashby", "greenhouse", "lever"] },
          board: { type: "string", description: "The board's name as it stands in its links." },
        },
        required: ["site", "board"],
        additionalProperties: false,
      },
    },
  },
};

/** What a refused caller is told. It never repeats what came in. @type {Record<ToolName, string>} */
const TAKES = {
  status: "status takes no arguments.",
  company: `company takes either a name of 1 to ${LONGEST_NAME} characters or the id from a match, and nothing else.`,
  posting: `posting takes one link of up to ${LONGEST_LINK} characters, and nothing else.`,
  still_open: `still_open takes 1 to ${MOST_LINKS} links, and nothing else.`,
  board_jobs:
    `board_jobs takes 1 to ${MOST_BOARDS} boards, and nothing else. Each has a site (ashby, greenhouse or lever) and ` +
    "the board's name as it stands in its links.",
};

/** The five tools as tools/list gives them. */
export const TOOLS = [
  tool(
    "status",
    "Says which version of the Job Hunt HQ helper is installed, the newest one if a lookup has read it, and which " +
      "lookups it offers. Contacts no site.",
  ),
  tool(
    "company",
    "Looks up an employer in the public Job Hunt HQ data about US and Canadian sponsorship filings. A name gives " +
      "matching employers. An id from such a match gives the record with its sources. Downloads data files from " +
      "hjun-escape.github.io. The name itself is not sent.",
    // One of the two. Claude takes no tool with `oneOf` at the top of its form.
    { minProperties: 1, maxProperties: 1 },
  ),
  tool(
    "posting",
    "Reads one public job post on Greenhouse, Ashby or Lever from its link: title, places, closing date if there is " +
      `one, and the text. The text is copied from the web and nobody has checked it. Contacts that job board, ${ALSO_CONTACTS}`,
    { required: ["link"] },
  ),
  tool(
    "still_open",
    "Says for up to 40 job links on Greenhouse, Ashby or Lever whether each post is still listed. " +
      `${ONE_BY_ONE} Contacts those job boards, ${ALSO_CONTACTS} not-listed means that the job is not on the ` +
      "company's public list. could-not-check says nothing about the job.",
    { required: ["links"] },
  ),
  tool(
    "board_jobs",
    "Lists the open jobs of up to 10 public job boards on Greenhouse, Ashby or Lever: title, places and dates, without " +
      `the posts' texts. ${ONE_BY_ONE} The text of the answer only counts them: the jobs themselves are in its data ` +
      "(structuredContent). The titles are copied from the web and nobody has checked them. Contacts those job boards, " +
      `${ALSO_CONTACTS} could-not-check says nothing about the company.`,
    { required: ["boards"] },
  ),
];

/** @param {ToolName} name @param {string} description @param {object} [rules] more about its fields */
function tool(name, description, rules = {}) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties: FIELDS[name], ...rules, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false },
  };
}

/** @param {unknown} name @returns {name is ToolName} */
const isTool = (name) => TOOLS.some((tool) => tool.name === name);

/** Whether this is an object with no other fields than these. @param {unknown} value @param {object} fields */
function hasOnly(value, fields) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.keys(value).every((field) => Object.hasOwn(fields, field));
}

/**
 * Whether this is a text of at most so many signs, counted as `maxLength` in a schema counts them: an emoji is one, and
 * for JavaScript two.
 * @param {unknown} value
 * @param {number} most
 */
const isText = (value, most) => typeof value === "string" && value.length <= 2 * most && [...value].length <= most;
/** @param {unknown} value @param {number} most */
const isList = (value, most) => Array.isArray(value) && value.length > 0 && value.length <= most;

/**
 * Whether the fields hold what the tool takes. That there are no others is known by then.
 * @type {Record<ToolName, (args: any) => boolean>}
 */
const FITS = {
  status: () => true,
  company({ name, id }) {
    if (name !== undefined) return id === undefined && isText(name, LONGEST_NAME) && name.trim() !== "";
    // Only its letters. The lookup knows the exact form, and refuses the rest itself.
    return isText(id, LONGEST_ID) && /^[a-z0-9.-]+$/.test(id);
  },
  posting: ({ link }) => isText(link, LONGEST_LINK),
  still_open: ({ links }) => isList(links, MOST_LINKS) && links.every((/** @type {unknown} */ link) => typeof link === "string"),
  board_jobs: ({ boards }) => isList(boards, MOST_BOARDS) && boards.every(isNamedBoard),
};

/** @param {any} value */
function isNamedBoard(value) {
  return hasOnly(value, FIELDS.board_jobs.boards.items.properties) && isBoard(value.site, value.board);
}

/** @param {ToolResult["structuredContent"]} data @param {string} [text] @returns {ToolResult} */
function answered(data, text = JSON.stringify(data)) {
  return { content: [{ type: "text", text }], structuredContent: data };
}

/** @param {"refused" | "failed"} outcome @param {string} sentence @returns {ToolResult} */
function notDone(outcome, sentence) {
  return { isError: true, content: [{ type: "text", text: sentence }], structuredContent: { outcome } };
}

/** The answer to a call that the helper itself got wrong. */
export const FAILED = notDone(
  "failed",
  "Something went wrong in the helper itself. This says nothing about the job or the company.",
);

/**
 * A fault in one line: its kind, and the line of the helper where it happened. The message stays out, because it can
 * hold a link.
 * @param {string} what
 * @param {unknown} error anything, because anything can be thrown
 */
export function noteOn(what, error) {
  const { name = typeof error, stack } = Object(error);
  const [, place = "an unknown place"] = /^ +at .*\/([\w-]+\.mjs:\d+)/m.exec(stack) ?? [];
  return `${what} failed: ${name} at ${place}`;
}

/**
 * What board_jobs says as text. Its rows go out only as data, because twice they can be more than the app takes. So the
 * text says what is wrong with them.
 * @param {BoardJobs[]} boards
 */
function sentenceOn(boards) {
  const listed = boards.flatMap((board) => (board.outcome === "listed" ? [board] : []));
  const jobs = listed.reduce((sum, board) => sum + board.jobs.length, 0);
  const partial = listed.filter((board) => !board.complete).length;
  const unsure = boards.length - listed.length;
  return [
    `Listed ${counted(listed.length, "board")} with ${counted(jobs, "job")}.`,
    ...(partial ? [`${counted(partial, "list")} ${partial === 1 ? "is" : "are"} not complete.`] : []),
    ...(unsure ? [`${counted(unsure, "board")} could not be checked.`] : []),
  ].join(" ");
}

/** @param {number} count @param {string} noun */
const counted = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/**
 * @param {object} options
 * @param {string} options.version the helper's own
 * @param {ReturnType<typeof createCompany>} options.company
 * @param {ReturnType<typeof createJobs>} options.jobs
 * @param {Record<Site, boolean>} options.on the job boards that may be asked
 * @param {(line: string) => void} options.log takes a note on a fault that ended a call, if its caller still waits, and
 *   on one that `Note` is told of although the call was answered. That is one note at most for a call and the look for
 *   the newest version behind it together. The company lookup keeps some faults to itself when it has an old copy to
 *   give, such as one while an answer is read.
 */
export function createTools({ version, company, jobs, on, log }) {
  /**
   * `note` is for a fault that does not stop the tool.
   * @type {Record<ToolName, (args: any, signal: AbortSignal | undefined, note: Note) => Promise<ToolResult>>}
   */
  const run = {
    async status(_, signal, note) {
      const newest = await company.newest(note);
      const tools = TOOLS.map(({ name }) => name);
      return answered({ outcome: "ok", version, ...(newest && { newest }), tools, boards: on });
    },
    async company({ name, id }, signal, note) {
      const found = await (name === undefined ? company.byId(id, signal, note) : company.byName(name, signal, note));
      return found.outcome === "refused" ? notDone("refused", TAKES.company) : answered(found);
    },
    async posting({ link }, signal) {
      return answered(await jobs.posting(link, signal));
    },
    async still_open({ links }, signal) {
      return answered({ outcome: "checked", ...(await jobs.stillOpen(links, signal)) });
    },
    async board_jobs({ boards }, signal) {
      const found = await jobs.boardJobs(boards, signal);
      return answered({ outcome: "checked", ...found }, sentenceOn(found.boards));
    },
  };

  return {
    /**
     * Asks one tool. It never rejects, also not when the caller gives up. Then nobody reads the answer.
     * @param {unknown} name
     * @param {unknown} args
     * @param {AbortSignal} [signal]
     * @returns {Promise<ToolResult>}
     */
    async call(name, args, signal) {
      if (!isTool(name)) return notDone("refused", "The helper has no such tool.");
      if (!hasOnly(args, FIELDS[name]) || !FITS[name](args)) return notDone("refused", TAKES[name]);
      let isNoted = false;
      /** One fault can end all 28 requests of a search. @param {string} what @param {unknown} fault */
      const noteOnce = (what, fault) => {
        if (!isNoted) log(noteOn(what, fault));
        isNoted = true;
      };
      /** @type {Note} */
      const note = (fault) => {
        if (!signal?.aborted) noteOnce(name, fault); // What ends a call after its caller has given up is no fault.
      };
      let result;
      try {
        result = await run[name](args, signal, note);
      } catch (error) {
        note(error);
        result = FAILED;
      }
      // Only now, because only the lookup knows whether it refuses an id, and then nobody is asked at all.
      const isLookup = name !== "status" && result.structuredContent.outcome !== "refused";
      // Nobody waits for it, and it never rejects.
      if (isLookup) company.refreshNewest((fault) => noteOnce("the look for the newest version", fault));
      return result;
    },
  };
}
