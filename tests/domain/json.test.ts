// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sameJson } from "../../src/domain/json";

describe("sameJson", () => {
  it.each<[string, unknown, unknown]>([
    ["the same names in another order", { a: 1, b: { c: [1, { d: null }] } }, { b: { c: [1, { d: null }] }, a: 1 }],
    ["a name that holds nothing and one that is missing", { a: 1, b: undefined }, { a: 1 }],
    ["empty lists", [], []],
  ])("takes %s for the same", (_, a, b) => {
    expect([sameJson(a, b), sameJson(b, a)]).toEqual([true, true]);
  });

  it.each<[string, unknown, unknown]>([
    ["a list in another order", [1, 2], [2, 1]],
    ["a longer list", [1], [1, 2]],
    ["a list and an object", [], {}],
    ["a number and its text", { a: 1 }, { a: "1" }],
    ["null and an object", null, {}],
    ["another name with nothing in it", { a: undefined, b: 1 }, { a: 1, b: undefined }],
    ["something that every object has", { toString: 1 }, { x: 1 }],
  ])("tells %s apart", (_, a, b) => {
    expect([sameJson(a, b), sameJson(b, a)]).toEqual([false, false]);
  });
});
