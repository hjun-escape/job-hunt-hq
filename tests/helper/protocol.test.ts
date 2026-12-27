// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createProtocol } from "../../helper/protocol.mjs";
import { TOOLS } from "../../helper/tools.mjs";
import { expectProportion } from "./proportion";

/** Every line that went out, and the same lines read. */
let raw: string[];
let sent: any[];
let logged: string[];
/** What the tools were asked, and the signal of each call in order. */
let got: unknown[][];
let signals: AbortSignal[];
/** What a call gives. `null` stands for one that ends only when its caller gives up. */
let answers: object | null | Error;
/** Whether what the app reads from is closed. */
let isClosed: boolean;
let protocol: ReturnType<typeof createProtocol>;

beforeEach(() => {
  [raw, sent, logged, got, signals, answers, isClosed] = [[], [], [], [], [], { outcome: "ok" }, false];
  const call = async (name: any, args: any, signal: AbortSignal): Promise<any> => {
    got.push([name, args]);
    signals.push(signal);
    if (answers instanceof Error) throw answers;
    if (answers === null) {
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    }
    return { content: [], structuredContent: answers };
  };
  protocol = createProtocol({
    tools: { call } as any,
    version: "0.1.0",
    send: (line) => {
      if (isClosed) throw new Error("https://jobs.lever.co/OakLine could not be written");
      raw.push(line);
      sent.push(JSON.parse(line));
    },
    log: (line) => logged.push(line),
  });
});

const message = (more: object) => JSON.stringify({ jsonrpc: "2.0", ...more });
const call = (id: unknown, name: string, args?: object) =>
  message({ id, method: "tools/call", params: { name, ...(args && { arguments: args }) } });
const ping = (id: unknown) => message({ id, method: "ping" });
const cancel = (requestId: unknown) => message({ method: "notifications/cancelled", params: { requestId } });
const receive = (line: string) => protocol.receive(`${line}\n`);
/** Until every call that does not wait has been answered. */
const settled = () => new Promise(setImmediate);
/** The result of a request that is answered at once. */
function say(method: string, params?: object) {
  receive(message({ id: 1, method, params }));
  return sent.at(-1).result;
}

describe("the greeting", () => {
  it.each(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"])("takes the version of the app: %s", (protocolVersion) => {
    expect(say("initialize", { protocolVersion })).toEqual({
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "job-hunt-hq-helper", version: "0.1.0" },
    });
  });

  it.each([[{ protocolVersion: "2031-01-01" }], [{ protocolVersion: ["2024-11-05"] }], [{}], [undefined]])(
    "offers the newest version when the app says %j",
    (params) => {
      expect(say("initialize", params)).toMatchObject({ protocolVersion: "2025-11-25" });
    },
  );

  it("lists the tools", () => {
    receive(message({ method: "notifications/initialized" }));
    expect(say("tools/list")).toEqual({ tools: TOOLS });
    expect(sent).toHaveLength(1);
  });
});

describe("what comes in", () => {
  it("is read however it is cut, and U+2028 ends no line", async () => {
    const lines = Buffer.from(`${call(7, "company", { name: "a\u2028é서" })}\n${call(8, "status")}\n`);
    for (const byte of lines) protocol.receive(Uint8Array.of(byte));
    await settled();
    expect(got).toEqual([["company", { name: "a\u2028é서" }], ["status", {}]]);
    expect(sent.map((m) => m.id)).toEqual([7, 8]);
  });

  it("can be several messages and a half, as text or as bytes, also with \\r\\n", async () => {
    const lines = `${call(1, "status")}\r\n\r\n${ping("two")}\n${call(0, "status")}\n`;
    protocol.receive(lines.slice(0, -5));
    await settled();
    expect(sent.map((m) => m.id)).toEqual(["two", 1]);
    protocol.receive(Buffer.from(lines.slice(-5)));
    await settled();
    expect(sent.map((m) => m.id)).toEqual(["two", 1, 0]);
  });

  it("is taken in proportion when one long message comes in many pieces", async () => {
    const links: string[] = [];
    expectProportion((megabytes) => {
      const link = "a".repeat(megabytes * 1_000_000);
      const line = `${call(links.push(link), "posting", { link })}\n`;
      return () => {
        for (let at = 0; at < line.length; at += 1_000) protocol.receive(line.slice(at, at + 1_000));
      };
    });
    await settled();
    expect(got.map(([, args]) => (args as { link: string }).link.length)).toEqual(links.map((link) => link.length));
    expect(got).toEqual(links.map((link) => ["posting", { link }]));
  });

  it.each([
    "{",
    "[]",
    `[${ping(1)}]`,
    "5",
    "null",
    '"ping"',
    "",
    "{}",
    '{"jsonrpc":"2.0","id":1,"result":{}}',
    '{"jsonrpc":"2.0","id":1,"error":{"code":1,"message":"x"}}',
    '{"jsonrpc":"2.0","method":"x"}',
    '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"status"}}',
    '{"jsonrpc":"2.0","id":null,"method":"ping"}',
    '{"jsonrpc":"2.0","id":{},"method":"ping"}',
    '{"jsonrpc":"2.0","id":1,"method":5}',
  ])("gets no answer when it is a notice, an answer or no message: %s", async (line) => {
    receive(line);
    await settled();
    expect(raw).toEqual([]);
    expect(got).toEqual([]);
    expect(say("ping")).toEqual({}); // The next message is read as always.
  });

  it("is never quoted in a note", () => {
    receive('{"link":"https://jobs.lever.co/OakLine/');
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toMatch(/link|lever|OakLine/i);
  });

  it("throws at nobody when the answer to it cannot be sent", () => {
    isClosed = true;
    for (const method of ["ping", "tools/list", "resources/list"]) receive(message({ id: 1, method }));
    expect(raw).toEqual([]);
    expect(logged).toHaveLength(3);
  });

  it("with an unknown method is refused by the protocol", () => {
    for (const method of ["resources/list", "constructor", "__proto__"]) {
      receive(message({ id: 1, method }));
      expect(sent.pop()).toEqual({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: expect.any(String) } });
    }
  });
});

describe("a call", () => {
  it("is answered with one line, also when the answer holds U+2028", async () => {
    answers = { text: "a\u2028b\u2029c\nd" };
    receive(call(1, "posting"));
    await settled();
    expect(raw).toHaveLength(1);
    expect(raw[0]).not.toMatch(/[\u2028\u2029\r\n]/);
    expect(sent[0]).toEqual({ jsonrpc: "2.0", id: 1, result: { content: [], structuredContent: answers } });
  });

  it.each([[{ name: "nothing" }], [{}], [{ name: 5, arguments: 5 }], [undefined], [5], [null]])(
    "is never answered with an error of the protocol, which would restart the helper: %j",
    async (params) => {
      receive(message({ id: 1, method: "tools/call", params }));
      await settled();
      expect(sent).toEqual([{ jsonrpc: "2.0", id: 1, result: expect.any(Object) }]); // The tools judge the name.
      expect(got).toEqual([[(params as any)?.name, (params as any)?.arguments ?? {}]]);
    },
  );

  it("that goes wrong outside its tool is answered too", async () => {
    answers = new Error("https://jobs.lever.co/OakLine");
    receive(call(1, "posting"));
    await settled();
    expect(sent).toMatchObject([{ id: 1, result: { isError: true, structuredContent: { outcome: "failed" } } }]);
    expect(JSON.stringify([sent, logged])).not.toContain("lever");
    expect(logged).toHaveLength(1);
  });

  it.each([
    ["the way out is closed", () => (isClosed = true)],
    ["it cannot be written as JSON", () => (answers = { count: 5n })],
  ])("leaves a note when its answer cannot be sent, because %s", async (_, breaks) => {
    const uncaught: unknown[] = [];
    const listen = (reason: unknown) => uncaught.push(reason);
    process.on("unhandledRejection", listen);
    try {
      breaks();
      receive(call(1, "posting"));
      await settled();
      await settled(); // Node reports a rejection that nobody has caught by then.
    } finally {
      process.off("unhandledRejection", listen);
    }
    expect(uncaught).toEqual([]);
    expect(raw).toEqual([]);
    expect(logged).toEqual([expect.stringMatching(/^\S.* failed: \w+ at \S.*$/)]);
    expect(logged[0]).not.toContain("lever");
    [isClosed, answers] = [false, { outcome: "ok" }];
    receive(call(1, "posting"));
    await settled();
    expect(sent).toMatchObject([{ id: 1, result: { structuredContent: { outcome: "ok" } } }]);
  });

  it("does not hold up a ping, and is not answered once its caller gave up", async () => {
    answers = null;
    receive(call(1, "still_open"));
    receive(call("1", "still_open"));
    receive(ping(2));
    expect(sent).toEqual([{ jsonrpc: "2.0", id: 2, result: {} }]);
    receive(cancel(1));
    await settled();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    expect(sent).toHaveLength(1);
    expect(logged).toEqual([]);
  });

  it("is not answered after a cancel, also when its tool answers all the same", async () => {
    receive(call(1, "company"));
    receive(cancel(1));
    await settled();
    expect(got).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it("can take the number of one that was given up", async () => {
    answers = null;
    receive(call(1, "still_open"));
    receive(cancel(1));
    receive(call(1, "still_open")); // before the first one is over
    await settled();
    receive(cancel(1));
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
  });

  it("can still be given up when it has the number of one that was under way and is over", async () => {
    receive(call(1, "status"));
    answers = null;
    receive(call(1, "still_open"));
    await settled();
    expect(sent).toHaveLength(1);
    receive(cancel(1));
    await settled();
    expect(signals.map((signal) => signal.aborted)).toEqual([false, true]);
    expect(sent).toHaveLength(1);
  });

  it.each([1, 2, "1", undefined, null, {}])("is not disturbed by a cancel of another one or of one that is over: %j", async (id) => {
    receive(call(1, "status"));
    await settled();
    answers = null;
    receive(call(3, "still_open"));
    receive(cancel(id));
    receive(message({ method: "notifications/cancelled" }));
    await settled();
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);
    expect(sent).toHaveLength(1);
  });
});
