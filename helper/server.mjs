// @ts-check
// Starts the helper: puts its parts together, reads what the app writes and writes the answers.
// Only this file touches standard input, standard output, fetch and the folder company/, which exists in a built helper
// alone. So no test can import it. tests/helper/built.test.ts starts it as a program instead.
// It takes care of no uncaught rejection: the app does, and ends the helper with it. None may happen.

import { readFileSync } from "node:fs";
import { createCompany } from "./company.mjs";
import * as data from "./company/data.mjs";
import * as lookup from "./company/lookup.mjs";
import { createJobs } from "./jobs.mjs";
import { createProtocol } from "./protocol.mjs";
import { createTools } from "./tools.mjs";
import { createWeb } from "./web.mjs";

const { version } = JSON.parse(readFileSync(new URL("manifest.json", import.meta.url), "utf8"));

/** The person can turn each job board off in the app, which passes the switches on as "true" and "false". */
const on = {
  ashby: process.env.JHH_ASHBY !== "false",
  greenhouse: process.env.JHH_GREENHOUSE !== "false",
  lever: process.env.JHH_LEVER !== "false",
};

/** Only standard error takes notes: on standard output the app expects messages. @param {string} line */
const log = (line) => process.stderr.write(`${line}\n`);
/** @param {string} line */
const send = (line) => process.stdout.write(`${line}\n`);

// `performance.now` alone would throw, because it needs its object, and every request to a job board would fail.
const web = createWeb({ fetch, version, now: () => performance.now() });
const company = createCompany({ lookup, data, web, now: Date.now });
const jobs = createJobs({ web, now: Date.now, on });
const tools = createTools({ version, company, jobs, on, log });
const protocol = createProtocol({ tools, version, send, log });

// When its input ends, it ends by itself as soon as no request and no file is under way. It does not wait for a call that
// waits for its turn at a job board: that one gets no answer then. In the app the input never ends.
process.stdin.on("data", (chunk) => protocol.receive(chunk));
