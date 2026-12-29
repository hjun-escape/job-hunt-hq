import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Settings } from "../../src/domain/types";
import { SETTINGS_PATH } from "../../src/store/sync";
import { go, media, openAt, pass, travel } from "../app/openAt";
import { app, appliedArchived, now, settings, stages } from "../domain/made";
import { failingDb } from "../store/gatedDb";

afterEach(() => { media(); vi.useRealTimers(); });

const boxFor = (what: string) => screen.getByRole<HTMLSelectElement>("combobox", { name: `Filter by ${what}` });
const box = () => boxFor("status");
const apps = [app("Fernway", "applied"), app("Noru Bank", "screening")];
/** What stands in the table in place of its rows when there is none. */
const NONE = 'No applications match. Add one with "Add job".';
/** The company of each row. */
const seen = () => Array.from(document.querySelectorAll("tbody tr td:first-child")).map((td) => td.textContent);

it("?status= chooses the stage once, and it stays when a job is opened and closed and when the view changes", async () => {
  await openAt(now, { hash: "#/applications?status=applied", apps });
  expect([box().value, seen()]).toEqual(["applied", ["Fernway"]]);
  for (const hash of ["#/applications/Fernway", "#/applications", "#/applications?view=board", "#/applications"]) { await go(hash); expect(box().value).toBe("applied"); }
  fireEvent.change(box(), { target: { value: "" } });
  expect(seen()).toEqual(["Fernway", "Noru Bank"]);
  await go("#/applications/Fernway"); await travel(-1);
  expect([box().value, seen()]).toEqual(["", ["Fernway", "Noru Bank"]]);
});

it("?status= chooses the stage anew each time the address is opened, as from a bookmark, also with a job or another choice in between", async () => {
  await openAt(now, { hash: "#/applications?status=applied", apps: [...apps, app("Oakline", "rejected")] });
  const choose = (value: string) => fireEvent.change(box(), { target: { value } });
  choose("rejected"); expect(seen()).toEqual(["Oakline"]);
  await go("#/applications/Oakline"); await go("#/applications?status=applied");
  expect([box().value, seen()]).toEqual(["applied", ["Fernway"]]);
  choose(""); await pass(0); expect(box().value).toBe(""); // once, and not with each drawing
  await travel(-2); expect(box().value).toBe("rejected"); // Back leads to what was chosen there
  await travel(2); expect(box().value).toBe("");
});

it("?status= ignores a stage that does not exist, and takes an archived one", async () => {
  await openAt(now, { hash: "#/applications?status=nope", apps, settings: appliedArchived });
  // The rows too: a box whose value is not among its choices shows the first one.
  expect([box().value, seen()]).toEqual(["", ["Fernway", "Noru Bank"]]);
  await go("#/"); await go("#/applications?status=applied");
  expect([box().value, seen()]).toEqual(["applied", ["Fernway"]]);
});

it("?status= shows a closed stage too, which the page leaves out otherwise", async () => {
  await openAt(now, { hash: "#/applications?status=rejected", apps: [...apps, app("Oakline", "rejected")] });
  expect([box().value, seen()]).toEqual(["rejected", ["Oakline"]]);
});

it("shows all open jobs once the stage it stands on is deleted in another window, and that stage again once it is back", async () => {
  const db = await openAt(now, { hash: "#/applications?status=offer", apps: [...apps, app("Oakline", "rejected")] });
  const store = async (body: object) => { await act(() => db.doc(SETTINGS_PATH).set({ ...body })); await pass(0); };
  expect([box().value, seen()]).toEqual(["offer", [NONE]]);
  await store(stages((list) => list.filter(({ id }) => id !== "offer")));
  expect([box().value, seen(), screen.getByText("2 shown").tagName]).toEqual(["", ["Fernway", "Noru Bank"], "SPAN"]);
  await go("#/applications?view=board");
  expect(screen.queryByRole("region", { name: /^Rejected/ })).toBeNull(); // a chosen stage brings the closed columns along
  await go("#/applications"); await store(settings);
  expect([box().value, seen()]).toEqual(["offer", [NONE]]);
  // Not once the list was filtered by something else meanwhile: the person has gone on from there.
  await store(stages((list) => list.filter(({ id }) => id !== "offer")));
  fireEvent.change(boxFor("country"), { target: { value: "CA" } });
  await store(settings);
  expect([box().value, boxFor("country").value, seen()]).toEqual(["", "CA", ["Fernway", "Noru Bank"]]);
});

type Lists = Settings["pickLists"];
const without = <K extends "countries" | "channels">(list: K, id: string): Settings => ({ ...settings, pickLists: { ...settings.pickLists, [list]: (settings.pickLists[list] as Lists[K]).filter((entry) => entry.id !== id) } });
it.each<[string, string, string, object, object]>([
  ["country", "US", SETTINGS_PATH, without("countries", "US"), settings],
  ["channel", "referral", SETTINGS_PATH, without("channels", "referral"), settings],
  ["tag", "fintech", "applications/Fernway", app("Fernway", "applied"), app("Fernway", "applied", { tags: ["fintech"] })],
])("a %s that is not offered any more filters nothing: deleted in another window, or taken off the last job that had it", async (what, value, path, gone, there) => {
  const db = await openAt(now, { hash: "#/applications", apps: [app("Fernway", "applied", { countryId: "US", channelId: "referral", tags: ["fintech"] }), app("Noru Bank", "screening")] });
  const store = async (body: object) => { await act(() => db.doc(path).set({ ...body })); await pass(0); };
  const state = () => [boxFor(what).selectedOptions[0]?.textContent, seen()];
  const any = boxFor(what).options[0].textContent;
  fireEvent.change(boxFor(what), { target: { value } });
  const chosen = [boxFor(what).selectedOptions[0].textContent, ["Fernway"]];
  expect([state(), chosen[0] === any]).toEqual([chosen, false]);
  await store(gone);
  expect(state()).toEqual([any, ["Fernway", "Noru Bank"]]);
  // As with a stage: it is chosen again once it is back, unless something else was chosen meanwhile.
  await store(there);
  expect(state()).toEqual(chosen);
  await store(gone);
  fireEvent.change(boxFor("tier"), { target: { value: "A" } }); fireEvent.change(boxFor("tier"), { target: { value: "" } });
  await store(there);
  expect(state()).toEqual([any, ["Fernway", "Noru Bank"]]);
});

it.each<["countries" | "channels", string, string]>([["countries", "country", "US"], ["channels", "channel", "referral"]])("an archived entry of %s can still be chosen, and filters", async (list, what, value) => {
  const archived = { ...settings, pickLists: { ...settings.pickLists, [list]: settings.pickLists[list].map((entry) => (entry.id === value ? { ...entry, archived: true } : entry)) } };
  await openAt(now, { hash: "#/applications", settings: archived, apps: [app("Fernway", "applied", { countryId: "US", channelId: "referral" }), app("Noru Bank", "screening")] });
  fireEvent.change(boxFor(what), { target: { value } });
  expect([boxFor(what).value, seen()]).toEqual([value, ["Fernway"]]);
});

it("?status= takes the stage of another address while the page stays, as after two steps back at once", async () => {
  await openAt(now, { hash: "#/applications?status=applied", apps });
  await go("#/"); await go("#/applications?status=screening");
  expect([box().value, seen()]).toEqual(["screening", ["Noru Bank"]]);
  await go("#/applications?status=applied"); // past the dashboard, which was never drawn
  expect([box().value, seen()]).toEqual(["applied", ["Fernway"]]);
  // What is chosen by hand stays at this address, and what else was chosen stays at every other one too.
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by country" }), { target: { value: "CA" } });
  fireEvent.change(box(), { target: { value: "" } });
  await go("#/applications/Fernway"); await travel(-1);
  expect(box().value).toBe("");
  await go("#/applications?status=screening");
  expect([box().value, seen(), screen.getByRole<HTMLSelectElement>("combobox", { name: "Filter by country" }).value]).toEqual(["screening", ["Noru Bank"], "CA"]);
  await go("#/applications?status=nope");
  expect([box().value, seen()]).toEqual(["", ["Fernway", "Noru Bank"]]); // as when the page is opened there
});

it("the link of a stage on the dashboard opens the page at that stage, whatever signs its id has", async () => {
  const id = "2차 & 3차? 50%+#/";
  await openAt(now, { apps: [...apps, app("Oakline", id)], settings: stages((list) => [...list, { ...list.find((s) => s.id === "applied")!, id, label: "Second round" }]) });
  await go(screen.getByRole("link", { name: /^Second round, 1 now/ }).getAttribute("href")!);
  expect([box().value, seen()]).toEqual([id, ["Oakline"]]);
});

it("has no button of its own, and names Add job in the empty table only to those who can add", async () => {
  await openAt(now, { hash: "#/applications?status=offer", apps });
  expect([screen.queryByRole("button", { name: "New application" }), document.querySelector(".table-wrap")?.textContent]).toEqual([null, expect.stringContaining(NONE)]); cleanup();
  await openAt(now, { hash: "#/applications?status=offer", apps, canEdit: false });
  expect(screen.getByText("No applications match.")).toBeTruthy(); cleanup();
  let ending!: ReturnType<typeof failingDb>;
  await openAt(now, { hash: "#/applications?status=offer", apps, db: (real) => (ending = failingDb(real)).db });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); // the app logs why the storage failed
  act(() => { ending.fail(); }); await pass(0);
  expect([screen.getByText(/^No applications match\./).textContent, screen.queryByRole("button", { name: "Add job" })]).toEqual(["No applications match.", null]);
  warn.mockRestore();
});
