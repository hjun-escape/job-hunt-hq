import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { app, now } from "../domain/made";
import { failingDb, heldDb } from "../store/gatedDb";
import { go, media, openAt, pass, press } from "./openAt";

afterEach(() => { media(); vi.useRealTimers(); });

const add = () => press("Add job");
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = () => { type("Role title", "Data Engineer"); type("Company", "Sable Media"); };
/** What stands in these boxes of the form. */
const typed = (...labels: string[]) => (labels.length ? labels : ["Role title", "Company"]).map((label) => screen.getByLabelText<HTMLInputElement>(label).value);
const ALL = ["Role title", "Company", "Posting URL", "Status"];
/** The first words of each drawer that is open. */
const drawers = () => screen.queryAllByRole("dialog").map((dialog) => dialog.querySelector(".drawer-title")!.textContent);
/** What the messages say, without their buttons. */
const messages = () => Array.from(document.querySelectorAll(".toast p"), (p) => p.textContent);
/** Opens the app with a storage that holds each save back until it is let go, or refused. */
async function openHeld(hash: string) {
  let held!: ReturnType<typeof heldDb>;
  await openAt(now, { hash, apps: [app("Sable Media")], db: (real) => (held = heldDb(real)).db });
  return async (ok = true) => { const landing = held.release(ok); await pass(10); await landing; await pass(0); };
}

it.each(["#/", "#/companies", "#/settings", "#/search?q=a"])("Add job opens the quick add form on %s", async (hash) => {
  await openAt(now, { hash, apps: [app("Fernway")] }); await add();
  expect(screen.getByRole("dialog").textContent).toMatch(/^Add job/);
});

it("closes when the page changes, keeps what was typed, and opens what was added", async () => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] }); await add(); fill();
  await go("#/prep");
  expect(screen.queryByRole("dialog")).toBeNull();
  await add(); await press("Create");
  expect(window.location.hash).toMatch(/^#\/applications\/app_/);
  expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
});

it("stays closed when the person comes back to the page where it was open", async () => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] }); await add();
  await go("#/prep"); await go("#/companies");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["#/", "#/companies", "#/applications"])("a save that lands after the form was opened again moves nobody on %s", async (hash) => {
  const release = await openHeld(hash);
  await add(); fill(); await press("Create"); await press("Close"); await add();
  const title = screen.getByLabelText("Role title"); title.focus();
  await release();
  expect([screen.getByLabelText("Role title"), document.activeElement, window.location.hash]).toEqual([title, title, hash]);
  expect(screen.getByText("Added Data Engineer, Sable Media.")).toBeTruthy();
});

it.each([["was closed", () => press("Close"), "#/companies"], ["went with its page", () => go("#/prep"), "#/prep"]])("a save that lands after the form %s only says so", async (_how, leave, hash) => {
  const release = await openHeld("#/companies");
  await add(); fill(); await press("Create"); await leave();
  await release();
  expect([screen.queryByRole("dialog"), window.location.hash, screen.getByRole("status").textContent]).toEqual([null, hash, "Added Data Engineer, Sable Media."]);
  await add();
  expect(typed()).toEqual(["", ""]);
});

it.each([
  ["#/companies", "#/companies/Sable-Media", ["Sable Media"]],
  ["#/applications", "#/applications/Sable-Media", ["Sable Media · Data Engineer"]],
  ["#/applications", "#/applications?view=board", []],
  ["#/search?q=a", "#/search?q=b", []],
])("closes when the address goes from %s to %s, keeps what was typed, and a save that lands then only says so", async (hash, other, open) => {
  const release = await openHeld(hash);
  await add(); fill();
  await go(other);
  expect(drawers()).toEqual(open);
  if (open.length) await press("Close");
  await go(hash);
  expect(drawers()).toEqual([]);
  await add();
  expect([drawers(), typed()]).toEqual([["Add job"], ["Data Engineer", "Sable Media"]]);
  await press("Create"); await go(other); await release();
  expect([drawers(), window.location.hash, messages()]).toEqual([open, other, ["Added Data Engineer, Sable Media."]]);
});

it.each(["#/companies", "#/applications"])("a save that lands while its own form is still open closes it and opens the job on %s, and needs no message", async (hash) => {
  const release = await openHeld(hash);
  await add(); await press("Close"); await add(); fill(); await press("Create");
  expect(screen.getByRole("dialog").textContent).toContain("Saving…");
  await release();
  expect(window.location.hash).toMatch(/^#\/applications\/app_/);
  expect([screen.queryByRole("button", { name: "Create" }), screen.getByRole("status").textContent]).toEqual([null, ""]);
});

it("keeps what could not be saved, wherever the person has gone since", async () => {
  const release = await openHeld("#/companies");
  await add(); fill(); await press("Create");
  type("Posting URL", "https://example.com/jobs/1");
  await go("#/prep"); await release(false);
  expect([screen.getByRole("status").textContent, window.location.hash]).toEqual([expect.stringMatching(/rejected as invalid/), "#/prep"]);
  expect(screen.queryByText(/^Not added/)).toBeNull(); // all of it still stands in the form
  await add();
  expect(typed()).toEqual(["Data Engineer", "Sable Media"]);
  await press("Create"); await release();
  expect(window.location.hash).toMatch(/^#\/applications\/app_/);
});

/** Another page, and the list that the job goes to. */
const PAGES = ["#/companies", "#/applications"];

it.each(PAGES)("%s: is empty once its job is saved, also when a letter was typed meanwhile and taken away again", async (hash) => {
  const release = await openHeld(hash);
  await add(); fill(); await press("Create");
  for (const [label, text] of [["Role title", "Data Engineers"], ["Role title", "Data Engineer"], ["Company", "Sable Media "]]) type(label, text); // a space at the end is not stored either
  await release();
  expect([window.location.hash, messages()]).toEqual([expect.stringMatching(/^#\/applications\/app_/), []]);
  await go(hash); await add();
  expect(typed(...ALL)).toEqual(["", "", "", "saved"]);
});

it.each(PAGES)("%s: gives back a link that was typed after Create, because the job was saved without it", async (hash) => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText } });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const release = await openHeld(hash);
  await add(); fill(); await press("Create");
  type("Posting URL", "https://example.com/jobs/1");
  await release();
  await pass(60_000);
  expect([window.location.hash, messages()]).toEqual([expect.stringMatching(/^#\/applications\/app_/), ['Not saved with Data Engineer, Sable Media: "https://example.com/jobs/1".']]);
  expect(document.querySelector(".toast-error")).toBeTruthy();
  await press("Copy");
  expect(writeText.mock.calls).toEqual([["https://example.com/jobs/1"]]);
  await go(hash); await add();
  expect(typed(...ALL)).toEqual(["", "", "", "saved"]);
});

it.each(PAGES)("%s: Enter in the role title is over once the job is sent, so that it does not press the button that has the focus by then", async (hash) => {
  await openAt(now, { hash, apps: [app("Fernway")] });
  await add();
  const enter = (init?: KeyboardEventInit) => fireEvent.keyDown(screen.getByLabelText("Role title"), { key: "Enter", ...init }); // false when it is prevented
  expect([enter(), window.location.hash]).toEqual([false, hash]); // nothing to send yet
  fill();
  expect([enter({ isComposing: true }), window.location.hash]).toEqual([true, hash]); // it ends a syllable of Korean
  expect(enter()).toBe(false);
  await pass(0);
  expect(window.location.hash).toMatch(/^#\/applications\/app_/);
});

it.each(PAGES.flatMap((hash) => [["is open again", () => {}], ["was open again and is closed", () => press("Close")]].map(([how, leave]) => [hash, how, leave] as [string, string, () => unknown])))("%s: a save that lands when the form %s empties the texts, and keeps a choice that was changed since Create", async (hash, _how, leave) => {
  const release = await openHeld(hash);
  const form = async () => { if (!screen.queryByLabelText("Role title")) { await go(hash); await add(); } return typed(...ALL, "Country", "Channel"); };
  await add(); fill(); type("Posting URL", "https://example.com/jobs/1"); type("Country", "US"); type("Channel", "linkedin");
  await press("Create"); await press("Close"); await add();
  type("Country", "KR"); type("Status", "applied");
  await leave();
  await release();
  // The channel was that of the job that is saved now.
  expect(await form()).toEqual(["", "", "", "applied", "KR", "company-site"]);
  // That is for the next job, and the one after it starts from the first choices again.
  fill(); await press("Create"); await release();
  expect(await form()).toEqual(["", "", "", "saved", "CA", "company-site"]);
});

/** The choices of the form. The first ones are Saved, Canada and the site of the company. */
const choices = () => typed("Status", "Country", "Channel");

it.each([["the same page", "#/companies"], ["another page", "#/applications"]])("keeps a channel that was changed for the next job when the form was opened again on %s", async (_where, hash) => {
  const release = await openHeld("#/companies");
  await add(); fill(); type("Country", "US"); await press("Create"); await press("Close"); await go(hash); await add();
  type("Channel", "referral");
  await release();
  expect([typed(), choices()]).toEqual([["", ""], ["saved", "CA", "referral"]]);
});

it("keeps what was chosen for the next job since the form was opened again, also where the job that is saved has the same", async () => {
  const release = await openHeld("#/companies");
  await add(); fill(); type("Country", "US"); type("Channel", "linkedin"); await press("Create"); await press("Close");
  await add(); type("Country", "KR"); await press("Close");
  await add(); type("Country", "US"); type("Channel", "referral");
  await release();
  expect([typed(), choices()]).toEqual([["", ""], ["saved", "US", "referral"]]);
  // What was chosen for this one is not kept for the one after it.
  fill(); await press("Create"); await press("Close"); await add(); await release();
  expect([typed(), choices()]).toEqual([["", ""], ["saved", "CA", "company-site"]]);
});

it("starts the next job from the first choices when some were changed after Create and the form was only closed", async () => {
  const release = await openHeld("#/companies");
  await add(); fill(); await press("Create");
  type("Status", "applied"); type("Country", "US"); type("Channel", "referral");
  await press("Close"); await release(); await add();
  expect([typed(), choices()]).toEqual([["", ""], ["saved", "CA", "company-site"]]);
});

it("says that the job was added before it gives back the link, when the form was closed meanwhile", async () => {
  const release = await openHeld("#/companies");
  await add(); fill(); type("Posting URL", "https://example.com/jobs/1"); await press("Create");
  type("Posting URL", "https://example.com/jobs/2"); await press("Close");
  await release();
  expect(messages()).toEqual(["Added Data Engineer, Sable Media.", 'Not saved with Data Engineer, Sable Media: "https://example.com/jobs/2".']);
});

it.each([["a choice was changed", "Status", "applied"], ["the link was taken away", "Posting URL", ""]])("has nothing to give back when only %s after Create", async (_what, label, value) => {
  const release = await openHeld("#/companies");
  await add(); fill(); type("Posting URL", "https://example.com/jobs/1"); await press("Create");
  type(label, value);
  await release();
  expect([window.location.hash, messages()]).toEqual([expect.stringMatching(/^#\/applications\/app_/), []]);
  await go("#/companies"); await add();
  expect(typed(...ALL)).toEqual(["", "", "", "saved"]);
});

it.each([["Role title", "Platform Engineer"], ["Company", "Tidewater"]])("keeps the form of the next job, its link too, when another %s was typed", async (label, value) => {
  const release = await openHeld("#/companies");
  await add(); fill(); await press("Create");
  type(label, value); type("Posting URL", "https://example.com/jobs/2"); type("Status", "applied");
  const before = typed(...ALL);
  await release();
  expect(messages()).toEqual([]);
  await go("#/companies"); await add();
  expect(typed(...ALL)).toEqual(before);
});

it("keeps what was typed for the next job when the save of the first one lands", async () => {
  const release = await openHeld("#/companies");
  await add(); fill(); await press("Create"); await press("Close"); await add();
  type("Role title", "Platform Engineer");
  await release();
  expect(typed()).toEqual(["Platform Engineer", "Sable Media"]);
  await press("Create"); await release();
  expect(window.location.hash).toMatch(/^#\/applications\/app_/);
  expect(screen.getByRole("dialog").textContent).toContain("Platform Engineer");
});

it("gives back a job that could not be saved when the next one was typed over it meanwhile", async () => {
  const release = await openHeld("#/companies");
  await add(); fill();
  type("Posting URL", "https://example.com/jobs/1");
  await press("Create"); await press("Close"); await add();
  type("Role title", "Platform Engineer");
  await release(false);
  expect(typed()).toEqual(["Platform Engineer", "Sable Media"]);
  await pass(60_000);
  expect(screen.getByText('Not added: "Data Engineer, Sable Media, https://example.com/jobs/1".')).toBeTruthy();
  expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
});

it.each([["lands", true, /^Added Data Engineer/], ["is refused", false, /^Not added: "Data Engineer/]])("leaves Create free for the next job when the save of the first one %s", async (_how, ok, words) => {
  const css = readFileSync("src/styles/app.css", "utf8");
  const style = document.head.appendChild(document.createElement("style"));
  onTestFinished(() => style.remove());
  const release = await openHeld("#/companies");
  await add(); fill(); await press("Create"); await press("Close"); await add();
  type("Role title", "Platform Engineer");
  await release(ok);
  const px = (el: Element, ...names: ("paddingTop" | "paddingBottom" | "fontSize" | "bottom")[]) => names.reduce((sum, name) => sum + parseFloat(getComputedStyle(el)[name]), 0);
  /** How far the messages end above the lower edge of the window, where they stand over the page like the drawer. */
  const above = () => px(screen.getByText(words).closest(".toasts")!, "bottom");
  // jsdom lays nothing out, so the height of the foot is added up: what is around the button and in it, its line of text,
  // and three thin lines.
  style.textContent = css;
  const create = screen.getByRole("button", { name: "Create" });
  const foot = px(create.closest(".drawer-foot")!, "paddingTop", "paddingBottom") + px(create, "paddingTop", "paddingBottom") + 1.45 * px(document.body, "fontSize") + 3;
  expect(foot).toBeGreaterThan(55);
  expect(above()).toBeGreaterThan(foot);
  // It leaves out the block for a phone, unless that is one for every screen.
  style.textContent = css.replace("@media (max-width: 720px)", "@media screen");
  expect(above()).toBeGreaterThan(foot);
  style.textContent = css;
  await press("Close");
  expect(above()).toBe(16); // back in the corner
});

it("is not there for a viewer, nor without a storage", async () => {
  await openAt(now, { canEdit: false, apps: [app("Fernway")] });
  expect(screen.queryByRole("button", { name: "Add job" })).toBeNull(); cleanup();
  await openAt(now, { db: () => null });
  expect(screen.queryByRole("button", { name: "Add job" })).toBeNull();
});

it.each(["settings/main", "prep"])("is not there before the storage has answered for %s, and the page waits meanwhile", async (what) => {
  let answer!: () => void;
  const late = (source: { onSnapshot: (...to: never[]) => unknown }) => ({ ...source, onSnapshot: (...to: never[]) => { answer = () => { source.onSnapshot(...to); }; return () => {}; } });
  await openAt(now, {
    apps: [app("Fernway")],
    db: ({ doc, collection }) => ({ doc: (path: string) => (path === what ? late(doc(path)) : doc(path)), collection: (path: string) => (path === what ? late(collection(path)) : collection(path)) }),
  });
  expect(screen.getByText("Connecting to storage…")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add job" })).toBeNull();
  act(answer); await pass(0);
  await add();
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("stays open when the storage fails, and opens again only while a text stands in it", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); // the app logs why the storage failed
  for (const text of ["Tidewater", ""]) {
    let ending!: ReturnType<typeof failingDb>;
    await openAt(now, { apps: [app("Fernway")], db: (real) => (ending = failingDb(real)).db }); await add();
    const box = () => screen.getByLabelText<HTMLInputElement>("Company");
    if (text) fireEvent.change(box(), { target: { value: text } });
    act(() => { ending.fail(); }); await pass(0);
    const dialog = screen.getByRole("dialog");
    expect([box().value, box().readOnly || box().disabled, screen.getByRole<HTMLButtonElement>("button", { name: "Create" }).disabled, screen.getAllByRole("alert").map((line) => dialog.contains(line))]).toEqual([text, true, true, [true]]);
    await press("Close");
    expect(screen.queryAllByRole("button", { name: "Add job" })).toHaveLength(text ? 1 : 0);
    if (text) { await add(); expect(box().value).toBe(text); }
    cleanup();
  }
  warn.mockRestore();
});

it("the first link moves the focus to the page and leaves the address alone", async () => {
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")] });
  const skip = screen.getByRole("link", { name: "Skip to the page" });
  expect(document.querySelector("a, button, input, select, textarea")).toBe(skip);
  fireEvent.click(skip); await pass(0);
  expect([document.activeElement?.id, window.location.hash]).toEqual(["main", "#/companies"]);
});
