import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHash } from "../../src/app/router";
import { buildAsset } from "../../src/domain/factories";
import type { Application, Settings, StatusEntry } from "../../src/domain/types";
import { SETTINGS_PATH } from "../../src/store/sync";
import { go, media, openAt, pass, press, region } from "../app/openAt";
import { app, appliedArchived, now, onDay, settings, stages, withoutApplied } from "../domain/made";
import { deafDb } from "../store/deafDb";
import { failingDb } from "../store/gatedDb";

afterEach(() => { media(); vi.useRealTimers(); });

it("reads each stage in words, links to its list, and splits by resume", async () => {
  await openAt(now, { apps: [app("a"), app("b", "applied"), app("c", "rejected", { maxStageRank: 3 })] });
  expect(screen.getByRole("link", { name: "Applied, 1 now, 2 got this far" }).getAttribute("href")).toBe("#/applications?status=applied");
  expect(screen.getByText("2 open, 1 closed: Rejected (1).")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "By resume" }));
  expect(screen.getByRole("rowheader", { name: "No resume linked" })).toBeTruthy();
  expect(screen.getByText("How many got this far. 2 open, 1 closed: Rejected (1).")).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 2 }).at(-1)?.textContent).toBe("Applications by stage");
});
it("follows a changed list of stages, and has no Mark applied without that stage", async () => {
  const phoned = (l: StatusEntry[]) => [...l, { id: "phoned", label: "Phoned", group: "open" as const, stageRank: 4 }], usual = settings.pickLists.statuses.filter((s) => s.group === "open").length;
  const seen = () => { const section = region("Applications by stage"); return [section.querySelectorAll(".d-stage").length, section.style.getPropertyValue("--stages"), section.classList.contains("d-tall"), screen.queryAllByRole("button", { name: /^Mark applied/ }).length]; };
  for (const [set, n] of [[appliedArchived, usual - 1], [withoutApplied, usual - 1], [stages(phoned), usual + 1]] as const) {
    await openAt(now, { settings: set, apps: [app("a", "saved", onDay("2026-12-25"))] });
    expect(seen()).toEqual([n, String(n), n > 9, set.pickLists.statuses.some((s) => s.id === "applied" && !s.archived) ? 1 : 0]); cleanup();
  }
});

/** That many jobs at one stage, each at a company of its own. */
const many = (n: number, status: string, extra: Partial<Application> = {}) => Array.from({ length: n }, (_, i) => app(`${status} ${Object.values(extra).join(" ")} ${i}`, status, extra));
const choose = (name: string) => { fireEvent.click(within(region("Applications by stage")).getByRole("radio", { name })); };
/** Of each stage: what the screen shows beside its name, and how it is read. */
const shown = () => Array.from(region("Applications by stage").querySelectorAll(".d-stage"), (li) =>
  [...Array.from(li.querySelectorAll(".d-now, .d-got"), (el) => el.textContent), li.querySelector("a")?.getAttribute("aria-label")]);
/** The cells of the table, row by row. */
const cells = () => within(screen.getByRole("table")).getAllByRole("row").map((row) => Array.from(row.children, (cell) => cell.textContent));
/** With a space that no end of a line takes apart in the place of each "_". */
const unbroken = (text: string) => text.replace(/_/g, "\u00a0");
const lines = () => Array.from(region("Applications by stage").querySelectorAll(".d-split-list li"), (li) => li.textContent);
const note = () => region("Applications by stage").querySelector(".d-stages-note")?.textContent;

it("offers All, By channel and By resume as one group of choices, of which one is chosen", async () => {
  await openAt(now, { apps: [app("a")] });
  const group = within(region("Applications by stage")).getByRole("radiogroup", { name: "Show the stages for" }), radios = within(group).getAllByRole<HTMLInputElement>("radio");
  // The arrow keys go through those that share a name.
  expect([radios.length, new Set(radios.map(({ name }) => name)).size, radios[0].name === ""]).toEqual([3, 1, false]);
  for (const name of ["By channel", "By resume", "All"]) {
    choose(name); expect(within(group).getAllByRole<HTMLInputElement>("radio", { checked: true }).map((radio) => radio.closest("label")?.textContent)).toEqual([name]);
  }
});

it("leads to the flow view, whichever choice is shown, also for somebody who may only look", async () => {
  for (const [canEdit, choices] of [[true, ["All", "By channel", "By resume"]], [false, ["All", "By channel"]]] as const) {
    await openAt(now, { apps: [app("a")], canEdit });
    for (const name of choices) {
      choose(name); expect(within(region("Applications by stage")).getByRole("link", { name: "Flow view" }).getAttribute("href"), `${name} ${canEdit}`).toBe("#/applications?view=flow");
    }
    cleanup();
  }
});

describe("the share", () => {
  it("stands behind the number of those who got this far, and counts who has only an applied date", async () => {
    await openAt(now, { apps: [...many(10, "applied"), ...many(3, "screening"), ...many(12, "rejected", { appliedAt: "2026-12-01" })] });
    expect(shown().slice(2, 5)).toEqual([
      ["10", "25", "Applied, 10 now, 25 got this far"],
      ["3", "3, 12%", "Screening, 3 now, 3 got this far, 12% of those that applied"],
      ["0", "0", "Online assessment, 0 now, 0 got this far"],
    ]);
    expect(note()).toBe("Shares are of those that applied. 13 open, 12 closed: Rejected (12).");
  });
  it("is explained only where one shows: not below ten applied ones, neither of all nor in any row", async () => {
    const five = (channelId: string) => [...many(4, "applied", { channelId }), ...many(1, "screening", { channelId })];
    await openAt(now, { apps: five("linkedin") });
    expect(note()).toBe("5 open."); choose("By channel"); expect(note()).toBe("How many got this far. 5 open."); cleanup();
    await openAt(now, { apps: [...five("linkedin"), ...five("referral")] });
    expect(note()).toBe("Shares are of those that applied. 10 open."); choose("By channel"); expect(note()).toBe("How many got this far. 10 open."); cleanup();
    // Of ten in one row and one in another, only the first has a share.
    await openAt(now, { apps: [...many(9, "applied", { channelId: "linkedin" }), ...many(1, "screening", { channelId: "linkedin" }), ...many(1, "applied", { channelId: "referral" })] });
    choose("By channel"); expect(note()).toBe("How many got this far, and their share of those applied. 11 open.");
  });
  it("is in words where it is less than half a percent", async () => {
    await openAt(now, { apps: [...many(200, "applied"), ...many(1, "screening")] });
    expect(shown()[3]).toEqual(["1", "1, under 1%", "Screening, 1 now, 1 got this far, under 1% of those that applied"]);
    expect(note()).toMatch(/^Shares are of those that applied\./);
  });
  it("is of all where Applied was deleted, and the line below says so", async () => {
    await openAt(now, { settings: withoutApplied, apps: [...many(8, "saved"), ...many(2, "screening")] });
    expect(shown().slice(0, 3).map(([, , words]) => words)).toEqual(["Saved, 8 now, 10 got this far, 100% of all", "Preparing, 0 now, 2 got this far, 20% of all", "Screening, 2 now, 2 got this far, 20% of all"]);
    expect(note()).toBe("Shares are of all. 10 open.");
    choose("By channel");
    expect(note()).toBe("How many got this far, and the share of all in that row. 10 open.");
  });
});

describe("the sentence below the stages", () => {
  // The browser's own copy has five of seven jobs: two more open ones are only in the storage.
  const held = [...many(3, "applied"), app("a"), app("b", "rejected")], jobs = [...held, app("c"), app("d", "offer")];
  /** The page with that copy, and `fail`, which ends the storage for good. */
  async function part(copy: Application[], stored: Application[]) {
    let page!: ReturnType<typeof deafDb>, ending!: ReturnType<typeof failingDb>;
    await openAt(now, { apps: stored, db: (real) => { page = deafDb(real, ["applications"]); page.copy("applications", ...copy); return (ending = failingDb(page.db)).db; } });
    return { answer: () => act(() => page.hear("applications")), fail: async () => { act(() => { ending.fail(); }); await pass(0); } };
  }

  it("says so far while only the browser's own copy is there, whatever the stages are shown for", async () => {
    const { answer } = await part(held, jobs);
    expect(note()).toBe("4 open, 1 closed: Rejected (1) so far.");
    choose("By channel"); expect(note()).toBe("How many got this far. 4 open, 1 closed: Rejected (1) so far.");
    choose("By resume"); expect(note()).toBe("How many got this far. 4 open, 1 closed: Rejected (1) so far.");
    await answer();
    expect(note()).toBe("How many got this far. 6 open, 1 closed: Rejected (1).");
    choose("All"); expect(note()).toBe("6 open, 1 closed: Rejected (1).");
  });
  it("counts only what could be loaded once the storage has failed, but all where it had answered before", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const early = await part(held.slice(0, 4), jobs);
    expect(note()).toBe("4 open so far.");
    await early.fail(); expect(note()).toBe("4 open in what could be loaded."); cleanup();
    const late = await part(held, jobs);
    await late.answer(); await late.fail();
    expect(note()).toBe("6 open, 1 closed: Rejected (1).");
    warned.mockRestore();
  });
  it("is sure of the applications while only the resumes are still to come", async () => {
    await openAt(now, { apps: jobs, db: (real) => { const page = deafDb(real, ["assets"]); page.copy("assets", buildAsset({ kindId: "resume", name: "Data resume" }, "r1", settings.updatedAt)); return page.db; } });
    choose("By resume");
    expect(note()).toBe("How many got this far. 6 open, 1 closed: Rejected (1).");
  });
});

describe("all stages", () => {
  it("draws each bar as the part of all applications", async () => {
    const bars = () => Array.from(region("Applications by stage").querySelectorAll<HTMLElement>(".d-bar i"), (bar) => bar.style.width);
    await openAt(now, { apps: [app("a"), app("b", "applied"), app("c", "rejected", { maxStageRank: 3 }), app("d", "ghosted")] });
    expect(bars().slice(0, 4)).toEqual(["75%", "50%", "50%", "0%"]);
  });
  it("reads each number once: the words are on the link, and what stands beside it is only seen", async () => {
    await openAt(now, { apps: [app("a")] });
    const section = region("Applications by stage"), list = within(section).getByRole("list");
    expect([list.tagName, within(list).getAllByRole("listitem").length]).toEqual(["OL", settings.pickLists.statuses.filter((s) => s.group === "open").length]);
    for (const el of section.querySelectorAll(".d-now, .d-bar, .d-got")) expect(el.closest("[aria-hidden='true']")).toBeTruthy();
    expect(section.querySelector(".d-stages-head")?.textContent).toBe("NowGot this far");
  });
  it("stand side by side up to nine, and mark where nobody is now", async () => {
    await openAt(now, { apps: [app("a"), app("b", "screening")] });
    const section = region("Applications by stage"), zero = Array.from(section.querySelectorAll(".d-stage.d-zero a"), (a) => a.textContent);
    expect([section.style.getPropertyValue("--stages"), section.classList.contains("d-tall")]).toEqual(["9", false]);
    expect([zero.length, zero.slice(0, 3)]).toEqual([7, ["Preparing", "Applied", "Online assessment"]]);
  });
  it("links to the stage whatever its id is", async () => {
    const id = "call & test? 50%";
    await openAt(now, { apps: [app("a")], settings: stages((l) => [...l, { id, label: "Call and test", group: "open", stageRank: 4 }]) });
    const href = screen.getByRole("link", { name: "Call and test, 0 now, 0 got this far" }).getAttribute("href") ?? "";
    expect([parseHash(href).path, parseHash(href).query.get("status")]).toEqual(["/applications", id]);
  });
  it("counts a job that was just marked as applied at its new stage at once", async () => {
    await openAt(now, { apps: [app("Sable Media", "saved", onDay("2026-12-25"))] });
    const words = () => shown().slice(0, 3).map(([, , text]) => text);
    expect(words()).toEqual(["Saved, 1 now, 1 got this far", "Preparing, 0 now, 0 got this far", "Applied, 0 now, 0 got this far"]);
    await press("Mark applied: Apply before the deadline, Sable Media");
    expect(words()).toEqual(["Saved, 0 now, 1 got this far", "Preparing, 0 now, 1 got this far", "Applied, 1 now, 1 got this far"]);
    await pass(500); await press("Undo: Apply before the deadline, Sable Media");
    expect(words()[2]).toBe("Applied, 0 now, 0 got this far");
  });
});

describe("a split", () => {
  /** The stages up to Screening, so that a row is short. */
  const few: Settings = stages((l) => l.filter((s) => s.group !== "open" || s.stageRank <= 4));

  it("has a row for each channel with the share of its own applied ones, and says the same in one line of text", async () => {
    const jobs = [...many(6, "applied", { channelId: "linkedin" }), ...many(4, "screening", { channelId: "linkedin" }), ...many(1, "saved", { channelId: "referral" })];
    await openAt(now, { settings: few, apps: jobs });
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "All" }).checked).toBe(true);
    choose("By channel");
    expect(cells()).toEqual([
      ["Channel", "Saved", "Preparing", "Applied", "Screening"],
      ["LinkedIn", "10", "10", "10", "4, 40%"],
      ["Referral", "1", "0", "0", "0"],
    ]);
    expect(within(screen.getByRole("table")).getAllByRole("columnheader").length).toBe(5);
    expect(Array.from(screen.getByRole("table").querySelectorAll(".d-zero"), (cell) => cell.textContent)).toEqual(["0", "0", "0"]);
    expect(lines()).toEqual(["LinkedInApplied_(10), Screening_(4,_40%)", "ReferralSaved_(1)"].map(unbroken));
    expect([document.querySelector(".d-stages"), region("Applications by stage").style.getPropertyValue("--stages")]).toEqual([null, "4"]);
    choose("All");
    expect([screen.queryByRole("table"), lines(), shown().length]).toEqual([null, [], 4]);
  });
  it("begins the line of text at Applied, also where that stage is archived, and names every stage where it was deleted", async () => {
    const jobs = [...many(2, "screening", { channelId: "linkedin" }), ...many(1, "preparing", { channelId: "referral" })];
    const linesWith = async (set: Settings) => { await openAt(now, { settings: set, apps: jobs }); choose("By channel"); const found = lines(); cleanup(); return found; };
    expect(await linesWith(few)).toEqual(["LinkedInApplied_(2), Screening_(2)", "ReferralSaved_(1), Preparing_(1)"].map(unbroken));
    expect(await linesWith(appliedArchived)).toEqual(["LinkedInScreening_(2)", "ReferralSaved_(1), Preparing_(1)"].map(unbroken));
    expect(await linesWith(withoutApplied)).toEqual(["LinkedInSaved_(2), Preparing_(2), Screening_(2)", "ReferralSaved_(1), Preparing_(1)"].map(unbroken));
  });
  it("keeps two deleted resumes apart, and says so where a job got to no stage", async () => {
    const warned = vi.spyOn(console, "error").mockImplementation(() => {});
    const resume = buildAsset({ kindId: "resume", name: "Backend resume" }, "r1", settings.updatedAt);
    const jobs = [...many(2, "applied", { resumeAssetId: "r1" }), app("b", "saved", { resumeAssetId: "gone1" }), app("c", "rejected", { resumeAssetId: "gone2" })];
    await openAt(now, { settings: few, apps: jobs, assets: [resume] });
    choose("By resume");
    expect(cells()).toEqual([
      ["Resume", "Saved", "Preparing", "Applied", "Screening"],
      ["Backend resume (v1)", "2", "2", "2", "0"],
      ["Deleted resume", "1", "0", "0", "0"],
      ["Deleted resume", "0", "0", "0", "0"],
    ]);
    expect(lines()).toEqual(["Backend resume (v1)Applied_(2)", "Deleted resumeSaved_(1)", "Deleted resume0 at every stage"].map(unbroken));
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });
  it("has one row for all resumes that the browser's own copy lacks, and calls one deleted only once the storage has answered", async () => {
    const [backend, data] = ["Backend resume", "Data resume"].map((name, n) => buildAsset({ kindId: "resume", name }, `r${n + 1}`, settings.updatedAt));
    const jobs = [...many(1, "applied", { resumeAssetId: "r1" }), ...many(2, "applied", { resumeAssetId: "r2" }), app("b", "saved", { resumeAssetId: "gone" }), app("c")];
    const open = async (around = (db: DB) => db) => {
      let page!: ReturnType<typeof deafDb>;
      await openAt(now, { settings: few, apps: jobs, assets: [backend, data], db: (real) => { page = deafDb(real, ["assets"]); page.copy("assets", backend); return around(page.db); } });
      choose("By resume");
      return page;
    };
    const withOne = [["Resume", "Saved", "Preparing", "Applied", "Screening"], ["Resume not loaded", "3", "2", "2", "0"], ["Backend resume (v1)", "1", "1", "1", "0"], ["No resume linked", "1", "0", "0", "0"]];
    const page = await open();
    expect([cells(), lines()[0]]).toEqual([withOne, unbroken("Resume not loadedApplied_(2)")]);
    await act(() => page.hear("assets"));
    expect(cells().slice(1).map(([name, saved]) => [name, saved])).toEqual([["Data resume (v1)", "2"], ["Backend resume (v1)", "1"], ["Deleted resume", "1"], ["No resume linked", "1"]]); cleanup();
    let ending!: ReturnType<typeof failingDb>;
    await open((db) => (ending = failingDb(db)).db);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(() => { ending.fail(); }); await pass(0);
    expect(cells()).toEqual(withOne);
    warned.mockRestore();
  });
  it("calls a resume that this page saw go deleted before the storage has answered, and the others not loaded", async () => {
    const [backend, data] = ["Backend resume", "Data resume"].map((name, n) => buildAsset({ kindId: "resume", name }, `r${n + 1}`, settings.updatedAt));
    const jobs = [...many(1, "applied", { resumeAssetId: "r1" }), app("b", "saved", { resumeAssetId: "r2" })];
    const real = await openAt(now, { settings: few, apps: jobs, assets: [backend, data], hash: "#/assets/r1", db: (stored) => { const page = deafDb(stored, ["assets"]); page.copy("assets", backend); return page.db; } });
    await real.doc("assets/r1").delete(); // on another device
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Shorter" } }); fireEvent.blur(screen.getByLabelText("Notes")); await pass(0);
    await go("#/");
    choose("By resume");
    expect(cells().slice(1).map(([name, saved]) => [name, saved]).sort()).toEqual([["Deleted resume", "1"], ["Resume not loaded", "1"]]);
  });
  it("counts a job that was just marked as applied at its new stage at once", async () => {
    await openAt(now, { settings: few, apps: [app("Sable Media", "saved", onDay("2026-12-25"))] });
    choose("By channel");
    expect([cells()[1], lines()]).toEqual([["Company site", "1", "0", "0", "0"], ["Company siteSaved_(1)"].map(unbroken)]);
    await press("Mark applied: Apply before the deadline, Sable Media");
    expect([cells()[1], lines()]).toEqual([["Company site", "1", "1", "1", "0"], ["Company siteApplied_(1)"].map(unbroken)]);
  });
  it("shows the new name of a resume that was renamed on another device", async () => {
    const resume = buildAsset({ kindId: "resume", name: "Backend resume" }, "r1", settings.updatedAt);
    const db = await openAt(now, { apps: [app("a", "saved", { resumeAssetId: "r1" })], assets: [resume] });
    choose("By resume");
    expect(screen.getByRole("rowheader", { name: "Backend resume (v1)" })).toBeTruthy();
    await act(() => db.doc("assets/r1").set({ ...resume, name: "Platform resume", version: "v2" })); await pass(0);
    expect(screen.getAllByRole("rowheader").map((header) => header.textContent)).toEqual(["Platform resume (v2)"]);
  });
  it("follows stages and channels that were changed on another device, and so does All", async () => {
    const db = await openAt(now, { settings: few, apps: [app("a", "applied")] });
    choose("By channel");
    expect(cells()).toEqual([["Channel", "Saved", "Preparing", "Applied", "Screening"], ["Company site", "1", "1", "1", "0"]]);
    const { statuses, channels } = few.pickLists;
    const changed: Settings = { ...few, pickLists: { ...few.pickLists,
      statuses: statuses.filter(({ id }) => id !== "preparing").map((s) => (s.id === "screening" ? { ...s, label: "Phone call" } : s)),
      channels: channels.map((c) => (c.id === "company-site" ? { ...c, label: "Careers page" } : c)) } };
    await act(() => db.doc(SETTINGS_PATH).set({ ...changed })); await pass(0);
    expect(cells()).toEqual([["Channel", "Saved", "Applied", "Phone call"], ["Careers page", "1", "1", "0"]]);
    choose("All");
    expect(shown().map(([, , words]) => words)).toEqual(["Saved, 0 now, 1 got this far", "Applied, 1 now, 1 got this far", "Phone call, 0 now, 0 got this far"]);
  });
  it("stays chosen when a minute passes, and is by channel only for somebody who may only look", async () => {
    await openAt(now, { apps: [app("a")] });
    choose("By channel"); await pass(60_000);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "By channel" }).checked).toBe(true); cleanup();
    await openAt(now, { apps: [app("a")], canEdit: false });
    expect(screen.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent?.trim())).toEqual(["All", "By channel"]);
    choose("By channel");
    expect(screen.getByRole("rowheader", { name: "Company site" })).toBeTruthy();
  });
});
