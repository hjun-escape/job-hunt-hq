import { afterEach, describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { Application } from "../../src/domain/types";
import { media, openAt, pass } from "../app/openAt";
import { app, now, step } from "../domain/made";
import { heldDb } from "../store/gatedDb";

afterEach(() => { media(); vi.useRealTimers(); });

const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Waiting for them" });
const type = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  field.focus();
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
  await pass(0);
};

describe("Waiting for them, on the application", () => {
  /** Opens the job at Clover Legal. Gives back a look at its stored step: those of the three fields that are there. */
  async function open(extra: Partial<Application>, seed: Parameters<typeof openAt>[1] = {}) {
    const db = await openAt(now, { hash: "#/applications/Clover-Legal", apps: [app("Clover Legal", "applied", extra)], ...seed });
    return async () => {
      const job = (await db.doc("applications/Clover-Legal").get()).data() ?? {};
      return Object.fromEntries(Object.entries(job).filter(([name]) => name.startsWith("nextAction")));
    };
  }

  it("is ticked on the application, stays with a new date, and goes with a new step", async () => {
    const db = await openAt(now, { hash: "#/applications/Clover-Legal", apps: [app("Clover Legal", "applied", step("Wait for a reply", "2026-12-20"))] });
    const stored = async () => (await db.doc("applications/Clover-Legal").get()).data()?.nextActionWaiting;
    fireEvent.click(box()); await type("Next action due", "2026-12-29");
    expect([box().checked, await stored()]).toEqual([true, true]);
    await type("Next action", "Send thank-you note");
    expect([box().checked, await stored()]).toEqual([false, undefined]);
  });

  it("asks for a step first, and takes a tick that comes while the new step is still being stored", async () => {
    let held!: ReturnType<typeof heldDb>;
    await openAt(now, { hash: "#/applications/Fernway", apps: [app("Fernway")], db: (real) => (held = heldDb(real)).db });
    const land = async () => { const landing = held.release(); await pass(10); await landing; await pass(0); };
    fireEvent.click(box()); await pass(0);
    expect([box().checked, screen.queryByText("Write the next action first, then tick this.")]).toEqual([false, expect.anything()]);
    await type("Next action", "Wait for a reply"); fireEvent.click(box()); await land(); await land();
    expect(box().checked).toBe(true);
  });

  it("stores no field when the tick is taken away, and leaves the step", async () => {
    const stored = await open(step("Wait for a reply", "2026-12-20", true));
    expect(box().checked).toBe(true);
    fireEvent.click(box()); await pass(0);
    expect([box().checked, await stored()]).toEqual([false, { nextAction: "Wait for a reply", nextActionDue: "2026-12-20" }]);
  });

  it("stays when the text comes out the same, because only spaces were typed", async () => {
    const stored = await open(step("Wait for a reply", undefined, true));
    await type("Next action", "Wait for a reply ");
    expect([box().checked, await stored()]).toEqual([true, { nextAction: "Wait for a reply", nextActionWaiting: true }]);
  });

  it("stays with the first text of a step that was only a date, and goes with another one", async () => {
    const stored = await open({});
    await type("Next action due", "2026-12-29"); fireEvent.click(box()); await pass(0);
    await type("Next action", "Wait for a reply");
    expect([box().checked, await stored()]).toEqual([true, step("Wait for a reply", "2026-12-29", true)]);
    await type("Next action", "Send thank-you note");
    expect([box().checked, await stored()]).toEqual([false, step("Send thank-you note", "2026-12-29")]);
  });

  it("goes when the text is emptied, although the date stays", async () => {
    const stored = await open(step("Wait for a reply", "2026-12-20", true));
    await type("Next action", "");
    expect([box().checked, await stored()]).toEqual([false, { nextActionDue: "2026-12-20" }]);
  });

  it("can be ticked for a step that has only a date, and goes with that date", async () => {
    const stored = await open(step(undefined, "2026-12-20"));
    fireEvent.click(box()); await pass(0);
    expect([box().checked, await stored()]).toEqual([true, { nextActionDue: "2026-12-20", nextActionWaiting: true }]);
    await type("Next action due", "");
    expect([box().checked, await stored()]).toEqual([false, {}]);
  });

  it.each<[string, Partial<Application>]>([
    ["that was left on a job without a step", { nextActionWaiting: true }],
    ["that an import wrote as a word that is no yes", { ...step("Wait for a reply"), nextActionWaiting: "later" as never }],
  ])("does not take over a mark %s, also when a date is written", async (_, left) => {
    const stored = await open(left);
    expect(box().checked).toBe(false);
    await type("Next action due", "2026-12-29");
    expect(box().checked).toBe(false);
    expect(await stored()).toEqual({ ...(left.nextAction ? { nextAction: left.nextAction } : {}), nextActionDue: "2026-12-29" });
  });

  // The page still shows the old step when the second box is used, so what the first one wrote has to come from the record.
  const write = (text: string) => () => type("Next action", text);
  const due = (day: string) => () => type("Next action due", day);
  const click = async () => { fireEvent.click(box()); await pass(0); };
  it.each<[string, Partial<Application>, () => Promise<void>, () => Promise<void>, Partial<Application>]>([
    ["a date and then the text", {}, due("2026-12-29"), write("Wait for a reply"), step("Wait for a reply", "2026-12-29")],
    ["a tick and then the same text", step("Wait for a reply"), click, write("Wait for a reply "), step("Wait for a reply", undefined, true)],
    ["a new date and then a tick", step("Wait for a reply", "2026-12-20"), due("2026-12-29"), click, step("Wait for a reply", "2026-12-29", true)],
    ["a new text and then a tick", step("Call back"), write("Wait for a reply"), click, step("Wait for a reply", undefined, true)],
    ["a new date and then an untick", step("Wait for a reply", "2026-12-20", true), due("2026-12-29"), click, step("Wait for a reply", "2026-12-29")],
    ["a new text and then an untick", step("Wait for a reply", undefined, true), write("Call back"), click, step("Call back")],
    ["a text and then the date", {}, write("Wait for a reply"), due("2026-12-29"), step("Wait for a reply", "2026-12-29")],
    ["a tick and then a new date", step("Wait for a reply", "2026-12-20"), click, due("2026-12-29"), step("Wait for a reply", "2026-12-29", true)],
    ["a tick and then the first text", step(undefined, "2026-12-20"), click, write("Wait for a reply"), step("Wait for a reply", "2026-12-20", true)],
    ["a first text and then another", step(undefined, "2026-12-20", true), write("Wait for a reply"), write("Call back"), step("Call back", "2026-12-20")],
  ])("keeps both, %s, when the second comes before the first is stored", async (_, before, first, second, after) => {
    let held!: ReturnType<typeof heldDb>;
    const stored = await open(before, { db: (real) => (held = heldDb(real)).db });
    const land = async () => { const landing = held.release(); await pass(10); await landing; await pass(0); };
    await first(); await second();
    expect(await stored()).toEqual(before);
    await land(); await land();
    expect([box().checked, await stored()]).toEqual([after.nextActionWaiting === true, after]);
  });

  // What the stylesheet goes by, so that the note is as wide as both and has room for two lines.
  it("stands with the due date and the note about it in one part of the last row", async () => {
    await open(step("Wait for a reply", "12/20/2026", true));
    const part = box().closest(".last-row > .step-due");
    expect(part?.querySelector(".field > .field-note")?.textContent).toBe('Stored as "12/20/2026", which this box cannot show.');
    expect(part?.contains(screen.getByLabelText("Next action due"))).toBe(true);
    expect(box().closest("label")?.className).toBe("row");
  });

  // A click right after typing comes before the step is stored, and one on a box that is switched off would be lost.
  it("is switched on also while there is no step", async () => {
    await open({});
    expect([box().checked, box().disabled]).toEqual([false, false]);
  });

  it("can be read and not changed by somebody who may only look", async () => {
    await open(step("Wait for a reply", "2026-12-20", true), { canEdit: false });
    expect([box().checked, box().disabled]).toEqual([true, true]);
  });
});

describe("Waiting for them, in the table", () => {
  const cell = (text: RegExp) => screen.getByText(text).closest("td") as HTMLElement;
  /** What a job's cell under "Next action" reads, and whether its date is red. */
  const nextOf = (company: string) => {
    const place = screen.getAllByRole("columnheader").findIndex((head) => head.textContent?.startsWith("Next action"));
    const next = screen.getByText(company).closest("tr")?.querySelectorAll("td")[place] as HTMLElement;
    return [next.textContent?.replace(/\s+/g, " ").trim(), next.querySelector(".chip-red") !== null];
  };

  it("reads Waiting in the table, and its date is not red", async () => {
    await openAt(now, { hash: "#/applications", apps: [app("Clover Legal", "applied", step("Wait for a reply", "2026-12-20", true)), app("Fernway", "applied", step("Call back", "2026-12-20"))] });
    expect([cell(/Wait for a reply/).textContent, cell(/Wait for a reply/).querySelector(".chip-red")]).toEqual(["Waiting Wait for a reply 2026-12-20", null]);
    expect(cell(/Call back/).querySelector(".chip-red")).toBeTruthy();
  });

  it("shows a step that is only a date, whether or not it waits, and goes by no mark without a step or of another kind", async () => {
    await openAt(now, { hash: "#/applications", apps: [
      app("Oakline", "applied", step(undefined, "2026-12-20", true)), app("Fernway", "applied", step(undefined, "2026-12-20")),
      app("Tidewater", "applied", step("Wait for a reply", undefined, true)), app("Sable Media", "applied", step(undefined, undefined, true)),
      app("Noru Bank", "applied", { ...step("Call back", "2026-12-20"), nextActionWaiting: "later" as never }),
      app("Lakehead", "applied", { ...step("Call back", "2026-12-20"), nextActionWaiting: "Yes" as never }),
    ] });
    expect(["Oakline", "Fernway", "Tidewater", "Sable Media", "Noru Bank", "Lakehead"].map(nextOf))
      .toEqual([["Waiting 2026-12-20", false], ["2026-12-20", true], ["Waiting Wait for a reply", false], [expect.not.stringContaining("Waiting"), false], ["Call back 2026-12-20", true], ["Waiting Call back 2026-12-20", false]]);
  });

  it("shows a step that an import stored as something else than a text, and the jobs around it", async () => {
    await openAt(now, { hash: "#/applications", apps: [app("Noru Bank"), app("Oakline", "applied", { nextAction: { text: "One" } as never }), app("Tidewater", "applied", step("Call back"))] });
    expect(["Noru Bank", "Oakline", "Tidewater"].map(nextOf)).toEqual([[expect.any(String), false], [expect.stringContaining("One"), false], ["Call back", false]]);
  });
});
