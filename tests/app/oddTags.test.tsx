import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildPrep } from "../../src/domain/factories";

const NOW = "2026-09-11T00:00:00.000Z";
const RECORDS: Record<string, object> = {
  "companies/co_1": buildCompany({ name: "Fernway" }, "co_1", NOW),
  "applications/app_1": buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW),
  "answers/an_1": buildAnswer({ kindId: "answer", title: "Why bread" }, "an_1", NOW),
  "prep/pr_1": buildPrep({ kindId: "coding", title: "Two loaves" }, "pr_1", NOW),
  "assets/as_1": buildAsset({ kindId: "resume", name: "Baker resume" }, "as_1", NOW),
};
/** Every list of short texts that a page shows: the record, the list in it, and what the page calls it. */
const LISTS = [
  ["companies/co_1", "cities", "Office cities"], ["companies/co_1", "techStack", "Tech stack"], ["applications/app_1", "tags", "Tags"],
  ["answers/an_1", "tags", "Tags"], ["prep/pr_1", "patterns", "Patterns"], ["prep/pr_1", "companyTags", "Company tags"],
];
/** What can be stored there, and what the page then shows. */
const HELD: [unknown, string[]][] = [
  [undefined, []], ["remote", ["remote"]], [["remote", 5, { lang: "go" }, null, "", "late"], ["remote", "5", '{"lang":"go"}', "late"]],
];

describe("records with something else in a list of short texts", () => {
  it.each(LISTS.flatMap(([path, list, label]) => HELD.map(([held, shown]) => ({ path, list, label, held, shown }))))(
    "$path shows $held for its $list, writes nothing by that, and adds and removes one",
    async ({ path, list, label, held, shown }) => {
      const complaints = vi.spyOn(console, "error");
      try {
        const db = createFakeDb();
        const put = (at: string, doc: object) => db.doc(at).set(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
        await put("settings/main", defaultSettings("America/Toronto", NOW));
        for (const [at, doc] of Object.entries(RECORDS)) await put(at, at === path ? { ...doc, [list]: held } : doc);
        // A second one of the same kind, since the page looks through the lists of all of them.
        await put(`${path}b`, { ...RECORDS[path], id: `${path.split("/")[1]}b`, [list]: ["early"] });
        const before = (await db.doc(path).get()).data();
        window.location.hash = `#/${path}`;
        render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
        const box = within(await screen.findByRole("dialog")).getByLabelText<HTMLInputElement>(label);
        const chips = () => within(box.parentElement as HTMLElement).queryAllByRole("button").map((button) => button.getAttribute("aria-label")?.replace("Remove ", ""));
        const stored = async () => (await db.doc(path).get()).data()?.[list];
        expect(chips()).toEqual(shown);
        fireEvent.blur(box);
        await act(() => new Promise((done) => { setTimeout(done, 0); }));
        expect((await db.doc(path).get()).data()).toEqual(before);

        fireEvent.change(box, { target: { value: "new" } });
        fireEvent.keyDown(box, { key: "Enter" });
        await waitFor(async () => expect(await stored()).toEqual([...shown, "new"]));
        await waitFor(() => expect(chips()).toEqual([...shown, "new"]));
        const all = [...shown, "new"], gone = all.at(-2) ?? "new";
        fireEvent.click(within(box.parentElement as HTMLElement).getByRole("button", { name: `Remove ${gone}` }));
        await waitFor(async () => expect(await stored()).toEqual(all.filter((text) => text !== gone)));
        expect(complaints.mock.calls).toEqual([]);
      } finally {
        complaints.mockRestore();
      }
    },
  );

  it.each(LISTS.flatMap(([path, list, label]) => HELD.slice(1).map(([held, shown]) => ({ path, list, label, held, shown }))))(
    "$path that holds $held for its $list loses only the entry that is removed first",
    async ({ path, list, label, held, shown }) => {
      const db = createFakeDb();
      await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
      await db.doc(path).set({ ...RECORDS[path], [list]: held });
      window.location.hash = `#/${path}`;
      render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
      const box = within(await screen.findByRole("dialog")).getByLabelText<HTMLInputElement>(label);
      const gone = shown[Math.min(1, shown.length - 1)];
      fireEvent.click(within(box.parentElement as HTMLElement).getByRole("button", { name: `Remove ${gone}` }));
      await waitFor(async () => expect((await db.doc(path).get()).data()?.[list]).toEqual(shown.filter((text) => text !== gone)));
    },
  );

  it.each(LISTS)("%s keeps both of two entries that are typed for its %s before the first one is stored", async (path, list, label) => {
    const db = createFakeDb();
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    await db.doc(path).set({ ...RECORDS[path], [list]: ["early"] });
    window.location.hash = `#/${path}`;
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const box = within(await screen.findByRole("dialog")).getByLabelText<HTMLInputElement>(label);
    for (const value of ["one", "two"]) {
      fireEvent.change(box, { target: { value } });
      fireEvent.keyDown(box, { key: "Enter" });
      expect(db._dump()[path][list]).toEqual(["early"]);
    }
    await waitFor(() => expect(db._dump()[path][list]).toEqual(["early", "one", "two"]));
  });
});

/** Every list of ids that is picked from Settings: the record, the list in it, what the page calls it, one entry that is
 * stored and one that is picked, each with its name, and whether the table behind the open record shows the list too. */
const PICKS: [string, string, string, [string, string], [string, string], boolean][] = [
  ["assets/as_1", "targetCountryIds", "Target countries", ["CA", "Canada"], ["US", "United States"], true],
  ["assets/as_1", "targetRoleFamilyIds", "Target role families", ["backend", "Backend"], ["mobile", "Mobile"], false],
  ["answers/an_1", "themeIds", "Themes", ["failure", "Failure"], ["salary", "Salary expectations"], true],
];

/** What can be stored there, and which entries it counts as. */
const heldIds = (id: string, other: string): [unknown, string[]][] => [
  [undefined, []], [null, []], [id, [id]], [`${id}, ${other}`, [`${id}, ${other}`]], [[null, id, 5, { lang: "go" }, "", id], [id, "5", '{"lang":"go"}']],
];

describe("records with something else in a list of picked entries", () => {
  it.each(PICKS.flatMap(([path, list, label, [id, name], [other, otherName], inTable]) => heldIds(id, other).map(([held, kept]) => ({ path, list, label, id, name, other, otherName, inTable, held, kept }))))(
    "$path shows $held for its $list, in the table and open, writes nothing by that, and picks and drops one",
    async ({ path, list, label, id, name, other, otherName, inTable, held, kept }) => {
      const complaints = vi.spyOn(console, "error");
      try {
        const db = createFakeDb();
        const put = (at: string, doc: object) => db.doc(at).set(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
        await put("settings/main", defaultSettings("America/Toronto", NOW));
        await put(path, { ...RECORDS[path], [list]: held });
        const before = (await db.doc(path).get()).data();
        window.location.hash = `#/${path}`;
        render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
        const group = within(within(await screen.findByRole("dialog")).getByRole("group", { name: label }));
        const picked = () => group.queryAllByRole("button", { pressed: true }).map((button) => button.textContent);
        const inRow = () => [...document.querySelectorAll("tbody .row .chip")].map((chip) => chip.textContent);
        expect(picked()).toEqual(kept.includes(id) ? [name] : []);
        expect(inRow()).toEqual(inTable ? kept.map((entry) => (entry === id ? name : entry)) : []);
        await act(() => new Promise((done) => { setTimeout(done, 0); }));
        expect((await db.doc(path).get()).data()).toEqual(before);

        const stored = async () => (await db.doc(path).get()).data()?.[list];
        fireEvent.click(group.getByRole("button", { name: otherName }));
        await waitFor(async () => expect(await stored()).toEqual([...kept, other]));
        await waitFor(() => expect(picked()).toContain(otherName));
        const gone = kept.includes(id) ? [id, name] : [other, otherName];
        fireEvent.click(group.getByRole("button", { name: gone[1] }));
        await waitFor(async () => expect(await stored()).toEqual([...kept, other].filter((entry) => entry !== gone[0])));
        expect(complaints.mock.calls).toEqual([]);
      } finally {
        complaints.mockRestore();
      }
    },
  );
});
