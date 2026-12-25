import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "../../src/app/ErrorBoundary";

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
});
