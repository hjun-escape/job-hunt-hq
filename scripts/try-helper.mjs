// Asks the built helper one thing from a terminal and prints the answer. It asks the real sites.
// It talks to the helper as the Claude app does, but Node runs in another way inside the app.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";

const HELPER = "dist/helper/server.mjs";

const USAGE = `Build the helper first with npm run helper:build. Then ask one of these:
  npm run helper:try -- status
  npm run helper:try -- company <name>
  npm run helper:try -- company --id <id from a match>
  npm run helper:try -- posting <link>
  npm run helper:try -- still_open <link> [<link>...]
  npm run helper:try -- board_jobs <site>/<board> [<site>/<board>...]   (greenhouse, ashby or lever)`;

/** What each tool takes, made from the words behind its name. The helper itself checks them. */
const ARGUMENTS = {
  status: () => ({}),
  company: ([first, ...rest]) => (first === "--id" ? { id: rest.join(" ") } : { name: [first, ...rest].join(" ") }),
  posting: ([link]) => ({ link }),
  still_open: (links) => ({ links }),
  board_jobs: (boards) => ({
    boards: boards.map((text) => {
      const [site, ...board] = text.split("/");
      return { site, board: board.join("/") };
    }),
  }),
};

/** The answer of one tool, or nothing when the helper ended without one. */
async function ask(name, args) {
  const helper = spawn(process.execPath, [HELPER], { stdio: ["pipe", "pipe", "inherit"] });
  const say = (message) => helper.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  say({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
  say({ method: "notifications/initialized" });
  say({ id: 2, method: "tools/call", params: { name, arguments: args } });
  for await (const line of createInterface({ input: helper.stdout })) {
    const { id, result } = JSON.parse(line);
    if (id !== 2) continue;
    helper.stdin.end(); // The helper ends with it, once it has saved what it was still reading.
    return result;
  }
}

const [name, ...words] = process.argv.slice(2);
if (!Object.hasOwn(ARGUMENTS, name ?? "") || !existsSync(HELPER)) {
  console.error(USAGE);
  process.exitCode = 1;
} else {
  const result = await ask(name, ARGUMENTS[name](words));
  if (result && !result.isError) {
    console.log(JSON.stringify(result.structuredContent, null, 2));
  } else {
    console.error(result ? result.content[0].text : "The helper ended without an answer.");
    process.exitCode = 1;
  }
}
