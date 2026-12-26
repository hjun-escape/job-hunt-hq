// @vitest-environment node
import { describe, expect, it } from "vitest";
import { boardJobsUrl, boardUrl, isBoard, isId, jobUrl, readLink, type JobLink } from "../../helper/boards.mjs";
// The form filling skill and the tracker page run the same rows. A row is never changed to suit one program.
import examples from "../job-links.json";

const rows: { link: string; problem?: string; job?: string; page?: string }[] = examples;
const U = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const ASHBY = `https://jobs.ashbyhq.com/sablemedia/${U}`;
const EMBED = "https://boards.greenhouse.io/embed/job_app";

describe("the shared examples", () => {
  // Vitest shortens a $link in a name. As text of its own it is printed whole, and %j shows a tab or a line break in it.
  it.each(rows.map((row) => [row.link, row] as const))("reads %j", (link, { problem, job, page }) => {
    const read = readLink(link);
    if (problem) return expect(read).toEqual({ problem });
    expect(read).toMatchObject({ job, page });
    expect(readLink((read as JobLink).page)).toEqual(read); // building a link again changes nothing
  });

  it("come out as addresses that a browser has nothing to repair in", () => {
    const links = rows.map(({ link }) => readLink(link)).filter((read): read is JobLink => !("problem" in read));
    expect(links.length).toBeGreaterThan(0);
    expect(links).toHaveLength(rows.filter(({ problem }) => !problem).length);
    for (const link of links) {
      for (const address of [link.page, boardUrl(link), boardJobsUrl(link), jobUrl(link) ?? link.page]) {
        expect(new URL(address).href).toBe(address);
      }
    }
  });
});

describe("readLink", () => {
  it("refuses what is not text", () => {
    for (const value of [undefined, null, 5, {}, ["https://jobs.ashbyhq.com/a/b"]]) {
      expect(readLink(value as any)).toEqual({ problem: "not-supported" });
    }
  });

  it("gives the parts of a link and nothing else", () => {
    expect(readLink(`https://jobs.ashbyhq.com/Sable%20Media/${U.toUpperCase()}/application/`)).toEqual({
      site: "ashby",
      board: "Sable%20Media",
      id: U,
      job: `ashby/sable%20media/${U}`,
      page: `https://jobs.ashbyhq.com/Sable%20Media/${U}`,
    });
    expect(readLink("https://boards.eu.greenhouse.io/embed/job_app/?for=Clover_Legal&token=4012345")).toEqual({
      site: "greenhouse",
      board: "Clover_Legal",
      id: "4012345",
      job: "greenhouse/clover_legal/4012345",
      page: "https://job-boards.eu.greenhouse.io/Clover_Legal/jobs/4012345",
    });
    expect(readLink(`https://jobs.lever.co/OakLine/${U}/apply/#top`)).toEqual({
      site: "lever",
      board: "OakLine",
      id: U,
      job: `lever/OakLine/${U}`,
      page: `https://jobs.lever.co/OakLine/${U}`,
    });
  });

  it.each([
    ["not-supported", `https://constructor/sablemedia/${U}`],
    ["not-supported", `https://ashbyhq.com/sablemedia/${U}`],
    ["not-supported", "https://boards.greenhouse.io.fernway.example/cloverlegal/jobs/4012345"],
    ["not-supported", "https://job-boards.xx.greenhouse.io/cloverlegal/jobs/4012345"],
    ["not-supported", "https://fernway-boards.greenhouse.io/cloverlegal/jobs/4012345"],
    ["not-supported", `https://x.jobs.eu.lever.co/oakline/${U}`],
    ["not-supported", "https://jobs.ashbyhq.com"],
    ["not-supported", "https://notlinkedin.com/jobs/view/4012345"],
    ["not-supported", "https://www.linkedin.com.fernway.example/jobs/view/4012345"],
    ["linkedin", "https://LinkedIn.com/jobs/view/4012345"],
    ["region", "https://jobs.eu.lever.co/"],
  ])("knows a host only by its whole name: %s, %s", (problem, link) => {
    expect(readLink(link)).toEqual({ problem });
  });

  it.each([
    ["a space", `${ASHBY} ${ASHBY}`],
    ["a tab", `https://jobs.ashbyhq.com/sable\tmedia/${U}`],
    ["a line break behind the job", `${ASHBY}?a=b\nc`],
    ["a letter that is not plain", `${ASHBY}?utm_source=caf\u00e9`],
    ["a direction mark", `${ASHBY}#\u202eapp`],
    ["a backslash before the board", `https://jobs.ashbyhq.com/\\sablemedia/${U}`],
    ["a backslash behind the job", `${ASHBY}?a=\\b`],
    ["a script before the https", `javascript:alert(1)//${ASHBY}`],
  ])("refuses a link with %s in it", (_, link) => {
    expect(readLink(link)).toEqual({ problem: "not-supported" });
  });

  it.each([
    ["the end of another site's form", `${ASHBY}/apply`],
    ["the end of another site's form", `https://jobs.lever.co/oakline/${U}/application`],
    ["the end of another site's form", "https://job-boards.greenhouse.io/cloverlegal/jobs/4012345/apply"],
    ["an embed address that goes on", `${EMBED}/more?for=cloverlegal&token=4012345`],
    ["a word before the board", `https://jobs.ashbyhq.com/fernway/sablemedia/${U}`],
    ["a word before the board", "https://job-boards.greenhouse.io/fernway/cloverlegal/jobs/4012345"],
    ["a word before the embed address", "https://boards.greenhouse.io/fernway/embed/job_app?for=cloverlegal&token=4012345"],
    ["the job number of another site", "https://jobs.ashbyhq.com/sablemedia/4012345"],
    ["the job id of another site", `https://job-boards.greenhouse.io/cloverlegal/jobs/${U}`],
    ["two slashes at the end", `${ASHBY}//`],
    ["two slashes before the board", `https://jobs.lever.co//oakline/${U}`],
    ["a path in capitals", "https://job-boards.greenhouse.io/cloverlegal/JOBS/4012345"],
    ["a letter written as a code", `https://jobs.ashbyhq.com/s%61blemedia/${U}`],
    ["a dot written as a code", `https://jobs.ashbyhq.com/%2e%2e/${U}`],
    ["a board of signs only", `https://jobs.ashbyhq.com/.%20-_/${U}`],
    ["a space in a Greenhouse board", "https://job-boards.greenhouse.io/clover%20legal/jobs/4012345"],
    ["a job after the question mark", `https://jobs.ashbyhq.com/?/sablemedia/${U}`],
    ["a job after the hash", `https://jobs.ashbyhq.com/#/sablemedia/${U}`],
    ["the embed address on another site", `https://jobs.lever.co/embed/job_app?for=oakline&token=${U}`],
    ["an id that goes on", `${ASHBY}0`],
    ["an id with a letter before it", `https://jobs.ashbyhq.com/sablemedia/a${U}`],
    ["an id without its first dash", `https://jobs.ashbyhq.com/sablemedia/${U.replace("-", "")}`],
    ["an id without its last dash", `https://jobs.ashbyhq.com/sablemedia/${U.replace(/-(?=[^-]*$)/, "")}`],
  ])("finds no job in %s: %s", (_, link) => {
    expect(readLink(link)).toEqual({ problem: "no-job" });
  });

  // The board is the one free text of a link that goes on into job, page and the addresses we ask.
  const signs = [..."!\"#$%&'()*+,/:;<=>?@[]^`{|}~"];
  it.each([
    ["Ashby", signs, (board: string) => `https://jobs.ashbyhq.com/${board}/${U}`],
    ["Lever", signs, (board: string) => `https://jobs.lever.co/${board}/${U}`],
    ["Greenhouse", [...signs, "."], (board: string) => `https://job-boards.greenhouse.io/${board}/jobs/4012345`],
    // In a query & and # end the name, so they cannot stand in it.
    [
      "the embed address",
      [...signs, "."].filter((sign) => sign !== "&" && sign !== "#"),
      (board: string) => `${EMBED}?for=${board}&token=4012345`,
    ],
  ])("takes no other sign into a board's name: %s", (_, refused, link) => {
    const read = refused.map((sign) => [sign, readLink(link(`fern${sign}way`))]);
    expect(read).toEqual(refused.map((sign) => [sign, { problem: "no-job" }]));
  });

  it("holds the limits to the character", () => {
    const lever = (board: string) => readLink(`https://jobs.lever.co/${board}/${U}`);
    expect(lever("a".repeat(100))).toMatchObject({ board: "a".repeat(100) });
    expect(lever(`${"a".repeat(99)}%20`)).toMatchObject({ site: "lever" }); // a space is one character
    expect(lever(`${"a".repeat(100)}%20`)).toEqual({ problem: "no-job" });

    const greenhouse = (board: string) => readLink(`https://job-boards.greenhouse.io/${board}/jobs/4012345`);
    expect(greenhouse("a".repeat(100))).toMatchObject({ board: "a".repeat(100) });
    expect(greenhouse("a".repeat(101))).toEqual({ problem: "no-job" });

    const number = (id: string) => readLink(`https://job-boards.greenhouse.io/cloverlegal/jobs/${id}`);
    expect(number("9".repeat(15))).toMatchObject({ id: "9".repeat(15) });
    expect(number("9".repeat(16))).toEqual({ problem: "no-job" });
    expect(number("0")).toEqual({ problem: "no-job" });

    const tail = `${ASHBY}?`.padEnd(2000, "x");
    expect(readLink(` ${tail} `)).toEqual(readLink(ASHBY));
    expect(readLink(`${tail}x`)).toEqual({ problem: "not-supported" });
  });
});

describe("isId", () => {
  it("takes the id of every link, for its own service and for no other form", () => {
    const links = rows.map(({ link }) => readLink(link)).filter((read): read is JobLink => !("problem" in read));
    for (const { site, id } of links) {
      expect([site, id, isId(site, id)]).toEqual([site, id, true]);
      expect([id, isId(site === "greenhouse" ? "ashby" : "greenhouse", id)]).toEqual([id, false]);
    }
  });

  it.each([
    ["ashby", [U, U.toUpperCase()], ["", "  ", "5", "posting_1", `job_${U}`, `${U}0`, ` ${U}`, `${U}\n`, U.replaceAll("-", "")]],
    ["lever", [U], ["", "4012345", `${U} `]],
    ["greenhouse", ["1", "4012345", "9".repeat(15)], ["", "0", "04012345", "gh-4012345", "1e+21", "-1", "1.5", "9".repeat(16), U, "4012345\n"]],
  ] as const)("knows the ids of %s", (site, ids, others) => {
    expect(ids.map((id) => [id, isId(site, id)])).toEqual(ids.map((id) => [id, true]));
    expect(others.map((id) => [id, isId(site, id)])).toEqual(others.map((id) => [id, false]));
  });
});

describe("isBoard", () => {
  it("takes the board of every link", () => {
    const links = rows.map(({ link }) => readLink(link)).filter((read): read is JobLink => !("problem" in read));
    for (const { site, board } of links) expect([site, board, isBoard(site, board)]).toEqual([site, board, true]);
  });

  it.each([
    ["workday", "a"], ["constructor", "a"], ["toString", "a"], ["Ashby", "a"], ["", "a"], [undefined, "a"], [null, "a"], [["ashby"], "a"],
    ["ashby", undefined], ["ashby", null], ["ashby", ["a"]], ["ashby", { a: 1 }], ["greenhouse", 5], ["ashby", ""], ["ashby", "%20"],
    ["ashby", "../a"], ["ashby", ".."], ["ashby", "a/b"], ["ashby", "a?b"], ["ashby", "a#b"], ["ashby", "a b"], ["ashby", "a\n"],
    ["ashby", "a%2Fb"], ["lever", "a".repeat(101)], ["greenhouse", "embed"], ["greenhouse", "a%20b"], ["greenhouse", "a.b"],
  ])("%j with the name %j is no board", (site, board) => {
    expect(isBoard(site, board)).toBe(false);
  });
});

describe("Greenhouse's embed address", () => {
  it.each([
    ["for without token", "?for=cloverlegal", "no-job"],
    ["neither", "", "no-job"],
    ["token twice and no board", "?token=1&token=2", "no-job"],
    ["the same board twice", "?for=cloverlegal&for=cloverlegal&token=4012345", "no-job"],
    ["a second board whose name is written in codes", "?for=cloverlegal&token=4012345&%66o%72=fernway", "no-job"],
    ["a second number whose name is written in codes", "?for=cloverlegal&token=4012345&%74oken=5", "no-job"],
    ["a board written in codes", "?for=%63loverlegal&token=4012345", "no-job"],
    ["an empty board", "?for=&token=4012345", "no-job"],
    ["a number with something behind it", "?for=cloverlegal&token=4012345;for=fernway", "no-job"],
    ["a board after the hash", "?token=4012345#&for=cloverlegal", "no-board"],
    ["names that only look alike", "?xfor=cloverlegal&For=cloverlegal&token=4012345", "no-board"],
  ])("with %s: %s", (_, query, problem) => {
    expect(readLink(EMBED + query)).toEqual({ problem });
  });

  it("drops everything but the board and the number", () => {
    expect(readLink(`${EMBED}?b=https%3A%2F%2Ffernway.example&for=cloverlegal&%=%zz&token=4012345&&x#app`)).toEqual(
      readLink("https://job-boards.greenhouse.io/cloverlegal/jobs/4012345"),
    );
  });
});

it("builds the job boards' addresses", () => {
  const at = (link: string) => {
    const read = readLink(link) as JobLink;
    return [jobUrl(read), boardUrl(read)];
  };
  expect(at("https://job-boards.eu.greenhouse.io/cloverlegal/jobs/4012345")).toEqual([
    "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs/4012345",
    "https://boards-api.greenhouse.io/v1/boards/cloverlegal/jobs",
  ]);
  expect(at(`https://jobs.ashbyhq.com/Sable%20Media/${U}`)).toEqual([
    null,
    "https://api.ashbyhq.com/posting-api/job-board/Sable%20Media",
  ]);
  expect(at(`https://jobs.lever.co/OakLine/${U}`)).toEqual([
    `https://api.lever.co/v0/postings/OakLine/${U}`,
    "https://api.lever.co/v0/postings/OakLine?mode=json&limit=1",
  ]);
});

it("asks Lever for the whole list", () => {
  expect(boardJobsUrl({ site: "lever", board: "OakLine" })).toBe("https://api.lever.co/v0/postings/OakLine?mode=json");
});

it("asks the others where their boards are asked for one job", () => {
  for (const site of ["ashby", "greenhouse"] as const) {
    expect(boardJobsUrl({ site, board: "fernway" })).toBe(boardUrl({ site, board: "fernway" }));
  }
});
