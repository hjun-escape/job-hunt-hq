import { describe, it, expect } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";
import { deafDb } from "../store/deafDb";
import { heldDb } from "../store/gatedDb";
import { browserBox } from "../ui/browserBox";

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
/** The field with this label, found directly for the same reason. */
const input = (label: string): HTMLInputElement => {
  const field = [...document.querySelectorAll("label")].find((l) => l.textContent === label)?.control;
  if (!field) throw new Error(`No field is labelled "${label}".`);
  return field as HTMLInputElement;
};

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
  async function editFirstPhone(phones: { label: string; value: string }[]) {
    const db = await seeded();
    await put(db, "profile/main", { ...defaultProfile(NOW), phones });
    const slow = heldDb(db);
    window.location.hash = "#/profile";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(slow.db) }} />);
    const cell = await screen.findByLabelText("Phone numbers 1 Number");
    fireEvent.change(cell, { target: { value: "555" } });
    fireEvent.blur(cell);
    return { db, slow };
  }

  it("shows the text that was sent when the page is opened again before the save has landed", async () => {
    const { slow } = await editFirstPhone([{ label: "Home", value: "" }]);
    for (const hash of ["#/prep", "#/profile"]) await act(async () => { window.location.hash = hash; await new Promise((r) => setTimeout(r, 0)); });
    expect(input("Phone numbers 1 Number").value).toBe("555");
    await act(slow.release);
    expect(input("Phone numbers 1 Number").value).toBe("555");
  });

  it("does not show text on its way to one row in a row that another tab adds in its place", async () => {
    const { db, slow } = await editFirstPhone([{ label: "Home", value: "" }]);
    await act(() => put(db, "profile/main", { ...defaultProfile(NOW), phones: [{ label: "Work", value: "" }, { label: "Home", value: "" }] }));
    expect([1, 2].map((n) => input(`Phone numbers ${n} Number`).value)).toEqual(["", "555"]);
    await act(slow.release);
  });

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

describe("coming back to a field while its save is on its way", () => {
  const press = (name: string) => fireEvent.click(within(drawer() as HTMLElement).getByText(name, { selector: "button" }));
  const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((r) => setTimeout(r, 0)); });
  const cases: [string, string, string, string, string, () => unknown, () => unknown][] = [
    ["an application's Notes tab", "applications/app_1", "notes", "#/applications/app_1", "Notes", () => press("Overview"), () => press("Notes")],
    ["an answer's preview", "answers/an_1", "body", "#/answers/an_1", "Body", () => press("Preview"), () => press("Edit")],
    ["a prep item's preview", "prep/pr_1", "notes", "#/prep/pr_1", "Notes", () => press("Preview"), () => press("Edit")],
    ["a company closed with Escape", "companies/co_1", "notes", "#/companies/co_1", "Notes", () => fireEvent.keyDown(window, { key: "Escape" }), () => go("#/companies/co_1")],
    ["the profile page", "profile/main", "sensitiveNote", "#/profile", "Where sensitive documents live", () => go("#/prep"), () => go("#/profile")],
  ];
  async function leaveAndReturn([, path, key, hash, label, leave, comeBack]: (typeof cases)[number], atOnce = false) {
    const db = await seeded();
    await put(db, path, { ...(await read(db, path)), [key]: "old" });
    const slow = heldDb(db, atOnce);
    window.location.hash = hash;
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(slow.db) }} />);
    await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading…|Connecting to storage/));
    if (path.startsWith("applications/")) press("Notes");
    const first = input(label);
    expect(first.value).toBe("old");
    first.focus();
    fireEvent.change(first, { target: { value: "a long new text" } });
    first.blur();
    await leave();
    await waitFor(() => expect(first.isConnected).toBe(false));
    await comeBack();
    return { db, slow, stored: async () => (await read(db, path))[key], field: () => input(label) };
  }

  it.each(cases)("%s: shows the text that was sent, and typing goes on from there", async (...row) => {
    const { slow, stored, field } = await leaveAndReturn(row);
    const text = field().value;
    fireEvent.change(field(), { target: { value: `${text}!` } });
    await act(slow.release);
    expect(await stored()).toBe("a long new text");
    fireEvent.blur(field());
    await act(slow.release);
    expect(await stored()).toBe("a long new text!");
    expect(field().value).toBe("a long new text!");
  });

  it.each(cases)("%s: tries again when that save fails, though storage already showed it", async (...row) => {
    const { slow, stored, field } = await leaveAndReturn(row, true);
    await act(() => slow.release(false));
    expect(await stored()).toBe("old");
    expect(field().value).toBe("a long new text");
    fireEvent.blur(field());
    await act(slow.release);
    expect(await stored()).toBe("a long new text");
    expect(field().value).toBe("a long new text");
  });

  it("follows what is stored again once that save has landed", async () => {
    const { db, slow, field } = await leaveAndReturn(cases[0]);
    await act(slow.release);
    expect(field().value).toBe("a long new text");
    press("Overview");
    await act(() => put(db, "applications/app_1", { ...app("app_1", "Backend Engineer"), notes: "from Claude" }));
    press("Notes");
    expect(field().value).toBe("from Claude");
  });

  it("does not carry the text over to the same field of another record", async () => {
    const { slow } = await leaveAndReturn(cases[0]);
    await go("#/applications/app_2");
    await waitFor(() => expect(drawer()?.textContent).toContain("Data Engineer"));
    press("Notes");
    expect(input("Notes").value).toBe("");
    await act(slow.release);
    expect(input("Notes").value).toBe("");
  });
});

describe("unsaved typing stays with its own record", () => {
  it("saves a job's summary to that job after another tab has added one above it", async () => {
    const db = await seeded();
    const job = (company: string) => ({ company, title: "Engineer", start: "2024-01", summary: `${company} summary` });
    const profile = { ...defaultProfile(NOW), employment: [job("Acme"), job("Globex")] };
    await put(db, "profile/main", profile);
    window.location.hash = "#/profile";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const summary = (await screen.findByLabelText("Employment 2 Summary")) as HTMLInputElement;
    fireEvent.change(summary, { target: { value: "rewritten" } });
    await act(() => put(db, "profile/main", { ...profile, employment: [job("Initech"), job("Acme"), job("Globex")] }));
    expect([1, 2, 3].map((n) => input(`Employment ${n} Summary`).value)).toEqual(["Initech summary", "Acme summary", "rewritten"]);
    fireEvent.blur(summary);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect((await read(db, "profile/main")).employment).toEqual([job("Initech"), job("Acme"), { ...job("Globex"), summary: "rewritten" }]);
  });

  it("saves text typed for one application in that one, not in the next one", async () => {
    const db = await seeded();
    await show(db, "#/applications/app_1");
    fireEvent.change(input("Team"), { target: { value: "only for the first" } });
    act(() => { window.location.hash = "#/applications/app_2"; });
    await waitFor(() => expect(input("Title").value).toBe("Data Engineer"));
    expect(input("Team").value).toBe("");
    fireEvent.blur(input("Team"));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(await read(db, "applications/app_2")).not.toHaveProperty("team");
    expect((await read(db, "applications/app_1")).team).toBe("only for the first");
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

  it("stays on the chosen tab when the drawer moves to another application, and opens on Overview after closing", async () => {
    const chosen = () => document.querySelector("[role=tab][aria-selected=true]")?.textContent;
    await show(await seeded(), "#/applications/app_1");
    fireEvent.click(screen.getByText("Notes", { selector: "[role=tab]" }));
    act(() => { window.location.hash = "#/applications/app_2"; });
    await waitFor(() => expect(drawer()?.textContent).toContain("Data Engineer"));
    expect(chosen()).toBe("Notes");
    fireEvent.click(screen.getByLabelText("Close"));
    await waitFor(() => expect(drawer()).toBeNull());
    act(() => { window.location.hash = "#/applications/app_1"; });
    await waitFor(() => expect(drawer()?.textContent).toContain("Backend Engineer"));
    expect(chosen()).toBe("Overview");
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

describe("leaving with the browser's Back button", () => {
  it.each([
    ["a company's notes", "#/companies", "companies/co_1", "notes", "Notes"],
    ["a job description", "#/applications", "applications/app_1", "jobDescription", "Job description"],
  ])("saves %s while the cursor is still in the box", async (_name, list, path, key, label) => {
    const db = await seeded();
    await show(db, `#/${path}`);
    input(label).focus();
    fireEvent.change(input(label), { target: { value: "ten minutes of typing" } });
    await act(async () => { window.location.hash = list; await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(async () => expect((await read(db, path))[key]).toBe("ten minutes of typing"));
  });

  it("saves a cell of a profile row on the way to another page", async () => {
    const db = await seeded();
    await put(db, "profile/main", { ...defaultProfile(NOW), phones: [{ label: "Home", value: "" }] });
    window.location.hash = "#/profile";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    fireEvent.change(await screen.findByLabelText("Phone numbers 1 Number"), { target: { value: "555" } });
    await act(async () => { window.location.hash = "#/prep"; await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(async () => expect((await read(db, "profile/main")).phones).toEqual([{ label: "Home", value: "555" }]));
  });
});

describe("text that was stored elsewhere while a person was typing", () => {
  it.each<[string, () => Promise<void>]>([
    ["leaving the box", async () => { fireEvent.blur(input("Notes")); }],
    ["leaving the page", async () => { window.location.hash = "#/prep"; await new Promise((r) => setTimeout(r, 0)); }],
  ])("is not saved over on %s, and theirs stays there to be copied", async (_name, leave) => {
    const db = await seeded();
    await show(db, "#/contacts/ct_1");
    fireEvent.change(input("Notes"), { target: { value: "ten minutes of typing" } });
    await act(async () => put(db, "contacts/ct_1", { ...(await read(db, "contacts/ct_1")), notes: "from the other tab" }));
    expect(input("Notes").value).toBe("ten minutes of typing");
    await act(leave);
    const toast = await waitFor(() => document.querySelector<HTMLElement>(".toast") as HTMLElement);
    expect(toast.querySelector("p")?.textContent).toBe('"Notes" changed elsewhere while you were typing. Not saved: "ten minutes of typing".');
    expect(within(toast).getByText("Copy")).toBeTruthy();
    expect((await read(db, "contacts/ct_1")).notes).toBe("from the other tab");
    const box = drawer() && input("Notes").value;
    expect(box ?? "from the other tab").toBe("from the other tab");
    fireEvent.click(within(toast).getByText("Dismiss"));
    expect(document.querySelector(".toast")).toBeNull();
  });
});

describe("a record that another window has deleted, of which this one has not heard", () => {
  const GONE = "This is no longer in the storage, or you may no longer see it, so the change was not saved.";
  const messages = () => [...document.querySelectorAll<HTMLElement>(".toast")].map((toast) => [toast.querySelector("p")?.textContent, !!within(toast).queryByText("Copy")]);
  async function gone() {
    const db = await seeded(), page = deafDb(db, ["applications"]);
    await page.hear("applications");
    await show(page.db, "#/applications/app_1");
    await db.doc("applications/app_1").delete();
    return db;
  }

  it.each<[string, () => Promise<void>]>([
    ["leaving the box", async () => { fireEvent.blur(input("Title")); }],
    ["leaving the page", async () => { window.location.hash = "#/prep"; await new Promise((r) => setTimeout(r, 0)); }],
  ])("is not made again on %s, and what was typed in it can be copied from the message", async (_, leave) => {
    const db = await gone();
    fireEvent.change(input("Title"), { target: { value: "Head of engineering" } });
    await act(leave);
    await waitFor(() => expect(messages()).toEqual([[`${GONE} What you typed in "Title": "Head of engineering".`, true]]));
    expect(db._dump()["applications/app_1"]).toBeUndefined();
    expect(drawer()?.textContent ?? "This application no longer exists.").toContain("This application no longer exists.");
  });

  it("gives back a note for its log as well", async () => {
    const db = await gone();
    fireEvent.click(screen.getByText("Activity", { selector: "[role=tab]" }));
    fireEvent.change(screen.getByLabelText("New note"), { target: { value: "Called back" } });
    fireEvent.click(screen.getByText("Add note", { selector: "button" }));
    await waitFor(() => expect(messages()).toEqual([[`${GONE} What you typed: "Called back".`, true]]));
    expect(db._dump()["applications/app_1"]).toBeUndefined();
  });

  it("says which choice it was for a stage, and shows what the storage holds when somebody else has chosen that one before", async () => {
    const db = await seeded(), page = deafDb(db, ["applications"]), box = () => screen.getByLabelText<HTMLSelectElement>("Application status");
    await page.hear("applications");
    await show(page.db, "#/applications/app_1");
    await put(db, "applications/app_1", { ...app("app_1", "Head baker"), statusId: "offer" });
    fireEvent.change(box(), { target: { value: "offer" } });
    await waitFor(() => expect([box().value, input("Title").value]).toEqual(["offer", "Head baker"]));
    expect([messages(), page.asked.filter((what) => what.startsWith("set"))]).toEqual([[], []]);
    await db.doc("applications/app_1").delete();
    fireEvent.change(box(), { target: { value: "saved" } });
    await waitFor(() => expect(messages()).toEqual([["Application status was not saved. This is no longer in the storage, or you may no longer see it.", false]]));
  });
});

describe("what was typed before the tracker turned read-only", () => {
  /** A list of the storage ends for good, as when the person may no longer read it. */
  function ending(db: Db) {
    let end: (e: DbError) => void = () => {};
    const collection = (path: string) => {
      const real = db.collection(path);
      return { ...real, onSnapshot: (next: (s: QuerySnapshot) => void, error?: (e: DbError) => void) => { if (path === "prep" && error) end = error; return real.onSnapshot(next, error); } };
    };
    // Twice: the app subscribes once more before it gives up.
    return { db: { ...db, collection } as unknown as DB, end: () => act(async () => { for (let n = 0; n < 2; n++) end({ code: "revoked", message: "" }); }) };
  }
  const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((r) => setTimeout(r, 0)); });
  const openTab = (tab: string) => { if (tab) fireEvent.click(screen.getByText(tab, { selector: "[role=tab]" })); };
  /** Every box on the page, or in its drawer, that a person can type a text, a number or a date in. */
  const boxes = () => [...(drawer() ?? document.querySelector("main") as HTMLElement).querySelectorAll<HTMLInputElement>("input, textarea")]
    .filter((box) => !box.disabled && !box.readOnly && !["checkbox", "radio", "file", "search"].includes(box.type));
  const day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
  const textFor = ({ type }: HTMLInputElement, n: number) =>
    type === "number" ? String(7000 + n) : type === "date" ? day(n) : type === "datetime-local" ? `${day(n)}T10:00` : type === "url" ? `https://fernway.example/${n}/` : `typed ${n}.`;

  it.each([
    ["#/settings", ""], ["#/profile", ""], ["#/applications/app_1", ""], ["#/applications/app_1", "Notes"], ["#/applications/app_1", "Activity"],
    ["#/companies/co_1", ""], ["#/contacts/ct_1", ""], ["#/interviews/iv_1", ""], ["#/assets/as_1", ""], ["#/answers/an_1", ""], ["#/prep/pr_1", ""],
  ])("can be copied from a message, or is still in its box, after leaving %s %s", async (hash, tab) => {
    const real = await seeded(), { db, end } = ending(real);
    await put(real, "profile/main", {
      ...defaultProfile(NOW), phones: [{ label: "Home", value: "" }], addresses: [{ countryId: "CA", lines: "" }], links: [{ label: "", url: "" }],
      education: [{ school: "", degree: "", field: "", start: "", end: "" }], employment: [{ company: "", title: "", start: "", summary: "" }], salaryExpectations: { CA: { currency: "CAD" } },
    });
    await put(real, "companies/co_1", buildCompany({ name: "Fernway", sources: [{ label: "Careers", url: "https://fernway.example" }], sponsorship: { CA: { policy: "yes", note: "" } } }, "co_1", NOW));
    await put(real, "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding", prepChecklist: [{ id: "ck_1", text: "Read the posting", done: false }] }, "iv_1", NOW));
    window.location.hash = hash;
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    await waitFor(() => expect(boxes().length).toBeGreaterThan(0));
    openTab(tab);
    const typed = boxes().map((box, n) => {
      const text = textFor(box, n);
      fireEvent.change(box, { target: { value: text } });
      return [box.labels?.[0]?.textContent ?? box.getAttribute("aria-label"), text];
    });
    await end();
    await go(hash === "#/settings" ? "#/profile" : "#/settings");
    const messages = [...document.querySelectorAll<HTMLElement>(".toast")].filter((toast) => within(toast).queryByText("Copy")).map((toast) => toast.querySelector("p")?.textContent);
    await go(hash);
    openTab(tab);
    const inBoxes = [...document.querySelectorAll<HTMLInputElement>("input, textarea")].map((box) => box.value);
    const stored = JSON.stringify(real._dump());
    const lost = typed.filter(([, text]) => !messages.some((message) => message?.includes(`: "${text!.replace("T", " ")}"`)) && !inBoxes.includes(text!) && !stored.includes(text!));
    expect(lost).toEqual([]);
  });
});

describe("closing a drawer", () => {
  it("saves the text still being typed, on Escape", async () => {
    const db = await seeded();
    await show(db, "#/companies/co_1");
    const hq = input("HQ");
    hq.focus();
    fireEvent.change(hq, { target: { value: "Toronto" } });
    fireEvent.keyDown(hq, { key: "Escape" });
    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(async () => expect((await read(db, "companies/co_1")).hq).toBe("Toronto"));
  });

  // Pressing the mouse button moves the cursor out of the box, before the click, unless the page prevents it.
  const press = (on: Element) => {
    if (fireEvent.mouseDown(on)) fireEvent.blur(document.activeElement as Element);
    fireEvent.click(on);
  };
  it.each<[string, () => void]>([
    ["Escape", () => { fireEvent.keyDown(document.activeElement as Element, { key: "Escape" }); }],
    ["the Close button", () => press(screen.getByLabelText("Close"))],
    ["a click beside it", () => press(document.querySelector(".drawer-backdrop") as Element)],
  ])("does not save a date that the browser completes as the box is left, such as month 01 for a lone 0, on %s", async (_name, close) => {
    const db = await seeded();
    await put(db, "contacts/ct_1", { ...(await read(db, "contacts/ct_1")), lastContactedAt: "2026-11-20" });
    await show(db, "#/contacts/ct_1");
    const box = browserBox(input("Last contacted"));
    box.input.focus();
    box.half("2026-0");
    box.input.addEventListener("blur", () => box.whole("2026-01-20"));
    close();
    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(() => expect(document.querySelector(".toast")?.textContent).toBe('What you typed in "Last contacted" was not saved.'));
    expect((await read(db, "contacts/ct_1")).lastContactedAt).toBe("2026-11-20");
  });
});

describe("deleting a record with something in it that is not saved", () => {
  /** What is typed in a field, or in the box for a tag, and never saved. */
  const kinds: [string, string, string, Record<string, string>][] = [
    ["applications/app_1", "Delete application", "Team", { "Applied on": "0202-01-01", Tags: "remote" }],
    ["companies/co_2", "Delete company", "HQ", { Name: "", "Tech stack": "Go" }],
    ["contacts/ct_1", "Delete contact", "Title", { Name: "", "Last contacted": "0202-01-01" }],
    ["interviews/iv_1", "Delete round", "Location", { "Thank-you sent on": "0202-01-01" }],
    ["assets/as_1", "Delete asset", "Version", { Name: "" }],
    ["answers/an_1", "Delete answer", "Question it answers", { Title: "", Tags: "teamwork" }],
    ["prep/pr_1", "Delete prep item", "Source URL", { Title: "", Patterns: "graphs" }],
  ];
  const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);
  const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
  /** Like the platform, takes a record off the page before its delete has landed when `atOnce`, and puts it back when that fails. */
  function heldDelete(db: Db, atOnce: boolean) {
    let answer: (ok: boolean) => void = () => {};
    const wrapped = { ...db, doc: (path: string) => ({ ...db.doc(path), delete: async () => {
      const before = await read(db, path);
      if (atOnce) await db.doc(path).delete();
      if (await new Promise<boolean>((resolve) => { answer = resolve; })) return db.doc(path).delete();
      if (atOnce) await put(db, path, before);
      throw { code: "invalid_argument", message: "" };
    } }) } as Db;
    return { wrapped, answer: (ok: boolean) => act(async () => { answer(ok); await new Promise((r) => setTimeout(r, 0)); }) };
  }
  async function deleting(path: string, button: string, label: string, more: Record<string, string>, atOnce: boolean) {
    const db = await seeded();
    const held = heldDelete(db, atOnce);
    const slow = heldDb(held.wrapped);
    await show(slow.db, `#/${path}`);
    type(label, "only typed");
    fireEvent.blur(input(label));
    await act(() => slow.release(false));
    expect(toasts()).toHaveLength(1);
    for (const [other, text] of Object.entries(more)) type(other, text);
    fireEvent.click(screen.getByText(button, { selector: "button" }));
    await act(async () => { fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Delete", { selector: "button" })); });
    return { db, slow, ...held };
  }

  it.each(kinds.flatMap((kind) => [false, true].map((atOnce) => [...kind, atOnce] as const)))("%s: says nothing more, with %s and %s, %o, atOnce %s", async (path, button, label, more, atOnce) => {
    const { db, slow, answer } = await deleting(path, button, label, more, atOnce);
    await answer(true);
    await waitFor(() => expect(drawer()).toBeNull());
    await act(slow.release);
    expect((await db.doc(path).get()).exists).toBe(false);
    expect(toasts()).toHaveLength(1);
  });

  it.each([false, true])("keeps or saves it when the delete fails, atOnce %s", async (atOnce) => {
    const { db, slow, answer } = await deleting("contacts/ct_1", "Delete contact", "Title", {}, atOnce);
    await answer(false);
    expect(toasts()).toHaveLength(2);
    if (!atOnce) {
      expect(input("Title").value).toBe("only typed");
      fireEvent.blur(input("Title"));
    }
    await act(slow.release);
    expect((await read(db, "contacts/ct_1")).title).toBe("only typed");
  });

  it("still says so when it was somebody else who deleted the record", async () => {
    const db = await seeded();
    await show(db, "#/contacts/ct_1");
    type("Title", "only typed");
    await act(() => db.doc("contacts/ct_1").delete());
    await waitFor(() => expect(toasts()).toHaveLength(1));
  });
});
