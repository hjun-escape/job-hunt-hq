import { describe, it, expect } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";
import { heldDb } from "../store/gatedDb";

const NOW = "2026-09-11T00:00:00.000Z";
type Db = ReturnType<typeof createFakeDb>;
const put = (db: Db, path: string, doc: object) => db.doc(path).set(doc as unknown as Record<string, unknown>);
const app = (id: string, title: string) => buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "applied" }, id, NOW);

async function seeded(): Promise<Db> {
  const db = createFakeDb();
  await put(db, "settings/main", defaultSettings("America/Toronto", NOW));
  await put(db, "profile/main", defaultProfile(NOW));
  await put(db, "companies/co_1", buildCompany({ name: "Acme" }, "co_1", NOW));
  await put(db, "companies/co_2", buildCompany({ name: "Globex" }, "co_2", NOW));
  await put(db, "applications/app_1", app("app_1", "Backend Engineer"));
  await put(db, "applications/app_2", app("app_2", "Data Engineer"));
  for (const n of ["1", "2"]) {
    await put(db, `interviews/iv_${n}`, buildInterview({ applicationId: `app_${n}`, roundTypeId: "coding" }, `iv_${n}`, NOW));
    await put(db, `assets/as_${n}`, buildAsset({ kindId: "resume", name: `Resume ${n}` }, `as_${n}`, NOW));
    await put(db, `answers/an_${n}`, buildAnswer({ kindId: "answer", title: `Answer ${n}` }, `an_${n}`, NOW));
    await put(db, `prep/pr_${n}`, buildPrep({ kindId: "coding", title: `Prep ${n}` }, `pr_${n}`, NOW));
    await put(db, `contacts/ct_${n}`, buildContact({ name: `Contact ${n}`, relationshipId: "peer" }, `ct_${n}`, NOW));
  }
  return db;
}
/** A plain selector: role queries are slow on a drawer that lists every time zone. */
const drawer = () => document.querySelector<HTMLElement>("[role=dialog]");
const show = async (db: DB, hash: string) => {
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
  await waitFor(() => expect(drawer()?.contains(document.activeElement)).toBe(true));
};
const read = async (db: Db, path: string) => (await db.doc(path).get()).data() as Record<string, unknown>;
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe("typing while a save is on its way", () => {
  it("keeps what was typed after Enter when the save lands, and saves it on blur", async () => {
    const db = await seeded();
    const slow = heldDb(db);
    await show(slow.db, "#/contacts/ct_1");
    const title = input("Title");
    fireEvent.change(title, { target: { value: "Recruiter " } });
    fireEvent.keyDown(title, { key: "Enter" });
    fireEvent.change(title, { target: { value: "Recruiter, Search" } });
    await act(slow.release);
    expect((await read(db, "contacts/ct_1")).title).toBe("Recruiter");
    expect(title.value).toBe("Recruiter, Search");
    fireEvent.blur(title);
    await act(slow.release);
    expect((await read(db, "contacts/ct_1")).title).toBe("Recruiter, Search");
    expect(title.value).toBe("Recruiter, Search");
  });
});

describe("picking dates while a save is on its way", () => {
  const dates: [string, string, string, (doc: Record<string, unknown>) => unknown][] = [
    ["contacts/ct_1", "Last contacted", "#/contacts/ct_1", (d) => d.lastContactedAt],
    ["interviews/iv_1", "Thank-you sent on", "#/interviews/iv_1", (d) => d.thankYouSentAt],
  ];
  it.each(dates)("%s %s keeps the newer date and stores both in turn", async (path, label, hash, stored) => {
    const db = await seeded();
    const slow = heldDb(db);
    await show(slow.db, hash);
    const date = input(label);
    fireEvent.change(date, { target: { value: "2026-10-01" } });
    fireEvent.change(date, { target: { value: "2026-10-12" } });
    expect(date.value).toBe("2026-10-12");
    await act(slow.release);
    expect(stored(await read(db, path))).toBe("2026-10-01");
    expect(date.value).toBe("2026-10-12");
    await act(slow.release);
    expect(stored(await read(db, path))).toBe("2026-10-12");
    expect(date.value).toBe("2026-10-12");
  });
});

describe("profile rows", () => {
  it("does not put older text back when the first of two saves of one cell lands", async () => {
    const db = await seeded();
    await put(db, "profile/main", { ...defaultProfile(NOW), phones: [{ label: "Home", value: "" }] });
    const slow = heldDb(db);
    window.location.hash = "#/profile";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(slow.db) }} />);
    const cell = (await screen.findByLabelText("Phone numbers 1 Label")) as HTMLInputElement;
    for (const value of ["Work", "Work, daytime"]) {
      fireEvent.change(cell, { target: { value } });
      fireEvent.keyDown(cell, { key: "Enter" });
    }
    await act(slow.release);
    expect((await read(db, "profile/main")).phones).toEqual([{ label: "Work", value: "" }]);
    expect(cell.value).toBe("Work, daytime");
    await act(slow.release);
    expect((await read(db, "profile/main")).phones).toEqual([{ label: "Work, daytime", value: "" }]);
    expect(cell.value).toBe("Work, daytime");
  });
});

describe("unsaved typing stays with its own record", () => {
  it("does not show or save text typed for one application in the next one", async () => {
    const db = await seeded();
    await show(db, "#/applications/app_1");
    fireEvent.change(input("Team"), { target: { value: "only for the first" } });
    act(() => { window.location.hash = "#/applications/app_2"; });
    await waitFor(() => expect(input("Title").value).toBe("Data Engineer"));
    expect(input("Team").value).toBe("");
    fireEvent.blur(input("Team"));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(await read(db, "applications/app_2")).not.toHaveProperty("team");
  });

  it.each([
    ["companies", "co", "HQ"],
    ["interviews", "iv", "Location"],
    ["assets", "as", "Version"],
    ["answers", "an", "Question it answers"],
    ["prep", "pr", "Source URL"],
    ["contacts", "ct", "Title"],
  ])("%s", async (page, prefix, label) => {
    const db = await seeded();
    await show(db, `#/${page}/${prefix}_1`);
    const before = input(label).value;
    fireEvent.change(input(label), { target: { value: "only for the first" } });
    window.location.hash = `#/${page}/${prefix}_2`;
    await waitFor(() => expect(input(label).value).toBe(before));
  });

  it("gives focus back to where it was when the second application is closed", async () => {
    const db = await seeded();
    window.location.hash = "#/applications";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const row = (await screen.findByText("Backend Engineer")).closest("tr") as HTMLElement;
    row.focus();
    fireEvent.click(row);
    await waitFor(() => expect(drawer()?.textContent).toContain("Backend Engineer"));
    window.location.hash = "#/applications/app_2";
    await waitFor(() => expect(drawer()?.textContent).toContain("Data Engineer"));
    await waitFor(() => expect(drawer()?.contains(document.activeElement)).toBe(true));
    fireEvent.click(screen.getByLabelText("Close"));
    await waitFor(() => expect(drawer()).toBeNull());
    expect(document.activeElement).toBe(row);
  });
});

describe("closing a drawer with Escape", () => {
  it("saves the text still being typed", async () => {
    const db = await seeded();
    await show(db, "#/companies/co_1");
    const hq = input("HQ");
    hq.focus();
    fireEvent.change(hq, { target: { value: "Toronto" } });
    fireEvent.keyDown(hq, { key: "Escape" });
    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(async () => expect((await read(db, "companies/co_1")).hq).toBe("Toronto"));
  });
});
