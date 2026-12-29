import { expect, it, vi } from "vitest";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { browserTimeZone, defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildContact } from "../../src/domain/factories";
import { openStages, screenRate } from "../../src/domain/funnel";
import { splitBy, stageCounts } from "../../src/domain/stageCounts";
import type { Settings } from "../../src/domain/types";
import { Repository } from "../../src/store/repository";
import { createStore } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { deafDb } from "./deafDb";

/** The stored ranks that somebody has looked at. Each job has one of its own, from 1000 on. */
const looked: number[] = [];
vi.mock("../../src/domain/status", async (original) => {
  const real = await original<typeof import("../../src/domain/status")>();
  return { ...real, rankOf: (value: unknown) => { const rank = real.rankOf(value); if (rank >= 1000) looked.push(rank); return rank; } };
});

const NOW = "2026-09-11T00:00:00.000Z";

it("asks how far a job got again for none of 300 when a contact is saved, and for one when a job is changed, also as the list of them comes in again", async () => {
  const real = createFakeDb(), page = deafDb(real, ["applications"]), store = createStore(), repo = new Repository(page.db, store, () => NOW);
  const jobs = Array.from({ length: 300 }, (_, i) => buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: i % 2 ? "linkedin" : "referral", statusId: i % 3 ? "screening" : "applied", maxStageRank: 1000 + i }, `app_${i}`, NOW));
  real._load(JSON.parse(JSON.stringify({
    "settings/main": defaultSettings(browserTimeZone(), NOW), "profile/main": defaultProfile(NOW), "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "recruiter" }, "ct_1", NOW),
    ...Object.fromEntries(jobs.map((job) => [`applications/${job.id}`, job])),
  })));
  const sync = startSync(page.db, store, { homeTz: browserTimeZone(), now: () => NOW });
  await page.hear("applications");
  await sync.ready;
  /** What a page of figures asks for each time it is drawn: how many got to Screening, and the jobs that somebody had to look at. */
  const draw = () => {
    looked.length = 0;
    const { applications, settings } = store.getState(), apps = Object.values(applications), by = settings as Settings;
    const all = stageCounts(apps, openStages(by), by), groups = splitBy(apps, by, "channel", {});
    return [all.find((s) => s.id === "screening")?.got, groups.length, screenRate(apps, by)?.reached, looked.length];
  };
  expect([draw(), draw()]).toEqual([[200, 2, 200, 300], [200, 2, 200, 0]]);
  await repo.update("contacts", "ct_1", { notes: "Called back" });
  expect([store.getState().contacts.ct_1.notes, draw()]).toEqual(["Called back", [200, 2, 200, 0]]);
  await repo.changeStatus("app_0", "screening");
  expect([store.getState().applications.app_0.statusId, draw()]).toEqual(["screening", [201, 2, 201, 1]]);
  // The page hears of its own change, and once more of the same: each job in such a list is another object than before.
  for (let n = 0; n < 2; n++) {
    await page.hear("applications");
    expect(draw()).toEqual([201, 2, 201, 0]);
  }
  await real.doc("applications/app_3").update({ statusId: "interviewing" }); // in another window
  for (const asked of [1, 0]) {
    await page.hear("applications");
    expect([store.getState().applications.app_3.statusId, draw()]).toEqual(["interviewing", [202, 2, 202, asked]]);
  }
  sync.stop();
});
