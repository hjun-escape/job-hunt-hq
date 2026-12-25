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
async function open(held = false) {
  const db = createFakeDb();
  const put = (path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
  await put("settings/main", defaultSettings("America/Toronto", NOW));
  if (held) await put("profile/main", defaultProfile(NOW));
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
});
