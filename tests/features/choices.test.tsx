import { afterEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { DateTime } from "luxon";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { makeDeadline } from "../../src/domain/dates";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep, type NewApplication } from "../../src/domain/factories";
import type { Application, Settings } from "../../src/domain/types";
import { heldDb } from "../store/gatedDb";

// What a person chooses on a page, in the whole app, while the storage takes its time.

const NOW = "2026-09-11T00:00:00.000Z";
const REFUSED = "That change was rejected as invalid.";
/** The message about a choice that goes back: which one it was, and then the reason. */
const notSaved = (what: string) => `${what} was not saved. ${REFUSED}`, notMoved = (what: string) => `${what} was not moved. ${REFUSED}`;
const job = (id: string, title: string, extra: Partial<NewApplication> = {}) => buildApplication({ companyId: "co_1", title, countryId: "CA", channelId: "linkedin", statusId: "saved", ...extra }, id, NOW);

const RECORDS: Record<string, object> = {
  "settings/main": defaultSettings("America/Toronto", NOW),
  "profile/main": { ...defaultProfile(NOW), addresses: [{ countryId: "CA", lines: "1 Bay St" }, { countryId: "KR", lines: "2 Mapo-daero" }, { countryId: "US", lines: "3 Main St" }] },
  "companies/co_1": buildCompany({ name: "Fernway" }, "co_1", NOW),
  "companies/co_2": buildCompany({ name: "Oakline" }, "co_2", NOW),
  "applications/app_1": job("app_1", "Baker"),
  "applications/app_2": job("app_2", "Miller"),
  // Only a closed one says why it was closed.
  "applications/app_3": job("app_3", "Cook", { statusId: "rejected" }),
  // It was changed after the others.
  "applications/app_4": { ...job("app_4", "Driver", { statusId: "applied" }), updatedAt: "2026-09-12T00:00:00.000Z" },
  "assets/as_1": buildAsset({ kindId: "resume", name: "Backend resume" }, "as_1", NOW),
  "assets/as_2": buildAsset({ kindId: "cover-letter", name: "Letter" }, "as_2", NOW),
  "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "referrer", companyId: "co_1" }, "ct_1", NOW),
  "interviews/iv_1": buildInterview({ applicationId: "app_1", roundTypeId: "coding", prepChecklist: [{ id: "ck_1", text: "Read the posting", done: false }, { id: "ck_2", text: "Call Noor", done: true }] }, "iv_1", NOW),
  "answers/an_1": buildAnswer({ kindId: "answer", title: "Why us" }, "an_1", NOW),
  "prep/pr_1": buildPrep({ kindId: "coding", title: "Two Sum" }, "pr_1", NOW),
};

/** Opens a page on a storage whose saves wait until they `land` or are refused, the oldest first. */
async function open(hash: string, { canEdit = true, records = {} as Record<string, object> } = {}) {
  const db = createFakeDb();
  const put = (path: string, body: object) => db.doc(path).set(body as Record<string, unknown>);
  for (const [path, body] of Object.entries({ ...RECORDS, ...records })) await put(path, body);
  const slow = heldDb(db), writes: string[] = [], reads: string[] = [];
  const counted = { ...slow.db, doc: (path: string) => {
    const ref = slow.db.doc(path);
    return { ...ref, get: () => { reads.push(path); return ref.get(); }, set: (body: Record<string, unknown>) => { writes.push(path); return ref.set(body); } };
  } } as unknown as DB;
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(counted), user: Promise.resolve({ canEdit: async () => canEdit }) }} />);
  const isDrawer = /^#\/[a-z]+\/[a-z]/.test(hash);
  // As a drawer opens, it takes the focus once.
  const isOpen = () => (isDrawer ? document.querySelector("[role=dialog]")?.contains(document.activeElement) : !!document.querySelector("main h1"));
  await waitFor(() => expect(isOpen()).toBe(true), { timeout: 10_000 });
  const release = (ok: boolean) => act(() => slow.release(ok));
  return {
    land: () => release(true),
    refuse: () => release(false),
    /** What the storage was asked to store since the last time. */
    writes: async () => { await act(() => new Promise<void>((done) => { setTimeout(done, 0); })); return writes.splice(0); },
    /** What it was asked for since the last time, one record at a time. */
    reads: () => reads.splice(0),
    stored: async <T,>(path: string) => (await db.doc(path).get()).data() as T,
    /** What another window writes, or deletes. */
    elsewhere: (path: string, body: object) => act(() => put(path, body)),
    goneElsewhere: (path: string) => act(() => db.doc(path).delete()),
  };
}

// Found directly: role queries are slow on pages of this size.
const inFront = () => document.querySelector<HTMLElement>("[role=dialog]") ?? document.body;
/** The name a drop-down or a check box has for the person. */
const nameOf = (box: HTMLSelectElement | HTMLInputElement) => box.getAttribute("aria-label") ?? (box.labels?.[0]?.querySelector(".field-label") ?? box.labels?.[0])?.textContent ?? "";
const dropDowns = () => [...inFront().querySelectorAll("select")];
const tickBoxes = () => [...inFront().querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
function named<T extends HTMLSelectElement | HTMLInputElement>(boxes: T[], name: string): T {
  const box = boxes.find((one) => nameOf(one) === name);
  if (!box) throw new Error(`"${name}" is not on the page. It has ${boxes.map(nameOf).join(", ")}.`);
  return box;
}
const dropDown = (name: string) => named(dropDowns(), name);
const tickBox = (name: string) => named(tickBoxes(), name);
const choose = (name: string, value: string) => { fireEvent.change(dropDown(name), { target: { value } }); };
/** What a browser does as a key goes to a closed drop-down and leads to another entry. */
const step = (name: string, value: string, key = "ArrowDown") => { fireEvent.keyDown(dropDown(name), { key }); choose(name, value); };
const enter = (name: string) => { fireEvent.keyDown(dropDown(name), { key: "Enter" }); };
const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { window.addEventListener("hashchange", () => setTimeout(done, 0), { once: true }); }); });
const seen = new WeakSet<Element>();
/** The messages that have come up since the last time. */
const newMessages = () => [...document.querySelectorAll(".toast")].filter((toast) => !seen.has(toast)).map((toast) => { seen.add(toast); return toast.querySelector("p")?.textContent; });

/** Those that change nothing by themselves: one is only looked through with them, or they belong to a time or to something new. */
const SAVES_NOTHING = ["Deadline timezone", "Scheduled timezone", "List", "Where it belongs", "Collection to export"];

const JOB = ["Company", "Level", "Role family", "Employment type", "Hiring track", "Work mode", "Country", "Channel", "Resume version", "Cover letter", "Referrer", "Recruiter", "Period", "Sponsorship needed", "Sponsorship offered"];
/** Every drop-down of a page that saves a choice at once. */
const PAGES: [hash: string, names: string[]][] = [
  ["#/applications/app_1", ["Application status", "Application tier", ...JOB]],
  ["#/applications/app_3", ["Application status", "Application tier", ...JOB, "Closed reason"]],
  ["#/companies/co_1", ["Canada sponsorship", "United States sponsorship", "Korea sponsorship"]],
  ["#/contacts/ct_1", ["Relationship", "Company", "Referral status"]],
  ["#/interviews/iv_1", ["Round type", "Format", "Outcome"]],
  ["#/answers/an_1", ["Kind", "Language"]],
  ["#/assets/as_1", ["Kind"]],
  ["#/prep/pr_1", ["Kind", "Difficulty"]],
  ["#/profile", ["Addresses 1 Country", "Addresses 2 Country", "Addresses 3 Country", "Canada sponsorship needed", "United States sponsorship needed", "Korea sponsorship needed"]],
];
const another = (box: HTMLSelectElement) => [...box.options].map((option) => option.value).find((value) => value && value !== box.value) as string;

describe("a drop-down shows a choice at once", () => {
  it.each(PAGES)("on %s, all of them", async (hash, names) => {
    const { land, refuse } = await open(hash);
    expect(dropDowns().map(nameOf).filter((name) => !SAVES_NOTHING.includes(name))).toEqual(names);
    const [atOnce, refused, landed]: [string, string][][] = [[], [], []], right: typeof atOnce = [], before: typeof atOnce = [];
    // Backwards, since the first ones decide what else is on the page.
    for (const name of [...names].reverse()) {
      const box = dropDown(name), old = box.value, next = another(box);
      before.push([name, old]);
      right.push([name, next]);
      choose(name, next);
      atOnce.push([name, box.value]);
      expect([name, box.disabled, newMessages()]).toEqual([name, false, []]);
      await refuse();
      refused.push([name, box.value]);
      expect([name, newMessages()]).toEqual([name, [notSaved(name)]]);
      choose(name, next);
      await land();
      landed.push([name, box.isConnected ? box.value : "gone"]);
    }
    expect(atOnce).toEqual(right);
    expect(refused).toEqual(before);
    expect(landed).toEqual(right);
  }, 30_000);

  it.each<[string, string, unknown]>([
    ["Home timezone", "Asia/Seoul", { homeTz: "Asia/Seoul" }],
    ["Color offer", "amber", { color: "amber" }],
    // It stands somewhere else in the list then.
    ["Group final", "lost", { group: "lost" }],
  ])("in Settings, %s", async (name, next, right) => {
    const { land, refuse, stored } = await open("#/settings");
    const old = dropDown(name).value;
    choose(name, next);
    expect(dropDown(name).value).toBe(next);
    await refuse();
    expect([dropDown(name).value, newMessages()]).toEqual([old, [notSaved(name)]]);
    choose(name, next);
    await land();
    expect(dropDown(name).value).toBe(next);
    const settings = await stored<Settings>("settings/main");
    expect("homeTz" in (right as object) ? settings : settings.pickLists.statuses.find(({ id }) => name.endsWith(` ${id}`))).toMatchObject(right as object);
  });

  it("also when nothing is chosen", async () => {
    const { land, stored } = await open("#/applications/app_1", { records: { "applications/app_1": { ...RECORDS["applications/app_1"], levelId: "senior" } } });
    choose("Level", "");
    expect(dropDown("Level").selectedOptions[0].text).toBe("—");
    await land();
    expect([dropDown("Level").value, (await stored<Application>("applications/app_1")).levelId]).toEqual(["", undefined]);
  });

  it("so that a tier can be taken away again", async () => {
    const { land, stored } = await open("#/applications/app_1", { records: { "applications/app_1": { ...RECORDS["applications/app_1"], tier: "A" } } });
    expect([dropDown("Application tier").value, [...dropDown("Application tier").options].map((option) => option.text)]).toEqual(["A", ["—", "A", "B", "C"]]);
    choose("Application tier", "");
    await land();
    expect([dropDown("Application tier").selectedOptions[0].text, (await stored<Application>("applications/app_1")).tier]).toEqual(["—", null]);
  });

  it("and is gray for an entry that has no color", async () => {
    await open("#/settings");
    choose("List", "channels");
    expect(["Color linkedin", "Color referral"].map((name) => dropDown(name).value)).toEqual(["gray", "gray"]);
  });

  it("and names each one that goes back, where several are refused", async () => {
    const { refuse } = await open("#/applications/app_1");
    const three = [["Level", "senior"], ["Work mode", "remote"], ["Hiring track", "susi"]] as const;
    for (const [name, value] of three) choose(name, value);
    for (const [name] of three) await refuse();
    expect([newMessages(), three.map(([name]) => dropDown(name).value)]).toEqual([three.map(([name]) => notSaved(name)), ["", "", ""]]);
  });

  it("and the second of two quick choices until that is saved too, also when the first one is refused, of which nothing is said then", async () => {
    const { land, refuse, stored } = await open("#/applications/app_1");
    choose("Application status", "applied");
    choose("Application status", "screening");
    await refuse();
    expect([dropDown("Application status").value, newMessages()]).toEqual(["screening", []]);
    await land();
    expect([dropDown("Application status").value, (await stored<Application>("applications/app_1")).statusId, newMessages()]).toEqual(["screening", "screening", []]);
    // The next one is the last one again.
    choose("Application status", "applied");
    await refuse();
    expect([dropDown("Application status").value, newMessages()]).toEqual(["screening", [notSaved("Application status")]]);
  });

  it("and says once, for the last of three that are all refused, that it was not saved, also where the first one was", async () => {
    const { land, refuse } = await open("#/applications/app_1");
    for (const tier of ["A", "B", "C", "A"]) choose("Application tier", tier);
    await land();
    for (const said of [[], [], [notSaved("Application tier")]]) {
      await refuse();
      expect([dropDown("Application tier").value, newMessages()]).toEqual(["A", said]);
    }
  });

  it("and stays with its row when the rows change their places meanwhile", async () => {
    const { refuse, elsewhere, stored } = await open("#/profile");
    const rows = () => dropDowns().filter((box) => nameOf(box).startsWith("Addresses")).map((box) => box.value);
    choose("Addresses 3 Country", "CA");
    expect(rows()).toEqual(["CA", "KR", "CA"]);
    const profile = await stored<{ addresses: object[] }>("profile/main");
    await elsewhere("profile/main", { ...profile, addresses: profile.addresses.slice(1) });
    expect(rows()).toEqual(["KR", "CA"]);
    await refuse();
    expect(rows()).toEqual(["KR", "US"]);
  });

  it("and not in the next record that is opened", async () => {
    const { land } = await open("#/applications/app_1");
    choose("Application status", "screening");
    await act(async () => { window.location.hash = "#/applications/app_2"; await new Promise((done) => { setTimeout(done, 0); }); });
    await waitFor(() => expect(inFront().querySelector(".drawer-title")?.textContent).toContain("Miller"));
    expect(dropDown("Application status").value).toBe("saved");
    await land();
    expect(dropDown("Application status").value).toBe("saved");
  });
});

describe("a choice made by keys", () => {
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  /** An arrow on a closed drop-down, in the browsers that go to the next entry with it. */
  const arrow = (name: string) => { const { options, selectedIndex } = dropDown(name); step(name, options[selectedIndex + 1].value); };
  const moves = ({ activity }: Application) => activity.map(({ type, from, to }) => [type, from, to]);
  const CHANGED = "This was changed elsewhere in the meantime, and you now see what is stored.";
  afterEach(() => { vi.useRealTimers(); });

  it("goes from Applied to Offer in four steps, and leaves one save and one entry in the activity", async () => {
    const settings = defaultSettings("America/Toronto", NOW);
    settings.pickLists.statuses = settings.pickLists.statuses.map((stage) => (stage.id === "oa" ? { ...stage, archived: true } : stage));
    const { land, writes, stored } = await open("#/applications/app_4", { records: { "settings/main": settings } });
    await writes();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const shown: string[] = [];
    for (let n = 0; n < 4; n++) {
      if (n > 0) await tick(100);
      arrow("Application status");
      shown.push(dropDown("Application status").value);
    }
    expect(shown).toEqual(["screening", "interviewing", "final", "offer"]);
    await tick(999);
    const waits = inFront().textContent?.includes("Saving…");
    await tick(1);
    vi.useRealTimers();
    expect([waits, await writes()]).toEqual([false, ["applications/app_4"]]);
    await land();
    const app = await stored<Application>("applications/app_4");
    expect([app.statusId, moves(app), await writes(), dropDown("Application status").value, newMessages()]).toEqual(["offer", [["status", "applied", "offer"]], [], "offer", []]);
  });

  it.each(PAGES)("on %s shows at once and waits, in all of the drop-downs, and says its name when it is refused", async (hash, names) => {
    const { refuse, writes } = await open(hash);
    await writes();
    for (const name of [...names].reverse()) {
      const box = dropDown(name), old = box.value, next = another(box);
      step(name, next);
      expect([name, box.value, await writes()]).toEqual([name, next, []]);
      step(name, old, "ArrowUp");
      enter(name);
      expect([name, box.value, await writes()]).toEqual([name, old, []]);
      step(name, next);
      enter(name);
      expect([name, box.value, (await writes()).length]).toEqual([name, next, 1]);
      await refuse();
      expect([name, box.value, newMessages()]).toEqual([name, old, [notSaved(name)]]);
    }
  }, 30_000);

  it.each<[string, string, string]>([["Home timezone", "Asia/Seoul", "#/settings"], ["Color offer", "amber", "#/settings"], ["Group final", "lost", "#/settings"], ["Deadline timezone", "Asia/Seoul", "#/applications/app_1"], ["Scheduled timezone", "Asia/Seoul", "#/interviews/iv_1"]])("in %s waits too", async (name, next, hash) => {
    const at = "2026-12-20T20:00:00.000Z", tz = "America/Toronto";
    const { land, writes } = await open(hash, { records: { "applications/app_1": { ...RECORDS["applications/app_1"], deadline: { at, tz, dateOnly: false } }, "interviews/iv_1": { ...RECORDS["interviews/iv_1"], scheduledAt: { at, tz } } } });
    await writes();
    step(name, next);
    expect([dropDown(name).value, await writes()]).toEqual([next, []]);
    enter(name);
    expect((await writes()).length).toBe(1);
    await land();
    expect([dropDown(name).value, newMessages()]).toEqual([next, []]);
  });

  it("leaves a home timezone that no browser knows in its list, where it can be gone back to", async () => {
    const ZONE = "Home timezone", { writes } = await open("#/settings", { records: { "settings/main": defaultSettings("KST", NOW) } });
    const now = () => [dropDown(ZONE).value, [...dropDown(ZONE).options].some(({ value }) => value === "KST")];
    await writes();
    expect(now()).toEqual(["KST", true]);
    step(ZONE, "Asia/Seoul");
    expect(now()).toEqual(["Asia/Seoul", true]);
    step(ZONE, "KST", "ArrowUp");
    enter(ZONE);
    expect([now(), await writes(), newMessages()]).toEqual([["KST", true], [], []]);
  });

  it("goes back to the first stage also where the job was closed and opened again while the choice before it was on its way", async () => {
    const { land, stored } = await open("#/applications/app_1");
    choose("Application status", "applied");
    await go("#/prep");
    await go("#/applications/app_1");
    expect(dropDown("Application status").value).toBe("saved");
    for (const stage of ["preparing", "saved"]) step("Application status", stage);
    enter("Application status");
    await land();
    await land();
    const app = await stored<Application>("applications/app_1");
    expect([app.statusId, moves(app), dropDown("Application status").value, newMessages()]).toEqual(["saved", [["status", "saved", "applied"], ["status", "applied", "saved"]], "saved", []]);
  });

  it("writes nothing when it is back at the start while the choice in another drop-down is on its way", async () => {
    const { land, writes, stored } = await open("#/applications/app_1");
    await writes();
    choose("Level", "senior");
    for (const stage of ["preparing", "saved"]) step("Application status", stage);
    enter("Application status");
    await land();
    const app = await stored<Application>("applications/app_1");
    expect([await writes(), app.statusId, app.levelId, moves(app), newMessages()]).toEqual([["applications/app_1"], "saved", "senior", [], []]);
  });

  it.each([["", false], [", also when its own is saved meanwhile", true]])("writes nothing more when it is back at its own last one while the choice in another drop-down is on its way%s", async (_, isSaved) => {
    const { land, writes, stored } = await open("#/applications/app_1");
    await writes();
    choose("Level", "senior");
    choose("Work mode", "remote");
    step("Level", "junior");
    if (isSaved) await land();
    step("Level", "senior");
    enter("Level");
    for (let n = 0; n < 3; n++) await land();
    const { levelId, workModeId } = await stored<Application>("applications/app_1");
    expect([await writes(), levelId, workModeId, dropDown("Level").value, newMessages()]).toEqual([["applications/app_1", "applications/app_1"], "senior", "remote", "senior", []]);
  });

  it("in two drop-downs, from one to the next with Tab, saves each its own", async () => {
    const { land, writes, stored } = await open("#/applications/app_1");
    await writes();
    act(() => dropDown("Level").focus());
    step("Level", "senior", "s");
    act(() => dropDown("Work mode").focus());
    step("Work mode", "remote", "r");
    expect(await writes()).toEqual(["applications/app_1"]);
    act(() => dropDown("Country").focus());
    await land();
    await land();
    const { levelId, workModeId } = await stored<Application>("applications/app_1");
    expect([levelId, workModeId, await writes()]).toEqual(["senior", "remote", ["applications/app_1"]]);
  });

  it.each<[string, () => unknown]>([["another record is opened", () => go("#/applications/app_2")], ["the drawer is closed with Escape", () => fireEvent.keyDown(dropDown("Application status"), { key: "Escape" })]])("is saved for its own record when %s", async (_, leave) => {
    const { land, writes, stored } = await open("#/applications/app_1");
    await writes();
    step("Application status", "applied");
    step("Application status", "screening");
    await leave();
    await waitFor(() => expect(document.querySelector(".drawer-title")?.textContent ?? "").not.toContain("Baker"));
    expect(await writes()).toEqual(["applications/app_1"]);
    await land();
    const [one, two] = [await stored<Application>("applications/app_1"), await stored<Application>("applications/app_2")];
    expect([moves(one), two.statusId, newMessages()]).toEqual([[["status", "saved", "screening"]], "saved", []]);
  });

  it("stays in the box when news come in, and goes over none of them", async () => {
    const { writes, elsewhere, stored, land } = await open("#/applications/app_1"), old = RECORDS["applications/app_1"];
    await writes();
    step("Application status", "applied");
    await elsewhere("applications/app_1", { ...old, statusId: "rejected", city: "Seoul" });
    expect(dropDown("Application status").value).toBe("applied");
    step("Application status", "screening");
    enter("Application status");
    expect([await writes(), dropDown("Application status").value, newMessages()]).toEqual([[], "rejected", [`Application status was not saved. ${CHANGED}`]]);
    // News of something else are no hindrance.
    step("Application status", "applied");
    await elsewhere("applications/app_1", { ...old, statusId: "rejected", city: "Busan" });
    enter("Application status");
    await land();
    const { statusId, city } = await stored<Application & { city: string }>("applications/app_1");
    expect([statusId, city, newMessages()]).toEqual(["applied", "Busan", []]);
  });

  it("leaves nothing to save and nothing to say when somebody else has chosen the same meanwhile", async () => {
    const { writes, elsewhere, stored } = await open("#/applications/app_1"), old = RECORDS["applications/app_1"];
    await writes();
    step("Application status", "applied");
    await elsewhere("applications/app_1", { ...old, statusId: "screening" });
    step("Application status", "screening");
    enter("Application status");
    const written = await writes(), app = await stored<Application>("applications/app_1");
    expect([written, app.statusId, moves(app), dropDown("Application status").value, newMessages()]).toEqual([[], "screening", [], "screening", []]);
  });

  describe("after one that was refused, because another window had changed the same", () => {
    const STATUS = "Application status", old = RECORDS["applications/app_1"];
    /** "Applied" is refused, since another window has stored "Final round" by then, and a newer choice waits. */
    async function refused() {
      const page = await open("#/applications/app_1");
      await page.writes();
      choose(STATUS, "applied");
      const other = page.elsewhere("applications/app_1", { ...old, statusId: "final" });
      step(STATUS, "oa");
      await other;
      expect([await page.writes(), dropDown(STATUS).value, newMessages()]).toEqual([[], "oa", []]);
      return page;
    }

    it("goes over that no more than the first one, also back at the stage they knew, and says so once", async () => {
      const { writes, stored } = await refused();
      step(STATUS, "saved", "ArrowUp");
      enter(STATUS);
      expect([await writes(), dropDown(STATUS).value, newMessages()]).toEqual([[], "final", [`Application status was not saved. ${CHANGED}`]]);
      // Now they know. Going away and back again saves nothing and says nothing.
      step(STATUS, "oa", "ArrowUp");
      step(STATUS, "final");
      enter(STATUS);
      expect([await writes(), dropDown(STATUS).value, newMessages(), moves(await stored<Application>("applications/app_1"))]).toEqual([[], "final", [], []]);
    });

    it("is said also of two quick ones made by hand, of which the second goes back to the stage they knew", async () => {
      const { writes, elsewhere } = await open("#/applications/app_1");
      await writes();
      choose(STATUS, "applied");
      const other = elsewhere("applications/app_1", { ...old, statusId: "final" });
      choose(STATUS, "saved");
      await other;
      expect([await writes(), dropDown(STATUS).value, newMessages()]).toEqual([[], "final", [`Application status was not saved. ${CHANGED}`]]);
    });

    it("says only that the job was deleted, where that has happened by then", async () => {
      const { goneElsewhere, writes } = await refused();
      await goneElsewhere("applications/app_1");
      expect([await writes(), newMessages()]).toEqual([[], ["Application status was not saved. This is no longer in the storage, or you may no longer see it."]]);
    });
  });

  it("is named when its record is deleted in another window meanwhile", async () => {
    const { writes, goneElsewhere } = await open("#/applications/app_1");
    await writes();
    step("Application status", "applied");
    await goneElsewhere("applications/app_1");
    expect([await writes(), newMessages()]).toEqual([[], ["Application status was not saved. This is no longer in the storage, or you may no longer see it."]]);
  });
});

describe("the save indicator, when a choice is still on its way as the next one is made", () => {
  afterEach(() => { vi.useRealTimers(); });
  const indicator = () => [...document.querySelectorAll(".save-indicator")].map((one) => one.textContent).join("");
  const PLACES: [string, hash: string, name: string, message: string][] = [
    ["in the drawer", "#/applications/app_1", "Application status", notSaved("Application status")],
    ["on the board", "#/applications?view=board", "Move Fernway · Baker to", notMoved("Baker, Fernway")],
  ];

  it.each(PLACES)("%s goes on with the newer one after the earlier one has failed, and says how it ends", async (_, hash, name, message) => {
    const { land, refuse } = await open(hash);
    const two = async () => {
      for (const stage of ["applied", "screening"]) choose(name, stage);
      expect(indicator()).toBe("Saving…");
      await refuse();
      expect([indicator(), dropDown(name).value, newMessages()]).toEqual(["Saving…", "screening", []]);
    };
    await two();
    await refuse();
    expect([indicator(), dropDown(name).value, newMessages()]).toEqual(["Failed, retry", "saved", [message]]);
    await two();
    await land();
    expect([indicator(), dropDown(name).value, newMessages()]).toEqual(["Saved", "screening", []]);
  });

  it.each(PLACES)("%s says nothing of one that was saved before the last one has ended, and a failure of that one stays", async (_, hash, name, message) => {
    const { land, refuse } = await open(hash), said: string[] = [];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const row = async (stages: string[], ...ends: (() => Promise<unknown>)[]) => {
      for (const stage of stages) choose(name, stage);
      for (const end of [() => {}, ...ends, () => act(async () => { await vi.advanceTimersByTimeAsync(1500); })]) { await end(); said.push(indicator()); }
      return [said.splice(0), dropDown(name).value, newMessages()];
    };
    expect(await row(["applied", "screening", "offer"], land, refuse, land)).toEqual([["Saving…", "Saving…", "Saving…", "Saved", ""], "offer", []]);
    expect(await row(["applied", "screening"], land, refuse)).toEqual([["Saving…", "Saving…", "Failed, retry", "Failed, retry"], "applied", [message]]);
  });

  it.each(PLACES)("%s is empty while the newer one waits, and stays so when they go back to the start", async (_, hash, name) => {
    const { refuse, writes, stored } = await open(hash);
    choose(name, "applied");
    step(name, "screening");
    await refuse();
    expect([indicator(), dropDown(name).value, newMessages()]).toEqual(["", "screening", []]);
    await writes();
    step(name, "saved", "ArrowUp");
    enter(name);
    expect([await writes(), indicator(), dropDown(name).value, newMessages(), (await stored<Application>("applications/app_1")).statusId]).toEqual([[], "", "saved", [], "saved"]);
  });
});

describe("a check box shows a choice at once", () => {
  it.each<[string, string, string, boolean, called: string]>([
    ["of a pick list", "#/settings", "Archive offer", false, "Archive offer"],
    ["of a checklist", "#/interviews/iv_1", "Read the posting", false, 'The tick of "Read the posting"'],
    ["of a checklist that is ticked", "#/interviews/iv_1", "Call Noor", true, 'The tick of "Call Noor"'],
  ])("%s", async (_, hash, name, before, called) => {
    const { land, refuse } = await open(hash);
    const isDone = () => tickBox(name).closest("label")?.querySelector("span")?.className === "done", inList = hash !== "#/settings";
    const now = () => [tickBox(name).checked, isDone(), tickBox(name).disabled];
    const [old, next] = [before, !before].map((on) => [on, inList && on, false]);
    expect(now()).toEqual(old);
    fireEvent.click(tickBox(name));
    expect(now()).toEqual(next);
    await refuse();
    expect([now(), newMessages()]).toEqual([old, [notSaved(called)]]);
    fireEvent.click(tickBox(name));
    await land();
    expect([now(), newMessages()]).toEqual([next, []]);
  });

  it.each<[string, unknown, string]>([["nothing", "", "This item"], ["blanks", "  ", "This item"], ["a number", 5, 'The tick of "5"']])("and is named after its text, which can be %s", async (_, text, called) => {
    const round = { ...RECORDS["interviews/iv_1"], prepChecklist: [{ id: "ck_1", text, done: false }] };
    const { refuse } = await open("#/interviews/iv_1", { records: { "interviews/iv_1": round } });
    fireEvent.click(document.querySelector(".checklist input") as HTMLInputElement);
    await refuse();
    expect(newMessages()).toEqual([notSaved(called)]);
  });

  it("so that two quick clicks on Archive end archived and then not archived", async () => {
    const { land, stored } = await open("#/settings");
    const archived = async () => (await stored<Settings>("settings/main")).pickLists.statuses.find((s) => s.id === "offer")?.archived;
    fireEvent.click(tickBox("Archive offer"));
    expect(tickBox("Archive offer").checked).toBe(true);
    fireEvent.click(tickBox("Archive offer"));
    expect(tickBox("Archive offer").checked).toBe(false);
    await land();
    expect([tickBox("Archive offer").checked, await archived()]).toEqual([false, true]);
    await land();
    expect([tickBox("Archive offer").checked, await archived()]).toEqual([false, false]);
  });

  it("and keeps a tick with its own entry when the one before it is removed elsewhere meanwhile", async () => {
    const list = ["One", "Two", "Three"].map((text, i) => ({ id: `ck_${i + 1}`, text, done: false })), round = { ...RECORDS["interviews/iv_1"], prepChecklist: list };
    const { land, elsewhere } = await open("#/interviews/iv_1", { records: { "interviews/iv_1": round } });
    const ticks = () => tickBoxes().filter((one) => one.closest(".checklist")).map((one) => [nameOf(one), one.checked]);
    fireEvent.click(tickBox("Two"));
    await elsewhere("interviews/iv_1", { ...round, prepChecklist: list.slice(1) });
    expect(ticks()).toEqual([["Two", true], ["Three", false]]);
    await land();
    expect(ticks()).toEqual([["Two", true], ["Three", false]]);
  });

  it("so that two quick clicks on two entries of a checklist show both", async () => {
    const { land, refuse } = await open("#/interviews/iv_1");
    const both = () => ["Read the posting", "Call Noor"].map((name) => tickBox(name).checked);
    fireEvent.click(tickBox("Read the posting"));
    fireEvent.click(tickBox("Call Noor"));
    expect(both()).toEqual([true, false]);
    await refuse();
    expect(both()).toEqual([false, false]);
    await land();
    expect(both()).toEqual([false, false]);
  });
});

describe("a rating", () => {
  it.each([["#/applications/app_1", "Desire"], ["#/applications/app_1", "Fit"], ["#/applications/app_1", "Likelihood"], ["#/interviews/iv_1", "Self rating"], ["#/prep/pr_1", "Confidence"]])("on %s has its name in the message when it is not saved: %s", async (hash, name) => {
    const { land, refuse } = await open(hash);
    const dot = (n: number) => inFront().querySelector(`[aria-label="${name} ${n}"]`) as HTMLButtonElement, shown = () => [1, 2, 3, 4, 5].filter((n) => dot(n).getAttribute("aria-pressed") === "true");
    fireEvent.click(dot(4));
    await refuse();
    expect([shown(), newMessages()]).toEqual([[], [notSaved(name)]]);
    // Of two quick ones, only the last can go back.
    for (const n of [4, 5]) fireEvent.click(dot(n));
    await refuse();
    expect(newMessages()).toEqual([]);
    await land();
    expect([shown(), newMessages()]).toEqual([[5], []]);
  });
});

describe("what is chosen in any other control", () => {
  const press = (within: string, name: string) => {
    const button = [...inFront().querySelectorAll<HTMLElement>(within)].flatMap((part) => [...part.querySelectorAll("button")]).find((one) => one.textContent === name);
    if (!button) throw new Error(`There is no "${name}".`);
    fireEvent.click(button);
    return button;
  };

  it.each([["#/answers/an_1", "Themes"], ["#/assets/as_1", "Target countries"], ["#/assets/as_1", "Target role families"], ["#/interviews/iv_1", "Interviewers"]])("on %s has its name in the message when it is not saved: %s", async (hash, name) => {
    const { refuse } = await open(hash);
    const group = [...inFront().querySelectorAll("[role=group]")].find((one) => document.getElementById(one.getAttribute("aria-labelledby") ?? "")?.textContent === name) as HTMLElement;
    const chip = group.querySelector("button") as HTMLButtonElement;
    fireEvent.click(chip);
    await refuse();
    expect([chip.getAttribute("aria-pressed"), newMessages()]).toEqual(["false", [notSaved(`The choice in ${name}`)]]);
  });

  it("names the job of a use that is not recorded", async () => {
    const { refuse } = await open("#/contacts/ct_1", { records: { "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "reference" }, "ct_1", NOW) } });
    choose("Used for application", "app_2");
    press(".section", "Record use");
    await refuse();
    expect(newMessages()).toEqual([notSaved("The use for Fernway · Miller")]);
  });

  const ZONES: [hash: string, field: string, path: string, record: object][] = [
    ["#/applications/app_1", "Deadline", "applications/app_1", job("app_1", "Baker", { deadline: { at: "2027-02-04T15:00:00.000Z", tz: "America/Toronto", dateOnly: false } })],
    ["#/interviews/iv_1", "Scheduled", "interviews/iv_1", buildInterview({ applicationId: "app_1", roundTypeId: "coding", scheduledAt: { at: "2027-02-04T15:00:00.000Z", tz: "America/Toronto" } }, "iv_1", NOW)],
  ];
  const time = (field: string) => inFront().querySelector<HTMLInputElement>(`[aria-label="${field} date and time"]`) as HTMLInputElement;

  it.each(ZONES)("on %s, a zone of its own is named and not the date beside it, also once its page was left: %s", async (hash, field, path, record) => {
    const { refuse } = await open(hash, { records: { [path]: record } }), name = `${field} timezone`;
    choose(name, "Asia/Seoul");
    await refuse();
    expect([dropDown(name).value, inFront().textContent?.includes("Not saved yet."), newMessages()]).toEqual(["Asia/Seoul", true, [notSaved(name)]]);
    choose(name, "America/Vancouver");
    await go("#/prep");
    await refuse();
    expect(newMessages()).toEqual([notSaved(name)]);
  });

  it.each(ZONES)("on %s, a zone comes back with the date that it was chosen for: %s", async (hash, field, path, record) => {
    const { refuse } = await open(hash, { records: { [path]: record } });
    fireEvent.change(time(field), { target: { value: "2027-02-05T10:00" } });
    choose(`${field} timezone`, "Asia/Seoul");
    await go("#/prep");
    await refuse();
    await refuse();
    expect(newMessages().at(-1)).toBe(`${REFUSED} What you typed in "${field}": "2027-02-05 10:00, Asia/Seoul".`);
  });
});

describe("a card on the board shows at once where it was moved", () => {
  const BOARD = "#/applications?view=board";
  const column = (name: string) => [...document.querySelectorAll<HTMLElement>(".kanban-col")].find((one) => one.getAttribute("aria-label") === name) as HTMLElement;
  /** The titles in a column, and the number in its head. */
  const cards = (name: string) => [[...column(name).querySelectorAll(".kanban-card")].map((card) => card.children[1].textContent), column(name).querySelector(".kanban-head span")?.textContent];
  const card = (id: string) => document.getElementById(`kanban-card-${id}`);
  const drop = (id: string, name: string) => { fireEvent.drop(column(name), { dataTransfer: { getData: () => id } }); };
  const byMenu = (title: string, value: string) => choose(`Move Fernway · ${title} to`, value);

  it.each<[string, () => void]>([
    ["by hand", () => drop("app_1", "Applied")],
    ["by its menu", () => byMenu("Baker", "applied")],
  ])("%s", async (_, move) => {
    const { land, refuse, stored } = await open(BOARD);
    const now = () => [cards("Saved"), cards("Applied"), dropDown("Move Fernway · Baker to").value];
    const before = [[["Baker", "Miller"], "2"], [["Driver"], "1"], "saved"], after = [[["Miller"], "1"], [["Baker", "Driver"], "2"], "applied"];
    expect(now()).toEqual(before);
    move();
    // On top, where the one that was changed last stands once it is saved.
    expect(now()).toEqual(after);
    await refuse();
    expect([now(), newMessages()]).toEqual([before, [notMoved("Baker, Fernway")]]);
    move();
    await land();
    expect([now(), newMessages()]).toEqual([after, []]);
    expect((await stored<Application>("applications/app_1")).statusId).toBe("applied");
  });

  it.each<[string, string, unknown, string | undefined, unknown]>([
    ["Fernway", "?", "co_1", undefined, ""], ["Baker", "Baker", "co_9", undefined, "Baker"], ["Baker", "Baker", "co_3", "", "Baker"], ["This job", "?", "co_9", undefined, ""], ["This job", "?", undefined, undefined, " "], ["5, Fernway", "5", "co_1", undefined, 5],
  ])("and is called %s when it goes back with \"%s\" on it and the company %s", async (called, onCard, companyId, name, title) => {
    const records = { "applications/app_1": { ...job("app_1", ""), title, companyId }, ...(name === undefined ? {} : { "companies/co_3": { ...RECORDS["companies/co_1"], id: "co_3", name } }) };
    const { refuse } = await open(BOARD, { records });
    drop("app_1", "Applied");
    await refuse();
    expect([cards("Saved")[0], newMessages()]).toEqual([[onCard, "Miller"], [notMoved(called)]]);
  });

  it("each move of the same one, and only of the last is said that it was refused", async () => {
    const { refuse } = await open(BOARD);
    for (const name of ["Applied", "Screening"]) drop("app_1", name);
    await refuse();
    expect([cards("Screening")[0], newMessages()]).toEqual([["Baker"], []]);
    await refuse();
    expect([cards("Screening")[0], cards("Saved")[0], newMessages()]).toEqual([[], ["Baker", "Miller"], [notMoved("Baker, Fernway")]]);
  });

  it("each of two quick ones, whichever save ends first", async () => {
    const { land, refuse } = await open(BOARD);
    drop("app_1", "Applied");
    drop("app_2", "Screening");
    const now = () => ["Saved", "Applied", "Screening"].map((name) => cards(name)[0]);
    expect(now()).toEqual([[], ["Baker", "Driver"], ["Miller"]]);
    await refuse();
    expect(now()).toEqual([["Baker"], ["Driver"], ["Miller"]]);
    await land();
    expect(now()).toEqual([["Baker"], ["Driver"], ["Miller"]]);
  });

  it("and back again before the first move is saved", async () => {
    const { land, stored } = await open(BOARD);
    drop("app_1", "Applied");
    drop("app_1", "Applied"); // it is there already
    drop("app_1", "Saved");
    expect([cards("Saved")[0], cards("Applied")[0]]).toEqual([["Baker", "Miller"], ["Driver"]]);
    await land();
    expect([cards("Saved")[0], cards("Applied")[0]]).toEqual([["Baker", "Miller"], ["Driver"]]);
    await land();
    const { statusId, activity } = await stored<Application>("applications/app_1");
    expect([statusId, activity.map(({ from, to }) => [from, to]), cards("Saved")[0]]).toEqual(["saved", [["saved", "applied"], ["applied", "saved"]], ["Baker", "Miller"]]);
  });

  it("and leaves the board at once for a stage that the board does not show", async () => {
    const { land, refuse } = await open(BOARD);
    byMenu("Baker", "rejected");
    expect([card("app_1"), cards("Saved")]).toEqual([null, [["Miller"], "1"]]);
    await refuse();
    expect([cards("Saved"), newMessages(), document.activeElement?.id]).toEqual([[["Baker", "Miller"], "2"], [notMoved("Baker, Fernway")], "kanban-card-app_1"]);
    byMenu("Baker", "rejected");
    await land();
    expect(card("app_1")).toBeNull();
  });

  it("with what another window writes on it meanwhile", async () => {
    const { elsewhere, refuse } = await open(BOARD);
    drop("app_1", "Applied");
    await elsewhere("applications/app_1", { ...RECORDS["applications/app_1"], title: "Head baker" });
    expect(cards("Applied")[0]).toEqual(["Head baker", "Driver"]);
    await refuse();
    expect(cards("Saved")[0]).toEqual(["Head baker", "Miller"]);
  });

  it("and the focus goes with it at once, and is not taken again when it is saved", async () => {
    const { land } = await open(BOARD);
    byMenu("Baker", "applied");
    expect(document.activeElement).toBe(card("app_1"));
    const search = document.querySelector<HTMLInputElement>(".toolbar input") as HTMLInputElement;
    search.focus();
    await land();
    expect(document.activeElement).toBe(search);
  });

  it("and the focus stays in its drop-down, where the person has gone meanwhile, as it is saved", async () => {
    const { land } = await open(BOARD);
    byMenu("Baker", "applied");
    dropDown("Move Fernway · Baker to").focus();
    await land();
    expect([column("Applied").contains(card("app_1")), document.activeElement]).toEqual([true, dropDown("Move Fernway · Baker to")]);
  });

  it("and the focus stays in its drop-down when the move is refused after somebody else has made the same one", async () => {
    const { elsewhere, refuse } = await open(BOARD);
    byMenu("Baker", "applied");
    dropDown("Move Fernway · Baker to").focus();
    await act(() => new Promise<void>((done) => { setTimeout(done, 0); })); // the write is on its way
    await elsewhere("applications/app_1", { ...RECORDS["applications/app_1"], statusId: "applied" });
    await refuse();
    expect([column("Applied").contains(card("app_1")), document.activeElement?.getAttribute("aria-label"), newMessages()]).toEqual([true, "Move Fernway · Baker to", [notMoved("Baker, Fernway")]]);
  });

  it("and the focus goes to it from its drop-down when the move is refused, since that is another one then", async () => {
    const { refuse } = await open(BOARD);
    byMenu("Baker", "applied");
    dropDown("Move Fernway · Baker to").focus();
    await refuse();
    expect([column("Saved").contains(card("app_1")), document.activeElement?.id]).toEqual([true, "kanban-card-app_1"]);
  });

  it("and the focus stays in its drop-down when an earlier move is refused, which does not take the card back", async () => {
    const { refuse, land } = await open(BOARD);
    byMenu("Baker", "applied");
    byMenu("Baker", "screening");
    dropDown("Move Fernway · Baker to").focus();
    for (const end of [refuse, land]) {
      await end();
      expect([column("Screening").contains(card("app_1")), document.activeElement]).toEqual([true, dropDown("Move Fernway · Baker to")]);
    }
  });

  it("and leaves the focus in a box where somebody types after two of three moves were refused", async () => {
    const { refuse } = await open(BOARD);
    for (const stage of ["applied", "screening", "oa"]) byMenu("Baker", stage);
    for (let n = 0; n < 2; n++) await refuse();
    const search = document.querySelector<HTMLInputElement>(".toolbar input") as HTMLInputElement;
    search.focus();
    for (const text of ["B", "Ba"]) {
      fireEvent.change(search, { target: { value: text } });
      expect(document.activeElement).toBe(search);
    }
    await refuse();
    expect([column("Saved").contains(card("app_1")), document.activeElement]).toEqual([true, search]);
  });

  it("and the focus goes back with it when the move is refused, unless it is somewhere else by then", async () => {
    const { refuse } = await open(BOARD);
    byMenu("Baker", "applied");
    await refuse();
    expect([column("Saved").contains(card("app_1")), document.activeElement?.id]).toEqual([true, "kanban-card-app_1"]);
    byMenu("Baker", "applied");
    card("app_4")?.focus();
    await refuse();
    expect(document.activeElement?.id).toBe("kanban-card-app_4");
  });

  describe("only when a choice made by keys is saved", () => {
    const MENU = "Move Fernway · Baker to", CHANGED = "This was changed elsewhere in the meantime, and you now see what is stored.";
    const where = () => [...document.querySelectorAll<HTMLElement>(".kanban-col")].find((one) => one.contains(card("app_1")))?.getAttribute("aria-label");
    // Also behind the drawer of a job that has been opened from it.
    const menu = () => named([...document.querySelectorAll<HTMLSelectElement>(".kanban select")], MENU);
    const now = () => [where(), menu().value];
    const wait = () => act(() => new Promise<void>((done) => { setTimeout(done, 5); }));
    /** Goes to the drop-down of the card and through some stages. */
    const through = (...stages: string[]) => { act(() => menu().focus()); for (const stage of stages) step(MENU, stage); };
    const moves = async (stored: <T>(path: string) => Promise<T>) => (await stored<Application>("applications/app_1")).activity.map(({ from, to }) => [from, to]);
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    it("with Enter or after a second, and the focus stays in its drop-down, where they can go on", async () => {
      const { land, writes, stored } = await open(BOARD);
      await writes();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      through("preparing", "applied");
      await tick(999);
      expect([now(), document.activeElement]).toEqual([["Saved", "applied"], menu()]);
      await tick(1);
      expect([now(), document.activeElement]).toEqual([["Applied", "applied"], menu()]);
      vi.useRealTimers();
      expect(await writes()).toEqual(["applications/app_1"]);
      step(MENU, "screening");
      await land();
      expect([now(), document.activeElement]).toEqual([["Applied", "screening"], menu()]);
      enter(MENU);
      await wait();
      expect([now(), document.activeElement]).toEqual([["Screening", "screening"], menu()]);
      await land();
      const { activity } = await stored<Application>("applications/app_1");
      expect([activity.map(({ from, to }) => [from, to]), now(), newMessages()]).toEqual([[["saved", "applied"], ["applied", "screening"]], ["Screening", "screening"], []]);
    });

    it("at once as the page is loaded again or closed, with nothing left that has to wait", async () => {
      const { writes } = await open(BOARD);
      await writes();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      through("preparing", "applied");
      fireEvent(window, new Event("pagehide"));
      expect(now()).toEqual(["Applied", "applied"]);
      vi.useRealTimers();
      expect(await writes()).toEqual(["applications/app_1"]);
    });

    it("and not at all when it is back at the stage of the card", async () => {
      const { writes } = await open(BOARD);
      await writes();
      through("preparing", "saved");
      enter(MENU);
      await wait();
      expect([now(), await writes(), document.activeElement]).toEqual([["Saved", "saved"], [], menu()]);
    });

    it("and not at all when it is back there while another card is still being saved, which leaves it where it stands", async () => {
      const COOK = "Move Fernway · Cook to", cook = job("app_3", "Cook");
      const { land, reads, stored, writes } = await open(BOARD, { records: { "applications/app_3": cook } });
      const columns = () => ["Saved", "Applied"].map((name) => cards(name)[0]), AFTER = [["Miller", "Cook"], ["Baker", "Driver"]];
      await writes();
      expect(columns()).toEqual([["Baker", "Miller", "Cook"], ["Driver"]]);
      byMenu("Baker", "applied");
      expect([columns(), await writes()]).toEqual([AFTER, ["applications/app_1"]]);
      reads();
      for (const stage of ["preparing", "saved"]) step(COOK, stage);
      enter(COOK);
      expect(columns()).toEqual(AFTER);
      await wait();
      expect([columns(), dropDown(COOK).value, await writes(), reads()]).toEqual([AFTER, "saved", [], []]);
      await land();
      expect([columns(), await writes(), await stored("applications/app_3"), newMessages()]).toEqual([AFTER, [], cook, []]);
    });

    describe("and it counts for its job, wherever the one before it was made", () => {
      const JOB = "#/applications/app_1", STATUS = "Application status";
      const back = (name: string) => { for (const stage of ["preparing", "saved"]) step(name, stage); enter(name); };
      /** Lets every save land, also one that begins only after the one before it. */
      const landAll = async (land: () => Promise<void>) => { for (let n = 0; n < 4; n++) { await wait(); await land(); } };
      const BOTH = [["saved", "applied"], ["applied", "saved"]];
      const MOVES: [string, () => void][] = [["by its menu", () => byMenu("Baker", "applied")], ["by keys", () => { step(MENU, "applied"); enter(MENU); }], ["by dragging", () => drop("app_1", "Applied")]];
      const PLACES: [string, string][] = [["the table", "#/applications"], ["another page", "#/prep"], ["the page of the job", JOB]];

      it.each(MOVES.flatMap(([how, move]) => PLACES.map(([where, hash]) => [how, where, move, hash] as const)))("%s, where the board was left for %s before that was saved", async (_how, _where, move, hash) => {
        const { land, stored } = await open(BOARD);
        move();
        expect(now()).toEqual(["Applied", "applied"]);
        await go(hash);
        expect(document.querySelector(".kanban")).toBeNull();
        await go(BOARD);
        // The board begins again with what is stored.
        expect(now()).toEqual(["Saved", "saved"]);
        back(MENU);
        await landAll(land);
        expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), now(), newMessages()]).toEqual(["saved", BOTH, ["Saved", "saved"], []]);
      });

      it.each([["alone", JOB], ["with the board behind it", `${JOB}?view=board`]])("in the drawer of the job %s, and then on its card", async (_, hash) => {
        const { land, stored } = await open(hash);
        choose(STATUS, "applied");
        await go(BOARD);
        expect(now()).toEqual(["Saved", "saved"]);
        back(MENU);
        await landAll(land);
        expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), now(), newMessages()]).toEqual(["saved", BOTH, ["Saved", "saved"], []]);
      });

      it.each(MOVES.flatMap(([how, move]) => [["alone", JOB], ["with the board behind it", `${JOB}?view=board`]].map(([where, hash]) => [how, where, move, hash] as const)))("on its card %s, and then in the drawer of the job %s", async (_how, _where, move, hash) => {
        const { land, stored } = await open(BOARD);
        move();
        await go(hash);
        expect(dropDown(STATUS).value).toBe("saved");
        back(STATUS);
        await landAll(land);
        expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), dropDown(STATUS).value, newMessages()]).toEqual(["saved", BOTH, "saved", []]);
      });

      describe("on the dashboard, and then in the drawer of the job", () => {
        /** A job that has not been applied to, with a deadline that is so many days away. */
        const due = (id: string, title: string, days: number) => ({ [`applications/${id}`]: job(id, title, { deadline: makeDeadline(DateTime.now().plus({ days }).toISODate(), "America/Toronto", true) }) });
        const ALONE = due("app_1", "Baker", 3);
        const button = () => document.querySelector<HTMLButtonElement>('[data-row="app_1:deadline"] button')!;
        const press = (name: string) => { expect(button().getAttribute("aria-label")).toMatch(new RegExp(`^${name}: .*Fernway, Baker$`)); fireEvent.click(button()); };

        it.each<[string, string, Record<string, object>]>([["the large task", "today", ALONE], ["one in a list below that", "next", { ...ALONE, ...due("app_2", "Miller", 2) }]])("by Mark applied for %s", async (_which, list, records) => {
          const { land, stored } = await open("#/", { records });
          expect(button().closest<HTMLElement>("[data-list]")!.dataset.list).toBe(list);
          press("Mark applied");
          await go(JOB);
          expect(dropDown(STATUS).value).toBe("saved");
          for (const stage of ["screening", "saved"]) step(STATUS, stage);
          enter(STATUS);
          await landAll(land);
          expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), dropDown(STATUS).value, newMessages()]).toEqual(["saved", BOTH, "saved", []]);
        });

        /** Undo counts from 400 ms on. */
        const pressUndo = () => {
          const passed = performance.now() + 500;
          vi.spyOn(performance, "now").mockImplementation(() => passed);
          press("Undo");
        };

        it("by its Undo", async () => {
          const { land, stored } = await open("#/", { records: ALONE });
          press("Mark applied");
          await landAll(land);
          expect((await stored<Application>("applications/app_1")).statusId).toBe("applied");
          pressUndo();
          await go(JOB);
          expect(dropDown(STATUS).value).toBe("applied");
          for (const stage of ["screening", "applied"]) step(STATUS, stage);
          enter(STATUS);
          await landAll(land);
          expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), dropDown(STATUS).value, newMessages()]).toEqual(["applied", [["saved", "applied"]], "applied", []]);
        });

        describe("by Mark applied and by its Undo at once, both on their way", () => {
          const byKeys = (...stages: string[]) => (name: string) => { for (const stage of stages) step(name, stage); enter(name); };
          const byPointer = (...stages: string[]) => (name: string) => { for (const stage of stages) choose(name, stage); };
          /** All that is chosen after the Undo is newer than it. So the Undo takes back Mark applied, with its day, and nothing else. */
          const NEXT: [string, (name: string) => void, string, string[][]][] = [
            ["to Applied by pointer", byPointer("applied"), "applied", [["saved", "applied"]]],
            ["to Applied by keys", byKeys("applied"), "applied", [["saved", "applied"]]],
            ["by keys through Screening to Applied", byKeys("screening", "applied"), "applied", [["saved", "applied"]]],
            ["to Screening and then to Applied", (name) => { byKeys("screening")(name); byKeys("applied")(name); }, "applied", [["saved", "screening"], ["screening", "applied"]]],
            ["to Screening", byPointer("screening"), "screening", [["saved", "screening"]]],
            ["by keys back to Saved", byKeys("screening", "saved"), "saved", []],
            ["nowhere", () => {}, "saved", []],
          ];
          const PLACES: [string, string, string][] = [["in the drawer", JOB, STATUS], ["on the card of the board", BOARD, MENU]];
          const now = async (stored: <T>(path: string) => Promise<T>, name: string) => {
            const { statusId, appliedAt } = await stored<Application>("applications/app_1");
            return [statusId, appliedAt, await moves(stored), dropDown(name).value, newMessages()];
          };

          it.each(PLACES.flatMap(([where, hash, name]) => NEXT.map(([how, go, last, log]) => [where, how, hash, name, go, last, log] as const)))("%s %s", async (_where, _how, hash, name, choice, last, log) => {
            const { land, stored } = await open("#/", { records: ALONE });
            press("Mark applied");
            pressUndo();
            await go(hash);
            expect(dropDown(name).value).toBe("saved");
            choice(name);
            await landAll(land);
            expect(await now(stored, name)).toEqual([last, undefined, log, last, []]);
          });

          it("where Mark applied is refused, which takes the Undo with it, and only that is said", async () => {
            const { land, refuse, stored } = await open("#/", { records: ALONE });
            press("Mark applied");
            pressUndo();
            await go(JOB);
            choose(STATUS, "applied");
            await refuse();
            expect(newMessages()).toEqual([`Not saved: Apply before the deadline, Fernway, Baker. ${REFUSED}`]);
            await landAll(land);
            expect(await now(stored, STATUS)).toEqual(["applied", undefined, [["saved", "applied"]], "applied", []]);
          });

          it("where the Undo is refused, which says so", async () => {
            const { land, refuse, stored } = await open("#/", { records: ALONE });
            press("Mark applied");
            pressUndo();
            await go(JOB);
            choose(STATUS, "applied");
            await land();
            await refuse();
            expect(newMessages()).toEqual([`Not undone: Apply before the deadline, Fernway, Baker. ${REFUSED}`]);
            await landAll(land);
            expect(await now(stored, STATUS)).toEqual(["applied", expect.any(String), [["saved", "applied"]], "applied", []]);
          });
        });
      });

      // The card still shows its own move then, and knows nothing of the newer choice in the drawer.
      const DRAWER: [string, string][] = [["back where it was", "saved"], ["at another stage", "screening"]];
      const ROUND = MOVES.flatMap(([how, move]) => DRAWER.map(([where, stage]) => [how, where, move, stage] as const));
      const overBoard = async (stage: string) => {
        await go(`${JOB}?view=board`);
        for (const one of ["preparing", stage]) step(STATUS, one);
        enter(STATUS);
        await go(BOARD);
        expect(now()).toEqual(["Applied", "applied"]);
      };
      const ended = (stage: string) => ["applied", [["saved", "applied"], ["applied", stage], [stage, "applied"]], ["Applied", "applied"], []];

      it.each(ROUND)("on its card %s, then in the drawer over the board, %s, and then on its card at its own move again", async (_how, _where, move, stage) => {
        const { land, stored } = await open(BOARD);
        move();
        await overBoard(stage);
        for (const one of ["preparing", "applied"]) step(MENU, one);
        enter(MENU);
        await landAll(land);
        expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), now(), newMessages()]).toEqual(ended(stage));
      });

      it.each(ROUND)("on its card %s, then in the drawer over the board, %s, and then on its card, whose own move lands before they stop there", async (_how, _where, move, stage) => {
        const { land, stored } = await open(BOARD);
        move();
        await overBoard(stage);
        step(MENU, "preparing");
        await land();
        step(MENU, "applied");
        enter(MENU);
        await landAll(land);
        expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), now(), newMessages()]).toEqual(ended(stage));
      });

      it("and nothing more is written for its own move where only the level was chosen in the drawer over the board", async () => {
        const { land, stored, writes } = await open(BOARD);
        await writes();
        byMenu("Baker", "applied");
        await go(`${JOB}?view=board`);
        choose("Level", "senior");
        await go(BOARD);
        for (const one of ["preparing", "applied"]) step(MENU, one);
        enter(MENU);
        await landAll(land);
        expect([await writes(), (await stored<Application>("applications/app_1")).levelId, await moves(stored), now(), newMessages()]).toEqual([["applications/app_1", "applications/app_1"], "senior", [["saved", "applied"]], ["Applied", "applied"], []]);
      });

      it("and nothing more is asked for, and the card stays where it stands, where its own move came after the choice in the drawer over the board", async () => {
        const { land, reads, stored } = await open(`${JOB}?view=board`);
        choose(STATUS, "screening");
        await go(BOARD);
        for (const title of ["Baker", "Miller"]) { byMenu(title, "applied"); await wait(); }
        for (const one of ["preparing", "applied"]) step(MENU, one);
        enter(MENU);
        await wait();
        expect(cards("Applied")[0]).toEqual(["Miller", "Baker", "Driver"]);
        reads();
        await landAll(land);
        // Only its own move was still to be read for.
        expect([reads(), (await stored<Application>("applications/app_1")).statusId, await moves(stored), now(), newMessages()]).toEqual([["applications/app_1"], "applied", [["saved", "screening"], ["screening", "applied"]], ["Applied", "applied"], []]);
      });

      it("and in the drawer over the board, then on its card, and back where it was, also when its own move is refused before they stop there", async () => {
        const { land, refuse, stored } = await open(`${JOB}?view=board`);
        choose(STATUS, "screening");
        await go(BOARD);
        byMenu("Baker", "applied");
        step(MENU, "preparing");
        await land();
        await refuse();
        step(MENU, "saved");
        enter(MENU);
        await landAll(land);
        expect([(await stored<Application>("applications/app_1")).statusId, await moves(stored), now(), newMessages()]).toEqual(["saved", [["saved", "screening"], ["screening", "saved"]], ["Saved", "saved"], []]);
      });
    });

    it("after a whole second also where they have left it for a moment at the stage of the card", async () => {
      await open(BOARD);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      through("applied", "saved");
      await tick(900);
      act(() => card("app_2")?.focus());
      await tick(20);
      through("applied");
      await tick(999);
      expect(now()).toEqual(["Saved", "applied"]);
      await tick(1);
      expect(now()).toEqual(["Applied", "applied"]);
    });

    it("and until then its stage and its time are held, also while news of it come in, though news of its ratings can still move it within the column", async () => {
      const MILLER = "Move Fernway · Miller to", { elsewhere, writes } = await open(BOARD);
      await writes();
      step(MILLER, "applied");
      // The job that was changed last stands on top.
      const changed = { ...RECORDS["applications/app_2"], city: "Seoul", updatedAt: "2026-09-13T00:00:00.000Z" };
      await elsewhere("applications/app_2", changed);
      expect([cards("Saved")[0], dropDown(MILLER).value]).toEqual([["Baker", "Miller"], "applied"]);
      await elsewhere("applications/app_2", { ...changed, desire: 5, fit: 5, likelihood: 5 });
      expect([cards("Saved")[0], dropDown(MILLER).value]).toEqual([["Miller", "Baker"], "applied"]);
      await elsewhere("applications/app_2", changed);
      expect(cards("Saved")[0]).toEqual(["Baker", "Miller"]);
      step(MILLER, "saved", "ArrowUp");
      enter(MILLER);
      await wait();
      expect([cards("Saved")[0], await writes()]).toEqual([["Miller", "Baker"], []]);
    });

    it("and the focus stays where they have gone with Tab", async () => {
      const { land, writes } = await open(BOARD);
      await writes();
      through("preparing", "applied");
      act(() => card("app_2")?.focus());
      await wait();
      expect([now(), document.activeElement, await writes()]).toEqual([["Applied", "applied"], card("app_2"), ["applications/app_1"]]);
      await land();
      expect(document.activeElement).toBe(card("app_2"));
    });

    it("and as soon as they leave with Tab, also after a press before that", async () => {
      await open(BOARD);
      // One that ended a choice, and one that nothing came of.
      through("applied", "saved");
      fireEvent.pointerDown(document.body);
      fireEvent.click(document.body);
      await wait();
      through("preparing");
      fireEvent.pointerDown(document.body);
      through("applied");
      act(() => card("app_2")?.focus());
      await wait();
      expect(now()).toEqual(["Applied", "applied"]);
    });

    describe("and never while somebody presses elsewhere", () => {
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      /** Goes to "Applied" with the keys, and most of a second later presses on something. */
      async function pressOn(id: string) {
        const { writes } = await open(BOARD);
        await writes();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        through("applied");
        await tick(900);
        const pressed = card(id) as HTMLElement;
        fireEvent.pointerDown(pressed);
        act(() => pressed.focus());
        return { writes, pressed };
      }

      it.each<[string, string]>([["the card itself", "app_1"], ["the card below it", "app_2"]])("on %s, however long that takes, and the click opens that one", async (_, id) => {
        const { writes, pressed } = await pressOn(id);
        await tick(5000);
        expect([now(), pressed.isConnected]).toEqual([["Saved", "applied"], true]);
        fireEvent.pointerUp(pressed);
        await tick(5);
        expect(pressed.isConnected).toBe(true);
        fireEvent.click(pressed);
        expect(window.location.hash).toBe(`#/applications/${id}?view=board`);
        await tick(1);
        expect(now()).toEqual(["Applied", "applied"]);
        vi.useRealTimers();
        expect(await writes()).toEqual(["applications/app_1"]);
      });

      it.each<[string, (pressed: HTMLElement) => void]>([
        ["the start of a drag", (pressed) => { fireEvent.dragStart(pressed, { dataTransfer: { setData: () => {} } }); }], ["the end of the press by the browser", (pressed) => { fireEvent.pointerCancel(pressed); }],
      ])("until %s", async (_, end) => {
        const { pressed } = await pressOn("app_2");
        await tick(5000);
        expect(now()).toEqual(["Saved", "applied"]);
        end(pressed);
        await tick(1);
        expect(now()).toEqual(["Applied", "applied"]);
      });

      it.each<[string, (pressed: HTMLElement) => Element]>([["where it went down", (pressed) => pressed], ["on the drop-down itself", () => menu()]])("until a second after the pointer goes up %s, where no click comes", async (_, up) => {
        const { pressed } = await pressOn("app_2");
        await tick(5000);
        fireEvent.pointerUp(up(pressed));
        await tick(999);
        expect(now()).toEqual(["Saved", "applied"]);
        await tick(1);
        expect([now(), document.activeElement]).toEqual([["Applied", "applied"], card("app_2")]);
      });

      it("for longer than ten seconds, where the page never hears of its end", async () => {
        await pressOn("app_2");
        await tick(9999);
        expect(now()).toEqual(["Saved", "applied"]);
        await tick(1);
        expect(now()).toEqual(["Applied", "applied"]);
      });

      it("also with their list open before, in a browser that cannot say so", async () => {
        await open(BOARD);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        through("applied");
        fireEvent.pointerDown(menu());
        await tick(20_000);
        fireEvent.pointerDown(card("app_2") as HTMLElement, { button: 2 });
        act(() => card("app_2")?.focus());
        await tick(9999);
        expect(now()).toEqual(["Saved", "applied"]);
        await tick(1);
        expect([now(), document.activeElement]).toEqual([["Applied", "applied"], card("app_2")]);
      });

      it("and with the next press in the drop-down that is over, so that it is saved as soon as they leave", async () => {
        const { pressed } = await pressOn("app_2");
        fireEvent.pointerUp(pressed);
        // This browser cannot say whether that opens the list, so nothing ends the wait by itself.
        fireEvent.pointerDown(menu());
        act(() => menu().focus());
        await tick(20_000);
        expect(now()).toEqual(["Saved", "applied"]);
        act(() => pressed.focus());
        await tick(1);
        expect(now()).toEqual(["Applied", "applied"]);
      });

      it("and with the next key in the drop-down that is over", async () => {
        const { pressed } = await pressOn("app_2");
        await tick(500);
        through("screening");
        await tick(999);
        expect(now()).toEqual(["Saved", "screening"]);
        // The first press ends only now, which says nothing any more.
        fireEvent.pointerUp(pressed);
        await tick(1);
        expect(now()).toEqual(["Screening", "screening"]);
      });
    });

    it("and the focus stays with it when they go back to the card itself", async () => {
      await open(BOARD);
      through("applied");
      act(() => card("app_1")?.focus());
      await wait();
      expect([now(), document.activeElement]).toEqual([["Applied", "applied"], card("app_1")]);
    });

    it.each<[string, string]>([["the card below it", "app_2"], ["the card itself", "app_1"]])("and not under a press on %s, which opens that one", async (_, id) => {
      const { writes } = await open(BOARD);
      await writes();
      through("preparing", "applied");
      const pressed = card(id) as HTMLElement;
      fireEvent.pointerDown(pressed);
      act(() => pressed.focus());
      await wait();
      expect([now(), pressed.isConnected]).toEqual([["Saved", "applied"], true]);
      fireEvent.pointerUp(pressed);
      fireEvent.click(pressed);
      expect(window.location.hash).toBe(`#/applications/${id}?view=board`);
      await wait();
      expect([now(), await writes()]).toEqual([["Applied", "applied"], ["applications/app_1"]]);
    });

    it("and before it is dragged somewhere else", async () => {
      const { land, stored, writes } = await open(BOARD);
      await writes();
      through("applied");
      const pressed = card("app_1") as HTMLElement;
      fireEvent.pointerDown(pressed);
      fireEvent.dragStart(pressed, { dataTransfer: { setData: () => {} } });
      await wait();
      expect(now()).toEqual(["Applied", "applied"]);
      drop("app_1", "Final round");
      await land();
      await land();
      const { activity } = await stored<Application>("applications/app_1");
      expect([activity.map(({ from, to }) => [from, to]), now()]).toEqual([[["saved", "applied"], ["applied", "final"]], ["Final round", "final"]]);
    });

    it("and it goes back when that is refused", async () => {
      const { refuse } = await open(BOARD);
      through("applied");
      enter(MENU);
      await refuse();
      expect([now(), newMessages(), card("app_1")?.contains(document.activeElement)]).toEqual([["Saved", "saved"], [notMoved("Baker, Fernway")], true]);
    });

    it("and it stays where it is when somebody else moves it meanwhile, whose move stands", async () => {
      const { elsewhere, writes } = await open(BOARD);
      await writes();
      through("applied");
      await elsewhere("applications/app_1", { ...RECORDS["applications/app_1"], statusId: "final", updatedAt: "2026-09-13T00:00:00.000Z" });
      expect([now(), document.activeElement]).toEqual([["Saved", "applied"], menu()]);
      step(MENU, "screening");
      enter(MENU);
      await wait();
      expect([now(), await writes(), newMessages(), card("app_1")?.contains(document.activeElement)]).toEqual([["Final round", "final"], [], [`Baker, Fernway was not moved. ${CHANGED}`], true]);
    });

    it("and it goes there with the focus when nothing is to be saved in the end", async () => {
      const { elsewhere, writes } = await open(BOARD);
      await writes();
      through("applied");
      await elsewhere("applications/app_1", { ...RECORDS["applications/app_1"], statusId: "final" });
      step(MENU, "saved", "ArrowUp");
      enter(MENU);
      await wait();
      expect([now(), document.activeElement, await writes(), newMessages()]).toEqual([["Final round", "final"], menu(), [], []]);
    });

    it("and it stays under their hands, with the focus, when the move before is refused meanwhile", async () => {
      const { refuse, writes } = await open(BOARD);
      through("applied");
      enter(MENU);
      await writes();
      step(MENU, "screening");
      await refuse();
      expect([now(), document.activeElement, newMessages(), await writes()]).toEqual([["Applied", "screening"], menu(), [], []]);
      enter(MENU);
      await wait();
      expect([now(), document.activeElement, await writes()]).toEqual([["Screening", "screening"], menu(), ["applications/app_1"]]);
    });

    // In a browser that says whether the list is open, which jsdom cannot.
    it.each<[string, () => void]>([
      ["a press", () => { fireEvent.pointerDown(menu()); fireEvent.click(menu()); }],
      ["a key", () => { fireEvent.keyDown(menu(), { key: "ArrowDown" }); }],
    ])("and never while its list is open, after %s, and at once when something is chosen there", async (_, open_) => {
      const { land, stored, writes } = await open(BOARD);
      await writes();
      let isOpen = false;
      const { matches } = Element.prototype;
      vi.stubGlobal("CSS", { supports: () => true });
      vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, what: string) { return what === ":open" ? isOpen && this === menu() : matches.call(this, what); });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      through("applied");
      const box = menu();
      await tick(150);
      open_();
      isOpen = true;
      await tick(10_000);
      expect([now(), menu() === box, document.activeElement === box, window.location.hash]).toEqual([["Saved", "applied"], true, true, BOARD]);
      choose(MENU, "screening");
      expect(now()).toEqual(["Screening", "screening"]);
      vi.useRealTimers();
      expect(await writes()).toEqual(["applications/app_1"]);
      await land();
      expect([await moves(stored), now()]).toEqual([[["saved", "screening"]], ["Screening", "screening"]]);
    });

    // After a move the card is another element, and what it shows is not stored yet.
    describe("and a move before it is still on its way", () => {
      const byKeys = () => { through("applied"); enter(MENU); };
      const FIRST: [string, () => void][] = [["by keys", byKeys], ["by its menu", () => byMenu("Baker", "applied")], ["by hand", () => drop("app_1", "Applied")]];

      it.each(FIRST)("which was made %s and is refused: the same stage can be chosen again", async (_, first) => {
        const { land, refuse, stored, writes } = await open(BOARD);
        await writes();
        first();
        await wait();
        through("screening");
        await refuse();
        expect([newMessages(), await writes()]).toEqual([[], ["applications/app_1"]]);
        step(MENU, "applied", "ArrowUp");
        enter(MENU);
        await wait();
        expect([now(), document.activeElement, await writes()]).toEqual([["Applied", "applied"], menu(), ["applications/app_1"]]);
        await land();
        expect([await moves(stored), now(), newMessages()]).toEqual([[["saved", "applied"]], ["Applied", "applied"], []]);
      });

      it.each(FIRST)("which was made %s: going back to the stage that is stored takes it back", async (_, first) => {
        const { land, stored, writes } = await open(BOARD);
        await writes();
        first();
        await wait();
        through("screening", "saved");
        enter(MENU);
        await wait();
        expect(now()).toEqual(["Saved", "saved"]);
        await land();
        await land();
        expect([await moves(stored), now(), newMessages()]).toEqual([[["saved", "applied"], ["applied", "saved"]], ["Saved", "saved"], []]);
      });

      it.each(FIRST)("which was made %s: going back to that one stores it once", async (_, first) => {
        const { land, stored, writes } = await open(BOARD);
        await writes();
        first();
        await wait();
        through("screening", "applied");
        enter(MENU);
        await wait();
        expect([now(), document.activeElement, await writes()]).toEqual([["Applied", "applied"], menu(), ["applications/app_1"]]);
        await land();
        expect([await moves(stored), now(), await writes(), newMessages()]).toEqual([[["saved", "applied"]], ["Applied", "applied"], [], []]);
      });

      it.each(FIRST)("which was made %s and lands meanwhile: going back to that one changes nothing", async (_, first) => {
        const { land, stored, writes } = await open(BOARD);
        first();
        await wait();
        through("screening");
        await land();
        await writes();
        step(MENU, "applied", "ArrowUp");
        enter(MENU);
        await wait();
        expect([await moves(stored), now(), await writes(), newMessages()]).toEqual([[["saved", "applied"]], ["Applied", "applied"], [], []]);
      });

      it.each(FIRST)("which was made %s: what somebody else did meanwhile is not taken for seen", async (_, first) => {
        const { elsewhere, refuse, stored, writes } = await open(BOARD);
        first();
        await writes();
        await elsewhere("applications/app_1", { ...RECORDS["applications/app_1"], statusId: "final" }); // the card still shows the move
        through("screening");
        await refuse();
        expect([await writes(), newMessages()]).toEqual([[], []]);
        enter(MENU);
        await wait();
        expect([now(), await writes(), newMessages(), (await stored<Application>("applications/app_1")).statusId]).toEqual([["Final round", "final"], [], [`Baker, Fernway was not moved. ${CHANGED}`], "final"]);
      });

      it.each(FIRST)("which was made %s and is refused because of somebody else: whoever goes back to the stage they knew is told then", async (_, first) => {
        const { elsewhere, stored, writes } = await open(BOARD);
        await writes();
        first();
        const other = elsewhere("applications/app_1", { ...RECORDS["applications/app_1"], statusId: "final" });
        through("screening");
        await other;
        expect([await writes(), now(), newMessages()]).toEqual([[], ["Applied", "screening"], []]);
        step(MENU, "saved", "ArrowUp");
        enter(MENU);
        await wait();
        expect([now(), await writes(), newMessages(), (await stored<Application>("applications/app_1")).statusId]).toEqual([["Final round", "final"], [], [`Baker, Fernway was not moved. ${CHANGED}`], "final"]);
      });

      it("and the stored stage can be gone back to, also when it is offered to no other card", async () => {
        const settings = defaultSettings("America/Toronto", NOW);
        settings.pickLists.statuses = settings.pickLists.statuses.map((one) => (one.id === "preparing" ? { ...one, archived: true } : one));
        const { writes } = await open(BOARD, { records: { "settings/main": settings, "applications/app_1": job("app_1", "Baker", { statusId: "preparing" }) } });
        const offered = () => [...menu().options].map(({ value }) => value).includes("preparing");
        expect(offered()).toBe(true);
        byKeys();
        await wait();
        await writes();
        expect([now(), offered()]).toEqual([["Applied", "applied"], true]);
        through("preparing");
        enter(MENU);
        await wait();
        expect(now()[1]).toBe("preparing");
      });
    });

    it("or when its card leaves the board", async () => {
      const { writes } = await open(BOARD);
      await writes();
      through("preparing", "applied");
      fireEvent.change(document.querySelector(".toolbar input") as HTMLInputElement, { target: { value: "Miller" } });
      expect([card("app_1"), await writes()]).toEqual([null, ["applications/app_1"]]);
    });
  });
});

describe("somebody who may only look", () => {
  it.each(["#/applications?view=board", "#/applications/app_1", "#/companies/co_1", "#/interviews/iv_1", "#/prep/pr_1", "#/settings"])("finds what would be saved switched off on %s", async (hash) => {
    await open(hash, { canEdit: false });
    const looking = /^(Filter by .*|Include closed|List|Collection to export)$/;
    const boxes = [...dropDowns(), ...tickBoxes()].filter((box) => !looking.test(nameOf(box).trim()));
    expect(boxes.length).toBeGreaterThan(1);
    expect(boxes.filter((box) => !box.disabled).map(nameOf)).toEqual([]);
  });
});
