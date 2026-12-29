import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "../../src/app/ErrorBoundary";
import { PAGES } from "../../src/app/routes";
import { app, now } from "../domain/made";
import { go, openAt, travel } from "./openAt";

describe("ErrorBoundary", () => {
  it("says what happened without blaming storage, and offers a reload", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = (): never => { throw new Error("boom"); };
    try {
      render(<ErrorBoundary><Broken /></ErrorBoundary>);
    } finally {
      log.mockRestore();
    }
    expect(screen.getByRole("alert").textContent?.trim()).toBe("Something went wrong and this page could not be shown. Everything you already saved is still there.");
    expect(screen.getByRole("button", { name: "Reload the page" })).toBeTruthy();
  });
  it("lets the next page be shown again when the address changes, and says so again where that one breaks too", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {}), broken = () => screen.queryAllByText(/^Something went wrong/).length;
    PAGES.broken = () => { throw new Error("boom"); };
    try {
      await openAt(now, { hash: "#/applications", apps: [app("Fernway")] });
      await go("#/broken"); expect(broken()).toBe(1);
      await go("#/broken/too"); expect(broken()).toBe(1);
      await travel(-2); expect([broken(), screen.getAllByText("Fernway").length]).toEqual([0, 1]);
    } finally {
      delete PAGES.broken;
      log.mockRestore();
      vi.useRealTimers();
    }
  });
  it("is not needed at an address that has the name of something built into JavaScript", async () => {
    await openAt(now, { hash: "#/constructor" });
    expect(screen.getByRole("heading", { name: "Nothing at /constructor" })).toBeTruthy();
    for (const [list, title] of [["applications", "Application"], ["companies", "Company"], ["contacts", "Contact"], ["interviews", "Round"], ["assets", "Asset"], ["answers", "Answer"], ["prep", "Prep item"]]) {
      await go(`#/${list}/constructor`); expect(screen.getByRole("dialog").textContent).toMatch(`${title} not found`);
    }
    vi.useRealTimers();
  });
});
