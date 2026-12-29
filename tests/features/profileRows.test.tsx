import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import type { Profile } from "../../src/domain/types";
import { deafDb } from "../store/deafDb";
import { heldDb } from "../store/gatedDb";
import { go } from "./go";

// The rows of a profile, in the whole app: storage, saves and the page together.

const NOW = "2026-09-11T00:00:00.000Z";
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

const lost = (text: string, cell: string) => `This list changed elsewhere while you were typing. Not saved: "${text}" (${cell}).`;
/** The rows that are on the screen, each with the text of its boxes. */
const shown = (list: string) => [...document.querySelectorAll(".rows-row")]
  .map((line) => [...line.querySelectorAll<HTMLInputElement>("input, select")])
  .filter(([first]) => first.labels?.[0].textContent?.startsWith(`${list} `))
  .map((boxes) => boxes.map((box) => box.value));
const notices = () => [...document.querySelectorAll('.rows [role="alert"]')].map((notice) => notice.querySelector("span")?.textContent);
const press = (name: string, at = 0) => act(async () => { fireEvent.click([...document.querySelectorAll("button")].filter((button) => button.textContent === name)[at]); await settle(); });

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
    expect(notices()).toEqual([lost("11", "Phone numbers 1 Number")]);
    expect(messages()).toEqual([]);
  });
});

const job = (company: string, title: string, start = "", summary = "") => ({ company, title, start, summary });
const school = (name: string, degree: string, more: object = {}) => ({ school: name, degree, field: "", start: "", end: "", ...more });
describe("a row that is not the same any more while someone types in it", () => {
  const github = { label: "GitHub", url: "https://github.com/someone" };
  const linkedin = { label: "LinkedIn", url: "https://linkedin.com/in/someone" };
  const acme = job("Acme", "SWE");
  const globex = job("Globex", "Dev", "2023", "g");
  it.each<[string, Partial<Profile>, string, Partial<Profile>]>([
    ["a new job comes above and its own title is tidied", { employment: [acme] }, "Employment 1 Summary", { employment: [job("Acme", "Staff", "2025", "new job text"), job("Acme", "Software Engineer")] }],
    ["the same, with a start that is tidied too", { employment: [job("Acme", "SWE", "2024-1")] }, "Employment 1 Summary", { employment: [job("Acme", "Staff", "2025", "new job text"), job("Acme", "Software Engineer", "2024-01")] }],
    ["its phone is dropped and the next one is written another way", { phones: [phone("CA", "111"), phone("CA", "222")] }, "Phone numbers 1 Number", { phones: [phone("CA", "+1 222")] }],
    ["a new address comes above and its own is tidied", { addresses: [{ countryId: "CA", lines: "1 Main St" }] }, "Addresses 1 Address", { addresses: [{ countryId: "CA", lines: "9 New Rd" }, { countryId: "CA", lines: "1 Main Street" }] }],
    ["a new degree comes above and its own is tidied", { education: [school("UW", "BCS")] }, "Education 1 Notes", { education: [school("UW", "MMath", { field: "Stats", start: "2025", notes: "thesis" }), school("UW", "Bachelor of CS")] }],
    ["another job at the same company takes its place", { employment: [job("Acme", "Eng", "2022", "first"), globex] }, "Employment 1 Summary", { employment: [job("Acme", "Eng", "2025", "second"), globex] }],
    ["another job at the same company comes last, and the one between is tidied", { employment: [job("Acme", "Eng", "2022", "first"), globex] }, "Employment 1 Summary", { employment: [job("Globex", "Developer", "2023", "g"), job("Acme", "Eng", "2025", "second")] }],
    ["another job at the same company comes last", { employment: [job("Acme", "Eng", "2022", "first"), globex] }, "Employment 1 Summary", { employment: [globex, job("Acme", "Eng", "2025", "second")] }],
    ["a new link takes the place of a blank row", { links: [github, { label: "", url: "" }] }, "Links 2 Label", { links: [github, linkedin] }],
    ["a new job takes the place of a blank row", { employment: [job("", "")] }, "Employment 1 Company", { employment: [globex] }],
    ["both of its filled cells are tidied", { employment: [acme] }, "Employment 1 Summary", { employment: [job("Acme Inc.", "Software Engineer")] }],
    ["one of its cells is tidied", { employment: [job("Acme", "SWE", "2022", "first")] }, "Employment 1 Summary", { employment: [job("Acme", "Engineer", "2022", "first")] }],
    ["the cell someone types in is filled in", { phones: [phone("CA", "")] }, "Phone numbers 1 Number", { phones: [phone("CA", "1")] }],
    ["it is removed", { phones: [ca, kr] }, "Phone numbers 1 Number", { phones: [kr] }],
  ])("saves their text nowhere and shows it under the list when %s", async (_name, before, label, after) => {
    const { stored, elsewhere, landAll } = await open(before);
    type(label, "TYPED");
    await elsewhere(after);
    const theirs = await stored();
    await leave();
    await landAll();
    expect(await stored()).toBe(theirs);
    const [rows] = Object.values(after) as object[][];
    const filled = (texts: string[]) => texts.filter(Boolean).sort();
    expect(shown(label.replace(/ \d .*/, "")).map(filled)).toEqual(rows.map((row) => filled(Object.values(row))));
    expect(notices()).toEqual([lost("TYPED", label)]);
    expect(messages()).toEqual([]);
    expect(document.querySelector("h1")?.parentElement?.textContent).not.toMatch(/Saved|Failed/);
  });

  it("keeps what is typed in a row that only moved, and its focus", async () => {
    const { stored, elsewhere, landAll } = await open({ phones: [ca, kr] });
    const box = type("Phone numbers 2 Number", "22");
    await elsewhere({ phones: [kr, us, ca] });
    expect(document.activeElement).toBe(box);
    expect(field("Phone numbers 1 Number")).toBe(box);
    await leave();
    await landAll();
    expect((await stored()).phones).toEqual([phone("KR", "22"), us, ca]);
    expect(notices()).toEqual([]);
  });

  it("says so too when the save of the text is refused after the row has gone", async () => {
    const { stored, elsewhere, land } = await open({ phones: [ca] });
    await edit("Phone numbers 1 Number", "11");
    await elsewhere({ phones: [kr] });
    expect(notices()).toEqual([]);
    await land(false);
    expect((await stored()).phones).toEqual([kr]);
    // The text is there to be copied once, under the rows.
    expect([notices(), messages()]).toEqual([[lost("11", "Phone numbers 1 Number")], ["That change was rejected as invalid."]]);
  });

  it("is in the message when the save of the text is refused after the page was left", async () => {
    const { stored, land } = await open({ phones: [ca, kr] });
    type("Phone numbers 2 Number", "22");
    await go("#/prep");
    await land(false);
    expect([(await stored()).phones, messages()]).toEqual([[ca, kr], ['That change was rejected as invalid. What you typed in "Phone numbers 2 Number": "22".CopyDismiss']]);
    await go("#/profile");
    expect([notices(), shown("Phone numbers")]).toEqual([[], [["CA", "1"], ["KR", "2"]]]);
  });

  it("puts the text in the row after all when this page's own save brings the row back", async () => {
    const { stored, elsewhere, landAll } = await open({ phones: [ca] });
    await edit("Phone numbers 1 Label", "Canada");
    type("Phone numbers 1 Number", "11");
    await elsewhere({ phones: [kr] });
    await landAll();
    expect((await stored()).phones).toEqual([phone("Canada", "11")]);
    expect(notices()).toEqual([]);
  });

  it("calls a chosen country by its name", async () => {
    const { landAll } = await open({ addresses: [{ countryId: "CA", lines: "1 Main St" }] });
    await edit("Full name", "Someone");
    await remove("Addresses 1");
    await act(async () => { fireEvent.change(field("Addresses 1 Country") as HTMLInputElement, { target: { value: "KR" } }); await settle(); });
    await landAll();
    expect(notices()).toEqual([lost("Korea", "Addresses 1 Country")]);
  });
});

describe("the notice about text that was not saved", () => {
  it("has a line for each box, which stays through saves and page changes until it is dismissed", async () => {
    const page = await open({ phones: [ca, kr] });
    await edit("Full name", "Someone"); // so that two texts wait
    await edit("Phone numbers 1 Number", "11");
    await edit("Phone numbers 2 Number", "22");
    await page.elsewhere({ phones: [us] });
    await page.land(false); // the first of them, so that nothing puts the old rows back
    const both = [lost("11", "Phone numbers 1 Number"), lost("22", "Phone numbers 2 Number")];
    expect(notices()).toEqual(both);
    await edit("Phone numbers 1 Number", "33");
    await page.landAll();
    await page.elsewhere({ phones: [us, ca] });
    expect(notices()).toEqual(both);
    await go("#/prep");
    await go("#/profile");
    expect(notices()).toEqual(both);
    await press("Dismiss");
    expect(notices()).toEqual(both.slice(1));
    await go("#/prep");
    await go("#/profile");
    expect(notices()).toEqual(both.slice(1));
    await press("Dismiss");
    expect(notices()).toEqual([]);
    await page.landAll();
  });

  it("shows what was lost while the page was being left", async () => {
    const { stored, landAll } = await open({ phones: [ca, kr] });
    await edit("Full name", "Someone");
    await remove("Phone numbers 1");
    type("Phone numbers 1 Number", "11");
    await go("#/prep");
    await landAll();
    expect((await stored()).phones).toEqual([kr]);
    await go("#/profile");
    expect(notices()).toEqual([lost("11", "Phone numbers 1 Number")]);
  });

  it("copies the text", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      const { elsewhere } = await open({ phones: [ca] });
      type("Phone numbers 1 Number", "11 ");
      await elsewhere({ phones: [] });
      await press("Copy");
      expect(writeText).toHaveBeenCalledWith("11 ");
      expect(notices()).toEqual([lost("11 ", "Phone numbers 1 Number")]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a profile list that holds something other than rows", () => {
  const odd = (value: unknown) => value as Partial<Profile>;
  it.each<[string, unknown, string[][]]>([
    ["text", ["+1 416 555 0000"], [["", ""]]],
    ["a number", [416], [["", ""]]],
    ["nothing", [null], [["", ""]]],
    ["a list", [["CA", "1"]], [["", ""]]],
    ["a row besides", [null, ca], [["", ""], ["CA", "1"]]],
  ])("shows an empty row for %s, and removes it", async (_name, phones, rows) => {
    const { stored, landAll } = await open(odd({ phones }));
    expect(shown("Phone numbers")).toEqual(rows);
    await edit("Full name", "Someone");
    await landAll();
    expect((await stored()).phones).toEqual(phones);
    await remove("Phone numbers 1");
    await landAll();
    expect((await stored()).phones).toEqual((phones as unknown[]).slice(1));
  });

  it("puts a row in the place of the entry once it is filled in, and leaves the others alone", async () => {
    const { stored, landAll } = await open(odd({ phones: ["+1 416", null, ca] }));
    await edit("Phone numbers 3 Number", "11");
    await landAll();
    expect((await stored()).phones).toEqual(["+1 416", null, phone("CA", "11")]);
    await edit("Phone numbers 1 Number", "+1 416");
    await edit("Phone numbers 2 Label", "KR");
    await landAll();
    expect((await stored()).phones).toEqual([phone("", "+1 416"), phone("KR", ""), phone("CA", "11")]);
  });

  it.each<[string, unknown, string[][], unknown]>([
    ["nothing", null, [], []],
    ["a single row", ca, [["CA", "1"]], [ca]],
    ["text", "+1 416", [["", ""]], ["+1 416"]],
  ])("opens the page when there is %s in place of the list", async (_name, phones, rows, list) => {
    const { stored, landAll } = await open(odd({ phones }));
    expect(shown("Phone numbers")).toEqual(rows);
    await edit("Full name", "Someone");
    await landAll();
    expect((await stored()).phones).toEqual(list);
  });

  it("does not stop the settings page, or the copy buttons", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      await open(odd({ name: "Someone", phones: [null, "+1 416", ca], addresses: [null, "1 Main St"] }));
      await press("Copy identity");
      expect(writeText).toHaveBeenCalledWith("Someone\nCA: 1");
      await go("#/settings");
      expect(document.querySelector("h1")?.textContent).toBe("Settings");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a row that another window has moved, changed or removed, while this page has not heard of it", () => {
  /** Opens the profile with these numbers. By now the storage holds the others. */
  async function late(shownHere: Profile["phones"], theirs: Profile["phones"]) {
    const db = createFakeDb(), put = (path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
    await put("settings/main", defaultSettings("America/Toronto", NOW));
    await put("profile/main", { ...defaultProfile(NOW), phones: shownHere });
    const page = deafDb(db, ["profile/main"]);
    await page.hear("profile/main");
    window.location.hash = "#/profile";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(page.db) }} />);
    await waitFor(() => expect(document.querySelector("h1")?.textContent).toBe("Profile"));
    await put("profile/main", { ...defaultProfile(NOW), phones: theirs, noticePeriod: "Two weeks" });
    return { page, hear: () => act(() => page.hear("profile/main")), stored: async () => { const { phones, noticePeriod } = (await db.doc("profile/main").get()).data() as unknown as Profile; return [phones, noticePeriod]; } };
  }
  const numbers = () => shown("Phone numbers").map((boxes) => boxes.join(" "));

  it("gets the text that was typed into it, and shows what the other window has done", async () => {
    const { stored, hear } = await late([ca, kr], [us, kr, ca]);
    await edit("Phone numbers 1 Number", "11");
    expect(await stored()).toEqual([[us, kr, phone("CA", "11")], "Two weeks"]);
    for (let n = 0; n < 2; n++) {
      expect([numbers(), notices(), messages()]).toEqual([["US 3", "KR 2", "CA 11"], [], []]);
      await hear();
    }
  });

  it.each([["changed", [phone("CA", "+1 1"), kr]], ["removed", [kr]]])("says that the text was not saved when the row was %s", async (_, theirs) => {
    const { stored, hear } = await late([ca, kr], theirs);
    await edit("Phone numbers 1 Number", "11");
    expect([await stored(), notices()]).toEqual([[theirs, "Two weeks"], [lost("11", "Phone numbers 1 Number")]]);
    await hear();
    expect([numbers(), notices(), messages()]).toEqual([theirs.map(({ label, value }) => `${label} ${value}`), [lost("11", "Phone numbers 1 Number")], []]);
  });

  it.each([["changed", [phone("CA", "+1 1"), kr]], ["removed", [kr]]])("stays as the other window has it when Remove is pressed, and the page says so: %s", async (_, theirs) => {
    const { stored, hear } = await late([ca, kr], theirs);
    await remove("Phone numbers 1");
    expect([await stored(), messages(), document.body.textContent?.includes("Saved")]).toEqual([[theirs, "Two weeks"], ["This row was changed or removed elsewhere, so nothing was removed."], false]);
    for (let n = 0; n < 2; n++) {
      expect(numbers()).toEqual(theirs.map(({ label, value }) => `${label} ${value}`));
      await hear();
    }
  });

  it("goes when Remove is pressed and it has only moved", async () => {
    const [uk, jp, fr] = [phone("UK", "4"), phone("JP", "5"), phone("FR", "6")];
    const { stored } = await late([uk, jp], [fr, jp, uk]);
    await remove("Phone numbers 1");
    expect([await stored(), messages()]).toEqual([[[fr, jp], "Two weeks"], []]);
  });

  it("is not spoken of when this page has removed it itself, and late news shows it once more", async () => {
    const { page, stored } = await late([ca, kr], [ca, kr]);
    const lateNews = () => act(async () => page.copy("profile/main", { ...defaultProfile(NOW), phones: [ca, kr] }));
    await remove("Phone numbers 1");
    for (const between of [async () => {}, async () => { await go("#/prep"); await go("#/profile"); }]) {
      await lateNews();
      await between();
      expect(numbers()).toEqual(["CA 1", "KR 2"]);
      await remove("Phone numbers 1");
      expect([numbers(), await stored(), messages()]).toEqual([["KR 2"], [[kr], "Two weeks"], []]);
    }
  });
});
