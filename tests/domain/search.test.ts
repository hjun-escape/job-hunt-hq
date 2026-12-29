import { describe, it, expect } from "vitest";
import { buildAnswer, buildApplication, buildCompany, buildContact } from "../../src/domain/factories";
import { searchAll } from "../../src/domain/search";
import type { RecordSets } from "../../src/domain/types";
import { emptyState } from "../../src/store/store";

const NOW = "2026-09-14T00:00:00.000Z";
const fromServer = { applications: true, companies: true, contacts: true, assets: true, answers: true, interviews: true, prep: true };
const { gone } = emptyState();
const records: RecordSets & { fromServer: typeof fromServer; gone: typeof gone; restoring: boolean } = {
  fromServer, gone, restoring: false,
  applications: { app_1: buildApplication({ companyId: "co_1", title: "Backend Engineer", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW) },
  companies: { co_1: buildCompany({ name: "Shopify" }, "co_1", NOW), co_2: buildCompany({ name: "Shopping Cart Inc" }, "co_2", NOW) },
  contacts: { ct_1: buildContact({ name: "Dana Shop", relationshipId: "recruiter", companyId: "co_1" }, "ct_1", NOW) },
  assets: {}, answers: { an_1: buildAnswer({ kindId: "answer", title: "Why Shopify" }, "an_1", NOW) }, interviews: {}, prep: {},
};

describe("searchAll", () => {
  it("matches applications by title or company, companies, contacts and answers, prefix matches first", () => {
    const hits = searchAll(records, "shop");
    expect(hits.map((h) => `${h.kind}:${h.id}`)).toEqual(["company:co_1", "company:co_2", "application:app_1", "contact:ct_1", "answer:an_1"]);
    expect(hits[2]).toMatchObject({ title: "Backend Engineer", subtitle: "Shopify", href: "#/applications/app_1" });
    expect(hits[3].href).toBe("#/contacts/ct_1");
  });

  it("shows the company of a contact, who may have a title as well, and the title of one without a company", () => {
    const { ct_1 } = records.contacts, some = { ...records, contacts: { ct_1: { ...ct_1, title: "Recruiter" }, ct_2: buildContact({ name: "Dana Fern", relationshipId: "peer", title: "Baker" }, "ct_2", NOW) } };
    expect(searchAll(some, "dana").map(({ title, subtitle }) => [title, subtitle])).toEqual([["Dana Fern", "Baker"], ["Dana Shop", "Shopify"]]);
  });

  it("is case-insensitive, trims, and returns nothing for a blank query", () => {
    expect(searchAll(records, "  BACKEND ")).toHaveLength(1);
    expect(searchAll(records, "   ")).toEqual([]);
  });

  it("finds the contact and the answer behind any number of jobs", () => {
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`app_${n}`, { ...records.applications.app_1, id: `app_${n}` }]));
    const kinds = searchAll({ ...records, applications: many }, "shop").map(({ kind }) => kind);
    expect([kinds.length, kinds.filter((kind) => kind === "application").length, kinds.slice(-2)]).toEqual([304, 300, ["contact", "answer"]]);
  });

  it("reads what is no text as its text, and a name that is missing as an empty one", () => {
    const odd = <T extends object>(record: T, fields: Record<string, unknown>): T => ({ ...record, ...fields });
    const some = {
      ...records,
      companies: { co_1: odd(records.companies.co_1, { name: undefined, hq: 5 }), co_2: odd(records.companies.co_2, { name: 2026, hq: null }) },
      applications: { app_1: odd(records.applications.app_1, { title: 2026 }), app_2: odd({ ...records.applications.app_1, id: "app_2", companyId: "co_2" }, { title: null }) },
      contacts: { ct_1: odd(records.contacts.ct_1, { name: ["Dana", 2026] }) },
      answers: { an_1: odd(records.answers.an_1, { title: { en: "Why 2026" }, question: 7 }) },
    };
    expect(searchAll(some, "2026").map(({ kind, title, subtitle }) => [kind, title, subtitle])).toEqual([
      ["company", "2026", ""], ["application", "?", "2026"], ["application", "2026", "?"], ["contact", '["Dana",2026]', ""], ["answer", '{"en":"Why 2026"}', "7"],
    ]);
    expect(searchAll(some, "undefined")).toEqual([]);
  });

  it.each([["is gone", undefined], ["has no name", { name: undefined }], ["has a name of blanks", { name: "  " }]])("reads ? for a company that %s, finds nothing by that, and gives a contact there their title", (_, fields) => {
    const { co_1, co_2 } = records.companies, companies: RecordSets["companies"] = fields ? { co_1: { ...co_1, ...fields } as typeof co_1, co_2 } : { co_2 };
    const some = { ...records, companies, contacts: { ct_1: { ...records.contacts.ct_1, title: "Recruiter" }, ct_2: buildContact({ name: "Dana Fern", relationshipId: "peer", companyId: "co_1" }, "ct_2", NOW) } };
    const found = (query: string) => searchAll(some, query).map(({ kind, title, subtitle }) => [kind, title, subtitle]);
    expect([found("backend"), found("dana")]).toEqual([[["application", "Backend Engineer", "?"]], [["contact", "Dana Fern", ""], ["contact", "Dana Shop", "Recruiter"]]]);
    expect([found("?"), found("shopify")]).toEqual([[], [["answer", "Why Shopify", ""]]]);
  });

  it("says of a company that is missing that it is not loaded until the storage has answered for the companies, and finds nothing by that", () => {
    const { co_2 } = records.companies, some = { ...records, companies: { co_2 }, contacts: { ct_1: { ...records.contacts.ct_1, title: "Recruiter" } } };
    const found = (query: string, companies: boolean) => searchAll({ ...some, fromServer: { ...fromServer, companies } }, query).map(({ title, subtitle }) => [title, subtitle]);
    expect([found("backend", false), found("backend", true)]).toEqual([[["Backend Engineer", "Company not loaded"]], [["Backend Engineer", "?"]]]);
    expect([found("dana", false), found("dana", true)]).toEqual([[["Dana Shop", "Company not loaded"]], [["Dana Shop", "Recruiter"]]]);
    expect(["not loaded", "company", "loaded"].map((query) => found(query, false))).toEqual([[], [], []]);
  });
});
