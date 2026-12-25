import { describe, it, expect } from "vitest";
import { useLayoutEffect } from "react";
import { act, renderHook } from "@testing-library/react";
import { parseHash, useRoute } from "../../src/app/router";

describe("parseHash", () => {
  it("parses empty and root hashes to the dashboard", () => {
    expect(parseHash("")).toMatchObject({ path: "/", parts: [] });
    expect(parseHash("#/")).toMatchObject({ path: "/", parts: [] });
  });
  it("splits parts and query", () => {
    const r = parseHash("#/applications/app_1?tab=notes");
    expect(r.parts).toEqual(["applications", "app_1"]);
    expect(r.path).toBe("/applications/app_1");
    expect(r.query.get("tab")).toBe("notes");
  });
  it("keeps a malformed percent-escape as raw text instead of throwing", () => {
    expect(() => parseHash("#/applications/%E0")).not.toThrow();
    expect(parseHash("#/applications/%E0").parts).toEqual(["applications", "%E0"]);
  });
});

describe("useRoute", () => {
  /** What a click on a link does, with the event at once and not a moment later. */
  const go = (hash: string) => {
    window.history.replaceState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };

  it("follows an address that changes once the page is there, but before its effects have run", () => {
    go("#/contacts");
    const { result } = renderHook(() => {
      const route = useRoute();
      useLayoutEffect(() => go("#/prep"), []);
      return route;
    });
    expect(result.current.path).toBe("/prep");
    act(() => go("#/assets"));
    expect(result.current.path).toBe("/assets");
  });
});
