// @vitest-environment node
// The helper as people get it: packed into one file, and started as a program of its own.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import JSZip from "jszip";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { MOST_BOARDS, MOST_LINKS, TOOLS } from "../../helper/tools.mjs";
import { HOSTS } from "../../helper/web.mjs";
import { buildHelper } from "../../scripts/build-helper.mjs";

/** The program can only be started with the real paths of its folders: temporary ones are links on a Mac. */
const pathOf = (path: string) => realpathSync(fileURLToPath(new URL(path, import.meta.url)));
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const FAKE_WEB = pathToFileURL(pathOf("fake-web.mjs")).href;
const manifest = JSON.parse(read("helper/manifest.json"));
const readme = read("helper/README.md");
const newest = JSON.parse(read("site-static/helper.json"));

/** What a program with the made-up web says when it is ended because it has run for too long. */
const TOO_LONG = "This program of a test has run for too long.\n";

const LINK = {
  greenhouse: "https://job-boards.greenhouse.io/cloverlegal/jobs/4012345",
  ashby: "https://jobs.ashbyhq.com/sablemedia/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  lever: "https://jobs.lever.co/OakLine/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  lever2: "https://jobs.lever.co/OakLine/1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e",
};
const ONE_OF_EACH = [
  { site: "greenhouse", board: "cloverlegal" },
  { site: "ashby", board: "sablemedia" },
  { site: "lever", board: "OakLine" },
];

let root: string;
let built: Awaited<ReturnType<typeof buildHelper>>;
const started: ChildProcess[] = [];
/** Programs that start one of their own. Each leads a process group with both in it, and stays here until both have ended. */
const groups = new Set<ChildProcess>();
beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "jhh-built-test-")));
  built = await buildHelper(join(root, "dist"));
});
afterEach(() => {
  for (const child of started.splice(0)) child.kill();
  // What a test has waited for in vain would run for ever.
  for (const { pid } of groups) {
    try {
      process.kill(-pid!);
    } catch {
      // The last program of the group has just ended by itself.
    }
  }
  groups.clear();
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Everything below a folder but the folders, by its path from there. */
const listFiles = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));

/**
 * An empty home and an empty temporary folder. Copies are filed under the real address, so in the real folder a made-up
 * answer would be believed for a day.
 */
function emptyPlace() {
  const place = mkdtempSync(join(root, "place-"));
  const [home, tmp, logs] = ["home", "tmp", "logs"].map((name) => join(place, name));
  for (const dir of [home, tmp, logs]) mkdirSync(dir);
  const logFile = join(logs, "web.txt");
  return {
    home,
    tmp,
    logs,
    /** Every request, in order: its address, and the name that the helper gave to the site. */
    log: (): { url: string; userAgent: string | null }[] =>
      existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [],
    env: { HOME: home, TMPDIR: tmp, FAKE_WEB_LOG: logFile },
  };
}

/** The built helper as a program of its own, which can read and write only where it should. */
function start(env: Record<string, string> = {}) {
  const { home, tmp, logs, log, env: ownEnv } = emptyPlace();
  const readable = [built.folder, pathOf("."), pathOf("../plugin/samples"), logs, tmp];
  const child = spawn(
    process.execPath,
    [
      "--permission",
      // For the time limit of fake-web.mjs. Node warns of it.
      "--allow-worker",
      "--disable-warning=SecurityWarning",
      ...readable.map((dir) => `--allow-fs-read=${dir}`),
      ...[logs, tmp, home].map((dir) => `--allow-fs-write=${dir}`),
      `--import=${FAKE_WEB}`,
      join(built.folder, "server.mjs"),
    ],
    { env: { ...ownEnv, ...env } },
  );
  started.push(child);

  const waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
  let lastId = 0;
  let begun = "";
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk));
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    const lines = (begun + chunk).split("\n");
    begun = lines.pop()!;
    for (const line of lines) {
      const { id, result } = JSON.parse(line);
      waiting.get(id)?.resolve(result);
      waiting.delete(id);
    }
  });
  const ended = new Promise<number | string | null>((resolve) => child.on("close", (code, signal) => resolve(code ?? signal)));
  ended.then((code) => {
    for (const { reject } of waiting.values()) reject(new Error(`The helper has ended with ${code}. ${stderr}`));
  });

  const write = (line: string) => child.stdin.write(`${line}\n`);
  const say = (message: object) => write(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const request = (method: string, params: object) => {
    say({ id: ++lastId, method, params });
    return lastId;
  };
  const answerTo = (id: number) => new Promise<any>((resolve, reject) => waiting.set(id, { resolve, reject }));
  const begin = (name: string, args = {}) => request("tools/call", { name, arguments: args });
  return {
    home,
    tmp,
    log,
    stderr: () => stderr,
    /** Sends a line as it is. */
    write,
    async initialize() {
      const greeting = await answerTo(request("initialize", { protocolVersion: "2025-11-25" }));
      say({ method: "notifications/initialized" });
      return greeting;
    },
    call: async (name: string, args = {}) => (await answerTo(begin(name, args))).structuredContent,
    /** Starts a call whose answer nobody waits for, and gives its id. */
    begin,
    cancel: (requestId: number) => say({ method: "notifications/cancelled", params: { requestId } }),
    /** Closes its input and gives the code that it ends with, or the signal. */
    end: () => (child.stdin.end(), ended),
    /** The same when nobody closes its input. */
    ended,
  };
}

describe("the file to install", () => {
  it("is one file with everything at the top, the same bytes each time", async () => {
    const two = join(root, "two");
    mkdirSync(join(two, "helper"), { recursive: true });
    writeFileSync(join(two, "helper", "old.mjs"), "left by an older version");
    const [a, b] = [built, await buildHelper(two)];
    expect(readFileSync(a.file).equals(readFileSync(b.file))).toBe(true);
    expect(a.version).toBe(manifest.version);
    expect(basename(a.file)).toBe(`job-hunt-hq-helper-${manifest.version}.mcpb`);
    const { files } = await JSZip.loadAsync(readFileSync(a.file));
    expect(Object.keys(files)).toEqual([
      "LICENSE", "README.md", "boards.mjs", "company.mjs", "company/data.mjs", "company/lib.mjs", "company/lookup.mjs",
      "jobs.mjs", "manifest.json", "protocol.mjs", "read.mjs", "server.mjs", "tools.mjs", "visible.mjs", "web.mjs",
    ]);
    // The tests below start what lies in the folder. People get the file.
    expect(listFiles(b.folder).sort()).toEqual(Object.keys(files).sort());
    for (const [name, packed] of Object.entries(files)) {
      expect((await packed.async("nodebuffer")).equals(readFileSync(join(a.folder, name))), name).toBe(true);
      // Two builds in the same second would be equal with the time of the build too.
      expect(packed.date, name).toEqual(new Date(Date.UTC(1980, 0, 1)));
      expect(Number(packed.unixPermissions) & 0o777, name).toBe(0o644);
    }
  });

  /** The parts of the repository that the file is made from, in a folder of their own: a build writes beside them. */
  function copyOfTheSources() {
    const copy = mkdtempSync(join(root, "sources-"));
    for (const path of ["package.json", "LICENSE", "scripts/build-helper.mjs", "helper", "plugin/skills/company-lookup/scripts"]) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      cpSync(pathOf(`../../${path}`), join(copy, path), { recursive: true });
    }
    symlinkSync(pathOf("../../node_modules"), join(copy, "node_modules"));
    return copy;
  }

  it("is built by npm run helper:build, with the README, the license and the manifest of the repository", async () => {
    const copy = copyOfTheSources();
    const { home, env } = emptyPlace();
    const { status, stdout, stderr } = spawnSync("npm", ["run", "helper:build"], {
      cwd: copy,
      env: { ...env, PATH: process.env.PATH, npm_config_cache: join(home, "npm"), npm_config_offline: "true", npm_config_update_notifier: "false" },
      encoding: "utf8",
      timeout: 60_000,
    });
    const name = `job-hunt-hq-helper-${manifest.version}.mcpb`;
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
    expect(stdout.trim().split("\n").at(-1)).toBe(`Built dist/${name}`);
    const file = readFileSync(join(copy, "dist", name));
    const { files } = await JSZip.loadAsync(file);
    for (const [packed, source] of [["README.md", "helper/README.md"], ["LICENSE", "LICENSE"], ["manifest.json", "helper/manifest.json"]]) {
      expect(await files[packed].async("string"), packed).toBe(read(source));
    }
    // What anyone can check: the same sources give the same bytes, also on another way to build them.
    expect(file.equals(readFileSync(built.file))).toBe(true);
  }, 90_000);

  it("is not built when its version is not three numbers, and nothing is written or taken away", () => {
    const copy = copyOfTheSources();
    mkdirSync(join(copy, "dist/helper"), { recursive: true });
    writeFileSync(join(copy, "dist/helper/server.mjs"), "the build before");
    for (const version of ["1.0", "v1.0.0", "1.0.0-beta", "1.0.0\n", "../1.0.0", "", 1, ["1.0.0"], undefined]) {
      writeFileSync(join(copy, "helper/manifest.json"), JSON.stringify({ ...manifest, version }));
      const { status, stdout, stderr } = spawnSync(process.execPath, ["scripts/build-helper.mjs"], { cwd: copy, encoding: "utf8", timeout: 20_000 });
      expect({ version, status, stdout }).toEqual({ version, status: 1, stdout: "" });
      expect(stderr).toContain("three numbers");
      expect(listFiles(join(copy, "dist"))).toEqual(["helper/server.mjs"]);
      expect(read(relative(pathOf("../.."), join(copy, "dist/helper/server.mjs")))).toBe("the build before");
    }
  }, 90_000);

  it("keeps the names the tracker will call", () => {
    expect(manifest).toMatchObject({
      manifest_version: "0.3",
      name: "job-hunt-hq-helper",
      display_name: "Job Hunt HQ Helper",
      author: { name: "hjun-escape" },
      compatibility: { platforms: ["darwin"], runtimes: { node: ">=20.3.0" } },
      server: {
        type: "node",
        entry_point: "server.mjs",
        mcp_config: { command: "node", args: ["${__dirname}/server.mjs"] },
      },
    });
    // Each switch says what it turns off, in the words that the README gives for it.
    expect(manifest.user_config).toEqual(Object.fromEntries(
      [["greenhouse", "Greenhouse"], ["ashby", "Ashby"], ["lever", "Lever"]].map(([site, name]) => [site, {
        type: "boolean",
        title: `Read posts on ${name}`,
        description: `Turn this off and the helper asks ${name} nothing.`,
        required: false,
        default: true,
      }]),
    ));
    expect(manifest.server.mcp_config.env).toEqual({
      JHH_GREENHOUSE: "${user_config.greenhouse}", JHH_ASHBY: "${user_config.ashby}", JHH_LEVER: "${user_config.lever}",
    });
    expect(manifest.display_name.replace(/[^a-zA-Z0-9_-]/g, "_")).toBe("Job_Hunt_HQ_Helper");
    expect(manifest.tools).toEqual(TOOLS.map(({ name, description }) => ({ name, description })));
  });

  it("has a manifest that the app takes", () => {
    // The parts that we use of the form 0.3 in the Claude app. With one field that it does not know, it takes no file.
    const text = z.string().min(1);
    const form = z.strictObject({
      manifest_version: z.literal("0.3"),
      name: text,
      display_name: text,
      version: z.string().regex(/^\d+\.\d+\.\d+$/),
      description: text,
      long_description: text,
      author: z.strictObject({ name: text }),
      documentation: z.url(),
      support: z.url(),
      server: z.strictObject({
        type: z.literal("node"),
        entry_point: text,
        mcp_config: z.strictObject({ command: text, args: z.array(text), env: z.record(z.string(), text) }),
      }),
      tools: z.array(z.strictObject({ name: text, description: text })),
      license: z.literal("MIT"),
      privacy_policies: z.array(z.url()).length(1),
      compatibility: z.strictObject({
        platforms: z.array(z.enum(["darwin", "win32", "linux"])),
        runtimes: z.strictObject({ node: text }),
      }),
      user_config: z.record(
        z.string(),
        z.strictObject({ type: z.literal("boolean"), title: text, description: text, required: z.boolean(), default: z.boolean() }),
      ),
    });
    expect(form.parse(manifest)).toEqual(manifest);
    const page = "https://github.com/hjun-escape/job-hunt-hq/blob/master/helper/README.md";
    expect([manifest.documentation, ...manifest.privacy_policies]).toEqual([page, page]);
    expect(manifest.support).toBe("https://github.com/hjun-escape/job-hunt-hq/issues");
  });

  it("does not announce a version that is not built yet", () => {
    expect(newest.version.localeCompare(manifest.version, "en", { numeric: true })).toBeLessThanOrEqual(0);
  });
});

describe("the built helper", { timeout: 20_000 }, () => {
  it("answers like the real thing, asks only its four hosts and writes only its copies", async () => {
    const before = Date.now();
    const { home, tmp, log, ...helper } = start();
    expect(await helper.initialize()).toMatchObject({ serverInfo: { name: "job-hunt-hq-helper", version: manifest.version } });
    expect(await helper.call("status")).toEqual({
      outcome: "ok",
      version: manifest.version,
      tools: TOOLS.map(({ name }) => name),
      boards: { ashby: true, greenhouse: true, lever: true },
    });
    expect(log()).toEqual([]);
    expect(readdirSync(tmp)).toEqual([]); // Nothing happens before the first lookup, not even a folder.

    const lines: string[] = [];
    for (const link of [LINK.greenhouse, LINK.ashby, LINK.lever]) {
      const answer = await helper.call("posting", { link });
      expect(answer).toMatchObject({ outcome: "open", post: { title: expect.any(String) } });
      const text = answer.post.text.split("\n").filter((line: string) => line.length > 8);
      expect(text).not.toEqual([]);
      lines.push(...text);
    }
    const checked = await helper.call("still_open", { links: Object.values(LINK) });
    expect(checked).toMatchObject({
      outcome: "checked",
      jobs: Object.values(LINK).map(() => ({ outcome: "open" })),
    });
    expect(await helper.call("board_jobs", { boards: ONE_OF_EACH })).toMatchObject({
      outcome: "checked",
      boards: [{ outcome: "listed" }, { outcome: "listed" }, { outcome: "listed" }],
    });
    expect(await helper.call("company", { name: "databricks" })).toMatchObject({ outcome: "found" });
    const found = await helper.call("company", { id: "databricks.com" });
    expect(found).toMatchObject({ outcome: "found" });
    expect(await helper.call("company", { id: "us-6c9c431df6" })).toMatchObject({ outcome: "found" });
    const status = await helper.call("status");
    expect(status).toMatchObject({ newest: { version: "0.2.0" } });
    for (const time of [checked.checkedAt, status.newest.readAt]) {
      expect(Date.parse(time), time).toBeGreaterThanOrEqual(before);
      expect(Date.parse(time), time).toBeLessThanOrEqual(Date.now());
    }

    expect(new Set(log().map(({ url }) => new URL(url).host))).toEqual(new Set(HOSTS));
    expect(new Set(log().map(({ userAgent }) => userAgent))).toEqual(new Set([`job-hunt-hq-helper/${manifest.version}`]));
    expect(listFiles(home)).toEqual([]);
    // Copies of the public data in one folder, and nothing else anywhere.
    const copies = listFiles(tmp);
    const [folder] = copies.map((file) => file.split("/").slice(0, 2).join("/"));
    expect(folder).toMatch(/^job-hunt-hq-[^/]+\/[0-9a-f]{12}$/);
    const index = [..."0ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `index/${letter}.json`);
    expect(copies.sort()).toEqual(
      ["companies/databricks.com.json", "employers/us/6c9.json", "helper.json", ...index, "meta.json"].map((path) => `${folder}/${path}`),
    );
    const boards = ONE_OF_EACH.map(({ board }) => board);
    const secrets = [...Object.values(LINK), ...Object.values(LINK).map((link) => link.split("/").at(-1)!), ...boards, ...lines];
    for (const file of copies) {
      const content = readFileSync(join(tmp, file), "utf8");
      expect(secrets.filter((secret) => content.includes(secret)), file).toEqual([]);
    }
    expect(helper.stderr()).toBe("");
  });

  it("gives the door the clock that only runs forward", async () => {
    const helper = start({ FAKE_WEB: "clock-set-back" });
    const before = performance.now();
    expect(await helper.call("still_open", { links: [LINK.lever, LINK.lever2] })).toMatchObject({
      jobs: [{ outcome: "open" }, { outcome: "open" }],
    });
    expect(performance.now() - before).toBeLessThan(10_000);
  });

  it("obeys the three switches", async () => {
    const helper = start({ JHH_LEVER: "false" });
    expect(await helper.call("status")).toMatchObject({ boards: { ashby: true, greenhouse: true, lever: false } });
    expect(await helper.call("posting", { link: LINK.lever })).toMatchObject({ why: "switched-off" });
    expect(helper.log().filter(({ url }) => !url.endsWith("/helper.json"))).toEqual([]);
  });

  it("turns a board off for the word false alone", async () => {
    const off = start({ JHH_GREENHOUSE: "false", JHH_ASHBY: "false", JHH_LEVER: "true" });
    expect(await off.call("status")).toMatchObject({ boards: { ashby: false, greenhouse: false, lever: true } });
    const odd = start({ JHH_GREENHOUSE: "", JHH_ASHBY: "${user_config.ashby}", JHH_LEVER: "0" });
    expect(await odd.call("status")).toMatchObject({ boards: { ashby: true, greenhouse: true, lever: true } });
  });

  it("leaves no rejection uncaught when requests fail or are cancelled, and ends with its input", async () => {
    const helper = start({ FAKE_WEB: "refuse" });
    expect(await helper.call("still_open", { links: Object.values(LINK) })).toMatchObject({ outcome: "checked" });
    expect(await helper.call("company", { name: "databricks" })).toMatchObject({ outcome: "could-not-check" });
    helper.cancel(helper.begin("posting", { link: LINK.lever }));
    expect(await helper.call("status")).toMatchObject({ outcome: "ok" });
    expect(await helper.end()).toBe(0); // Node ends with 1 after an uncaught one.
    expect(helper.stderr()).toBe("");
  });

  it("notes its own fault on standard error, without the link", async () => {
    const helper = start({ FAKE_WEB: "fault" });
    expect(await helper.call("posting", { link: LINK.greenhouse })).toEqual({ outcome: "failed" });
    expect(await helper.end()).toBe(0);
    expect(helper.stderr()).toMatch(/^posting failed: Error at [\w-]+\.mjs:\d+\n$/);
  });

  it("goes on after a line that is no message", async () => {
    const helper = start();
    const underWay = helper.call("posting", { link: LINK.lever });
    helper.write("no message");
    expect(await Promise.all([underWay, helper.call("status")])).toMatchObject([{ outcome: "open" }, { outcome: "ok" }]);
    expect(await helper.end()).toBe(0);
    expect(helper.stderr()).toBe("A line was no message.\n");
  });

  it("ends by itself after a while in a test, also when nobody closes its input", async () => {
    const helper = start({ FAKE_WEB_LIFE_MS: "1000" });
    expect(await helper.ended).toBe("SIGKILL");
    expect(helper.stderr()).toBe(TOO_LONG);
  });

  it("can be asked one thing from a terminal", async () => {
    const ask = (...words: string[]) =>
      new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        const env = { ...emptyPlace().env, NODE_OPTIONS: `--import=${FAKE_WEB}` };
        const child = spawn(process.execPath, [pathOf("../../scripts/try-helper.mjs"), ...words], { cwd: root, env, detached: true });
        groups.add(child);
        let [stdout, stderr] = ["", ""];
        child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
        child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
        // Not before the helper has ended too, because it writes to the same standard error.
        child.on("close", (code) => {
          groups.delete(child);
          resolve({ code, stdout, stderr });
        });
      });
    const answers: Awaited<ReturnType<typeof ask>>[] = [];
    // One after the other: each starts two programs.
    for (const words of [
      ["posting", LINK.ashby],
      ["still_open", LINK.greenhouse, LINK.ashby],
      ["company", "databricks"],
      ["company", "--id", "databricks.com"],
      ["board_jobs", "lever/OakLine", "ashby/sablemedia"],
      ["status"],
    ]) answers.push(await ask(...words));
    expect(answers.map(({ code, stderr }) => ({ code, stderr }))).toEqual(answers.map(() => ({ code: 0, stderr: "" })));
    expect(answers.map(({ stdout }) => JSON.parse(stdout))).toMatchObject([
      { outcome: "open", post: { title: "Product Manager" } },
      { outcome: "checked", jobs: [{ outcome: "open" }, { outcome: "open" }] },
      { outcome: "found", candidates: [{ id: "databricks.com" }] },
      { outcome: "found", company: { id: "databricks.com" } },
      { outcome: "checked", boards: [{ count: 2 }, { count: 1 }] },
      { outcome: "ok" },
    ]);
    expect(await ask("posting")).toMatchObject({ code: 1, stdout: "", stderr: expect.stringContaining("posting takes one link") });
    expect(await ask("start_fill")).toMatchObject({ code: 1, stdout: "", stderr: expect.stringContaining("npm run helper:try") });
  }, 90_000);
});

describe("a program with the made-up web", () => {
  const run = (program: string, env: Record<string, string> = {}) => {
    const args = [`--import=${FAKE_WEB}`, "--input-type=module", "--eval", program];
    return spawnSync(process.execPath, args, { env: { ...emptyPlace().env, ...env }, encoding: "utf8", timeout: 20_000 });
  };

  it("is ended too when its thread is blocked, as in a loop without an end", () => {
    const blocked = `
      import { writeSync } from "node:fs";
      writeSync(1, String(Date.now()));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000);
    `;
    const { signal, stdout, stderr } = run(blocked, { FAKE_WEB_LIFE_MS: "1000" });
    const passed = Date.now() - Number(stdout);
    expect({ signal, stderr }).toEqual({ signal: "SIGKILL", stderr: TOO_LONG });
    expect(passed).toBeLessThan(3_000);
  }, 30_000);

  it("ends by itself when it has nothing left to do, long before its time is up", () => {
    const { status, signal, stdout, stderr } = run(`console.log("done");`);
    expect({ status, signal, stdout, stderr }).toEqual({ status: 0, signal: null, stdout: "done\n", stderr: "" });
  }, 30_000);
});

describe("the files of the helper", () => {
  const files = readdirSync(pathOf("../../helper")).filter((name) => name.endsWith(".mjs"));
  /** Without its comments. */
  const code = (name: string) => read(`helper/${name}`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");

  it("use nothing they should not", () => {
    const imports = /^(?:import|export)\s(?:[^;"]*\sfrom\s)?"([^"]+)";$/gm;
    const loaded = files.flatMap((name) => [...code(name).matchAll(imports)].map((match) => match[1]));
    const others = loaded.filter((name) => !name.startsWith("./"));
    expect(new Set(others)).toEqual(new Set(["node:fs", "node:string_decoder", "node:timers/promises"]));
    for (const name of files) {
      expect(code(name), name).not.toMatch(/\bglobalThis\b|\bimport\(|\brequire\b/);
      if (name !== "server.mjs") expect(code(name), name).not.toMatch(/\bprocess\b|"node:fs"/);
      expect(read(`helper/${name}`).startsWith("// @ts-check\n"), name).toBe(true);
    }
  });

  it("name in the README every host and every tool, how fast it asks, and how to remove it", () => {
    for (const word of [...HOSTS, ...TOOLS.map((tool) => tool.name)]) expect(readme).toContain(word);
    for (const { title } of Object.values<{ title: string }>(manifest.user_config)) expect(readme).toContain(title);
    expect(readme).toContain("rm -r /tmp/job-hunt-hq-$(id -u)");
    for (const text of [readme, manifest.long_description]) {
      expect(text).toContain("starts at most one request a second at each job board");
      expect(text).not.toMatch(/\u2014|\/Users\//);
    }
  });

  it("say in the README what a person has to know, with the numbers of the code", () => {
    const lists = [`up to ${MOST_LINKS} job links`, `up to ${MOST_BOARDS} company job boards`];
    const facts = [
      "It runs with the same access to your computer as you have. Claude does not fence it in.",
      // Only what was seen in the app, on 2026-12-27.
      "We have used every lookup from a private page that was open beside a Code session, and from the same page after it was moved away from the session. We have not tried a page that was opened without a session.",
      "A page that may use it can use every lookup without another question. Such a page can also find out whether you looked up an employer, and sometimes when. So say yes only to a page you trust.",
      "**`not-listed`**: the job is not on the company's public list. It is probably closed. But an Ashby job that is shared only by its link can read so while it is still open.",
      "With the first lookup the helper makes a folder for copies of our public data: `/tmp/job-hunt-hq-` and your user number.",
      "The helper saves nothing else: no links, no posts and nothing from your tracker.",
      // Every lookup reads that file, also one that only asks a job board.
      "Every lookup, also one about a job post only, reads the small file with the number of the newest version there, unless its copy is less than a day old.",
    ];
    for (const fact of [...lists, ...facts]) expect(readme).toContain(fact);
    // Before anyone installs it, the app shows only the text of the manifest.
    for (const fact of [facts[0], facts[2]]) expect(manifest.long_description).toContain(fact);
    // The app asked in one test and not in the other, so neither text promises a question or rules one out.
    for (const text of [readme, manifest.long_description]) expect(text).toContain("The Claude app may ask you when a page first uses the helper, but do not count on it.");
    const said = (name: string) => TOOLS.find((tool) => tool.name === name)!.description;
    expect(said("still_open")).toContain(`up to ${MOST_LINKS} job links`);
    expect(said("board_jobs")).toContain(`up to ${MOST_BOARDS} public job boards`);
  });

  it("say in the README how to build the file and compare it, with the names that it really has", () => {
    const [, commands] = /^### Check the file\n[^#]*?\n\n((?: {4}.+\n)+)/m.exec(readme)!;
    const { scripts } = JSON.parse(read("package.json"));
    const file = basename(built.file);
    expect(commands.replaceAll("<version>", built.version).trimEnd().split("\n").map((line) => line.trim())).toEqual([
      `git clone --branch helper-v${built.version} https://github.com/hjun-escape/job-hunt-hq.git`,
      "cd job-hunt-hq",
      "npm ci",
      `npm run ${Object.keys(scripts).find((name) => scripts[name] === "node scripts/build-helper.mjs")}`,
      `shasum -a 256 dist/${file} ~/Downloads/${file}`,
    ]);
    // The name of the tag is a rule for those who release it.
    expect(read("CONTRIBUTING.md")).toContain("The release is tagged `helper-v<version>`");
    expect(readme).toMatch(/^1\. Download the file .* To check the file before you open it, see \[Check the file\]\(#check-the-file\)\.$/m);
  });

  it("link from the README only to whole addresses and to its own headings, because it is packed without the pages beside it", () => {
    const links = [...readme.matchAll(/\]\(([^)]*)\)/g)].map((match) => match[1]);
    expect(links.length).toBeGreaterThan(2);
    const headings = [...readme.matchAll(/^#+ (.+)$/gm)].map((match) => `#${match[1].toLowerCase().replaceAll(" ", "-")}`);
    for (const link of links) {
      if (link.startsWith("#")) expect(headings).toContain(link);
      else expect(link).toMatch(/^https:\/\/github\.com\/hjun-escape\/job-hunt-hq\b/);
    }
    expect(read("CONTRIBUTING.md")).toContain("\n## Changing the helper\n");
  });
});
