import { describe, it, expect, vi, afterEach } from "vitest";
import { StrictMode } from "react";
import { act, render, screen } from "@testing-library/react";
import { ToastProvider } from "../../src/ui/Toast";
import { handOver } from "../../src/ui/typedText";
import { NothingSaved, useSaver } from "../../src/ui/useSaver";

let latestRun: ((fn: () => Promise<unknown>) => Promise<boolean>) | null = null;

function Harness() {
  const { status, run } = useSaver();
  latestRun = run;
  return <span data-testid="status">{status}</span>;
}

afterEach(() => {
  vi.useRealTimers();
  latestRun = null;
});

describe("useSaver", () => {
  it("keeps a later failure visible even when an earlier success timer is pending", async () => {
    vi.useFakeTimers();
    render(<ToastProvider><Harness /></ToastProvider>);
    await act(async () => { await latestRun!(async () => undefined); });
    expect(screen.getByTestId("status").textContent).toBe("saved");
    await act(async () => { await latestRun!(async () => { throw new Error("boom"); }); });
    expect(screen.getByTestId("status").textContent).toBe("failed");
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(screen.getByTestId("status").textContent).toBe("failed");
  });

  it("shows neither a success nor a failure when nothing was left to save", async () => {
    const { container } = render(<ToastProvider><Harness /></ToastProvider>);
    let saved = true;
    await act(async () => { saved = await latestRun!(async () => { throw new NothingSaved(); }); });
    expect(saved).toBe(false);
    expect(screen.getByTestId("status").textContent).toBe("idle");
    expect(container.querySelector(".toast")).toBeNull();
  });

  /** Several saves in one place, each of which ends when the test says so. */
  const start = (isFollowed = false) => {
    let end!: (why?: Error) => Promise<void>;
    const save = () => latestRun!(() => new Promise<void>((done, fail) => { end = (why) => act(async () => { if (why) fail(why); else done(); }); }));
    act(() => { void (isFollowed ? handOver({ giveBack: () => ({ text: "", message: "", isFollowed: true }) }, save) : save()); });
    return end;
  };
  const status = () => screen.getByTestId("status").textContent, full = () => new Error("Storage is full.");

  it.each<[string, () => Error]>([["the storage was full", full], ["nothing was left to save", () => new NothingSaved("The entry is gone.")]])("goes on with the other saves when a choice fails that a newer one has followed, because %s, and is empty where there is none", async (_, why) => {
    render(<ToastProvider><Harness /></ToastProvider>);
    const [one, two] = [start(true), start()];
    await one(why());
    expect(status()).toBe("saving");
    await two();
    expect(status()).toBe("saved");
    await start(true)(why());
    expect([status(), messages()]).toEqual(["idle", []]);
  });

  it.each<[string, Error | undefined]>([["saved", undefined], ["failed", full()]])("still says %s of another save when an earlier choice fails after that, which a newer one has followed", async (says, why) => {
    render(<ToastProvider><Harness /></ToastProvider>);
    const [one, two] = [start(true), start()];
    await two(why);
    await one(full());
    expect(status()).toBe(says);
  });

  const messages = () => [...document.querySelectorAll(".toast p")].map((message) => message.textContent);

  it("says each time that nothing was saved when a save fails with something that is no error", async () => {
    render(<ToastProvider><Harness /></ToastProvider>);
    const refusal = { code: "invalid_argument", message: "bad" }, all = [refusal, refusal, "full", undefined];
    for (const [i, why] of all.entries()) {
      let saved = true;
      await act(async () => { saved = await latestRun!(() => Promise.reject(why)); });
      expect([saved, screen.getByTestId("status").textContent, messages()]).toEqual([false, "failed", Array(i + 1).fill("Could not save.")]);
    }
  });

  it("says the same once of a refusal that several saves fail with, also with a text in it, and what differs by itself", async () => {
    render(<ToastProvider><Harness /></ToastProvider>);
    const why = new Error("Changed elsewhere.");
    const fail = (label: string, text: string) => act(async () => { await handOver({ giveBack: () => ({ label, text }) }, () => latestRun!(async () => { throw why; })); });
    for (const [label, text] of [["City", "Rome"], ["City", "Rome"], ["City", "Lima"], ["Team", "Rome"], ["City", ""], ["Team", ""]]) await fail(label, text);
    expect(messages()).toEqual([...[["City", "Rome"], ["City", "Lima"], ["Team", "Rome"]].map(([label, text]) => `Changed elsewhere. What you typed in "${label}": "${text}".`), "Changed elsewhere."]);
  });

  /** What happens, and what the indicator says after each start and each end. At last, 1.5 seconds pass. */
  it.each<[string, (begin: typeof start) => Promise<unknown>, string[]]>([
    ["saved, when all of them are", async (begin) => { const [a, b] = [begin(), begin()]; await a(); await b(); }, ["saving", "saving", "saving", "saved", "idle"]],
    ["failed, when the last one is refused", async (begin) => { const [a, b] = [begin(), begin()]; await a(); await b(full()); }, ["saving", "saving", "saving", "failed", "failed"]],
    ["saved, when one was refused that a newer choice has followed", async (begin) => { const [a, b, c] = [begin(), begin(true), begin()]; await a(); await b(full()); await c(); }, ["saving", "saving", "saving", "saving", "saving", "saved", "idle"]],
    ["failed, when one was refused that nothing has followed", async (begin) => { const [a, b] = [begin(), begin()]; await a(full()); await b(); }, ["saving", "saving", "failed", "failed", "failed"]],
    ["saved, when they press again after a refusal", async (begin) => { await begin()(full()); await begin()(); }, ["saving", "failed", "saving", "saved", "idle"]],
    ["saved, when they press again after a refusal, while another one is on its way", async (begin) => { const [a, b] = [begin(), begin()]; await a(full()); const c = begin(); await b(); await c(); }, ["saving", "saving", "failed", "saving", "saving", "saved", "idle"]],
    ["nothing, when one was refused that a newer choice has followed, and that finds nothing left to write to", async (begin) => { const [a, b] = [begin(true), begin()]; await a(full()); await b(new NothingSaved()); }, ["saving", "saving", "saving", "idle", "idle"]],
    ["saved, when the last one finds nothing left to write to", async (begin) => { const [a, b] = [begin(), begin()]; await a(); await b(new NothingSaved()); }, ["saving", "saving", "saving", "saved", "idle"]],
    ["saved, when one is before another begins, and the rest find nothing left to write to", async (begin) => { const [a, b] = [begin(), begin()]; await a(); const c = begin(); for (const end of [b, c]) await end(new NothingSaved()); }, ["saving", "saving", "saving", "saving", "saving", "saved", "idle"]],
    ["nothing, when the last one finds nothing left to write to and says so", async (begin) => { const [a, b] = [begin(), begin()]; await a(); await b(new NothingSaved("The entry is gone.")); }, ["saving", "saving", "saving", "idle", "idle"]],
    ["nothing, when the first one finds nothing left to write to and says so", async (begin) => { const [a, b] = [begin(), begin()]; await a(new NothingSaved("The entry is gone.")); await b(); }, ["saving", "saving", "saving", "idle", "idle"]],
    ["saved, when one begins after such a message, while another is on its way", async (begin) => { const [a, b] = [begin(), begin()]; await a(new NothingSaved("The entry is gone.")); const c = begin(); await c(); await b(new NothingSaved()); }, ["saving", "saving", "saving", "saving", "saving", "saved", "idle"]],
    ["saved, when an older one lands after such a message and a new start, and the new one finds nothing left to write to", async (begin) => { const [a, b] = [begin(), begin()]; await a(new NothingSaved("The entry is gone.")); const c = begin(); await b(); await c(new NothingSaved()); }, ["saving", "saving", "saving", "saving", "saving", "saved", "idle"]],
    ["nothing, when one was saved before such a message, and what begins after that finds nothing", async (begin) => { const [a, b, c] = [begin(), begin(), begin()]; await a(); await b(new NothingSaved("The entry is gone.")); const d = begin(); for (const end of [c, d]) await end(new NothingSaved()); }, [...Array(7).fill("saving"), "idle", "idle"]],
    ["nothing, when one was saved after such a message, and what begins after that finds nothing", async (begin) => { const [a, b, c] = [begin(), begin(), begin()]; await a(new NothingSaved("The entry is gone.")); await b(); const d = begin(); for (const end of [c, d]) await end(new NothingSaved()); }, [...Array(7).fill("saving"), "idle", "idle"]],
    ["saved, when one that a newer choice has followed finds nothing left to write to", async (begin) => { const [a, b, c] = [begin(), begin(true), begin()]; await a(); await b(new NothingSaved("The entry is gone.")); await c(new NothingSaved()); }, ["saving", "saving", "saving", "saving", "saving", "saved", "idle"]],
    ["nothing, when the only one after a saved one finds nothing left to write to", async (begin) => { await begin()(); await begin()(new NothingSaved()); }, ["saving", "saved", "saving", "idle", "idle"]],
  ])("says one word at the end of several saves: %s", async (_, saves, then) => {
    vi.useFakeTimers();
    render(<ToastProvider><Harness /></ToastProvider>);
    const said: (string | null)[] = [];
    await saves((isFollowed) => {
      const end = start(isFollowed);
      said.push(status());
      return async (why) => { await end(why); said.push(status()); };
    });
    await act(async () => { vi.advanceTimersByTime(1499); });
    expect([status(), said]).toEqual([said.at(-1), then.slice(0, -1)]);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(status()).toBe(then.at(-1));
  });

  /** How a save can end. The first of these that is among several ends is what the indicator says after the last one. */
  const ENDS: [string, (() => Error) | undefined, string][] = [
    ["refused", full, "failed"],
    ["told that nothing was left", () => new NothingSaved("The entry is gone."), "idle"],
    ["saved", undefined, "saved"],
    ["nothing left", () => new NothingSaved(), "idle"],
    ["refused and followed", full, "idle"],
  ];
  it.each([2, 3])("says the same word at the end of %i saves in whatever order they end", async (count) => {
    let orders: (typeof ENDS)[] = [[]];
    for (let n = 0; n < count; n++) orders = orders.flatMap((order) => ENDS.map((end) => [...order, end]));
    const said: string[] = [], then: string[] = [];
    for (const order of orders) {
      const { unmount } = render(<ToastProvider><Harness /></ToastProvider>), all = order.map(([how]) => how).join(", ");
      const words: (string | null)[] = [];
      for (const [n, end] of order.map(([how]) => start(how === "refused and followed")).entries()) { await end(order[n]![1]?.()); words.push(status()); }
      said.push(`${all}: ${words.join(" ")}`);
      const until = order.slice(0, -1).map((_, n) => (order.slice(0, n + 1).some(([how]) => how === "refused") ? "failed" : "saving"));
      then.push(`${all}: ${[...until, ENDS.find((end) => order.includes(end))![2]].join(" ")}`);
      unmount();
    }
    expect(said).toEqual(then);
  });

  it("leaves no timer behind when it goes, whether the save has landed by then or lands later", async () => {
    vi.useFakeTimers();
    for (const first of [true, false]) {
      const { unmount } = render(<StrictMode><ToastProvider><Harness /></ToastProvider></StrictMode>);
      let land = () => {};
      await act(async () => { void latestRun!(() => new Promise<void>((done) => { land = done; })); });
      const landed = () => act(async () => { land(); });
      if (first) { await landed(); expect(vi.getTimerCount()).toBe(1); }
      unmount();
      if (!first) await landed();
      expect([first, vi.getTimerCount()]).toEqual([first, 0]);
    }
  });

  it("returns to idle after a success", async () => {
    vi.useFakeTimers();
    render(<ToastProvider><Harness /></ToastProvider>);
    await act(async () => { await latestRun!(async () => undefined); });
    expect(screen.getByTestId("status").textContent).toBe("saved");
    await act(async () => { vi.advanceTimersByTime(1600); });
    expect(screen.getByTestId("status").textContent).toBe("idle");
  });
});
