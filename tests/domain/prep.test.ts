import { describe, it, expect } from "vitest";
import { buildPrep } from "../../src/domain/factories";
import { allPatterns, filterPrep, logAttempt } from "../../src/domain/prep";

const NOW = "2026-09-11T00:00:00.000Z";
const items = [
  buildPrep({ kindId: "coding", title: "Two Sum", patterns: ["hash map"], difficulty: "easy", companyTags: ["Shopify"] }, "pr_1", NOW),
  buildPrep({ kindId: "coding", title: "LRU Cache", patterns: ["hash map", "linked list"], difficulty: "medium" }, "pr_2", NOW),
  buildPrep({ kindId: "system-design", title: "Rate limiter", patterns: ["distributed"], difficulty: null }, "pr_3", NOW),
];
const f = { text: "", kindId: "", pattern: "", difficulty: "" };

describe("prep domain", () => {
  it("filters by text (title, patterns, company tags), kind, pattern and difficulty", () => {
    expect(filterPrep(items, { ...f, text: "shopify" }).map((p) => p.id)).toEqual(["pr_1"]);
    expect(filterPrep(items, { ...f, kindId: "system-design" }).map((p) => p.id)).toEqual(["pr_3"]);
    expect(filterPrep(items, { ...f, pattern: "hash map" }).map((p) => p.id)).toEqual(["pr_1", "pr_2"]);
    expect(filterPrep(items, { ...f, difficulty: "medium" }).map((p) => p.id)).toEqual(["pr_2"]);
  });
  it("lists unique patterns sorted", () => {
    expect(allPatterns(items)).toEqual(["distributed", "hash map", "linked list"]);
  });
  it("finds an item by its patterns and company tags, and lists the patterns, whatever is stored in their place", () => {
    const odd = [undefined, null, "BFS", ["hash map", 5, null, ""]].map((held, i) => ({ ...items[2], id: `t${i}`, patterns: held as never, companyTags: held as never }));
    const ids = (part: Partial<typeof f>) => filterPrep(odd, { ...f, ...part }).map((p) => p.id);
    expect(allPatterns(odd)).toEqual(["5", "BFS", "hash map"]);
    expect([ids({ pattern: "BFS" }), ids({ pattern: "5" }), ids({ pattern: "B" }), ids({ text: "bfs" }), ids({ text: "hash" })]).toEqual([["t2"], ["t3"], [], ["t2"], ["t3"]]);
  });
  it("logs an attempt", () => {
    expect(logAttempt(items[0], "2026-09-13")).toEqual({ attempts: 1, lastAttemptedAt: "2026-09-13" });
  });
  it.each([undefined, null, "often", {}, []])("counts from 0 when %j is stored for the attempts", (attempts) => {
    expect(logAttempt({ ...items[0], attempts: attempts as never }, "2026-09-13").attempts).toBe(1);
  });
});
