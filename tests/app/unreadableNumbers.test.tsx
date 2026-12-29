import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { browserBox } from "../ui/browserBox";

const NOW = "2026-09-11T00:00:00.000Z";

/** A storage in which every number that has a box is text. In place of the weights, the days until a follow-up and the ranks
 * of the stages the page has the usual ones, so they say nothing. */
async function seeded() {
  const db = createFakeDb();
  const put = (path: string, doc: object) => db.doc(path).set(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
  const settings = defaultSettings("America/Toronto", NOW);
  const statuses = settings.pickLists.statuses.map((status) => ({ ...status, stageRank: "3rd" }));
  await put("settings/main", { ...settings, followUpCadenceDays: "7 days", priorityWeights: { desire: "high", fit: "high", likelihood: "low" }, pickLists: { ...settings.pickLists, statuses } });
  const pay = { min: "120k", max: "150k", currency: "CAD", period: "year" };
  await put("profile/main", { ...defaultProfile(NOW), salaryExpectations: Object.fromEntries(settings.pickLists.countries.map(({ id }) => [id, pay])) });
  await put("companies/co_1", buildCompany({ name: "Acme" }, "co_1", NOW));
  await put("applications/app_1", { ...buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW), comp: pay });
  await put("contacts/ct_1", { ...buildContact({ name: "Ada", relationshipId: "peer" }, "ct_1", NOW), followUpEveryDays: "30 days" });
  await put("interviews/iv_1", { ...buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW), durationMin: "one hour" });
  return db;
}

const USUAL = ["Follow-up cadence (days)", "Desire weight", "Fit weight", "Likelihood weight"];

describe("records with text where a number belongs", () => {
  it.each([
    ["#/profile", "profile/main"], ["#/applications/app_1", "applications/app_1"],
    ["#/contacts/ct_1", "contacts/ct_1"], ["#/interviews/iv_1", "interviews/iv_1"],
  ])("%s shows the text under each box, and keeps it when something is typed there and erased again", async (hash, path) => {
    const db = await seeded();
    const before = (await db.doc(path).get()).data();
    window.location.hash = hash;
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    await waitFor(() => expect(boxes()).not.toEqual([]));
    for (const input of boxes()) {
      const said = () => input.closest(".field")?.querySelector(".field-note")?.textContent;
      expect(said()).toMatch(/^Stored as "(120k|150k|30 days|one hour)", which this box cannot show\.$/);
      const box = browserBox(input);
      box.half("-");
      await box.blur();
      box.empty();
      await box.blur();
      box.whole("5");
      box.empty();
      await box.blur();
      expect(said()).toMatch(/^Stored as/);
    }
    await act(() => new Promise((done) => { setTimeout(done, 0); }));
    expect((await db.doc(path).get()).data()).toEqual(before);
  });

  it("Settings shows the usual number in each box, also as the rank of a stage, and stores none of them by that", async () => {
    const db = await seeded(), before = db._dump();
    window.location.hash = "#/settings";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const { statuses } = defaultSettings("America/Toronto", NOW).pickLists;
    await waitFor(() => expect(USUAL.map((label) => screen.getByLabelText<HTMLInputElement>(label).value)).toEqual(["7", "0.4", "0.35", "0.25"]));
    const ranks = () => statuses.map(({ id }) => screen.getByLabelText<HTMLInputElement>(`Rank ${id}`));
    const usual = statuses.map(({ stageRank }) => String(stageRank));
    expect(ranks().map(({ value }) => value)).toEqual(usual);
    for (const input of ranks()) {
      const box = browserBox(input);
      box.half("-");
      await box.blur();
      box.empty();
      await box.blur();
    }
    await act(() => new Promise((done) => { setTimeout(done, 0); }));
    expect([screen.queryByText(/^Stored as/), db._dump()]).toEqual([null, before]);
  });
});

/** An import can write a number as text. The rates, the weights and the days until a follow-up of Settings are used on other pages. */
describe("settings with a number written as text", () => {
  const usual = defaultSettings("America/Toronto", NOW);
  const own = { ...usual, fxRates: { USD: "1.36", KRW: " 0.001 ", EUR: "1,36" }, priorityWeights: { ...usual.priorityWeights, desire: "0.8" }, followUpCadenceDays: "10" };
  const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });
  const job = { companyId: "co_1", countryId: "CA", channelId: "linkedin", statusId: "applied", recruiterContactId: "ct_1" };

  it("count as that number on every page, and are stored as numbers with the next change of something else", async () => {
    const db = createFakeDb();
    db._load(JSON.parse(JSON.stringify({
      "settings/main": own, "companies/co_1": buildCompany({ name: "Fernway" }, "co_1", NOW),
      "applications/app_1": buildApplication({ ...job, title: "Baker", desire: 5, fit: 1, likelihood: 1, comp: { min: 100_000, currency: "USD", period: "year" } }, "app_1", NOW),
      "applications/app_2": buildApplication({ ...job, title: "Miller", comp: { max: 70_000_000, currency: "KRW", period: "year" } }, "app_2", NOW),
      // Eight days are past the usual seven, and not past ten.
      "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "recruiter", lastContactedAt: DateTime.now().setZone("America/Toronto").minus({ days: 8 }).toISODate() as string }, "ct_1", NOW),
    })) as Record<string, Record<string, unknown>>);
    window.location.hash = "#/applications/app_1";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const pay = async () => (await screen.findByText("In CAD")).parentElement?.textContent?.replace("CA$", "$");
    expect(await pay()).toBe("In CADfrom $136,000");
    // (0.8 * 5 + 0.35 + 0.25) of 5 * 1.4, where the usual weights give 52.
    expect([...document.querySelectorAll("tbody tr")].find((row) => row.textContent?.includes("Baker"))?.textContent).toContain("— 66");
    await go("#/applications/app_2");
    expect(await pay()).toBe("In CADup to $70,000");
    await go("#/contacts");
    expect([screen.getAllByText("Noor Haddad").length > 0, screen.queryByText("Follow up")]).toEqual([true, null]);
    await go("#/settings");
    expect(USUAL.map((label) => screen.getByLabelText<HTMLInputElement>(label).value)).toEqual(["10", "0.8", "0.35", "0.25"]);
    expect([...document.querySelectorAll(".table")[0].querySelectorAll("tr")].map((row) => row.textContent)).toEqual(["USD1.36Remove", "KRW0.001Remove"]);
    expect([screen.queryByText(/^Stored as/), db._dump()["settings/main"]]).toEqual([null, own]); // looking wrote nothing
    fireEvent.change(screen.getByLabelText("Home timezone"), { target: { value: "Asia/Seoul" } });
    await waitFor(() => expect(db._dump()["settings/main"].homeTz).toBe("Asia/Seoul"));
    expect(db._dump()["settings/main"]).toEqual({ ...usual, homeTz: "Asia/Seoul", fxRates: { USD: 1.36, KRW: 0.001 }, priorityWeights: { ...usual.priorityWeights, desire: 0.8 }, followUpCadenceDays: 10, updatedAt: expect.any(String) });
  });
});
