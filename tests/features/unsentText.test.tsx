import { describe, it, expect } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { heldDb } from "../store/gatedDb";

const NOW = "2026-09-11T00:00:00.000Z";
type Db = ReturnType<typeof createFakeDb>;
const put = (db: Db, path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
const read = async <T,>(db: Db, path: string) => (await db.doc(path).get()).data() as unknown as T;

/** Finds by label without role queries, which are slow on a page that lists every time zone. */
const box = (label: string): HTMLInputElement => {
  const found = document.querySelector(`input[aria-label="${label}"]`) ?? [...document.querySelectorAll("label")].find((l) => l.textContent === label)?.control;
  if (!found) throw new Error(`No box is labelled "${label}".`);
  return found as HTMLInputElement;
};
const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: "button" }));
const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((r) => setTimeout(r, 0)); });
const said = () => document.querySelector(".toasts")?.textContent;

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
const NOTE: Adding = {
  hash: "#/applications/app_1", tab: "Activity", fields: { "New note": "first" }, more: { "New note": "second" },
  stored: async (db) => (await read<{ activity: { text: string }[] }>(db, "applications/app_1")).activity.map((a) => a.text),
};
const KEPT: [string, Adding][] = [
  ["a note on an application", NOTE],
];

async function open(what: Adding) {
  const db = createFakeDb();
  await put(db, "settings/main", { ...defaultSettings("America/Toronto", NOW), fxRates: {} });
  await put(db, "profile/main", defaultProfile(NOW));
  await put(db, "companies/co_1", buildCompany({ name: "Acme" }, "co_1", NOW));
  for (const [id, title] of [["app_1", "Backend Engineer"], ["app_2", "Data Engineer"]]) {
    await put(db, `applications/${id}`, buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "applied" }, id, NOW));
  }
  const slow = heldDb(db);
  window.location.hash = what.hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(slow.db) }} />);
  await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading…|Connecting to storage/));
  const show = () => { if (what.tab) fireEvent.click(screen.getByText(what.tab, { selector: "[role=tab]" })); };
  show();
  return {
    slow,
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

  it.each(KEPT)("%s: is back in its box when it could not be saved, and can be added again", async (_name, what) => {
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

  it.each(KEPT)("%s: is added once when the person asks for it twice", async (_name, what) => {
    const { slow, fill, typed, add, stored } = await open(what);
    fill(what.fields);
    add();
    add();
    await act(slow.release);
    await act(slow.release);
    expect(await stored()).toHaveLength(1);
    expect(typed()).toEqual(blank(what));
  });

  it.each(KEPT)("%s: what is typed while it is being saved stays, and can be added next", async (_name, what) => {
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
});
