import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FORGET, START } from "../../src/features/dashboard/added";
import { Interviews } from "../../src/features/dashboard/Interviews";
import type { RowData } from "../../src/features/dashboard/rows";
import type { Hold } from "../../src/features/dashboard/useHold";
import { media, openAt, pass, press, region, rowsOf } from "../app/openAt";
import { app, at, now, onDay, person, round, step, TZ } from "../domain/made";
import { deafDb } from "../store/deafDb";
import { failingDb, heldDb } from "../store/gatedDb";

afterEach(() => { media(); vi.useRealTimers(); });

const seed = {
  apps: [app("Noru Bank", "final", { appliedAt: "2026-12-20", recruiterContactId: "Noor-Haddad" }), app("Clover Legal", "applied", { appliedAt: "2026-12-01", ...step("Wait for a reply", "2026-12-17", true) }), app("Fernway")],
  interviews: [round("Noru Bank", "2026-12-28T16:00", {}, "Asia/Seoul")], contacts: [person("Noor Haddad", "2026-11-22", { companyId: "Noru-Bank" })],
};
it.each([[[]], [["(max-width: 571px)"]], [["(min-width: 1360px)"]]])("shows both clocks, the night and the prep, with %j", async (queries) => {
  media(...queries); await openAt(now, seed);
  for (const part of ["Mon, Dec 28", "02:00", "Noru Bank", "ystem design", "16:00", "in Seoul", "No prep list", "Late Sunday night"]) expect(region("Interviews").textContent).toContain(part);
  expect([within(region("Interviews")).getByText("Next 7 days"), within(region("Interviews")).getByRole("link").getAttribute("href")]).toEqual([expect.anything(), "#/interviews/Noru-Bank-2026-12-28T16-00"]);
});
it.each([["Mon", "2026-12-28", []], ["today", "2026-12-25", []], ["Mon, side column", "2026-12-28", ["(min-width: 1360px)"]]])("says it on both rows when two are at the same time: %s", async (_n, day, queries) => {
  const prep = (...done: boolean[]) => ({ prepChecklist: done.map((d, i) => ({ id: `${i}`, text: "x", done: d })) });
  media(...queries); await openAt(now, { apps: seed.apps, interviews: [round("Noru Bank", `${day}T16:00`, prep(false)), round("Fernway", `${day}T16:00`, prep(true, false))] });
  const own = region(day === "2026-12-25" ? "Due today" : "Interviews");
  expect(["Same time as Fernway", "Same time as Noru Bank", "No prep yet", "Prep 1 of 2"].map((text) => within(own).getByText(text).tagName)).toEqual(["SPAN", "SPAN", "B", "SPAN"]);
  expect(screen.getByRole("button", { name: /Same time Fernway and Noru Bank are both at 16:00/ })).toBeTruthy();
});
it("says how many more interviews there are, and opens them", async () => {
  await openAt(now, { apps: seed.apps, interviews: [1, 2, 3, 4, 5, 6, 7].map((d) => round("Noru Bank", `${now.plus({ days: d }).toISODate()}T10:00`)) });
  expect(screen.getByRole("link", { name: "1 more after Thu, Dec 31" }).getAttribute("href")).toBe("#/interviews");
  expect(region("Interviews").firstElementChild?.textContent).toBe("Interviews6Next 7 days");
});
it("notes a contact with one click", async () => {
  const db = await openAt(now, seed);
  expect(rowsOf("People to contact")).toEqual([expect.stringMatching(/Noor Haddad.*Noru Bank.*Recruiter.*33 days ago/)]);
  const last = async () => (await db.doc("contacts/Noor-Haddad").get()).data()?.lastContactedAt;
  expect([screen.getByRole("link", { name: "Noor Haddad" }).getAttribute("href"), region("People to contact").textContent]).toEqual(["#/contacts/Noor-Haddad", expect.stringMatching(/^People to contact1Noor/)]);
  await press("Contacted: Noor Haddad, Noru Bank"); expect(await last()).toBe("2026-12-25");
  await pass(500); await press("Undo: Noor Haddad, Noru Bank"); expect(await last()).toBe("2026-11-22");
});
it("writes no date when the person has a later one than the page showed, and says so", async () => {
  const shown = seed.contacts[0], db = await openAt(now, { ...seed, contacts: [{ ...shown, lastContactedAt: "2026-12-24" }], db: (real) => {
    const page = deafDb(real, ["contacts"]); page.copy("contacts", shown); return page.db;
  } });
  expect(rowsOf("People to contact")).toEqual([expect.stringContaining("33 days ago")]);
  await press("Contacted: Noor Haddad, Noru Bank");
  expect([(await db.doc("contacts/Noor-Haddad").get()).data()?.lastContactedAt, screen.getAllByText(/changed somewhere else in the meantime/).length]).toEqual(["2026-12-24", 1]);
});
it("keeps the people without their buttons when the storage fails", async () => {
  let ending!: ReturnType<typeof failingDb>;
  await openAt(now, { ...seed, db: (real) => (ending = failingDb(real)).db });
  const own = () => [within(region("People to contact")).getAllByRole("link").map((link) => link.textContent), within(region("People to contact")).queryAllByRole("button").length];
  expect(own()).toEqual([["Noor Haddad"], 1]);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); act(() => { ending.fail(); }); await pass(0); warn.mockRestore();
  expect([own(), rowsOf("People to contact")]).toEqual([[["Noor Haddad"], 0], [expect.stringMatching(/Recruiter.*33 days ago$/)]]);
});
it("follows ten and more for thirteen people", async () => {
  const contacts = Array.from({ length: 13 }, (_, i) => person(`Person ${10 + i}`));
  await openAt(now, { apps: contacts.map((c, i) => app(`Co ${10 + i}`, "applied", { recruiterContactId: c.id })), contacts });
  await press("Show 3 more"); expect(rowsOf("People to contact")).toHaveLength(13);
});
it("shows a thirteenth person only once no Undo shows, also when the window crosses 1360 px", async () => {
  const waits = Array.from({ length: 13 }, (_, i) => app(`Co ${10 + i}`, "applied", { recruiterContactId: `Person-${10 + i}` })), all = waits.map((_, i) => person(`Person ${10 + i}`));
  const db = await openAt(now, { apps: waits, contacts: all.slice(0, 12) });
  await press("Contacted: Person 12"); await act(() => db.doc("contacts/Person-22").set({ ...all[12] })); await pass(0);
  const shown = () => [rowsOf("People to contact").length, rowsOf("People to contact")[2], rowsOf("People to contact").at(-1)], kept = [12, "Contacted Person 12Undo", expect.stringContaining("Person 21")];
  expect(shown()).toEqual(kept);
  act(() => media("(min-width: 1360px)")); expect(shown()).toEqual(kept);
  await pass(8300); expect(shown()).toEqual([12, expect.stringContaining("Person 13"), expect.stringContaining("Person 22")]);
});
it("opens each line in place, with Done only for what the person waits for, and keeps the line until its Undo is gone", async () => {
  await openAt(now, seed);
  expect(rowsOf("Easy to forget")).toEqual(["1 not applied yet, nothing plannedFernwayShow", "1 waiting past your dateClover LegalShow"]);
  await press("Show: 1 not applied yet, nothing planned"); await press("Show: 1 waiting past your date");
  expect(within(region("Easy to forget")).getByRole("link", { name: "Fernway" }).closest("li")?.querySelector("button")).toBeNull();
  await press("Done: Wait for a reply, Clover Legal");
  const undo = () => screen.getByRole("button", { name: "Undo: Wait for a reply, Clover Legal" });
  undo().focus(); act(() => media("(min-width: 1360px)")); act(() => media());
  expect([rowsOf("Easy to forget").at(-1), document.activeElement]).toEqual([expect.stringContaining("Done: Wait for a reply, Clover LegalUndo"), undo()]);
  undo().blur(); await pass(10_300);
  expect(rowsOf("Easy to forget")).toHaveLength(2);
});
it("opens the application, or the interview when the row has one, and the offer line opens the application", async () => {
  await openAt(now, { apps: [app("Fernway"), app("Ada", "offer", { appliedAt: "2026-12-01" })], interviews: [round("Fernway", "2026-12-20T16:00")] });
  await press("Show: 1 not applied yet, nothing planned"); await press("Show: 1 past interview with no result");
  expect(within(region("Easy to forget")).getAllByRole("link", { name: "Fernway" }).map((a) => a.getAttribute("href"))).toEqual(["#/applications/Fernway", "#/interviews/Fernway-2026-12-20T16-00"]);
  expect(screen.getByText(/Nothing planned yet\./).closest("a")?.getAttribute("href")).toBe("#/applications/Ada");
});
const noLines = { ...FORGET }, noStart = { ...START };
afterEach(() => { Object.assign(FORGET, noLines); Object.assign(START, noStart); });
it("puts lines of later parts first, in a fixed order, with rows that open and can be finished, or as a sentence", async () => {
  let sent = false;
  const back = vi.fn(async () => { sent = false; }), row = (part: string, more: Partial<RowData>): RowData => ({ key: `${part}:1`, look: "quiet", task: "Fernway", href: "#/companies/Fernway", company: "", role: "", ...more });
  FORGET.thankYou = () => sent ? [] : [{ id: "thankYou", text: (n) => `${n} interview without a thank-you`, rows: [row("thankYou", { task: "Ada Moss", company: "Noru Bank", act: { label: "Sent", said: "Thanked Ada Moss", about: "Ada Moss, Noru Bank", write: () => { sent = true; return { done: Promise.resolve(), undo: back }; } } })] }];
  FORGET.messages = () => [{ id: "messages", text: () => "Your messages could not be loaded. Reload the page.", rows: [] }];
  FORGET.limits = () => [{ id: "limits", text: (n) => `${n} company at its limit`, rows: [row("limits", { warn: ["3 of 3 this half year", "1 of 1 this month"], note: "Closes Mon, Dec 28" })] }];
  await openAt(now, seed);
  expect(rowsOf("Easy to forget").slice(0, 4)).toEqual(["1 company at its limitFernwayShow", "Your messages could not be loaded. Reload the page.", "1 interview without a thank-youNoru BankShow", "1 not applied yet, nothing plannedFernwayShow"]);
  await press("Show: 1 company at its limit"); await press("Show: 1 interview without a thank-you");
  expect([rowsOf("Easy to forget")[1], rowsOf("Easy to forget")[4]]).toEqual([expect.stringMatching(/Fernway.*3 of 3 this half year.*1 of 1 this month.*Closes Mon, Dec 28/), expect.stringMatching(/Ada Moss.*Noru Bank.*Sent$/)]);
  await press("Sent: Ada Moss, Noru Bank"); await pass(500);
  expect(rowsOf("Easy to forget")[4]).toBe("Thanked Ada MossUndo");
  await press("Undo: Ada Moss, Noru Bank");
  expect([back.mock.calls.length, rowsOf("Easy to forget")[4]]).toEqual([1, expect.stringMatching(/Sent$/)]);
});
it("keeps the lines of two parts apart that use the same id", async () => {
  const warned = vi.spyOn(console, "error").mockImplementation(() => {});
  const line = (part: string, task: string) => {
    let isDone = false; // what the part itself has stored
    const act = { label: "Done", said: `Done: ${task}`, about: task, write: () => { isDone = true; return { done: Promise.resolve(), undo: async () => { isDone = false; } }; } };
    return () => [{ id: "a", text: (n: number) => `${n} of ${part}`, rows: isDone ? [] : [{ key: `${part}:1`, task, href: "#/", company: "", role: "", act }] }];
  };
  FORGET.limits = line("limits", "First"); FORGET.messages = line("messages", "Second");
  START.fill = () => [{ id: "a", text: "A form is open." }]; START.mail = () => [{ id: "a", text: "An answer has come." }];
  await openAt(now, { apps: [app("Fernway", "saved", step("Call", "2026-12-28"))] });
  const lines = () => rowsOf("Easy to forget");
  expect(Array.from(document.querySelectorAll(".d-starts li"), (li) => li.textContent)).toEqual(["A form is open.", "An answer has come."]);
  await press("Show: 1 of messages"); expect(lines()).toEqual(["1 of limitsFirstShow", "1 of messagesSecondHide", "SecondDone"]);
  await press("Show: 1 of limits"); await press("Done: Second");
  expect(lines()).toEqual(["1 of limitsFirstHide", "FirstDone", "0 of messagesSecondHide", "Done: SecondUndo"]);
  await press("Done: First"); await pass(500); await press("Undo: Second");
  expect(lines()).toEqual(["0 of limitsFirstHide", "Done: FirstUndo", "1 of messagesSecondHide", "SecondDone"]);
  await press("Undo: First"); expect(lines()).toEqual(["1 of limitsFirstHide", "FirstDone", "1 of messagesSecondHide", "SecondDone"]);
  await press("Hide: 1 of messages"); expect(lines()).toEqual(["1 of limitsFirstHide", "FirstDone", "1 of messagesSecondShow"]);
  expect(warned).not.toHaveBeenCalled(); warned.mockRestore();
});
it("stands beside the list on a wide window, without the line about people, and jumps without changing the address", async () => {
  await openAt(now, { ...seed, apps: [...seed.apps, app("Ada", "saved", step("Call", "2026-12-20")), app("Ben", "saved", step("Call", "2026-12-20"))] });
  const order = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).slice(0, 5);
  const people = () => screen.queryByRole("button", { name: /1 to contact, Noor Haddad first\./ });
  fireEvent.click(people() as HTMLElement);
  expect([order(), document.activeElement?.textContent, window.location.hash]).toEqual([["Late", "Interviews", "Due next", "People to contact", "Easy to forget"], "People to contact", "#/"]);
  act(() => media("(min-width: 1360px)"));
  expect([order(), people()]).toEqual([["Late", "Due next", "Interviews", "People to contact", "Easy to forget"], null]);
});

describe("beside the plan of the three lists", () => {
  const active = () => document.activeElement;
  const headOf = (name: string) => region(name).firstElementChild?.textContent;
  const rowEl = (key: string) => document.querySelector(`[data-row="${key}"]`) as HTMLElement;
  /** The words of each entry, with what the line breaks and the parts of a row keep apart. */
  const lines = (name: string) => Array.from(region(name).querySelectorAll("li"), (li) => Array.from(li.children, (part) => part.textContent).join(" | ") || li.textContent);
  /** A job in progress that waits, with a day that has passed. */
  const waits = (company: string, day = "2026-12-17") => app(company, "final", { appliedAt: "2026-12-01", ...step("Wait for a reply", day, true) });

  it("keeps the short form of an interview to two lines: each day once, both clocks, and the role as a tip", async () => {
    media("(min-width: 1360px)");
    await openAt(now, { apps: seed.apps, interviews: [...seed.interviews, round("Fernway", "2026-12-28T10:00"), round("Clover Legal", "2026-12-29T09:00", {}, "Asia/Seoul")] });
    expect(lines("Interviews")).toEqual(["Mon, Dec 28", "02:00 | Noru Bank | No prep list | 16:00 | in Seoul, System designLate Sunday night", "10:00 | Fernway | No prep list | System design", "19:00 | Clover Legal | No prep list | 09:00 | Tue in Seoul, System design"]);
    expect([headOf("Interviews"), within(region("Interviews")).getByRole("link", { name: "Noru Bank" }).title, region("Interviews").closest("aside")?.getAttribute("aria-label")]).toEqual(["Interviews3Next 7 days", "Noru Bank, Data Engineer", "Interviews and people"]);
  });
  it("names the day of a round at its place where that is another one, also in the wider form", async () => {
    await openAt(now, { apps: seed.apps, interviews: [round("Noru Bank", "2026-12-29T09:00", {}, "Asia/Seoul"), round("Clover Legal", "2026-12-29T14:00", {}, "Asia/Seoul")] });
    expect(Array.from(region("Interviews").querySelectorAll(".d-time"), (time) => Array.from(time.children, (part) => part.textContent))).toEqual([["19:00", "Tue 09:00 in Seoul"], ["00:00", "14:00 in Seoul"]]);
  });
  it("gives a person's row, and the words about a missing prep, the classes of their look", async () => {
    await openAt(now, { ...seed, interviews: [{ ...round("Noru Bank", "2026-12-28T16:00"), prepChecklist: [{ id: "a", text: "Read", done: false }] }] });
    expect(region("People to contact").querySelector("[data-row]")?.className).toBe("d-row d-person d-no-key");
    expect(within(region("Interviews")).getByText("No prep yet").className).toBe("d-prep d-none");
  });
  it("says Now in both forms, and names the other clock where the day is the same", async () => {
    await openAt(now, { apps: seed.apps, interviews: [round("Fernway", "2026-12-25T05:30", {}, "America/Los_Angeles")] });
    expect(lines("Interviews")).toEqual(["Fri, Dec 25 | System design | Fernway Data Engineer | Now05:30 in Los Angeles | No prep list"]);
    act(() => media("(max-width: 571px)"));
    expect(lines("Interviews")).toEqual(["Fri, Dec 25", "Now | Fernway | No prep list | 05:30 | in Los Angeles, System design"]);
  });
  it("uses the short form in the side column and up to 571 px, and normal rows between them", async () => {
    await openAt(now, seed);
    const isShort = () => region("Interviews").querySelector(".d-iv") !== null;
    const seen = [[], ["(max-width: 720px)"], ["(max-width: 720px)", "(max-width: 571px)"], ["(min-width: 1360px)"]].map((queries) => { act(() => media(...queries)); return [isShort(), !!region("Interviews").closest("aside")]; });
    expect(seen).toEqual([[false, false], [false, false], [true, false], [true, true]]);
  });
  it("says the sentence it is given where there is no interview", () => {
    render(<Interviews all={[]} byNow={(one) => one} compact={false} empty="Your interviews could not be read." hold={{} as Hold<RowData>} />);
    expect([headOf("Interviews"), rowsOf("Interviews")]).toEqual(["Interviews", ["Your interviews could not be read."]]);
  });
  it("says so when nothing is planned and nobody waits, and leaves Easy to forget out", async () => {
    await openAt(now, { apps: [app("Fernway", "saved", step("Call", "2026-12-25"))] });
    expect([headOf("Interviews"), rowsOf("Interviews"), headOf("People to contact"), rowsOf("People to contact"), screen.queryByRole("region", { name: "Easy to forget" })])
      .toEqual(["Interviews", ["No interviews planned."], "People to contact", ["No one to contact."], null]);
  });
  it("puts those who were never contacted first, says the days in both places, and takes what is missing", async () => {
    const contacts = [person("Noor Haddad", "2026-12-24", { followUpEveryDays: 0, companyId: "Fernway" }), person("Ada Moss", undefined, { companyId: "gone", relationshipId: "" }), person("Ben Cole", "2026-11-22", { relationshipId: "old-friend" }), { ...person("Nobody"), name: "" }];
    await openAt(now, { apps: contacts.map((c, i) => app(["Fernway", "Oakline", "Tidewater", "Sample Bank"][i], "applied", { recruiterContactId: c.id })), contacts });
    const parts = Array.from(region("People to contact").querySelectorAll("[data-row]"), (li) => [".d-task", ".d-org", ".d-ago", ".d-when"].map((part) => li.querySelector(part)?.textContent));
    expect(parts).toEqual([["Ada Moss", "? never contacted", "never contacted", "Never"], ["?", "Recruiter, never contacted", ", never contacted", "Never"], ["Ben Cole", "old-friend, 33 days ago", ", 33 days ago", "33 days ago"], ["Noor Haddad", "Fernway Recruiter, yesterday", ", yesterday", "Yesterday"]]);
    expect(headOf("People to contact")).toBe("People to contact4By last contact");
    await press("Contacted: ?"); expect([headOf("People to contact"), rowsOf("People to contact")[1]]).toEqual(["People to contact3By last contact", "Contacted ?Undo"]);
  });
  it("counts a person no more at once, and keeps the fact about people until no Undo shows", async () => {
    await openAt(now, { ...seed, apps: [...seed.apps, app("Oakline", "applied", { recruiterContactId: "Ada-Moss" })], contacts: [...seed.contacts, person("Ada Moss")] });
    const fact = () => screen.queryByRole("button", { name: /^People/ })?.textContent;
    await press("Contacted: Ada Moss");
    expect([headOf("People to contact"), rowsOf("People to contact")[0], fact()]).toEqual(["People to contact1", "Contacted Ada MossUndo", "People 2 to contact, Ada Moss first."]);
    await press("Contacted: Noor Haddad, Noru Bank"); expect(headOf("People to contact")).toBe("People to contact");
    await pass(8300); expect([rowsOf("People to contact"), fact()]).toEqual([["No one to contact."], undefined]); cleanup();
    await openAt(now, { ...seed, db: (real) => heldDb(real).db });
    await press("Contacted: Noor Haddad, Noru Bank"); expect([headOf("People to contact"), rowsOf("People to contact")]).toEqual(["People to contact", ["Contacted Noor HaddadUndo"]]);
  });
  it("shows a viewer nothing about people, at any width", async () => {
    await openAt(now, { ...seed, canEdit: false });
    const seen = () => [screen.queryByRole("region", { name: "People to contact" }), /contact|people|Noor/i.test(document.querySelector(".d-page")?.outerHTML ?? "contact")];
    expect(seen()).toEqual([null, false]);
    act(() => media("(min-width: 1360px)")); expect([seen(), region("Easy to forget").closest("aside")?.getAttribute("aria-label")]).toEqual([[null, false], "Interviews"]);
  });
  it("names what the person waits for in its row, a long one cut at a word", async () => {
    const text = "Wait until the recruiter has asked the team lead about the start date in spring";
    await openAt(now, { apps: [waits("Clover Legal"), { ...waits("Oakline", "2026-12-24"), nextAction: text }] });
    await press("Show: 2 waiting past your date");
    expect(rowsOf("Easy to forget").slice(1)).toEqual(["Final roundClover LegalWait for a replyData Engineer8 days pastDone", "Final roundOaklineWait until the recruiter has asked the team lead about…Data Engineer1 day pastDone"]);
    expect(rowEl("Oakline:waits").querySelector("button")?.getAttribute("aria-label")).toBe("Done: Wait until the recruiter has asked the team lead about…, Oakline");
  });
  it("lets Done move nothing above its own row until no Undo shows", async () => {
    await openAt(now, { apps: [app("Ada", "final", { appliedAt: "2026-12-01" }), waits("Clover Legal")] });
    await press("Show: 1 in progress, nothing planned"); await press("Show: 1 waiting past your date");
    const before = rowsOf("Easy to forget"); expect(before).toHaveLength(4);
    await press("Done: Wait for a reply, Clover Legal");
    expect(rowsOf("Easy to forget")).toEqual([...before.slice(0, 2), "0 waiting past your dateClover LegalHide", "Final roundDone: Wait for a reply, Clover LegalUndo"]);
    await pass(8300);
    expect(rowsOf("Easy to forget").map((text) => text?.slice(0, 32))).toEqual(["2 in progress, nothing plannedAd", "Final roundAdaData EngineerAppli", "Final roundClover LegalData Engi"]);
  });
  it("shows a line that Done calls for only once no Undo shows, and counts at once while the storage is slow", async () => {
    await openAt(now, { apps: [waits("Clover Legal"), waits("Oakline")], db: (real) => heldDb(real).db });
    await press("Show: 2 waiting past your date"); await press("Done: Wait for a reply, Oakline");
    expect(rowsOf("Easy to forget")).toEqual(["1 waiting past your dateClover Legal and OaklineHide", expect.stringMatching(/Clover Legal.*Done$/), "Final roundDone: Wait for a reply, OaklineUndo"]); cleanup();
    await openAt(now, { apps: [waits("Clover Legal")] });
    await press("Show: 1 waiting past your date"); await press("Done: Wait for a reply, Clover Legal"); await pass(7900);
    expect(rowsOf("Easy to forget")).toEqual(["0 waiting past your dateClover LegalHide", "Final roundDone: Wait for a reply, Clover LegalUndo"]);
    await pass(400); expect(rowsOf("Easy to forget")).toEqual(["1 in progress, nothing plannedClover LegalShow"]);
  });
  it("keeps a finished row and its line, also with its last row, until eight seconds after a press in another list", async () => {
    await openAt(now, { apps: [waits("Clover Legal"), waits("Oakline"), app("Ada", "saved", step("Call", "2026-12-25"))] });
    await press("Show: 2 waiting past your date"); await press("Done: Wait for a reply, Clover Legal"); await pass(5000); await press("Done: Call, Ada"); await pass(7900);
    expect([rowsOf("Due today")[0], rowsOf("Easy to forget")]).toEqual(["Done: Call, AdaUndo", ["1 waiting past your dateClover Legal and OaklineHide", "Final roundDone: Wait for a reply, Clover LegalUndo", expect.stringMatching(/Oakline.*Done$/)]]);
    await pass(100); expect(rowsOf("Easy to forget")).toEqual(["1 not applied yet, nothing plannedAdaShow", "1 in progress, nothing plannedClover LegalShow", "1 waiting past your dateOaklineHide", expect.stringMatching(/Oakline.*Done$/)]); cleanup();
    await openAt(now, { apps: [waits("Clover Legal"), app("Ada", "saved", step("Call", "2026-12-25"))] });
    await press("Show: 1 waiting past your date"); await press("Done: Wait for a reply, Clover Legal"); await pass(5000); await press("Done: Call, Ada"); await pass(7900);
    expect([rowsOf("Due today")[0], rowsOf("Easy to forget")]).toEqual(["Done: Call, AdaUndo", ["0 waiting past your dateClover LegalHide", "Final roundDone: Wait for a reply, Clover LegalUndo"]]);
    await pass(100); expect(rowsOf("Easy to forget")).toEqual(["1 not applied yet, nothing plannedAdaShow", "1 in progress, nothing plannedClover LegalShow"]);
  });
  it("shows what waits as another window has it by now, and keeps its line also without a row, while rows keep their place", async () => {
    const db = await openAt(now, { apps: [waits("Clover Legal"), waits("Oakline")] }), oakline = { ...waits("Oakline"), nextAction: "Wait for the offer" };
    await press("Show: 2 waiting past your date"); await press("Done: Wait for a reply, Clover Legal"); await pass(500);
    await act(() => db.doc("applications/Oakline").set(oakline)); await pass(0); expect(rowsOf("Easy to forget")[2]).toMatch(/Oakline.*Wait for the offer.*Done$/);
    await press("Undo: Wait for a reply, Clover Legal"); await act(async () => { for (const id of ["Oakline", "Clover-Legal"]) await db.doc(`applications/${id}`).delete(); await db.doc("applications/Ada").set({ ...app("Ada", "saved", step("Call", "2026-12-25")) }); }); await pass(7900);
    expect(rowsOf("Easy to forget")).toEqual(["0 waiting past your date"]);
    await pass(100); expect(screen.queryByRole("region", { name: "Easy to forget" })).toBeNull();
  });
  it("gives a second press its Undo too, on the only row of a line and after a first press in another list", async () => {
    const db = await openAt(now, { apps: [waits("Clover Legal"), app("Ada", "saved", step("First", "2026-12-20")), app("Ben", "saved", step("Second", "2026-12-21"))] });
    const stored = () => Promise.all(["Ben", "Clover-Legal"].map(async (id) => (await db.doc(`applications/${id}`).get()).data()?.nextAction));
    const before = await stored(); expect(before).toEqual(["Second", "Wait for a reply"]);
    await press("Show: 1 waiting past your date"); const open = rowsOf("Easy to forget");
    await press("Done: Second, Ben"); await pass(1000); await press("Done: Wait for a reply, Clover Legal");
    expect([rowsOf("Late"), rowsOf("Easy to forget")]).toEqual([["SavedDone: Second, BenUndo"], ["0 waiting past your dateClover LegalHide", "Final roundDone: Wait for a reply, Clover LegalUndo"]]);
    expect(await stored()).toEqual([undefined, undefined]);
    await pass(500); await press("Undo: Wait for a reply, Clover Legal"); await press("Undo: Second, Ben");
    expect([rowsOf("Easy to forget"), await stored()]).toEqual([open, before]);
  });
  it("keeps the stage and the order from before the press while an Undo shows, as the other lists do", async () => {
    const late = step("Wait for Noor", "2026-12-17", true);
    await openAt(now, { apps: [app("Ada", "saved", late), app("Oakline", "saved", { ...late, ...onDay("2026-12-25") })] });
    await press("Show: 2 waiting past your date"); const before = rowsOf("Easy to forget"); expect(before.slice(1)).toEqual([expect.stringMatching(/^SavedAda/), expect.stringMatching(/^SavedOakline/)]);
    await press("Mark applied: Apply before the deadline, Oakline"); expect(rowsOf("Easy to forget")).toEqual(before);
    await pass(8300); expect(rowsOf("Easy to forget").slice(1)).toEqual([expect.stringMatching(/^AppliedOakline/), expect.stringMatching(/^SavedAda/)]);
  });
  it("puts a line that is new at the end while one of its list can be undone, also one that midnight brings", async () => {
    await openAt(at("2026-12-25T23:59"), { apps: [waits("Clover Legal"), app("Ada", "final", { appliedAt: "2026-12-01" })], interviews: [round("Ada", "2026-12-25T23:00")] });
    FORGET.limits = () => [];
    await press("Show: 1 waiting past your date"); await pass(55_000); await press("Done: Wait for a reply, Clover Legal");
    FORGET.limits = () => [{ id: "limits", text: () => "One company is at its limit.", rows: [] }];
    await pass(6000);
    expect(rowsOf("Easy to forget")).toEqual(["0 waiting past your dateClover LegalHide", "Final roundDone: Wait for a reply, Clover LegalUndo", "One company is at its limit.", "1 in progress, nothing plannedAdaShow", "1 past interview with no resultAdaShow"]);
    await pass(2300);
    expect(rowsOf("Easy to forget")).toEqual(["One company is at its limit.", "2 in progress, nothing plannedAda and Clover LegalShow", "1 past interview with no resultAdaShow"]);
  });
  it("puts a new line in its place at once when the press was in another list", async () => {
    let atLimit = false;
    FORGET.limits = () => atLimit ? [{ id: "limits", text: () => "One company is at its limit.", rows: [] }] : [];
    await openAt(now, { apps: [app("Fernway"), app("Ada", "saved", step("Call", "2026-12-25"))] });
    atLimit = true; await press("Done: Call, Ada");
    expect(rowsOf("Easy to forget")).toEqual(["One company is at its limit.", "1 not applied yet, nothing plannedFernwayShow"]);
  });
  it("keeps every line in its place when the press was in another list", async () => {
    await openAt(now, { apps: [app("Fernway"), waits("Clover Legal"), app("Sample Bank", "applied", { appliedAt: "2026-10-01" }), app("Tidewater", "applied", { appliedDayUnknown: true }), app("Ada", "saved", step("Call", "2026-12-25"))] });
    const before = rowsOf("Easy to forget"); expect(before.map((text) => text?.slice(2, 20))).toEqual(["not applied yet, n", "waiting past your ", "with no reply for ", "applied, day not k"]);
    await press("Done: Call, Ada"); expect(rowsOf("Easy to forget")).toEqual(before);
    await pass(8300); expect(rowsOf("Easy to forget")).toEqual(["2 not applied yet, nothing plannedAda and FernwayShow", ...before.slice(1)]);
  });
  it("keeps the order of the lines only from the last click in them, not from one long ago", async () => {
    let limit = "", said = 0;
    FORGET.limits = () => limit ? [{ id: "limits", text: () => limit, rows: [] }] : [];
    await openAt(now, { apps: [waits("Clover Legal"), app("Ada", "saved", step("Call", "2026-12-25"))] });
    await press("Show: 1 waiting past your date"); await press("Done: Wait for a reply, Clover Legal"); await pass(8300);
    limit = "One company is at its limit."; said = rowsOf("Easy to forget").length; await press("Done: Call, Ada");
    expect([said, rowsOf("Easy to forget")]).toEqual([1, ["One company is at its limit.", "1 in progress, nothing plannedClover LegalShow"]]);
  });
  it("moves the focus along when the window crosses 1360 px: to the same row, line or heading, else to the heading of its list", async () => {
    const days = [1, 2, 3, 4, 5, 6, 7].map((d) => round("Noru Bank", `${now.plus({ days: d }).toISODate()}T10:00`));
    await openAt(now, { ...seed, interviews: days });
    const moved = (el: HTMLElement) => { el.focus(); act(() => media("(min-width: 1360px)")); const there = active(); act(() => media()); return [there?.isConnected === false, active()?.getAttribute("aria-label") ?? active()?.textContent, active()?.tagName]; };
    expect(moved(screen.getByRole("link", { name: "Noor Haddad" }))).toEqual([true, "Noor Haddad", "A"]);
    expect(moved(screen.getByRole("button", { name: "Show: 1 not applied yet, nothing planned" }))).toEqual([true, "Show: 1 not applied yet, nothing planned", "BUTTON"]);
    expect(moved(rowEl(`${days[0].id}:interview`).querySelector("a") as HTMLElement).slice(1)).toEqual(["System design", "A"]);
    expect(moved(screen.getByRole("link", { name: "1 more after Thu, Dec 31" })).slice(1)).toEqual(["Interviews", "H2"]);
    fireEvent.click(screen.getByRole("button", { name: /^People 1 to contact/ }));
    expect(moved(active() as HTMLElement).slice(1)).toEqual(["People to contact", "H2"]);
  });
  describe("the focus on a fact", () => {
    const factsNow = () => Array.from(document.querySelectorAll<HTMLElement>(".d-fact"));
    const fact = (label: string) => factsNow().find((el) => el.textContent?.startsWith(label));
    const labels = () => factsNow().map((el) => el.querySelector(".d-label")?.textContent);
    const setAt = async (db: Awaited<ReturnType<typeof openAt>>, path: string, body: object) => { await act(() => db.doc(path).set({ ...body })); await pass(0); };

    it("stays beside it when the fact goes in one column: on the next one, else on the one before, else on the page", async () => {
      const apps = [...seed.apps, app("Oakline", "offer", { appliedAt: "2026-12-01" })], met = { ...seed.contacts[0], lastContactedAt: "2026-12-25" };
      const db = await openAt(now, { ...seed, apps, interviews: [...seed.interviews, { ...round("Fernway", "2026-12-28T02:00"), id: "clash" }] });
      expect(labels()).toEqual(["Offer", "Interview", "Same time", "People"]);
      fact("Same time")?.focus(); await act(() => db.doc("interviews/clash").delete()); await pass(0);
      expect([labels(), active()]).toEqual([["Offer", "Interview", "People"], fact("People")]);
      await setAt(db, "contacts/Noor-Haddad", met); expect([labels(), active()]).toEqual([["Offer", "Interview"], fact("Interview")]); cleanup();
      const other = await openAt(now, { apps: seed.apps, contacts: seed.contacts });
      expect(labels()).toEqual(["People"]); fact("People")?.focus(); await setAt(other, "contacts/Noor-Haddad", met);
      expect([labels(), active()?.id]).toEqual([[], "main"]);
    });
    it("goes from the people to the heading of their list when that moves beside the facts", async () => {
      await openAt(now, seed);
      fact("People")?.focus(); act(() => media("(min-width: 1360px)"));
      expect([labels(), active()]).toEqual([["Interview"], screen.getByRole("heading", { name: "People to contact" })]);
    });

    const near = (...days: number[]) => days.map((day) => round("Ada", `2026-12-${day}T09:00`)), clash = [round("Ada", "2027-01-01T10:00"), round("Ben", "2027-01-01T10:00")], jobs = [app("Ada", "final"), app("Ben", "final")];
    it("stays beside a clash that is solved on the wide window too, and does not go to the list of interviews that stands there", async () => {
      media("(min-width: 1360px)");
      const at10 = (company: string) => round(company, "2026-12-28T10:00"), ben = at10("Ben"), db = await openAt(now, { apps: jobs, interviews: [at10("Ada"), ben] });
      const button = fact("Same time"); button?.focus();
      expect([labels(), button?.tagName, document.querySelector(".d-side #interviews")]).toEqual([["Interview", "Same time"], "BUTTON", screen.getByRole("heading", { name: "Interviews" })]);
      await act(() => db.doc(`interviews/${ben.id}`).delete()); await pass(0);
      expect([labels(), active()?.textContent, active()]).toEqual([["Interview"], "Interview Ada, Mon, Dec 28 at 10:00.", fact("Interview")]);
    });
    it("stays on a clash that midnight brings into the list of interviews, and so turns from a link into a button", async () => {
      await openAt(at("2026-12-25T23:59"), { apps: jobs, interviews: [...near(26, 27, 28, 29, 30), ...clash] });
      const link = fact("Same time"); link?.focus(); expect([link?.tagName, active()]).toEqual(["A", link]);
      await pass(61_000);
      expect([link?.isConnected, active()?.tagName, active()]).toEqual([false, "BUTTON", fact("Same time")]);
    });
    it("stays on one that leaves that list, and so turns from a button into a link", async () => {
      const db = await openAt(now, { apps: jobs, interviews: [...near(26, 27, 28, 29), ...clash] });
      const button = fact("Same time"); button?.focus(); expect(button?.tagName).toBe("BUTTON");
      await setAt(db, "interviews/fifth", { ...near(30)[0], id: "fifth" });
      expect([button?.isConnected, active()?.tagName, active()]).toEqual([false, "A", fact("Same time")]);
    });
  });
});

describe("the list of interviews while an Undo shows", () => {
  const NEW = "New interviews are not shown yet.";
  const names = ["Fernway", "Oakline", "Tidewater", "Clover Legal"], call = app("Ada", "saved", step("Call", "2026-12-25"));
  const prep = { prepChecklist: [{ id: "a", text: "x", done: false }] };
  /** One on Monday, two at one time on Tuesday, and one at night for whoever is at home. */
  const [mon, tue, too, night] = [round(names[0], "2026-12-28T10:00", prep), round(names[1], "2026-12-29T12:00", prep), round(names[2], "2026-12-29T12:00", prep), round(names[3], "2026-12-30T16:00", prep, "Asia/Seoul")];
  type Db = Awaited<ReturnType<typeof openAt>>;
  const saves = async (db: Db, interview: { id: string }, change: object = {}) => { await act(() => db.doc(`interviews/${interview.id}`).set({ ...interview, ...change })); await pass(0); };
  const drops = async (db: Db, { id }: { id: string }) => { await act(() => db.doc(`interviews/${id}`).delete()); await pass(0); };
  const open = async (interviews = [mon, tue, too, night]) => { const db = await openAt(now, { apps: [call, ...names.map((name) => app(name, "final"))], interviews }); await press("Done: Call, Ada"); return db; };
  /** What each row says, part by part. */
  const parts = () => Array.from(region("Interviews").querySelectorAll(".d-rows > li"), (li) => Array.from(li.querySelectorAll(".d-key, .d-t, .d-co, .d-when, .d-there, .d-clock, .d-note, .d-sub, .d-prep"), (el) => el.textContent).filter(Boolean).join(" | ") || li.textContent);
  const head = () => region("Interviews").firstElementChild?.textContent;
  const at4 = (company: string, day: string) => ({ scheduledAt: round(company, `${day}T16:00`).scheduledAt });
  /** The same interview after its time was taken out, as "Clear" in the editor does it. */
  const cleared = ({ scheduledAt: _time, ...rest }: ReturnType<typeof round>) => rest;
  const dayAlone = (day: string, tz = TZ) => ({ scheduledAt: { at: day, tz } });

  it("keeps its rows and their order, and each says what holds by now", async () => {
    const db = await open(); expect(parts()).toEqual(["Mon, Dec 28 | System design | Fernway | 10:00 | No prep yet", "Tue, Dec 29 | System design | Same time as Tidewater | Oakline | 12:00 | No prep yet", "Tue, Dec 29 | System design | Same time as Oakline | Tidewater | 12:00 | No prep yet", "Wed, Dec 30 | System design | Late Tuesday night | Clover Legal | 02:00 | 16:00 in Seoul | No prep yet"]);
    await saves(db, mon, at4("Fernway", "2026-12-31")); await drops(db, tue); await saves(db, night, { outcome: "cancelled" }); await pass(7000);
    expect([head(), parts()]).toEqual(["Interviews2Next 7 days", ["Thu, Dec 31 | System design | Fernway | 16:00 | No prep yet", "Tue, Dec 29 | System design | Oakline | Called off", "Tue, Dec 29 | System design | Tidewater | 12:00 | No prep yet", "Wed, Dec 30 | System design | Clover Legal | Called off"]]);
    await pass(1300); expect(parts()).toEqual(["Tue, Dec 29 | System design | Tidewater | 12:00 | No prep yet", "Thu, Dec 31 | System design | Fernway | 16:00 | No prep yet"]);
  });
  it("does so in the short form too, where it stands in place of the prep", async () => {
    media("(min-width: 1360px)"); const db = await open(); expect(parts().slice(-2)).toEqual(["Wed, Dec 30", "02:00 | Clover Legal | No prep yet | 16:00 | in Seoul, System designLate Tuesday night"]);
    await saves(db, mon, at4("Fernway", "2026-12-28")); await drops(db, tue); await saves(db, night, { outcome: "cancelled" });
    expect([head(), parts()]).toEqual(["Interviews2Next 7 days", ["Mon, Dec 28", "16:00 | Fernway | No prep yet | System design", "Tue, Dec 29", "Oakline | Called off | System design", "12:00 | Tidewater | No prep yet | System design", "Wed, Dec 30", "Clover Legal | Called off | System design"]]);
    await saves(db, mon, at4("Fernway", "2027-01-05")); expect([head(), parts().slice(0, 3)]).toEqual(["Interviews2First in 4 days", ["Tue, Jan 5", "16:00 | Fernway | No prep yet | System design", "Tue, Dec 29"]]);
  });
  it("counts none and names no days when all are called off, and says one that is on again as it is", async () => {
    const db = await open([mon]); await saves(db, mon, { outcome: "cancelled" }); expect([head(), parts()]).toEqual(["Interviews", ["Mon, Dec 28 | System design | Fernway | Called off"]]);
    await saves(db, mon); expect([head(), parts()]).toEqual(["Interviews1Next 7 days", ["Mon, Dec 28 | System design | Fernway | 10:00 | No prep yet"]]);
    await drops(db, mon); await pass(8300); expect([head(), parts()]).toEqual(["Interviews", ["No interviews planned."]]);
  });
  it("keeps one whose time was taken out, or that has only a day left, and says so on that day", async () => {
    const db = await open(); await saves(db, cleared(tue)); await saves(db, night, dayAlone("2026-12-31"));
    expect([head(), parts()]).toEqual(["Interviews2Next 7 days", ["Mon, Dec 28 | System design | Fernway | 10:00 | No prep yet", "Tue, Dec 29 | System design | Oakline | No time yet", "Tue, Dec 29 | System design | Tidewater | 12:00 | No prep yet", "Thu, Dec 31 | System design | Clover Legal | No time yet"]]);
    await pass(8300); expect([head(), parts().length, rowsOf("Easy to forget")]).toEqual(["Interviews2Next 7 days", 2, expect.arrayContaining(["2 interviews with no time yetClover Legal and OaklineShow"])]);
  });
  it("does so in the short form too, and says a time that is given again", async () => {
    media("(min-width: 1360px)"); const db = await open(); await saves(db, cleared(mon)); await saves(db, night, dayAlone("2026-12-31"));
    expect([head(), parts()]).toEqual(["Interviews2Next 7 days", ["Mon, Dec 28", "Fernway | No time yet | System design", "Tue, Dec 29", expect.stringMatching(/^12:00 . Oakline/), expect.stringMatching(/^12:00 . Tidewater/), "Thu, Dec 31", "Clover Legal | No time yet | System design"]]);
    await saves(db, mon, at4("Fernway", "2026-12-28")); expect([head(), parts().slice(0, 2)]).toEqual(["Interviews3Next 7 days", ["Mon, Dec 28", "16:00 | Fernway | No prep yet | System design"]]);
    await saves(db, tue, dayAlone("2026-12-28")); expect(parts().slice(1, 4)).toEqual([expect.stringContaining("Fernway"), "Oakline | No time yet | System design", "Tue, Dec 29"]);
  });
  it("lets one go that has only a day left once that is over in its own zone, like one with a time", async () => {
    const db = await open(); await saves(db, mon, dayAlone("2026-12-24")); await saves(db, tue, dayAlone("2026-12-25", "Pacific/Kiritimati")); await saves(db, too, dayAlone("2026-12-25"));
    expect(parts()).toEqual(["Fri, Dec 25 | System design | Tidewater | No time yet", expect.stringContaining("Clover Legal")]);
  });
  it("leaves one whose result was noted as it was, and lets one go that is over by its new time", async () => {
    const db = await open(); await saves(db, mon, { outcome: "passed" }); await saves(db, tue, { scheduledAt: round("Oakline", "2026-12-24T12:00").scheduledAt });
    expect(parts()).toEqual([expect.stringContaining("Fernway | 10:00"), "Tue, Dec 29 | System design | Tidewater | 12:00 | No prep yet", expect.stringContaining("Clover Legal")]);
    for (const time of [{}, dayAlone("2026-12-24"), dayAlone("2026-12-31")]) { await saves(db, cleared(mon), { ...time, outcome: "passed" }); expect(parts()[0]).toBe("Mon, Dec 28 | System design | Fernway | 10:00 | No prep yet"); }
    await saves(db, night, { ...dayAlone("2026-12-24"), outcome: "cancelled" }); expect(parts()[2]).toBe("Wed, Dec 30 | System design | Clover Legal | Called off");
  });
  it.each([["was moved", at4("Fernway", "2026-12-28"), "Mon, Dec 28 | System design | Fernway | 16:00 | No prep list"], ["has no time any more", {}, "Fri, Dec 25 | System design | Fernway | No time yet"]])("keeps one that %s also when its old time is over, for as long as the Undo shows", async (_n, time, says) => {
    const today = round("Fernway", "2026-12-25T09:30"), db = await openAt(now, { apps: [call, app("Fernway", "final"), app("Oakline", "final")], interviews: [today, round("Oakline", "2026-12-25T09:40")] });
    const undo = screen.getByRole("button", { name: "Done: Call, Ada" }); undo.focus(); fireEvent.keyDown(undo, { key: "Enter" }); fireEvent.click(undo); await pass(0);
    await saves(db, cleared(today), time); vi.setSystemTime(at("2026-12-25T11:00").toMillis()); act(() => { window.dispatchEvent(new Event("focus")); }); await pass(0);
    expect([rowsOf("Due today"), parts()]).toEqual([["Done: Call, AdaUndo"], [says]]);
    await drops(db, today); expect(parts()).toEqual(["No interviews planned."]);
  });
  it("says that new ones show later, and not that none is planned, only while there is no row", async () => {
    const db = await open([]); expect(parts()).toEqual(["No interviews planned."]);
    await saves(db, mon); expect([head(), parts()]).toEqual(["Interviews", [NEW]]);
    await drops(db, mon); expect(parts()).toEqual(["No interviews planned."]); await saves(db, mon); await pass(8300); expect(parts()).toEqual([expect.stringContaining("Fernway")]); cleanup();
    const other = await open([mon]); await saves(other, tue); expect(parts()).toEqual([expect.stringContaining("Fernway")]);
  });
});
