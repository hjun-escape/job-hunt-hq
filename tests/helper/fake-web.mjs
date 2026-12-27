// Takes the place of `fetch` in a helper that a test starts as a program of its own: node --import <this file>.
// It answers from the samples and notes every request in the file FAKE_WEB_LOG, with its address and the name that the
// helper gives to the site. No request leaves the computer.
// FAKE_WEB says what goes wrong: "refuse" breaks every connection, "fault" throws what no network throws, and
// "clock-set-back" sets the time of day back by an hour with the first request to a job board.
// The program is ended after 30 seconds, or after FAKE_WEB_LIFE_MS: no test takes that long, and one that was stopped
// cannot end what it has started.

import { appendFileSync, readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

const { FAKE_WEB, FAKE_WEB_LOG, FAKE_WEB_LIFE_MS = "30000" } = process.env;

/** In a thread of its own, because no timer rings in one that hangs. That thread can neither exit nor write as usual. */
const LIMIT = `
  const { writeSync } = require("node:fs");
  const { workerData } = require("node:worker_threads");
  setTimeout(() => {
    try {
      writeSync(2, "This program of a test has run for too long.\\n");
    } finally {
      process.kill(process.pid, "SIGKILL");
    }
  }, workerData);
`;
// Without the options of the program. One of them loads this file, and each worker would start one more.
new Worker(LIMIT, { eval: true, execArgv: [], workerData: Number(FAKE_WEB_LIFE_MS) }).unref();

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const DATASET = "https://hjun-escape.github.io/job-hunt-hq/data/v1/";
const GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs";
const LEVER = "https://api.lever.co/v0/postings/OakLine";

const analyst = read("samples/greenhouse-job.json");
const engineer = read("samples/lever-job.json");
const secondEngineer = { ...engineer, id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e" };
const employers = read("../plugin/samples/index.json");
const { "us-6c9c431df6": citadel } = read("../plugin/samples/citadel.json");

const ANSWERS = new Map([
  [GREENHOUSE, { jobs: [analyst], meta: { total: 1 } }],
  [`${GREENHOUSE}/${analyst.id}`, analyst],
  ["https://api.ashbyhq.com/posting-api/job-board/sablemedia", read("samples/ashby-board.json")],
  [`${LEVER}?mode=json`, [engineer, secondEngineer]],
  [`${LEVER}?mode=json&limit=1`, [engineer]],
  ...[engineer, secondEngineer].map((job) => [`${LEVER}/${job.id}`, job]),
  [`${DATASET}meta.json`, read("../plugin/samples/meta.json")],
  [`${DATASET}companies/databricks.com.json`, read("../plugin/samples/databricks.json")],
  [`${DATASET}employers/us/6c9.json`, { [citadel.id]: citadel }],
  [`${DATASET}helper.json`, { version: "0.2.0" }],
  ...[..."0ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => [
    `${DATASET}index/${letter}.json`,
    employers.filter(({ name }) => name.startsWith(letter)),
  ]),
]);

const realNow = Date.now;
let setBackMs = 0;
Date.now = () => realNow() - setBackMs;

globalThis.fetch = async (url, { signal, headers } = {}) => {
  signal?.throwIfAborted();
  const userAgent = new Headers(headers).get("user-agent");
  appendFileSync(FAKE_WEB_LOG, `${JSON.stringify({ url, userAgent })}\n`);
  if (FAKE_WEB === "refuse") throw new TypeError("fetch failed");
  if (FAKE_WEB === "fault") throw new Error(`No way to ${url}`);
  await null; // The helper notes the time of the request first, and only then the clock changes.
  if (FAKE_WEB === "clock-set-back" && !url.startsWith(DATASET)) setBackMs = 3_600_000;
  return ANSWERS.has(url) ? Response.json(ANSWERS.get(url)) : new Response("{}", { status: 404 });
};
