import { describe, it, expect, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildPrep } from "../../src/domain/factories";

const NOW = "2026-09-11T00:00:00.000Z";

/** Every column with a date but Deadline and When, which have their own tests: the page, the field, and a record that holds it. */
const COLUMNS: [string, string, string, string, (name: string, id: string) => object][] = [
  ["Next action", "applications", "applications", "nextActionDue", (title, id) => buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "saved", nextAction: "Ask again" }, id, NOW)],
  ["Updated", "applications", "applications", "updatedAt", (title, id) => buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "saved" }, id, NOW)],
  ["Last contacted", "contacts", "contacts", "lastContactedAt", (name, id) => buildContact({ name, relationshipId: "peer" }, id, NOW)],
  ["Last attempted", "prep", "prep", "lastAttemptedAt", (title, id) => buildPrep({ kindId: "coding", title }, id, NOW)],
  ["Updated", "prep", "prep", "updatedAt", (title, id) => buildPrep({ kindId: "coding", title }, id, NOW)],
  ["Updated", "companies", "companies", "updatedAt", (name, id) => buildCompany({ name }, id, NOW)],
  ["Updated", "assets", "assets", "updatedAt", (name, id) => buildAsset({ kindId: "resume", name }, id, NOW)],
  ["Updated", "answers", "answers", "updatedAt", (title, id) => buildAnswer({ kindId: "answer", title }, id, NOW)],
];

/** A record from an import can hold a time with an offset. */
describe("a column with a date", () => {
  beforeEach(() => { localStorage.clear(); });

  it.each(COLUMNS)("%s of %s is ordered by the moment, with one that has no date last", async (header, page, collection, field, build) => {
    const db = createFakeDb();
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    // The first and the third are the same moment. By the text, the second comes between them.
    const dates = { "1": "2026-12-26T09:00:00+09:00", "2": "2026-12-26T04:00:00.000Z", "3": "2026-12-26T00:00:00.000Z", "4": "" };
    for (const [n, date] of Object.entries(dates)) await db.doc(`${collection}/r${n}`).set({ ...build(`Row ${n}`, `r${n}`), [field]: date } as Record<string, unknown>);
    window.location.hash = `#/${page}`;
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    await screen.findByText("Row 1");
    const head = () => screen.getByRole("columnheader", { name: new RegExp(`^${header}`) });
    const inOrder = (direction: string) => {
      for (let n = 0; n < 2 && head().getAttribute("aria-sort") !== direction; n++) fireEvent.click(within(head()).getByRole("button"));
      return [head().getAttribute("aria-sort"), ...within(head().closest("table")!).getAllByText(/^Row \d$/).map((cell) => cell.textContent)];
    };
    expect(inOrder("ascending")).toEqual(["ascending", "Row 1", "Row 3", "Row 2", "Row 4"]);
    expect(inOrder("descending")).toEqual(["descending", "Row 2", "Row 1", "Row 3", "Row 4"]);
  });
});
