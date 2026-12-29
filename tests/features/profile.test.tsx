import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import type { Profile } from "../../src/domain/types";
import { heldDb } from "../store/gatedDb";

const NOW = "2026-09-11T00:00:00.000Z";

/** With `held`, each save waits for `land`. */
async function open(held = false, { settings = {}, profile = {} }: { settings?: object; profile?: object } = {}) {
  const db = createFakeDb();
  const put = (path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
  await put("settings/main", { ...defaultSettings("America/Toronto", NOW), ...settings });
  if (held) await put("profile/main", { ...defaultProfile(NOW), ...profile });
  const slow = heldDb(db);
  window.location.hash = "#/profile";
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(held ? slow.db : db) }} />);
  await screen.findByRole("heading", { name: "Profile" });
  const stored = async () => (await db.doc("profile/main").get()).data() as unknown as Profile;
  return { db, stored, land: (ok?: boolean) => act(() => slow.release(ok)) };
}

describe("Profile", () => {
  it("saves identity fields and an education row", async () => {
    const { stored } = await open();
    const name = screen.getByLabelText("Full name");
    fireEvent.change(name, { target: { value: "Ada Lovelace" } });
    fireEvent.blur(name);
    await waitFor(async () => expect((await stored()).name).toBe("Ada Lovelace"));
    fireEvent.click(screen.getByRole("button", { name: "Add education" }));
    const school = await screen.findByLabelText("Education 1 School");
    fireEvent.change(school, { target: { value: "UofT" } });
    fireEvent.blur(school);
    await waitFor(async () => expect((await stored()).education[0]?.school).toBe("UofT"));
  });

  it("saves work authorization per country and copies the form sentence", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { stored } = await open();
    fireEvent.change(screen.getByLabelText("Canada sponsorship needed"), { target: { value: "no" } });
    await waitFor(async () => expect((await stored()).workAuth.CA.needsSponsorship).toBe(false));
    const sentence = screen.getByLabelText("Canada form sentence");
    fireEvent.change(sentence, { target: { value: "I am a permanent resident of Canada and do not require sponsorship." } });
    fireEvent.blur(sentence);
    await waitFor(async () => expect((await stored()).workAuth.CA.formSentence).toMatch(/permanent resident/));
    fireEvent.click(screen.getByRole("button", { name: "Copy Canada form sentence" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("I am a permanent resident of Canada and do not require sponsorship."));
  });

  it("saves salary expectations per country", async () => {
    const { stored } = await open();
    const min = screen.getByLabelText("Korea salary min");
    fireEvent.change(min, { target: { value: "70000000" } });
    fireEvent.blur(min);
    await waitFor(async () => expect((await stored()).salaryExpectations.KR).toMatchObject({ min: 70000000, currency: "KRW" }));
  });

  it.each<[string, (doc: Profile, id: string) => unknown, mine: string, theirs: string, stored?: unknown]>([
    ["work status", (doc, id) => doc.workAuth[id].status, "PGWP", "Citizen"], ["permit type", (doc, id) => doc.workAuth[id].permitType, "Open", "F-4"], ["permit expires", (doc, id) => doc.workAuth[id].expiresAt, "2027-06-01", "2028-02-01"],
    ["form sentence", (doc, id) => doc.workAuth[id].formSentence, "I may work here.", "I need no permit."], ["notes", (doc, id) => doc.workAuth[id].notes, "Ask Noor Haddad", "Renewed"],
    ["salary min", (doc, id) => doc.salaryExpectations[id].min, "70000", "50", 70000], ["salary max", (doc, id) => doc.salaryExpectations[id].max, "90000", "60", 90000], ["salary currency", (doc, id) => doc.salaryExpectations[id].currency, "EUR", "KRW"],
  ])("keeps two countries with the same label apart while one of them is being saved: %s", async (field, of, mine, theirs, kept = mine) => {
    const settings = defaultSettings("America/Toronto", NOW), countries = [{ id: "CA", label: "Home" }, { id: "KR", label: "Home" }];
    const profile = { workAuth: { KR: { status: "Citizen", permitType: "F-4", expiresAt: "2028-02-01", needsSponsorship: null, formSentence: "I need no permit.", notes: "Renewed" } }, salaryExpectations: { KR: { min: 50, max: 60, currency: "KRW" } } };
    const { stored, land } = await open(true, { settings: { pickLists: { ...settings.pickLists, countries } }, profile });
    const boxes = () => screen.getAllByLabelText<HTMLInputElement>(`Home ${field}`), values = () => boxes().map((box) => box.value);
    const go = async (hash: string, heading: string) => { act(() => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }); await screen.findByRole("heading", { name: heading }); };
    expect(values()[1]).toBe(theirs);
    fireEvent.change(boxes()[0], { target: { value: mine } });
    fireEvent.blur(boxes()[0]);
    await go("#/answers", "Answers");
    await go("#/profile", "Profile");
    expect(values()).toEqual([mine, theirs]);
    await land();
    expect(values()).toEqual([mine, theirs]);
    expect([of(await stored(), "CA"), `${of(await stored(), "KR")}`]).toEqual([kept, theirs]);
  });

  it("saves voluntary self-identification answers one field at a time and copies the filled ones", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { stored } = await open();
    const type = (label: string, value: string) => {
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };
    type("Gender", " Woman ");
    type("Veteran status", "Not a protected veteran");
    await waitFor(async () => expect((await stored()).selfId).toEqual({ gender: "Woman", veteran: "Not a protected veteran" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy self-identification" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("Gender: Woman\nVeteran status: Not a protected veteran"));
    type("Gender", "");
    await waitFor(async () => expect((await stored()).selfId).toEqual({ veteran: "Not a protected veteran" }));
  });

  it("offers a field for each self-identification question forms ask", async () => {
    await open();
    for (const label of ["Gender", "Pronouns", "Sexual orientation", "Race or ethnicity", "Veteran status", "Disability"]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe("");
    }
  });

  it("stores self-identification answers typed quickly one after the other, and keeps one whose save is refused", async () => {
    const { stored, land } = await open(true);
    // The name a box is remembered by is its label, so no other box on the page may have the same one.
    const labels = [...document.querySelectorAll("label")].map((label) => label.textContent);
    expect(labels.filter((label, i) => labels.indexOf(label) !== i)).toEqual([]);
    const boxes = ["Gender", "Pronouns", "Disability"].map((label) => screen.getByLabelText(label) as HTMLInputElement);
    boxes.forEach((box, i) => {
      act(() => box.focus()); // which leaves the one before
      fireEvent.change(box, { target: { value: `answer ${i}` } });
    });
    act(() => boxes[2].blur());
    const said = () => boxes.map((box) => [box.value, box.closest(".field")?.querySelector(".field-note")?.textContent]);
    for (const ok of [true, false, true]) await land(ok);
    expect((await stored()).selfId).toEqual({ gender: "answer 0", disability: "answer 2" });
    expect(said()).toEqual([["answer 0", undefined], ["answer 1", "Not saved yet."], ["answer 2", undefined]]);
    act(() => boxes[1].focus());
    act(() => boxes[1].blur());
    await land();
    expect((await stored()).selfId).toEqual({ gender: "answer 0", pronouns: "answer 1", disability: "answer 2" });
    expect(said()[1]).toEqual(["answer 1", undefined]);
  });

  describe("with something else in place of a part, as an import can leave it", () => {
    const type = (label: string, value: string) => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.blur(screen.getByLabelText(label));
    };
    const box = (label: string) => screen.queryByLabelText<HTMLInputElement>(label)?.value;
    const none = { status: "", needsSponsorship: null, formSentence: "" };

    it("is shown where nothing stands, and copies the identity without a name and an address", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      const { stored, land } = await open(true, { profile: { name: null, email: 5, sensitiveNote: null, salaryExpectations: null, workAuth: null, selfId: null, phones: [{ label: "CA", value: "5" }] } });
      expect([box("Full name"), box("Email address"), box("Canada salary currency"), box("Canada work status"), box("Gender"), box("Where sensitive documents live")]).toEqual(["", "5", "CAD", "", "", ""]);
      expect(screen.queryAllByLabelText(/ note$/)).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Copy identity" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith("5\nCA: 5"));
      type("Canada salary min", "90000");
      await land();
      const { salaryExpectations, workAuth } = await stored();
      expect([salaryExpectations, workAuth]).toEqual([{ CA: { min: 90000, currency: "CAD" } }, defaultProfile(NOW).workAuth]);
    });

    it("shows a text in place of a country as the note on that country, and keeps it", async () => {
      const { stored, land } = await open(true, { profile: { salaryExpectations: { CA: "90k to 110k", TW: "Ask", KR: { min: 5 } }, workAuth: { CA: "Citizen", KR: null } } });
      expect([box("Canada salary note"), box("Canada salary currency"), box("Korea salary currency"), box("Korea salary note"), box("Canada notes"), box("Canada work status")]).toEqual(["90k to 110k", "CAD", "KRW", undefined, "Citizen", ""]);
      type("Canada salary min", "90000");
      await land();
      type("Canada work status", "Citizen");
      await land();
      const { salaryExpectations, workAuth } = await stored();
      expect(salaryExpectations).toEqual({ CA: { min: 90000, currency: "CAD", note: "90k to 110k" }, TW: { currency: "", note: "Ask" }, KR: { min: 5, currency: "" } });
      expect(workAuth).toEqual({ CA: { ...none, status: "Citizen", notes: "Citizen" } });
      type("Canada salary note", "");
      await land();
      expect([(await stored()).salaryExpectations.CA, box("Canada salary note")]).toEqual([{ min: 90000, currency: "CAD" }, ""]);
    });

    it.each<["salaryExpectations" | "workAuth" | "selfId", note: string, other: string, then: (profile: Profile) => unknown, object]>([
      ["salaryExpectations", "Salary expectations note", "Korea salary min", (doc) => doc.salaryExpectations.KR, { min: 5, currency: "KRW" }],
      ["workAuth", "Work authorization note", "Korea work status", (doc) => doc.workAuth.KR, { ...none, status: "5" }],
      ["selfId", "Self-identification note", "Gender", (doc) => ({ gender: doc.selfId?.gender }), { gender: "5" }],
    ])("shows a text in place of %s as a note of its own, and keeps it", async (part, note, other, of, then) => {
      const { stored, land } = await open(true, { profile: { [part]: "Rather not say" } });
      expect(box(note)).toBe("Rather not say");
      type(other, "5");
      await land();
      const held = (await stored())[part] as Record<string, unknown>;
      expect([held.note, of(await stored()), Object.keys(held).filter((key) => /^\d+$/.test(key))]).toEqual(["Rather not say", then, []]);
      type(note, "Ask me");
      await land();
      type(note, "");
      expect((await stored())[part]).toMatchObject({ note: "Ask me" });
      await land();
      expect([Object.keys((await stored())[part] ?? {}).includes("note"), box(note)]).toEqual([false, ""]);
    });
  });
});
