import { describe, it, expect, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";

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

/** Opens the page of a column with a row for each date, "Row 1" and so on, and gives the heading of the column as it is by then. */
async function open([header, page, collection, field, build]: (typeof COLUMNS)[number], dates: unknown[]): Promise<() => HTMLElement> {
  const db = createFakeDb();
  await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
  for (const [i, date] of dates.entries()) await db.doc(`${collection}/r${i + 1}`).set({ ...build(`Row ${i + 1}`, `r${i + 1}`), [field]: date } as Record<string, unknown>);
  window.location.hash = `#/${page}`;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
  await screen.findByText("Row 1");
  return () => screen.getByRole("columnheader", { name: new RegExp(`^${header}`) });
}

/** A record from an import can hold a time with an offset. */
describe("a column with a date", () => {
  beforeEach(() => { localStorage.clear(); });

  it.each(COLUMNS)("%s of %s is ordered by the moment, with one that has no date last", async (...column) => {
    // The first and the third are the same moment. By the text, the second comes between them.
    const head = await open(column, ["2026-12-26T09:00:00+09:00", "2026-12-26T04:00:00.000Z", "2026-12-26T00:00:00.000Z", ""]);
    const inOrder = (direction: string) => {
      for (let n = 0; n < 2 && head().getAttribute("aria-sort") !== direction; n++) fireEvent.click(within(head()).getByRole("button"));
      return [head().getAttribute("aria-sort"), ...within(head().closest("table")!).getAllByText(/^Row \d$/).map((cell) => cell.textContent)];
    };
    expect(inOrder("ascending")).toEqual(["ascending", "Row 1", "Row 3", "Row 2", "Row 4"]);
    expect(inOrder("descending")).toEqual(["descending", "Row 2", "Row 1", "Row 3", "Row 4"]);
  });

  // A browser breaks a line at a hyphen, so in a narrow column a day would take two or three.
  it.each(COLUMNS)("in %s of %s, and in each column beside it, a cell that holds only a day stays in one piece", async (...column) => {
    const head = await open(column, ["2026-12-26"]);
    const name = screen.getByText("Row 1").closest("td")!, cells = [...name.closest("tr")!.cells];
    const mine = cells[[...head().closest("tr")!.cells].indexOf(head() as HTMLTableCellElement)];
    // A longer text may break, also one with a day in it.
    expect([mine.textContent, mine.style.whiteSpace]).toEqual(column[0] === "Next action" ? ["Ask again 2026-12-26", ""] : ["2026-12-26", "nowrap"]);
    expect(name.style.whiteSpace).toBe("");
    for (const cell of cells) if (/^\d{4}-\d\d-\d\d$/.test(cell.textContent!)) expect(cell.style.whiteSpace, cell.textContent!).toBe("nowrap");
  });

  // An import can have stored a sentence there. In one line it would push the other columns out of the window.
  it.each(COLUMNS)("in %s of %s, what is no day alone breaks as any other text", async (...column) => {
    const texts = ["met at the autumn career fair, then a call in early December", { at: "2026-12-26T09:00", tz: "Asia/Seoul" }, "2026-12-26, then 2026-12-29"];
    await open(column, texts);
    for (const [i, text] of texts.entries()) {
      const cells = [...screen.getByText(`Row ${i + 1}`).closest("tr")!.cells], shown = typeof text === "string" ? text : JSON.stringify(text);
      const mine = cells.find((cell) => cell.textContent!.endsWith(shown))!;
      expect([mine, ...mine.querySelectorAll<HTMLElement>("*")].map((el) => el.style.whiteSpace).join(""), shown).toBe("");
    }
  });

  it("a deadline that is no day breaks in its chip, and one that can be read has the look that it had", async () => {
    const texts = ["met at the autumn career fair, then a call in early December", "asap", { from: "2026-12-26" }, "2026-12"];
    const days: [string, string, string][] = [["2999-12-26", "2999-12-26 (Thu)", "chip chip-gray"], ["2026-09-01", "2026-09-01 (Tue)", "chip chip-red"], ["2999-12-26T09:00:00.000Z", "2999-12-26 (Thu) 04:00 EST", "chip chip-gray"]];
    const deadline = (title: string, id: string) => buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "saved" }, id, NOW);
    const wrapped = [...texts, ...days.map(([at]) => at)].map((at) => ({ at, tz: "America/Toronto", dateOnly: typeof at === "string" && !at.includes("T") }));
    // An import can also have stored the text alone, without a zone.
    const head = await open(["Deadline", "applications", "applications", "deadline", deadline], [...wrapped, "in spring"]);
    const at = [...head().closest("tr")!.cells].indexOf(head() as HTMLTableCellElement);
    const chips = [...wrapped, 0].map((_, i) => screen.getByText(`Row ${i + 1}`).closest("tr")!.cells[at].firstElementChild!);
    const text = (shown: string) => [shown, "chip chip-gray chip-text"];
    expect(chips.map((chip) => [chip.textContent, chip.className])).toEqual([
      ...texts.map((one) => text(typeof one === "string" ? one : JSON.stringify(one))), ...days.map(([, shown, look]) => [shown, look]), text("in spring"),
    ]);
  });

  it("a time with its zone breaks where the page shows it as it is stored", async () => {
    const time = "2026-12-26T09:00:00+09:00";
    for (const column of COLUMNS.filter(([header]) => header.startsWith("Last"))) {
      await open(column, [time]);
      expect(screen.getByText(time).closest("td")!.style.whiteSpace, column[0]).toBe("");
      cleanup();
    }
  });

  it("a day in Next action stays in one piece, alone and after a text, and the line breaks before it", async () => {
    const [column] = COLUMNS, bare = (title: string, id: string) => ({ ...column[4](title, id), nextAction: undefined });
    for (const build of [bare, column[4]]) for (const [day, look] of [["2999-12-26", "muted"], ["2026-09-01", "chip chip-red"]]) {
      await open([column[0], column[1], column[2], column[3], build], [day]);
      const date = screen.getByText(day);
      expect([date.style.whiteSpace, date.className, date.textContent]).toEqual(["nowrap", look, day]);
      expect(date.closest("td")!.textContent).toBe(build === bare ? ` ${day}` : `Ask again ${day}`); // the blank stands outside
      cleanup();
    }
  });

  it("a round without a time stays in one piece in When of Interviews, and one with a time breaks between its words", async () => {
    const round = (title: string, id: string) => buildInterview({ applicationId: title, roundTypeId: "system-design" }, id, NOW);
    const db = createFakeDb();
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    const times = [{ at: "2026-12-29", tz: "America/Toronto" }, { at: "2026-12-29T15:00:00.000Z", tz: "Asia/Seoul" }, "some day in 2027"];
    for (const [i, scheduledAt] of times.entries()) await db.doc(`interviews/r${i}`).set({ ...round("app_1", `r${i}`), scheduledAt } as unknown as Record<string, unknown>);
    window.location.hash = "#/interviews";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const table = await screen.findByRole("table"), cells = [...table.querySelectorAll("tbody tr")].map((row) => row.querySelector("td")!);
    expect(cells.map((cell) => [cell.textContent!.slice(0, 10), cell.style.whiteSpace]).sort()).toEqual([["2026-12-29", ""], ["2026-12-29", "nowrap"], ["some day i", ""]]);
    expect(cells.find((cell) => cell.style.whiteSpace)!.textContent).toMatch(/^2026-12-29 \(\S+\)$/);
  });
});
