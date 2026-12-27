// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createTools, TOOLS } from "../../helper/tools.mjs";

const LINK = "https://jobs.lever.co/OakLine/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const ON = { ashby: true, greenhouse: true, lever: true };
const BOARD = { site: "ashby", board: "sablemedia" };
const CHECKED_AT = "2026-12-25T12:00:00.000Z";
const NEWEST = { version: "0.2.0", readAt: CHECKED_AT };

const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `${i}`, title: "Counsel", places: [], countries: [] }));
const listed = (count: number, more = {}) => ({ ...BOARD, outcome: "listed", complete: true, count, jobs: rows(count), ...more });
const unlisted = { ...BOARD, outcome: "could-not-check", why: "no-answer" };
/** As many boards as a test needs, for what `boardJobs` gives. */
const boardsNamed = (count: number) => Array(count).fill(BOARD);
const ONE_OF_EACH = [BOARD, { site: "greenhouse", board: "oakline" }, { site: "lever", board: "OakLine" }];

/** What each part was asked, the signal left out. */
let asked: unknown[][];
let signals: unknown[];
/** How often the newest version was looked for. */
let refreshed: number;
let logged: string[];
beforeEach(() => {
  asked = [];
  signals = [];
  refreshed = 0;
  logged = [];
});

const ANSWERS = {
  byName: { outcome: "none", note: "This does not mean anything." } as object,
  byId: { outcome: "found", company: { id: "oakline.example" } } as object,
  posting: { outcome: "open", checkedAt: CHECKED_AT, job: "lever/OakLine/1", page: LINK, post: { title: "Counsel" } } as object,
  stillOpen: { checkedAt: CHECKED_AT, jobs: [{ outcome: "open", job: "lever/OakLine/1" }] } as object,
  boardJobs: { checkedAt: CHECKED_AT, boards: [listed(20), listed(11), unlisted] } as object,
  newest: undefined as object | undefined,
};
/** The tools on parts that give these answers. A function is called for its answer. */
function toolsWith(answers: { [part in keyof typeof ANSWERS]?: object | (() => unknown) } = {}, on = ON) {
  const part = (name: keyof typeof ANSWERS) => async (...args: any[]) => {
    const said = args.filter((arg) => !(arg instanceof AbortSignal) && typeof arg !== "function");
    if (name !== "newest") asked.push([name, ...said.filter((arg) => arg !== undefined)]);
    signals.push(args.find((arg) => arg instanceof AbortSignal));
    const answer = answers[name] ?? ANSWERS[name];
    return typeof answer === "function" ? answer() : answer;
  };
  const refreshNewest = () => (refreshed++, new Promise<void>(() => {})); // never over
  const tools = createTools({
    version: "0.1.0",
    company: { byName: part("byName"), byId: part("byId"), newest: part("newest"), refreshNewest } as any,
    jobs: { posting: part("posting"), stillOpen: part("stillOpen"), boardJobs: part("boardJobs") } as any,
    on,
    log: (line) => logged.push(line),
  });
  /** As the app asks: every call has the signal of its caller. */
  return {
    call: (name: unknown, args: unknown, signal = new AbortController().signal) => tools.call(name, args, signal),
  };
}

const LOOKUPS: [string, object][] = [
  ["company", { name: "Oakline" }],
  ["posting", { link: LINK }],
  ["still_open", { links: [LINK] }],
  ["board_jobs", { boards: [BOARD] }],
];

describe("what tools/list gives", () => {
  // Claude and the app build their calls from this. A slip in a field makes a tool impossible to call, and a lost
  // sentence takes a warning away.
  it("is these five tools, word for word", () => {
    const annotations = { readOnlyHint: true, destructiveHint: false };
    expect(TOOLS).toStrictEqual([
      {
        name: "status",
        description:
          "Says which version of the Job Hunt HQ helper is installed, the newest one if a lookup has read it, and which lookups it offers. Contacts no site.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations,
      },
      {
        name: "company",
        description:
          "Looks up an employer in the public Job Hunt HQ data about US and Canadian sponsorship filings. A name gives matching employers. An id from such a match gives the record with its sources. Downloads data files from hjun-escape.github.io. The name itself is not sent.",
        inputSchema: {
          type: "object",
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200, description: "An employer's name. Give this or an id." },
            id: { type: "string", minLength: 1, maxLength: 253, description: "The id from a match. Give this or a name." },
          },
          minProperties: 1,
          maxProperties: 1,
          additionalProperties: false,
        },
        annotations,
      },
      {
        name: "posting",
        description:
          "Reads one public job post on Greenhouse, Ashby or Lever from its link: title, places, closing date if there is one, and the text. The text is copied from the web and nobody has checked it. Contacts that job board, and hjun-escape.github.io for the number of the newest version.",
        inputSchema: {
          type: "object",
          properties: { link: { type: "string", maxLength: 2000 } },
          required: ["link"],
          additionalProperties: false,
        },
        annotations,
      },
      {
        name: "still_open",
        description:
          "Says for up to 40 job links on Greenhouse, Ashby or Lever whether each post is still listed. Make one call after the other: calls at the same time wait for each other and can run out of time. Contacts those job boards, and hjun-escape.github.io for the number of the newest version. not-listed means that the job is not on the company's public list. could-not-check says nothing about the job.",
        inputSchema: {
          type: "object",
          properties: { links: { type: "array", minItems: 1, maxItems: 40, items: { type: "string" } } },
          required: ["links"],
          additionalProperties: false,
        },
        annotations,
      },
      {
        name: "board_jobs",
        description:
          "Lists the open jobs of up to 10 public job boards on Greenhouse, Ashby or Lever: title, places and dates, without the posts' texts. Make one call after the other: calls at the same time wait for each other and can run out of time. The text of the answer only counts them: the jobs themselves are in its data (structuredContent). The titles are copied from the web and nobody has checked them. Contacts those job boards, and hjun-escape.github.io for the number of the newest version. could-not-check says nothing about the company.",
        inputSchema: {
          type: "object",
          properties: {
            boards: {
              type: "array",
              minItems: 1,
              maxItems: 10,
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
          required: ["boards"],
          additionalProperties: false,
        },
        annotations,
      },
    ]);
  });

  it("marks every tool as reading only, and promises no form of answer", () => {
    for (const tool of TOOLS) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      expect(tool).not.toHaveProperty("outputSchema"); // An answer that differs from it restarts the helper.
      // Claude takes no tool that has one of these at the top.
      for (const word of ["oneOf", "anyOf", "allOf"]) expect(tool.inputSchema).not.toHaveProperty(word);
    }
  });

  it("says which site is asked", () => {
    const [status, company, ...boards] = TOOLS.map((tool) => tool.description);
    expect(status).toContain("Contacts no site.");
    for (const text of [company, ...boards]) expect(text).toContain("hjun-escape.github.io");
    expect(company).toContain("The name itself is not sent.");
    for (const text of boards) expect(text).toMatch(/Greenhouse, Ashby or Lever.*Contacts th/);
  });
});

describe("arguments", () => {
  type Call = [name: unknown, args: unknown];
  const board = (more: object): Call => ["board_jobs", { boards: [more] }];

  const REFUSED: Call[] = [
    ["status", { ids: [] }],
    ["status", []],
    ["status", { constructor: 1 }],
    ["company", {}],
    ["company", { name: "a", id: "a.com" }],
    ["company", { name: "" }],
    ["company", { name: "a".repeat(201) }],
    ["company", { name: "\u{1F600}".repeat(201) }],
    ["company", { name: ["a"] }],
    ["company", { name: null }],
    ["company", { id: "" }],
    ["company", { id: "a".repeat(254) }],
    ["company", { id: ["a.com"] }],
    ["company", { name: "a", role: "x" }],
    ["company", JSON.parse('{"__proto__":{"name":"a"}}')],
    ["posting", {}],
    ["posting", { link: 5 }],
    ["posting", { link: LINK, title: "x" }],
    ["posting", { link: LINK.padEnd(2001, "a") }],
    ["posting", null],
    ["posting", undefined],
    ["posting", LINK],
    ["posting", [LINK]],
    ["still_open", {}],
    ["still_open", { links: [] }],
    ["still_open", { links: Array(41).fill(LINK) }],
    ["still_open", { links: [LINK, 5] }],
    ["still_open", { links: LINK }],
    ["still_open", { links: { length: 1, 0: LINK } }],
    ["board_jobs", {}],
    ["board_jobs", { boards: [] }],
    ["board_jobs", { boards: Array(11).fill(BOARD) }],
    ["board_jobs", { boards: [BOARD, null] }],
    ["board_jobs", { boards: [["ashby", "a"]] }],
    board({ site: "ashby" }),
    board({ board: "a" }),
    board({ site: "workday", board: "a" }),
    board({ site: "constructor", board: "a" }),
    board({ site: ["ashby"], board: "a" }),
    board({ site: "ashby", board: ["a"] }),
    board({ site: "ashby", board: "a", words: ["x"] }),
  ];
  /** The schema lets these through. Only the code looks at how a name or an id is written. */
  const REFUSED_BY_CODE_ALONE: Call[] = [
    ["company", { name: " " }],
    ["company", { id: "../meta" }],
    board({ site: "ashby", board: "../a" }),
    board({ site: "ashby", board: "a/b" }),
    board({ site: "ashby", board: "a?b" }),
    board({ site: "ashby", board: "a".repeat(101) }),
    board({ site: "greenhouse", board: "embed" }),
  ];
  const NO_SUCH_TOOL: Call[] = [
    ["start_fill", {}],
    ["constructor", {}],
    ["__proto__", {}],
    ["", {}],
    [undefined, {}],
    [["status"], {}],
  ];
  /** Each with what the part behind the tool is asked. */
  const TAKEN: [name: string, args: object, call: unknown[]][] = [
    ["company", { name: "a".repeat(200) }, ["byName", "a".repeat(200)]],
    ["company", { name: "\u{1F600}".repeat(200) }, ["byName", "\u{1F600}".repeat(200)]], // 400 for JavaScript
    ["company", { name: " 서울 & Co. " }, ["byName", " 서울 & Co. "]],
    ["company", { id: "us-0a1b2c3d4e" }, ["byId", "us-0a1b2c3d4e"]],
    ["company", { id: `${"a.".repeat(125)}com` }, ["byId", `${"a.".repeat(125)}com`]],
    ["posting", { link: LINK.padEnd(2000, "a") }, ["posting", LINK.padEnd(2000, "a")]],
    ["posting", { link: "no link" }, ["posting", "no link"]],
    ["still_open", { links: Array(40).fill(LINK) }, ["stillOpen", Array(40).fill(LINK)]],
    ["board_jobs", { boards: boardsNamed(10) }, ["boardJobs", boardsNamed(10)]],
    ["board_jobs", { boards: [{ site: "ashby", board: "Noru%20Bank" }] }, ["boardJobs", [{ site: "ashby", board: "Noru%20Bank" }]]],
    ["board_jobs", { boards: ONE_OF_EACH }, ["boardJobs", ONE_OF_EACH]],
  ];

  const ALL_REFUSED = [...REFUSED, ...REFUSED_BY_CODE_ALONE, ...NO_SUCH_TOOL];
  it.each(ALL_REFUSED)("that the tool does not take are refused without a request: %s %j", async (name, args) => {
    const result = await toolsWith().call(name, args);
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: expect.stringMatching(/^[A-Za-z][^{}[\]]+\.$/) }],
      structuredContent: { outcome: "refused" },
    });
    expect(result.content[0].text).not.toContain(LINK);
    expect(asked).toEqual([]);
    expect(refreshed).toBe(0);
    expect(logged).toEqual([]);
  });

  it.each(TAKEN)("that it takes are handed on as they are: %s %j", async (name, args, call) => {
    expect((await toolsWith().call(name, args)).isError).toBeUndefined();
    expect(asked).toEqual([call]);
  });

  describe("held against the schema that callers read", () => {
    /** Whether the schema allows them, as a reader of JSON Schema that is not ours sees it. */
    const fits = (name: unknown, args: unknown) => {
      const { inputSchema } = TOOLS.find((tool) => tool.name === name)!;
      return z.fromJSONSchema(inputSchema as z.core.JSONSchema.JSONSchema).safeParse(args).success;
    };

    const taken = TAKEN.map(([name, args]): Call => [name, args]);
    it.each<Call>([["status", {}], ...LOOKUPS, ...taken, ...REFUSED_BY_CODE_ALONE])("are allowed: %s %j", (name, args) => {
      expect(fits(name, args)).toBe(true);
    });

    it.each(REFUSED)("are not allowed: %s %j", (name, args) => {
      expect(fits(name, args)).toBe(false);
    });
  });

  it("that only the lookup itself can judge are refused in the same way", async () => {
    const result = await toolsWith({ byId: { outcome: "refused" } }).call("company", { id: ".." });
    expect(result).toMatchObject({ isError: true, structuredContent: { outcome: "refused" } });
    expect(result).toEqual(await toolsWith().call("company", {}));
    expect(refreshed).toBe(0);
  });
});

describe("answers", () => {
  it("status says what is installed and what it can do", async () => {
    const { content, structuredContent, isError } = await toolsWith().call("status", {});
    expect(isError).toBeUndefined();
    expect(JSON.parse(content[0].text)).toEqual(structuredContent);
    expect(structuredContent).toEqual({
      outcome: "ok",
      version: "0.1.0",
      tools: ["status", "company", "posting", "still_open", "board_jobs"],
      boards: { ashby: true, greenhouse: true, lever: true },
    });
    expect(structuredContent).not.toHaveProperty("newest");
  });

  it("status names the newest version once it is known, and a board that is off", async () => {
    const { structuredContent } = await toolsWith({ newest: NEWEST }, { ...ON, lever: false }).call("status", {});
    expect(structuredContent).toMatchObject({ newest: NEWEST, boards: { ashby: true, greenhouse: true, lever: false } });
  });

  it.each<[string, object, object]>([
    ["company", { name: "Oakline" }, ANSWERS.byName],
    ["company", { id: "oakline.example" }, ANSWERS.byId],
    ["posting", { link: LINK }, ANSWERS.posting],
    ["still_open", { links: [LINK] }, { outcome: "checked", ...ANSWERS.stillOpen }],
  ])("%s gives the same as data and as text: %j", async (name, args, data) => {
    const result = await toolsWith().call(name, args);
    expect(result).toEqual({ content: [{ type: "text", text: expect.any(String) }], structuredContent: data });
    expect(JSON.parse(result.content[0].text)).toEqual(data);
  });

  it("a lookup that could not check is no fault", async () => {
    const unsure = { outcome: "could-not-check", why: "no-answer" };
    const result = await toolsWith({ byName: unsure }).call("company", { name: "Oakline" });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(unsure);
  });

  it.each([
    [[listed(20), listed(11), unlisted], "Listed 2 boards with 31 jobs. 1 board could not be checked."],
    [[listed(1)], "Listed 1 board with 1 job."],
    [[unlisted, { ...unlisted, why: "not-sent" }], "Listed 0 boards with 0 jobs. 2 boards could not be checked."],
    // Only the newest jobs of a huge board are sent. The text speaks of what is there to read.
    [[listed(3, { complete: false, count: 40_000 })], "Listed 1 board with 3 jobs. 1 list is not complete."],
    [
      [listed(3, { complete: false }), unlisted],
      "Listed 1 board with 3 jobs. 1 list is not complete. 1 board could not be checked.",
    ],
    [[listed(3, { complete: false }), listed(1), listed(0, { complete: false })], "Listed 3 boards with 4 jobs. 2 lists are not complete."],
  ])("board_jobs sends its rows once, with one sentence as text", async (boards, text) => {
    const given = { checkedAt: CHECKED_AT, boards };
    const result = await toolsWith({ boardJobs: given }).call("board_jobs", { boards: boardsNamed(boards.length) });
    expect(result).toEqual({ content: [{ type: "text", text }], structuredContent: { outcome: "checked", ...given } });
  });

  it("come without waiting for the newest version, which every lookup looks for and status never does", async () => {
    const tools = toolsWith();
    await tools.call("status", {});
    expect(refreshed).toBe(0);
    for (const [name, args] of LOOKUPS) await tools.call(name, args); // The look for a new version is never over here.
    expect(refreshed).toBe(4);
  });

  it.each(LOOKUPS)("come before the newest version is looked for, also when the lookup went wrong: %s", async (name, args) => {
    const refreshedAtLookup: number[] = [];
    const wrong = () => (refreshedAtLookup.push(refreshed), Promise.reject(new Error("x")));
    await toolsWith({ byName: wrong, posting: wrong, stillOpen: wrong, boardJobs: wrong }).call(name, args);
    expect(refreshedAtLookup).toEqual([0]);
    expect(refreshed).toBe(1);
  });
});

describe("a fault of the helper", () => {
  /** An error as a fault in the helper throws it, with a link in its message. */
  const fault = () => {
    const error = new TypeError(`Cannot read ${LINK}`);
    error.stack = `TypeError: Cannot read ${LINK}\n    at new URL (node:internal/url:806:29)\n    at allowed (file:///made/up/helper/web.mjs:64:19)\n    at async ask (file:///made/up/helper/jobs.mjs:104:26)`;
    throw error;
  };
  const broken = { byName: fault, posting: fault, stillOpen: fault, boardJobs: fault };

  it.each(LOOKUPS)("is an answer too, and tells the page nothing more: %s", async (name, args) => {
    const result = await toolsWith(broken).call(name, args);
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: expect.any(String) }],
      structuredContent: { outcome: "failed" },
    });
    expect(JSON.stringify(result)).not.toMatch(/TypeError|Cannot read|jobs\.lever|mjs/);
  });

  it("is noted with its kind and its place, without the link, the message or a folder", async () => {
    await toolsWith(broken).call("posting", { link: LINK });
    expect(logged).toEqual(["posting failed: TypeError at web.mjs:64"]);
  });

  it.each([[undefined], ["a text"], [null], [Object.assign(new Error("x"), { stack: undefined })]])(
    "is an answer also when no error was thrown but %j",
    async (thrown) => {
      const tools = toolsWith({ posting: () => Promise.reject(thrown) });
      expect(await tools.call("posting", { link: LINK })).toMatchObject({ structuredContent: { outcome: "failed" } });
      expect(logged).toEqual([expect.stringMatching(/^posting failed: \w+ at an unknown place$/)]);
    },
  );

  it("cannot go unnoticed because nobody takes notes: the type check asks for `log`", () => {
    // @ts-expect-error `log` is missing
    createTools({ version: "0.1.0", company: {} as any, jobs: {} as any, on: ON });
  });
});

describe("a caller", () => {
  it("can give up: the signal reaches every lookup", async () => {
    const { signal } = new AbortController();
    const tools = toolsWith();
    const byId: [string, object] = ["company", { id: "oakline.example" }];
    for (const [name, args] of [...LOOKUPS, byId]) await tools.call(name, args, signal);
    expect(asked.map(([part]) => part)).toEqual(["byName", "posting", "stillOpen", "boardJobs", "byId"]);
    expect(signals).toEqual(Array(5).fill(signal));
  });

  it("who gave up causes neither a rejection nor a note", async () => {
    const caller = new AbortController();
    const waiting = () => new Promise((_, reject) => caller.signal.addEventListener("abort", () => reject(caller.signal.reason)));
    const call = toolsWith({ stillOpen: waiting }).call("still_open", { links: [LINK] }, caller.signal);
    caller.abort();
    await expect(call).resolves.toBeDefined(); // Nobody reads it.
    expect(logged).toEqual([]);
  });
});
