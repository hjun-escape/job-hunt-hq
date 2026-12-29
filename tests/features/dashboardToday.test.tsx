import { act, cleanup, createEvent, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { FakeDb } from "../../src/capabilities/fakeDb";
import type { Application } from "../../src/domain/types";
import { START } from "../../src/features/dashboard/added";
import { enterOn, go, media, openAt, pass, press, region, rowsOf } from "../app/openAt";
import { app, at, atTime, now, onDay, person, round, step } from "../domain/made";
import { failingDb, heldDb } from "../store/gatedDb";
import { madeBefore } from "../ui/clicks";
import { layOut } from "./layout";

// These draw the whole page several times over. On a slow computer some took 17 of the usual 20 seconds.
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => { media(); vi.useRealTimers(); });

const has = (...parts: string[]) => expect.stringMatching(new RegExp(parts.join(".*")));
const late = (n: number) => Array.from({ length: n }, (_, i) => app(`Late ${10 + i}`, "saved", step(`Step ${10 + i}`, "2026-12-20")));
const sable = app("Sable Media", "saved", { title: "Product Manager", ...onDay("2026-12-25") });
const APPLY = "Apply before the deadline, Sable Media";

it("shows today's interview, then the first three tasks large, and those only", async () => {
  await openAt(now, { apps: [sable, ...["a", "b", "c"].map((n) => app(n, "saved", step("Email", "2026-12-25")))], interviews: [round("a", "2026-12-25T16:00")] });
  expect(Array.from(region("Due today").querySelectorAll("[data-row]")).map((li) => li.classList.contains("d-big"))).toEqual([true, true, true, true, false]);
  expect(rowsOf("Due today").slice(0, 2)).toEqual([has("16:00 System design", "No prep list"), has("Apply before the deadline", "Sable Media", "Product Manager")]);
  expect([screen.getByRole("link", { name: "16:00 System design" }).getAttribute("href"), region("Due today").querySelectorAll("li")[0].querySelector("button")]).toEqual(["#/interviews/a-2026-12-25T16-00", null]);
});
it("says when a deadline closes, and moves the closed ones below everything else, with their button", async () => {
  const early = app("Early", "saved", atTime("2026-12-25T08:00"));
  await openAt(now, { apps: [early, app("Two", "saved", atTime("2026-12-25T14:00")), app("Seoul", "saved", onDay("2026-12-28", "Asia/Seoul"))] });
  expect([rowsOf("Due today"), rowsOf("Due next")[0]]).toEqual([[has("Closes at 14:00", "Two"), has("Closed at 08:00", "Early", "Mark applied")], has("Mon, Dec 28", "Closes at 09:59, end of Dec 28 in Seoul")]); cleanup();
  await openAt(now, { apps: [early, app("Ada", "saved", step("Call", "2026-12-20")), app("Cho", "offer", onDay("2026-12-26"))] });
  expect(rowsOf("Due today")).toEqual(["Nothing is due today.", has("5 days late", "Call", "Ada"), has("Closed at 08:00", "Early")]);
  expect([rowsOf("Due next"), within(region("Due next")).queryByRole("button")]).toEqual([[has("Sat, Dec 26", "Deadline", "Cho")], null]);
});
it("uses the smaller type in the large place from 45 characters on", async () => {
  const text = (n: number) => "Write to the recruiter about the take home and ask".slice(0, n);
  await openAt(now, { apps: [app("Ada", "final", step(text(44), "2026-12-25")), app("Ben", "saved", step(text(45), "2026-12-25"))] });
  expect(Array.from(region("Due today").querySelectorAll("[data-row]")).map((li) => li.classList.contains("d-long"))).toEqual([false, true]);
});
it("says the whole step, company and role in the tip of the link, which covers its row, so that no other tip can be reached", async () => {
  const role = "Senior Staff Machine Learning Engineer, Payments Reliability"; // cut after two lines, like the others
  const tipsOf = (name: string) => Array.from(region(name).querySelectorAll<HTMLElement>("[title]"), (el) => [el.className, el.title]);
  await openAt(now, {
    apps: [app("Sable Media", "final", { title: role, ...step("Call", "2026-12-25") }), app("Oakline", "saved", { title: "", ...step("Ask", "2026-12-20") }), app("Noru Bank", "final", { title: role, recruiterContactId: "Noor-Haddad" })],
    interviews: [round("Noru Bank", "2026-12-28T10:00")], contacts: [person("Noor Haddad", undefined, { companyId: "Sable-Media" })],
  });
  expect(["Due today", "Late", "Interviews", "People to contact"].map(tipsOf)).toEqual([
    [["d-task", `Call, Sable Media, ${role}`]], [["d-task", "Ask, Oakline"]], [["d-task", `System design, Noru Bank, ${role}`]], [["d-task", "Noor Haddad, Sable Media, Recruiter"]],
  ]);
});
it("names one thing to do when nothing is due, and counts the rest", async () => {
  await openAt(now, { apps: [app("Noru Bank", "final", step("Send thank-you note", "2026-12-17")), ...late(2)] });
  expect(rowsOf("Due today")).toEqual(["Nothing is due today.", has("8 days late", "Send thank-you note", "Noru Bank")]);
  expect(within(region("Late")).getByText("2 more")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Send thank-you note" }).getAttribute("href")).toBe("#/applications/Noru-Bank");
});
it("names the application that closes within the day before a step that is late already", async () => {
  await openAt(at("2026-12-25T23:30"), { apps: [app("Noru Bank", "final", step("Ask Noor for a referral", "2026-12-23")), app("Sable Media", "saved", atTime("2026-12-26T08:00")), app("Fernway", "saved", atTime("2026-12-26T10:00"))] });
  expect([rowsOf("Due today"), rowsOf("Late")]).toEqual([["Nothing is due today.", has("Next, tomorrow", "Apply before the deadline", "Closes at 08:00", "Sable Media")], [has("Ask Noor for a referral", "2 days late")]]);
});
it("marks applied with one click, says so, and takes it back", async () => {
  const db = await openAt(now, { apps: [{ ...sable, ...step("Ask Ada", "2026-12-28") }] });
  const stored = async () => (await db.doc("applications/Sable-Media").get()).data();
  await press(`Mark applied: ${APPLY}`);
  expect(await stored()).toMatchObject({ statusId: "applied", appliedAt: "2026-12-25", nextAction: "Ask Ada" });
  expect(rowsOf("Due today")).toEqual(["Applied to Sable Media (Product Manager)Undo"]);
  expect(screen.getByText("Applied to Sable Media (Product Manager). Undo is available.")).toBeTruthy();
  await pass(500); await press(`Undo: ${APPLY}`);
  expect([(await stored())?.appliedAt, rowsOf("Due today")]).toEqual([undefined, [has("Apply before the deadline")]]);
});
it("counts the day as done where a refused press is made again, also when the Undo of the first one has its turn only after that", async () => {
  let held!: ReturnType<typeof heldDb>;
  await openAt(now, { apps: [{ ...sable, ...step("Ask Ada", "2026-12-28") }], db: (real) => (held = heldDb(real)).db });
  const land = async (ok = true) => { const landed = held.release(ok); await pass(10); await landed; await pass(10); };
  await press(`Mark applied: ${APPLY}`); await press("Done: Ask Ada, Sable Media"); await pass(500); await press(`Undo: ${APPLY}`);
  await land(false); await pass(500); await press(`Mark applied: ${APPLY}`);
  for (let n = 0; n < 2; n++) await land();
  await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
});
it("keeps what was done when the page is left, without its Undo", async () => {
  const db = await openAt(now, { apps: [sable] });
  await press(`Mark applied: ${APPLY}`); await go("#/companies"); await go("#/");
  expect([(await db.doc("applications/Sable-Media").get()).data()?.statusId, screen.queryByRole("button", { name: /^Undo/ })]).toEqual(["applied", null]);
});
it("keeps the words of a finished row without its Undo when the storage fails", async () => {
  let ending!: ReturnType<typeof failingDb>;
  await openAt(now, { apps: [sable], db: (real) => (ending = failingDb(real)).db }); await press(`Mark applied: ${APPLY}`);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); act(() => { ending.fail(); }); await pass(0); warn.mockRestore();
  expect([rowsOf("Due today"), screen.queryByRole("button", { name: /^(Undo|Mark applied)/ })]).toEqual([["Applied to Sable Media (Product Manager)"], null]);
  await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
});
it("adds the role to the names when a company has two open applications", async () => {
  await openAt(now, { apps: [{ ...sable, id: "one" }, { ...sable, id: "two", title: "Designer" }] });
  expect(screen.getAllByRole("button", { name: /^Mark applied/ }).map((b) => b.getAttribute("aria-label"))).toEqual([`Mark applied: ${APPLY}, Designer`, `Mark applied: ${APPLY}, Product Manager`]);
});
it("chooses the next large task only when no Undo is left", async () => {
  await openAt(now, { apps: [app("Ada", "final", step("First", "2026-12-20")), app("Ben", "saved", step("Second", "2026-12-20")), app("Cho", "saved", step("Third", "2026-12-20"))] });
  await press("Done: First, Ada");
  expect([rowsOf("Due today"), rowsOf("Late").length]).toEqual([["Nothing is due today.", "Done: First, AdaUndo"], 2]);
  await pass(8300);
  expect([rowsOf("Due today")[1], rowsOf("Late")]).toEqual([has("Second"), [has("Third")]]);
});
it("keeps a finished row and its Undo when the window gets wider and when midnight comes", async () => {
  await openAt(at("2026-12-25T23:59"), { apps: [app("Ada", "saved", step("First", "2026-12-25")), app("Ben", "saved", step("Second", "2026-12-25")), app("Cho", "saved", step("Third", "2026-12-26"))] });
  await pass(55_000); await press("Done: First, Ada"); act(() => media("(min-width: 1360px)")); await pass(6000);
  expect(rowsOf("Due today")).toEqual(["Done: First, AdaUndo", has("Second"), has("Third")]);
  await press("Undo: First, Ada");
  expect(rowsOf("Due today")).toEqual([has("First"), has("Second"), has("Third")]);
  await pass(8300);
  expect([rowsOf("Due today"), rowsOf("Late")]).toEqual([[has("Third")], [has("First"), has("Second")]]);
});
it("keeps the height of a finished row until it leaves, eight seconds after the press", async () => {
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(74);
  onTestFinished(() => height.mockRestore());
  await openAt(now, { apps: [sable] }); await press(`Mark applied: ${APPLY}`); await pass(7999);
  expect([rowsOf("Due today"), region("Due today").querySelector<HTMLElement>("[data-row]")?.style.minHeight]).toEqual([["Applied to Sable Media (Product Manager)Undo"], "74px"]);
  await pass(1); expect(rowsOf("Due today")).toEqual(["Today is done."]);
});
it("puts Undo where the button stood, also when its words change, and leaves nothing of that in the open row", async () => {
  // jsdom lays nothing out. Here the button stands 40 px below the top of its row, because its texts take many lines, and Undo
  // would stand at 11, or at 16 beside "Saving…". Like a browser, this counts what the element was moved by already.
  const top = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    const row = this.closest(".d-undo");
    return (row ? (row.textContent?.startsWith("Saving") ? 16 : 11) : 40) + (parseFloat(this.style.top) || 0);
  });
  onTestFinished(() => top.mockRestore());
  let held!: ReturnType<typeof heldDb>;
  await openAt(now, { apps: [sable], db: (real) => (held = heldDb(real)).db });
  const place = () => [document.querySelectorAll(".d-undo").length, document.querySelector<HTMLElement>(".d-act")!.style.top];
  expect(place()).toEqual([0, ""]);
  await press(`Mark applied: ${APPLY}`); expect(place()).toEqual([1, "29px"]);
  await pass(2000); expect([rowsOf("Due today")[0], place()]).toEqual(["Saving…Undo", [1, "24px"]]);
  const landed = held.release(); await pass(10); await landed; await pass(10); expect(place()).toEqual([1, "29px"]);
  await pass(500); await press(`Undo: ${APPLY}`); const back = held.release(); await pass(10); await back; await pass(10);
  expect(place()).toEqual([0, ""]);
});
describe("a finished row gets no higher than it was, or what stands below it would move under the finger", () => {
  /** jsdom lays nothing out. Here each open row is 80 px high, and the words of a finished one take 20 px for each 30 letters.
   * Around them are 22 px. A button is 20 px high. It stands in the middle of its row, and Undo in the middle of its words, as on
   * a phone, and from there as far down as it was moved. */
  function layOut() {
    const sheet = document.head.appendChild(document.createElement("style"));
    sheet.textContent = ".d-undo .d-what { line-height: 20px; }";
    const wordsHeight = (el: HTMLElement) => 20 * Math.min(Math.ceil((el.textContent ?? "").length / 30), Number(el.style.webkitLineClamp || Infinity));
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      if (this.matches(".d-undo .d-what")) return wordsHeight(this);
      return this.matches(".d-undo") ? Math.max(parseFloat(this.style.minHeight), 22 + wordsHeight(this.querySelector<HTMLElement>(".d-what")!)) : 80;
    });
    const top = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      const words = this.closest(".d-undo")?.querySelector<HTMLElement>(".d-what");
      return (words ? 11 + (wordsHeight(words) - 20) / 2 : 30) + (parseFloat(this.style.top) || 0);
    });
    onTestFinished(() => { height.mockRestore(); top.mockRestore(); sheet.remove(); });
  }
  const finished = () => Array.from(document.querySelectorAll<HTMLElement>(".d-undo"), (row) => [row.offsetHeight, row.querySelector<HTMLElement>(".d-what")!.style.webkitLineClamp]);
  const LONG = "Ask Noor Haddad to read the cover letter again";
  const role = "Senior Software Engineer, Platform";
  const [ada, ben] = [app("Ada", "saved", { title: role, ...step("Call", "2026-12-25") }), app("Clover Legal", "saved", { title: role, ...step(LONG, "2026-12-25") })];
  const other = { ...ben, id: "other", nextAction: "Write", nextActionDue: "2026-12-20" };

  it("ends its words with dots where they need more lines than it has room for, and has them whole as a tip", async () => {
    layOut();
    await openAt(now, { apps: [ada, ben, other] });
    await press("Done: Call, Ada"); expect(finished()).toEqual([[80, ""]]); // one line
    const name = `${LONG}, Clover Legal, ${role}`; await press(`Done: ${name}`);
    expect(finished()).toEqual([[80, ""], [80, "2"]]); // four lines, and room for two
    expect(Array.from(document.querySelectorAll<HTMLElement>(".d-undo .d-what"), (el) => [el.textContent, el.title])).toEqual([["Done: Call, Ada", "Done: Call, Ada"], [`Done: ${name}`, `Done: ${name}`]]);
    await press(`Done: Write, Clover Legal, ${role}`); expect(finished()[2]).toEqual([80, "2"]); // a small one too
    await pass(500); await press(`Undo: ${name}`);
    const back = region("Due today").querySelectorAll<HTMLElement>(".d-what")[1]; // the row is open again, and nothing is left of it
    expect([finished().length, back.style.webkitLineClamp, back.title]).toEqual([2, "", ""]);
  });
  it("puts Undo where the button stood once its words are cut, not before", async () => {
    layOut();
    await openAt(now, { apps: [ada, ben] });
    const undos = () => Array.from(document.querySelectorAll<HTMLElement>(".d-undo .d-act"), (el) => [el.style.top, el.offsetTop]);
    await press("Done: Call, Ada"); expect(undos()).toEqual([["19px", 30]]); // one line: it would stand at 11
    // Four lines would have it at 41, and the two that are left have it at 21.
    await press(`Done: ${LONG}, Clover Legal`); expect([finished()[1], undos()]).toEqual([[80, "2"], [["19px", 30], ["9px", 30]]]);
  });
  it("asks again when its words change", async () => {
    layOut();
    let held!: ReturnType<typeof heldDb>;
    await openAt(now, { apps: [ben, other], db: (real) => (held = heldDb(real)).db });
    await press(`Done: ${LONG}, Clover Legal, ${role}`); expect(finished()).toEqual([[80, "2"]]);
    await pass(2000); expect([rowsOf("Due today")[0], finished()]).toEqual(["Saving…Undo", [[80, ""]]]);
    const landed = held.release(); await pass(10); await landed; await pass(10);
    expect([rowsOf("Due today")[0], finished()]).toEqual([has("^Done: Ask Noor Haddad"), [[80, "2"]]]);
  });
  it("shows one line at least", async () => {
    layOut();
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!.get!).mockImplementationOnce(() => 30);
    await openAt(now, { apps: [ben] });
    await press(`Done: ${LONG}, Clover Legal`);
    expect(document.querySelector<HTMLElement>(".d-undo .d-what")!.style.webkitLineClamp).toBe("1");
  });
});
it("prints a stage once, and opens the passed deadlines in place", async () => {
  await openAt(now, { apps: [sable, ...late(2), app("Gone", "saved", onDay("2026-12-19")), app("Both", "final", step("x", "2026-12-20")), app("Two", "saved", { ...step("y", "2026-12-20"), ...onDay("2026-12-19") })] });
  expect([Array.from(region("Late").querySelectorAll(".d-first .d-key")).map((k) => k.textContent), rowsOf("Late")[0], rowsOf("Late").find((text) => text?.includes("Two")), rowsOf("Late").at(-1)]).toEqual([["Final round", "Saved"], has("Final round", "x", "Both", "5 days late"), has("Deadline passed 6 days ago", "Two"), "1 more deadline passed, not appliedGoneShow"]);
  await press("Show: 1 more deadline passed, not applied");
  expect(rowsOf("Late").at(-1)).toEqual(has("Deadline passed", "Gone", "6 days ago", "Mark applied"));
});
it("shows twelve whole, ten of thirteen, then the rest with the focus on the first new one", async () => {
  await openAt(now, { apps: [sable, ...late(12)] }); expect(rowsOf("Late")).toHaveLength(12); cleanup();
  await openAt(now, { apps: [sable, ...late(13)] });
  await press("Show 3 more");
  expect([rowsOf("Late").length, document.activeElement?.textContent]).toEqual([13, "Step 20"]);
});
it("opens eleven rows as ten and one more, and hides them again", async () => {
  await openAt(now, { apps: [sable, ...late(11).map((a) => ({ ...a, nextActionDue: undefined }))] });
  await press("Show: 11 with no date"); expect(rowsOf("Due next").length).toBe(13);   // a sentence, the line, ten rows, the button
  await press("Show 1 more"); expect([rowsOf("Due next").length, document.activeElement?.textContent]).toEqual([13, "Step 20"]);
  await press("Hide: 11 with no date"); expect(rowsOf("Due next")).toHaveLength(2);
});
it("shows five on a phone, then all", async () => {
  media("(max-width: 720px)"); await openAt(now, { apps: [sable, ...late(11)] });
  expect(rowsOf("Late")).toHaveLength(6); await press("Show all 11 late");
  expect(rowsOf("Late")).toHaveLength(11);
});
it("shows no Late when nothing is late, and lists what is next by day", async () => {
  await openAt(now, { apps: [sable, app("Ada", "saved", step("Call", "2026-12-26")), app("Ben", "saved", step("Far", "2027-01-01")), app("Cho", "final", step("Someday")), app("Dee", "saved", step("One day"))] });
  expect([screen.queryByRole("region", { name: "Late" }), within(region("Due next")).getByText("Next 7 days")]).toEqual([null, expect.anything()]);
  expect(rowsOf("Due next")).toEqual([has("Sat, Dec 26", "Call", "Tomorrow"), "1 after that, from Fri, Jan 1BenShow", "2 with no dateFinal round (1), Saved (1)Show"]);
});
describe("lines of later parts below the facts", () => {
  const noLines = { ...START }, go = vi.fn(), copy = vi.fn(), seed = { apps: [app("Noru Bank", "offer", { appliedAt: "2026-12-01" }), ...late(2)] };
  const list = () => document.querySelector<HTMLElement>(".d-starts");
  afterEach(() => { Object.assign(START, noLines); });
  it("are none now", async () => { await openAt(now, seed); expect([list(), document.querySelector(".d-facts")]).toEqual([null, expect.anything()]); });
  it("stand right below them in a fixed order, as one or two buttons, a link or a sentence", async () => {
    START.recurring = () => [{ id: "check", text: "The morning check has not run since Wed, Dec 23.", buttons: [{ label: "I stopped this job", go }] }];
    START.mail = () => [{ id: "answers", text: "2 answers in your mail", href: "#/mail" }];
    START.newJobs = () => [{ id: "finds", text: "12 new jobs to look at", rest: "Oakline, Sable Media, 6 more.", href: "#/new" }, { id: "failed", text: "One page could not be read." }];
    START.fill = () => [{ id: "fill", text: "Handed to Claude at 14:02. Press Enter in the new session to begin.", buttons: [{ label: "Open it again", go }, { label: "Copy the text", go: copy }] }];
    await openAt(now, seed);
    expect(Array.from(list()?.children ?? []).map((li) => li.textContent)).toEqual(["Handed to Claude at 14:02. Press Enter in the new session to begin.Open it againCopy the text", "12 new jobs to look at Oakline, Sable Media, 6 more.", "One page could not be read.", "2 answers in your mail", "The morning check has not run since Wed, Dec 23.I stopped this job"]);
    expect([list()?.previousElementSibling?.className, list()?.nextElementSibling === region("Late")]).toEqual(["d-facts", true]);
    expect(within(list() as HTMLElement).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["12 new jobs to look at Oakline, Sable Media, 6 more.", "#/new"], ["2 answers in your mail", "#/mail"]]);
    fireEvent.click(screen.getByRole("button", { name: "Copy the text" }));
    expect([go.mock.calls.length, copy.mock.calls.length]).toEqual([0, 1]);
    fireEvent.click(screen.getByRole("button", { name: "Open it again" }));
    expect([go.mock.calls.length, copy.mock.calls.length]).toEqual([1, 1]);
  });
  it("have their whole sentence in one element, beside which the buttons can stand", async () => {
    START.fill = () => [{ id: "fill", text: "Handed to Claude at 14:02.", rest: "Press Enter in the new session.", buttons: [{ label: "Open it again", go }, { label: "Copy the text", go: copy }] }];
    START.newJobs = () => [{ id: "finds", text: "12 new jobs to look at", rest: "Oakline, Sable Media.", href: "#/new" }];
    await openAt(now, seed);
    expect(Array.from(list()?.children ?? []).map((li) => Array.from(li.childNodes).map((part) => part.textContent)))
      .toEqual([["Handed to Claude at 14:02. Press Enter in the new session.", "Open it again", "Copy the text"], ["12 new jobs to look at Oakline, Sable Media."]]);
  });
});

describe("beside the plan of the day", () => {
  const titleOf = (el: Element | null) => el?.textContent;
  const active = () => document.activeElement;
  const linksOf = (name: string) => within(region(name)).getAllByRole("link");
  const headOf = (name: string) => region(name).firstElementChild?.textContent;
  const rowEl = (key: string) => document.querySelector(`[data-row="${key}"]`) as HTMLElement;
  /** Puts the pointer there until it is taken away again. */
  const pointAt = (el: Element) => {
    const matches = Element.prototype.matches;
    return vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, query) { return query === ":hover" ? this === el : matches.call(this, query); });
  };
  const large = () => Array.from(region("Due today").querySelectorAll("[data-row]")).map((li) => li.classList.contains("d-big"));

  it("cuts the name of a button at a word, and the message after it", async () => {
    const text = "Write to the recruiter about the take home test and ask when it is due and how long";
    await openAt(now, { apps: [app("Oakline", "saved", step(text, "2026-12-25"))] });
    await press("Done: Write to the recruiter about the take home test and ask…, Oakline");
    expect(rowsOf("Due today")[0]).toBe("Done: Write to the recruiter about the take home test and ask…, OaklineUndo");
  });
  it("counts at once, and keeps the size of every row and the line that was opened until Undo is gone", async () => {
    const due = ["a", "b", "c", "d"].map((n) => app(n, "saved", step("Email", "2026-12-25")));
    await openAt(now, { apps: [...due, ...late(3), app("Gone", "saved", onDay("2026-12-19"))] });
    const line = () => region("Late").querySelector("[aria-expanded]")?.getAttribute("aria-expanded");
    expect(line()).toBe("false"); await press("Show: 1 deadline passed, not applied"); expect(line()).toBe("true");
    await press("Done: Email, a"); await press("Done: Step 10, Late 10"); await press("Mark applied: Deadline passed, Gone");
    expect([large(), headOf("Late"), rowsOf("Late")]).toEqual([[true, true, true, false], "Late2Furthest stage first", ["SavedDone: Step 10, Late 10Undo", has("Late 11"), has("Late 12"), "0 deadlines passed, not appliedGoneHide", "SavedApplied to Gone (Data Engineer)Undo"]]);
    await pass(8300);
    expect([large(), rowsOf("Late")]).toEqual([[true, true, true], [has("Late 11"), has("Late 12")]]);
  });
  it("counts a finished task no more while the storage has not answered yet", async () => {
    await openAt(now, { apps: [sable, ...late(3)], db: (real) => heldDb(real).db });
    await press("Done: Step 10, Late 10"); await press(`Mark applied: ${APPLY}`);
    expect([rowsOf("Due today"), headOf("Late"), rowsOf("Late")]).toEqual([["Applied to Sable Media (Product Manager)Undo"], "Late2Furthest stage first", ["SavedDone: Step 10, Late 10Undo", has("Late 11"), has("Late 12")]]);
  });
  it("says that today is done until midnight, and names the next thing to do", async () => {
    await openAt(at("2026-12-25T23:50"), { apps: [app("Ada", "saved", step("Call", "2026-12-25")), app("Ben", "saved", step("Write", "2026-12-28"))] });
    await press("Done: Call, Ada"); expect(rowsOf("Due today")).toEqual(["Done: Call, AdaUndo"]);
    await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done.", has("Next, Mon, Dec 28", "Write", "Ben")]);
    await pass(600_000); expect(rowsOf("Due today")[0]).toBe("Nothing is due today.");
  });
  describe("the sentence of a day on which nothing is left to do", () => {
    const early = app("Early", "saved", atTime("2026-12-25T08:00")), call = app("Ada", "saved", step("Call", "2026-12-25")), write = app("Ben", "saved", step("Write", "2026-12-25"));
    const closed = has("Deadline passed", "Closed at 08:00", "Early");
    /** Every entry of the page. The stages below the lists count the jobs anew. */
    const entries = () => Array.from(document.querySelectorAll(".d-page li"), (li) => li.textContent);
    /** Another window has moved this one to Monday. */
    const goes = async (db: Awaited<ReturnType<typeof openAt>>, job: typeof call) => { await act(() => db.doc(`applications/${job.id}`).set({ ...job, nextActionDue: "2026-12-28" })); await pass(0); };

    it("comes in the place of the last finished row, so that the press moves nothing", async () => {
      await openAt(now, { apps: [call, early, ...late(2), app("Cho", "offer", { appliedAt: "2026-12-01" })], interviews: [round("Cho", "2026-12-28T10:00")] });
      const before = entries(); expect(before.slice(0, 2)).toEqual([has("Call", "Ada"), closed]);
      await press("Done: Call, Ada"); expect(entries()).toEqual(["Done: Call, AdaUndo", ...before.slice(1)]);
      await pass(7900); expect(entries()).toEqual(["Done: Call, AdaUndo", ...before.slice(1)]);
      await pass(400); expect(rowsOf("Due today")).toEqual(["Today is done.", has("5 days late", "Step 10"), closed]);
    });
    it("waits for the last of two, and is not there while a row that came back stands in its place", async () => {
      await openAt(now, { apps: [call, write] });
      await press("Done: Call, Ada"); await pass(5000); await press("Done: Write, Ben"); await pass(7900);
      expect(rowsOf("Due today")).toEqual(["Done: Call, AdaUndo", "Done: Write, BenUndo"]);
      await press("Undo: Call, Ada"); await pass(8300); expect(rowsOf("Due today")).toEqual([has("Call", "Ada")]);
      await press("Done: Call, Ada"); await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
    });
    it("comes at once when the task went in another window, also beside an Undo in another list, but not above a finished row of today", async () => {
      const db = await openAt(now, { apps: [call, ...late(2)] });
      await press("Done: Step 11, Late 11"); await goes(db, call);
      expect([rowsOf("Due today"), rowsOf("Late")]).toEqual([["Nothing is due today."], [has("Late 10"), "SavedDone: Step 11, Late 11Undo"]]); cleanup();
      const other = await openAt(now, { apps: [call, write] });
      await press("Done: Write, Ben"); await goes(other, call); expect(rowsOf("Due today")).toEqual(["Done: Write, BenUndo"]);
      await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done.", has("Next, Mon, Dec 28", "Call", "Ada")]);
    });
    it("still says that the day is done when a closed deadline is finished after the last task", async () => {
      await openAt(now, { apps: [call, early] });
      await press("Done: Call, Ada"); await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done.", closed]);
      await press("Mark applied: Deadline passed, Early"); expect(rowsOf("Due today")).toEqual(["Today is done.", "Applied to Early (Data Engineer)Undo"]);
      await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
    });
  });
  describe("the day, once another window has moved its one task to Monday,", () => {
    const ada = (text: string, due: string) => app("Ada", "saved", step(text, due)), monday = "2026-12-28";
    /** The sentence, once the other window has saved this. */
    const sentence = async (db: Awaited<ReturnType<typeof openAt>>, saved = ada("Call", monday)) => {
      await act(() => db.doc("applications/Ada").set({ ...saved })); await pass(0);
      return rowsOf("Due today").find((text) => text?.endsWith("today.") || text?.endsWith("done."));
    };
    const undone = async () => { const db = await openAt(now, { apps: [ada("Call", "2026-12-25")] }); await press("Done: Call, Ada"); await pass(500); await press("Undo: Call, Ada"); return db; };
    it("is not done after Undo", async () => { expect(await sentence(await undone())).toBe("Nothing is due today."); });
    it("is not done after Undo and a press that came too soon to count", async () => {
      const db = await undone(); await pass(200); await press("Done: Call, Ada");
      expect(await sentence(db)).toBe("Nothing is due today.");
    });
    it("is not done after a write that was refused", async () => {
      const refusing = (real: FakeDb) => ({ ...real, doc: (path: string) => ({ ...real.doc(path), set: async () => { throw { code: "invalid_argument", message: "" }; } }) });
      const db = await openAt(now, { apps: [ada("Call", "2026-12-25")], db: refusing }); await press("Done: Call, Ada");
      expect([rowsOf("Due today"), await sentence(db)]).toEqual([[has("Call", "Ada")], "Nothing is due today."]);
    });
    it("is still done after Done, when that window writes the next step of the job", async () => {
      const db = await openAt(now, { apps: [ada("Call", "2026-12-25")] }); await press("Done: Call, Ada");
      expect([await sentence(db, ada("Write", monday)), rowsOf("Due today")]).toEqual([undefined, ["Done: Call, AdaUndo"]]);
      await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done.", has("Next, Mon, Dec 28", "Write", "Ada")]);
    });
    it("is still done after an Undo that was refused", async () => {
      const db = await openAt(now, { apps: [ada("Call", "2026-12-25")] }); await press("Done: Call, Ada");
      await sentence(db, ada("Write", monday)); await pass(500); await press("Undo: Call, Ada");
      expect([screen.getAllByText(/^Not undone: Call, Ada/).length, rowsOf("Due today")]).toEqual([1, ["Done: Call, AdaUndo"]]);
      await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done.", has("Next, Mon, Dec 28", "Write", "Ada")]);
    });
    it("is not done any more once a closed deadline that was finished here is back", async () => {
      const early = app("Ada", "saved", atTime("2026-12-25T08:00")), db = await openAt(now, { apps: [early] });
      await press("Mark applied: Deadline passed, Ada"); await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
      expect(await sentence(db, early)).toBe("Nothing is due today.");
    });
  });
  it("keeps a closed deadline below the sentence, pressed and taken back, and calls the day done once its row has left", async () => {
    await openAt(now, { apps: [app("Early", "saved", atTime("2026-12-25T08:00"))] });
    const closed = has("Deadline passed", "Closed at 08:00", "Early");
    expect(rowsOf("Due today")).toEqual(["Nothing is due today.", closed]);
    await press("Mark applied: Deadline passed, Early"); expect(rowsOf("Due today")).toEqual(["Nothing is due today.", "Applied to Early (Data Engineer)Undo"]);
    await pass(500); await press("Undo: Deadline passed, Early"); expect(rowsOf("Due today")).toEqual(["Nothing is due today.", closed]);
    await pass(500); await press("Mark applied: Deadline passed, Early"); await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
  });
  it("keeps the finished large task below the sentence when another one is finished", async () => {
    await openAt(now, { apps: [app("Early", "saved", atTime("2026-12-25T08:00")), app("Ada", "final", step("First", "2026-12-20")), app("Ben", "saved", step("Second", "2026-12-20"))] });
    await press("Done: First, Ada"); await press("Done: Second, Ben"); await press("Mark applied: Deadline passed, Early");
    expect(rowsOf("Due today")).toEqual(["Nothing is due today.", "Done: First, AdaUndo", "Applied to Early (Data Engineer)Undo"]);
    await pass(8300); expect(rowsOf("Due today")).toEqual(["Today is done."]);
  });
  it("keeps Late until the Undo of its last row is gone, and names no order for a single row", async () => {
    await openAt(now, { apps: [app("Ada", "final", step("First", "2026-12-20")), app("Ben", "saved", step("Second", "2026-12-20"))] });
    expect([headOf("Late"), rowsOf("Late")]).toEqual(["Late1 more", [has("Saved", "Second", "Ben")]]);
    await press("Done: Second, Ben"); expect([headOf("Late"), rowsOf("Late")]).toEqual(["Late", ["SavedDone: Second, BenUndo"]]);
    await pass(8300); expect(screen.queryByRole("region", { name: "Late" })).toBeNull();
  });
  it("says under the large late task what else its job has", async () => {
    await openAt(now, { apps: [app("Ada", "saved", { ...step("Call", "2026-12-20"), ...onDay("2026-12-19") })], interviews: [round("Ada", "2026-12-27T16:00")] });
    expect(rowsOf("Due today")[1]).toEqual(has("5 days late", "Call", "Deadline passed 6 days ago\\. Interview Sun, Dec 27", "Ada"));
  });
  it("says that nothing else is late or next when the large task was the only one", async () => {
    const ben = app("Ben", "saved", onDay("2026-12-19"));
    await openAt(now, { apps: [app("Ada", "saved", step("Call", "2026-12-20")), ben] });
    expect([headOf("Late"), rowsOf("Late")[0], rowsOf("Due next")]).toEqual(["Late", "Nothing else is late.", ["Nothing is due in the next 7 days."]]); cleanup();
    await openAt(now, { apps: [app("Ada", "saved", step("Call", "2026-12-26")), ben] });
    expect([rowsOf("Late")[0], rowsOf("Due next")]).toEqual(["Nothing is late.", ["Nothing else is due in the next 7 days."]]);
  });
  describe("while a list keeps its order, no row that stands there goes behind the button for more:", () => {
    const twelve = [sable, ...late(12), app("Oakline", "saved", step("Step 1"))];
    /** Another window gives the thirteenth step a date. It is the longest late then, so it would come first. */
    const arrive = async (db: Awaited<ReturnType<typeof openAt>>) => { await act(() => db.doc("applications/Oakline").set({ ...app("Oakline", "saved", step("Step 1", "2026-11-01")) })); await pass(0); };

    it.each<[string, () => Promise<unknown>, unknown[]]>([
      ["Undo shows", async () => {}, ["SavedDone: Step 13, Late 13Undo"]],
      ["the last Undo was pressed", async () => { await pass(500); await press("Undo: Step 13, Late 13"); }, [has("Late 13")]],
    ])("a thirteenth one arrives after %s", async (_when, then, fourth) => {
      const db = await openAt(now, { apps: twelve }), before = rowsOf("Late");
      await press("Done: Step 13, Late 13"); await then();
      const last = linksOf("Late").at(-1) as HTMLElement; last.focus();
      await arrive(db);
      const kept = [...before.slice(0, 3), ...fourth, ...before.slice(4)];
      expect([rowsOf("Late"), active() === last]).toEqual([[...kept, "Show 1 more"], true]);
      await press("Show 1 more"); expect([rowsOf("Late"), titleOf(active())]).toEqual([[...kept, has("Step 1", "Oakline")], "Step 1"]);
    });
    it("one that came after the press stood there too when the next one comes, and all do at a second press", async () => {
      const db = await openAt(now, { apps: [sable, ...late(11), ...["Oakline", "Tidewater"].map((name) => app(name, "saved", step("Step 1")))] });
      const arrives = async (name: string) => { await act(() => db.doc(`applications/${name}`).set({ ...app(name, "saved", step("Step 1", "2026-11-01")) })); await pass(0); };
      await press("Done: Step 13, Late 13"); await arrives("Oakline"); const twelve = rowsOf("Late"); expect([twelve.length, twelve[11]]).toEqual([12, has("Step 1", "Oakline")]);
      const last = linksOf("Late").at(-1) as HTMLElement; last.focus();
      await arrives("Tidewater"); expect([rowsOf("Late"), active() === last]).toEqual([[...twelve, "Show 1 more"], true]);
      await press("Done: Step 14, Late 14"); expect([rowsOf("Late").length, rowsOf("Late")[4], rowsOf("Late")[11]]).toEqual([13, "SavedDone: Step 14, Late 14Undo", twelve[11]]);
    });
    it("another one that stood there goes and comes back to its old place", async () => {
      const db = await openAt(now, { apps: twelve });
      const moves = async (due: string) => { await act(() => db.doc("applications/Late-15").set({ ...app("Late 15", "saved", step("Step 15", due)) })); await pass(0); };
      await press("Done: Step 13, Late 13"); await moves("2026-12-29"); await arrive(db);
      const last = linksOf("Late").at(-1) as HTMLElement; last.focus(); expect([rowsOf("Late").length, titleOf(last)]).toEqual([12, "Step 1"]);
      await moves("2026-12-20");
      expect([rowsOf("Late").length, rowsOf("Late")[5], rowsOf("Late").at(-1), active() === last]).toEqual([13, has("Late 15"), has("Step 1", "Oakline"), true]);
    });
    it("the same in a window that is as narrow as a phone, where those that never stood there stay behind the button", async () => {
      media("(max-width: 720px)"); const db = await openAt(now, { apps: [sable, ...late(11)] });
      const moves = async (due: string) => { await act(() => db.doc("applications/Late-11").set({ ...app("Late 11", "saved", step("Step 11", due)) })); await pass(0); };
      await press("Done: Step 12, Late 12"); await moves("2026-12-29"); expect(rowsOf("Late").slice(-2)).toEqual([has("Late 15"), "Show all 9 late"]);
      await moves("2026-12-20"); expect(rowsOf("Late")).toEqual([has("Late 10"), has("Late 11"), "SavedDone: Step 12, Late 12Undo", has("Late 13"), has("Late 14"), has("Late 15"), "Show all 10 late"]);
    });
    it("a line is closed after a row was finished that the button had brought, and one more is in it when it opens again", async () => {
      const db = await openAt(now, { apps: [sable, ...late(11).map((a) => ({ ...a, nextActionDue: undefined }))] });
      await press("Show: 11 with no date"); await press("Done: Step 10, Late 10"); await press("Show 1 more"); await press("Done: Step 20, Late 20");
      const open = rowsOf("Due next"); expect([open.length, open.at(-1)]).toEqual([13, "SavedDone: Step 20, Late 20Undo"]);
      await press("Hide: 9 with no date"); await act(() => db.doc("applications/Ada").set({ ...app("Ada", "saved", step("Call")) })); await pass(0);
      await press("Show: 10 with no date"); expect(rowsOf("Due next").slice(2)).toEqual([...open.slice(2), "Show 1 more"]);
    });
    it("the usual number shows again once the order is free", async () => {
      const db = await openAt(now, { apps: twelve });
      await press("Done: Step 13, Late 13"); await pass(500); await press("Undo: Step 13, Late 13"); await arrive(db); await pass(7900);
      expect([rowsOf("Late").length, rowsOf("Late").at(-1)]).toEqual([13, "Show 1 more"]);
      await pass(200); expect([rowsOf("Late").length, rowsOf("Late")[0], rowsOf("Late").at(-1)]).toEqual([11, has("Step 1", "Oakline"), "Show 3 more"]);
    });
    it.each([["", [], 4, "Show 6 more"], [", in a window that is as narrow as a phone by then", ["(max-width: 720px)"], 0, "Show all 15 late"]])("midnight brings ten more to six that are late%s", async (_where, queries, more, button) => {
      await openAt(at("2026-12-25T23:59"), { apps: [...late(6), ...Array.from({ length: 10 }, (_, i) => app(`Today ${10 + i}`, "saved", step("Call", "2026-12-25")))] });
      await pass(55_000); await press("Done: Step 12, Late 12"); act(() => media(...queries));
      const last = linksOf("Late").at(-1) as HTMLElement; last.focus(); expect(titleOf(last)).toBe("Step 15");
      await pass(6000);
      const rows = rowsOf("Late");
      expect([rows.slice(0, 6), rows.length, rows.at(-1), active() === last]).toEqual([[has("Late 10"), has("Late 11"), "SavedDone: Step 12, Late 12Undo", has("Late 13"), has("Late 14"), has("Late 15")], 7 + more, button, true]);
    });
    it("the window gets as narrow as a phone", async () => {
      await openAt(now, { apps: [sable, ...late(11)] });
      await press("Done: Step 17, Late 17"); act(() => media("(max-width: 720px)"));
      expect([rowsOf("Late").length, rowsOf("Late")[7]]).toEqual([11, "SavedDone: Step 17, Late 17Undo"]);
      await pass(8300); expect(rowsOf("Late").slice(4)).toEqual([has("Late 14"), "Show all 10 late"]);
    });
  });
  it("names three companies and counts the others, a finished one as long as it stands there", async () => {
    await openAt(now, { apps: [sable, ...["Ada", "Ben", "Cho", "Dee", "Eve"].map((n) => app(n, "saved", onDay("2026-12-19")))] });
    expect(rowsOf("Late")).toEqual(["Nothing is late.", "5 deadlines passed, not appliedAda, Ben, Cho and 2 moreShow"]);
    await press("Show: 5 deadlines passed, not applied"); await press("Mark applied: Deadline passed, Ada");
    expect(rowsOf("Late")[1]).toBe("4 deadlines passed, not appliedAda, Ben, Cho and 2 moreHide");
    await pass(8300); expect(rowsOf("Late")[1]).toBe("4 deadlines passed, not appliedBen, Cho, Dee and 1 moreHide"); cleanup();
    await openAt(now, { apps: ["one", "two"].map((id) => ({ ...app("Oak", "saved", onDay("2026-12-19")), id })) });
    expect(rowsOf("Late")[1]).toBe("2 deadlines passed, not appliedOakShow"); // one company, once
  });
  it("holds a finished row while the keyboard is on it, or the pointer on a button of the page", async () => {
    await openAt(now, { apps: [sable, ...late(2)] });
    await press("Done: Step 10, Late 10");
    screen.getByRole("button", { name: "Undo: Step 10, Late 10" }).focus(); await pass(9000);
    expect(rowsOf("Late")).toHaveLength(2);
    (active() as HTMLElement).blur();
    media("(hover: hover)");
    let pointer = pointAt(screen.getByRole("button", { name: `Mark applied: ${APPLY}` }));
    await pass(4000); expect(rowsOf("Late")).toHaveLength(2);
    pointer.mockRestore(); pointer = pointAt(rowEl("Late-10:step")); // beside its button
    await pass(4000); expect(rowsOf("Late")).toHaveLength(2);
    pointer.mockRestore();
    await pass(2300); expect(rowsOf("Late")).toEqual([has("Late 11")]);
  });
  it("lets a finished row leave on a touch screen, where the last thing that was touched counts as under the pointer", async () => {
    await openAt(now, { apps: [sable, ...late(2)] });
    await press("Done: Step 10, Late 10"); const pointer = pointAt(screen.getByRole("button", { name: "Undo: Step 10, Late 10" }));
    await pass(8300); pointer.mockRestore();
    expect(rowsOf("Late")).toEqual([has("Late 11")]);
  });
  it("holds the finished rows of all lists while the pointer or the keyboard is on one of them", async () => {
    media("(hover: hover)"); await openAt(now, { apps: [sable, app("Ada", "saved", step("Call", "2026-12-25")), ...late(2)] });
    const lists = () => [rowsOf("Due today").length, rowsOf("Late").length];
    await press("Done: Call, Ada"); await press("Done: Step 10, Late 10"); const pointer = pointAt(rowEl("Late-10:step"));
    await pass(9000); expect(lists()).toEqual([2, 2]);
    pointer.mockRestore(); await pass(2000); expect(lists()).toEqual([1, 1]);
    await press(`Mark applied: ${APPLY}`); await press("Done: Step 11, Late 11"); screen.getByRole("button", { name: "Undo: Step 11, Late 11" }).focus();
    await pass(9000); expect(lists()).toEqual([1, 1]);
    (active() as HTMLElement).blur(); await pass(2000); expect([rowsOf("Due today"), screen.queryByRole("region", { name: "Late" })]).toEqual([["Today is done."], null]);
  });
  it.each(["Call, Ada", "Step 10, Late 10"])("shows the new time of an interview of today at once, and none that was called off, for as long as the pointer rests on the Undo of %s", async (task) => {
    media("(hover: hover)");
    const day = (time: string) => `2026-12-25T${time}`, four = round("Fernway", day("16:00")), five = round("Oakline", day("17:00")), six = round("Fernway", day("18:00"));
    const db = await openAt(now, { apps: [app("Ada", "saved", step("Call", "2026-12-25")), ...late(2), app("Fernway", "final"), app("Oakline", "final")], interviews: [four, five, six] });
    const save = async ({ id }: typeof four, saved: object) => { await act(() => db.doc(`interviews/${id}`).set({ ...saved })); await pass(0); };
    const times = () => rowsOf("Due today").flatMap((text) => text?.match(/^\d\d:\d\d/) ?? []);
    await press(`Done: ${task}`); const pointer = pointAt(screen.getByRole("button", { name: `Undo: ${task}` }));
    await save(four, { ...four, scheduledAt: round("Fernway", day("11:00")).scheduledAt }); expect(times()).toEqual(["11:00", "17:00", "18:00"]);
    await save(five, { ...five, outcome: "cancelled" }); expect(times()).toEqual(["11:00", "18:00"]);
    await act(() => db.doc(`interviews/${six.id}`).delete()); await pass(0); expect(times()).toEqual(["11:00"]);
    await pass(100 * 60_000); expect([times(), screen.queryAllByRole("button", { name: `Undo: ${task}` }).length]).toEqual([["11:00"], 1]);
    pointer.mockRestore(); await pass(2300); expect(times()).toEqual(["11:00"]);
  });
  it("says in the evening that the coming night has an interview, and shows a new one also while an Undo stands", async () => {
    const one = round("Fernway", "2026-12-26T01:00"), two = round("Oakline", "2026-12-26T02:30");
    const db = await openAt(at("2026-12-25T23:30"), { apps: [app("Ada", "saved", step("Call", "2026-12-25")), app("Fernway", "final"), app("Oakline", "final")], interviews: [one] });
    const times = () => rowsOf("Due today").flatMap((text) => text?.match(/^\d\d:\d\d/) ?? []);
    expect(rowsOf("Due today")[0]).toMatch(/^01:00.*Late Friday night.*Fernway/);
    await press("Done: Call, Ada");
    await act(() => db.doc(`interviews/${two.id}`).set({ ...two })); await pass(0); expect(times()).toEqual(["01:00", "02:30"]);
    await pass(8300); expect(times()).toEqual(["01:00", "02:30"]);
    expect(document.body.textContent).not.toMatch(/Today is done|Nothing is due today/);
  });
  it("gives the focus to the next row when its own is gone, else to the one before, else to the heading", async () => {
    const db = await openAt(now, { apps: [sable, ...late(3)] });
    const gone = async (id: string) => { await act(() => db.doc(`applications/${id}`).delete()); await pass(0); };
    linksOf("Late")[2].focus();
    await gone("Late-12"); expect(titleOf(active())).toBe("Step 11"); // the nearest one before it
    await act(() => db.doc("applications/Late-12").set({ ...late(3)[2] })); await pass(0);
    linksOf("Late")[1].focus(); fireEvent.blur(active() as Element); // another window comes to the front, and the focus stays
    await gone("Late-11"); expect([titleOf(active()), active()?.closest("section")]).toEqual(["Step 12", region("Late")]);
    await gone("Late-12"); expect(titleOf(active())).toBe("Step 10");
    await act(() => db.doc("applications/Oak").set({ ...app("Oak", "saved", onDay("2026-12-19")) })); await pass(0);
    await gone("Late-10"); expect(active()?.getAttribute("aria-label")).toBe("Show: 1 deadline passed, not applied");
    linksOf("Due today")[0].focus();
    await gone("Sable-Media"); expect(active()?.id).toBe("main"); // which begins with the title of that list
  });
  it.each([["Late", "Step 10", "Late 10"], ["Due today", "Call", "Ada"], ["Due next", "Write", "Ben"], ["Easy to forget", "Wait", "Cho"]])("gives the focus to Undo when the link of its row in %s had it, as with voice control, which presses a button without the focus", async (list, text, company) => {
    await openAt(now, { apps: [...late(2), app("Ada", "saved", step("Call", "2026-12-25")), app("Ben", "saved", step("Write", "2026-12-28")), app("Cho", "final", { appliedAt: "2026-12-01", ...step("Wait", "2026-12-20", true) })] });
    await press("Show: 1 waiting past your date");
    const done = screen.getByRole("button", { name: `Done: ${text}, ${company}` }), row = done.closest("li") as HTMLElement;
    expect(row.closest("section")).toBe(region(list));
    (row.querySelector("a") as HTMLElement).focus(); await press(`Done: ${text}, ${company}`);
    expect([active() === done, done.getAttribute("aria-label")]).toEqual([true, `Undo: ${text}, ${company}`]);
  });
  it("leaves the focus alone once the person has left the list", async () => {
    const db = await openAt(now, { apps: [sable, ...late(2)] });
    linksOf("Late")[0].focus(); (active() as HTMLElement).blur();
    await act(() => db.doc("applications/Late-10").delete()); await pass(0);
    expect([rowsOf("Late").length, active()]).toEqual([1, document.body]);
  });
  it("gives the focus to the heading when the storage fails and the button goes away", async () => {
    let ending!: ReturnType<typeof failingDb>;
    await openAt(now, { apps: [sable, ...late(2)], db: (real) => (ending = failingDb(real)).db });
    await press("Done: Step 10, Late 10"); screen.getByRole("button", { name: "Undo: Step 10, Late 10" }).focus();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); act(() => { ending.fail(); }); await pass(0); warn.mockRestore();
    expect([active()?.tagName, titleOf(active()), rowsOf("Late")[0]]).toEqual(["H2", "Late", "SavedDone: Step 10, Late 10"]);
  });
  it("opens what a fact is about, and jumps to a list without changing the address", async () => {
    const at4 = (company: string) => round(company, "2026-12-28T16:00");
    await openAt(now, { apps: [app("Noru Bank", "final", { recruiterContactId: "Noor-Haddad" }), app("Clover Legal", "final"), app("Fernway", "offer", { appliedAt: "2026-12-01" })], interviews: [at4("Noru Bank"), at4("Clover Legal")], contacts: [person("Noor Haddad")] });
    expect(Array.from(document.querySelectorAll(".d-facts a"), (a) => [a.textContent, a.getAttribute("href")])).toEqual([["Offer Fernway (Data Engineer). Nothing planned yet.", "#/applications/Fernway"], ["Interview Clover Legal, Mon, Dec 28 at 16:00.", "#/interviews/Clover-Legal-2026-12-28T16-00"]]);
    await press("Same time Clover Legal and Noru Bank are both at 16:00 on Mon, Dec 28."); expect([active()?.tagName, titleOf(active())]).toEqual(["H2", "Interviews"]);
    await press("People 1 to contact, Noor Haddad first."); expect([active()?.tagName, titleOf(active()), window.location.hash]).toEqual(["H2", "People to contact", "#/"]);
    act(() => media("(min-width: 1360px)")); expect(screen.queryByRole("button", { name: /^People/ })).toBeNull();
  });
  it("leads from a clash that the list of interviews does not show to the page that does", async () => {
    const days = [1, 2, 3, 4, 5].map((d) => round("Ada", `${now.plus({ days: d }).toISODate()}T09:00`)), far = now.plus({ days: 20 }).toISODate();
    await openAt(now, { apps: [app("Ada", "final"), app("Ben", "final")], interviews: [...days, round("Ada", `${far}T10:00`), round("Ben", `${far}T10:00`)] });
    expect([screen.getByRole("link", { name: "Same time Ada and Ben are both at 10:00 on Thu, Jan 14." }).getAttribute("href"), rowsOf("Interviews").at(-1)]).toEqual(["#/interviews", "2 more after Wed, Dec 30"]);
  });
  it("shows a new step in the place of the finished one at its full height", async () => {
    const db = await openAt(now, { apps: [app("Ada", "saved", step("Call", "2026-12-25"))] });
    await press("Done: Call, Ada"); await act(() => db.doc("applications/Ada").set({ ...app("Ada", "saved", step("Write", "2026-12-25")) }));
    await pass(7000); expect(rowsOf("Due today")).toEqual(["Done: Call, AdaUndo"]);
    await pass(1000); expect([rowsOf("Due today"), rowEl("Ada:step").getAttribute("style")?.trim() ?? ""]).toEqual([[has("Write", "Ada")], ""]);
  });
  it("finishes a step that is only a date, and applies to a job without a title", async () => {
    const db = await openAt(now, { apps: [app("Ada", "saved", step(undefined, "2026-12-25")), app("Ben", "saved", { title: "", ...onDay("2026-12-25") })] });
    await press("Done: Next step, no text, Ada"); await press("Mark applied: Apply before the deadline, Ben"); await pass(300);
    expect([rowsOf("Due today"), (await db.doc("applications/Ada").get()).data()?.nextActionDue]).toEqual([["Applied to BenUndo", "Done: Next step, no text, AdaUndo"], undefined]);
  });
  it("puts what warns first among the small lines, each in a line of its own", async () => {
    await openAt(now, { apps: [app("Ada", "final"), app("Ben", "final")], interviews: [round("Ada", "2026-12-26T01:00"), round("Ben", "2026-12-26T01:00")] });
    vi.setSystemTime(at("2026-12-26T00:10").toMillis()); act(() => { window.dispatchEvent(new Event("focus")); });
    expect(Array.from(region("Due today").querySelectorAll(".d-note")[0].children, (line) => [line.className, line.textContent])).toEqual([["d-clash", "Same time as Ben"], ["", "Late Friday night"]]);
  });
});

describe("while an Undo keeps the page still for hours", () => {
  const saves = async (db: Awaited<ReturnType<typeof openAt>>, path: string, record: object) => { await act(() => db.doc(path).set({ ...record })); await pass(0); };
  const comes = (db: Awaited<ReturnType<typeof openAt>>, interview: ReturnType<typeof round>) => saves(db, `interviews/${interview.id}`, interview);
  /** Later, with the page left open. The computer slept, or the timers of the page would have to run for all that time. */
  const goTo = async (local: string) => { vi.setSystemTime(at(local).toMillis()); act(() => { window.dispatchEvent(new Event("focus")); }); await pass(0); };
  const NOOR = "Noor Haddad", noor = person(NOOR);
  /** Presses it with Enter, and leaves the focus there. */
  const pressByKey = async (name: string) => {
    const button = screen.getByRole("button", { name });
    button.focus(); fireEvent.keyDown(button, { key: "Enter" }); fireEvent.click(button); await pass(0);
  };
  const leave = async () => { (document.activeElement as HTMLElement).blur(); await pass(2300); };
  const final = (company: string) => app(company, "final", { appliedAt: "2026-12-01" });
  const call = app("Ada", "saved", step("Call", "2026-12-25")), early = app("Early", "saved", atTime("2026-12-25T08:00")), closed = has("Closed at 08:00", "Early");
  const NEW = "New interviews are not shown yet.";
  const today = () => rowsOf("Due today"), eleven = (company = "Oakline") => round(company, "2026-12-25T11:00");

  it.each([["the next morning", "2026-12-25T22:50", "2026-12-26T14:00", "2026-12-26T08:50"], ["the same day", "2026-12-25T09:00", "2026-12-25T11:00", "2026-12-25T09:31"]])("an interview of today that another window adds stands there %s, below what was there, and no row with an Undo moves", async (_when, pressed, slot, then) => {
    media("(min-width: 1360px)");
    const db = await openAt(at(pressed), { apps: [app("Fernway", "final", { recruiterContactId: "Noor-Haddad" }), app("Ben", "saved", step("Write", slot.slice(0, 10)))], contacts: [noor] });
    await pressByKey(`Contacted: ${NOOR}`); await comes(db, round("Fernway", slot)); await goTo(then);
    const interview = has(`${slot.slice(11)} System design`, "Fernway"), aside = [["Contacted Noor HaddadUndo"], [NEW]];
    const beside = () => [rowsOf("People to contact"), rowsOf("Interviews")];
    expect([today(), beside(), document.activeElement?.getAttribute("aria-label")]).toEqual([[has("Write", "Ben"), interview], aside, `Undo: ${NOOR}`]);
    await press("Done: Write, Ben"); expect(today()).toEqual(["Done: Write, BenUndo", interview]);
    await pass(8300); expect([today(), beside()]).toEqual([["Done: Write, BenUndo", interview], aside]);
    await leave(); expect([today(), beside()]).toEqual([[interview], [["No one to contact."], [expect.anything(), has("Fernway")]]]); // below its day
  });
  it("one that comes below a finished task of today goes to its usual place once no Undo shows", async () => {
    const db = await openAt(now, { apps: [call, early, app("Ben", "saved", step("Write", "2026-12-28")), final("Fernway"), final("Oakline")], interviews: [round("Fernway", "2026-12-25T16:00")] });
    await press("Done: Call, Ada"); await comes(db, eleven());
    const four = has("16:00 System design", "Fernway"), new11 = has("11:00 System design", "Oakline");
    expect(today()).toEqual([four, "Done: Call, AdaUndo", closed, new11]);
    // What comes after it stands behind it, for as long as the rows keep their place.
    await saves(db, "applications/Ben", app("Ben", "saved", step("Write", "2026-12-25"))); expect(today()).toEqual([four, "Done: Call, AdaUndo", closed, new11, has("Write", "Ben")]);
    await pass(8300); expect(today()).toEqual([new11, four, has("Write", "Ben"), closed]);
  });
  it("one of a later day still waits, and so do its fact and its clash", async () => {
    const db = await openAt(now, { apps: [call, final("Fernway"), final("Oakline")], interviews: [round("Fernway", "2026-12-28T10:00")] });
    const seen = () => [today(), rowsOf("Interviews"), document.querySelector(".d-facts")?.textContent];
    await press("Done: Call, Ada"); const before = seen(); await comes(db, round("Oakline", "2026-12-28T10:00")); await pass(7000);
    expect(seen()).toEqual(before);
    await pass(1300); expect(seen()).toEqual([["Today is done."], [has("Fernway"), has("Oakline")], has("Same time", "Fernway and Oakline")]);
  });
  it("neither sentence stands there with it: where a task stands below the sentence, finished or not, that says that no task is due, and else it goes", async () => {
    const seed = { apps: [...late(3), final("Oakline")] }, db = await openAt(now, seed), new11 = has("11:00 System design", "Oakline");
    await press("Done: Step 10, Late 10"); expect(today()).toEqual(["Nothing is due today.", "Done: Step 10, Late 10Undo"]);
    await comes(db, eleven()); expect(today()).toEqual(["No task is due today.", "Done: Step 10, Late 10Undo", new11]);
    await pass(8300); expect(today()).toEqual([new11]); cleanup();
    const other = await openAt(now, seed);
    await press("Done: Step 11, Late 11"); await comes(other, eleven()); expect(today()).toEqual(["No task is due today.", has("Step 10"), new11]); cleanup();
    const third = await openAt(now, { apps: [call, { ...final("Oakline"), recruiterContactId: noor.id }], contacts: [noor] });
    await press("Done: Call, Ada"); await pass(8300); await press(`Contacted: ${NOOR}`); expect(today()).toEqual(["Today is done."]);
    await comes(third, eleven()); expect(today()).toEqual([new11]);
  });
  describe.each([
    ["the large task", app("Tidewater", "saved", step("Write", "2026-12-20")), "Done: Write, Tidewater", "Done: Write, TidewaterUndo"],
    ["a deadline that has closed", app("Tidewater", "saved", atTime("2026-12-26T08:00")), "Mark applied: Deadline passed, Tidewater", "Applied to Tidewater (Data Engineer)Undo"],
  ])("beside %s", (_what, job, button, done) => {
    const apps = [app("Fernway", "final", { appliedAt: "2026-12-01", recruiterContactId: "Noor-Haddad" }), app("Oakline", "saved", step("Ask")), job];
    const slot = round("Fernway", "2026-12-26T14:00"), interview = has("14:00 System design", "Fernway");
    /** Every entry of the page. */
    const entries = () => Array.from(document.querySelectorAll(".d-page li"), (li) => li.textContent);
    /** Presses it and takes it back, and then finishes it. */
    const pressIt = async () => {
      const [sentence, task, last, ...below] = entries(); expect([sentence, task, last]).toEqual(["No task is due today.", has("Tidewater"), interview]);
      await press(button); expect(entries()).toEqual([sentence, done, last, ...below]);
      await pass(500); await press(button.replace(/^[^:]+/, "Undo")); expect(entries()).toEqual([sentence, task, last, ...below]);
      await pass(500); await press(button); expect(entries()).toEqual([sentence, done, last, ...below]);
      await pass(8300); expect(entries()).toEqual([sentence, done, last, ...below]);
      await leave(); expect(today()).toEqual([interview]);
    };
    it("one that is of today since midnight lets nothing move at a press or at Undo", async () => {
      await openAt(at("2026-12-25T22:50"), { apps, interviews: [slot], contacts: [noor] });
      await pressByKey(`Contacted: ${NOOR}`); await goTo("2026-12-26T08:50"); await pass(500); await pressIt(); // the words of the deadline have just changed
    });
    it("nor does one that another window adds, which itself moves only what stands below it", async () => {
      const db = await openAt(at("2026-12-26T09:00"), { apps, contacts: [noor] });
      await pressByKey(`Contacted: ${NOOR}`); const [sentence, task, ...rest] = entries(); await comes(db, slot);
      const below = rest.map((text) => (text === "No interviews planned." ? NEW : text)); expect(below).toContain(NEW);
      expect([sentence, entries()]).toEqual(["Nothing is due today.", ["No task is due today.", task, interview, ...below]]); await pressIt();
    });
  });
  it("the sentence does not come back between it and a deadline that an Undo in another list puts behind it", async () => {
    // More than a day before it closes, or it would be the large task.
    const db = await openAt(at("2026-12-25T07:50"), { apps: [...late(1), app("Early", "saved", atTime("2026-12-26T08:00")), final("Fernway")], interviews: [round("Fernway", "2026-12-26T14:00")] });
    await pressByKey("Mark applied: Apply before the deadline, Early"); await press("Done: Step 10, Late 10"); await pass(500); await press("Undo: Step 10, Late 10");
    await goTo("2026-12-26T08:50"); await saves(db, "applications/Late-10", app("Late 10")); expect(today()).toEqual([has("14:00")]);
    await press("Undo: Apply before the deadline, Early"); expect(today()).toEqual([has("14:00"), closed]);
  });
  it("only the new one says that it clashes, because a line more in the other would move what stands below it", async () => {
    const db = await openAt(now, { apps: [call, final("Fernway"), final("Oakline")], interviews: [eleven("Fernway")] });
    await press("Done: Call, Ada"); const before = today(); await comes(db, eleven());
    expect(today()).toEqual([...before, has("11:00 System design", "Same time as Fernway", "Oakline")]);
    await pass(8300); expect(today()).toEqual([has("Same time as Oakline", "Fernway"), has("Same time as Fernway", "Oakline")]);
  });
  it("nor do those that stood there say it of one that is moved to today", async () => {
    const monday = round("Oakline", "2026-12-28T12:00"), db = await openAt(now, { apps: [call, final("Fernway"), final("Oakline"), final("Tidewater")], interviews: [eleven("Fernway"), eleven("Tidewater"), monday] });
    await press("Done: Call, Ada"); const before = today(); expect(before).toEqual([has("Same time as Tidewater", "Fernway"), has("Same time as Fernway", "Tidewater"), "Done: Call, AdaUndo"]);
    await comes(db, { ...monday, scheduledAt: eleven().scheduledAt });
    expect([today(), rowsOf("Interviews")]).toEqual([[...before, has("11:00 System design", "Same time as Fernway and Tidewater", "Oakline")], [has("Fernway"), has("Tidewater"), has("11:00")]]);
    await pass(8300); expect(today()).toEqual([has("Same time as Oakline and Tidewater", "Fernway"), has("Oakline"), has("Tidewater")]);
  });
  it("one that has left Today meanwhile and comes back is new there: it stands behind the others, and only itself says that it clashes", async () => {
    const own = eleven("Fernway"), db = await openAt(now, { apps: [call, early, final("Fernway"), final("Oakline"), final("Tidewater")], interviews: [own, eleven("Tidewater")] });
    await press("Done: Call, Ada"); expect(today()).toEqual([has("Same time as Tidewater", "Fernway"), has("Same time as Fernway", "Tidewater"), "Done: Call, AdaUndo", closed]);
    await comes(db, { ...own, scheduledAt: round("Fernway", "2026-12-28T11:00").scheduledAt }); await comes(db, round("Oakline", "2026-12-25T15:00"));
    const [tidewater, ...rest] = today(); expect([tidewater, rest]).toEqual([has("11:00 System design", "Tidewater"), ["Done: Call, AdaUndo", closed, has("15:00", "Oakline")]]); expect(tidewater).not.toContain("Same time");
    await comes(db, own); expect(today()).toEqual([tidewater, ...rest, has("11:00", "Same time as Tidewater", "Fernway")]);
    await comes(db, { ...own, outcome: "cancelled" }); await comes(db, own); expect(today()).toEqual([tidewater, ...rest, has("11:00", "Same time as Tidewater", "Fernway")]);
    await pass(8300); expect(today()).toEqual([has("Same time as Tidewater", "Fernway"), has("Same time as Fernway", "Tidewater"), has("15:00", "Oakline"), closed]);
  });
  it("one that is moved to today is new there, and goes once it is over or called off", async () => {
    const monday = [round("Fernway", "2026-12-28T10:00"), round("Oakline", "2026-12-28T12:00")];
    const db = await openAt(now, { apps: [call, ...late(1), final("Fernway"), final("Oakline")], interviews: monday });
    await pressByKey("Done: Step 10, Late 10");
    await comes(db, { ...monday[0], scheduledAt: eleven().scheduledAt }); await comes(db, { ...monday[1], scheduledAt: round("Oakline", "2026-12-25T10:00").scheduledAt });
    expect(today()).toEqual([has("Call", "Ada"), has("10:00", "Oakline"), has("11:00", "Fernway")]);
    await goTo("2026-12-25T11:01"); expect(today()).toEqual([has("Call", "Ada"), has("Now", "Fernway")]);
    await comes(db, { ...monday[0], scheduledAt: eleven().scheduledAt, outcome: "cancelled" }); expect(today()).toEqual([has("Call", "Ada")]);
  });

  it("a press moves nothing on the task that was the large one the evening before", async () => {
    await openAt(at("2026-12-25T22:50"), { apps: [app("Fernway", "final", { recruiterContactId: "Noor-Haddad", ...step("Prepare", "2027-02-01") }), app("Ben", "saved", step("Write", "2026-12-26"))], contacts: [noor] });
    expect(today()).toEqual(["Nothing is due today.", has("Next, tomorrow", "Write", "Ben")]);
    await pressByKey(`Contacted: ${NOOR}`); await goTo("2026-12-26T08:50"); expect(today()).toEqual([has("^Write", "Ben")]);
    await press("Done: Write, Ben"); await pass(8300); expect(today()).toEqual(["Done: Write, BenUndo"]);
    await leave(); expect(today()).toEqual(["Today is done.", has("Next, Mon, Feb 1", "Prepare", "Fernway")]);
  });
  it("nor on the large task of a job that had one of today before", async () => {
    const db = await openAt(now, { apps: [call] });
    await press("Done: Call, Ada"); await pass(8300); await saves(db, "applications/Ada", app("Ada", "saved", step("Write", "2026-12-28")));
    expect(today()).toEqual(["Today is done.", has("Next, Mon, Dec 28", "Write", "Ada")]);
    await press("Done: Write, Ada"); expect(today()).toEqual(["Today is done.", "Done: Write, AdaUndo"]);
    await pass(8300); expect(today()).toEqual(["Today is done."]); cleanup();
    const other = await openAt(now, { apps: [call, ...late(1)] });
    await press("Done: Call, Ada"); await pass(8300); await saves(other, "applications/Ada", app("Ada", "saved", step("Write", "2026-12-28")));
    await press("Done: Write, Ada"); expect([today(), rowsOf("Due next")]).toEqual([["Today is done.", has("Step 10")], [has("Done: Write, AdaUndo")]]); // in another list
  });

  it.each([["one is there already", [noor], [has("Noor Haddad")], "People 1 to contact, Noor Haddad first.", [has("Noor Haddad")]], ["nobody is there", [], ["No one to contact."], undefined, ["New people are not shown yet."]]])("midnight brings nobody into People to contact, nor a fact about them, when %s", async (_who, there, list, fact, then) => {
    const waits = app("Clover Legal", "final", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true), recruiterContactId: "Noor-Haddad" });
    await openAt(at("2026-12-25T23:59"), { apps: [waits, app("Oakline", "final", { recruiterContactId: "Ada-Moss", ...step("Prepare", "2027-02-01") })], contacts: [...there, person("Ada Moss", "2026-12-18")] });
    const people = () => [rowsOf("People to contact"), screen.queryByRole("button", { name: /^People/ })?.textContent];
    await press("Show: 1 waiting past your date"); await pass(55_000); await press("Done: Wait for a reply, Clover Legal"); expect(people()).toEqual([list, fact]);
    await pass(7900); expect([people(), rowsOf("Easy to forget")[1]]).toEqual([[then, fact], "Final roundDone: Wait for a reply, Clover LegalUndo"]);
    await pass(400); expect(people()).toEqual([[...there.map(() => has("Noor Haddad")), has("Ada Moss")], has(`People ${there.length + 1} to contact`)]);
  });
});

/** A page with places: a large row is 110 px high, a sentence 64, a heading 40, a fact 28, any other row 44, and the part below 900. */
const withPlaces = () => layOut((el) => (el.matches(".d-foot") ? 900 : el.matches(".d-big") ? 110 : el.matches(".d-empty") ? 64 : el.matches(".d-group-head") ? 40 : el.matches("[data-fact]") ? 28 : 44));
const call = app("Ada", "saved", step("Call", "2026-12-25"));

describe("while a reading takes three seconds", () => {
  const wrapUp = step("Send thank-you note", "2026-12-25"), noor = person("Noor Haddad", "2026-11-22", { companyId: "Noru-Bank" });
  /** The storage answers at once until the page is open. */
  const openSlow = async () => {
    let ms = 0;
    const db = await openAt(now, { apps: [app("Fernway", "saved", { ...wrapUp, ...onDay("2026-12-25") }), app("Noru Bank", "final", { appliedAt: "2026-12-20", recruiterContactId: noor.id })], contacts: [noor], db: (real) => ({ ...real, doc: (path: string) => {
      const ref = real.doc(path);
      return { ...ref, get: async () => { const answer = await ref.get(); if (ms > 0) await new Promise((r) => setTimeout(r, ms)); return answer; } };
    } }) as typeof real });
    ms = 3000;
    return async (path: string) => (await db.doc(path).get()).data()!;
  };
  const toldNo = () => screen.queryAllByText(/^Not (saved|undone):/).map((el) => el.textContent);

  it.each([
    ["Done", "applications/Fernway", "nextAction", undefined],
    ["Mark applied", "applications/Fernway", "statusId", "applied"],
    ["Contacted", "contacts/Noor-Haddad", "lastContactedAt", "2026-12-25"],
  ])("a button that is pressed again after a look at another page is answered as the first time, and can be undone: %s", async (name, path, field, made) => {
    const stored = await openSlow(), before = (await stored(path))[field], button = () => screen.getByRole("button", { name: new RegExp(`^${name}: `) });
    fireEvent.click(button()); await pass(500); await go("#/companies"); await pass(700); await go("#/"); await pass(400);
    fireEvent.click(button()); await pass(6500);
    expect([toldNo(), (await stored(path))[field]]).toEqual([[], made]);
    fireEvent.click(screen.getByRole("button", { name: /^Undo: / })); await pass(3500);
    expect([toldNo(), (await stored(path))[field]]).toEqual([[], before]);
  });
  it("a press right after a change in the drawer says that it was the person's own", async () => {
    const stored = await openSlow();
    await go("#/applications/Fernway"); const due = screen.getByLabelText("Next action due");
    fireEvent.change(due, { target: { value: "2026-12-24" } }); fireEvent.blur(due); await go("#/"); await pass(600);
    await press("Done: Send thank-you note, Fernway"); await pass(6500);
    expect(toldNo()).toEqual(["Not saved: Send thank-you note, Fernway. You changed this a moment ago. Look at it and press again."]);
    expect(await stored("applications/Fernway")).toMatchObject({ nextAction: "Send thank-you note", nextActionDue: "2026-12-24" });
  });
});

describe("no press, no midnight and no closing puts another button where an Undo is:", () => {
  const cv = app("Clover Legal", "saved", step("Update CV", "2026-12-25")), fernway = app("Fernway", "saved", onDay("2026-12-26"));
  /** Where each row stands and what it says, from the top of the page to the last one of this list. */
  const places = (layout: ReturnType<typeof withPlaces>, until: string) => {
    const all = [...document.querySelectorAll<HTMLElement>(".d-list li, .d-list .d-group-head")], last = Math.max(...all.map((el, n) => (region(until).contains(el) ? n : -1)));
    return all.slice(0, last + 1).map((el) => [layout.topOf(el), el.textContent]);
  };
  const tops = (some: ReturnType<typeof places>) => some.map(([top]) => top);

  describe("Done on a late step whose job has a deadline that has passed", () => {
    const both = (company: string) => app(company, "saved", { ...step("Tailor resume", "2026-12-20"), ...onDay("2026-12-23") }), next = ["Fernway", "Oakline"].map((company) => app(company, "saved", onDay("2026-12-28")));
    const line = () => rowsOf("Late").filter((text) => text?.includes("not applied"));

    it("brings no line of passed deadlines until no row keeps its place", async () => {
      const layout = withPlaces(); await openAt(now, { apps: [sable, both("Tidewater"), ...next] });
      const before = places(layout, "Due next"); expect(line()).toEqual([]);
      await press("Done: Tailor resume, Tidewater"); expect([tops(places(layout, "Due next")), line()]).toEqual([tops(before), []]);
      await pass(500); await press("Undo: Tailor resume, Tidewater"); expect([places(layout, "Due next"), line()]).toEqual([before, []]);
      await pass(500); await press("Done: Tailor resume, Tidewater"); await pass(7900); expect([tops(places(layout, "Due next")), line()]).toEqual([tops(before), []]);
      await pass(400); expect(rowsOf("Late")).toEqual(["Nothing is late.", "1 deadline passed, not appliedTidewaterShow"]);
    });
    it("brings no row to that line either, closed or open", async () => {
      const layout = withPlaces(); await openAt(now, { apps: [sable, both("Tidewater"), app("Noru Bank", "saved", onDay("2026-12-21")), ...next] });
      expect(line()).toEqual(["1 more deadline passed, not appliedNoru BankShow"]);
      await press("Show: 1 more deadline passed, not applied");
      const before = places(layout, "Due next");
      await press("Done: Tailor resume, Tidewater"); expect([tops(places(layout, "Due next")), line()]).toEqual([tops(before), ["1 more deadline passed, not appliedNoru BankHide"]]);
      await pass(8300); expect(rowsOf("Late").slice(1)).toEqual(["2 deadlines passed, not appliedTidewater and Noru BankHide", has("Tidewater"), has("Noru Bank")]);
    });
  });

  it("at midnight the rows of Today stay where they stand and as high as they are, and those of the new day come below them", async () => {
    const layout = withPlaces(); await openAt(at("2026-12-25T23:59"), { apps: [sable, cv, fernway] });
    await pass(54_000); await press("Done: Update CV, Clover Legal");
    const before = places(layout, "Due today"); expect(before.map(([, text]) => text)).toEqual([has(APPLY.split(",")[0], "Sable Media"), "Done: Update CV, Clover LegalUndo"]);
    await pass(7000);
    const [first, second, third] = places(layout, "Due today");
    expect([[first, second], third[1]]).toEqual([[[before[0][0], has("Deadline passed", "Sable Media")], before[1]], has("Apply before the deadline", "Fernway")]);
    // Neither does an Undo send its row away, though that is late by now.
    await press("Undo: Update CV, Clover Legal"); expect(tops(places(layout, "Due today"))).toEqual([first[0], second[0], third[0]]);
    await pass(8300); expect([rowsOf("Due today"), rowsOf("Late")]).toEqual([[has("Fernway")], [has("Update CV", "1 day late"), has("1 deadline passed", "Sable Media")]]);
  });
  it("nor is a deadline gone whose Undo is pressed after midnight", async () => {
    await openAt(at("2026-12-25T23:59"), { apps: [sable, cv, fernway] });
    await pass(54_000); await press(`Mark applied: ${APPLY}`); await pass(7000); await press(`Undo: ${APPLY}`);
    expect(rowsOf("Due today")).toEqual([has("Deadline passed", "Sable Media"), has("Update CV"), has("Fernway")]);
  });
  it("one that another window moves to another day goes at once all the same", async () => {
    const db = await openAt(at("2026-12-25T23:59"), { apps: [sable, cv, fernway] });
    await pass(54_000); await press(`Mark applied: ${APPLY}`); await pass(7000);
    await act(() => db.doc("applications/Clover-Legal").set({ ...cv, nextActionDue: "2026-12-29" })); await pass(0);
    expect([rowsOf("Due today"), rowsOf("Due next")]).toEqual([["Applied to Sable Media (Product Manager)Undo", has("Fernway")], [has("Update CV")]]);
  });
  it("below the sentence that nothing is due midnight moves nothing either, and it says that the day is a new one", async () => {
    const early = app("Early", "saved", atTime("2026-12-25T08:00")), ben = app("Ben", "saved", step("Write", "2026-12-26"));
    const layout = withPlaces(); await openAt(at("2026-12-25T23:59"), { apps: [early, ben, app("Cho", "saved", step("Ask", "2026-12-26"))] });
    await pass(54_000); await press("Mark applied: Deadline passed, Early");
    const before = places(layout, "Due today"); expect(before.map(([, text]) => text)).toEqual(["Nothing is due today.", has("Next, tomorrow", "Write", "Ben"), "Applied to Early (Data Engineer)Undo"]);
    await pass(7000); const after = places(layout, "Due today");
    expect([tops(after).slice(0, 3), after.map(([, text]) => text)]).toEqual([tops(before), ["A new day has begun.", has("Next, today", "Write", "Ben"), "Applied to Early (Data Engineer)Undo", has("^Ask", "Cho")]]);
    await pass(1400); expect(rowsOf("Due today")).toEqual([has("^Write", "Ben"), has("^Ask", "Cho")]);
  });
  it("a deadline that closes meanwhile stays where it is and as high as it is", async () => {
    const layout = withPlaces(); await openAt(at("2026-12-25T13:59"), { apps: [app("Tidewater", "saved", atTime("2026-12-25T14:00")), cv, fernway] });
    await pass(54_000); await press("Done: Update CV, Clover Legal"); const before = places(layout, "Due today");
    await pass(7000); expect(places(layout, "Due today")).toEqual([[before[0][0], has("Deadline passed", "Closed at 14:00", "Tidewater")], before[1]]);
    await pass(1400); expect(rowsOf("Due today")).toEqual(["Today is done.", has("Next, tomorrow", "Fernway"), has("Deadline passed", "Tidewater")]);
  });
});

describe("everything moves once", () => {
  it.each<[string, Parameters<typeof openAt>[1], string[]]>([
    ["one of five tasks of today", { apps: [...["a", "b", "c", "d", "e"].map((n) => app(n, "saved", step("Email", "2026-12-25"))), ...late(2)] }, ["Done: Email, a"]],
    ["the last late one", { apps: [sable, ...late(1), app("Ben", "saved", step("Write", "2026-12-28"))] }, ["Done: Step 10, Late 10"]],
    ["the only one of Due next", { apps: [sable, ...late(2), app("Ben", "saved", step("Write", "2026-12-28"))] }, ["Done: Write, Ben"]],
    ["the last of today and a late one", { apps: [call, ...late(4)] }, ["Done: Call, Ada", "Done: Step 11, Late 11"]],
    ["the only one of today, with a late one that becomes large and a fact that comes", { apps: [app("Ada", "offer", { appliedAt: "2026-12-01", ...step("Call", "2026-12-25") }), ...late(3)] }, ["Done: Call, Ada"]],
  ])("after %s is finished: nothing up and back down, and nothing by more than half its way at a time", async (_what, seed, names) => {
    const layout = withPlaces(); await openAt(now, seed);
    for (const name of names) { await press(name); await pass(100); }
    /** Where each part was seen, one place after another. */
    const ways = new Map<string | Element, number[]>();
    const look = () => { for (const el of document.querySelectorAll<HTMLElement>("[data-row], .d-fold, .d-empty, .d-group-head, .d-facts, .d-foot")) { const key = el.dataset.row ?? el; ways.set(key, [...ways.get(key) ?? [], layout.topOf(el)]); } };
    await pass(7800); for (let ms = 0; ms < 400; ms += 10) { look(); await pass(10); }
    const steps = [...ways.values()].map((way) => ({ way: way.at(-1)! - way[0], by: way.slice(1).map((top, n) => top - way[n]) })).filter(({ way }) => Math.abs(way) > 1);
    expect(steps.length).toBeGreaterThan(3);
    for (const { way, by } of steps) expect([by.filter((one) => one * way < 0), Math.max(...by.map(Math.abs)) <= Math.abs(way) / 2]).toEqual([[], true]);
  });
  it("and a line that is opened or closed, or a list that is shown whole, puts all at its new place at once", async () => {
    const layout = withPlaces(); await openAt(now, { apps: [...late(14), app("Gone", "saved", onDay("2026-12-19"))] });
    const foot = () => layout.topOf(document.querySelector(".d-foot")!), change = async (name: string) => { const top = foot(); await press(name); const by = foot() - top; await pass(190); return [by, foot() - top]; };
    expect([await change("Show: 1 deadline passed, not applied"), await change("Hide: 1 deadline passed, not applied"), await change("Show 3 more")]).toEqual([[44, 44], [-44, -44], [2 * 44, 2 * 44]]);
  });
});

describe("a press is for what stood there", () => {
  /** All that one press sends, `late` ms after it was made. */
  const pressOn = (el: Element, late = 0) => { for (const type of ["pointerDown", "pointerUp", "click"] as const) fireEvent(el, madeBefore(late, createEvent[type](el))); };
  /** Presses the button that is seen at that point. */
  const pressAt = async (layout: ReturnType<typeof withPlaces>, y: number, late?: number) => {
    const button = layout.at(y)?.querySelector("button"); expect(button).toBeTruthy();
    pressOn(button!, late); await pass(0);
  };
  const middleOf = (layout: ReturnType<typeof withPlaces>, name: string) => layout.topOf(screen.getByRole("button", { name }).closest("li")!) + 22;
  const set = async (db: Awaited<ReturnType<typeof openAt>>, path: string, body: object) => { await act(() => db.doc(path).set({ ...body })); await pass(0); };
  const done = () => Array.from(document.querySelectorAll(".d-undo"), (li) => li.querySelector("button")?.getAttribute("aria-label"));
  /** Whether the browser is left to do what a click there does by itself. It opens nothing here. */
  const isFree = (el: Element, type: string, more: MouseEventInit = {}) => {
    let free = false; const ask = (e: Event) => { free = !e.defaultPrevented; e.preventDefault(); };
    window.addEventListener(type, ask); fireEvent.pointerDown(el); fireEvent.pointerUp(el); fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, ...more }));
    window.removeEventListener(type, ask); // one that was stopped never came here
    return free;
  };
  const apps = [call, ...late(8), app("Oakline", "final")], four = "Step 13, Late 13";
  type Cause = [string, (db: Awaited<ReturnType<typeof openAt>>) => Promise<unknown>, string];

  it.each<Cause>([
    ["an interview of today that comes above", (db) => set(db, "interviews/new", { ...round("Oakline", "2026-12-25T11:00"), id: "new" }), "Step 11, Late 11"],
    ["a task above that another window moves", (db) => set(db, "applications/Ada", app("Ada", "saved", step("Call", "2026-12-28"))), "Step 14, Late 14"],
  ])("so one meant for Undo finishes no other job after %s", async (_what, moves, other) => {
    for (const [ms, expected] of [[300, [`Undo: ${four}`]], [450, expect.arrayContaining([`Undo: ${four}`, `Undo: ${other}`])]] as const) {
      const layout = withPlaces(), db = await openAt(now, { apps });
      await press(`Done: ${four}`); await pass(1000); const y = middleOf(layout, `Undo: ${four}`);
      await moves(db); await pass(ms); await pressAt(layout, y);
      expect([ms, done()]).toEqual([ms, expected]); cleanup();
    }
  });
  it("nor does one meant for Done take another back, and one that was seen where it is now counts at once", async () => {
    for (const [ms, left] of [[300, 1], [450, 0]]) {
      const layout = withPlaces(), db = await openAt(now, { apps });
      await press(`Done: ${four}`); await pass(1000); const y = middleOf(layout, "Done: Step 15, Late 15");
      await set(db, "interviews/new", { ...round("Oakline", "2026-12-25T11:00"), id: "new" }); await pass(ms); await pressAt(layout, y);
      expect([ms, done().length]).toEqual([ms, left]); cleanup();
    }
    const layout = withPlaces(), db = await openAt(now, { apps });
    await press(`Done: ${four}`); await set(db, "applications/Late-17", app("Late 17", "saved", step("Step 17", "2026-12-30"))); await pressAt(layout, middleOf(layout, "Done: Step 15, Late 15"));
    expect(done()).toEqual([`Undo: ${four}`, "Undo: Step 15, Late 15"]); // only what stands below it has moved
  });
  it("so one that comes as the time ends does nothing to the row that is there by then", async () => {
    for (const [ms, expected] of [[300, []], [450, ["Undo: Step 14, Late 14"]]] as const) {
      const layout = withPlaces(); await openAt(now, { apps });
      await press(`Done: ${four}`); const y = middleOf(layout, `Undo: ${four}`); await pass(8000); await pass(ms); await pressAt(layout, y);
      expect([ms, done()]).toEqual([ms, expected]); cleanup();
    }
  });
  describe("by when it was made, however late a busy page hears of it:", () => {
    const five = "Step 15, Late 15", linkNow = () => screen.getByRole("link", { name: "Step 15" }), buttonNow = (label: string) => screen.getByRole("button", { name: `${label}: ${five}` });
    const moves = (db: Awaited<ReturnType<typeof openAt>>) => set(db, "applications/Late-11", app("Late 11", "saved", step("Step 11", "2026-12-28"))), address = () => window.location.hash;
    /** What there is to see after one that was made too soon, and after one that was not. */
    type Seen = [unknown, unknown];
    const opens: Seen = ["#/", "#/applications/Late-15"];

    it.each<[string, (db: Awaited<ReturnType<typeof openAt>>) => Promise<unknown>, (late: number) => unknown, () => unknown, Seen]>([
      ["on a button that has moved", moves, (late) => pressOn(buttonNow("Done"), late), done, [[], [`Undo: ${five}`]]],
      ["on the link of a row that has moved", moves, (late) => pressOn(linkNow(), late), address, opens],
      ["on that link, of a pointer that nobody knows", moves, (late) => fireEvent(linkNow(), madeBefore(late, createEvent.click(linkNow(), { detail: 1 }))), address, opens],
      ["the second one of a double tap", () => press(`Done: ${five}`), (late) => pressOn(buttonNow("Undo"), late), done, [[`Undo: ${five}`], []]],
    ])("%s", async (_which, before, send, look, seen) => {
      for (const [n, made] of [95, 450].entries()) {
        withPlaces(); const db = await openAt(now, { apps }); await before(db); await pass(made + 600); send(600); await pass(1);
        expect([made, look()]).toEqual([made, seen[n]]); cleanup();
      }
    });
  });
  it("but a key and a screen reader press the button that has had the focus all along, wherever it went", async () => {
    for (const isKey of [true, false]) {
      const layout = withPlaces(); await openAt(now, { apps });
      const own = screen.getByRole("button", { name: "Done: Step 15, Late 15" }); act(() => own.focus()); await press(`Done: ${four}`); const top = layout.topOf(own.closest("li")!);
      await pass(8000); await pass(150); expect([layout.topOf(own.closest("li")!) !== top, document.activeElement === own]).toEqual([true, true]);
      if (isKey) await enterOn(own); else await press("Done: Step 15, Late 15");
      expect(done()).toEqual(["Undo: Step 15, Late 15"]); cleanup();
    }
  });
  it("so one on a button whose step another window has just written marks nothing, and all others count", async () => {
    for (const [ms, expected] of [[200, []], [450, ["Undo: Write, Ada"]]] as const) {
      const layout = withPlaces(), db = await openAt(now, { apps }); await pass(1000); const y = middleOf(layout, "Done: Call, Ada");
      await set(db, "applications/Ada", app("Ada", "saved", step("Write", "2026-12-25"))); expect(middleOf(layout, "Done: Write, Ada")).toBe(y); await pass(ms); await pressAt(layout, y);
      expect([ms, done()]).toEqual([ms, expected]);
      await press("Done: Step 15, Late 15"); expect(done()).toEqual([...expected, "Undo: Step 15, Late 15"]); cleanup();
    }
  });
  describe("so one on the link, which covers the whole row,", () => {
    const linkOf = (name: string) => screen.getByRole("link", { name }), rowTop = (layout: ReturnType<typeof withPlaces>, name: string) => layout.topOf(linkOf(name).closest("li")!);
    const tomorrow = round("Late 10", "2026-12-26T16:00"), monday = round("Late 11", "2026-12-28T10:00");
    type Where = [string, string[], string, string, (db: Awaited<ReturnType<typeof openAt>>) => Promise<unknown>];

    it.each<Where>([
      ["of a task", [], "Step 14", "#/applications/Late-14", async (db) => { await set(db, "applications/Late-11", app("Late 11", "saved", step("Step 11", "2026-12-28"))); }],
      ["of an interview", [], "System design", "#/interviews/Late-11-2026-12-28T10-00", (db) => set(db, `interviews/${tomorrow.id}`, tomorrow)],
      ["of an interview in the short form", ["(min-width: 1360px)"], "Late 11", "#/interviews/Late-11-2026-12-28T10-00", (db) => set(db, `interviews/${tomorrow.id}`, tomorrow)],
    ])("opens nothing while the row has just moved, unless it opens beside the page: %s", async (_what, queries, name, hash, moves) => {
      for (const [ms, goes] of [[200, false], [450, true]] as const) {
        media(...queries); const layout = withPlaces(), db = await openAt(now, { apps, interviews: [monday] }), link = linkOf(name), top = rowTop(layout, name);
        await moves(db); await pass(ms); expect([link.isConnected, layout.topOf(link.closest("li")!) !== top]).toEqual([true, true]);
        for (const more of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) expect(isFree(link, "click", more)).toBe(true);
        expect([isFree(link, "auxclick", { button: 1 }), isFree(link, "click", { altKey: true }), isFree(link, "click")]).toEqual([true, goes, goes]);
        for (const type of ["pointerDown", "pointerUp", "click"] as const) fireEvent[type](link);
        await pass(1); expect([ms, window.location.hash]).toEqual([ms, goes ? hash : "#/"]); cleanup();
      }
    });
    it("opens nothing either when it began before that, and with a key it always does", async () => {
      const layout = withPlaces(), db = await openAt(now, { apps }), link = linkOf("Step 14"); act(() => link.focus()); fireEvent.pointerDown(link); await pass(100);
      const top = rowTop(layout, "Step 14"); await set(db, "applications/Late-11", app("Late 11", "saved", step("Step 11", "2026-12-28"))); await pass(600); expect(rowTop(layout, "Step 14")).not.toBe(top);
      fireEvent.pointerUp(link); fireEvent.click(link, { detail: 1 }); await pass(1); expect(window.location.hash).toBe("#/");
      await set(db, "applications/Late-12", app("Late 12", "saved", step("Step 12", "2026-12-28"))); await pass(150);
      await enterOn(link); expect(window.location.hash).toBe("#/applications/Late-14");
    });
  });
  describe("so one on a fact, on a line that opens, on a start line or on a stage,", () => {
    type Db = Awaited<ReturnType<typeof openAt>>;
    const noLines = { ...START }, go = vi.fn();
    beforeEach(() => {
      go.mockReset(); window.HTMLElement.prototype.scrollIntoView = vi.fn();
      START.newJobs = () => [{ id: "finds", text: "12 new jobs to look at", href: "#/new" }]; START.fill = () => [{ id: "fill", text: "Handed to Claude at 14:02.", buttons: [{ label: "Open it again", go }] }];
    });
    afterEach(() => { Object.assign(START, noLines); delete (window.HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; });
    const quiet = Array.from({ length: 14 }, (_, i) => app(`Quiet ${10 + i}`, "applied", { appliedAt: "2026-11-01" }));
    const seed = { apps: [call, ...late(8), app("Fernway", "offer", { appliedAt: "2026-12-01", recruiterContactId: "Noor-Haddad" }), ...quiet], contacts: [person("Noor Haddad")] };
    /** The job of the large task above all of them is closed in another window. */
    const moves = (db: Db) => set(db, "applications/Ada", app("Ada", "rejected"));
    const link = (name: string | RegExp) => screen.getByRole("link", { name }), button = (name: string | RegExp) => screen.getByRole("button", { name });
    const address = () => window.location.hash, isOpen = (name: RegExp) => () => button(name).getAttribute("aria-expanded"), rows = (list: string) => () => document.querySelectorAll(`[data-list=${list}]`).length;
    /** What is pressed, what there is to see of it, before and after, and what has to be opened first. */
    type What = [what: string, el: () => HTMLElement, look: () => unknown, before: unknown, after: unknown, first?: RegExp];
    const WHAT: What[] = [
      ["the link of a fact", () => link(/^Offer Fernway/), address, "#/", "#/applications/Fernway"],
      ["the button of a fact", () => button(/^People 1 to contact/), () => document.activeElement === screen.getByRole("heading", { name: "People to contact" }), false, true],
      ["the link of a start line", () => link("12 new jobs to look at"), address, "#/", "#/new"],
      ["the button of a start line", () => button("Open it again"), () => go.mock.calls.length, 0, 1],
      ["Show in a line of Easy to forget", () => button(/14 with no reply/), isOpen(/14 with no reply/), "false", "true"],
      ["Hide in one", () => button(/14 with no reply/), isOpen(/14 with no reply/), "true", "false", /^Show: 14 with no reply/],
      ["Show more in one", () => button("Show 4 more"), rows("noReply"), 10, 14, /^Show: 14 with no reply/],
      ["the link of a stage at the foot", () => link(/^Applied, 14 now/), address, "#/", "#/applications?status=applied"],
    ];
    const start = async (first?: RegExp, apps: Application[] = []) => {
      const layout = withPlaces(), db = await openAt(now, { ...seed, apps: [...seed.apps, ...apps] });
      if (first) await press(first);
      act(() => { (document.activeElement as HTMLElement).blur(); });
      await pass(1000);
      return { layout, db };
    };
    /** Moves it. At first it is seen where it was, and glides from there. The foot of the page moves as one. */
    const away = async (el: HTMLElement, db: Db) => {
      const place = () => (el.closest<HTMLElement>(".d-foot") ?? el.closest("li")!).offsetTop + (el.closest<HTMLElement>(".d-facts, .d-starts")?.offsetTop ?? 0), before = place();
      await moves(db); expect([el.isConnected, place() !== before]).toEqual([true, true]);
    };

    // One test for each moment: all three in one came close to the time limit on a slow computer.
    describe.each([1, 399, 400])("does nothing until 400 ms after it has moved, pressed after %i ms:", (ms) => {
      it.each(WHAT)("%s", async (_what, el, look, before, after, first) => {
        const { db } = await start(first); await away(el(), db); await pass(ms);
        pressOn(el()); await pass(1); expect(look()).toEqual(ms < 400 ? before : after);
      });
    });
    it.each(WHAT)("does nothing when it began before that, however long it takes: %s", async (_what, el, look, before, _after, first) => {
      const { db } = await start(first), pressed = el();
      fireEvent.pointerDown(pressed); await pass(100); await away(pressed, db); await pass(2000); fireEvent.pointerUp(pressed); fireEvent.click(pressed, { detail: 1 }); await pass(1);
      expect(look()).toEqual(before);
    });
    it.each(WHAT)("counts at once with a key, a screen reader or voice control, and where nothing has moved: %s", async (_what, el, look, before, after, first) => {
      for (const send of [enterOn, async (to: HTMLElement) => { fireEvent.click(to); await pass(1); }]) {
        const { db } = await start(first); await away(el(), db);
        const pressed = el(); await send(pressed); expect(look()).toEqual(after); cleanup(); go.mockReset();
      }
      await start(first); expect(look()).toEqual(before); pressOn(el()); await pass(1); expect(look()).toEqual(after);
    });
    it("stays with the browser with Ctrl, Cmd and Shift on a link, and on a button these change nothing", async () => {
      const { db } = await start(); await away(link(/^Offer Fernway/), db);
      for (const more of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
        for (const name of [/^Offer Fernway/, "12 new jobs to look at", /^Applied, 14 now/]) expect(isFree(link(name), "click", more)).toBe(true);
        fireEvent.pointerDown(button("Open it again")); fireEvent.pointerUp(button("Open it again")); fireEvent.click(button("Open it again"), { detail: 1, ...more });
      }
      expect([isFree(link(/^Offer Fernway/), "click", { altKey: true }), isFree(link(/^Offer Fernway/), "click"), go.mock.calls.length]).toEqual([false, false, 0]);
    });
    it("does nothing on the fact that slides under a finger which went down on Done of the second task of today", async () => {
      const { layout, db } = await start(undefined, [app("Ben", "saved", step("Write", "2026-12-25"))]), y = middleOf(layout, "Done: Write, Ben");
      const finger = layout.at(y)!.querySelector("button")!; expect(finger).toBe(button("Done: Write, Ben"));
      // The large one above it closes in another window, and then the fact stands where the second one stood.
      fireEvent.pointerDown(finger); await pass(100); await moves(db); await pass(700); const fact = link(/^Offer Fernway/); expect(layout.at(y)!.contains(fact)).toBe(true);
      fireEvent.pointerUp(fact); fireEvent.click(fact, { detail: 1 }); await pass(1); expect([address(), done()]).toEqual(["#/", []]);
      pressOn(fact); await pass(1); expect(address()).toBe("#/applications/Fernway");
    });
    it("nor in Safari, which cancels such a press and sends the click all the same, as one of a mouse", async () => {
      const { db } = await start(), fact = link(/^Offer Fernway/), send = (type: string, el: Element, pointerId: number) => fireEvent(el, Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, detail: type === "click" ? 1 : 0 }), { pointerId }));
      send("pointerdown", button("Done: Step 10, Late 10"), 5); await pass(100); await away(fact, db); await pass(500);
      send("pointercancel", fact, 5); await pass(36); send("click", fact, 1); await pass(1); expect(address()).toBe("#/");
      send("pointerdown", fact, 6); send("pointerup", fact, 6); send("click", fact, 1); await pass(1); expect(address()).toBe("#/applications/Fernway");
    });
  });
  it("and scrolling is no move", async () => {
    const layout = withPlaces(); await openAt(now, { apps });
    await press(`Done: ${four}`); layout.scrollTo(200); await press("Show: 1 in progress, nothing planned"); await pressAt(layout, middleOf(layout, "Done: Step 15, Late 15"));
    expect(done()).toEqual([`Undo: ${four}`, "Undo: Step 15, Late 15"]);
  });
});

describe("what stands above a finished row stays as it was until no Undo shows, so the press does not move that row", () => {
  const factsNow = () => Array.from(document.querySelectorAll(".d-facts li"), (li) => li.textContent);
  const OFFER = "Offer Fernway (Data Engineer). Nothing planned yet.";

  it.each([["Late", "2026-12-20"], ["Due next", "2026-12-28"], ["Due next", undefined]])("the facts, when the step of an offer is finished in %s, due %s", async (list, due) => {
    const db = await openAt(now, { apps: [sable, app("Fernway", "offer", { appliedAt: "2026-12-01", recruiterContactId: "Noor-Haddad", ...step("Reply to the offer", due) })], contacts: [person("Noor Haddad")] });
    if (!due) await press("Show: 1 with no date");
    const before = factsNow(); expect(before).toEqual(["People 1 to contact, Noor Haddad first."]);
    await press("Done: Reply to the offer, Fernway"); expect([factsNow(), rowsOf(list)]).toEqual([before, expect.arrayContaining([has("Done: Reply to the offer, FernwayUndo")])]);
    await act(() => db.doc("contacts/Noor-Haddad").set({ ...person("Noor Haddad", "2026-12-25") })); await pass(7000);
    expect(factsNow()).toEqual(before);
    await pass(1300); expect(factsNow()).toEqual([OFFER]);
  });
  it("the facts, also when the storage is slow, and for as long as rows keep their place after an Undo", async () => {
    const apps = [sable, app("Fernway", "offer", { appliedAt: "2026-12-01", ...step("Reply to the offer", "2026-12-28") }), app("Oakline", "offer", { appliedAt: "2026-12-01", ...step("Ask", "2026-12-28") })];
    await openAt(now, { apps, db: (real) => heldDb(real).db });
    await press("Done: Reply to the offer, Fernway"); expect(factsNow()).toEqual([]); cleanup();
    await openAt(now, { apps });
    await press("Done: Reply to the offer, Fernway"); await press("Done: Ask, Oakline"); await pass(500); await press("Undo: Ask, Oakline"); await pass(7000);
    expect(factsNow()).toEqual([]);
    await pass(1300); expect(factsNow()).toEqual([OFFER]);
  });
  it("the note, the stage and the place of a late step, when its job is applied to in Due next", async () => {
    await openAt(now, { apps: [sable, ...late(2), app("Oakline", "saved", { ...step("Ask Ada", "2026-12-20"), ...onDay("2026-12-28") })] });
    const before = rowsOf("Late"); expect(before[2]).toEqual(has("Saved", "Ask Ada", "Deadline Mon, Dec 28", "Oakline"));
    await press("Mark applied: Apply before the deadline, Oakline"); expect(rowsOf("Late")).toEqual(before);
    await pass(7900); expect(rowsOf("Late")).toEqual(before);
    await pass(400); expect(rowsOf("Late")).toEqual([has("Applied", "Ask Ada", "Oakline"), has("Saved", "Late 10"), has("Saved", "Late 11")]);
    expect(rowsOf("Late")[0]).not.toContain("Deadline");
  });
  it("the note of the large task, and which tasks of today are large", async () => {
    await openAt(now, { apps: [app("Oakline", "saved", { ...step("Ask Ada", "2026-12-20"), ...onDay("2026-12-28") })] });
    const lead = has("5 days late", "Ask Ada", "Deadline Mon, Dec 28", "Oakline");
    await press("Mark applied: Apply before the deadline, Oakline"); expect(rowsOf("Due today")[1]).toEqual(lead);
    await pass(8300); expect(rowsOf("Due today")[1]).not.toEqual(lead); cleanup();
    await openAt(now, { apps: [...["Ada", "Ben", "Cho"].map((n) => app(n, "saved", step("Email", "2026-12-25"))), app("Oakline", "saved", { ...step("Ask", "2026-12-25"), ...onDay("2026-12-28") })] });
    const before = rowsOf("Due today"); await press("Mark applied: Apply before the deadline, Oakline"); expect(rowsOf("Due today")).toEqual(before);
    await pass(8300); expect(rowsOf("Due today")[0]).toEqual(has("Ask", "Oakline"));
  });
  it("the order of a day, and the names in the lines that are open", async () => {
    const both = (company: string, own: ReturnType<typeof step>) => app(company, "saved", { ...own, ...onDay("2027-01-05") });
    await openAt(now, { apps: [sable, app("Ada", "saved", step("Email", "2026-12-28")), both("Oakline", step("Ask", "2026-12-28")), both("Tidewater", step("Decide")), app("Cho", "final", step("Someday"))] });
    await press("Show: 2 after that, from Tue, Jan 5"); await press("Show: 2 with no date");
    const order = () => rowsOf("Due next"), line = "2 with no dateFinal round (1), Saved (1)Hide";
    const before = order(); expect(before).toEqual([has("Email", "Ada"), has("Ask", "Oakline"), expect.anything(), has("Oakline"), has("Tidewater"), line, has("Final round", "Cho"), has("Saved", "Tidewater")]);
    await press("Mark applied: Apply before the deadline, Oakline"); await press("Mark applied: Apply before the deadline, Tidewater"); await press("Done: Someday, Cho");
    const after = order(); expect([after.slice(0, 3), after.slice(5)]).toEqual([[...before.slice(0, 2), "0 after thatOakline and TidewaterHide"], ["1 with no dateFinal round (0), Saved (1)Hide", "Final roundDone: Someday, ChoUndo", before[7]]]);
    await pass(8300); expect(order()).toEqual([has("Ask", "Oakline"), has("Email", "Ada"), "1 with no dateApplied (1)Hide", has("Applied", "Tidewater")]);
  });
  it("but not the words for a day, once midnight has passed", async () => {
    await openAt(at("2026-12-25T23:59"), { apps: [sable, ...late(2), app("Oakline", "saved", { ...step("Ask Ada", "2026-12-20"), ...onDay("2026-12-26") })] });
    await pass(55_000); await press("Mark applied: Apply before the deadline, Oakline");
    expect(rowsOf("Late").at(-1)).toEqual(has("Ask Ada", "Deadline tomorrow", "Oakline", "5 days late"));
    await pass(6000); expect(rowsOf("Late").find((text) => text?.includes("Oakline"))).toEqual(has("Ask Ada", "Deadline today", "Oakline", "6 days late"));
  });
});
