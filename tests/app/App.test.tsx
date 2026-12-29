import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { absentCapabilities } from "../../src/capabilities/types";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { app } from "../domain/made";

describe("App", () => {
  it("renders read-only with a banner when db is absent", async () => {
    render(<App capabilities={absentCapabilities()} />);
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toMatch(/unavailable/i);
    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
  });

  it("connects to a db and shows the dashboard without a banner", async () => {
    const db = createFakeDb();
    await db.doc("applications/Fernway").set({ ...app("Fernway", "applied") });
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    // The heading is that of the app itself. Only the page has this part, and only once the application has arrived.
    expect(within(await screen.findByRole("region", { name: "Applications by stage" })).getByText("1 open.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("marks the active nav item with aria-current", async () => {
    const caps = { ...absentCapabilities(), db: Promise.resolve(createFakeDb()) };
    window.location.hash = "#/";
    render(<App capabilities={caps} />);
    await screen.findByRole("heading", { name: "Today" });
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Applications" }).getAttribute("aria-current")).toBeNull();
  });

  it("hides the private pages from a viewer who cannot edit", async () => {
    const caps = { ...absentCapabilities(), db: Promise.resolve(createFakeDb()), user: Promise.resolve({ canEdit: async () => false }) };
    window.location.hash = "#/";
    render(<App capabilities={caps} />);
    await screen.findByRole("heading", { name: "Today" });
    for (const name of ["Contacts", "Assets", "Answers", "Profile"]) expect(screen.queryByRole("link", { name })).toBeNull();
    expect(screen.getByRole("link", { name: "Applications" })).toBeTruthy();
    window.location.hash = "#/contacts";
    expect(await screen.findByRole("heading", { name: "This page is hidden from you" })).toBeTruthy();
  });

  it("shows the private pages to an editor", async () => {
    const caps = { ...absentCapabilities(), db: Promise.resolve(createFakeDb()), user: Promise.resolve({ canEdit: async () => true }) };
    window.location.hash = "#/";
    render(<App capabilities={caps} />);
    await screen.findByRole("heading", { name: "Today" });
    for (const name of ["Contacts", "Assets", "Answers", "Profile"]) expect(screen.getByRole("link", { name })).toBeTruthy();
  });
});
