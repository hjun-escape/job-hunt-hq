import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildInterview } from "../../src/domain/factories";
import type { Settings } from "../../src/domain/types";
import { failingDb, heldDb } from "../store/gatedDb";
import { go } from "./go";

const NOW = "2026-09-11T00:00:00.000Z";
type Db = ReturnType<typeof createFakeDb>;
const put = (db: Db, path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
const read = async <T,>(db: Db, path: string) => (await db.doc(path).get()).data() as unknown as T;
const names = async (db: Db, collection: string, key: string) => (await db.collection(collection).get()).docs.map((d) => String(d.data()?.[key]));

/** Finds by label without role queries, which are slow on a page that lists every time zone. */
const box = (label: string): HTMLInputElement => {
  const found = document.querySelector(`input[aria-label="${label}"]`) ?? [...document.querySelectorAll("label")].find((l) => (l.querySelector(".field-label") ?? l).textContent === label)?.control;
  if (!found) throw new Error(`No box is labelled "${label}".`);
  return found as HTMLInputElement;
};
const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: "button" }));
const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const said = () => document.querySelector(".toasts")?.textContent;

/** Whether the box can be reached with Tab and copied from, and whether it takes a change. */
const stateOf = ({ disabled, readOnly }: HTMLInputElement) => (disabled ? "switched off" : readOnly ? "read-only" : "open");

/** A box for something that is not stored yet. `fields` holds what is typed, by label, and `more` what is typed next. */
interface Adding {
  hash: string;
  tab?: string;
  fields: Record<string, string>;
  more: Record<string, string>;
  /** The button that adds it. Without one, Enter does. */
  button?: string;
  /** What has been stored of `fields` or `more`. */
  stored: (db: Db) => Promise<unknown[]>;
}
const record = (hash: string, label: string, button: string, collection: string, key: string): Adding => ({
  hash, button, fields: { [label]: "first" }, more: { [label]: "second" }, stored: async (db) => (await names(db, collection, key)).filter((n) => ["first", "second"].includes(n)),
});
const NOTE: Adding = {
  hash: "#/applications/app_1", tab: "Activity", fields: { "New note": "first" }, more: { "New note": "second" },
  stored: async (db) => (await read<{ activity: { text: string }[] }>(db, "applications/app_1")).activity.map((a) => a.text),
};
const TAG: Adding = { hash: "#/applications/app_1", fields: { Tags: "first" }, more: { Tags: "second" }, stored: async (db) => (await read<{ tags: string[] }>(db, "applications/app_1")).tags };
const STAGE: Adding = {
  hash: "#/settings", button: "Add", fields: { "New entry": "first", "Where it belongs": "after:preparing" }, more: { "New entry": "second", "Where it belongs": "won" },
  stored: async (db) => (await read<Settings>(db, "settings/main")).pickLists.statuses.map((s) => s.label).filter((l) => ["first", "second"].includes(l)),
};
const KEPT: [string, Adding][] = [
  ["a note on an application", NOTE],
  ["a checklist item", { hash: "#/interviews/iv_1", button: "Add item", fields: { "New checklist item": "first" }, more: { "New checklist item": "second" }, stored: async (db) => (await read<{ prepChecklist: { text: string }[] }>(db, "interviews/iv_1")).prepChecklist.map((c) => c.text) }],
  ["a source of a company", {
    hash: "#/companies/co_1", button: "Add source", fields: { "Source label": "Blog", "Source URL": "https://a.example" }, more: { "Source label": "News", "Source URL": "https://b.example" },
    stored: async (db) => (await read<{ sources: object[] }>(db, "companies/co_1")).sources,
  }],
  ["an entry of a pick list", STAGE],
  ["an exchange rate", { hash: "#/settings", button: "Add rate", fields: { "Currency code": "usd", Rate: "1.36" }, more: { "Currency code": "eur", Rate: "1.5" }, stored: async (db) => Object.keys((await read<Settings>(db, "settings/main")).fxRates) }],
  ["a new contact", record("#/contacts", "New contact name", "Add contact", "contacts", "name")],
  ["a new company", record("#/companies", "New company", "Add company", "companies", "name")],
  ["a new answer", record("#/answers", "New answer title", "Add answer", "answers", "title")],
  ["a new prep item", record("#/prep", "New prep title", "Add prep item", "prep", "title")],
  ["a new asset", record("#/assets", "New asset name", "Add asset", "assets", "name")],
];
const ALL: [string, Adding][] = [...KEPT, ["a tag", TAG]];

async function open(what: Adding) {
  const db = createFakeDb();
  await put(db, "settings/main", { ...defaultSettings("America/Toronto", NOW), fxRates: {} });
  await put(db, "profile/main", defaultProfile(NOW));
  await put(db, "companies/co_1", buildCompany({ name: "Acme" }, "co_1", NOW));
  for (const [id, title] of [["app_1", "Backend Engineer"], ["app_2", "Data Engineer"]]) {
    await put(db, `applications/${id}`, buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "applied" }, id, NOW));
  }
  await put(db, "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW));
  const slow = heldDb(db);
  const ending = failingDb(slow.db);
  window.location.hash = what.hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(ending.db) }} />);
  await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading…|Connecting to storage/));
  const show = () => { if (what.tab) fireEvent.click(screen.getByText(what.tab, { selector: "[role=tab]" })); };
  show();
  return {
    db,
    slow,
    /** The storage is gone from now on. */
    fail: async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); // the app logs why
      await act(async () => ending.fail());
      warn.mockRestore();
    },
    fill: (fields: Record<string, string>) => { for (const [label, text] of Object.entries(fields)) type(label, text); },
    typed: () => Object.fromEntries(Object.keys(what.fields).map((label) => [label, box(label).value])),
    add: () => { if (what.button) press(what.button); else fireEvent.keyDown(box(Object.keys(what.fields)[0]), { key: "Enter" }); },
    comeBack: async () => { await go(what.hash); show(); },
    stored: () => what.stored(db),
  };
}
const blank = (what: Adding) => Object.fromEntries(Object.keys(what.fields).map((label) => [label, ""]));

describe("text for something new", () => {
  it.each(KEPT)("%s: is there again after another page was open", async (_name, what) => {
    const { fill, typed, comeBack, stored } = await open(what);
    fill(what.fields);
    await go("#/");
    await comeBack();
    expect(typed()).toEqual(what.fields);
    expect(await stored()).toEqual([]);
  });

  it.each(ALL)("%s: is back in its box when it could not be saved, and can be added again", async (_name, what) => {
    const { slow, fill, typed, add, stored } = await open(what);
    fill(what.fields);
    add();
    await act(() => slow.release(false));
    expect(said()).toMatch(/rejected as invalid/);
    expect(typed()).toEqual(what.fields);
    add();
    await act(slow.release);
    expect(await stored()).toHaveLength(1);
    expect(typed()).toEqual(blank(what));
  });

  it.each(ALL)("%s: is added once when the person asks for it twice", async (_name, what) => {
    const { slow, fill, typed, add, stored } = await open(what);
    fill(what.fields);
    add();
    add();
    await act(slow.release);
    await act(slow.release);
    expect(await stored()).toHaveLength(1);
    expect(typed()).toEqual(blank(what));
  });

  it.each(ALL)("%s: what is typed while it is being saved stays, and can be added next", async (_name, what) => {
    const { slow, fill, typed, add, stored } = await open(what);
    fill(what.fields);
    add();
    fill(what.more);
    await act(slow.release);
    expect(await stored()).toHaveLength(1);
    expect(typed()).toEqual(what.more);
    add();
    await act(slow.release);
    expect(await stored()).toHaveLength(2);
    expect(typed()).toEqual(blank(what));
  });

  it.each(ALL)("%s: can still be reached and copied when the storage fails, and Enter does not try to save it", async (_name, what) => {
    const { slow, fail, fill, typed, add, stored } = await open(what);
    const labels = Object.keys(what.fields);
    expect(labels.map((label) => stateOf(box(label)))).toEqual(labels.map(() => "open"));
    fill(what.fields);
    await fail();
    expect(document.querySelector("[role=alert]")?.textContent).toMatch(/^Storage is unavailable/);
    // A list to choose from cannot be read-only. Its choice can still be seen.
    expect(labels.map((label) => stateOf(box(label)))).toEqual(labels.map((label) => (box(label).tagName === "SELECT" ? "switched off" : "read-only")));
    fireEvent.keyDown(box(labels[0]), { key: "Enter" });
    add();
    await act(slow.release);
    expect(said()).toBe("");
    expect(typed()).toEqual(what.fields);
    expect(await stored()).toEqual([]);
  });

  it.each(ALL)("%s: a box with nothing in it is switched off when the storage fails", async (_name, what) => {
    const { fail, typed } = await open(what);
    await fail();
    const labels = Object.keys(what.fields);
    expect(labels.map((label) => stateOf(box(label)))).toEqual(labels.map(() => "switched off"));
    expect(typed()).toEqual(blank(what));
  });

  it("the form of a new application: can still be reached and copied when the storage fails, and is not sent", async () => {
    const { db, slow, fail } = await open({ hash: "#/applications", fields: {}, more: {}, stored: async () => [] });
    press("Add job");
    const typed = { "Role title": "Platform Engineer", Company: "Tidewater", "Posting URL": "https://example.com/jobs/1" };
    for (const [label, text] of Object.entries(typed)) type(label, text);
    await fail();
    expect(Object.keys(typed).map((label) => [label, stateOf(box(label)), box(label).value])).toEqual(Object.entries(typed).map(([label, text]) => [label, "read-only", text]));
    fireEvent.keyDown(box("Role title"), { key: "Enter" });
    press("Create");
    await act(slow.release);
    expect(said()).toBe("");
    expect(await names(db, "companies", "name")).toEqual(["Acme"]);
  });

  const opener = () => screen.queryByText("Add job", { selector: "button" });
  it.each(["Role title", "Company", "Posting URL"])("the form of a new application: can be opened again after the storage failed while a text stands in its box %s", async (label) => {
    const { fail } = await open({ hash: "#/applications", fields: {}, more: {}, stored: async () => [] });
    press("Add job");
    type(label, "Tidewater");
    await fail();
    fireEvent.click(screen.getByLabelText("Close"));
    await waitFor(() => expect(document.querySelector("[role=dialog]")).toBeNull());
    expect(opener()).toBeTruthy();
    await go("#/");
    await go("#/applications");
    press("Add job");
    const labels = ["Role title", "Company", "Posting URL"];
    expect(labels.map((one) => stateOf(box(one)))).toEqual(labels.map((one) => (one === label ? "read-only" : "switched off")));
    expect(box(label).value).toBe("Tidewater");
  });

  it("the form of a new application: cannot be opened after the storage failed when there is no text in it", async () => {
    const { fail } = await open({ hash: "#/applications", fields: {}, more: {}, stored: async () => [] });
    press("Add job");
    fireEvent.change(document.querySelector("#qa-channel")!, { target: { value: "referral" } });
    fireEvent.click(screen.getByLabelText("Close"));
    await waitFor(() => expect(document.querySelector("[role=dialog]")).toBeNull());
    expect(opener()).toBeTruthy();
    await fail();
    expect(opener()).toBeNull();
  });

  it("comes back once there is room when something newer was typed before the save failed", async () => {
    const { slow, fill, typed, add, stored } = await open(NOTE);
    fill({ "New note": "first" });
    add();
    fill({ "New note": "second" });
    await act(() => slow.release(false));
    expect(typed()).toEqual({ "New note": "second" });
    add();
    expect(typed()).toEqual({ "New note": "first" });
    await act(slow.release);
    add();
    await act(slow.release);
    expect(await stored()).toEqual(["second", "first"]);
    expect(typed()).toEqual({ "New note": "" });
  });

  it("is back in its box when the save fails while another page is open", async () => {
    const { slow, fill, typed, add, comeBack } = await open(NOTE);
    fill(NOTE.fields);
    add();
    await go("#/");
    await act(() => slow.release(false));
    expect(said()).toMatch(/rejected as invalid/);
    await comeBack();
    expect(typed()).toEqual(NOTE.fields);
  });

  it("finds its box empty when only the place for the next stage was chosen before the save failed", async () => {
    const { slow, fill, typed, add, comeBack, stored } = await open(STAGE);
    fill(STAGE.fields);
    add();
    fill({ "Where it belongs": "won" });
    await go("#/");
    await act(() => slow.release(false));
    await comeBack();
    expect(typed()).toEqual(STAGE.fields);
    add();
    await act(slow.release);
    expect(await stored()).toEqual(["first"]);
  });

  it("stays with its application, through its other tabs and after the drawer is closed", async () => {
    const { fill, typed } = await open(NOTE);
    fill({ "New note": "half a note" });
    const tab = (name: string) => fireEvent.click(screen.getByText(name, { selector: "[role=tab]" }));
    tab("Notes");
    tab("Activity");
    expect(typed()).toEqual({ "New note": "half a note" });
    await go("#/applications/app_2");
    expect(typed()).toEqual({ "New note": "" });
    fireEvent.click(screen.getByLabelText("Close"));
    await waitFor(() => expect(document.querySelector("[role=dialog]")).toBeNull());
    await go("#/applications/app_1");
    tab("Activity");
    expect(typed()).toEqual({ "New note": "half a note" });
  });

  it("is not added by the Enter that only finishes a Korean syllable", async () => {
    const { slow, fill, add, stored } = await open(NOTE);
    fill({ "New note": "안녕하세요" });
    // Chrome reports that key press twice, first as part of the composition.
    fireEvent.keyDown(box("New note"), { key: "Enter", isComposing: true });
    expect(box("New note").value).toBe("안녕하세요");
    add();
    await act(slow.release);
    await act(slow.release);
    expect(await stored()).toEqual(["안녕하세요"]);
  });

  it("saves a tag still being typed when the browser's Back button closes the drawer", async () => {
    const { slow, fill, stored } = await open(TAG);
    box("Tags").focus();
    fill({ Tags: "referral" });
    await go("#/applications");
    await act(slow.release);
    expect(await stored()).toEqual(["referral"]);
  });

  it("leaves the box empty when only spaces are typed there, and saves nothing", async () => {
    const { slow, stored } = await open(TAG);
    const tags = box("Tags");
    tags.focus();
    act(() => { type("Tags", "  "); tags.blur(); });
    await act(slow.release);
    expect([box("Tags").value, await stored()]).toEqual(["", []]);
  });

  it("adds a new application with the country and channel its form shows, also when the kept ones have been archived since", async () => {
    const { db, slow } = await open({ hash: "#/applications", fields: {}, more: {}, stored: async () => [] });
    const settings = await read<Settings>(db, "settings/main");
    const { countries, channels } = settings.pickLists;
    press("Add job");
    type("Role title", "Platform Engineer");
    type("Company", "Acme");
    type("Country", countries[1].id);
    type("Channel", channels[1].id);
    await go("#/");
    const archive = <T extends { id: string }>(list: T[]) => list.map((e) => (e.id === list[1].id ? { ...e, archived: true } : e));
    await act(() => put(db, "settings/main", { ...settings, pickLists: { ...settings.pickLists, countries: archive(countries), channels: archive(channels) } }));
    await go("#/applications");
    press("Add job");
    const shown = [box("Country").value, box("Channel").value];
    expect(shown).toEqual([countries[0].id, channels[0].id]);
    press("Create");
    await act(slow.release);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/applications\/app_/));
    const added = await read<{ countryId: string; channelId: string }>(db, window.location.hash.slice(2));
    expect([added.countryId, added.channelId]).toEqual(shown);
  });

  it("shows a new application's form as it was left, and keeps what is typed while it is being saved", async () => {
    const { slow } = await open({ hash: "#/applications", fields: {}, more: {}, stored: async () => [] });
    press("Add job");
    type("Role title", "Platform Engineer");
    type("Company", "Acme");
    await go("#/");
    await go("#/applications");
    press("Add job");
    expect([box("Role title").value, box("Company").value]).toEqual(["Platform Engineer", "Acme"]);
    press("Create");
    type("Role title", "Site Engineer");
    await act(slow.release);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/applications\/app_/));
    press("Add job");
    // The new record is open too.
    const form = screen.getAllByRole("dialog").find((dialog) => dialog.textContent?.startsWith("Add job"))!;
    expect(within(form).getByLabelText<HTMLInputElement>("Role title").value).toBe("Site Engineer");
  });

  it("does not add a new application twice when its form comes back before it is saved", async () => {
    const { db, slow } = await open({ hash: "#/applications", fields: {}, more: {}, stored: async () => [] });
    const create = () => screen.getByText<HTMLButtonElement>("Create", { selector: "button" });
    const comeBack = async () => { await go("#/"); await go("#/applications"); press("Add job"); };
    press("Add job");
    type("Role title", "Platform Engineer");
    type("Company", "Fresh Co");
    press("Create");
    await comeBack();
    expect([box("Role title").value, create().disabled, document.querySelector(".drawer-foot")?.textContent]).toEqual(["Platform Engineer", true, "Saving…Create"]);
    await act(() => slow.release(false));
    expect([box("Role title").value, create().disabled]).toEqual(["Platform Engineer", false]);
    press("Create");
    await comeBack();
    await act(slow.release);
    expect(create().disabled).toBe(true);
    await act(slow.release);
    expect([box("Role title").value, box("Company").value, create().disabled]).toEqual(["", "", true]);
    expect(document.querySelector(".drawer-foot")?.textContent).toBe("Create");
    expect((await names(db, "companies", "name")).filter((n) => n === "Fresh Co")).toHaveLength(1);
    expect((await names(db, "applications", "title")).filter((n) => n === "Platform Engineer")).toHaveLength(1);
  });

  const WITH_A_KIND = [
    ["contact", "#/contacts", "New contact name", "Add contact", "contactRelationships", "contacts", "relationshipId"],
    ["answer", "#/answers", "New answer title", "Add answer", "answerKinds", "answers", "kindId"],
    ["prep item", "#/prep", "New prep title", "Add prep item", "prepKinds", "prep", "kindId"],
    ["asset", "#/assets", "New asset name", "Add asset", "assetKinds", "assets", "kindId"],
  ] as const;

  /** The page's filter lists the same kinds and comes before it. */
  const kindSelect = (id: string) => [...document.querySelectorAll("select")].filter((s) => [...s.options].some((o) => o.value === id)).at(-1) as HTMLSelectElement;

  it.each(WITH_A_KIND)("adds a new %s as what its list shows, also when the kept choice has been archived since", async (_name, hash, label, button, list, collection, key) => {
    const { db, slow } = await open({ hash, fields: {}, more: {}, stored: async () => [] });
    const settings = await read<Settings>(db, "settings/main");
    const [first, chosen] = settings.pickLists[list];
    const select = () => kindSelect(first.id);
    fireEvent.change(select(), { target: { value: chosen.id } });
    type(label, "first");
    await go("#/");
    await go(hash);
    expect(select().value).toBe(chosen.id);
    await go("#/");
    await act(() => put(db, "settings/main", { ...settings, pickLists: { ...settings.pickLists, [list]: settings.pickLists[list].map((e) => (e.id === chosen.id ? { ...e, archived: true } : e)) } }));
    await go(hash);
    const shown = select().value;
    expect(shown).toBe(first.id);
    press(button);
    await act(slow.release);
    expect(await names(db, collection, key)).toEqual([shown]);
  });

  it.each(WITH_A_KIND)("keeps the choice for a new %s only for as long as its name is not stored", async (_name, hash, label, button, list, collection, key) => {
    const { db, slow } = await open({ hash, fields: {}, more: {}, stored: async () => [] });
    const [first, chosen] = (await read<Settings>(db, "settings/main")).pickLists[list];
    fireEvent.change(kindSelect(first.id), { target: { value: chosen.id } });
    type(label, "first");
    press(button);
    await go("#/");
    await act(() => slow.release(false));
    await go(hash);
    expect([box(label).value, kindSelect(first.id).value]).toEqual(["first", chosen.id]);
    press(button);
    await act(slow.release);
    expect(await names(db, collection, key)).toEqual([chosen.id]);
    await go("#/");
    await go(hash);
    expect(kindSelect(first.id).value).toBe(first.id);
  });
});
