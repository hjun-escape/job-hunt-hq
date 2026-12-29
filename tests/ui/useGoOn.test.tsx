import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultProfile } from "../../src/domain/defaults";
import { buildAnswer } from "../../src/domain/factories";
import type { ChecklistItem } from "../../src/domain/types";
import { ChecklistEditor } from "../../src/features/interviews/ChecklistEditor";
import { PROFILE_PATH } from "../../src/store/sync";
import { ToastProvider, useToast, type ToastApi } from "../../src/ui/Toast";
import { go, openAt, pass } from "../app/openAt";
import { app, now, round, settings } from "../domain/made";

afterEach(() => { vi.useRealTimers(); });

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const focused = () => { const el = document.activeElement!; return el === document.body ? "nobody" : el.getAttribute("aria-label") ?? (el as HTMLInputElement).labels?.[0]?.textContent ?? el.textContent; };
/** Enter or Space on a button. A click of those has no number. */
const pressByKey = async (name: string) => {
  const el = button(name);
  act(() => el.focus()); fireEvent.click(el, { detail: 0 }); await pass(0);
};

const at = "2026-12-01T12:00:00.000Z";
describe("the focus goes on after a press without a pointer that takes the button away, with", () => {
  const phones = [{ label: "CA", value: "1" }, { label: "KR", value: "2" }, { label: "US", value: "3" }];
  const openProfile = async () => {
    const db = await openAt(now, { hash: "#/profile" });
    await act(() => db.doc(PROFILE_PATH).set({ ...defaultProfile(at), phones } as unknown as Record<string, unknown>)); await pass(0);
  };
  it("the next row, and after the last one with the button that adds one", async () => {
    await openProfile();
    await pressByKey("Remove Phone numbers 2");
    expect([focused(), (document.activeElement as HTMLInputElement).value]).toEqual(["Phone numbers 2 Label", "US"]);
    await pressByKey("Remove Phone numbers 2"); expect(focused()).toBe("Add phone");
    await pressByKey("Remove Phone numbers 1"); expect(focused()).toBe("Add phone");
  });
  it("the box that adds a tag, an item, a source", async () => {
    const db = await openAt(now, { hash: "#/", apps: [app("Fernway")], interviews: [round("Fernway", "2026-12-28T10:00", { prepChecklist: [{ id: "a", text: "Read", done: false }, { id: "b", text: "Rest", done: false }] })] });
    const company = (await db.doc("companies/Fernway").get()).data()!;
    await act(() => db.doc("companies/Fernway").set({ ...company, cities: ["Oslo", "Lima"], sources: [{ label: "One", url: "https://one.example" }, { label: "Two", url: "https://two.example" }] })); await pass(0);
    await go("#/companies/Fernway");
    await pressByKey("Remove Oslo"); expect(focused()).toBe("Office cities");
    await pressByKey("Remove source One"); expect(focused()).toBe("Two");
    await pressByKey("Remove source Two"); expect(focused()).toBe("Source label");
    await go("#/interviews/Fernway-2026-12-28T10-00");
    await pressByKey("Remove Read (item 1)"); expect(focused()).toBe("Rest");
    await pressByKey("Remove Rest (item 1)"); expect(focused()).toBe("New checklist item");
    await pressByKey("Clear"); expect(focused()).toMatch(/ date and time$/);
  });
  it("the next answer of a job, and the box that attaches one", async () => {
    const answers = ["Why us", "Notice"].map((title, n) => buildAnswer({ title, kindId: "answer" }, `an_${n}`, at));
    const db = await openAt(now, { apps: [app("Fernway", "saved", { answerIds: ["an_0", "an_1"] })] });
    await act(async () => { for (const one of answers) await db.doc(`answers/${one.id}`).set({ ...one }); }); await pass(0);
    await go("#/applications/Fernway"); fireEvent.click(screen.getByRole("tab", { name: /^Answers/ }));
    await pressByKey("Detach Why us"); expect(focused()).toBe("Notice");
    await pressByKey("Detach Notice"); expect(focused()).toBe("Attach answer");
  });
  it("the next entry of a list in Settings, and the other arrow where one is used up", async () => {
    await openAt(now, { hash: "#/settings" });
    const [first, second, third] = settings.pickLists.statuses.map(({ id }) => id);
    await pressByKey(`Move up ${third}`); expect(focused()).toBe(`Move up ${third}`);
    await pressByKey(`Move up ${third}`); expect(focused()).toBe(`Move down ${third}`);
    await pressByKey(`Delete ${second}`); expect(focused()).toBe(`Label ${settings.pickLists.statuses[3].id}`);
    await pressByKey(`Move down ${first}`); expect(focused()).toBe(`Move down ${first}`);
  });
  it("the next message that gives a text back, and then the page", async () => {
    let toast!: ToastApi;
    const Page = () => { toast = useToast(); return null; };
    render(<><main id="main" tabIndex={-1} aria-label="the page"><h1 aria-label="the heading">Prep</h1></main><ToastProvider><Page /></ToastProvider></>);
    act(() => { toast.show("Not saved: Lima.", "error", "Lima"); toast.show("Not saved: Oslo.", "error", "Oslo"); });
    const dismiss = () => { const [first] = screen.getAllByRole("button", { name: "Dismiss" }); act(() => first.focus()); fireEvent.click(first, { detail: 0 }); };
    dismiss(); expect([focused(), document.activeElement?.closest(".toast")?.textContent]).toEqual(["Copy", expect.stringContaining("Oslo")]);
    dismiss(); expect(focused()).toBe("the heading");
  });
});

describe("the focus stays where the person has it", () => {
  const items: ChecklistItem[] = [{ id: "a", text: "Read", done: false }, { id: "b", text: "Rest", done: false }];
  const draw = (some: ChecklistItem[]) => <ChecklistEditor items={some} onChange={() => new Promise<boolean>(() => {})} />;
  it("with a pointer, which brings up no keyboard on a phone", () => {
    const { rerender } = render(draw(items)), first = button("Remove Read (item 1)");
    act(() => first.focus()); fireEvent.click(first, { detail: 1 }); rerender(draw(items.slice(1)));
    expect(focused()).toBe("nobody");
  });
  it("where they went on before the entry was gone, and on the button as long as that is still there", () => {
    const { rerender } = render(draw(items)), first = button("Remove Read (item 1)"), box = screen.getByLabelText("New checklist item");
    act(() => first.focus()); fireEvent.click(first, { detail: 0 }); rerender(draw([...items]));
    expect(document.activeElement).toBe(first);
    act(() => box.focus()); rerender(draw(items.slice(1)));
    expect(document.activeElement).toBe(box);
  });
  it("on a button that copies, where the browser has only the old way of that", async () => {
    await openAt(now, { hash: "#/profile" });
    const copy = vi.fn(() => true); (document as { execCommand?: unknown }).execCommand = copy;
    try {
      await pressByKey("Copy identity");
      expect([copy.mock.calls, focused(), screen.getByText("Copied").tagName]).toEqual([[["copy"]], "Copy identity", "SPAN"]);
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });
});
