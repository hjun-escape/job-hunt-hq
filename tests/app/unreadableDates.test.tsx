import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";

const NOW = "2026-09-11T00:00:00.000Z";
const TZ = "America/Toronto";
const FUTURE = "2099-01-05T14:00:00.000Z";
const BAD: unknown[] = ["12/20/2026", "20.12.2026", 20261220, 1789000000000, null, { seconds: 1789000000 }];

/** One good record per collection, and one per kind of unreadable date with every date field holding it. */
async function open(hash: string) {
  const db = createFakeDb();
  const put = (path: string, doc: object) => db.doc(path).set(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
  await put("settings/main", defaultSettings(TZ, NOW));
  const workAuth = { CA: { status: "PGWP", needsSponsorship: null, formSentence: "", expiresAt: "12/20/2026" } };
  await put("profile/main", { ...defaultProfile(NOW), earliestStart: 20261220, workAuth });
  await put("companies/co_1", buildCompany({ name: "Acme" }, "co_1", NOW));
  // Not applied to yet: only then is a passed deadline listed at all.
  const application = { companyId: "co_1", countryId: "CA", channelId: "linkedin", statusId: "saved" };
  await put("applications/good", buildApplication({ ...application, title: "Good role", nextAction: "Call back", nextActionDue: "2020-01-02", recruiterContactId: "good" }, "good", NOW));
  await put("contacts/good", buildContact({ name: "Good contact", relationshipId: "recruiter", lastContactedAt: "2020-01-02" }, "good", NOW));
  await put("interviews/good", buildInterview({ applicationId: "good", roundTypeId: "coding", scheduledAt: { at: FUTURE, tz: TZ } }, "good", NOW));
  for (const [n, bad] of BAD.entries()) {
    const id = `bad${n}`;
    const base = { createdAt: bad, updatedAt: bad };
    await put(`companies/${id}`, { ...buildCompany({ name: `Company ${n}` }, id, NOW), ...base });
    await put(`applications/${id}`, {
      ...buildApplication({ ...application, title: `Role ${n}`, nextAction: "Follow up", recruiterContactId: id }, id, NOW), ...base,
      nextActionDue: bad, deadline: { at: bad, tz: "Asia/Seoul", dateOnly: n % 2 === 0 }, activity: [{ at: bad, type: "note", text: `Note ${n}` }],
    });
    await put(`contacts/${id}`, {
      ...buildContact({ name: `Contact ${n}`, relationshipId: n % 2 ? "referrer" : "reference" }, id, NOW), ...base, lastContactedAt: bad,
      referral: { status: "asked", askedAt: bad, submittedAt: bad }, reference: { usedInApplicationIds: [], consentAt: bad, lastNotifiedAt: bad },
    });
    await put(`interviews/${id}`, { ...buildInterview({ applicationId: id, roundTypeId: "coding" }, id, NOW), ...base, scheduledAt: { at: bad, tz: "Asia/Seoul" }, thankYouSentAt: bad });
    await put(`answers/${id}`, { ...buildAnswer({ kindId: "answer", title: `Answer ${n}` }, id, NOW), ...base });
    await put(`prep/${id}`, { ...buildPrep({ kindId: "coding", title: `Prep ${n}` }, id, NOW), ...base, lastAttemptedAt: bad });
    await put(`assets/${id}`, { ...buildAsset({ kindId: "resume", name: `Resume ${n}` }, id, NOW), ...base, file: { assetId: "f", fileName: "cv.pdf", sizeBytes: 1, contentType: "application/pdf", uploadedAt: bad } });
  }
  // Two more shapes of a broken deadline, and a closed application with a broken closing date.
  await put("applications/noAt", { ...buildApplication({ ...application, title: "No at" }, "noAt", NOW), deadline: { tz: TZ, dateOnly: true } });
  await put("applications/plain", { ...buildApplication({ ...application, title: "Plain text deadline" }, "plain", NOW), deadline: "2026-12-20" });
  await put("interviews/plain", { ...buildInterview({ applicationId: "plain", roundTypeId: "coding" }, "plain", NOW), scheduledAt: "2026-12-21T10:00" });
  await put("applications/closed", { ...buildApplication({ ...application, title: "Closed role", statusId: "rejected" }, "closed", NOW), closedAt: 20261220 });
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
  await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading…|Connecting to storage/));
  await act(() => new Promise((r) => setTimeout(r, 0)));
}

describe("records with dates that cannot be read", () => {
  // React reports a caught render error on the console; the assertions below say what matters.
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([
    ["#/", "Good role"],
    ["#/applications", "Good role"],
    ["#/applications?view=board", "Good role"],
    ["#/contacts", "Good contact"],
    ["#/interviews", "Good role"],
    ["#/companies", "Company 0"],
    ["#/assets", "Resume 0"],
    ["#/answers", "Answer 0"],
    ["#/prep", "Prep 0"],
    ["#/profile", "Work authorization"],
    ["#/applications/bad0", "Delete application"],
    ["#/applications/noAt", "Delete application"],
    ["#/applications/plain", "Delete application"],
    ["#/applications/closed", "Closed on 20261220"],
    ["#/contacts/bad2", "Delete contact"],
    ["#/contacts/bad5", "Delete contact"],
    ["#/interviews/bad0", "Delete round"],
    ["#/interviews/bad5", "Delete round"],
    ["#/assets/bad2", "Delete asset"],
    ["#/prep/bad5", "Delete prep item"],
  ])("%s still shows", async (hash, expected) => {
    await open(hash);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/could not be shown|Storage is unavailable/);
    expect(text).toContain(expected);
    expect(text).not.toMatch(/NaN|Invalid DateTime|null|undefined|\[object|native code/);
  });

  it("keeps the good entries on the dashboard and leaves the bad ones out", async () => {
    await open("#/");
    const links = (region: string) => within(screen.getByRole("region", { name: region })).queryAllByRole("link").map((a) => a.textContent);
    const words = (region: string) => screen.getByRole("region", { name: region }).textContent;
    expect(links("Due today")).toEqual(["Call back"]);
    expect([links("Due next"), words("Due next")]).toEqual([[], expect.stringContaining("6 with no date")]);
    expect([links("Interviews"), words("Interviews")]).toEqual([["Coding interview"], expect.stringContaining("Mon, Jan 5, 2099")]);
    expect(words("Easy to forget")).toContain("7 interviews with no time yet");
    // No date at all reads as "never contacted", which is a reason to follow up.
    expect(links("People to contact")).toEqual(["Contact 4", "Good contact"]);
  });

  it("shows the text that was stored, so it can be seen and fixed", async () => {
    await open("#/applications");
    const row = screen.getByText("Role 0").closest("tr") as HTMLElement;
    const next = within(row).getByText("12/20/2026", { selector: "span:not(.chip-gray)" });
    expect(next.className).toBe("muted");
    expect((screen.getByText("Role 2").closest("tr") as HTMLElement).textContent).toContain("Follow up 20261220");
  });

  it.each([
    ["#/applications", "2026-12-20"],
    ["#/applications?view=board", "2026-12-20"],
    ["#/applications/plain", "2026-12-20"],
    ["#/interviews", "2026-12-21T10:00"],
    ["#/interviews/plain", "2026-12-21T10:00"],
  ])("%s shows a deadline or time stored as bare text", async (hash, stored) => {
    await open(hash);
    const scope = document.querySelector<HTMLElement>("[role=dialog]") ?? document.body;
    expect(scope.textContent).toContain(stored);
  });

  it("shows an unreadable date as an empty date field with the stored text under it, ready for a new one", async () => {
    await open("#/contacts/bad0");
    const field = screen.getByLabelText("Last contacted") as HTMLInputElement;
    // The attribute too: a value the input refuses would be written again on every render, over a half-typed date.
    expect([field.value, field.getAttribute("value")]).toEqual(["", ""]);
    expect(field.closest(".field")?.textContent).toContain('Stored as "12/20/2026"');
    fireEvent.change(field, { target: { value: "2026-12-20" } });
    await waitFor(() => expect(screen.getAllByText("2026-12-20").length).toBeGreaterThan(0));
  });
});
