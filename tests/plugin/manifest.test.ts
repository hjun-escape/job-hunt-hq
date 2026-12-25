// @vitest-environment node
// The plugin's own files: its two manifests, the skill's instructions and the README's install steps.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = new URL("../../", import.meta.url);
const SCRIPTS = "plugin/skills/company-lookup/scripts/";
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const json = (path: string): any => JSON.parse(read(path));

const marketplace = () => json(".claude-plugin/marketplace.json");
const plugin = () => json("plugin/.claude-plugin/plugin.json");

/** SKILL.md, split into its frontmatter and the instructions. */
function skill() {
  const [, frontmatter, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read("plugin/skills/company-lookup/SKILL.md"))!;
  return { frontmatter: parse(frontmatter) as Record<string, string>, body };
}

/** The README section of this heading, up to the next one. */
function section(heading: string) {
  const readme = read("README.md");
  const start = readme.indexOf(`\n## ${heading}\n`);
  expect(start, `README section "${heading}"`).toBeGreaterThan(-1);
  const end = readme.indexOf("\n## ", start + 1);
  return readme.slice(start, end === -1 ? undefined : end);
}

/** The command's own usage text: it is printed before anything is downloaded. */
function usage(): string {
  const script = fileURLToPath(new URL(`${SCRIPTS}lookup.mjs`, ROOT));
  return JSON.parse(spawnSync(process.execPath, [script], { encoding: "utf8" }).stdout).usage;
}

/** The names a script uses, leaving out its comments and any string that is a sentence. */
function namesIn(script: string): Set<string> {
  const code = read(SCRIPTS + script)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/"[^"\n]*"|`[^`\n]*`/g, (text) => (text.includes(" ") ? "" : text));
  return new Set(code.match(/[A-Za-z_]\w*/g));
}
const knownNames = () => new Set([...namesIn("lookup.mjs"), ...namesIn("lib.mjs")]);

/** The words in backticks that can only be JSON names, such as `tooFew` or `trends.<program>.full`. */
const fieldsIn = (markdown: string) =>
  [...markdown.replace(/^```[\s\S]*?^```$/gm, "").matchAll(/`([^`\n]+)`/g)]
    .map((match) => match[1])
    .filter((text) => /^[A-Za-z]\w*(\.(\w+|<\w+>))*$/.test(text))
    .flatMap((path) => path.split(".").filter((part) => !part.startsWith("<")));

describe("manifests", () => {
  it("name the marketplace and the plugin, and point to its folder", () => {
    expect(marketplace()).toMatchObject({
      name: "job-hunt-hq",
      owner: { name: "hjun-escape" },
      plugins: [{ name: "job-hunt-hq", source: "./plugin" }],
    });
    expect(plugin().name).toBe("job-hunt-hq");
  });

  it("give the version, licence and links, and only an account name as author", () => {
    const repository = "https://github.com/hjun-escape/job-hunt-hq";
    expect(plugin()).toMatchObject({ version: "0.1.0", license: json("package.json").license, repository });
    expect(plugin().homepage).toContain("hjun-escape");
    expect(plugin().description).toBeTruthy();
    expect(plugin().author).toEqual({ name: "hjun-escape" });
  });
});

describe("SKILL.md", () => {
  it("has a name, a description of what it answers, and no permission settings", () => {
    const { frontmatter } = skill();
    expect(Object.keys(frontmatter).sort()).toEqual(["description", "name"]);
    expect(frontmatter.name).toBe("company-lookup");
    for (const word of [/sponsor/i, /H-1B/, /LMIA/, /green card/i]) expect(frontmatter.description).toMatch(word);
    // The limit of the Agent Skills format.
    expect(frontmatter.description.length).toBeLessThanOrEqual(1024);
  });

  it("runs the script from the plugin's folder", () => {
    expect(skill().body).toContain('node "${CLAUDE_PLUGIN_ROOT}/skills/company-lookup/scripts/lookup.mjs"');
  });

  it("asks for a line with the first command and the whole answer after the last", () => {
    const { body } = skill();
    const run = body.slice(body.indexOf("\n## Run the script\n"));
    expect(run.slice(0, run.indexOf("```"))).toContain(
      "\n\nIn the same message as the first command, tell the user in one short sentence what you are looking up. " +
        "After the last command, write the whole answer: a message that only says you are writing it ends the turn " +
        "without one.\n\n",
    );
  });

  it("shows the commands and options that lookup.mjs has, and no others", () => {
    const { body } = skill();
    const real = [...usage().matchAll(/^lookup\.mjs (\w+)/gm)].map((match) => match[1]);
    const inTable = [...body.matchAll(/^\| `(\w+) [^|]*\|/gm)].map((match) => match[1]);
    expect(inTable.sort()).toEqual([...real].sort());
    for (const [, command] of body.matchAll(/lookup\.mjs"? (\w+)/g)) expect(real).toContain(command);
    for (const [option] of body.matchAll(/(?<=[\s[`])--\w[\w-]*/g)) expect(usage()).toContain(option);
  });

  it("names only JSON fields that the scripts have", () => {
    const known = knownNames();
    expect(known.has("moreEmployers")).toBe(true);
    expect(known.has("moreEmployees")).toBe(false);
    const fields = fieldsIn(skill().body);
    expect(fields).toContain("atLeastFilings");
    expect(fields.filter((name) => !known.has(name))).toEqual([]);
  });

  it("explains the fields that are easy to misread", () => {
    const fields = fieldsIn(skill().body);
    for (const name of [
      "headline", "filings", "positions", "positionsOnFilings", "atLeastFilings", "atLeastPositions",
      "leftoverOnly", "noRegionGiven", "partlyOutside", "tooFew", "noBlock", "partial", "through",
      "throughFiscalMonth", "throughQuarter", "trends", "capped", "moreEmployers", "stale", "savedAt", "builtAt",
    ]) {
      expect(fields).toContain(name);
    }
  });

  it("says that a profiled company's figures combine the names it filed under, and what other names are", () => {
    const { body } = skill();
    expect(body).toMatch(/^\| `legalNames` \|.*profiled company.*figures combine them/m);
    expect(body).toMatch(/^\| `namesOnFilings` \|.*trade names.*typing errors/m);
  });

  it("explains what the output leaves out", () => {
    const fields = fieldsIn(skill().body);
    for (const name of ["moreMatches", "moreMetroAreas", "moreRows", "topRoles", "topPlaces", "within", "to", "payNote"]) {
      expect(fields).toContain(name);
    }
  });

  it("keeps ranked lists whole, heads partial ones, and has a rule for green cards", () => {
    const { body } = skill();
    const lists = body.slice(body.indexOf("Ranked lists from `who`"), body.indexOf("## Write the answer"));
    expect(fieldsIn(lists)).toEqual(expect.arrayContaining(["employers", "moreEmployers", "heading", "perm"]));
    expect(lists).toMatch(/Keep the order and skip no one/);
    expect(lists).toMatch(/no green card ranking.*first five.*only those five.*Do not write scripts/);
  });

  it("says what positions on filings are, and why names go in quotes", () => {
    const { body } = skill();
    expect(body).toMatch(/^\| `positionsOnFilings` \| Positions written on the US filings, often many times the number of filings\./m);
    expect(body).toMatch(/without the quotes the shell could run it/);
  });

  it("asks for company names in English too, because find knows few others", () => {
    expect(skill().body).toMatch(/Write company names, roles and places in English/);
  });

  it("says which list's first five employers to check for green cards", () => {
    expect(skill().body).toMatch(/first five employers of the metro list asked about \(for a state or country, of the first list with `within`\)/);
  });

  it("treats an id that was not found as not checked, never as no match", () => {
    const row = skill().body.match(/^\| `not-found`.*$/m)![0];
    expect(row).toMatch(/`missing`/);
    expect(row).toMatch(/could not be checked/);
    expect(row).toMatch(/never.*no match/i);
    expect(row).not.toMatch(/Treat it as no match/);
  });

  it("says what to do for every error the script can print", () => {
    const { body } = skill();
    const script = read(`${SCRIPTS}lookup.mjs`);
    const codes = new Set([...script.matchAll(/new Failure\(\d, "([\w-]+)"/g)].map((match) => match[1]));
    expect(codes.size).toBeGreaterThan(5);
    for (const code of [...codes, "unexpected"]) expect(body).toContain(`\`${code}\``);
  });

  it("holds nothing that Claude Code would replace or run when it loads the skill", () => {
    const { body } = skill();
    // "$1" and "$ARGUMENTS" are filled in with arguments, and an exclamation mark before a code span runs it.
    expect(body).not.toMatch(/\$(\d|ARGUMENTS)|!`|```!/);
  });
});

describe("README", () => {
  it("has the section before the features", () => {
    const readme = read("README.md");
    expect(readme.indexOf("\n## Use it from Claude Code\n")).toBeGreaterThan(-1);
    expect(readme.indexOf("\n## Use it from Claude Code\n")).toBeLessThan(readme.indexOf("\n## Features\n"));
  });

  it("gives install lines that match the manifests", () => {
    const repository = new URL(plugin().repository).pathname.slice(1);
    const lines = section("Use it from Claude Code").match(/^ *\/plugin .*$/gm)!.map((line) => line.trim());
    expect(lines).toEqual([
      `/plugin marketplace add ${repository}`,
      `/plugin install ${plugin().name}@${marketplace().name}`,
    ]);
    expect(marketplace().plugins[0].name).toBe(plugin().name);
  });

  it("says what is needed and what is sent", () => {
    const text = section("Use it from Claude Code");
    expect(text).toContain("Node 18 or later");
    expect(text).toContain("hjun-escape.github.io");
    // Every lookup reads meta.json first.
    expect(text).toContain("`meta.json`");
    expect(text).toMatch(/data (was )?built \d{4}-\d{2}-\d{2}/i);
    // data.mjs reuses a copy for a day and never deletes one.
    expect(text).toMatch(/temporary folder and reused for a day/);
    expect(text).toMatch(/does not delete/);
  });

  it("does not say that Connecticut has no metro areas", () => {
    const line = section("Data").split("\n").find((text) => text.startsWith("- Connecticut"));
    // The county reference file lists Connecticut by planning region, and the ZIP file has no Connecticut rows.
    expect(read("data/reference/us-counties-cbsa.csv")).toMatch(/^CT,Capitol Planning Region,25540,/m);
    expect(read("data/reference/us-zip-cbsa.csv")).not.toMatch(/^06(?!390)\d{3},/m);
    expect(line).toMatch(/planning region/);
    expect(line).not.toMatch(/state level only/);
  });

  it("keeps US and Canadian caveats apart in both examples, and says what the pay figure is", () => {
    for (const text of [section("Use it from Claude Code"), skill().body]) {
      const example = text.match(/^>.*$/gm)!.join("\n");
      expect(example).toMatch(/Median offered pay, .*lower end of a range/);
      expect(example).toMatch(/The US figures are past filings, renewals included/);
      expect(example).toMatch(/A positive LMIA is not a work permit/);
    }
  });
});

it("tells contributors that a plugin change needs a new version", () => {
  expect(read("CONTRIBUTING.md")).toMatch(/only when `version` in `plugin\/\.claude-plugin\/plugin\.json` changes/);
});

it("holds no email address, home path or em dash in the public files", () => {
  const files = {
    marketplace: read(".claude-plugin/marketplace.json"),
    plugin: read("plugin/.claude-plugin/plugin.json"),
    skill: read("plugin/skills/company-lookup/SKILL.md"),
    readme: section("Use it from Claude Code"),
  };
  for (const [name, text] of Object.entries(files)) {
    expect(text, name).not.toMatch(/[\w.+-]+@[\w-]+\.\w+|\/Users\/|\/home\/|\u2014/);
  }
});
