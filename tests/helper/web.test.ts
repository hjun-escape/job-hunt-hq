// @vitest-environment node
import { spawnSync } from "node:child_process";
import { getEventListeners } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createWeb, HOSTS, NotAllowed, readJson, TooBig, type Web } from "../../helper/web.mjs";

// The real timer, unless a test puts another one in its place.
vi.mock("node:timers/promises", async (load) => {
  const real = await load<typeof import("node:timers/promises")>();
  return { ...real, setTimeout: vi.fn(real.setTimeout) };
});

/** The time that has passed, in milliseconds. It moves on to the next timer once nothing else is left to do. */
let time = 0;
/** What the clock showed when it started. */
let clockStart = 0;
let timers: { at: number; ring: () => void }[] = [];

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      timers.splice(timers.indexOf(timer), 1);
      reject(signal!.reason);
    };
    const ring = () => {
      signal?.removeEventListener("abort", stop);
      resolve();
    };
    const timer = { at: time + ms, ring };
    timers.push(timer);
    signal?.addEventListener("abort", stop, { once: true });
    setImmediate(() => {
      const next = timers.sort((a, b) => a.at - b.at).shift();
      if (!next) return;
      time = next.at;
      next.ring();
    });
  });
}

let web: Web;
let calls: { url: string; init: RequestInit }[];
/** When each request left, by the last word of its address. */
let starts: Record<string, number>;
/** How the network answers, by the same word. Every other request gets {}. */
let answers: Record<string, () => Promise<Response>>;

beforeEach(() => {
  time = clockStart = 0;
  [timers, calls, starts, answers] = [[], [], {}, {}];
  web = createWeb({
    version: "0.1.0",
    now: () => clockStart + time,
    wait,
    fetch: (url, init) => {
      const word = url.slice(url.lastIndexOf("/") + 1);
      calls.push({ url, init });
      starts[word] = time;
      return answers[word]?.() ?? Promise.resolve(new Response("{}"));
    },
  });
});

const lever = (word: string, signal?: AbortSignal) => web(`https://api.lever.co/v0/postings/${word}`, { signal });
const followUp = (word: string, signal?: AbortSignal) =>
  web(`https://api.lever.co/v0/postings/${word}`, { signal, isFollowUp: true });
const greenhouse = (word: string) => web(`https://boards-api.greenhouse.io/v1/boards/${word}`);
const ashby = (word: string) => web(`https://api.ashbyhq.com/posting-api/job-board/${word}`);
const dataset = (word: string) => web(`https://hjun-escape.github.io/job-hunt-hq/data/v1/${word}`);

describe("where a request may go", () => {
  it("knows four hosts", async () => {
    expect([...HOSTS].sort()).toEqual([
      "api.ashbyhq.com",
      "api.lever.co",
      "boards-api.greenhouse.io",
      "hjun-escape.github.io",
    ]);
    for (const host of HOSTS) await web(`https://${host}/a?b=c`);
    expect(calls.map(({ url }) => url)).toEqual(HOSTS.map((host) => `https://${host}/a?b=c`));
  });

  it("refuses every other address without a request", async () => {
    for (const url of [
      "http://api.lever.co/v0/postings/oakline", "https://api.eu.lever.co/v0/postings/oakline",
      "https://api.lever.co.fernway.example/", "https://api.lever.co:8443/", "https://a:b@api.lever.co/",
      "https://127.0.0.1/", "file:///etc/hosts", "data:,x", "/v0/postings", "",
      "https://a@api.lever.co/", "https://:b@api.lever.co/", "https://api.lever.co@fernway.example/",
      "https://fernway.example\\@api.lever.co/", "https://fernway.example/https://api.lever.co/",
      "https://x.api.lever.co/", "https://api.lever.co./", "https://lever.co/", "//api.lever.co/",
      "wss://api.lever.co/", "blob:https://api.lever.co/x", "https://jobs.lever.co/oakline",
    ]) await expect(web(url), url).rejects.toBeInstanceOf(NotAllowed);
    expect(calls).toEqual([]);
  });

  it("sends the address that it checked and not the text it came from", async () => {
    await web("https:\\\\API.lever.co\\v0/x/../postings");
    expect(calls[0].url).toBe("https://api.lever.co/v0/postings");
  });

  it("keeps the refused address out of the error, because errors end up in notes", async () => {
    for (const url of ["https://sablemedia.example/x", "sablemedia"]) {
      const error = await web(url).catch((error) => error);
      expect(error.name).toBe("NotAllowed");
      expect(`${error.message} ${JSON.stringify(error)} ${error.cause}`).not.toContain("sablemedia");
    }
  });

  it("follows no redirect, gives its plain name and sends nothing else", async () => {
    await web("https://api.ashbyhq.com/posting-api/job-board/sablemedia");
    const init = {
      method: "GET", redirect: "error", signal: undefined,
      headers: { accept: "application/json", "user-agent": "job-hunt-hq-helper/0.1.0" },
    };
    expect(calls[0].init).toEqual(init);

    // Nothing else that a caller hands over goes out.
    const more = { isFollowUp: true, method: "POST", body: "x", redirect: "follow", headers: { cookie: "x" }, credentials: "include" };
    await dataset("a").then(() => web("https://hjun-escape.github.io/b", more as any));
    expect(calls[2].init).toEqual(init);
  });
});

describe("the turns at a job board", () => {
  it("starts one request a second at each job board, in order, and does not slow the dataset", async () => {
    await Promise.all([
      lever("a"), lever("b"), lever("c"), greenhouse("d"), dataset("e"), dataset("f"),
      ashby("g"), ashby("h"), greenhouse("i"),
    ]);
    expect(starts).toEqual({ a: 0, b: 1000, c: 2000, d: 0, e: 0, f: 0, g: 0, h: 1000, i: 1000 });
  });

  it("lets follow-ups go ahead of all others that wait at the same job board, in their own order", async () => {
    await Promise.all([lever("a"), lever("b"), followUp("c"), lever("d"), followUp("e"), greenhouse("f"), greenhouse("g")]);
    expect(starts).toEqual({ a: 0, c: 1000, e: 2000, b: 3000, d: 4000, f: 0, g: 1000 });
  });

  it("takes nobody's turn away for a follow-up, and keeps the pace", async () => {
    const all = [lever("a"), lever("b"), lever("c")];
    await wait(400);
    await Promise.all([...all, followUp("d")]);
    expect(starts).toEqual({ a: 0, b: 1000, d: 2000, c: 3000 });
  });

  it("gives the turn of a follow-up whose caller gave up to the next in line", async () => {
    const stop = new AbortController();
    const all = [lever("a"), lever("b"), followUp("c", stop.signal), followUp("d")];
    stop.abort();
    await expect(all[2]).rejects.toBe(stop.signal.reason);
    await Promise.all([all[0], all[1], all[3]]);
    expect(starts).toEqual({ a: 0, d: 1000, b: 2000 });
  });

  it("waits only for the rest of the second", async () => {
    await lever("a");
    time = 400;
    await lever("b");
    time = 5000;
    await lever("c");
    expect(starts).toEqual({ a: 0, b: 1000, c: 5000 });
  });

  it.each([0, 0.75])("needs only a clock that runs, and takes one that starts at %s", async (start) => {
    clockStart = start;
    await Promise.all([lever("a"), lever("b")]);
    expect(starts).toEqual({ a: 0, b: 1000 });
  });

  it("counts from start to start, whether a request fails or is never answered", async () => {
    answers.a = () => Promise.reject(new TypeError("fetch failed"));
    answers.b = () => new Promise(() => {});
    const failed = expect(lever("a")).rejects.toThrow("fetch failed");
    void lever("b");
    await Promise.all([failed, lever("c")]);
    expect(starts).toEqual({ a: 0, b: 1000, c: 2000 });
  });

  it("counts from the end of the call that starts a request, also when that call throws", async () => {
    answers.a = () => {
      time += 20;
      throw new TypeError("fetch failed");
    };
    await expect(lever("a")).rejects.toThrow("fetch failed");
    await lever("b");
    expect(starts).toEqual({ a: 0, b: 1020 });
  });

  it("does not send a request whose caller gave up while it waited", async () => {
    const stop = new AbortController();
    const all = [lever("a"), lever("b", stop.signal), lever("c")];
    stop.abort();
    await expect(all[1]).rejects.toThrow();
    await Promise.all([all[0], all[2]]);
    expect(starts).toEqual({ a: 0, c: 1000 });
  });

  it("does not send a request whose caller had given up before", async () => {
    const reason = new Error("enough");
    for (const ask of [lever, (_: string, signal: AbortSignal) => web("https://hjun-escape.github.io/a", { signal })]) {
      await expect(ask("a", AbortSignal.abort(reason))).rejects.toBe(reason);
    }
    await lever("b");
    expect(starts).toEqual({ b: 0 });
  });

  it("refuses a caller who had given up before without a wait, however long the line is", async () => {
    const reason = new Error("enough");
    const line = [lever("a"), lever("b"), lever("c")];
    await expect(lever("d", AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(time).toBe(0);
    await Promise.all(line);
    expect(starts).toEqual({ a: 0, b: 1000, c: 2000 });
  });

  it.each([
    ["the next in line", "b", { a: 0, c: 1000, d: 2000 }],
    ["one further back", "c", { a: 0, b: 1000, d: 2000 }],
    ["the last one", "d", { a: 0, b: 1000, c: 2000 }],
  ])("lets %s go at once and keeps the pace of the others", async (_, leaving, expected) => {
    const stop = new AbortController();
    const reason = new Error("enough");
    const left: unknown[] = [];
    void wait(400).then(() => stop.abort(reason));
    await Promise.all(
      ["a", "b", "c", "d"].map((word) =>
        word === leaving ? lever(word, stop.signal).catch((error) => left.push(error, time)) : lever(word),
      ),
    );
    expect(left).toEqual([reason, 400]);
    expect(starts).toEqual(expected);
  });

  it("keeps the pace for somebody who comes after the only one in line has left", async () => {
    const stop = new AbortController();
    await lever("a");
    const gone = expect(lever("b", stop.signal)).rejects.toThrow();
    await wait(400).then(() => stop.abort());
    await gone;
    await lever("c");
    expect(starts).toEqual({ a: 0, c: 1000 });
  });

  it("sends nothing when the caller gives up in the moment its turn comes", async () => {
    const stop = new AbortController();
    const reason = new Error("enough");
    const waits: number[] = [];
    const sent: string[] = [];
    const late = createWeb({
      version: "0.1.0",
      now: () => time,
      wait: async (ms) => {
        time += ms;
        waits.push(ms);
        stop.abort(reason);
      },
      fetch: async (url) => (sent.push(url), new Response("{}")),
    });
    await late("https://api.lever.co/a");
    await expect(late("https://api.lever.co/b", { signal: stop.signal })).rejects.toBe(reason);
    await late("https://api.lever.co/c");
    expect(sent).toEqual(["https://api.lever.co/a", "https://api.lever.co/c"]);
    expect(waits).toEqual([1000]); // The turn that nobody took costs the next one nothing.
  });

  it("leaves nothing behind on a signal that lives long", async () => {
    const { signal } = new AbortController();
    const url = "https://api.lever.co/v0/postings/oakline";
    await Promise.all([1, 2, 3].map(() => web(url, { signal, timeoutMs: 60_000 })));
    expect(calls).toHaveLength(3);
    expect(getEventListeners(signal, "abort")).toEqual([]);
  });

  // Node holds the sources of AbortSignal.any weakly. Where it cleans away a limit that nobody holds, that never rings.
  it.each([["alone", undefined], ["beside the caller's signal", new AbortController().signal]])("holds the time limit until it is over, %s", async (_, signal) => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(limit.signal);
    try {
      await web("https://hjun-escape.github.io/a", { signal, timeoutMs: 500 });
    } finally {
      timeout.mockRestore();
    }
    // The body is still to be read.
    expect(getEventListeners(limit.signal, "abort").length).toBeGreaterThan(0);
    if (signal) expect(getEventListeners(signal, "abort")).toEqual([]);
    const reason = new DOMException("x", "TimeoutError");
    limit.abort(reason);
    expect(calls[0].init.signal!.reason).toBe(reason);
  });

  it("ends a request by its limit also after memory was cleaned", () => {
    const program = `
      import { createWeb } from ${JSON.stringify(new URL("../../helper/web.mjs", import.meta.url).href)};
      const fetch = (_, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
      const web = createWeb({ version: "0.1.0", now: () => performance.now(), fetch });
      const caller = new AbortController();
      const asked = web("https://hjun-escape.github.io/a", { signal: caller.signal, timeoutMs: 500 }).catch(({ name }) => name);
      for (let i = 0; i < 5; i++) {
        await new Promise(setImmediate);
        gc();
      }
      const late = new Promise((resolve) => setTimeout(resolve, 10_000, "still waiting"));
      console.log(await Promise.race([asked, late]), caller.signal.aborted);
      process.exit();
    `;
    const args = ["--expose-gc", "--input-type=module", "--eval", program];
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 20_000 });
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: "TimeoutError false\n", stderr: "" });
  }, 30_000);

  // A listener that only kept the limit would let this one go, and with it whatever waits for it.
  it("holds the signal that waits for the caller and the limit, when nobody else does", () => {
    const program = `
      import { withLimit } from ${JSON.stringify(new URL("../../helper/web.mjs", import.meta.url).href)};
      const caller = new AbortController();
      const joined = new WeakRef(withLimit(caller.signal, AbortSignal.timeout(20_000)));
      for (let i = 0; i < 5; i++) {
        await new Promise(setImmediate);
        gc();
      }
      console.log(joined.deref()?.aborted, caller.signal.aborted);
    `;
    const args = ["--expose-gc", "--input-type=module", "--eval", program];
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 20_000 });
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: "false false\n", stderr: "" });
  }, 30_000);
});

describe("the wait that the helper brings itself", () => {
  // Node's timer drops what is less than a millisecond and can ring up to one early. So of the delay it is asked for,
  // the whole milliseconds less one are sure to pass. Together these rows find every way to round that is too short.
  // One that is too long would make every list of jobs slower.
  it.each([0, 0.25, 0.4, 0.5, 0.6, 0.75, 0.999, 1, 400.6])("asks for a full second when %s ms have passed", async (passed) => {
    vi.mocked(sleep).mockClear().mockResolvedValueOnce(undefined);
    let clock = 0;
    const door = createWeb({ version: "0.1.0", now: () => clock, fetch: async () => new Response("{}") });
    await door("https://api.lever.co/a");
    clock = passed;
    await door("https://api.lever.co/b");
    const delays = vi.mocked(sleep).mock.calls.map(([delay]) => delay!);
    expect(delays).toHaveLength(1);
    expect(Math.trunc(delays[0]) - 1).toBeGreaterThanOrEqual(1000 - passed);
    expect(delays[0]).toBeLessThanOrEqual(1000 - passed + 2);
  });
});

describe("with the real clock", () => {
  /** Keeps the thread busy, without load for the computer. */
  const hold = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

  /**
   * Asks a new door for two requests to one job board at once, and gives the time between their starts.
   * The first fetch keeps the thread busy for `loadMs` before its request starts.
   */
  async function gapOfTwo({ timeoutMs, loadMs = 0 }: { timeoutMs?: number; loadMs?: number }) {
    const left: number[] = [];
    const real = createWeb({
      version: "0.1.0",
      now: () => performance.now(),
      fetch: async (_url, init) => {
        if (!left.length) hold(loadMs);
        left.push(performance.now());
        if (timeoutMs) init.signal!.throwIfAborted();
        return new Response("{}");
      },
    });
    const ask = (word: string) => real(`https://api.lever.co/v0/postings/${word}`, { timeoutMs });
    await Promise.all([ask("a"), ask("b")]);
    return left[1] - left[0];
  }

  it("counts a request's time from its start and not from its place in the queue", async () => {
    // Counted from the queue, the time of the second one would be over when it leaves, and this would throw.
    expect(await gapOfTwo({ timeoutMs: 500 })).toBeGreaterThanOrEqual(1000);
  });

  it("keeps a full second after a fetch that first has to load, as the first one of a process does", async () => {
    expect(await gapOfTwo({ loadMs: 20 })).toBeGreaterThanOrEqual(1000);
  });

  it("lets the next in line go at once, with the caller's own reason", async () => {
    const now = () => performance.now();
    const real = createWeb({ version: "0.1.0", now, fetch: async () => new Response("{}") });
    const stop = new AbortController();
    const reason = new Error("enough");
    await real("https://api.lever.co/a");
    const gone = real("https://api.lever.co/b", { signal: stop.signal }).catch((error) => error);
    await new Promise(setImmediate); // Now it sits in the timer.
    const before = performance.now();
    stop.abort(reason);
    expect(await gone).toBe(reason);
    expect(performance.now() - before).toBeLessThan(500);
  });

  it("lets the program end while a request waits for its turn or for its time to run out", () => {
    const program = `
      import { createWeb } from ${JSON.stringify(new URL("../../helper/web.mjs", import.meta.url).href)};
      const fetch = async (url) => (console.log(url), new Response("{}"));
      const web = createWeb({ version: "0.1.0", now: () => performance.now(), fetch });
      for (const word of ["a", "b"]) web("https://api.lever.co/" + word, { timeoutMs: 60_000 });
    `;
    const args = ["--input-type=module", "--eval", program];
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 4000 });
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: "https://api.lever.co/a\n", stderr: "" });
  });
});

describe("with real requests", () => {
  // A server on this computer stands in for the dataset's host, which has no queue.
  let asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url!);
    if (request.url === "/moved") return response.writeHead(302, { location: "/elsewhere" }).end();
    response.writeHead(200).write('{"jobs":'); // The rest never comes.
  });
  const real = createWeb({
    version: "0.1.0",
    now: () => performance.now(),
    fetch: (url, init) =>
      fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${new URL(url).pathname}`, init),
  });
  beforeAll(() => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve)));
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  beforeEach(() => void (asked = []));

  it("does not go where a redirect points", async () => {
    await expect(real("https://hjun-escape.github.io/moved")).rejects.toThrow();
    expect(asked).toEqual(["/moved"]);
  });

  it.each([
    ["alone", {}],
    ["beside a signal", { signal: new AbortController().signal }],
  ])("stops a body that hangs when its time is over, with the limit %s", async (_, more) => {
    const response = await real("https://hjun-escape.github.io/hangs", { timeoutMs: 500, ...more });
    await expect(readJson(response, 1_000)).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it.each([{}, { timeoutMs: 60_000 }])("stops a body when the caller gives up, with %j", async (limit) => {
    const stop = new AbortController();
    const response = await real("https://hjun-escape.github.io/hangs", { signal: stop.signal, ...limit });
    const read = readJson(response, 1_000);
    const reason = new Error("enough");
    stop.abort(reason);
    await expect(read).rejects.toBe(reason);
  });
});

describe("readJson", () => {
  /** A body without an end, in pieces of 100 bytes. `end` is what its source does when nobody wants more. */
  function endless(headers: Record<string, string>, end = async () => {}) {
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(100).fill(0x20));
        pulled += 100;
      },
      cancel() {
        cancelled = true;
        return end();
      },
    });
    return { response: new Response(body, { headers }), pulled: () => pulled, cancelled: () => cancelled };
  }

  it("stops reading a body past the limit, whatever its length header says", async () => {
    const { response, pulled, cancelled } = endless({ "content-length": "10" });
    await expect(readJson(response, 1_000)).rejects.toBeInstanceOf(TooBig);
    expect(pulled()).toBeLessThan(5_000);
    expect(cancelled()).toBe(true); // or the connection would stay open
  });

  it.each([
    ["fails", () => Promise.reject(new Error("the connection is gone"))],
    ["never ends", () => new Promise<void>(() => {})],
  ])("says that a body is too long, also when stopping it %s", async (_, end) => {
    const { response, cancelled } = endless({}, end);
    const unhandled: unknown[] = [];
    const note = (error: unknown) => unhandled.push(error);
    process.on("unhandledRejection", note);
    const late = new Promise((resolve) => setTimeout(resolve, 1_000, "still waiting"));
    const outcome = await Promise.race([readJson(response, 1_000).catch((error) => error), late]);
    await new Promise(setImmediate); // By now Node has told of every promise that nobody handles.
    process.off("unhandledRejection", note);
    expect(outcome).toBeInstanceOf(TooBig);
    expect(cancelled()).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it("holds the limit to the byte", async () => {
    const text = '{"a":"é"}'; // 9 letters, 10 bytes
    expect(await readJson(new Response(text, { headers: { "content-length": "999" } }), 10)).toEqual({ a: "é" });
    await expect(readJson(new Response(text), 9)).rejects.toMatchObject({ name: "TooBig" });
  });

  it("puts letters together that arrive in two pieces", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const byte of Buffer.from('{"a":"서울\u2028"}')) c.enqueue(Uint8Array.of(byte));
        c.close();
      },
    });
    expect(await readJson(new Response(body), 1_000)).toEqual({ a: "서울\u2028" });
  });

  it.each([
    ["a mark at its start (BOM)", Buffer.from('\ufeff{"a":"b"}'), { a: "b" }],
    ["a broken byte", Buffer.from('{"a":"caf\xe9"}', "latin1"), { a: "caf\ufffd" }],
  ])("reads a body with %s as response.json() does", async (_, bytes, value) => {
    expect(await new Response(bytes).json()).toEqual(value);
    expect(await readJson(new Response(bytes), 1_000)).toEqual(value);
  });

  it("fails on what is not JSON, as response.json() does", async () => {
    for (const body of ["<html>", '{"a":', "", null]) {
      await expect(readJson(new Response(body), 1_000)).rejects.toBeInstanceOf(SyntaxError);
    }
  });

  it("never quotes an answer that is not JSON, because errors end up in notes", async () => {
    const error = await readJson(new Response("Qzvsable qzvmedia"), 1_000).catch((error) => error);
    expect(error).toBeInstanceOf(SyntaxError);
    expect(error.message).toBe("The answer is not JSON.");
    // Everything the error holds: its message, its stack, its cause and whatever hangs on it. The stack also names
    // the folders of this project, so the answer is made of words that no folder has.
    expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(/qzv/i);
  });
});
