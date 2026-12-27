// Downloads dataset files and keeps a day-old copy of each in the system's temporary folder.
// A copy only saves time: failing to read or write one never fails a lookup.

import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** @typedef {import("../../../../pipeline/schema/published").IndexEntry} IndexEntry */

/** @typedef {{ savedAt: number, data: any }} Copy What is saved: the file and when it was downloaded. */
/** @typedef {(url: string, init: { signal: AbortSignal }) => Promise<Response>} Fetch */

const FRESH_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 20_000;
const INDEX_SHARDS = ["0", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const PROGRAMS = ["lca", "perm", "lmia"];
const EMPLOYER_ID = /^(us|ca)-[0-9a-f]{10}$/;
const DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/** The text is not an employer id or a domain. */
export class BadId extends Error {
  name = "BadId";
}

/** The site has no such file. */
export class NotFound extends Error {
  name = "NotFound";
}

/**
 * The file could not be downloaded and there is no saved copy. `cause` is the error of the request. Without one the site
 * has answered, but not with the file.
 */
export class Unavailable extends Error {
  name = "Unavailable";
}

/**
 * The dataset file that describes an id. Anything unexpected is refused, so it cannot reach a URL or a file name.
 * @param {string} id
 */
export function pathFor(id) {
  if (EMPLOYER_ID.test(id)) return `employers/${id.slice(0, 2)}/${id.slice(3, 6)}.json`;
  if (DOMAIN.test(id)) return `companies/${id}.json`;
  throw new BadId(`Not an employer id or a domain: ${id}`);
}

const isText = (/** @type {unknown} */ value) => typeof value === "string";
const isTexts = (/** @type {unknown} */ value) => Array.isArray(value) && value.every(isText);
const isObject = (/** @type {unknown} */ value) => typeof value === "object" && value !== null && !Array.isArray(value);
/** Whether it holds a text under each of its keys. @param {any} value */
const isLabels = (value) => isObject(value) && Object.values(value).every(isText);
/** None is right too: a program can have only the year so far. @param {any} value */
const isYears = (value) => Array.isArray(value) && value.every((year) => typeof year === "number");
/** No record is without these two. @param {any} data */
const isCompany = (data) => isText(data?.id) && isText(data?.name);
/** Whether it holds what a search reads of an entry of the index. @param {any} data */
const isListed = (data) =>
  isCompany(data) &&
  isTexts(data.c) &&
  typeof data.h === "number" &&
  (data.also === undefined || isTexts(data.also)) &&
  (data.p === undefined || isText(data.p));

/** Whether the file at this path is the one that describes the id. @param {string} path @param {string} id */
function isPathOf(path, id) {
  try {
    return pathFor(id) === path;
  } catch {
    return false; // It is no id at all.
  }
}

/**
 * Whether the lookup can use a record, and has asked for it at this path.
 * @param {string} path
 * @param {any} company holds its id and its name
 * @param {unknown} sponsorship
 */
const isRecordAt = (path, company, sponsorship) =>
  isCompany(company) && isPathOf(path, company.id) && isObject(sponsorship);

/** Whether these are the ranked lists asked for at this path, each under its place. @param {string} path @param {any} data */
function isRankingAt(path, data) {
  const [, country, role] = path.split(/[/.]/);
  const isRanked = (/** @type {any} */ one) => isCompany(one) && typeof one.n === "number";
  return (
    data.country === country.toUpperCase() &&
    data.role === role &&
    isObject(data.places) &&
    Object.values(data.places).every((list) => Array.isArray(list) && list.every(isRanked))
  );
}

/**
 * Whether this can be the content of a file. Only what the lookup reads and every such file holds counts, so a new field
 * is no reason to refuse one.
 * @param {string} path
 * @param {any} data
 */
function isContentOf(path, data) {
  if (path.startsWith("index/")) return Array.isArray(data) && data.every(isListed);
  if (!isObject(data)) return false;
  // The newest version of the helper for the Claude app, which reads this file with the same store.
  if (path === "helper.json") return isText(data.version) && /^\d+\.\d+\.\d+$/.test(data.version);
  if (path.startsWith("companies/")) return isRecordAt(path, data.profile, data.sponsorship);
  if (path.startsWith("reverse/")) return isRankingAt(path, data);
  if (!path.startsWith("employers/")) return true;
  // Several employers under their ids. A file is made only when there is one.
  const employers = Object.entries(data);
  return employers.length > 0 && employers.every(([id, one]) => id === one?.id && isRecordAt(path, one, one.sponsorship));
}

/**
 * Whether this can be meta.json, which every lookup reads. Without its version nobody could tell a new form from a wrong
 * answer. With another one than ours it is a new form, and nothing more is known of it.
 * @param {any} data
 */
function isMeta(data) {
  if (typeof data?.schemaVersion !== "number") return false;
  if (data.schemaVersion !== 1) return true;
  return (
    ["general", ...PROGRAMS].every((name) => isText(data.caveats?.[name])) &&
    isLabels(data.roles) &&
    isLabels(data.places) &&
    PROGRAMS.every((program) => isYears(data.years?.[program]?.complete))
  );
}

/** Where copies are kept. The temporary folder can be shared, so each user gets their own. */
export function defaultDir() {
  const dir = join(tmpdir(), `job-hunt-hq-${process.getuid?.() ?? "user"}`);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    // The store works without saved copies.
  }
  return dir;
}

/**
 * @param {{ baseUrl: string, dir: string, fetch: Fetch, now: () => number, signal?: AbortSignal }} options
 *   `baseUrl` ends with a slash. `now` and `savedAt` are in milliseconds since 1970. With `signal` the caller gives up:
 *   no other file is read then, and no old copy is given. A request under way is for `fetch` to stop.
 */
export function createStore({ baseUrl, dir, fetch, now, signal }) {
  const root = resolve(dir);
  // Copies are kept apart by source, so a test server can never feed the real ones.
  const copies = join(root, createHash("sha256").update(baseUrl).digest("hex").slice(0, 12));

  /** A real folder of this user's: not a link that someone else in a shared temporary folder could have made. */
  async function isOurs() {
    try {
      const info = await lstat(root);
      const uid = process.getuid?.();
      return info.isDirectory() && (uid === undefined || info.uid === uid);
    } catch {
      return false;
    }
  }

  /** @returns {Promise<Copy | null>} */
  async function readCopy(/** @type {string} */ file) {
    if (!(await isOurs())) return null;
    try {
      const copy = JSON.parse(await readFile(file, "utf8"));
      return Number.isFinite(copy?.savedAt) && copy.data !== undefined ? copy : null;
    } catch {
      return null;
    }
  }

  /** Writes beside the file and renames, so that no reader sees half of it. */
  async function saveCopy(/** @type {string} */ file, /** @type {Copy} */ copy) {
    const part = `${file}.${randomUUID()}.tmp`;
    try {
      await mkdir(root, { recursive: true, mode: 0o700 });
      if (!(await isOurs())) return;
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(part, JSON.stringify(copy), { mode: 0o600 });
      await rename(part, file);
    } catch {
      await rm(part, { force: true }).catch(() => {});
    }
  }

  /** @typedef {{ data: any, url: string, savedAt: number, stale: boolean }} Loaded */
  /** Whether the content is what a path should hold. @typedef {(data: unknown) => boolean} Accept */

  /**
   * The saved copy of a file, if there is one that can be used. It is `stale` once it is a day old.
   * @param {string} path
   * @param {Accept} accept
   * @returns {Promise<Loaded | null>}
   */
  async function copyOf(path, accept) {
    signal?.throwIfAborted();
    const saved = await readCopy(join(copies, path));
    if (!saved || !accept(saved.data)) return null;
    const age = now() - saved.savedAt;
    return { data: saved.data, url: baseUrl + path, savedAt: saved.savedAt, stale: !(age >= 0 && age < FRESH_MS) };
  }

  /**
   * A download, or else the old copy. A content that is not accepted is never saved: it would be believed for a day.
   * @param {string} path
   * @param {Accept} accept
   * @param {Loaded | null} old
   * @returns {Promise<Loaded>}
   */
  async function download(path, accept, old) {
    signal?.throwIfAborted();
    const url = baseUrl + path;
    const failure = `Could not download ${url}`;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status === 404) throw new NotFound(`No such file: ${url}`);
      if (!response.ok) throw new Unavailable(failure);
      const data = await response.json();
      if (!accept(data)) throw new Unavailable(failure);
      const savedAt = now();
      await saveCopy(join(copies, path), { savedAt, data });
      return { data, url, savedAt, stale: false };
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof NotFound) throw error;
      if (old) return old;
      throw error instanceof Unavailable ? error : new Unavailable(failure, { cause: error });
    }
  }

  /**
   * The saved copy if it is under a day old, else a download, else the old copy marked stale.
   * @param {string} path
   * @param {Accept} [accept]
   */
  async function load(path, accept = (data) => isContentOf(path, data)) {
    const copy = await copyOf(path, accept);
    return copy && !copy.stale ? copy : download(path, accept, copy);
  }

  return {
    /** @param {string} path a path under the base URL, such as the result of `pathFor`. For meta.json there is `meta`. */
    get: (path) => load(path),

    /** What the dataset says of itself. */
    meta: () => load("meta.json", isMeta),

    /** The whole name index. It throws rather than leave a file out, which would read as "no filings". */
    async index() {
      const paths = INDEX_SHARDS.map((shard) => `index/${shard}.json`);
      const accept = (/** @type {unknown} */ data) => isContentOf(paths[0], data);
      // The copies one after the other, so that a caller who has given up is heard between two of them.
      const copies = [];
      for (const path of paths) copies.push(await copyOf(path, accept));
      // Every request is left to finish, so none is still writing when the caller gets the error.
      const results = await Promise.allSettled(
        copies.map((copy, i) => (copy && !copy.stale ? copy : download(paths[i], accept, copy))),
      );
      const files = results.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
      return {
        entries: /** @type {IndexEntry[]} */ (files.flatMap((f) => f.data)),
        savedAt: Math.min(...files.map((f) => f.savedAt)),
        stale: files.some((f) => f.stale),
      };
    },
  };
}
