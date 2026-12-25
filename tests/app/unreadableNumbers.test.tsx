import { describe, it, expect } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { browserBox } from "../ui/browserBox";

const NOW = "2026-09-11T00:00:00.000Z";

/** A storage in which every number that has a box is text. */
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

describe("records with text where a number belongs", () => {
  it.each([
    ["#/settings", "settings/main"], ["#/profile", "profile/main"], ["#/applications/app_1", "applications/app_1"],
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
      expect(said()).toMatch(/^Stored as "(high|low|3rd|7 days|120k|150k|30 days|one hour)", which this box cannot show\.$/);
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
});
