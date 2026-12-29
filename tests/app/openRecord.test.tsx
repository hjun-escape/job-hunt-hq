import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { PAGES, type PageProps } from "../../src/app/routes";
import { navigate } from "../../src/app/router";
import type { Company } from "../../src/domain/types";
import { useConfirm } from "../../src/ui/Confirm";
import { Drawer } from "../../src/ui/Drawer";
import { app, now, round } from "../domain/made";
import { go, media, openAt, pass, press } from "./openAt";

/** Whatever got the focus while it was out of reach. A browser refuses that, and jsdom does not. */
let refused: string[] = [];
const watch = ({ target }: FocusEvent) => { if ((target as Element).closest("[inert]")) refused.push((target as Element).outerHTML.slice(0, 80)); };
beforeEach(() => { refused = []; window.addEventListener("focusin", watch); });
afterEach(() => {
  window.removeEventListener("focusin", watch);
  media();
  cleanup(); // here, or the next test would find this app too when the last line fails
  vi.useRealTimers();
  expect(refused).toEqual([]);
});

const page = () => document.querySelector(".shell")!;
const records = () => screen.queryAllByRole("dialog");
const question = () => screen.queryByRole("alertdialog");
/** What the person can reach: the page, a record over it, or a question over both. The menu, the top bar and the page go
 * together. Messages can always be reached. */
function reach(): "the page" | "the record" | "the question" {
  const asked = question();
  for (const part of [".nav", ".topbar", "#main"]) expect(document.querySelector(part)!.closest(".shell")).toBe(page());
  for (const record of records()) expect([record.closest(".shell"), record.parentElement!.matches(".drawer-backdrop[inert]")]).toEqual([null, asked !== null]);
  for (const free of [asked, document.querySelector(".toasts")]) expect(free?.closest("[inert], .shell") ?? null).toBeNull();
  if (!page().hasAttribute("inert")) { expect([records(), asked]).toEqual([[], null]); return "the page"; }
  return asked ? "the question" : "the record";
}
const focused = () => document.activeElement;
/** Presses it as with a mouse, which gives it the focus first. jsdom follows a link only a moment after the press. */
async function pressOn(el: HTMLElement) {
  act(() => el.focus());
  fireEvent.click(el);
  await pass(1);
}
const rowOf = (company: string) => screen.getByText(company, { selector: "td *" }).closest("tr")!;

const CLOSINGS: [string, () => unknown][] = [
  ["its button", () => press("Close")],
  ["Escape", () => { fireEvent.keyDown(focused()!, { key: "Escape" }); return pass(0); }],
  ["a press on the dark layer", () => { fireEvent.click(records()[0].parentElement!); return pass(0); }],
];
const EDITOR = "an editor";
const VIEWER = "a viewer";
const apps = [app("Fernway", "applied"), app("Noru Bank", "screening")];
const interviews = [round("Fernway", "2026-12-28T10:00")];

const OPENERS: [who: string, what: string, hash: string, opener: () => HTMLElement][] = [
  ...[EDITOR, VIEWER].flatMap((who): typeof OPENERS => [
    [who, "a row", "#/applications", () => rowOf("Fernway")],
    [who, "a card", "#/applications?view=board", () => screen.getByText("Fernway").closest("article")!],
    [who, "a button of the page", "#/interviews", () => document.querySelector<HTMLElement>(".slot")!],
  ]),
  [EDITOR, "Add job", "#/companies", () => screen.getByRole("button", { name: "Add job" })],
];

it.each(OPENERS)("for %s, what %s opens keeps the page out of reach, and closing it gives the focus back there", async (who, _what, hash, opener) => {
  await openAt(now, { hash, canEdit: who === EDITOR, apps, interviews });
  const from = opener();
  for (const [how, close] of CLOSINGS) {
    expect(reach(), how).toBe("the page");
    await pressOn(from);
    expect([records().length, reach(), records()[0].contains(focused())], how).toEqual([1, "the record", true]);
    await close();
    expect([records().length, reach(), focused()], how).toEqual([0, "the page", from]);
  }
});

const STORAGES = [["", "Data Engineer", {}], [" and no storage", "Application not loaded", { db: () => null }]] as const;
it.each([EDITOR, VIEWER].flatMap((who) => STORAGES.map((storage) => [who, ...storage] as const)))("for %s%s, a record that is open from the start keeps the page out of reach, and closing it gives the focus to the page", async (who, _storage, title, seed) => {
  for (const [how, close] of CLOSINGS) {
    await openAt(now, { hash: "#/applications/Fernway", canEdit: who === EDITOR, apps, ...seed });
    expect([records()[0].textContent, reach(), records()[0].contains(focused())], how).toEqual([expect.stringContaining(title), "the record", true]);
    await close();
    expect([records().length, reach(), focused()!.id], how).toEqual([0, "the page", "main"]);
    cleanup();
  }
});

describe("the focus goes to the page and not to nothing", () => {
  it("after a press on something that takes none", async () => {
    await openAt(now, { hash: "#/applications", apps });
    expect(focused()).toBe(document.body);
    fireEvent.click(rowOf("Fernway"));
    await pass(0);
    const asked = vi.spyOn(document.getElementById("main")!, "focus");
    await press("Close");
    expect([reach(), focused()!.id]).toEqual(["the page", "main"]);
    expect(asked.mock.calls).toEqual([[{ preventScroll: true }]]); // or a browser may scroll it to its top
  });

  it("when what opened the record can take none any more", async () => {
    await openAt(now, { hash: "#/interviews", apps, interviews });
    const slot = document.querySelector<HTMLButtonElement>(".slot")!;
    await pressOn(slot);
    slot.disabled = true;
    await press("Close");
    expect([reach(), focused()!.id]).toEqual(["the page", "main"]);
  });

  it("after a record that does not exist", async () => {
    await openAt(now, { hash: "#/applications", apps });
    await go("#/applications/gone");
    expect([records()[0].textContent, reach()]).toEqual([expect.stringMatching(/^Application not found/), "the record"]);
    await press("Close");
    expect([records().length, reach(), focused()!.id]).toEqual([0, "the page", "main"]);
  });
});

it("a question about an open record stands over both, and works", async () => {
  await openAt(now, { hash: "#/applications", apps });
  await pressOn(rowOf("Fernway"));
  await press("Delete application");
  expect([reach(), focused()]).toEqual(["the question", screen.getByRole("button", { name: "Cancel" })]);
  await press("Cancel");
  expect([question(), records().length, reach()]).toEqual([null, 1, "the record"]);
  await press("Delete application");
  await press("Delete");
  // Its row, which opened it, went with it. So the next one there goes on.
  expect([question(), records().length, screen.queryByText("Fernway"), reach(), focused()]).toEqual([null, 0, null, "the page", rowOf("Noru Bank")]);
});

it("a message that gives back a typed text stands over an open record, and works", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText } });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const db = await openAt(now, { hash: "#/companies/Fernway", apps });
  const city = screen.getByLabelText<HTMLInputElement>("HQ");
  act(() => city.focus());
  fireEvent.change(city, { target: { value: "Toronto" } });
  const company = db.doc("companies/Fernway");
  await act(async () => { await company.set({ ...(await company.get()).data() as unknown as Company, hq: "Seoul" }); });
  act(() => city.blur());
  const message = screen.getByText('"HQ" changed elsewhere while you were typing. Not saved: "Toronto".').parentElement!;
  expect([reach(), message.closest("[inert], .shell")]).toEqual(["the record", null]);
  fireEvent.click(within(message).getByRole("button", { name: "Copy" }));
  await pass(0);
  expect(writeText).toHaveBeenCalledWith("Toronto");
  fireEvent.click(within(message).getByRole("button", { name: "Dismiss" }));
  expect([message.isConnected, records().length, reach()]).toEqual([false, 1, "the record"]);
});

it("More opens again once a record that came over its open list is closed", async () => {
  await openAt(now, { hash: "#/applications", apps });
  const more = screen.getByRole("button", { name: "More" });
  const isOpen = () => more.getAttribute("aria-expanded") === "true";
  for (const close of CLOSINGS.map(([, one]) => one)) {
    await pressOn(more);
    expect([isOpen(), reach()]).toEqual([true, "the page"]);
    await go("#/applications/Fernway");
    expect([isOpen(), reach()]).toEqual([false, "the record"]);
    await close();
    expect([isOpen(), reach()]).toEqual([false, "the page"]);
  }
});

describe("one record after another", () => {
  it("keeps the page out of reach from an application to its round, until that one is closed", async () => {
    await openAt(now, { hash: "#/applications", apps, interviews });
    await pressOn(rowOf("Fernway"));
    fireEvent.click(screen.getByRole("tab", { name: "Interviews" }));
    await pressOn(screen.getByRole("link", { name: "Open round" }));
    expect([window.location.hash, records().length, records()[0].textContent, reach(), records()[0].contains(focused())]).toEqual(["#/interviews/Fernway-2026-12-28T10-00", 1, expect.stringContaining("System design"), "the record", true]);
    await press("Close");
    // The page is a new one, which nobody has heard the name of yet.
    expect([records().length, reach(), focused()]).toEqual([0, "the page", screen.getByRole("heading", { level: 1, name: "Interviews" })]);
  });

  it("gives the focus back to the row that opened the first one when the next comes by its address", async () => {
    await openAt(now, { hash: "#/applications", apps });
    const row = rowOf("Fernway");
    await pressOn(row);
    await go("#/applications/Noru-Bank");
    expect([records().map((record) => record.textContent), reach()]).toEqual([[expect.stringMatching(/^Noru Bank/)], "the record"]);
    await press("Close");
    expect([reach(), focused()]).toEqual(["the page", row]);
    // That row has had its turn: a record that nothing on the page opened leads to the page.
    act(() => row.blur());
    await go("#/applications/Noru-Bank");
    await press("Close");
    expect([reach(), focused()!.id]).toEqual(["the page", "main"]);
  });
});

/** Opens the app on a page of its own, which is there only for that test. */
async function openPage(Page: (props: PageProps) => React.ReactNode, hash = "#/trial") {
  PAGES.trial = Page;
  onTestFinished(() => { delete PAGES.trial; });
  await openAt(now, { hash, apps });
}

describe("two records at once", () => {
  function Two({ parts }: PageProps) {
    const [hasSecond, setSecond] = useState(false);
    const confirm = useConfirm();
    return (
      <>
        <a href="#/trial/first">Open the first</a>
        <Drawer open={parts[0] === "first"} title="First" onClose={() => navigate("/trial")}><button type="button" onClick={() => setSecond(true)}>Open the second</button></Drawer>
        <Drawer open={hasSecond} title="Second" onClose={() => setSecond(false)}><button type="button" onClick={() => void confirm({ title: "Delete it?", message: "It will be gone." })}>Ask</button></Drawer>
      </>
    );
  }
  const close = async (title: string) => { fireEvent.click(within(records().find((record) => record.textContent!.startsWith(title))!).getByRole("button", { name: "Close" })); await pass(0); };
  const link = () => screen.getByText("Open the first");
  const button = () => screen.getByText("Open the second");

  it("closing the upper one gives the focus back into the lower one, and the page stays out of reach", async () => {
    await openPage(Two);
    await pressOn(link());
    await pressOn(button());
    expect([records().length, reach(), records()[1].contains(focused())]).toEqual([2, "the record", true]);
    await close("Second");
    expect([records().length, reach(), focused()]).toEqual([1, "the record", button()]);
    await close("First");
    expect([records().length, reach(), focused()]).toEqual([0, "the page", link()]);
  });

  it("a question covers both, and leaves the focus in the upper one when what asked takes it no more", async () => {
    await openPage(Two);
    await pressOn(link());
    await pressOn(button());
    const asker = screen.getByText<HTMLButtonElement>("Ask");
    await pressOn(asker);
    expect(reach()).toBe("the question");
    asker.disabled = true;
    await press("Cancel");
    expect([reach(), focused()]).toEqual(["the record", records()[1]]);
  });

  it("closing the lower one leaves the focus where it is, and the last one gives it back", async () => {
    await openPage(Two);
    await pressOn(link());
    await pressOn(button());
    const upper = focused();
    await close("First");
    expect([records().length, reach(), focused()]).toEqual([1, "the record", upper]);
    await close("Second");
    expect([records().length, reach(), focused()]).toEqual([0, "the page", link()]);
  });
});

describe("a record that asks before it closes", () => {
  function Asks({ parts }: PageProps) {
    const confirm = useConfirm();
    return (
      <>
        <a href="#/trial/one">Open it</a>
        <Drawer open={parts[0] === "one"} title="Half a letter" onClose={() => navigate("/trial")} closeGuard={() => confirm({ title: "Discard the draft?", message: "It will be lost.", confirmLabel: "Discard draft" })}>…</Drawer>
      </>
    );
  }
  it.each<[string, () => Promise<void>]>([
    ["the answer", () => press("Discard draft")],
    ["the browser's Back button, with the question still open", () => go("#/trial")],
  ])("is out of the way after %s", async (_how, leave) => {
    await openPage(Asks);
    const link = screen.getByText("Open it");
    await pressOn(link);
    await press("Close");
    expect([records().length, reach()]).toEqual([1, "the question"]);
    await leave();
    expect([question(), records().length, reach(), focused()]).toEqual([null, 0, "the page", link]);
  });

  it("gives the focus to the page when it was open from the start", async () => {
    await openPage(Asks, "#/trial/one");
    await press("Close");
    await go("#/trial");
    expect([records().length, reach(), focused()!.id]).toEqual([0, "the page", "main"]);
  });
});

describe("a question", () => {
  let ask!: () => void;
  let answers: boolean[] = [];
  let drawn = { page: 0, record: 0 };
  let hideTheButtons!: () => void;
  beforeEach(() => { answers = []; drawn = { page: 0, record: 0 }; });
  const InRecord = ({ hidden }: { hidden: boolean }) => { drawn.record++; return hidden ? null : <button type="button" onClick={ask}>Ask in the record</button>; };
  /** A page and a record on it that both ask. */
  function Asks({ parts }: PageProps) {
    const confirm = useConfirm();
    const [hidden, setHidden] = useState(false);
    drawn.page++;
    hideTheButtons = () => setHidden(true);
    ask = () => void confirm({ title: "Delete it?", message: "It will be gone.", confirmLabel: "Delete" }).then((answer) => answers.push(answer));
    return (
      <>
        <a href="#/trial/one">Open it</a>
        {hidden ? null : <button type="button" onClick={ask}>Ask on the page</button>}
        <Drawer open={parts[0] === "one"} title="A letter" onClose={() => navigate("/trial")}><InRecord hidden={hidden} /></Drawer>
      </>
    );
  }
  const link = () => screen.getByText("Open it");
  const main = () => document.getElementById("main")!;
  /** Opens the page and gives what asks there, and what a record gives the focus to when it closes. */
  const FROM: [string, "the page" | "the record", () => Promise<[asker: HTMLElement, opener: () => HTMLElement]>][] = [
    ["the page", "the page", async () => { await openPage(Asks); return [screen.getByText("Ask on the page"), main]; }],
    ["a record that was opened by a press", "the record", async () => { await openPage(Asks); await pressOn(link()); return [screen.getByText("Ask in the record"), link]; }],
    ["a record that was opened by its address", "the record", async () => { await openPage(Asks, "#/trial/one"); return [screen.getByText("Ask in the record"), main]; }],
  ];
  const RECORDS = FROM.slice(1);
  const ANSWERS: [string, boolean, () => unknown][] = [
    ["Cancel", false, () => press("Cancel")],
    ["Escape", false, () => { fireEvent.keyDown(focused()!, { key: "Escape" }); return pass(0); }],
    ["a press beside it", false, () => { fireEvent.click(question()!.parentElement!); return pass(0); }],
    ["Confirm", true, () => press("Delete")],
  ];

  it.each(FROM)("of %s keeps all below it out of reach, and each answer gives the focus back to what asked", async (_from, below, open) => {
    const [asker] = await open();
    for (const [how, answer, give] of ANSWERS) {
      await pressOn(asker);
      expect([reach(), question()!.contains(focused())], how).toEqual(["the question", true]);
      await give();
      expect([question(), reach(), focused(), answers.splice(0)], how).toEqual([null, below, asker, [answer]]);
    }
  });

  it("of a page without a record: Reset in the settings", async () => {
    await openAt(now, { hash: "#/settings", apps });
    const reset = screen.getByRole("button", { name: "Reset settings to defaults" });
    await pressOn(reset);
    expect([reach(), focused()]).toEqual(["the question", screen.getByLabelText("Type RESET to continue")]);
    await press("Cancel");
    expect([reach(), focused()]).toEqual(["the page", reset]);
  });

  it.each(FROM)("of %s gives the focus to what lies there when what asked is gone or takes none", async (_from, below, open) => {
    const [asker] = await open();
    const instead = () => (below === "the page" ? main() : records()[0]);
    await pressOn(asker);
    (asker as HTMLButtonElement).disabled = true;
    await press("Cancel");
    expect([reach(), focused()]).toEqual([below, instead()]);
    (asker as HTMLButtonElement).disabled = false;
    await pressOn(asker);
    act(hideTheButtons);
    await press("Delete");
    expect([reach(), focused(), answers]).toEqual([below, instead(), [false, true]]);
  });

  it.each(RECORDS)("of %s goes with it by the Back button, and the answer is no", async (_from, _below, open) => {
    const [asker, opener] = await open();
    await pressOn(asker);
    await go("#/trial");
    expect([question(), records().length, reach(), focused(), answers]).toEqual([null, 0, "the page", opener(), [false]]);
  });

  it.each(RECORDS)("of %s goes after it where the page hears of the address first, and covers the page until then", async (_from, _below, open) => {
    const [asker, opener] = await open();
    await pressOn(asker);
    // A browser tells one after the other, and React draws in between. Any letter makes the shell look at the address.
    window.location.hash = "#/trial";
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
    expect([records().length, reach(), question()!.contains(focused())]).toEqual([0, "the question", true]);
    await go("#/trial");
    expect([question(), reach(), focused(), answers]).toEqual([null, "the page", opener(), [false]]);
  });

  it.each(FROM)("of %s goes when another page is opened, whose heading gets the focus", async (_from, _below, open) => {
    const [asker] = await open();
    await pressOn(asker);
    await go("#/companies");
    expect([question(), records().length, reach(), focused(), answers]).toEqual([null, 0, "the page", screen.getByRole("heading", { name: "Companies" }), [false]]);
  });

  it("goes when a record opens over the page that asked, and that one has the focus, and gives it back to what asked", async () => {
    const [asker] = await FROM[0][2]();
    await pressOn(asker);
    await go("#/trial/one");
    expect([question(), reach(), records()[0].contains(focused()), answers]).toEqual([null, "the record", true, [false]]);
    await press("Close");
    expect([reach(), focused()]).toEqual(["the page", asker]);
  });

  it("goes with any other change of the address, and only with a change", async () => {
    const [asker] = await FROM[2][2]();
    await pressOn(asker);
    // The browser tells of a change only a moment later, and a question can have been asked by then.
    act(() => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect([reach(), answers]).toEqual(["the question", []]);
    await go("#/trial/one?view=board");
    expect([question(), reach(), focused(), answers]).toEqual([null, "the record", asker, [false]]);
  });

  it("deletes nothing after Back or on the way to another record", async () => {
    const db = await openAt(now, { hash: "#/applications", apps });
    const isThere = async () => (await db.doc("applications/Fernway").get()).exists;
    const row = rowOf("Fernway");
    await pressOn(row);
    await pressOn(screen.getByRole("button", { name: "Delete application" }));
    await go("#/applications");
    expect([question(), records().length, reach(), focused(), await isThere()]).toEqual([null, 0, "the page", row, true]);
    await pressOn(row);
    await pressOn(screen.getByRole("button", { name: "Delete application" }));
    await go("#/applications/Noru-Bank");
    expect([question(), records().map((record) => record.textContent), reach(), records()[0].contains(focused()), await isThere()]).toEqual([null, [expect.stringMatching(/^Noru Bank/)], "the record", true, true]);
    // What is deleted now is this one, and the row that opened the first gets the focus.
    await press("Delete application");
    await press("Delete");
    expect([records().length, screen.queryByText("Noru Bank"), reach(), focused(), await isThere()]).toEqual([0, null, "the page", row, true]);
  });

  it.each(FROM)("of %s that another one takes the place of leaves nothing out of reach for good, and the focus goes back to what asked the first", async (_from, below, open) => {
    const [asker] = await open();
    await pressOn(asker);
    const first = question();
    await act(async () => ask());
    expect([question() !== first, reach(), question()!.contains(focused()), answers]).toEqual([true, "the question", true, [false]]);
    await press("Cancel");
    expect([question(), reach(), focused(), answers]).toEqual([null, below, asker, [false, false]]);
  });

  it("that follows from an answer gives the focus back to what asked the first", async () => {
    function Twice() {
      const confirm = useConfirm();
      const both = async () => { if (await confirm({ title: "Delete it?", message: "It will be gone.", confirmLabel: "Delete" })) answers.push(await confirm({ title: "The notes too?", message: "They will be gone.", confirmLabel: "Delete" })); };
      return <button type="button" onClick={() => void both()}>Delete both</button>;
    }
    await openPage(Twice);
    const asker = screen.getByText("Delete both");
    await pressOn(asker);
    await pressOn(screen.getByRole("button", { name: "Delete" }));
    expect([question()!.textContent, reach(), question()!.contains(focused())]).toEqual([expect.stringMatching(/^The notes too/), "the question", true]);
    await press("Cancel");
    expect([question(), reach(), focused(), answers]).toEqual([null, "the page", asker, [false]]);
  });

  it("draws neither the page nor what is in the record anew", async () => {
    const [asker] = await FROM[1][2]();
    const before = { ...drawn };
    await pressOn(asker);
    expect([reach(), drawn]).toEqual(["the question", before]);
    await press("Cancel");
    expect([reach(), drawn]).toEqual(["the record", before]);
  });
});

it("does not draw the page once more for an editor", async () => {
  let drawn = 0;
  await openPage(() => { drawn++; return null; });
  const before = drawn;
  await press("Add job");
  expect(reach()).toBe("the record");
  await press("Close");
  expect([reach(), drawn]).toEqual(["the page", before]);
});
