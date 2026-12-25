import { describe, it, expect } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import type { Profile } from "../../src/domain/types";
import { heldDb } from "../store/gatedDb";

// The rows of a profile, in the whole app: storage, saves and the page together.

const NOW = "2026-09-11T00:00:00.000Z";
const GONE = "That row was removed in the meantime, so the text was not saved.";
const settle = () => new Promise<void>((r) => { setTimeout(r, 0); });

/** Opens the profile page on a storage whose saves wait for `land`. */
async function open(rows: Partial<Profile>, atOnce = false) {
  const db = createFakeDb();
  const put = (path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
  await put("settings/main", defaultSettings("America/Toronto", NOW));
  await put("profile/main", { ...defaultProfile(NOW), ...rows });
  const slow = heldDb(db, atOnce);
  const stored = async () => (await db.doc("profile/main").get()).data() as unknown as Profile;
  window.location.hash = "#/profile";
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(slow.db) }} />);
  await waitFor(() => expect(document.querySelector("h1")?.textContent).toBe("Profile"));
  return {
    stored,
    land: (ok = true) => act(() => slow.release(ok)),
    landAll: () => act(async () => { for (let i = 0; i < 6; i++) await slow.release(); }),
    /** What another tab or Claude writes. */
    elsewhere: (changed: Partial<Profile>) => act(async () => put("profile/main", { ...(await stored()), ...changed })),
  };
}
const go = (hash: string) => act(async () => { window.location.hash = hash; await settle(); });
/** Found directly: role queries are slow on a page of this size. */
const field = (label: string) => [...document.querySelectorAll("label")].find((l) => l.textContent === label)?.control as HTMLInputElement | undefined;
const type = (label: string, value: string) => {
  const box = field(label) as HTMLInputElement;
  act(() => box.focus());
  fireEvent.change(box, { target: { value } });
  return box;
};
const leave = () => act(async () => { (document.activeElement as HTMLElement).blur(); await settle(); });
const edit = (label: string, value: string) => { type(label, value); return leave(); };
const remove = (row: string) => act(async () => { fireEvent.click(document.querySelector(`[aria-label="Remove ${row}"]`) as Element); await settle(); });
const messages = () => [...document.querySelectorAll(".toast")].map((toast) => toast.textContent);

const phone = (label: string, value: string) => ({ label, value });
const [ca, kr, us] = [phone("CA", "1"), phone("KR", "2"), phone("US", "3")];
/** The number the row with this label has on the screen by now. */
const at = (label: string) => [1, 2, 3].find((n) => field(`Phone numbers ${n} Label`)?.value === label);

describe.each([["shows a save once it has landed", false], ["shows a save at once", true]])("rows of a storage that %s", (_name, atOnce) => {
  it("saves an edit in its own row while the removal of the row above is on its way", async () => {
    const { stored, landAll } = await open({ phones: [ca, kr, us] }, atOnce);
    await edit("Full name", "Someone"); // so the removal waits its turn
    await remove("Phone numbers 1");
    await edit(`Phone numbers ${at("KR")} Number`, "KR-new");
    await landAll();
    expect((await stored()).phones).toEqual([phone("KR", "KR-new"), us]);
    expect(messages()).toEqual([]);
  });

  it("removes the rows whose buttons were pressed", async () => {
    const { stored, landAll } = await open({ phones: [ca, kr, us] }, atOnce);
    await edit("Full name", "Someone");
    await remove("Phone numbers 1");
    await remove(`Phone numbers ${at("KR")}`);
    await landAll();
    expect((await stored()).phones).toEqual([us]);
  });

  it("keeps the typing and the focus in the second of two empty rows when the first is removed", async () => {
    const { stored, landAll } = await open({ links: [{ label: "", url: "" }, { label: "", url: "" }] }, atOnce);
    await edit("Full name", "Someone");
    await remove("Links 1");
    const box = type("Links 2 Label", "GitHub");
    await landAll();
    expect(document.activeElement).toBe(box);
    expect(field("Links 1 Label")).toBe(box);
    expect(box.value).toBe("GitHub");
    await leave();
    await landAll();
    expect((await stored()).links).toEqual([{ label: "GitHub", url: "" }]);
  });

  it("keeps typing with its own row when the removal of its twin above fails", async () => {
    const { stored, land, landAll } = await open({ links: [{ label: "", url: "" }, { label: "", url: "" }] }, atOnce);
    await edit("Full name", "Someone");
    await remove("Links 1");
    type("Links 2 Label", "GitHub");
    await land();
    await land(false);
    expect([1, 2].map((n) => field(`Links ${n} Label`)?.value)).toEqual(["", "GitHub"]);
    await leave();
    await landAll();
    expect((await stored()).links).toEqual([{ label: "", url: "" }, { label: "GitHub", url: "" }]);
  });

  it("goes on from the newest text when the page is opened again with several saves of a row on their way", async () => {
    const job = { company: "Acme", title: "SWE", start: "2024-1", summary: "old summary" };
    const { stored, land, landAll } = await open({ employment: [job] }, atOnce);
    await edit("Employment 1 Title", "Software Engineer");
    await edit("Employment 1 Start", "2024-01");
    await edit("Employment 1 Summary", "a long new summary");
    await go("#/prep");
    await land();
    await go("#/profile");
    expect(field("Employment 1 Summary")?.value).toBe("a long new summary");
    type("Employment 1 Summary", "a long new summary!");
    await landAll();
    await leave();
    await landAll();
    expect((await stored()).employment).toEqual([{ company: "Acme", title: "Software Engineer", start: "2024-01", summary: "a long new summary!" }]);
  });

  it("says so when the row someone typed in is removed before their text is saved", async () => {
    const { stored, landAll } = await open({ phones: [ca, kr] }, atOnce);
    await edit("Full name", "Someone");
    await remove("Phone numbers 1");
    await edit("Phone numbers 1 Number", "11");
    await landAll();
    expect((await stored()).phones).toEqual([kr]);
    expect(messages()).toEqual([GONE]);
  });
});

describe("a row that is changed elsewhere while someone types in it", () => {
  const job = { company: "Acme", title: "SWE", start: "2024-1", summary: "old summary" };
  const school = { school: "UW", degree: "BCS", field: "CS", start: "2019-09", end: "2023-05" };
  it.each<[string, Partial<Profile>, Partial<Profile>, string]>([
    ["two cells, and the box was empty", { employment: [{ ...job, summary: "" }] }, { employment: [{ ...job, summary: "", company: "Acme Inc.", title: "Software Engineer" }] }, "Employment 1 Summary"],
    ["three cells", { employment: [job] }, { employment: [{ ...job, company: "Acme Inc.", title: "Software Engineer", start: "2024-01" }] }, "Employment 1 Summary"],
    ["three cells of a school", { education: [school] }, { education: [{ ...school, school: "University of Waterloo", degree: "Bachelor", field: "Computer Science" }] }, "Education 1 Notes"],
    ["an empty row that is filled in", { employment: [{ company: "", title: "", start: "", summary: "" }] }, { employment: [{ company: "Acme", title: "SWE", start: "", summary: "" }] }, "Employment 1 Summary"],
    ["the only filled cell, and a new row comes above", { phones: [ca, phone("KR", "")] }, { phones: [us, ca, phone("Korea", "")] }, "Phone numbers 2 Number"],
  ])("keeps their typing: %s", async (_name, before, after, label) => {
    const { stored, elsewhere, landAll } = await open(before);
    const box = type(label, "Built the payments service.");
    await elsewhere(after);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("Built the payments service.");
    await leave();
    await landAll();
    const [list, rows] = Object.entries(after)[0] as [keyof Profile, object[]];
    const cell = { "Employment 1 Summary": "summary", "Education 1 Notes": "notes", "Phone numbers 2 Number": "value" }[label] as string;
    expect((await stored())[list]).toEqual(rows.map((row, i) => (i === rows.length - 1 ? { ...row, [cell]: "Built the payments service." } : row)));
    expect(messages()).toEqual([]);
  });

  it("does not save the text over another job at the same company", async () => {
    const first = { company: "Acme", title: "Engineer", start: "2022-01", summary: "first stint" };
    const second = { ...first, start: "2025-01", summary: "second stint" };
    const globex = { company: "Globex", title: "Dev", start: "2023-01", summary: "globex" };
    const { stored, elsewhere, landAll } = await open({ employment: [first, globex] });
    type("Employment 1 Summary", "typed for the first stint");
    await elsewhere({ employment: [globex, second] });
    expect([1, 2].map((n) => field(`Employment ${n} Summary`)?.value)).toEqual(["globex", "second stint"]);
    await landAll();
    expect((await stored()).employment).toEqual([globex, second]);
    expect(messages()).toEqual([GONE]);
  });

  it("says so when the row is removed elsewhere, and writes nothing", async () => {
    const { stored, elsewhere, landAll } = await open({ phones: [ca, kr] });
    type("Phone numbers 1 Number", "11");
    await elsewhere({ phones: [kr] });
    const before = await stored();
    await landAll();
    expect(await stored()).toBe(before);
    expect(field("Phone numbers 1 Number")?.value).toBe("2");
    expect(messages()).toEqual([GONE]);
  });
});
