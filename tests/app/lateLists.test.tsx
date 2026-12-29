import { describe, it, expect, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { buildBackup } from "../../src/domain/backup";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview } from "../../src/domain/factories";
import { COLLECTIONS } from "../../src/domain/types";
import { app, now } from "../domain/made";
import { listAnswer, shown } from "../store/gapDb";
import { go, openAt, pass } from "./openAt";

const NOW = "2026-09-11T00:00:00.000Z";
const job = (fields: object) => buildApplication({ companyId: "co_2", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied", ...fields }, "app_1", NOW);
const RECORDS: Record<string, object> = {
  "companies/co_1": buildCompany({ name: "Fernway" }, "co_1", NOW),
  "contacts/ct_1": buildContact({ name: "Noor Haddad", relationshipId: "recruiter" }, "ct_1", NOW),
  "assets/as_1": buildAsset({ kindId: "resume", name: "Baker resume" }, "as_1", NOW),
  "answers/an_1": buildAnswer({ kindId: "answer", title: "Why bread" }, "an_1", NOW),
};
/** What can be deleted, its button, a list whose records can name it, one that does, and what the button then says. */
const USED: [string, string, string, object, string][] = [
  ["companies/co_1", "Delete company", "applications", job({ companyId: "co_1" }), "Reassign or delete its applications first"],
  ["companies/co_1", "Delete company", "contacts", buildContact({ name: "Dana Oakline", relationshipId: "peer", companyId: "co_1" }, "ct_2", NOW), "Reassign or delete its contacts first"],
  ["contacts/ct_1", "Delete contact", "applications", job({ referrerContactId: "ct_1" }), "Unlink this contact from applications and interviews first"],
  ["contacts/ct_1", "Delete contact", "interviews", buildInterview({ applicationId: "app_1", roundTypeId: "coding", interviewerContactIds: ["ct_1"] }, "iv_1", NOW), "Unlink this contact from applications and interviews first"],
  ["assets/as_1", "Delete asset", "applications", job({ resumeAssetId: "as_1" }), "Unlink it from applications first"],
  ["answers/an_1", "Delete answer", "applications", job({ answerIds: ["an_1"] }), "Detach it from applications first"],
];

/** The open record, while the browser's own copy of the list has nothing and the storage has not answered for it. */
async function open(path: string, list: string) {
  const db = createFakeDb();
  const put = (at: string, doc: object) => db.doc(at).set(doc as Record<string, unknown>);
  await put("settings/main", defaultSettings("America/Toronto", NOW));
  for (const [at, doc] of Object.entries(RECORDS)) await put(at, doc);
  let answer: (docs: object[]) => void = () => {};
  const late = { ...db.collection(list), onSnapshot: (next: (snap: QuerySnapshot) => void) => {
    const seen = Object.entries(RECORDS).filter(([at]) => at.startsWith(`${list}/`)).map(([, doc]) => doc);
    const cached = seen.map((doc) => shown(doc, true));
    next(listAnswer(cached, [], true));
    answer = (docs) => next(listAnswer([...seen, ...docs].map((doc) => shown(doc, false)), cached, false));
    return () => {};
  } };
  window.location.hash = `#/${path}`;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve({ ...db, collection: (at: string) => (at === list ? late : db.collection(at)) } as DB) }} />);
  await screen.findByRole("dialog");
  return { db, arrive: (docs: object[]) => act(async () => answer(docs)) };
}

describe("deleting a record before the storage has answered for a list that can name it", () => {
  const button = (name: string) => within(screen.getByRole("dialog")).getByRole<HTMLButtonElement>("button", { name });
  const says = (name: string) => [button(name).disabled, button(name).getAttribute("title")];

  it.each(USED)("%s waits: %s, %s", async (path, name, list, user, why) => {
    const { db, arrive } = await open(path, list);
    expect(says(name)).toEqual([true, "Not all records have arrived yet."]);
    fireEvent.click(button(name));
    await act(async () => {});
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await arrive([user]);
    expect(says(name)).toEqual([true, why]);
    expect((await db.doc(path).get()).exists).toBe(true);
  });

  it.each(USED)("%s goes once nothing names it: %s, %s", async (path, name, list) => {
    const { db, arrive } = await open(path, list);
    await arrive([]);
    expect(says(name)).toEqual([false, null]);
    fireEvent.click(button(name));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await db.doc(path).get()).exists).toBe(false));
  });
});

describe("the drawer of a record before the storage has answered for a list that can name it", () => {
  const WAITS = "Not all records have arrived yet.";
  const words = () => screen.getByRole("dialog").textContent;
  /** What each drawer says when nothing names its record. */
  const NOTHING: Record<string, string[]> = {
    "companies/co_1": ["Applications (0)None yet.", "Contacts (0)No contacts at this company yet."],
    "contacts/ct_1": ["Not linked to any application yet."],
    "assets/as_1": ["No application uses this yet."],
    "answers/an_1": ["Used in 0 applicationsAttach it from an application's Answers tab."],
  };

  /** What it says of a list that the storage has answered for: a company of its applications or of its contacts, and a contact of the
   * applications while the interviews are late. */
  const KNOWN: Record<string, string> = { "companies/co_1 contacts": "Applications (0)None yet.", "companies/co_1 applications": "Contacts (0)No contacts at this company yet. Add them under Contacts.", "contacts/ct_1 interviews": "Not linked to any application yet. Pick this contact as referrer or recruiter on an application." };
  it.each(USED)("%s does not say that nothing names it: %s, %s", async (path, _name, list, user) => {
    const { arrive } = await open(path, list), known = KNOWN[`${path} ${list}`] ?? "";
    expect(words()).toContain(list === "interviews" ? "Not all interviews have arrived yet." : WAITS);
    expect(words()).toContain(known);
    expect(words()?.replace(known, "")).not.toMatch(/None yet|yet\. (Add|Pick)|\(0\)|Used in 0|Attach it/);
    await arrive([]);
    for (const line of NOTHING[path]) expect(words()).toContain(line);
    expect(words()).not.toMatch(/arrived yet/);
    await arrive([user]);
    expect(NOTHING[path].every((line) => words()?.includes(line))).toBe(list === "interviews");
  });
});

describe("an export before everything has arrived", () => {
  const STORED: Record<string, object> = {
    ...RECORDS, "settings/main": defaultSettings("America/Toronto", NOW), "profile/main": { ...defaultProfile(NOW), name: "Noor Haddad" }, "applications/app_1": job({}),
    "interviews/iv_1": buildInterview({ applicationId: "app_1", roundTypeId: "coding" }, "iv_1", NOW), "prep/pr_1": { id: "pr_1", kindId: "coding", title: "Two loaves" },
  };
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  const [BACKUP, CSV] = ["Download backup (JSON)", "Export CSV"];
  const says = (name: string) => [button(name).disabled, button(name).getAttribute("title")];
  const WAITS = [true, "The tracker is not loaded yet, so a backup would not be complete."];

  /** The settings page while the storage has not answered for one part. The browser's own copy has it, or a list with only
   * so many of its records. With `slow`, every write and every deletion waits until `release` lets it through. */
  async function open(part: string, { canEdit = true, holds = STORED, copied = 0, slow = false }: { canEdit?: boolean; holds?: Record<string, object>; copied?: number; slow?: boolean } = {}) {
    const real = createFakeDb(), downloads = createFakeDownloads();
    real._load(structuredClone(holds) as Record<string, Record<string, unknown>>);
    const waiting: (() => void)[] = [];
    const inTurn = async (go: () => Promise<void>) => { if (slow) await new Promise<void>((pass) => { waiting.push(pass); }); return go(); };
    const release = () => act(async () => { waiting.shift()?.(); await new Promise((done) => { setTimeout(done, 0); }); });
    let arrive = () => {};
    const late = <S extends { metadata: SnapshotMetadata }>(subscribe: (next: (snap: S) => void) => () => void, copy: (snap: S) => S) => (next: (snap: S) => void) => {
      let last: S | undefined, here = false;
      arrive = () => { here = true; if (last) next(last); };
      return subscribe((snap) => { last = snap; next(here ? snap : copy(snap)); });
    };
    const db = {
      doc: (path: string) => {
        const stored = real.doc(path), ref = { ...stored, set: (body: Record<string, unknown>) => inTurn(() => stored.set(body)), delete: () => inTurn(() => stored.delete()) };
        const copy = (snap: DocumentSnapshot): DocumentSnapshot => ({ ...snap, data: () => snap.data(), metadata: { ...snap.metadata, fromCache: true } });
        return path === part ? { ...ref, onSnapshot: late((next) => ref.onSnapshot(next), copy) } : ref;
      },
      collection: (name: string) => {
        const list = real.collection(name);
        return name === part ? { ...list, onSnapshot: late((next: (snap: QuerySnapshot) => void) => list.onSnapshot(next), ({ docs }) => listAnswer(docs.slice(0, copied).map((doc) => shown(doc.data() as object, true)), [], true)) } : list;
      },
    } as unknown as DB;
    window.location.hash = "#/settings";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db), downloads: Promise.resolve(downloads), user: Promise.resolve({ canEdit: async () => canEdit }) }} />);
    await screen.findByRole("button", { name: BACKUP }, { timeout: 5000 });
    await act(async () => {});
    return { db: real, saved: downloads.saved, arrive: () => act(async () => arrive()), release, left: () => waiting.length };
  }

  it.each(["settings/main", "profile/main", ...COLLECTIONS])("saves no backup while the storage has not answered for %s", async (part) => {
    const { saved, arrive } = await open(part);
    expect(says(BACKUP)).toEqual(WAITS);
    fireEvent.click(button(BACKUP));
    await act(async () => {});
    expect(saved).toEqual([]);
    await arrive();
    expect(says(BACKUP)).toEqual([false, null]);
    fireEvent.click(button(BACKUP));
    await waitFor(() => expect(saved).toHaveLength(1));
    const file = JSON.parse(saved[0].data) as Record<string, unknown>;
    expect([COLLECTIONS.map((list) => (file[list] as unknown[]).length), (file.profile as { name: string }).name]).toEqual([COLLECTIONS.map(() => 1), "Noor Haddad"]);
  });

  // The copy can be old, or a part, so nothing in it says that the list has arrived.
  it.each(COLLECTIONS)("saves neither a backup nor a CSV of the %s while only the browser's own copy holds some of them", async (list) => {
    const [path, first] = Object.entries(STORED).find(([at]) => at.startsWith(`${list}/`))!;
    const { saved, arrive } = await open(list, { copied: 1, holds: { ...STORED, [`${path}_more`]: { ...first, id: `${path.split("/")[1]}_more` } } });
    fireEvent.change(screen.getByLabelText("Collection to export"), { target: { value: list } });
    expect([says(BACKUP), says(CSV)]).toEqual([WAITS, [true, "Not all records have arrived yet."]]);
    for (const name of [BACKUP, CSV]) fireEvent.click(button(name));
    await act(async () => {});
    expect(saved).toEqual([]);
    await arrive();
    expect([says(BACKUP), says(CSV)]).toEqual([[false, null], [false, null]]);
    for (const name of [BACKUP, CSV]) fireEvent.click(button(name));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect([(JSON.parse(saved[0].data) as Record<string, unknown[]>)[list].length, saved[1].data.split("_more").length > 1]).toEqual([2, true]);
  });

  const FILE = buildBackup({
    settings: defaultSettings("America/Toronto", NOW), profile: { ...defaultProfile(NOW), name: "Dana Oakline" }, companies: { co_9: buildCompany({ name: "Tidewater" }, "co_9", NOW) },
    applications: { app_9: buildApplication({ companyId: "co_9", title: "Miller", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_9", NOW) }, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {},
  }, NOW);

  /** What it deletes are the records that the page has. One that has not come in yet would stay beside the backup. */
  it.each(["settings/main", "profile/main", ...COLLECTIONS])("does not offer to replace everything while the storage has not answered for %s, but to merge", async (part) => {
    const { db, arrive } = await open(part, { copied: 1 });
    const pickFile = async () => {
      fireEvent.change(screen.getByLabelText("Restore from backup"), { target: { files: [new File([JSON.stringify(FILE)], "good.json", { type: "application/json" })] } });
      return screen.findByLabelText<HTMLInputElement>("Replace everything");
    };
    const replace = await pickFile(), merge = screen.getByLabelText<HTMLInputElement>("Merge into current data");
    expect([replace.disabled, replace.title, merge.disabled, merge.title, button("Restore").disabled]).toEqual([true, "The tracker is not loaded yet, so some records would stay.", false, "", false]);
    for (const one of [replace, replace.closest("label") as HTMLElement]) fireEvent.click(one);
    expect([replace.checked, merge.checked]).toEqual([false, true]);
    fireEvent.click(button("Restore"));
    await waitFor(async () => expect((await db.doc("applications/app_9").get()).exists).toBe(true));
    await waitFor(() => expect(screen.queryByLabelText("Replace everything")).toBeNull());
    expect([screen.queryByRole("alertdialog"), (await db.doc("companies/co_1").get()).exists]).toEqual([null, true]);
    await arrive();
    const now = await pickFile();
    expect([now.disabled, now.title]).toEqual([false, ""]);
    fireEvent.click(now);
    expect(now.checked).toBe(true);
  }, 20_000);

  describe("while a restore runs", () => {
    const RUNS = [true, "A restore is running, so an export would not be complete."];
    const go = (hash: string) => act(async () => { window.location.hash = hash; await new Promise((done) => { setTimeout(done, 0); }); });
    const picker = () => screen.getByLabelText<HTMLInputElement>("Restore from backup");
    async function replaceEverything() {
      fireEvent.change(picker(), { target: { files: [new File([JSON.stringify(FILE)], "good.json", { type: "application/json" })] } });
      fireEvent.click(await screen.findByLabelText("Replace everything"));
      fireEvent.click(button("Restore"));
      const question = within(await screen.findByRole("alertdialog"));
      expect([says(BACKUP), says(CSV)]).toEqual([[false, null], [false, null]]); // nothing has begun yet
      fireEvent.change(question.getByRole("textbox"), { target: { value: "REPLACE" } });
      await act(async () => { fireEvent.click(question.getByRole("button", { name: "Replace" })); });
    }

    it("saves nothing until its last step is done, also when Settings was left and opened again", async () => {
      const { saved, release, left } = await open("nothing", { slow: true });
      await replaceEverything();
      const steps = 2 + COLLECTIONS.length + 2; // the settings and the profile, what goes, and what comes
      for (let step = 0; step < steps; step++) {
        if (step === 5) { await go("#/prep"); await go("#/settings"); }
        expect([step, left(), says(BACKUP), says(CSV), picker().disabled, !!screen.queryByText("A restore is running.")]).toEqual([step, 1, RUNS, RUNS, true, true]);
        for (const name of [BACKUP, CSV]) fireEvent.click(button(name));
        await release();
      }
      expect([left(), saved, says(BACKUP), says(CSV), picker().disabled]).toEqual([0, [], [false, null], [false, null], false]);
      fireEvent.click(button(BACKUP));
      await waitFor(() => expect(saved).toHaveLength(1));
      const names = (file: Record<string, unknown>) => COLLECTIONS.map((list) => (file[list] as { id: string }[]).map(({ id }) => id));
      expect(names(JSON.parse(saved[0].data) as Record<string, unknown>)).toEqual(names({ ...FILE }));
    }, 60_000);
  });

  it("saves a list as CSV once that list has arrived, and does not wait for another one", async () => {
    const { saved, arrive } = await open("applications");
    expect(says(CSV)).toEqual([true, "Not all records have arrived yet."]);
    fireEvent.click(button(CSV));
    await act(async () => {});
    expect(saved).toEqual([]);
    fireEvent.change(screen.getByLabelText("Collection to export"), { target: { value: "companies" } });
    expect(says(CSV)).toEqual([false, null]);
    fireEvent.change(screen.getByLabelText("Collection to export"), { target: { value: "applications" } });
    await arrive();
    expect(says(CSV)).toEqual([false, null]);
    fireEvent.click(button(CSV));
    await waitFor(() => expect(saved.map((file) => file.data)).toEqual([expect.stringContaining("Baker")]));
  });

  it("does not let somebody who may only look wait for a list that is kept from them", async () => {
    const { "contacts/ct_1": _contact, "profile/main": _profile, ...theirs } = STORED;
    await open("contacts", { canEdit: false, holds: theirs });
    expect(says(BACKUP)).toEqual([false, null]);
    expect([...screen.getByLabelText<HTMLSelectElement>("Collection to export").options].map(({ value }) => value)).not.toContain("contacts");
  });

  it("lets them wait for a list that they get", async () => {
    const { arrive } = await open("applications", { canEdit: false });
    expect(says(BACKUP)).toEqual(WAITS);
    await arrive();
    expect(says(BACKUP)).toEqual([false, null]);
  });
});

it("a list that never says anything keeps nobody out for longer than 15 seconds, and says that it has not arrived", async () => {
  onTestFinished(() => { vi.useRealTimers(); });
  await openAt(now, { hash: "#/companies", apps: [app("Fernway")], db: (real) => ({ ...real, collection: (name: string) => ({ ...real.collection(name), ...(name === "prep" ? { onSnapshot: () => () => {} } : {}) }) }) as typeof real });
  const isClosed = () => screen.queryByText("Connecting to storage…") !== null;
  await pass(14_900); expect(isClosed()).toBe(true);
  await pass(200); expect([isClosed(), screen.getByText("Fernway").tagName]).toEqual([false, expect.any(String)]);
  expect(screen.queryByText("What you see may be out of date, and changes will not be saved.")).toBeNull();
  await go("#/prep"); expect(screen.getByText("The prep items have not arrived yet.")).toBeTruthy();
});
