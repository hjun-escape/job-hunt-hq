// @ts-check
// The language between the Claude app and the helper: MCP, one JSON message on each line.

import { StringDecoder } from "node:string_decoder";
import { FAILED, noteOn, TOOLS } from "./tools.mjs";

/** @import { createTools } from "./tools.mjs" */

/** The versions of MCP in which these few messages are the same, the newest first. */
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const UNKNOWN_METHOD = -32601;

/**
 * @param {object} options
 * @param {ReturnType<typeof createTools>} options.tools
 * @param {string} options.version the helper's own
 * @param {(line: string) => void} options.send takes one message, without the end of its line
 * @param {(line: string) => void} options.log takes notes for developers. None holds anything of a message.
 */
export function createProtocol({ tools, version, send, log }) {
  const decoder = new StringDecoder("utf8");
  /** The start of a line whose end has not come yet. */
  let begun = "";
  /** The calls under way, by the ids that the app gave them. @type {Map<unknown, AbortController>} */
  const running = new Map();

  /**
   * It never throws: nobody could do more about an answer that cannot be sent than to note it.
   * @param {string | number} id
   * @param {{ result: object } | { error: { code: number, message: string } }} answer
   */
  function reply(id, answer) {
    try {
      // JSON allows these two signs as they are, but some programs end a line at them.
      const line = JSON.stringify({ jsonrpc: "2.0", id, ...answer });
      send(line.replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029"));
    } catch (error) {
      log(noteOn("sending an answer", error));
    }
  }

  /** @param {any} params */
  function greeting(params) {
    const asked = params?.protocolVersion;
    return {
      protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: "job-hunt-hq-helper", version },
    };
  }

  /**
   * What the app hears at once, or nothing for a method that the helper does not know.
   * @param {string} method
   * @param {any} params
   */
  function resultOf(method, params) {
    if (method === "initialize") return greeting(params);
    if (method === "ping") return {};
    if (method === "tools/list") return { tools: TOOLS };
  }

  /**
   * It never rejects: a rejection that nobody catches would end the helper. And only a cancelled call stays without an
   * answer, because the app waits for each.
   * @param {string | number} id
   * @param {any} params
   */
  async function callTool(id, params) {
    const caller = new AbortController();
    running.set(id, caller);
    let result;
    try {
      result = await tools.call(params?.name, params?.arguments ?? {}, caller.signal);
    } catch (error) {
      if (!caller.signal.aborted) log(noteOn("tools/call", error));
      result = FAILED;
    }
    if (caller.signal.aborted) return;
    if (running.get(id) === caller) running.delete(id); // Else its number belongs to a later call, still under way.
    reply(id, { result });
  }

  /** @param {unknown} id */
  function cancel(id) {
    running.get(id)?.abort();
    running.delete(id); // Its number is free for another call, even before this one is over.
  }

  /** @param {string} line */
  function read(line) {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      log("A line was no message.");
      return;
    }
    const { id, method, params } = Object(message);
    if (method === "notifications/cancelled") return cancel(params?.requestId);
    // Everything else without an id is a notice, and everything without a method is an answer. Neither gets one.
    if (typeof method !== "string" || (typeof id !== "string" && typeof id !== "number")) return;
    if (method === "tools/call") return void callTool(id, params);
    const result = resultOf(method, params);
    reply(id, result ? { result } : { error: { code: UNKNOWN_METHOD, message: "The helper does not know this method." } });
  }

  return {
    /**
     * Takes in what the app has written, however it is cut. Node's `readline` would not do: it also ends a line at
     * U+2028, which can stand in a message as it is.
     * @param {string | Uint8Array} chunk
     */
    receive(chunk) {
      const [first, ...others] = (typeof chunk === "string" ? chunk : decoder.write(chunk)).split("\n");
      begun += first;
      for (const next of others) {
        const line = begun;
        begun = next;
        read(line);
      }
    },
  };
}
