import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Company } from "../../src/domain/types";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany, buildContact } from "../../src/domain/factories";
import { policyOf } from "../../src/features/companies/CompanyEditor";
import { Repository } from "../../src/store/repository";
import { heldDb } from "../store/gatedDb";

const NOW = "2026-09-11T00:00:00.000Z";
const put = (db: ReturnType<typeof createFakeDb>, path: string, doc: object) => db.doc(path).set(doc as unknown as Record<string, unknown>);

/** `asStorage`: what the page gets as its storage in place of the one that it is made from. */
async function open(hash: string, seed?: (db: ReturnType<typeof createFakeDb>) => Promise<void>, asStorage = (db: DB) => db) {
  const db = createFakeDb();
  await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
  if (seed) await seed(db);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(asStorage(db)) }} />);
  await screen.findByRole("heading", { name: "Companies" });
  return db;
}

describe("Companies", () => {
  it("creates a company and opens its editor", async () => {
    const db = await open("#/companies");
    fireEvent.change(screen.getByLabelText("New company"), { target: { value: "Shopify" } });
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Shopify");
    await waitFor(async () => expect((await db.collection("companies").get()).size).toBe(1));
    expect(window.location.hash).toMatch(/^#\/companies\/co_/);
  });

  it("renames from the editor and blocks deletion while applications reference it", async () => {
    const db = await open("#/companies/co_1", async (d) => {
      await d.doc("companies/co_1").set(buildCompany({ name: "Old Name" }, "co_1", NOW) as unknown as Record<string, unknown>);
      await d.doc("applications/app_1").set(buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "saved" }, "app_1", NOW) as unknown as Record<string, unknown>);
    });
    await screen.findByRole("dialog");
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "New Name" } });
    fireEvent.blur(name);
    await waitFor(async () => expect((await db.doc("companies/co_1").get()).data()?.name).toBe("New Name"));
    const del = screen.getByRole("button", { name: "Delete company" }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    expect(screen.getByText("SWE")).toBeTruthy();
  });

  it("deletes an unreferenced company after confirmation", async () => {
    const db = await open("#/companies/co_2", async (d) => {
      await d.doc("companies/co_2").set(buildCompany({ name: "Lonely" }, "co_2", NOW) as unknown as Record<string, unknown>);
    });
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await db.doc("companies/co_2").get()).exists).toBe(false));
    expect(window.location.hash).toBe("#/companies");
  });

  it("keeps a country's sponsorship policy when only its note is edited", async () => {
    const db = await open("#/companies/co_3", async (d) => {
      await d.doc("companies/co_3").set(buildCompany({ name: "Sponsor Co" }, "co_3", NOW) as unknown as Record<string, unknown>);
    });
    await screen.findByRole("dialog");
    const stored = async () => (await db.doc("companies/co_3").get()).data() as unknown as Company;
    fireEvent.change(screen.getByLabelText("Canada sponsorship"), { target: { value: "yes" } });
    await waitFor(async () => expect((await stored()).sponsorship.CA?.policy).toBe("yes"));
    const note = screen.getByLabelText("Canada note");
    fireEvent.change(note, { target: { value: "LMIA in the past" } });
    fireEvent.blur(note);
    await waitFor(async () => expect((await stored()).sponsorship.CA).toEqual({ policy: "yes", note: "LMIA in the past" }));
  });

  it.each([undefined, null])("shows a company that holds %j for its sponsorship, in the list and open, and adds only the policy that is set", async (sponsorship) => {
    const { sponsorship: _none, ...company } = buildCompany({ name: "Fernway" }, "co_1", NOW);
    const db = await open("#/companies", (d) => put(d, "companies/co_1", sponsorship === undefined ? company : { ...company, sponsorship }));
    const row = screen.getByText("Fernway").closest("tr") as HTMLElement;
    expect([...row.querySelectorAll(".chip")].map((chip) => chip.textContent)).toEqual(["CA: unknown", "US: unknown", "KR: unknown"]);
    fireEvent.click(row);
    const dialog = within(await screen.findByRole("dialog"));
    const policies = () => ["Canada", "United States", "Korea"].map((country) => dialog.getByLabelText<HTMLSelectElement>(`${country} sponsorship`).value);
    expect([policies(), dialog.getByLabelText<HTMLInputElement>("Canada note").value]).toEqual([["unknown", "unknown", "unknown"], ""]);
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sponsorship;
    fireEvent.change(dialog.getByLabelText("Korea sponsorship"), { target: { value: "yes" } });
    await waitFor(async () => expect(await stored()).toEqual({ KR: { policy: "yes" } }));
    await waitFor(() => expect(policies()).toEqual(["unknown", "unknown", "yes"]));
  });

  it("keeps the policies and notes of the other countries when one is set", async () => {
    const sponsorship = { CA: { policy: "no" as const, note: "Only for senior roles" }, US: { policy: "yes" as const } };
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", buildCompany({ name: "Oakline", sponsorship }, "co_1", NOW)));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Korea sponsorship"), { target: { value: "yes" } });
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sponsorship;
    await waitFor(async () => expect(await stored()).toEqual({ ...sponsorship, KR: { policy: "yes" } }));
    await waitFor(() => expect(["Canada", "United States", "Korea"].map((country) => dialog.getByLabelText<HTMLSelectElement>(`${country} sponsorship`).value)).toEqual(["no", "yes", "yes"]));
    // The note of a country stays also when its own policy is set.
    fireEvent.change(dialog.getByLabelText("Canada sponsorship"), { target: { value: "yes" } });
    await waitFor(async () => expect(await stored()).toEqual({ ...sponsorship, CA: { policy: "yes", note: "Only for senior roles" }, KR: { policy: "yes" } }));
    expect(dialog.getByLabelText<HTMLInputElement>("Canada note").value).toBe("Only for senior roles");
  });

  it.each<[unknown, object[]]>([[undefined, []], [null, []], ["https://example.com/reviews", [{ label: "", url: "https://example.com/reviews" }]]])("shows an open company that holds %j for its sources, and adds and removes one", async (sources, first) => {
    const { sources: _none, ...company } = buildCompany({ name: "Tidewater" }, "co_1", NOW);
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", sources === undefined ? company : { ...company, sources }));
    const dialog = within(await screen.findByRole("dialog"));
    expect([dialog.getByLabelText<HTMLInputElement>("Name").value, dialog.queryAllByRole("button", { name: /^Remove source/ }).length]).toEqual(["Tidewater", first.length]);
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sources;
    fireEvent.change(dialog.getByLabelText("Source label"), { target: { value: "Reviews" } });
    fireEvent.change(dialog.getByLabelText("Source URL"), { target: { value: "https://example.com/tidewater" } });
    fireEvent.click(dialog.getByRole("button", { name: "Add source" }));
    await waitFor(async () => expect(await stored()).toEqual([...first, { label: "Reviews", url: "https://example.com/tidewater" }]));
    expect((await dialog.findByRole("link", { name: "Reviews" })).getAttribute("href")).toBe("https://example.com/tidewater");
    fireEvent.click(dialog.getByRole("button", { name: "Remove source Reviews" }));
    await waitFor(async () => expect(await stored()).toEqual(first));
  });

  it.each<["cities" | "techStack", string, unknown]>([
    ["cities", "Office cities", undefined], ["cities", "Office cities", ""], ["techStack", "Tech stack", undefined], ["techStack", "Tech stack", null],
  ])("shows an open company whose %s (%s) holds %j, and adds and removes an entry there", async (list, label, holds) => {
    const { [list]: _none, ...company } = buildCompany({ name: "Oakline" }, "co_1", NOW);
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", holds === undefined ? company : { ...company, [list]: holds }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText<HTMLInputElement>("Name").value).toBe("Oakline");
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.[list];
    fireEvent.change(dialog.getByLabelText(label), { target: { value: "Fern" } });
    fireEvent.keyDown(dialog.getByLabelText(label), { key: "Enter" });
    await waitFor(async () => expect(await stored()).toEqual(["Fern"]));
    fireEvent.click(await dialog.findByRole("button", { name: "Remove Fern" }));
    await waitFor(async () => expect(await stored()).toEqual([]));
  });

  it("opens a company of which only an id and a name were stored, changes it and deletes it", async () => {
    const complaints = vi.spyOn(console, "error");
    try {
      const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", { id: "co_1", name: "Fernway" }));
      const dialog = within(await screen.findByRole("dialog"));
      const stored = async () => (await db.doc("companies/co_1").get()).data();
      for (const [label, value] of [["Name", "Fernway Labs"], ["Interview process", "Two calls"], ["Notes", "Met at a fair"]]) {
        fireEvent.change(dialog.getByLabelText(label), { target: { value } });
        fireEvent.blur(dialog.getByLabelText(label));
      }
      await waitFor(async () => expect(await stored()).toMatchObject({ name: "Fernway Labs", interviewProcess: "Two calls", notes: "Met at a fair" }));
      fireEvent.click(dialog.getByRole("button", { name: "Delete company" }));
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      await waitFor(async () => expect(await stored()).toBeUndefined());
      expect(complaints.mock.calls).toEqual([]);
    } finally {
      complaints.mockRestore();
    }
  });

  it("shows the sources whatever they hold, a number alone as its address, and stores them as rows", async () => {
    const reviews = { label: "Reviews", url: "https://example.com/fernway" }, odd = { label: {}, url: "https://example.com/odd" }, bare = { label: "Bare" }, five = { label: "", url: "5" };
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sources: [null, reviews, 5, odd, bare] }));
    const dialog = within(await screen.findByRole("dialog"));
    const shown = () => dialog.getAllByRole("button", { name: /^Remove source/ }).map((button) => button.getAttribute("aria-label"));
    expect([shown(), dialog.getByRole("link", { name: "{}" }).getAttribute("href")]).toEqual([["Remove source Reviews", "Remove source 5", "Remove source {}", "Remove source Bare"], odd.url]);
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sources;
    fireEvent.click(dialog.getByRole("button", { name: "Remove source Reviews" }));
    await waitFor(async () => expect(await stored()).toEqual([five, odd, bare]));
    fireEvent.click(dialog.getByRole("button", { name: "Remove source {}" }));
    await waitFor(async () => expect(await stored()).toEqual([five, bare]));
    fireEvent.change(dialog.getByLabelText("Source URL"), { target: { value: reviews.url } });
    fireEvent.click(dialog.getByRole("button", { name: "Add source" }));
    await waitFor(async () => expect(await stored()).toEqual([five, bare, { label: "", url: reviews.url }]));
    await waitFor(() => expect(shown()).toEqual(["Remove source 5", "Remove source Bare", `Remove source ${reviews.url}`]));
    fireEvent.click(dialog.getByRole("button", { name: "Remove source Bare" }));
    await waitFor(async () => expect(await stored()).toEqual([five, { label: "", url: reviews.url }]));
  });

  it("shows a source that is only a text as its address, and removes one at a time", async () => {
    const address = "https://example.com/a", twin = { label: "", url: address };
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sources: [address, null, { url: 5 }, "", twin] }));
    const dialog = within(await screen.findByRole("dialog"));
    const shown = () => dialog.queryAllByRole("button", { name: /^Remove source/ }).map((button) => button.getAttribute("aria-label"));
    expect(shown()).toEqual([`Remove source ${address}`, "Remove source 5", `Remove source ${address}`]);
    expect(dialog.getAllByRole("link", { name: address }).map((link) => link.getAttribute("href"))).toEqual([address, address]);
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sources;
    fireEvent.click(dialog.getAllByRole("button", { name: `Remove source ${address}` })[0]);
    await waitFor(async () => expect(await stored()).toEqual([{ url: 5 }, twin]));
    await waitFor(() => expect(shown()).toEqual(["Remove source 5", `Remove source ${address}`]));
    fireEvent.click(dialog.getByRole("button", { name: "Remove source 5" }));
    await waitFor(async () => expect(await stored()).toEqual([twin]));
  });

  it("stores a source without the spaces around it", async () => {
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", buildCompany({ name: "Tidewater" }, "co_1", NOW)));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Source label"), { target: { value: "  Reviews " } });
    fireEvent.change(dialog.getByLabelText("Source URL"), { target: { value: " https://example.com/tidewater  " } });
    fireEvent.click(dialog.getByRole("button", { name: "Add source" }));
    await waitFor(async () => expect((await db.doc("companies/co_1").get()).data()?.sources).toEqual([{ label: "Reviews", url: "https://example.com/tidewater" }]));
  });

  it("shows a source whose address is a number, with a name or without, and removes it alone", async () => {
    const sources = [{ label: "Fair", url: 5 }, { label: "Fair", url: 6 }, { label: "", url: 7 }];
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", { ...buildCompany({ name: "Oakline" }, "co_1", NOW), sources }));
    const dialog = within(await screen.findByRole("dialog"));
    const shown = () => dialog.queryAllByRole("button", { name: /^Remove source/ }).map((button) => button.closest("li")?.querySelector("span")?.textContent);
    expect(shown()).toEqual(["Fair", "Fair", "7"]);
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sources;
    fireEvent.click(dialog.getAllByRole("button", { name: "Remove source Fair" })[1]);
    await waitFor(async () => expect(await stored()).toEqual([sources[0], sources[2]]));
    fireEvent.click(dialog.getByRole("button", { name: "Remove source 7" }));
    await waitFor(async () => expect(await stored()).toEqual([sources[0]]));
  });

  it("removes the source whose button is pressed, not one that has only the same label or only the same address", async () => {
    const [a, b, c] = ["a", "b", "c"].map((page) => `https://example.com/${page}`), url = "https://example.com/oakline";
    const unnamed = { label: "", url: b }, press = { label: "Press", url }, blog = { label: "Blog", url };
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", { ...buildCompany({ name: "Oakline" }, "co_1", NOW), sources: [a, unnamed, c, press, blog] }));
    const dialog = within(await screen.findByRole("dialog"));
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sources;
    fireEvent.click(dialog.getByRole("button", { name: `Remove source ${b}` }));
    await waitFor(async () => expect(await stored()).toEqual([{ label: "", url: a }, { label: "", url: c }, press, blog]));
    fireEvent.click(dialog.getByRole("button", { name: "Remove source Blog" }));
    await waitFor(async () => expect(await stored()).toEqual([{ label: "", url: a }, { label: "", url: c }, press]));
  });

  it.each<[unknown, object]>([
    ["yes", { note: "yes" }], [["CA"], { note: "CA" }], [{ CA: "yes" }, { CA: "yes" }], [{ CA: "yes", US: { policy: "no", note: "Only for senior roles" }, KR: null }, { CA: "yes", US: { policy: "no", note: "Only for senior roles" }, KR: null }],
  ])("keeps of a sponsorship of %j every country as it is stored, and a text in place of them, when the policy or the note of another one is set", async (sponsorship, kept) => {
    const db = await open("#/companies/co_1", (d) => put(d, "companies/co_1", { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sponsorship }));
    const dialog = within(await screen.findByRole("dialog"));
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sponsorship;
    fireEvent.change(dialog.getByLabelText("Korea sponsorship"), { target: { value: "yes" } });
    await waitFor(async () => expect(await stored()).toEqual({ ...kept, KR: { policy: "yes" } }));
    await act(() => put(db, "companies/co_1", { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sponsorship }));
    await waitFor(() => expect(dialog.getByLabelText<HTMLSelectElement>("Korea sponsorship").value).toBe("unknown"));
    fireEvent.change(dialog.getByLabelText("Canada note"), { target: { value: "Asked at a fair" } });
    fireEvent.blur(dialog.getByLabelText("Canada note"));
    await waitFor(async () => expect(await stored()).toEqual({ ...kept, CA: { policy: "CA" in kept ? "yes" : "unknown", note: "Asked at a fair" } }));
  });

  it("reads a word in place of a country's policy as that policy and another text as its note, in the list and open", async () => {
    const sponsorship = { CA: "yes", US: "yes, for seniors", KR: { policy: "no" } };
    const db = await open("#/companies", (d) => put(d, "companies/co_1", { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sponsorship }));
    const row = screen.getByText("Fernway").closest("tr") as HTMLElement;
    expect([...row.querySelectorAll(".chip")].map((chip) => [chip.textContent, chip.getAttribute("title")])).toEqual([["CA: yes", null], ["US: unknown", "yes, for seniors"], ["KR: no", null]]);
    fireEvent.click(row);
    const dialog = within(await screen.findByRole("dialog"));
    const reads = (country: string) => [dialog.getByLabelText<HTMLSelectElement>(`${country} sponsorship`).selectedOptions[0]?.textContent, dialog.getByLabelText<HTMLInputElement>(`${country} note`).value];
    expect(["Canada", "United States", "Korea"].map(reads)).toEqual([["Sponsors", ""], ["Unknown", "yes, for seniors"], ["Does not sponsor", ""]]);
    const stored = async () => (await db.doc("companies/co_1").get()).data()?.sponsorship;
    const type = (label: string, value: string) => { fireEvent.change(dialog.getByLabelText(label), { target: { value } }); fireEvent.blur(dialog.getByLabelText(label)); };
    type("Korea note", "Asked in May");
    await waitFor(async () => expect(await stored()).toEqual({ ...sponsorship, KR: { policy: "no", note: "Asked in May" } }));
    // The first change of a country itself makes a policy of it, with all that it said.
    fireEvent.change(dialog.getByLabelText("United States sponsorship"), { target: { value: "yes" } });
    await waitFor(async () => expect(await stored()).toMatchObject({ CA: "yes", US: { policy: "yes", note: "yes, for seniors" } }));
    type("United States note", "");
    await waitFor(async () => expect(await stored()).toEqual({ CA: "yes", US: { policy: "yes" }, KR: { policy: "no", note: "Asked in May" } }));
  });

  it.each<[unknown, string, string]>([
    [" Yes", "yes", ""], ["true", "yes", ""], [true, "yes", ""], ["No", "no", ""], [false, "no", ""], ["Unknown", "unknown", ""], [{ policy: " YES" }, "yes", ""], [{ policy: false, note: "Asked" }, "no", "Asked"],
    ["maybe", "unknown", "maybe"], [5, "unknown", "5"], [["Asked", null, "in May"], "unknown", "Asked, in May"], [null, "unknown", ""], [" ", "unknown", ""], [[], "unknown", ""], [{}, "unknown", ""], [{ policy: "maybe" }, "maybe", ""],
  ])("reads %j on a country as %s with the note %j", (held, policy, note) => {
    expect(policyOf({ sponsorship: { CA: held } } as unknown as Company, "CA")).toEqual({ policy, note });
  });

  it("filters rows by search", async () => {
    await open("#/companies", async (d) => {
      await d.doc("companies/co_shop").set(buildCompany({ name: "Shopify" }, "co_shop", NOW) as unknown as Record<string, unknown>);
      await d.doc("companies/co_kakao").set(buildCompany({ name: "Kakao" }, "co_kakao", NOW) as unknown as Record<string, unknown>);
    });
    expect(screen.getByText("Shopify")).toBeTruthy();
    expect(screen.getByText("Kakao")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "shop" } });
    expect(screen.getByText("Shopify")).toBeTruthy();
    expect(screen.queryByText("Kakao")).toBeNull();
  });

  it("lists the company's contacts in the editor", async () => {
    await open("#/companies/co_1", async (d) => {
      await put(d, "companies/co_1", buildCompany({ name: "Shopify" }, "co_1", NOW));
      await d.doc("contacts/ct_1").set({ id: "ct_1", name: "Dana Kim", relationshipId: "recruiter", companyId: "co_1", notes: "", createdAt: NOW, updatedAt: NOW });
    });
    await screen.findByRole("dialog");
    expect(screen.getByRole("link", { name: "Dana Kim" }).getAttribute("href")).toBe("#/contacts/ct_1");
  });

  it("renders only http(s) sources as links", async () => {
    await open("#/companies/co_1", async (d) => {
      await put(d, "companies/co_1", buildCompany({ name: "Shopify", sources: [{ label: "Blind", url: "https://teamblind.com/x" }, { label: "Bad", url: "javascript:alert(1)" }] }, "co_1", NOW));
    });
    await screen.findByRole("dialog");
    expect(screen.getByRole("link", { name: "Blind" }).getAttribute("href")).toBe("https://teamblind.com/x");
    expect(screen.queryByRole("link", { name: "Bad" })).toBeNull();
    expect(screen.getByText("Bad")).toBeTruthy();
  });

  it("keeps the notes of two countries with the same label apart while one of them is being saved", async () => {
    let land!: () => Promise<void>;
    const settings = defaultSettings("America/Toronto", NOW), countries = [{ id: "CA", label: "Home" }, { id: "KR", label: "Home" }];
    const db = await open("#/companies/co_1", async (d) => {
      await put(d, "settings/main", { ...settings, pickLists: { ...settings.pickLists, countries } });
      await put(d, "profile/main", defaultProfile(NOW));
      await put(d, "companies/co_1", { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sponsorship: { KR: { policy: "yes", note: "Theirs" } } });
    }, (real) => { const slow = heldDb(real); land = () => act(() => slow.release()); return slow.db; });
    const boxes = async () => { await screen.findByRole("dialog"); return screen.getAllByLabelText<HTMLInputElement>("Home note"); };
    const go = async (hash: string, isThere: boolean) => { act(() => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }); await waitFor(() => expect(!!screen.queryByRole("dialog")).toBe(isThere)); };
    const values = async () => (await boxes()).map((box) => box.value);
    expect(await values()).toEqual(["", "Theirs"]);
    const [mine] = await boxes();
    fireEvent.change(mine, { target: { value: "Mine" } });
    fireEvent.blur(mine);
    await go("#/companies", false);
    await go("#/companies/co_1", true);
    expect(await values()).toEqual(["Mine", "Theirs"]);
    await land();
    expect(await values()).toEqual(["Mine", "Theirs"]);
    expect(((await db.doc("companies/co_1").get()).data() as unknown as Company).sponsorship).toEqual({ CA: { policy: "unknown", note: "Mine" }, KR: { policy: "yes", note: "Theirs" } });
  });

  it("computes the sponsorship policy write from the current record, not the one it rendered", async () => {
    const modifySpy = vi.spyOn(Repository.prototype, "modify");
    try {
      await open("#/companies/co_4", async (d) => {
        await put(d, "companies/co_4", buildCompany({ name: "Spy Co" }, "co_4", NOW));
      });
      await screen.findByRole("dialog");
      fireEvent.change(screen.getByLabelText("Canada sponsorship"), { target: { value: "yes" } });
      await waitFor(() => {
        const call = modifySpy.mock.calls.find(([collection, docId]) => collection === "companies" && docId === "co_4");
        expect(call).toBeTruthy();
        expect(typeof call?.[2]).toBe("function");
      });
    } finally {
      modifySpy.mockRestore();
    }
  });

  it("blocks deleting a company that a contact still points at, even with no applications", async () => {
    await open("#/companies/co_5", async (d) => {
      await put(d, "companies/co_5", buildCompany({ name: "Contact Co" }, "co_5", NOW));
      await put(d, "contacts/ct_5", buildContact({ name: "Dana Kim", relationshipId: "recruiter", companyId: "co_5" }, "ct_5", NOW));
    });
    await screen.findByRole("dialog");
    const del = screen.getByRole("button", { name: "Delete company" }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
  });

  it("removes a source by identity, not by its rendered index", async () => {
    const modifySpy = vi.spyOn(Repository.prototype, "modify");
    try {
      const db = await open("#/companies/co_6", async (d) => {
        await put(d, "companies/co_6", buildCompany({ name: "Source Co", sources: [{ label: "Blind", url: "https://teamblind.com/x" }, { label: "Glassdoor", url: "https://glassdoor.com/y" }] }, "co_6", NOW));
      });
      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Remove source Blind" }));
      const call = modifySpy.mock.calls.find(([collection, docId]) => collection === "companies" && docId === "co_6");
      expect(call).toBeTruthy();
      const updater = call?.[2] as (cur: Company) => Partial<Company>;

      // Simulate a concurrent write that prepended a third source before this click's write
      // lands -- removing "Blind" by its rendered index (0) would instead drop that new entry.
      const cur: Company = buildCompany(
        { name: "Source Co", sources: [{ label: "Extra", url: "https://extra.example/z" }, { label: "Blind", url: "https://teamblind.com/x" }, { label: "Glassdoor", url: "https://glassdoor.com/y" }] },
        "co_6",
        NOW,
      );
      const patch = updater(cur);
      expect(patch.sources).toEqual([{ label: "Extra", url: "https://extra.example/z" }, { label: "Glassdoor", url: "https://glassdoor.com/y" }]);

      // Let the real click's write (against the actual current company) settle.
      await waitFor(async () => {
        const c = (await db.doc("companies/co_6").get()).data() as unknown as Company;
        expect(c.sources).toEqual([{ label: "Glassdoor", url: "https://glassdoor.com/y" }]);
      });
    } finally {
      modifySpy.mockRestore();
    }
  });

  it("computes a city addition from the current record, not the one it rendered", async () => {
    const modifySpy = vi.spyOn(Repository.prototype, "modify");
    try {
      const db = await open("#/companies/co_7", async (d) => {
        await put(d, "companies/co_7", buildCompany({ name: "Cities Co" }, "co_7", NOW));
      });
      await screen.findByRole("dialog");
      const citiesInput = screen.getByLabelText("Office cities");
      fireEvent.change(citiesInput, { target: { value: "Toronto" } });
      fireEvent.keyDown(citiesInput, { key: "Enter" });
      const call = modifySpy.mock.calls.find(([collection, docId]) => collection === "companies" && docId === "co_7");
      expect(call).toBeTruthy();
      expect(typeof call?.[2]).toBe("function");
      await waitFor(async () => {
        const c = (await db.doc("companies/co_7").get()).data() as unknown as Company;
        expect(c.cities).toEqual(["Toronto"]);
      });
    } finally {
      modifySpy.mockRestore();
    }
  });

  it("disables sponsorship and source controls in read-only mode", async () => {
    const db = createFakeDb();
    await db.doc("settings/main").set(defaultSettings("America/Toronto", NOW) as unknown as Record<string, unknown>);
    await db.doc("companies/co_1").set(buildCompany({ name: "Shopify", sources: [{ label: "Blind", url: "https://teamblind.com/x" }] }, "co_1", NOW) as unknown as Record<string, unknown>);
    const dieImmediately = (_next: unknown, error?: (e: DbError) => void) => { error?.({ code: "revoked", message: "gone" }); return () => {}; };
    const broken = { ...db, collection: (path: string) => (path === "prep" ? ({ ...db.collection(path), onSnapshot: dieImmediately } as unknown as CollectionReference) : db.collection(path)) } as unknown as DB;
    window.location.hash = "#/companies/co_1";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(broken) }} />);
    await screen.findByRole("alert"); // the read-only banner
    const dialog = await screen.findByRole("dialog");
    for (const label of ["Canada sponsorship", "Source label", "Office cities"]) expect(within(dialog).getByLabelText<HTMLInputElement>(label).disabled, label).toBe(true);
    for (const name of ["Add source", "Remove source Blind"]) expect(within(dialog).getByRole<HTMLButtonElement>("button", { name }).disabled, name).toBe(true);
    // Their text can be longer than the box, so they stay within reach of the keyboard.
    for (const label of ["Canada note", "Name", "Website", "Notes"]) {
      const { disabled, readOnly } = within(dialog).getByLabelText<HTMLInputElement>(label);
      expect([disabled, readOnly], label).toEqual([false, true]);
    }
  });
});
