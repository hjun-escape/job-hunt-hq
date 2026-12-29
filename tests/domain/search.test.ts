import { describe, it, expect } from "vitest";
import { buildAnswer, buildApplication, buildCompany, buildContact } from "../../src/domain/factories";
import { searchAll } from "../../src/domain/search";
import type { RecordSets } from "../../src/domain/types";

const NOW = "2026-09-14T00:00:00.000Z";
const records: RecordSets = {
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

  it("is case-insensitive, trims, returns nothing for a blank query, and caps results", () => {
    expect(searchAll(records, "  BACKEND ")).toHaveLength(1);
    expect(searchAll(records, "   ")).toEqual([]);
    expect(searchAll(records, "o", 2)).toHaveLength(2);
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
});
