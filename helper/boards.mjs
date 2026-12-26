// @ts-check
// Links to job posts on Ashby, Greenhouse and Lever, and the addresses that are built from them.
// A link is typed or pasted by a stranger. It is checked as text and never handed to new URL, which repairs
// hostile links: line breaks vanish, \ becomes / and /a/../b is resolved. Nothing of a link is used but its
// checked parts. The examples in tests/job-links.json hold for every program that reads links.

/** @typedef {"ashby" | "greenhouse" | "lever"} Site */
/**
 * `board` is encoded as in the link. `job` names the same job in the same way, however its link was written.
 * `page` is the post's own page.
 * @typedef {{ site: Site, board: string, id: string, job: string, page: string }} JobLink
 */
/** A board, by its name as it stands in a link. @typedef {{ site: Site, board: string }} NamedBoard */
/** @typedef {"not-supported" | "linkedin" | "no-job" | "no-board" | "region"} LinkProblem */

const LONGEST_LINK = 2000;

/** The hosts that show job posts, and the host of the page we build for each. @type {Map<string, { site: Site, home: string }>} */
const HOSTS = new Map([
  ["jobs.ashbyhq.com", { site: "ashby", home: "jobs.ashbyhq.com" }],
  ["boards.greenhouse.io", { site: "greenhouse", home: "job-boards.greenhouse.io" }],
  ["job-boards.greenhouse.io", { site: "greenhouse", home: "job-boards.greenhouse.io" }],
  ["boards.eu.greenhouse.io", { site: "greenhouse", home: "job-boards.eu.greenhouse.io" }],
  ["job-boards.eu.greenhouse.io", { site: "greenhouse", home: "job-boards.eu.greenhouse.io" }],
  ["job-boards.anz.greenhouse.io", { site: "greenhouse", home: "job-boards.anz.greenhouse.io" }],
  ["jobs.lever.co", { site: "lever", home: "jobs.lever.co" }],
]);
const LEVER_EUROPE = "jobs.eu.lever.co";
const LINKEDIN = /^([a-z0-9-]+\.)*linkedin\.com$/;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NAME_WITH_SPACES = /^([A-Za-z0-9._-]|%20){1,100}$/;
/** `embed` is a word of Greenhouse's own address and never a board, however it is written. */
const GREENHOUSE_NAME = /^(?!embed$)[a-z0-9_-]{1,100}$/i;

/** The path of a job, its board's name and its id on each site. @type {Record<Site, { path: RegExp, board: RegExp, id: RegExp }>} */
const RULES = {
  ashby: { path: /^\/([^/]+)\/([^/]+)(?:\/application)?\/?$/, board: NAME_WITH_SPACES, id: UUID },
  greenhouse: { path: /^\/([^/]+)\/jobs\/([^/]+)\/?$/, board: GREENHOUSE_NAME, id: /^[1-9][0-9]{0,14}$/ },
  lever: { path: /^\/([^/]+)\/([^/]+)(?:\/apply)?\/?$/, board: NAME_WITH_SPACES, id: UUID },
};
const GREENHOUSE_EMBED = /^\/embed\/job_app\/?$/;

/**
 * Takes a link to a job post apart, or says why it is none.
 * @param {unknown} text
 * @returns {JobLink | { problem: LinkProblem }}
 */
export function readLink(text) {
  const link = typeof text === "string" ? text.trim() : "";
  if (link.length > LONGEST_LINK || !/^[!-~]+$/.test(link) || link.includes("\\")) return { problem: "not-supported" };
  const [, written, rest] = /^https:\/\/([a-z0-9.-]+)(\/.*)$/i.exec(link) ?? [];
  if (!written) return { problem: "not-supported" };

  const host = written.toLowerCase();
  if (LINKEDIN.test(host)) return { problem: "linkedin" };
  if (host === LEVER_EUROPE) return { problem: "region" };
  const known = HOSTS.get(host);
  if (!known) return { problem: "not-supported" };

  const { site, home } = known;
  const [beforeHash] = rest.split("#", 1);
  const [path] = beforeHash.split("?", 1);
  let [, board, id] = RULES[site].path.exec(path) ?? [];
  if (site === "greenhouse" && GREENHOUSE_EMBED.test(path)) {
    const query = beforeHash.slice(path.length + 1);
    const boards = valuesOf("for", query);
    const ids = valuesOf("token", query);
    if (boards.length === 0 && ids.length === 1) return { problem: "no-board" };
    if (boards.length !== 1 || ids.length !== 1) return { problem: "no-job" };
    [board, id] = [boards[0], ids[0]];
  }
  if (!board || !id || !isBoard(site, board) || !isId(site, id)) return { problem: "no-job" };

  id = id.toLowerCase();
  const page = `https://${home}/${board}/${site === "greenhouse" ? "jobs/" : ""}${id}`;
  return { site, board, id, job: `${sameBoard({ site, board })}/${id}`, page };
}

/**
 * Names the same board in the same way, however its link was written. Ashby and Greenhouse take a board's name in
 * capitals or small letters. Lever does not.
 * @param {NamedBoard} board
 */
export function sameBoard({ site, board }) {
  return `${site}/${site === "lever" ? board : board.toLowerCase()}`;
}

/** Whether this text is an id of that service, as it stands in its links. @param {Site} site @param {string} id */
export function isId(site, id) {
  return RULES[site].id.test(id);
}

/**
 * Whether this is the name of a board of that service, as it stands in its links. Both can be anything, because a
 * program can ask for a board without a link.
 * @param {unknown} site
 * @param {unknown} name
 */
export function isBoard(site, name) {
  if (typeof site !== "string" || !Object.hasOwn(RULES, site) || typeof name !== "string") return false;
  return RULES[/** @type {Site} */ (site)].board.test(name) && /[A-Za-z0-9]/.test(name.replaceAll("%20", ""));
}

/**
 * Every value a query gives this name, as it is written there. A name counts as the site will read it, so a
 * second board that calls itself %66or is found too.
 * @param {string} name
 * @param {string} query
 */
function valuesOf(name, query) {
  const values = [];
  for (const part of query.split("&")) {
    const [key] = part.split("=", 1);
    const read = key.replace(/%([0-7][0-9a-f])/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
    if (read === name) values.push(part.slice(key.length + 1));
  }
  return values;
}

/** The address of one post. Ashby has none: its board lists every post in full. @param {JobLink} link */
export function jobUrl({ site, board, id }) {
  if (site === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}`;
  if (site === "lever") return `https://api.lever.co/v0/postings/${board}/${id}`;
  return null;
}

/** The address that shows what the board lists. For Lever one post is enough to see that it does. @param {NamedBoard} board */
export function boardUrl({ site, board }) {
  if (site === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`;
  if (site === "lever") return `https://api.lever.co/v0/postings/${board}?mode=json&limit=1`;
  return `https://api.ashbyhq.com/posting-api/job-board/${board}`;
}

/** The address of all the jobs of a board. For Lever that is every post in full. @param {NamedBoard} board */
export function boardJobsUrl({ site, board }) {
  return site === "lever" ? `https://api.lever.co/v0/postings/${board}?mode=json` : boardUrl({ site, board });
}
