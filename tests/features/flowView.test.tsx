import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FLOW } from "../../src/domain/flowLayout";
import { SETTINGS_PATH } from "../../src/store/sync";
import { enterOn, go, media, openAt, pass, press, region, travel } from "../app/openAt";
import { app, now, settings, stages, went, withoutApplied } from "../domain/made";
import { heldDb } from "../store/gatedDb";
import { click, COUNTINGS, tap } from "../ui/clicks";

/** What is under the pointer. */
let under: Element = document.body;
/** The next frame, in the time of the test: jsdom has it in the real one. */
const FRAME = 16;
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (then: () => void) => window.setTimeout(then, FRAME));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
});
afterEach(() => { cleanup(); media(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); Reflect.deleteProperty(Element.prototype, "scrollIntoView"); under = document.body; });

const apps = [app("Oakline"), app("Fernway", "applied"), went("Noru Bank", ["applied", "rejected"]), went("Pinegate", ["applied", "screening", "rejected"]), went("Tallow", ["applied", "screening"], { countryId: "US" })];
const buttons = () => within(screen.getByRole("group", { name: "Stages" })).getAllByRole("button");
const boxes = () => buttons().map((b) => b.getAttribute("aria-label"));
const said = () => screen.getAllByRole("status").map((s) => s.textContent);
/** Every line below the flow: the jobs, then where they came from and where they went on to. */
const panel = (name: string) => Array.from(region(name).querySelectorAll("li"), (row) => row.textContent);
/** Those without the jobs. */
const sides = (name: string) => Array.from(region(name).querySelectorAll(".flow-sides li"), (row) => row.textContent);
const jobs = () => Array.from(screen.getByRole("list", { name: "Jobs" }).children, (row) => row.textContent);

it("is the third view of the page, and stays when a job is opened and closed", async () => {
  await openAt(now, { hash: "#/applications", apps });
  await press("Flow view");
  expect(window.location.hash).toBe("#/applications?view=flow");
  expect(screen.getByRole("button", { name: "Flow view" }).getAttribute("aria-pressed")).toBe("true");
  expect(boxes()).toEqual(["Added (5 jobs)", "Applied (4 jobs)", "Not applied yet (1 job)", "Screening (2 jobs)", "Waiting for a reply (1 job)", "Rejected (2 jobs)"]);
  await press("Rejected (2 jobs)");
  const link = within(region("Rejected (2 jobs)")).getByRole("link", { name: "Pinegate Data Engineer" });
  expect(link.getAttribute("href")).toBe("#/applications/Pinegate?view=flow");
  await go("#/applications/Pinegate?view=flow");
  expect(document.querySelector("main .selected")?.textContent).toBe("Pinegate Data Engineer after Screening"); // like the row of a table that is open
  await press("Close");
  expect([window.location.hash, region("Rejected (2 jobs)")]).toEqual(["#/applications?view=flow", expect.anything()]);
  expect(document.querySelector("main .selected")).toBeNull();
});
it("leaves the other two views their addresses, also with a job open", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  for (const [name, hash] of [["Board view", "#/applications?view=board"], ["Table view", "#/applications"], ["Flow view", "#/applications?view=flow"]]) {
    await press(name);
    expect([window.location.hash, within(screen.getByRole("group", { name: "View" })).getAllByRole("button", { pressed: true }).map((b) => b.textContent)]).toEqual([hash, [name]]);
  }
  for (const [view, query] of [["board", "?view=board"], ["table", ""], ["other", ""]]) { // one that nobody knows is the table
    await go(`#/applications/Pinegate?view=${view}`); await press("Close");
    expect(window.location.hash).toBe(`#/applications${query}`);
  }
});
it("says where the jobs of a box came from and went on to", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Applied (4 jobs)");
  expect(sides("Applied (4 jobs)")).toEqual(["Added 4", "Screening 2", "Waiting for a reply 1", "Rejected 1"]);
  await press("Screening (2 jobs)");
  expect(panel("Screening (2 jobs)")).toEqual(["Tallow Data Engineer Screening", "Pinegate Data Engineer Rejected after Screening", "Applied 2", "Rejected 1", "Still here 1"]);
  expect([said(), screen.getByText("Screening: 2 jobs").className]).toEqual([expect.arrayContaining(["Screening: 2 jobs"]), "sr"]);
  await press("Rejected (2 jobs)");
  expect(panel("Rejected (2 jobs)")).toEqual(["Pinegate Data Engineer after Screening", "Noru Bank Data Engineer after applying", "Applied 1", "Screening 1"]);
  expect(screen.queryByRole("heading", { name: "Went on to" })).toBeNull();
  await press("Added (5 jobs)");
  expect([sides("Added (5 jobs)"), screen.queryByRole("heading", { name: "Came from" })]).toEqual([["Applied 4", "Not applied yet 1"], null]);
});
it("says where the jobs are that nobody has moved on", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [app("Oakline"), app("Fernway", "applied"), app("Tallow", "screening")] });
  expect(said().filter(Boolean)).toEqual([]); // nothing is chosen by the person yet
  await press("Not applied yet (1 job)");
  expect(panel("Not applied yet (1 job)")).toEqual(["Oakline Data Engineer Saved", "Added 1"]);
  await press("Waiting for a reply (1 job)");
  expect(panel("Waiting for a reply (1 job)")).toEqual(["Fernway Data Engineer Applied", "Applied 1"]);
  await press("Screening (1 job)");
  expect(panel("Screening (1 job)")).toEqual(["Tallow Data Engineer Screening", "Applied 1", "Still here 1"]);
});
it("has the most jobs first on both sides, those that got equally far by their companies, and no line for nobody", async () => {
  const way = ["applied", "interviewing", "offer", "rejected"];
  // The storage gives "tallow" last of all, because it begins with a small letter.
  await openAt(now, { hash: "#/applications?view=flow", apps: [went("Tidewater", way), went("tallow", way), went("Oakline", ["applied", "offer", "accepted"]), went("Quill", ["applied", "offer", "accepted"]), went("Fernway", way)] });
  await press("Offer (5 jobs)");
  expect(panel("Offer (5 jobs)")).toEqual(["Oakline Data Engineer Accepted", "Quill Data Engineer Accepted", "Fernway Data Engineer Rejected after Offer", "tallow Data Engineer Rejected after Offer", "Tidewater Data Engineer Rejected after Offer",
    "Interviewing 3", "Applied 2", "Rejected 3", "Accepted 2"]);
  await press("Accepted (2 jobs)");
  expect(panel("Accepted (2 jobs)")).toEqual(["Oakline Data Engineer", "Quill Data Engineer", "Offer 2"]); // all of them are at one place
});
it("draws the bands and marks those of the chosen box, with each further stage further right and every box as large as a thumb", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const bands = () => Array.from(document.querySelectorAll('.flow path[d^="M"]'), (band) => band.getAttribute("class"));
  const pressed = () => boxes().filter((_, i) => buttons()[i].getAttribute("aria-pressed") === "true");
  expect([bands(), pressed()]).toEqual([["flow-blue on", "flow-gray on", "flow-blue", "flow-amber", "flow-red", "flow-red"], ["Added (5 jobs)"]]);
  await press("Applied (4 jobs)");
  expect([bands(), pressed()]).toEqual([["flow-blue on", "flow-gray", "flow-blue on", "flow-amber on", "flow-red on", "flow-red"], ["Applied (4 jobs)"]]);
  await press("Rejected (2 jobs)");
  expect([bands(), pressed()]).toEqual([["flow-blue", "flow-gray", "flow-blue", "flow-amber", "flow-red on", "flow-red on"], ["Rejected (2 jobs)"]]);
  expect(document.querySelector(".flow svg")?.getAttribute("viewBox")).toMatch(/^0 0 300 \d/);
  expect(document.querySelector(".flow path:last-of-type")?.getAttribute("d")).toMatch(/^M200 .* 300 /); // Screening to Rejected
  expect(buttons().map((b) => Math.round(parseFloat(b.style.left)))).toEqual([0, 33, 33, 67, 67, 100]);
  expect(new Set(buttons().map((b) => `${b.style.left} ${b.style.top}`)).size).toBe(6);
  // One with a height of its own would end above the number where a name takes two lines.
  for (const b of buttons()) expect([b.style.height, parseFloat(b.style.minHeight) >= FLOW.row]).toEqual(["", true]);
  expect(buttons().map((b) => b.querySelector<HTMLElement>(".flow-bar")?.style.height)).toEqual([5, 4, 1, 2, 1, 2].map((n) => `${n * FLOW.one}px`));
  expect(buttons().map((b) => b.style.width)).toEqual([...Array(5).fill(expect.stringMatching(/^calc\(33\.3\d*% - 4px\)$/)), ""]); // the last one has the width of the styles
  expect(document.querySelector<HTMLElement>(".flow-area")?.style.minWidth).toBe(`${3 * FLOW.column}px`);
});
it("draws the boxes and the bands on one sheet of one height, and hides it from a screen reader, which has the table", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const [area, sheet] = [document.querySelector<HTMLElement>(".flow-area")!, document.querySelector(".flow svg")!];
  expect([sheet.getAttribute("viewBox"), sheet.getAttribute("preserveAspectRatio"), sheet.getAttribute("aria-hidden")]).toEqual([`0 0 300 ${parseFloat(area.style.height)}`, "none", "true"]);
  const ends = buttons().map((b) => parseFloat(b.style.top) + parseFloat(b.style.minHeight));
  expect(parseFloat(area.style.height)).toBeCloseTo(Math.max(...ends));
});
it("brings a box into sight that gets the focus or a press", async () => {
  const shown = vi.fn();
  Object.assign(Element.prototype, { scrollIntoView(this: Element, how: unknown) { shown(this.getAttribute("aria-label") ?? this.id, how); } }); // jsdom has none
  await openAt(now, { hash: "#/applications?view=flow", apps });
  expect(shown).not.toHaveBeenCalled();
  const last = buttons().at(-1)!, nearest = { block: "nearest", inline: "nearest" };
  act(() => last.focus());
  expect(shown.mock.calls).toEqual([["Rejected (2 jobs)", nearest]]);
  await pass(FRAME); shown.mockClear();
  await press("Rejected (2 jobs)");
  expect(shown.mock.calls).toEqual([["Rejected (2 jobs)", nearest]]);
  expect(document.activeElement).toBe(last);
});
it("keeps a box where it is until the press on it is over, or the finger would let go of something else", async () => {
  const shown = vi.fn();
  await openAt(now, { hash: "#/applications?view=flow", apps });
  Object.assign(Element.prototype, { scrollIntoView(this: Element) { shown(this.getAttribute("aria-label") ?? this.id); } });
  const [added, applied] = buttons();
  act(() => added.focus());
  shown.mockClear();
  fireEvent.mouseDown(applied); act(() => applied.focus()); // most browsers give the focus right then
  expect(shown).not.toHaveBeenCalled();
  fireEvent.mouseUp(applied); await press("Applied (4 jobs)");
  expect(shown.mock.calls).toEqual([["Applied (4 jobs)"]]);
});
it("brings a box into sight for the keyboard also after a press on it that was let go beside it", async () => {
  const shown = vi.fn();
  await openAt(now, { hash: "#/applications?view=flow", apps });
  Object.assign(Element.prototype, { scrollIntoView(this: Element) { shown(this.getAttribute("aria-label") ?? this.id); } });
  const [added, applied] = buttons();
  fireEvent.mouseDown(applied); fireEvent.mouseUp(document.body); // Safari gives a button no focus on a press
  act(() => applied.focus());
  expect(shown.mock.calls).toEqual([["Applied (4 jobs)"]]);
  await pass(FRAME); shown.mockClear();
  fireEvent.mouseDown(applied); fireEvent.mouseUp(document.body); // and here it had the focus before
  act(() => added.focus()); act(() => applied.focus());
  expect(shown.mock.calls).toEqual([["Added (5 jobs)"], ["Applied (4 jobs)"]]);
});
it("stays where it is when somebody comes back from another window, and brings the box into sight when the focus comes to it anew", async () => {
  const shown = vi.fn();
  await openAt(now, { hash: "#/applications?view=flow", apps });
  Object.assign(Element.prototype, { scrollIntoView(this: Element) { shown(this.getAttribute("aria-label")); } });
  const [added, applied] = buttons();
  act(() => added.focus());
  fireEvent.blur(added); fireEvent.focus(added); // a window that loses the focus tells its box so, and the box is still the one that has it
  expect(shown.mock.calls).toEqual([["Added (5 jobs)"]]);
  act(() => applied.focus()); act(() => added.focus());
  act(() => added.blur()); act(() => added.focus()); // it was somewhere else on the page
  expect(shown.mock.calls).toEqual([["Added (5 jobs)"], ["Applied (4 jobs)"], ["Added (5 jobs)"], ["Added (5 jobs)"]]);
});
it("moves nothing into sight by itself, when a filter or the start changes what is chosen", async () => {
  const shown = vi.fn();
  await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Not applied yet (1 job)");
  Object.assign(Element.prototype, { scrollIntoView: shown });
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  await press("Applied"); await press("Every job");
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "" } });
  expect([region("Not applied yet (1 job)"), shown.mock.calls]).toEqual([expect.anything(), []]);
});
it("can start with Applied, and keeps the box that was chosen while it is there", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Rejected (2 jobs)"); await press("Applied");
  expect(boxes()).toEqual(["Applied (4 jobs)", "Screening (2 jobs)", "Waiting for a reply (1 job)", "Rejected (2 jobs)"]);
  expect(region("Rejected (2 jobs)")).toBeTruthy();
  await press("Every job"); await press("Not applied yet (1 job)"); await press("Applied");
  expect(region("Applied (4 jobs)")).toBeTruthy();
  expect([screen.getByText("Not applied yet has no box with this start.").className, said()]).toEqual(["muted", expect.arrayContaining(["Not applied yet has no box with this start."])]);
  await press("Every job");
  expect([region("Not applied yet (1 job)"), screen.queryByText(/no box with this start|no jobs here now/)]).toEqual([expect.anything(), null]);
});
it("says whether the chosen box is gone because of the start or because of a filter, whichever came first", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const country = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value } });
  const gone = () => said().filter((text) => /no box|no jobs/.test(text!));
  await press("Applied (4 jobs)"); await press("How it started");
  expect([gone(), region("Company site (4 jobs)")]).toEqual([["Applied has no box with this start."], expect.anything()]);
  await press("Company site (4 jobs)"); await press("Every job");
  expect([gone(), region("Added (5 jobs)")]).toEqual([["Company site has no box with this start."], expect.anything()]);
  await press("Not applied yet (1 job)"); country("US");
  expect(gone()).toEqual(["Not applied yet: no jobs here now"]);
  await press("Applied"); // it would have no job with any start
  expect(gone()).toEqual(["Not applied yet: no jobs here now"]);
  country("");
  expect(gone()).toEqual(["Not applied yet has no box with this start."]);
  await press("Every job");
  expect([gone(), region("Not applied yet (1 job)")]).toEqual([[], expect.anything()]);
});
it("says that there are no jobs where a filter took the box away, also where another start still has one of that name", async () => {
  const byRecruiter = { channelId: "recruiter-inbound" }, country = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value } });
  const gone = () => said().filter((text) => /no box|no jobs/.test(text!));
  await openAt(now, { hash: "#/applications?view=flow", apps: [went("Sable Media", ["saved", "screening"], { ...byRecruiter, countryId: "US" }), app("Clover Legal", "applied", byRecruiter), went("Oakline", ["applied", "screening"])] });
  await press("Recruiter reached out (1 job)"); country("CA");
  expect([boxes(), gone()]).toEqual([["Added (2 jobs)", "Applied (2 jobs)", "Screening (1 job)", "Waiting for a reply (1 job)"], ["Recruiter reached out: no jobs here now"]]);
  await press("How it started");
  expect([region("Recruiter reached out (1 job)"), gone()]).toEqual([expect.anything(), []]); // the one of Clover Legal
  cleanup();
  // The start under which it stood last counts, and not the one with which it was pressed.
  await openAt(now, { hash: "#/applications?view=flow", apps: [went("Sable Media", ["saved", "screening"], { ...byRecruiter, countryId: "US" }), app("Fernway", "applied", { countryId: "US" }), went("Oakline", ["applied", "screening"])] });
  await press("Screening (2 jobs)"); await press("Applied"); country("US");
  expect([boxes(), gone()]).toEqual([["Applied (1 job)", "Waiting for a reply (1 job)"], ["Screening: no jobs here now"]]);
});
it("names no stage by a name that belongs to another box by now", async () => {
  const twice = stages((list) => [...list.map((s) => (s.id === "interviewing" ? { ...s, label: "Interview", archived: true } : s)), { id: "own6", label: "Interview", group: "open", stageRank: 6, color: "green" }]);
  await openAt(now, { hash: "#/applications?view=flow", settings: twice, apps: [went("Oakline", ["applied", "interviewing"], { countryId: "US" }), ...["Fernway", "Noru Bank"].map((name) => went(name, ["applied", "own6"]))] });
  expect(boxes()).toEqual(["Added (3 jobs)", "Applied (3 jobs)", "Interview (1 job)", "Interview (own6) (2 jobs)"]);
  await press("Interview (1 job)");
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "CA" } });
  expect(boxes()).toEqual(["Added (2 jobs)", "Applied (2 jobs)", "Interview (2 jobs)"]);
  expect(said().filter((text) => /Interview|no jobs/.test(text!))).toEqual(["The stage you chose has no jobs here now."]);
});
it("says what was pressed in the words that its stage has now", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Screening (2 jobs)");
  const renamed = stages((list) => list.map((s) => (s.id === "screening" ? { ...s, label: "First call" } : s)));
  await act(() => db.doc(SETTINGS_PATH).set({ ...renamed })); // in another window
  expect([region("First call (2 jobs)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["First call: 2 jobs"])]);
});
it("says that the chosen box is gone in the last words that it had, and moves nothing when a stage gets another name", async () => {
  const shown = vi.fn();
  const db = await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Screening (2 jobs)");
  Object.assign(Element.prototype, { scrollIntoView: shown });
  const named = (label: string) => stages((list) => list.map((s) => (s.id === "screening" ? { ...s, label } : s)));
  for (const label of ["First call", "Phone call"]) await act(() => db.doc(SETTINGS_PATH).set({ ...named(label) })); // in another window
  expect([region("Phone call (2 jobs)"), shown.mock.calls]).toEqual([expect.anything(), []]);
  await act(() => db.doc(SETTINGS_PATH).set({ ...stages((list) => list.filter(({ id }) => id !== "screening")) }));
  expect([region("Added (5 jobs)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["Phone call: no jobs here now"])]);
  await press("Rejected (2 jobs)"); // whatever is chosen next has its own
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect(said()).toEqual(expect.arrayContaining(["Rejected: no jobs here now"]));
});
it("tells two stages with one label apart as the board does, but in the boxes themselves", async () => {
  const twice = stages((list) => [...list.map((s) => (s.id === "interviewing" ? { ...s, label: "Interview" } : s)), { id: "own6", label: "Interview", group: "open", stageRank: 6, color: "green" }]);
  await openAt(now, { hash: "#/applications?view=flow", settings: twice, apps: [went("Oakline", ["applied", "interviewing"], { countryId: "US" }), went("Fernway", ["applied", "own6"]), went("Noru Bank", ["applied", "own6", "rejected"])] });
  expect(boxes()).toEqual(["Added (3 jobs)", "Applied (3 jobs)", "Interview (1 job)", "Interview (own6) (2 jobs)", "Rejected (1 job)"]);
  expect(buttons().map((b) => b.querySelector(".flow-name")?.textContent)).toEqual(["Added", "Applied", "Interview", "Interview", "Rejected"]);
  for (const b of buttons()) expect(b.querySelector(".flow-name")?.getAttribute("dir")).toBe("auto"); // or an Arabic one that is cut would lose its beginning
  await press("Applied (3 jobs)");
  expect(sides("Applied (3 jobs)")).toEqual(["Added 3", "Interview (own6) 2", "Interview 1"]);
  expect(Array.from(document.querySelectorAll("main details tbody tr"), (tr) => Array.from(tr.children, (td) => td.textContent).join(", "))).toEqual(["Added, Applied, 3", "Applied, Interview, 1", "Applied, Interview (own6), 2", "Interview (own6), Rejected, 1"]);
  await press("Interview (1 job)");
  expect([region("Interview (1 job)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["Interview: 1 job"])]);
  await press("Interview (own6) (2 jobs)");
  expect([region("Interview (own6) (2 jobs)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["Interview (own6): 2 jobs"])]);
  const country = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value } });
  country("US");
  expect(said()).toEqual(expect.arrayContaining(["Interview (own6): no jobs here now"]));
  country("CA"); // where nobody is at the other one, which has a column on the board all the same
  expect(boxes()).toEqual(["Added (2 jobs)", "Applied (2 jobs)", "Interview (own6) (2 jobs)", "Rejected (1 job)"]);
  await press("Board view");
  expect(Array.from(document.querySelectorAll(".kanban-col"), (column) => column.getAttribute("aria-label")).filter((name) => name?.startsWith("Interview"))).toEqual(["Interview", "Interview (own6)"]);
});
const table = () => Array.from(document.querySelectorAll("main details tbody tr"), (tr) => Array.from(tr.children, (td) => td.textContent).join(", "));
/** A recruiter wrote to Sable Media and to Clover Legal, and only the second of the two was applied to after that. */
const sources = [
  went("Sable Media", ["saved", "screening", "rejected"], { channelId: "recruiter-inbound" }), went("Clover Legal", ["saved", "screening", "applied"], { channelId: "recruiter-inbound" }),
  ...["Oakline", "Fernway", "Tidewater"].map((name) => went(name, ["saved", "applied", "screening"], { channelId: "referral" })), app("Sample Bank", "applied"), app("Noru Bank"),
];
it("can start with how each job started: one box for each channel, with the largest chosen", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sources });
  expect([boxes().slice(0, 4), region("Added (7 jobs)")]).toEqual([["Added (7 jobs)", "Recruiter reached out (1 job)", "Applied (5 jobs)", "Not applied yet (1 job)"], expect.anything()]);
  await press("Applied");
  expect([boxes(), region("Applied (5 jobs)")]).toEqual([["Applied (5 jobs)", "Screening (3 jobs)", "Waiting for a reply (2 jobs)"], expect.anything()]);
  await press("How it started");
  expect(boxes()).toEqual(["Company site (1 job)", "Recruiter reached out (2 jobs)", "Referral (3 jobs)", "Screening (4 jobs)", "Waiting for a reply (2 jobs)", "Rejected (1 job)"]);
  expect(buttons().map((b) => b.className)).toEqual(["blue", "purple", "green", "blue", "amber", "red"].map((color) => `flow-box flow-${color}`));
  expect(panel("Referral (3 jobs)")).toEqual([...["Fernway", "Oakline", "Tidewater"].map((name) => `${name} Data Engineer Screening`), "Screening 3"]);
  expect(screen.queryByRole("heading", { name: "Came from" })).toBeNull();
  expect(said().filter(Boolean)).toEqual([]);
  expect(table()).toEqual(["Company site, Waiting for a reply, 1", "Recruiter reached out, Screening, 1", "Recruiter reached out, Waiting for a reply, 1", "Referral, Screening, 3", "Screening, Rejected, 1"]);
});
it("leads from Added to the box of a recruiter who wrote first, and from there to the call", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sources });
  await press("Recruiter reached out (1 job)");
  expect(panel("Recruiter reached out (1 job)")).toEqual(["Sable Media Data Engineer Rejected after Screening", "Added 1", "Screening 1"]);
  expect(table()).toEqual(["Added, Recruiter reached out, 1", "Added, Applied, 5", "Added, Not applied yet, 1", "Recruiter reached out, Screening, 1", "Applied, Screening, 3", "Applied, Waiting for a reply, 2", "Screening, Rejected, 1"]);
  await press("How it started"); // where its box holds the other one too
  expect(panel("Recruiter reached out (2 jobs)")).toEqual(["Sable Media Data Engineer Rejected after Screening", "Clover Legal Data Engineer Applied", "Screening 1", "Waiting for a reply 1"]);
  await press("Applied");
  expect([region("Applied (5 jobs)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["Recruiter reached out has no box with this start."])]);
});
it("chooses the largest channel also where two are the largest, and the one that is it after a filter", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...["a", "b"].map((id) => app(id, "applied", { channelId: "referral" })), app("c", "applied", { countryId: "US" }), app("d", "applied"), app("e", "applied", { channelId: "linkedin" })] });
  await press("How it started");
  expect([boxes().slice(0, 3), region("Referral (2 jobs)")]).toEqual([["LinkedIn (1 job)", "Company site (2 jobs)", "Referral (2 jobs)"], expect.anything()]);
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect(region("Company site (1 job)")).toBeTruthy();
});
it("opens with every job also where nobody applied and only recruiters wrote", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [app("Oakline"), app("Fernway"), went("Sable Media", ["saved", "screening"], { channelId: "recruiter-inbound" })] });
  expect([boxes(), region("Added (3 jobs)")]).toEqual([["Added (3 jobs)", "Recruiter reached out (1 job)", "Not applied yet (2 jobs)", "Screening (1 job)"], expect.anything()]);
});
const detour = [
  went("Oakline", ["applied", "oa", "screening"]), went("Fernway", ["applied", "screening"], { countryId: "US" }), went("Tidewater", ["applied", "screening", "oa"], { countryId: "US" }), went("Noru Bank", ["applied", "oa", "screening", "rejected"]),
];
const line = (name: string) => region(name).querySelector(".flow-heading + p")?.textContent;
it("has a second box for a stage that a job came to after a further one, and names it by its way everywhere but in the box itself", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: detour });
  expect(boxes()).toEqual(["Added (4 jobs)", "Applied (4 jobs)", "Screening (2 jobs)", "Online assessment (3 jobs)", "Screening after Online assessment (2 jobs)", "Rejected (1 job)"]);
  expect(buttons().map((b) => b.querySelector(".flow-name")?.textContent)).toEqual(["Added", "Applied", "Screening", "Online assessment", "Screening", "Rejected"]);
  expect(Array.from(document.querySelectorAll("main details tbody tr"), (tr) => Array.from(tr.children, (td) => td.textContent).join(", "))).toEqual([
    "Added, Applied, 4", "Applied, Screening, 2", "Applied, Online assessment, 2", "Screening, Online assessment, 1", "Online assessment, Screening after Online assessment, 2", "Screening after Online assessment, Rejected, 1",
  ]);
  await press("Online assessment (3 jobs)");
  expect(sides("Online assessment (3 jobs)")).toEqual(["Applied 2", "Screening 1", "Screening after Online assessment 2", "Still here 1"]);
  await press("Screening after Online assessment (2 jobs)");
  expect(panel("Screening after Online assessment (2 jobs)")).toEqual(["Oakline Data Engineer Screening", "Noru Bank Data Engineer Rejected after Screening", "Online assessment 2", "Rejected 1", "Still here 1"]);
  expect(said()).toEqual(expect.arrayContaining(["Screening after Online assessment: 2 jobs"]));
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect([region("Added (2 jobs)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["Screening after Online assessment: no jobs here now"])]);
});
it("says of a stage with more than one box how many jobs were at it in all, and nothing of another one", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: detour });
  for (const [name, text] of [["Screening (2 jobs)", "4 jobs were at Screening in all."], ["Screening after Online assessment (2 jobs)", "4 jobs were at Screening in all."],
    ["Online assessment (3 jobs)", undefined], ["Applied (4 jobs)", undefined], ["Rejected (1 job)", undefined]] as const) {
    await press(name);
    expect([name, line(name)]).toEqual([name, text]);
  }
  await press("Screening (2 jobs)");
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect(line("Screening (2 jobs)")).toBeUndefined(); // the other box is gone
});
it("calls the stage of that line as the board does", async () => {
  const twice = stages((list) => [...list.map((s) => (s.id === "interviewing" ? { ...s, label: "Interview" } : s)), { id: "own6", label: "Interview", group: "open", stageRank: 6, color: "green" }]);
  await openAt(now, { hash: "#/applications?view=flow", settings: twice, apps: [went("Oakline", ["applied", "final", "own6"]), went("Fernway", ["applied", "own6"]), went("Tidewater", ["applied", "interviewing"])] });
  await press("Interview (own6) after Final round (1 job)");
  expect(line("Interview (own6) after Final round (1 job)")).toBe("2 jobs were at Interview (own6) in all.");
});
it("chooses the first box where nobody applied, and says by which stage it can start, in the person's own words", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [app("Oakline")], settings: stages((list) => list.map((s) => (s.id === "applied" ? { ...s, label: "지원함" } : s))) });
  expect(region("Added (1 job)")).toBeTruthy();
  const starts = () => within(screen.getByRole("group", { name: "Start with" })).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")]);
  expect(starts()).toEqual([["Every job", "true"], ["지원함", "false"], ["How it started", "false"]]);
  await press("지원함");
  expect([starts(), screen.queryByRole("group", { name: "Stages" })]).toEqual([[["Every job", "false"], ["지원함", "true"], ["How it started", "false"]], null]);
  await press("Every job");
  expect(boxes()).toEqual(["Added (1 job)", "Not applied yet (1 job)"]);
});
it("follows the filters of the page, but for the two about stages, which keep what was chosen", async () => {
  await openAt(now, { hash: "#/applications", apps });
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by status" }), { target: { value: "screening" } });
  await press("Flow view");
  expect([screen.queryByRole("combobox", { name: "Filter by status" }), screen.queryByRole("checkbox", { name: "Include closed" })]).toEqual([null, null]);
  expect(boxes()[0]).toBe("Added (5 jobs)");
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect([boxes(), screen.queryByText(/\d shown$/)]).toEqual([["Added (1 job)", "Applied (1 job)", "Screening (1 job)"], null]);
  await press("Table view");
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Filter by status" }).value).toBe("screening");
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Include closed" }).checked).toBe(false);
});
it("has the same numbers as a table, closed at first, with the stages in the order in which they stand", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...apps, went("Quill", ["applied", "interviewing", "rejected"])] });
  const table = document.querySelector<HTMLDetailsElement>("main details")!;
  expect(table.querySelector("summary")?.textContent).toBe("As a table");
  expect(Array.from(table.querySelectorAll("th"), (th) => th.textContent)).toEqual(["From", "To", "Jobs"]);
  expect([table.open, Array.from(table.querySelectorAll("tbody tr"), (tr) => Array.from(tr.children, (td) => td.textContent).join(", "))]).toEqual([false, [
    "Added, Applied, 5", "Added, Not applied yet, 1", "Applied, Screening, 2", "Applied, Waiting for a reply, 1", "Applied, Interviewing, 1", "Applied, Rejected, 1", "Screening, Rejected, 1", "Interviewing, Rejected, 1",
  ]]);
});
it("has up to fifteen jobs of a box there at once, and from sixteen on ten with a button for the rest", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: Array.from({ length: 16 }, (_, i) => app(`Firm ${i}`, "applied", { countryId: i < 2 ? "KR" : "CA", channelId: i < 15 ? "referral" : "linkedin" })) });
  const filter = (name: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name: `Filter by ${name}` }), { target: { value } });
  const more = () => screen.queryByRole("button", { name: /^Show/ })?.textContent;
  await press("Applied (16 jobs)");
  expect([jobs().length, more()]).toEqual([10, "Show 6 more"]);
  await press("Show 6 more");
  expect([jobs().length, more(), document.activeElement?.textContent]).toEqual([16, undefined, "Firm 4 Data Engineer"]); // the first that it brought
  await press("Added (16 jobs)");
  expect([jobs().length, more()]).toEqual([10, "Show 6 more"]);
  await press("Applied (16 jobs)"); // which was shown whole before
  expect([jobs().length, more()]).toEqual([10, "Show 6 more"]);
  await press("Added (16 jobs)");
  filter("channel", "referral");
  expect([jobs().length, more(), region("Added (15 jobs)")]).toEqual([15, undefined, expect.anything()]);
  filter("country", "KR");
  expect([jobs(), more()]).toEqual([["Firm 0 Data Engineer Applied", "Firm 1 Data Engineer Applied"], undefined]);
});
/** So many that the list shows ten. "Firm 2" is the ninth. */
const sixteen = Array.from({ length: 16 }, (_, i) => app(`Firm ${i}`, "applied"));
const marked = () => Array.from(document.querySelectorAll("main .selected"), (row) => row.textContent);
/** Opens "Firm 2" from the list and rejects it. It gives the link in its row and the box for its stage. */
async function reject(): Promise<{ link: HTMLElement; stage: HTMLElement }> {
  const link = screen.getByRole("link", { name: "Firm 2 Data Engineer" });
  act(() => link.focus()); await go(link.getAttribute("href")!);
  const stage = screen.getByRole("combobox", { name: "Application status" });
  act(() => stage.focus()); fireEvent.change(stage, { target: { value: "rejected" } }); await pass(0);
  return { link, stage };
}
const leave = async () => { fireEvent.keyDown(window, { key: "Escape" }); await pass(0); };
it("keeps the row of the open job in its place when it is rejected, with its new stage beside it, and gives it the focus back", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  const before = jobs(), after = before.map((row) => row!.replace("Firm 2 Data Engineer Applied", "Firm 2 Data Engineer Rejected after applying"));
  const { link, stage } = await reject();
  expect([jobs(), marked()]).toEqual([after, ["Firm 2 Data Engineer Rejected after applying"]]);
  expect(document.activeElement).toBe(stage); // nothing takes it from the open job
  await leave();
  expect([jobs(), marked(), link.isConnected]).toEqual([after, [], true]);
  expect(document.activeElement).toBe(link);
});
it("keeps the row and its focus also where the person leaves the job before its new stage is saved", async () => {
  let held!: ReturnType<typeof heldDb>;
  await openAt(now, { hash: "#/applications?view=flow", apps: sixteen, db: (real) => (held = heldDb(real)).db });
  const { link } = await reject(); await leave();
  expect([jobs().length, jobs()[8]]).toEqual([10, "Firm 2 Data Engineer Applied"]);
  const landing = held.release(); await pass(10); await landing; await pass(0);
  expect([jobs().length, jobs()[8]]).toEqual([10, "Firm 2 Data Engineer Rejected after applying"]);
  expect(document.activeElement).toBe(link);
});
it("keeps the row that was opened last also where a job that comes in pushes it out of the first ten", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  const link = screen.getByRole("link", { name: "Firm 3 Data Engineer" });
  expect(jobs()[9]).toBe("Firm 3 Data Engineer Applied");
  act(() => link.focus()); await go(link.getAttribute("href")!); await leave();
  await act(() => db.doc("applications/new").set({ ...app("Firm 0", "screening"), id: "new" })); // in another window
  expect([jobs()[0], jobs()[10], jobs().length]).toEqual(["Firm 0 Data Engineer Screening", "Firm 3 Data Engineer Applied", 17]);
  expect(document.activeElement).toBe(link);
});
it("sorts the jobs anew with the next press, also with one on the same box, and shows the first ten of them", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  await press("Applied (16 jobs)");
  await reject(); await leave();
  expect(jobs()[8]).toBe("Firm 2 Data Engineer Rejected after applying");
  await press("Applied (16 jobs)");
  expect([jobs().length, jobs()[0], jobs()[8], screen.getByRole("button", { name: /^Show/ }).textContent]).toEqual([10, "Firm 2 Data Engineer Rejected after applying", "Firm 15 Data Engineer Applied", "Show 6 more"]);
  await press("Show 6 more");
  expect([jobs().length, jobs().at(-1)]).toEqual([16, "Firm 9 Data Engineer Applied"]);
  // The whole list stays whole.
  await press("Applied (16 jobs)");
  expect(jobs().length).toBe(16);
});
it("keeps the order that the press found while jobs change, go and come back, and puts one that comes in where the order has it", async () => {
  const at = (name: string, stage: string, country = "CA") => went(name, ["applied", stage], { countryId: country });
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: [at("Clover Legal", "offer"), at("Fernway", "screening", "US"), at("Oakline", "screening"), at("Tidewater", "screening", "US"), at("Noru Bank", "rejected")] });
  const named = () => jobs().map((row) => row!.replace(" Data Engineer", ""));
  const put = (job: ReturnType<typeof app>) => act(() => db.doc(`applications/${job.id}`).set({ ...job })); // in another window
  await press("Applied (5 jobs)");
  expect(named()).toEqual(["Clover Legal Offer", "Fernway Screening", "Oakline Screening", "Tidewater Screening", "Noru Bank Rejected after applying"]);
  await put(at("Clover Legal", "withdrawn")); await put(at("Tidewater", "final", "US"));
  const changed = ["Clover Legal Withdrawn after applying", "Fernway Screening", "Oakline Screening", "Tidewater Final round", "Noru Bank Rejected after applying"];
  expect(named()).toEqual(changed);
  // Two come in. They stand where the order has them among the others as the press found those, and stay there too.
  await act(() => db.doc("companies/Sable").set({ id: "Sable", name: "Sable Media" })); await act(() => db.doc("companies/Quill").set({ id: "Quill", name: "Quill" }));
  await put({ ...at("Sable", "interviewing") }); await put({ ...at("Quill", "ghosted") });
  const all = ["Clover Legal Withdrawn after applying", "Sable Media Interviewing", "Fernway Screening", "Oakline Screening", "Tidewater Final round", "Noru Bank Rejected after applying", "Quill Ghosted after applying"];
  expect(named()).toEqual(all);
  await put({ ...at("Sable", "rejected") });
  expect(named()).toEqual(all.map((row) => row.replace("Sable Media Interviewing", "Sable Media Rejected after applying")));
  // What a filter takes away comes back to its place.
  const country = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value } });
  country("US");
  expect(named()).toEqual(["Fernway Screening", "Tidewater Final round"]);
  country("");
  expect(named()).toEqual(all.map((row) => row.replace("Sable Media Interviewing", "Sable Media Rejected after applying")));
  // The card has the order of now, and so has the list after the next press.
  const sorted = ["Tidewater Final round", "Fernway Screening", "Oakline Screening", "Clover Legal Withdrawn after applying", "Noru Bank Rejected after applying", "Quill Ghosted after applying", "Sable Media Rejected after applying"];
  point("Applied (7 jobs)"); await pass(200);
  expect(card()!.slice(1).map((row) => row!.replace(" Data Engineer |", ""))).toEqual(sorted);
  await press("Applied (7 jobs)");
  expect(named()).toEqual(sorted);
});
it("has the row of a job that its address opens, also behind the first ten, and gives no row the focus for that", async () => {
  for (const [name, there] of [["Firm 3", 10], ["Firm 4", 16]] as const) { // the tenth and the eleventh
    await openAt(now, { hash: `#/applications/${name.replace(" ", "-")}?view=flow`, apps: sixteen });
    expect([jobs().length, marked()]).toEqual([there, [`${name} Data Engineer Applied`]]);
    await leave();
    expect(document.activeElement).toBe(document.getElementById("main"));
    cleanup();
  }
});
it("has the jobs right below the heading, then the button for the rest, and then where they came from and went on to", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: Array.from({ length: 16 }, (_, i) => app(`Firm ${i}`, "applied")) });
  await press("Applied (16 jobs)"); // Added has nothing that its jobs came from
  const parts = Array.from(region("Applied (16 jobs)").querySelectorAll("h2, h3, ul, button"), (part) => part.getAttribute("aria-label") ?? (part.matches("ul") ? "" : part.textContent));
  expect(parts.filter(Boolean)).toEqual(["Applied (16 jobs)", "Hide job titles", "Jobs", "Show 6 more", "Came from", "Went on to"]);
});
const HIDE = "Hide job titles", SHOW = "Show job titles";
it("hides the titles of the jobs in the list and in the card, and keeps that for every box, start and visit in this browser", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  screen.getByRole("button", { name: HIDE }).focus();
  await press(HIDE);
  const all = ["Tallow Screening", "Pinegate Rejected after Screening", "Noru Bank Rejected after applying", "Fernway Applied", "Oakline Saved"];
  expect([jobs(), screen.getByRole("list", { name: "Jobs" }).className]).toEqual([all, "flow-jobs untitled"]);
  expect([document.activeElement, screen.queryByRole("button", { name: HIDE })]).toEqual([screen.getByRole("button", { name: SHOW }), null]);
  expect(screen.getByRole("link", { name: "Pinegate" }).getAttribute("href")).toBe("#/applications/Pinegate?view=flow"); // which still opens the job
  point("Screening (2 jobs)"); await pass(200);
  expect(card()).toEqual(["Screening 2 jobs", "Tallow | Screening", "Pinegate | Rejected after Screening"]);
  pointAway(); await pass(1000);
  await press("Rejected (2 jobs)");
  expect(jobs()).toEqual(["Pinegate after Screening", "Noru Bank after applying"]);
  await press("Applied"); await press("Applied (4 jobs)");
  expect(jobs()).toEqual(all.slice(0, 4));
  await press("Board view"); await press("Flow view");
  expect(jobs()).toEqual(all);
  expect(document.querySelector("main")!.textContent).not.toContain("Data Engineer");
  cleanup();
  await openAt(now, { hash: "#/applications?view=flow", apps });
  expect(jobs()).toEqual(all);
  await press(SHOW);
  expect([jobs()[0], screen.queryByRole("button", { name: SHOW })]).toEqual(["Tallow Data Engineer Screening", null]);
  cleanup();
  await openAt(now, { hash: "#/applications?view=flow", apps });
  expect(jobs()[0]).toBe("Tallow Data Engineer Screening");
});
it("hides them also in a browser that keeps nothing, for as long as the view is open", async () => {
  const refuse = () => { throw new DOMException("denied", "SecurityError"); };
  await openAt(now, { hash: "#/applications?view=flow", apps });
  vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
  await press(HIDE); await press("Rejected (2 jobs)");
  expect(jobs()).toEqual(["Pinegate after Screening", "Noru Bank after applying"]);
  await press("Board view"); await press("Flow view");
  expect(jobs()[0]).toBe("Tallow Data Engineer Screening");
});
it("changes nothing but the titles: the rows that are there, their order and the open one stay", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  await press("Show 6 more");
  await go("#/applications/Firm-2?view=flow"); await act(() => db.doc("applications/Firm-2").update({ statusId: "rejected" })); await leave();
  const before = jobs();
  await press(HIDE);
  expect(jobs()).toEqual(before.map((row) => row!.replace(" Data Engineer", "")));
  expect(before.length).toBe(16);
});
it("has no such button where there is no list", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [app("Oakline")] });
  await press("Applied"); // where nobody applied
  expect(screen.queryByRole("button", { name: HIDE })).toBeNull();
});
it("says why there is no flow", async () => {
  for (const [canEdit, text] of [[true, 'No applications match. Add one with "Add job".'], [false, "No applications match."]] as const) {
    await openAt(now, { hash: "#/applications?view=flow", canEdit });
    const empty = () => document.querySelector("main :is(.empty, .table-empty)")?.textContent;
    expect(empty()).toBe(text);
    await press("Table view");
    expect(empty()).toBe(text); cleanup();
  }
  for (const start of ["Applied", "How it started"]) {
    await openAt(now, { hash: "#/applications?view=flow", apps: [app("Oakline")] }); await press(start);
    expect(screen.getByText("None of these jobs was applied to.")).toBeTruthy(); cleanup();
  }
  await openAt(now, { hash: "#/applications?view=flow", apps, settings: withoutApplied });
  expect(screen.getByText("The flow starts from the stage Applied, and your open stages have none.")).toBeTruthy();
});
it("opens for a job that lost its company, its title and its stage", async () => {
  const odd = { ...app("Oakline", "gone"), companyId: "nobody", title: undefined, tags: null, activity: "x" } as unknown as ReturnType<typeof app>;
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: [odd] });
  await act(() => db.doc("companies/nobody").delete()); // `openAt` gives every job a company
  await press("Unknown status (1 job)");
  expect(panel("Unknown status (1 job)")).toEqual(["? ", "Added 1"]);
});

interface At { x: number; y: number; pointerType?: string; buttons?: number }
/** What a browser tells when the pointer comes there. jsdom has no events of a pointer, so these are made from those of a mouse. */
function moveTo(to: Element, { x, y, pointerType = "mouse", buttons = 0 }: At): void {
  const tell = (type: string, on: Element, relatedTarget?: Element) =>
    fireEvent(on, Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons, relatedTarget }), { pointerType }));
  const from = under;
  under = to;
  if (from !== to) { tell("pointerout", from, to); tell("pointerover", to, from); }
  tell("pointermove", to);
}
const box = (name: string) => screen.getByRole("button", { name });
/** Moves the pointer onto a box, each time to another place unless one is given. */
const point = (name: string, at: Partial<At> = {}) => moveTo(box(name), { x: 100 * boxes().indexOf(name) + 20, y: 20, ...at });
const pointAway = () => moveTo(document.querySelector(".flow-area")!, { x: 5, y: 900 });
/** What the card beside the pointer says, line by line, with a stroke before the stage of a job. Null while there is none. */
const card = () => {
  const el = document.querySelector(".flow-card");
  return el && Array.from(el.querySelectorAll("p, li"), (line) => (line.matches("li") ? Array.from(line.children, (part) => part.textContent).join(" | ") : line.textContent));
};
const [REJECTED, SCREENING] = [["Rejected 2 jobs", "Pinegate Data Engineer | after Screening", "Noru Bank Data Engineer | after applying"], ["Screening 2 jobs", "Tallow Data Engineer | Screening", "Pinegate Data Engineer | Rejected after Screening"]];

it("shows the jobs of a box on which the pointer rests, with the stage of each", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  point("Screening (2 jobs)"); await pass(100);
  expect(card()).toBeNull();
  await pass(100);
  expect(card()).toEqual(SCREENING);
  expect(document.querySelector(".flow-card")?.getAttribute("aria-hidden")).toBe("true");
  expect([region("Added (5 jobs)"), buttons().filter((b) => b.getAttribute("aria-pressed") === "true").length]).toEqual([expect.anything(), 1]); // nothing is chosen by it
});
it("waits until the pointer stands still, but not for a hand that trembles", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  for (const x of [220, 240, 260, 280]) { point("Applied (4 jobs)", { x }); await pass(100); }
  expect(card()).toBeNull();
  for (const x of [281, 279, 280]) { point("Applied (4 jobs)", { x }); await pass(20); }
  expect(card()?.[0]).toBe("Applied 4 jobs");
});
it("opens for a pointer that moves in steps of less than a pixel, as on a fine screen", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  // It came under the pointer, which rests: only the way that the pointer goes itself counts.
  point("Applied (4 jobs)", { x: 200, y: 50 }); fireEvent.scroll(document);
  point("Screening (2 jobs)", { x: 200, y: 50 }); await pass(1000);
  expect(card()).toBeNull();
  for (const x of [200.4, 200.8]) point("Screening (2 jobs)", { x, y: 50 });
  await pass(1000);
  expect(card()).toBeNull();
  point("Screening (2 jobs)", { x: 201.2, y: 50 }); await pass(200);
  expect(card()).toEqual(SCREENING);
});
it("leaves nothing behind on the window when the view closes, also while it waits", async () => {
  await openAt(now, { hash: "#/applications", apps });
  /** What the window listens to by now, and how many timers run. */
  const listeners = new Set<object>(), here = () => [listeners.size, vi.getTimerCount()];
  const [add, remove] = [window.addEventListener.bind(window), window.removeEventListener.bind(window)];
  vi.spyOn(window, "addEventListener").mockImplementation((type: string, then: EventListenerOrEventListenerObject, how?: boolean | AddEventListenerOptions) => {
    const one = { type, then };
    listeners.add(one);
    if (typeof how === "object") how.signal?.addEventListener("abort", () => listeners.delete(one));
    add(type, then, how);
  });
  vi.spyOn(window, "removeEventListener").mockImplementation((type: string, then: EventListenerOrEventListenerObject, how?: boolean | EventListenerOptions) => {
    for (const one of listeners) if ((one as { type: string }).type === type && (one as { then: unknown }).then === then) listeners.delete(one);
    remove(type, then, how);
  });
  const before = here();
  await press("Flow view");
  expect(listeners.size).toBeGreaterThan(before[0]);
  const [, timers] = here();
  point("Screening (2 jobs)"); await pass(100);
  expect(vi.getTimerCount()).toBe(timers + 1);
  await press("Table view");
  expect(here()).toEqual(before);
});
it("opens nothing on the way across the flow, and goes straight from one card to the next", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  for (const name of ["Added (5 jobs)", "Applied (4 jobs)", "Screening (2 jobs)"]) { point(name); await pass(100); expect(card()).toBeNull(); }
  await pass(100);
  expect(card()).toEqual(SCREENING);
  point("Rejected (2 jobs)");
  expect(card()).toEqual(REJECTED);
  pointAway(); // between two boxes is a gap
  expect(card()).toBeNull();
  await pass(30); point("Screening (2 jobs)");
  expect(card()).toEqual(SCREENING);
  pointAway(); await pass(1000); point("Rejected (2 jobs)");
  expect(card()).toBeNull();
  await pass(200);
  expect(card()).toEqual(REJECTED);
});
it("shows it for a pen, and not for a finger, the focus or a pointer that drags something", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  point("Applied (4 jobs)", { pointerType: "touch" }); act(() => box("Applied (4 jobs)").focus()); await pass(1000);
  expect(card()).toBeNull();
  point("Screening (2 jobs)", { buttons: 1 }); await pass(1000);
  expect(card()).toBeNull();
  point("Rejected (2 jobs)", { pointerType: "pen" }); await pass(200);
  expect(card()).toEqual(REJECTED);
});
it("has the jobs in progress first, the furthest stage on top, then the closed ones by the stage before their end, and those that wait at Applied below them", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [
    went("Tidewater", ["applied", "rejected"]), went("Clover Legal", ["applied", "interviewing", "rejected"]), went("Sable Media", ["applied", "offer", "accepted"]), app("Quill", "applied"),
    went("Oakline", ["applied", "screening"]), went("fernway", ["applied", "screening"]), went("Noru Bank", ["applied", "offer", "applied"]), went("Sample Bank", ["applied", "interviewing", "withdrawn"]),
  ] });
  point("Applied (8 jobs)"); await pass(200);
  expect(card()).toEqual(["Applied 8 jobs", ...[
    "fernway Data Engineer | Screening", "Oakline Data Engineer | Screening",
    "Sable Media Data Engineer | Accepted", "Clover Legal Data Engineer | Rejected after Interviewing", "Sample Bank Data Engineer | Withdrawn after Interviewing", "Tidewater Data Engineer | Rejected after applying",
    "Noru Bank Data Engineer | Applied", "Quill Data Engineer | Applied", // where a job is now, and not where it was once
  ]]);
  point("Accepted (1 job)");
  expect(card()).toEqual(["Accepted 1 job", "Sable Media Data Engineer"]);
});
it("says of a closed job which stage came before its end, and has them in the order of those stages", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [
    went("Oakline", ["applied", "oa", "screening", "withdrawn"]), went("Tallow", ["applied", "oa", "rejected"]), went("Fernway", ["applied", "screening", "rejected"]), went("Quill", ["applied", "ghosted"]),
    went("Noru Bank", ["saved", "withdrawn"]), went("Clover Legal", ["saved", "screening", "rejected"], { channelId: "recruiter-inbound" }), went("Sable Media", ["applied", "offer", "accepted"]), app("Tidewater"),
  ] });
  await press("Added (8 jobs)");
  const named = () => jobs().map((row) => row!.replace(" Data Engineer", ""));
  // The one that went on from the test to a call stands with the calls, where its last band begins.
  expect(named()).toEqual(["Sable Media Accepted", "Tallow Rejected after Online assessment", "Clover Legal Rejected after Screening", "Fernway Rejected after Screening", "Oakline Withdrawn after Screening",
    "Quill Ghosted after applying", "Noru Bank Withdrawn before applying", "Tidewater Saved"]);
  await press("Rejected (3 jobs)");
  expect(named()).toEqual(["Tallow after Online assessment", "Clover Legal after Screening", "Fernway after Screening"]);
  await press("Withdrawn (2 jobs)");
  expect(named()).toEqual(["Oakline after Screening", "Noru Bank before applying"]);
  await press("Accepted (1 job)");
  expect(named()).toEqual(["Sable Media"]);
});
it("opens with every job, so that one to which a recruiter wrote first is there too", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...apps, went("Sable Media", ["saved", "screening", "rejected"], { channelId: "recruiter-inbound" })] });
  expect([region("Added (6 jobs)"), jobs()]).toEqual([expect.anything(), [
    "Tallow Data Engineer Screening", "Pinegate Data Engineer Rejected after Screening", "Sable Media Data Engineer Rejected after Screening",
    "Noru Bank Data Engineer Rejected after applying", "Fernway Data Engineer Applied", "Oakline Data Engineer Saved",
  ]]);
  await press("Applied"); // the start, which has no box for that one
  expect([region("Applied (4 jobs)"), jobs().some((row) => row!.startsWith("Sable Media"))]).toEqual([expect.anything(), false]);
});
/** So many jobs that got past Applied, half of them closed since, and so many that did not. */
const mixed = (past: number, others: number) => [
  ...Array.from({ length: past }, (_, i) => went(`Past ${String(i).padStart(2, "0")}`, i % 2 ? ["applied", "screening"] : ["applied", "screening", "rejected"])),
  ...Array.from({ length: others }, (_, i) => (i % 2 ? app(`Other ${i}`, "applied") : went(`Other ${i}`, ["applied", "rejected"]))),
];
it.each([[13, 40, 13, "Show 40 more"], [4, 40, 10, "Show 34 more"], [0, 40, 10, "Show 30 more"], [13, 6, 13, "Show 6 more"], [13, 5, 18, undefined], [40, 0, 40, undefined], [40, 6, 40, "Show 6 more"]])(
  "with %i jobs past Applied and %i others it shows %i of them at once", async (past, others, there, text) => {
    await openAt(now, { hash: "#/applications?view=flow", apps: mixed(past, others) });
    const more = () => screen.queryByRole("button", { name: /^Show/ })?.textContent, isPast = (row: string | null) => row!.startsWith("Past");
    expect([jobs().length, more(), jobs().filter(isPast).length]).toEqual([there, text, Math.min(past, there)]); // and none of them below the button
    if (!text) return;
    await press(text);
    expect([jobs().length, more(), document.activeElement]).toEqual([past + others, undefined, screen.getByRole("list", { name: "Jobs" }).querySelectorAll("a")[there]]);
  });
it("shows as many of them when the others are gone, by a filter or because the last one is deleted", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: [...mixed(18, 0).map((a) => ({ ...a, countryId: "US" })), ...mixed(0, 1)] });
  expect(jobs().length).toBe(19);
  const country = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value } });
  country("US");
  expect([region("Added (18 jobs)"), jobs().length]).toEqual([expect.anything(), 18]);
  country(""); await act(() => db.doc("applications/Other-0").delete());
  expect([region("Added (18 jobs)"), jobs().length]).toEqual([expect.anything(), 18]);
});
it("counts accepted jobs among those that got past Applied, as the first that are closed", async () => {
  const accepted = Array.from({ length: 12 }, (_, i) => went(`Taken ${String(i).padStart(2, "0")}`, ["applied", "offer", "accepted"]));
  await openAt(now, { hash: "#/applications?view=flow", apps: [...mixed(0, 30), ...accepted] });
  expect(jobs()).toEqual(accepted.map(({ id }) => `${id.replace("-", " ")} Data Engineer Accepted`));
});
it("leaves the others behind the button when one is opened that is there already, also below the tenth row", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: mixed(13, 40) });
  expect(jobs()[12]).toBe("Past 12 Data Engineer Rejected after Screening");
  await go("#/applications/Past-12?view=flow");
  expect([jobs().length, marked()]).toEqual([13, ["Past 12 Data Engineer Rejected after Screening"]]);
});
it("brings up a job from behind the button that gets past Applied meanwhile, and moves none that is there already", async () => {
  const waiting = Array.from({ length: 30 }, (_, i) => app(`Wait ${String(i).padStart(2, "0")}`, "applied"));
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: [...mixed(3, 0), ...waiting] });
  const before = jobs(), called = (row: string | null) => row!.replace("Applied", "Screening");
  const call = (name: string) => act(async () => { // in another window, or by the daily check of the mail
    const { id, ...data } = went(name, ["applied", "screening"]);
    await db.doc(`applications/${id}`).set(data);
  });
  expect([before.length, before[9], screen.getByRole("button", { name: /^Show/ }).textContent]).toEqual([10, "Wait 06 Data Engineer Applied", "Show 23 more"]);
  await call("Wait 20");
  expect(jobs()).toEqual([before[0], "Wait 20 Data Engineer Screening", ...before.slice(1, 9)]);
  await call("Wait 05"); // which is there
  expect(jobs()).toEqual([before[0], "Wait 20 Data Engineer Screening", ...before.slice(1, 8), called(before[8])]);
  await press("Added (33 jobs)");
  expect(jobs().slice(0, 3)).toEqual([before[0], "Wait 05 Data Engineer Screening", "Wait 20 Data Engineer Screening"]);
});
it("keeps a job that moved on where it stands, also as others come up above it, and unfolds nothing for it", async () => {
  const waiting = Array.from({ length: 30 }, (_, i) => app(`Wait ${String(i).padStart(2, "0")}`, "applied"));
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: waiting });
  const call = (name: string) => act(async () => { const { id, ...data } = went(name, ["applied", "screening"]); await db.doc(`applications/${id}`).set(data); });
  const more = () => screen.getByRole("button", { name: /^Show \d/ }).textContent, before = jobs(), moved = "Wait 09 Data Engineer Screening";
  await go("#/applications/Wait-09?view=flow"); await call("Wait 09"); await leave();
  expect([jobs(), more()]).toEqual([[...before.slice(0, 9), moved], "Show 20 more"]);
  await call("Wait 20"); // from behind the button
  expect([jobs(), more()]).toEqual([["Wait 20 Data Engineer Screening", ...before.slice(0, 9), moved], "Show 19 more"]);
  await act(() => db.doc("companies/Aster").set({ id: "Aster", name: "Aster" })); await call("Aster"); // which is new
  expect([jobs(), more()]).toEqual([["Aster Data Engineer Screening", "Wait 20 Data Engineer Screening", ...before.slice(0, 9), moved], "Show 19 more"]);
  await press("Added (31 jobs)");
  expect([jobs().slice(0, 4), more()]).toEqual([["Aster Data Engineer Screening", moved, "Wait 20 Data Engineer Screening", before[0]], "Show 21 more"]);
});
it("whatever comes in, moves on or goes: hides no job past Applied, doubles none, and swaps no two that stay on the page", async () => {
  const WAYS = [["applied"], ["applied", "screening"], ["applied", "screening", "rejected"], ["applied", "rejected"], ["saved"], ["applied", "offer", "accepted"]];
  for (let seed = 1; seed <= 6; seed += 1) {
    let x = seed * 7919;
    const any = (n: number) => { x = (x * 48271) % 2147483647; return x % n; }, stand = new Map<string, number>();
    const made = (name: string) => { const way = any(WAYS.length); stand.set(name, way); return went(name, WAYS[way] as string[]); };
    const db = await openAt(now, { hash: "#/applications?view=flow", apps: Array.from({ length: 8 + any(20) }, (_, i) => made(`Firm ${i}`)) });
    const names = () => jobs().map((row) => row!.split(" Data")[0]);
    let shown = names();
    for (let step = 0; step < 14; step += 1) {
      const known = [...stand.keys()], name = any(4) ? known[any(known.length)] : `New ${step}`;
      if (any(6) === 0 && known.includes(name)) { stand.delete(name); await act(() => db.doc(`applications/${name.replace(" ", "-")}`).delete()); }
      else await act(async () => {
        const { id, ...data } = made(name);
        await db.doc(`companies/${id}`).set({ id, name }); await db.doc(`applications/${id}`).set(data);
      });
      const next = names(), what = `seed ${seed}, step ${step}, ${name}`, hidden = [...stand.keys()].filter((one) => !next.includes(one));
      expect([new Set(next).size, next.filter((one) => !stand.has(one))], what).toEqual([next.length, []]);
      expect(hidden.filter((one) => [1, 2, 5].includes(stand.get(one)!)), what).toEqual([]);
      expect(hidden.length === 0 || (hidden.length > 5 && next.length >= 10), what).toBe(true);
      expect(next.filter((one) => shown.includes(one)), what).toEqual(shown.filter((one) => next.includes(one)));
      shown = next;
    }
    cleanup();
  }
});
it("keeps the focus on the button for the titles as another box takes the place of the chosen one", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Screening (2 jobs)");
  screen.getByRole("button", { name: "Hide job titles" }).focus(); await press("Hide job titles");
  for (const id of ["Pinegate", "Tallow"]) await act(() => db.doc(`applications/${id}`).delete());
  expect([region("Added (3 jobs)"), document.activeElement]).toEqual([expect.anything(), screen.getByRole("button", { name: "Show job titles" })]);
});
it("hides none of them where a stage and then a job come in from another window", async () => {
  const past = Array.from({ length: 12 }, (_, i) => went(`Past ${i}`, ["applied", "screening", "rejected"]));
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: [...past, ...mixed(0, 20)] });
  await act(() => db.doc(SETTINGS_PATH).set({ ...stages((list) => [{ id: "own", label: "Shortlist", group: "open", stageRank: 1.5, color: "gray" }, ...list]) }));
  const { id, ...data } = went("Aaa", ["applied", "rejected"]);
  await act(() => db.doc(`applications/${id}`).set(data));
  expect(jobs().filter((row) => row!.startsWith("Past")).length).toBe(12);
});
it("shows one that rises also where it finds no place among the first, since a stage was taken away meanwhile", async () => {
  const gone = Array.from({ length: 14 }, (_, i) => went(`Gone ${i}`, ["applied", "rejected"])), waiting = Array.from({ length: 20 }, (_, i) => app(`Wait ${i}`, "applied"));
  const db = await openAt(now, { hash: "#/applications?view=flow", apps: [...gone, ...waiting, app("Zinnia", "applied")] });
  await act(() => db.doc(SETTINGS_PATH).set({ ...stages((list) => list.filter(({ id }) => id !== "preparing")) }));
  const { id, ...data } = went("Zinnia", ["applied", "screening", "rejected"]);
  await act(() => db.doc(`applications/${id}`).set(data));
  expect(jobs()).toContain("Zinnia Data Engineer Rejected after Screening");
  await press("Added (35 jobs)");
  expect([jobs().length, jobs()[0]]).toEqual([10, "Zinnia Data Engineer Rejected after Screening"]);
});
it("keeps as many there while the open job is put back to Applied, until the next press", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: mixed(13, 40) });
  const before = jobs();
  await act(async () => screen.getByRole("link", { name: "Past 01 Data Engineer" }).focus()); await go("#/applications/Past-01?view=flow");
  fireEvent.change(screen.getByRole("combobox", { name: "Application status" }), { target: { value: "applied" } }); await pass(0);
  expect(jobs()).toEqual(before.map((row) => row!.replace("Past 01 Data Engineer Screening", "Past 01 Data Engineer Applied")));
  await press("Close"); await press("Added (53 jobs)");
  expect([jobs().length, screen.getByRole("button", { name: /^Show/ }).textContent]).toEqual([12, "Show 41 more"]);
});
it("keeps the jobs of two open stages with one rank apart", async () => {
  const twice = stages((list) => [...list, { id: "chat", label: "Coffee chat", group: "open", stageRank: 4 }]);
  await openAt(now, { hash: "#/applications?view=flow", settings: twice, apps: [went("Fernway", ["applied", "chat"]), went("Noru Bank", ["applied", "screening"]), went("Oakline", ["applied", "chat"]), went("Tidewater", ["applied", "screening"]), went("Clover Legal", ["applied", "screening"])] });
  expect(jobs()).toEqual(["Fernway Data Engineer Coffee chat", "Oakline Data Engineer Coffee chat", "Clover Legal Data Engineer Screening", "Noru Bank Data Engineer Screening", "Tidewater Data Engineer Screening"]);
});
it("has an own stage of the rank of Applied among those that wait, whatever the two are called", async () => {
  const own = stages((list) => [...list.map((s) => (s.id === "applied" ? { ...s, label: "Sent" } : s)), { id: "queue", label: "In their queue", group: "open", stageRank: 3 }]);
  await openAt(now, { hash: "#/applications?view=flow", settings: own, apps: [app("Quill", "applied"), went("Fernway", ["applied", "queue"]), went("Tidewater", ["applied", "rejected"]), went("Oakline", ["applied", "screening"])] });
  expect(jobs()).toEqual(["Oakline Data Engineer Screening", "Tidewater Data Engineer Rejected after applying", "Fernway Data Engineer In their queue", "Quill Data Engineer Sent"]);
});
it("has the jobs of each box in one order in its card and in the list", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [
    went("Tidewater", ["applied", "rejected"]), went("Clover Legal", ["applied", "interviewing", "rejected"]), went("Sable Media", ["applied", "offer", "accepted"]), app("Quill", "applied"),
    went("Oakline", ["applied", "screening"]), went("fernway", ["applied", "screening"]), went("Noru Bank", ["applied", "screening", "rejected"]), app("Sample Bank"),
  ] });
  for (const name of boxes()) {
    pointAway(); await pass(1000); point(name!); await pass(200);
    const inCard = card()!.slice(1).map((line) => line!.replace(" | ", " "));
    await press(name!);
    expect([name, jobs()]).toEqual([name, inCard]);
  }
  await press("Added (8 jobs)");
  expect(jobs()).toEqual(["fernway Data Engineer Screening", "Oakline Data Engineer Screening",
    "Sable Media Data Engineer Accepted", "Clover Legal Data Engineer Rejected after Interviewing", "Noru Bank Data Engineer Rejected after Screening", "Tidewater Data Engineer Rejected after applying",
    "Quill Data Engineer Applied", "Sample Bank Data Engineer Saved"]);
});
it("names eight jobs, and says how many more there are", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: Array.from({ length: 9 }, (_, i) => app(`Firm ${i}`, "applied", { countryId: i < 8 ? "US" : "CA" })) });
  point("Added (9 jobs)"); await pass(200);
  expect(card()).toEqual(["Added 9 jobs", ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `Firm ${i} Data Engineer | Applied`), "and 1 more. Click for the list."]);
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect(card()).toEqual(["Added 8 jobs", ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `Firm ${i} Data Engineer | Applied`)]);
});
it("opens for a job that lost its company, its title and its stage, and calls a box as the part below does", async () => {
  const twice = stages((list) => [...list.map((s) => (s.id === "interviewing" ? { ...s, label: "Interview" } : s)), { id: "own6", label: "Interview", group: "open", stageRank: 6, color: "green" }]);
  const odd = { ...app("Oakline", "gone"), companyId: "nobody", title: undefined, tags: null, activity: "x" } as unknown as ReturnType<typeof app>;
  const db = await openAt(now, { hash: "#/applications?view=flow", settings: twice, apps: [odd, went("Fernway", ["applied", "interviewing"]), went("Tidewater", ["applied", "own6"])] });
  await act(() => db.doc("companies/nobody").delete());
  point("Added (3 jobs)"); await pass(200);
  expect(card()).toEqual(["Added 3 jobs", "Fernway Data Engineer | Interview", "Tidewater Data Engineer | Interview", "?  | gone"]);
  point("Unknown status (1 job)");
  expect(card()).toEqual(["Unknown status 1 job", "? "]);
  point("Interview (own6) (1 job)");
  expect(card()?.[0]).toBe("Interview (own6) 1 job");
});

/** Where things are in a window, in pixels, since jsdom has no layout. */
interface Edges { left: number; right: number; top: number; bottom: number }
/** Gives every box the same made-up place, and the card a height: 24 for each job and 52 for the rest, with 24 more for a last line, and
 * with `more` in a card of that width. */
function layOut(window: { width: number; height: number; bar?: number }, place: { left: number; top: number; tall?: number; lines?: number }, more: (width: number) => number = () => 0): { name: Edges } {
  vi.stubGlobal("innerHeight", window.height);
  const of = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => "" });
  const { left, top, tall = 44, lines = 1 } = place, name = of(left + 12, top, 112, 21 + 15 * lines);
  const isCard = (el: Element) => el.matches(".flow-card");
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(window.width);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return isCard(this) ? Math.min(420, window.width - 16, parseFloat(this.style.width) || Infinity) : 0; });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches(".flow-card li") ? 24 : isCard(this) ? 28 + 24 * this.querySelectorAll("p, li").length + more(this.offsetWidth) : 0;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) { return this.matches(".flow-words") ? name : this.matches(".flow-box") ? of(left, top, 126, tall) : of(0, 0, 0, 0); });
  document.documentElement.style.scrollPaddingBottom = window.bar ? `${window.bar}px` : "";
  return { name };
}
/** Where the card is, from what its styles and its size say. */
function placeOfCard(): Edges {
  const el = document.querySelector<HTMLElement>(".flow-card")!, { left, top, bottom, visibility } = el.style;
  expect(visibility).toBe("");
  const from = top === "" ? window.innerHeight - parseFloat(bottom) - el.offsetHeight : parseFloat(top);
  return { left: parseFloat(left), right: parseFloat(left) + el.offsetWidth, top: from, bottom: from + el.offsetHeight };
}
const many = Array.from({ length: 12 }, (_, i) => app(`Firm ${i}`, "applied"));
afterEach(() => { document.documentElement.style.scrollPaddingBottom = ""; Reflect.deleteProperty(document, "scrollingElement"); });

it("stands below the name and the number of a box, in a tall one below the pointer, and stays there while the pointer moves within the box", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { name } = layOut({ width: 1440, height: 900 }, { left: 300, top: 200, tall: 260, lines: 2 });
  point("Applied (12 jobs)", { x: 320, y: 205 }); await pass(200);
  const first = placeOfCard();
  expect(first).toMatchObject({ left: 314, top: name.bottom + 6 });
  point("Applied (12 jobs)", { x: 400, y: 430 }); await pass(1000);
  expect(placeOfCard()).toEqual(first);
  pointAway(); point("Added (12 jobs)", { x: 320, y: 430 });
  expect(placeOfCard()).toMatchObject({ left: 314, top: 450 }); // under the hand that points
});
it("lies wholly in the window and never on the name or the number, wherever the box is", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const applied = box("Applied (12 jobs)"), outside: unknown[] = []; // looked up once: that takes longer than all the rest
  // The last three are those of a larger window at 200% and at 175%.
  for (const [width, height, bar] of [[1440, 900, 0], [800, 600, 0], [390, 844, 60], [1366, 500, 0], [390, 500, 60], [720, 350, 60], [720, 390, 60], [823, 400, 0]]) {
    for (const left of [-60, width / 2 - 63, width - 130]) for (const top of [-30, 10, height / 2, height - bar - 60]) for (const [tall, down] of [[44, 40], [260, 130], [260, 250]]) {
      vi.restoreAllMocks();
      const { name } = layOut({ width, height, bar }, { left, top, tall });
      const y = Math.min(top + down, height - 1);
      pointAway(); await pass(1000); moveTo(applied, { x: left + 70, y }); await pass(200);
      const is = placeOfCard(), lines = card()!;
      const isIn = is.left >= 8 && is.right <= width - 8 && is.top >= 8 && is.bottom <= height - bar - 8;
      const isClear = is.top >= Math.max(name.bottom, y) || is.bottom <= top || is.left >= left + 126 || is.right <= left;
      const named = lines.length - 2;
      if (!isIn || !isClear || named < 1 || lines.at(-1) !== `and ${12 - named} more. Click for the list.`) outside.push({ width, height, left, top, tall, y, is, lines: lines.length });
    }
  }
  expect(outside).toEqual([]);
});
it("moves to the left at the right edge, stands above where there is no room below, and names fewer jobs where there is none above either", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const show = async (window: Parameters<typeof layOut>[0], place: Parameters<typeof layOut>[1], y: number) => {
    vi.restoreAllMocks(); layOut(window, place);
    pointAway(); await pass(1000); point("Applied (12 jobs)", { x: place.left + 20, y }); await pass(200);
    return { ...placeOfCard(), jobs: card()!.length - 2 };
  };
  expect(await show({ width: 1440, height: 900 }, { left: 1300, top: 200 }, 210)).toMatchObject({ right: 1432, jobs: 8 });
  expect(await show({ width: 1440, height: 900 }, { left: 300, top: 500 }, 510)).toMatchObject({ top: 542, jobs: 8 }); // below as long as there is room, also with more above
  expect(await show({ width: 1440, height: 900 }, { left: 300, top: 800 }, 810)).toMatchObject({ bottom: 794, jobs: 8 });
  expect(await show({ width: 1440, height: 640 }, { left: 300, top: 200, tall: 260 }, 400)).toMatchObject({ top: 420, jobs: 5 }); // eight take 268, and there are 212 below and 186 above
  expect(await show({ width: 1440, height: 640 }, { left: 300, top: 200, tall: 260 }, 440)).toMatchObject({ bottom: 194, jobs: 4 }); // and here 172 below
  expect(await show({ width: 1440, height: 500 }, { left: 300, top: 250 }, 260)).toMatchObject({ bottom: 244, jobs: 6 });
});
it("stands beside the box where the window is too low for one job below and above it, on the side with more room, and no wider than that", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...many, ...["Oakline", "Quill"].map((name) => app(name, "screening"))] });
  const show = async (name: string, left: number, y: number, height = 350, top = 40) => {
    vi.restoreAllMocks(); layOut({ width: 720, height, bar: 57 }, { left, top, tall: 260 });
    pointAway(); await pass(1000); point(name, { x: left + 20, y }); await pass(200);
    return { ...placeOfCard(), jobs: card()!.filter((line) => line!.includes(" | ")).length };
  };
  const all = "Applied (14 jobs)", high = { top: 17, bottom: 285, jobs: 8 }; // as low as it can be, above the bar of the phone layout
  expect(await show(all, 100, 200)).toEqual({ left: 232, right: 652, ...high });
  expect(await show(all, 280, 200)).toEqual({ left: 412, right: 712, ...high });
  expect(await show(all, 300, 200)).toEqual({ left: 8, right: 294, ...high });
  expect(await show(all, 560, 200)).toEqual({ left: 134, right: 554, ...high });
  expect(await show("Screening (2 jobs)", 100, 180)).toEqual({ left: 232, right: 652, top: 180, bottom: 280, jobs: 2 }); // level with the pointer
  expect(await show("Screening (2 jobs)", 100, 3, 200, -2)).toEqual({ left: 232, right: 652, top: 8, bottom: 108, jobs: 2 }); // but not at the very edge
  expect(await show(all, 100, 60, 240)).toEqual({ left: 232, right: 652, top: 27, bottom: 175, jobs: 3 }); // and with as many jobs as fit there
});
it("opens none where there is no room for one job on any side, until there is", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...many, app("Oakline", "applied", { countryId: "US" })] });
  for (const [window, left, y] of [[{ width: 390, height: 260, bar: 60 }, 130, 95], [{ width: 720, height: 150, bar: 57 }, 100, 60]] as const) {
    vi.restoreAllMocks(); layOut(window, { left, top: 20, tall: 200 });
    pointAway(); await pass(1000); point("Applied (13 jobs)", { x: left + 20, y }); await pass(1000);
    expect([window.width, card()]).toEqual([window.width, null]);
  }
  vi.restoreAllMocks(); layOut({ width: 390, height: 260, bar: 60 }, { left: 130, top: 20, tall: 200 });
  pointAway(); await pass(1000); point("Applied (13 jobs)", { x: 150, y: 95 }); await pass(200);
  expect(card()).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } }); // one job alone needs no last line
  expect([card(), placeOfCard()]).toEqual([["Applied 1 job", "Oakline Data Engineer | Applied"], expect.objectContaining({ top: 115, bottom: 191 })]);
});
it("opens the next card at once only where the box before really had one", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...many, app("Oakline", "screening")] });
  layOut({ width: 390, height: 260, bar: 60 }, { left: 130, top: 20, tall: 200 });
  const [all, one] = ["Applied (13 jobs)", "Screening (1 job)"];
  point(all, { x: 150, y: 95 }); await pass(1000);
  expect(card()).toBeNull();
  point(one, { x: 160, y: 95 });
  expect(card()).toBeNull();
  await pass(100);
  expect(card()).toBeNull();
  await pass(100);
  expect(card()?.[0]).toBe("Screening 1 job");
  // From that card over a box without room for one, and on: the box before had none.
  point(all, { x: 150, y: 95 }); point(one, { x: 160, y: 95 });
  expect(card()).toBeNull();
  await pass(200);
  expect(card()?.[0]).toBe("Screening 1 job");
});
it("counts the second line that a long name takes in a narrow card, so that the last job is in the window", async () => {
  const long = stages((list) => list.map((s) => (s.id === "applied" ? { ...s, label: "Sent through the page of the company" } : s)));
  await openAt(now, { hash: "#/applications?view=flow", settings: long, apps: many });
  const show = async (lines: number, height: number) => {
    vi.restoreAllMocks(); layOut({ width: 720, height, bar: 57 }, { left: 280, top: 20, tall: 260 }, (wide) => (wide < 420 ? 18 * (lines - 1) : 0));
    pointAway(); await pass(1000); point("Sent through the page of the company (12 jobs)", { x: 300, y: 140 }); await pass(200);
    const { top, bottom } = placeOfCard();
    return { isIn: top >= 8 && bottom <= height - 57 - 8, jobs: card()!.filter((line) => line!.includes(" | ")).length };
  };
  expect(await show(1, 300)).toEqual({ isIn: true, jobs: 6 });
  expect(await show(2, 300)).toEqual({ isIn: true, jobs: 5 });
});
it("names fewer of eight jobs too where the window is that low, and all of seven that have room", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [...many.slice(0, 7), app("Oakline", "applied", { countryId: "US" })] });
  layOut({ width: 1440, height: 500 }, { left: 300, top: 230 });
  point("Applied (8 jobs)", { x: 320, y: 240 }); await pass(200);
  const { top, bottom } = placeOfCard();
  expect([top >= 8 && bottom <= 492, card()?.length, card()?.at(-1)]).toEqual([true, 8, "and 2 more. Click for the list."]);
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "CA" } });
  expect([card()?.length, card()?.at(-1)]).toEqual([8, "Firm 6 Data Engineer | Applied"]);
});
it("goes when the pointer leaves the box, and with whatever makes it stand wrong", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const open = async () => { pointAway(); await pass(1000); point("Screening (2 jobs)"); await pass(200); expect(card()).toEqual(SCREENING); };
  const closings: [string, () => void][] = [
    ["leaves", pointAway], ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })], ["the page", () => fireEvent.scroll(document)],
    ["the flow", () => fireEvent.scroll(document.querySelector(".flow")!)], ["another window", () => fireEvent.blur(window)], ["another size", () => fireEvent(window, new Event("resize"))],
    ["a press", () => fireEvent.click(box("Screening (2 jobs)"))],
  ];
  for (const [name, close] of closings) {
    await open(); close();
    expect([name, card()]).toEqual([name, null]);
    pointAway(); await pass(1000); point("Screening (2 jobs)"); await pass(100); close(); await pass(1000); // and while it waits
    expect([name, card()]).toEqual([name, null]);
  }
  await open();
  fireEvent.keyDown(document.body, { key: "a" }); act(() => box("Applied (4 jobs)").focus()); act(() => box("Applied (4 jobs)").blur()); // only the window counts
  expect(card()).toEqual(SCREENING);
});
it("stays when something in it scrolls, as Safari tells of a long name in Hebrew or Arabic that is cut off", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  point("Screening (2 jobs)"); await pass(200);
  for (const part of document.querySelectorAll(".flow-card, .flow-card *")) fireEvent.scroll(part);
  expect(card()).toEqual(SCREENING);
});
it("stays away after a press or Escape until the pointer has left the box", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const name = "Screening (2 jobs)";
  for (const go of [() => { fireEvent.mouseDown(box(name)); fireEvent.mouseUp(box(name)); fireEvent.click(box(name)); }, () => { fireEvent.keyDown(document.body, { key: "Escape" }); }]) {
    pointAway(); await pass(1000); point(name); await pass(200);
    expect(card()).toEqual(SCREENING);
    go();
    for (const x of [350, 370, 390]) { point(name, { x }); await pass(1000); }
    expect(card()).toBeNull();
    pointAway(); point(name);
    expect(card()).toBeNull(); // none was open, so it waits again
    await pass(200);
    expect(card()).toEqual(SCREENING);
  }
});
it("opens none while a button is held down on the box", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  point("Screening (2 jobs)"); await pass(100);
  fireEvent.mouseDown(box("Screening (2 jobs)")); await pass(1000);
  expect(card()).toBeNull();
  fireEvent.mouseUp(box("Screening (2 jobs)")); pointAway(); point("Screening (2 jobs)"); await pass(200);
  expect(card()).toEqual(SCREENING);
});
it("opens none by itself when the page moves under a pointer that rests, as Safari tells of that", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  point("Screening (2 jobs)", { x: 300, y: 50 }); await pass(200);
  fireEvent.scroll(document);
  point("Rejected (2 jobs)", { x: 300, y: 50 }); await pass(1000);
  expect(card()).toBeNull();
  point("Rejected (2 jobs)", { x: 301, y: 50 }); await pass(200);
  expect(card()).toEqual(REJECTED);
});
it("goes with its box, and does not come back with it", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const country = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value } });
  point("Rejected (2 jobs)"); await pass(200);
  expect(card()).toEqual(REJECTED);
  country("US");
  expect([card(), boxes()]).toEqual([null, ["Added (1 job)", "Applied (1 job)", "Screening (1 job)"]]);
  country(""); await pass(1000);
  expect([card(), boxes().length]).toEqual([null, 6]);
});
it("follows a job that changes its stage while it is open", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps });
  point("Applied (4 jobs)"); await pass(200);
  expect(card()).toEqual(["Applied 4 jobs", "Tallow Data Engineer | Screening", "Pinegate Data Engineer | Rejected after Screening", "Noru Bank Data Engineer | Rejected after applying", "Fernway Data Engineer | Applied"]);
  await act(() => db.doc("applications/Fernway").set({ ...went("Fernway", ["applied", "offer"]) })); // in another window
  expect(card()).toEqual(["Applied 4 jobs", "Fernway Data Engineer | Offer", "Tallow Data Engineer | Screening", "Pinegate Data Engineer | Rejected after Screening", "Noru Bank Data Engineer | Rejected after applying"]);
  await act(() => db.doc(SETTINGS_PATH).set({ ...settings, ...stages((list) => list.map((s) => (s.id === "offer" ? { ...s, label: "They want me" } : s))) }));
  expect(card()?.[1]).toBe("Fernway Data Engineer | They want me");
});

/** The page in a window of that height, in pixels, since jsdom has no layout: the chosen box begins that far down, the heading below the flow
 * at 640, in a row with a button that begins at 630, and the jobs at 672 with 36 for each. Somebody has scrolled there already, by 100. `moves`: how far it is moved up after that, and
 * how. `inSight`: what the window shows then, above the bar of a phone. `isSlow`: it is not there at once where it glides, but goes only as
 * far as the test lets it, with `glide`. */
function lay({ height, box, bar = 0, isSlow = false }: { height: number; box: number; bar?: number; isSlow?: boolean }) {
  const moves: { by: number; behavior?: ScrollBehavior }[] = [];
  const page = { scrollTop: 100, scrollTo({ top, behavior }: ScrollToOptions) { moves.push({ by: top! - page.scrollTop, behavior }); if (!isSlow || behavior !== "smooth") page.scrollTop = top!; } };
  const glide = (by: number) => { page.scrollTop += by; fireEvent.scroll(document, { bubbles: true }); }; // that of the page goes on to the window
  Object.defineProperty(document, "scrollingElement", { value: page, configurable: true });
  vi.stubGlobal("innerHeight", height);
  document.documentElement.style.scrollPaddingBottom = bar ? `${bar}px` : "";
  const of = (el: Element): [top: number, height: number] => {
    if (el.matches('.flow-box[aria-pressed="true"]')) return [box, 44];
    if (el.matches(".flow-heading")) return [630, 44];
    if (el.matches(".flow-panel h2")) return [640, 24];
    if (el.matches(".flow-jobs")) return [672, 36 * el.children.length];
    return el.matches(".flow-jobs li") ? [672 + 36 * Array.from(el.parentElement!.children).indexOf(el), 36] : [0, 0];
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [from, height] = of(this), top = from - (page.scrollTop - 100);
    return { left: 0, right: 0, width: 0, x: 0, top, y: top, bottom: top + height, height, toJSON: () => "" };
  });
  const isSeen = (el: Element) => { const { top, bottom } = el.getBoundingClientRect(); return top >= 0 && bottom <= height - bar; };
  const inSight = () => ({
    box: isSeen(document.querySelector('.flow-box[aria-pressed="true"]')!), heading: isSeen(document.querySelector(".flow-heading")!), jobs: Array.from(document.querySelectorAll(".flow-jobs li")).filter(isSeen).length,
  });
  return { moves, inSight, glide };
}
/** Presses the box with these jobs in such a window. */
async function pressIn(at: Parameters<typeof lay>[0], count = 12) {
  await openAt(now, { hash: "#/applications?view=flow", apps: many.slice(0, count) });
  const { moves, inSight } = lay(at);
  await press(`Applied (${count} jobs)`);
  const seen = { by: moves.reduce((sum, { by }) => sum + by, 0), ...inSight() };
  cleanup(); vi.restoreAllMocks();
  return seen;
}
it("moves the page up after a press until the jobs are in sight, but never so far that the pressed box leaves the window", async () => {
  expect(await pressIn({ height: 800, box: 560 })).toEqual({ by: 312, box: true, heading: true, jobs: 12 }); // the last one ends 8 above the edge
  expect(await pressIn({ height: 800, box: 200 })).toEqual({ by: 192, box: true, heading: true, jobs: 8 }); // the box begins 8 below the edge
  expect(await pressIn({ height: 700, box: 200 }, 2)).toEqual({ by: 52, box: true, heading: true, jobs: 2 });
});
it("moves nothing after a press where all is in sight, or where the box has no room left above it", async () => {
  for (const height of [752, 1200]) expect(await pressIn({ height, box: 200 }, 2)).toEqual({ by: 0, box: true, heading: true, jobs: 2 });
  for (const box of [4, 8]) expect(await pressIn({ height: 800, box })).toEqual({ by: 0, box: true, heading: true, jobs: 3 });
  expect(await pressIn({ height: 716, box: 4 })).toEqual({ by: 0, box: true, heading: true, jobs: 1 }); // the first job just so
});
it("shows the heading and the first jobs in a window that is too low for them and the box", async () => {
  expect(await pressIn({ height: 524, box: 200 })).toEqual({ by: 192, box: true, heading: true, jobs: 1 }); // one job still fits
  expect(await pressIn({ height: 523, box: 200 })).toEqual({ by: 589, box: false, heading: true, jobs: 12 });
  expect(await pressIn({ height: 420, box: 200 })).toEqual({ by: 622, box: false, heading: true, jobs: 10 }); // the button beside the heading begins 8 below the edge
  expect(await pressIn({ height: 60, box: 200 })).toEqual({ by: 622, box: false, heading: true, jobs: 0 });
});
it("counts the bar of a phone as the lower edge after a press", async () => {
  expect(await pressIn({ height: 844, bar: 60, box: 560 })).toEqual({ by: 328, box: true, heading: true, jobs: 12 });
  expect(await pressIn({ height: 780, bar: 60, box: 560 }, 2)).toEqual({ by: 32, box: true, heading: true, jobs: 2 });
  expect(await pressIn({ height: 584, bar: 60, box: 200 })).toEqual({ by: 192, box: true, heading: true, jobs: 1 });
});
it("glides there, and jumps for somebody who wants less motion", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  for (const [query, behavior] of [[[], "smooth"], [["(prefers-reduced-motion: reduce)"], "auto"]] as const) {
    media(...query);
    const { moves } = lay({ height: 800, box: 560 });
    await press("Applied (12 jobs)");
    expect(moves).toEqual([{ by: 312, behavior }]);
    await pass(1000);
  }
});
it("ends a glide to the jobs of another box where all of this one is in sight, or it would carry the box away", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves } = lay({ height: 1200, box: 560 });
  await press("Applied (12 jobs)");
  expect(moves).toEqual([{ by: 0, behavior: "auto" }]); // to where it is, and at once: to be asked to glide there would not stop Safari
});
/** Says of whatever is brought into sight what it is. */
function watchSight() {
  const shown = vi.fn();
  Object.assign(Element.prototype, { scrollIntoView(this: Element) { shown(this.getAttribute("aria-label")); } });
  return shown;
}
it("brings the pressed box into sight once more in the next frame where nothing had to move: in Chromium the glide of before runs on that long", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const shown = watchSight();
  for (const [height, times] of [[1200, 2], [800, 1]] as const) { // and not where it glides to the jobs itself
    lay({ height, box: 560 }); shown.mockClear();
    await press("Applied (12 jobs)");
    expect(shown.mock.calls).toEqual([["Applied (12 jobs)"]]);
    await pass(FRAME);
    expect(shown.mock.calls).toEqual(Array(times).fill(["Applied (12 jobs)"]));
    vi.restoreAllMocks();
  }
});
it("moves nothing after a second press on a box that lies above the window by then", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves } = lay({ height: 420, box: 200 }), shown = watchSight(), name = "Applied (12 jobs)";
  await press(name); await pass(FRAME); // the window is too low for both
  expect([moves, shown.mock.calls.length]).toEqual([[{ by: 622, behavior: "smooth" }], 1]);
  for (let i = 0; i < 2; i += 1) { await press(name); await pass(FRAME); }
  expect([moves.length, shown.mock.calls.length]).toEqual([1, 1]);
  act(() => box("Added (12 jobs)").focus()); await press(name); await pass(FRAME); // it does end what is still to come of a focus
  expect([moves.splice(1), shown.mock.calls.splice(1)]).toEqual([[{ by: 0, behavior: "auto" }], [["Added (12 jobs)"]]]);
  // Another box that lies there does come into sight, and so does this one once somebody has scrolled back to it.
  await press("Added (12 jobs)"); await pass(FRAME);
  expect([moves.length, shown.mock.calls.at(-1)]).toEqual([2, ["Added (12 jobs)"]]);
  document.scrollingElement!.scrollTop = 320; // back to where only its upper half is cut off
  await press("Added (12 jobs)"); await pass(FRAME);
  expect([moves.length, shown.mock.calls.length]).toEqual([3, 4]);
});
it("ends a glide that still runs before the keyboard comes to a box, which then stays in sight", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves } = lay({ height: 800, box: 560 }), shown = watchSight();
  act(() => box("Applied (12 jobs)").focus());
  expect([moves, shown.mock.calls]).toEqual([[{ by: 0, behavior: "auto" }], [["Applied (12 jobs)"]]]); // to where it is, and at once
  await pass(FRAME);
  expect([moves.length, shown.mock.calls.length]).toEqual([1, 2]);
  fireEvent.mouseDown(box("Added (12 jobs)")); act(() => box("Added (12 jobs)").focus()); await pass(FRAME); // a press does that by itself
  expect([moves.length, shown.mock.calls.length]).toEqual([1, 2]);
});
it("glides to the jobs after a focus and a press in one moment, as a screen reader can give them, and lets no box come back that had the focus before", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves } = lay({ height: 800, box: 560 }), applied = box("Applied (12 jobs)"), tooLate: Element[] = [];
  Object.assign(Element.prototype, { scrollIntoView(this: Element) { if (moves.at(-1)?.behavior === "smooth") tooLate.push(this); } });
  act(() => { applied.focus(); applied.click(); });
  await pass(5 * FRAME); // in Safari one more look at the box would end a glide that has begun
  expect([moves.at(-1), tooLate]).toEqual([{ by: 312, behavior: "smooth" }, []]);
  const shown = watchSight();
  act(() => box("Added (12 jobs)").focus()); act(() => applied.focus()); await pass(FRAME);
  expect(shown.mock.calls).toEqual([["Added (12 jobs)"], ["Applied (12 jobs)"], ["Applied (12 jobs)"]]);
});
it("does nothing with a second press on a box while the page still glides to its jobs", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves, glide } = lay({ height: 800, box: 560, isSlow: true }), shown = watchSight(), name = "Applied (12 jobs)", seen = () => [moves.length, shown.mock.calls.length];
  await press(name);
  expect([moves, shown.mock.calls.length]).toEqual([[{ by: 312, behavior: "smooth" }], 1]);
  for (const by of [0, 60, 100, 100]) { await pass(100); glide(by); await press(name); expect(seen()).toEqual([1, 1]); }
  glide(52); // it is there, and a press counts again at once
  await press(name);
  expect(seen()).toEqual([2, 2]);
});
it("takes a press on that box again once somebody has stopped the glide half way, and one on another box or after a focus at any time", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves, glide } = lay({ height: 800, box: 560, isSlow: true }), name = "Applied (12 jobs)", smooth = () => moves.filter(({ behavior }) => behavior === "smooth").map(({ by }) => by);
  await press(name); glide(100);
  for (let i = 0; i < 4; i += 1) { await pass(100); fireEvent.scroll(document.querySelector(".flow")!); } // which is moved sideways
  await press(name);
  expect(smooth()).toEqual([312, 212]);
  glide(100); await press("Added (12 jobs)"); await pass(2 * FRAME);
  expect(smooth()).toEqual([312, 212, 112]);
  glide(12); act(() => box("Added (12 jobs)").focus()); await press("Added (12 jobs)"); await pass(2 * FRAME); // the focus has ended the glide
  expect(smooth()).toEqual([312, 212, 112, 100]);
});
it.each<[how: string, then: ScrollBehavior[], ...steps: ["glide" | "pass", number][]]>([
  ["back up, long after it was there", ["smooth"], ["glide", 100], ["glide", 100], ["glide", 112], ["pass", 5000], ["glide", -312], ["pass", 100]],
  ["back up, just after it was there", ["smooth"], ["glide", 200], ["glide", 112], ["pass", 50], ["glide", -100], ["glide", -100]],
  ["back up, before it was there", ["smooth"], ["glide", 200], ["pass", 50], ["glide", -20]],
  // A slow computer can also be why it stood still. So whatever moves it ends first, as for a press on another box.
  ["on towards the jobs, long after it was stopped half way", ["auto", "smooth"], ["glide", 100], ["pass", 5000], ["glide", 50], ["pass", 50], ["glide", 50]],
])("takes a press on that box again at once where somebody scrolls the page %s", async (_, then, ...steps) => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves, glide } = lay({ height: 800, box: 560, isSlow: true }), name = "Applied (12 jobs)", how = () => moves.map(({ behavior }) => behavior);
  await press(name);
  expect(how()).toEqual(["smooth"]);
  for (const [what, by] of steps) await (what === "glide" ? glide(by) : pass(by));
  await press(name); await pass(2 * FRAME);
  expect(how()).toEqual(["smooth", ...then]);
});
it("stands still for two frames before it glides on from another glide or after a jump, or Chromium would lose the new glide", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  const { moves, glide } = lay({ height: 800, box: 560, isSlow: true }), [first, stay, second] = [{ by: 312, behavior: "smooth" }, { by: 0, behavior: "auto" }, { by: 212, behavior: "smooth" }];
  const shown = watchSight(), since = (n: number) => moves.slice(n);
  await press("Applied (12 jobs)"); // at rest it glides at once
  expect(moves).toEqual([first]);
  await pass(50); glide(100); shown.mockClear();
  await press("Added (12 jobs)");
  expect([since(1), shown.mock.calls]).toEqual([[stay], [["Added (12 jobs)"]]]);
  await pass(FRAME); // the last glide has carried the box away in between
  expect([since(1), shown.mock.calls]).toEqual([[stay], [["Added (12 jobs)"], ["Added (12 jobs)"]]]);
  await pass(FRAME);
  expect(since(1)).toEqual([stay, second]);
  // The same where a focus ends the glide in the moment of the press.
  await pass(50); glide(0);
  act(() => { box("Applied (12 jobs)").focus(); box("Applied (12 jobs)").click(); });
  await pass(FRAME); expect(since(3)).toEqual([stay]);
  await pass(FRAME); expect(since(3)).toEqual([stay, second]);
  // Whatever comes in between ends what was still to come.
  await pass(50); glide(0); await press("Added (12 jobs)"); await pass(FRAME);
  act(() => box("Waiting for a reply (12 jobs)").focus()); await pass(2 * FRAME);
  expect(since(5)).toEqual([stay, stay]);
});
it("waits like that after a jump to a box that is out of sight, but not for somebody who wants less motion", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: many });
  for (const [query, before] of [[[], []], [["(prefers-reduced-motion: reduce)"], [{ by: 412, behavior: "auto" }]]] as const) {
    media(...query);
    const { moves } = lay({ height: 800, box: 560 });
    Object.assign(Element.prototype, { scrollIntoView() { document.scrollingElement!.scrollTop = 0; } });
    await press("Applied (12 jobs)");
    expect(moves).toEqual(before);
    await pass(2 * FRAME);
    expect(moves).toEqual([{ by: 412, behavior: query.length ? "auto" : "smooth" }]);
    await pass(1000); Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
});
it("does nothing with the second click of a double click, under which the page may have brought another box", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const shown = watchSight();
  await click(box("Screening (2 jobs)")); await pass(FRAME);
  expect([region("Screening (2 jobs)"), shown.mock.calls.length]).toEqual([expect.anything(), 1]);
  for (const nth of [2, 3]) { await click(box("Rejected (2 jobs)"), nth); await pass(FRAME); }
  expect([region("Screening (2 jobs)"), shown.mock.calls.length]).toEqual([expect.anything(), 1]);
  fireEvent.click(box("Rejected (2 jobs)"), { detail: 0 }); // the keyboard
  expect(region("Rejected (2 jobs)")).toBeTruthy();
});
/** The heading below the flow, how many jobs stand there, the address, and whether a job is open. */
const seenNow = () => [document.querySelector(".flow-panel h2")!.textContent, jobs().length, window.location.hash, !!screen.queryByRole("dialog")];
const FLOW_ADDRESS = "#/applications?view=flow";
it.each(["touch", "pen"] as const)("does nothing with the second tap of a double tap, whatever count the browser gives it, by %s", async (kind) => {
  for (const { nth } of COUNTINGS) {
    await openAt(now, { hash: FLOW_ADDRESS, apps: sixteen });
    const job = () => screen.getByRole("link", { name: "Firm 2 Data Engineer" });
    const twice = async (first: Element, second: () => Element) => {
      await tap(first, [100, 300], nth(0), kind); await pass(160); // the page has moved by then
      await tap(second(), [112, 288], nth(1), kind); await pass(FRAME); // jsdom follows a link a moment later
      const seen = seenNow();
      await pass(2000);
      return seen;
    };
    expect(await twice(box("Added (16 jobs)"), () => box("Applied (16 jobs)"))).toEqual(["Added (16 jobs)", 10, FLOW_ADDRESS, false]);
    expect(await twice(box("Applied (16 jobs)"), job)).toEqual(["Applied (16 jobs)", 10, FLOW_ADDRESS, false]);
    expect(await twice(screen.getByRole("button", { name: "Show 6 more" }), job)).toEqual(["Applied (16 jobs)", 16, FLOW_ADDRESS, false]);
    cleanup();
  }
});
it("takes a tap for one of its own that comes later or somewhere else, also where the browser counts it as the second", async () => {
  await openAt(now, { hash: FLOW_ADDRESS, apps: sixteen });
  await tap(box("Added (16 jobs)"), [100, 300]); await pass(160);
  await tap(box("Applied (16 jobs)"), [300, 300], 2);
  expect(region("Applied (16 jobs)")).toBeTruthy();
  await pass(510);
  await tap(box("Added (16 jobs)"), [300, 300]);
  expect(region("Added (16 jobs)")).toBeTruthy();
  // A key in between is no tap.
  await pass(2000); fireEvent.click(box("Applied (16 jobs)"), { detail: 0 }); await pass(100);
  await tap(box("Added (16 jobs)"), [300, 300]);
  expect(region("Added (16 jobs)")).toBeTruthy();
  await tap(screen.getByRole("link", { name: "Firm 2 Data Engineer" }), [300, 500], 2); await pass(FRAME);
  expect(seenNow()).toEqual(["Added (16 jobs)", 10, "#/applications/Firm-2?view=flow", true]);
});
it("opens no job with the second click of a double click, under which the page may have brought one", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  const link = (name: string) => screen.getByRole("link", { name: `${name} Data Engineer` });
  const then = async (el: Element, nth: number) => { await click(el, nth); await pass(FRAME); }; // jsdom follows a link a moment later
  const seen = () => [window.location.hash, screen.queryByRole("dialog")];
  await then(box("Added (16 jobs)"), 1); // then the page glides
  for (const nth of [2, 3]) await then(link("Firm 2"), nth);
  expect(seen()).toEqual(["#/applications?view=flow", null]);
  await then(screen.getByRole("button", { name: "Show 6 more" }), 1); // a job has the place of this button then
  await then(link("Firm 4"), 2);
  expect([jobs().length, ...seen()]).toEqual([16, "#/applications?view=flow", null]);
  for (const first of [1, 0]) { // 0 is the keyboard
    await then(link("Firm 2"), first);
    expect(seen()).toEqual(["#/applications/Firm-2?view=flow", expect.anything()]);
    await leave();
  }
});
it("moves the page to the jobs only after a press on a box", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: Array.from({ length: 16 }, (_, i) => app(`Firm ${i}`, "applied", { countryId: i < 12 ? "US" : "CA" })) });
  const { moves } = lay({ height: 800, box: 560 }), moved = () => moves.filter(({ by }) => by !== 0).length;
  act(() => box("Applied (16 jobs)").focus()); await pass(FRAME);
  await press("Show 6 more"); await press("Applied"); await press("Every job");
  expect(moved()).toBe(0);
  await press("Added (16 jobs)");
  expect(moved()).toBe(1);
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "US" } });
  expect([region("Added (12 jobs)"), moved()]).toEqual([expect.anything(), 1]);
});
it("has its start, its box and all jobs of that again after Back, with the focus on the job that was opened, and moves nothing for it", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  const start = () => within(screen.getByRole("group", { name: "Start with" })).getByRole("button", { pressed: true }).textContent;
  const shown = () => [start(), document.querySelector(".flow-panel h2")!.textContent, jobs().length];
  const [first, chosen] = [["Every job", "Added (16 jobs)", 10], ["Applied", "Waiting for a reply (16 jobs)", 16]];
  expect(shown()).toEqual(first);
  await press("Applied"); await press("Waiting for a reply (16 jobs)"); await press("Show 6 more");
  const { moves } = lay({ height: 800, box: 560 });
  const last = () => screen.getByRole("link", { name: "Firm 9 Data Engineer" });
  await enterOn(last());
  await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" }));
  await travel(-1);
  expect([!!screen.getByRole("dialog"), shown()]).toEqual([true, chosen]);
  await travel(-1);
  expect([screen.queryByRole("dialog"), shown(), document.activeElement, moves]).toEqual([null, chosen, last(), []]);
  // Each entry of the history has its own. One that is opened anew has none.
  await go("#/companies"); await go("#/applications?view=flow");
  expect(shown()).toEqual(first);
  await press("How it started");
  await travel(-2);
  expect(shown()).toEqual(chosen);
  await travel(2);
  expect(shown()).toEqual(["How it started", "Company site (16 jobs)", 10]);
  expect(moves).toEqual([]);
});
it("has the table below it open again after Back where it was open, and closed where it was closed", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: sixteen });
  const table = () => document.querySelector<HTMLDetailsElement>("main details")!;
  const put = async (open: boolean) => { table().open = open; await pass(1); }; // a browser tells of it a moment later
  await put(true);
  await enterOn(screen.getByRole("link", { name: "Firm 2 Data Engineer" }));
  expect(table().open).toBe(true);
  await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" }));
  for (const isJob of [true, false]) { await travel(-1); expect([!!screen.queryByRole("dialog"), table().open]).toEqual([isJob, true]); }
  await put(false); await go("#/companies"); await travel(-1);
  expect(table().open).toBe(false);
  await put(true); await go("#/companies"); await go("#/applications?view=flow");
  expect(table().open).toBe(false); // opened anew
});
it("gives the focus back to the box that had it after Back, and leaves the page where it was", async () => {
  await openAt(now, { hash: "#/companies", apps: detour });
  await go("#/applications?view=flow");
  // The id of this box has quotes in it.
  for (const name of ["Applied (4 jobs)", "Screening after Online assessment (2 jobs)"]) {
    await enterOn(box(name)); await pass(FRAME);
    const { moves } = lay({ height: 420, box: 200 }), shown = watchSight(), seen = () => [document.activeElement, moves, shown.mock.calls];
    // A job of its list, by its address: a link there would have the focus itself. And from there to another page.
    await go("#/applications/Oakline?view=flow"); await enterOn(within(screen.getByRole("dialog")).getByRole("link", { name: "Assets" }));
    await travel(-1); expect(screen.getByRole("dialog")).toBeTruthy();
    await travel(-1); await pass(FRAME);
    expect([region(name), ...seen()]).toEqual([expect.anything(), box(name), [], []]);
    // And with nothing else opened, as after Back and Forward.
    await travel(-1); expect(window.location.hash).toBe("#/companies");
    await travel(1); await pass(FRAME);
    expect([region(name), ...seen()]).toEqual([expect.anything(), box(name), [], []]);
    vi.restoreAllMocks();
    act(() => box("Added (4 jobs)").focus());
    expect([moves.length, shown.mock.calls]).toEqual([1, [["Added (4 jobs)"]]]); // one that the keyboard brings is brought into sight as before
    await pass(FRAME); Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
});
it("says after Back, too, that the chosen box is gone, in the last words that it had", async () => {
  const db = await openAt(now, { hash: "#/applications?view=flow", apps });
  await press("Screening (2 jobs)");
  await go("#/companies");
  for (const id of ["Pinegate", "Tallow"]) await act(() => db.doc(`applications/${id}`).delete());
  await travel(-1);
  expect([region("Added (3 jobs)"), said()]).toEqual([expect.anything(), expect.arrayContaining(["Screening: no jobs here now"])]);
});
it("opens no card after a press for a box that comes under a pointer that rests, until the pointer is away from where it pressed", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  const resting = { x: 300, y: 50 }, name = "Screening (2 jobs)";
  point(name, resting); await pass(200);
  expect(card()).toEqual(SCREENING);
  fireEvent.mouseDown(box(name)); fireEvent.mouseUp(box(name)); await press(name);
  for (let i = 0; i < 5; i++) { fireEvent.scroll(document); await pass(50); } // it glides
  point("Rejected (2 jobs)", resting); await pass(1000); // Safari calls that a move
  expect(card()).toBeNull();
  for (const x of [301, 304, 299, 296, 302]) { point("Rejected (2 jobs)", { ...resting, x }); await pass(1000); } // and a hand that trembles
  expect(card()).toBeNull();
  point("Rejected (2 jobs)", { ...resting, x: 305 }); await pass(200);
  expect(card()).toEqual(REJECTED);
  pointAway(); await pass(1000); point("Rejected (2 jobs)", { ...resting, x: 302 }); await pass(200);
  expect(card()).toEqual(REJECTED); // it was away since
});
