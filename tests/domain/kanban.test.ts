import { describe, it, expect } from "vitest";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication } from "../../src/domain/factories";
import { boardOrder, columnNames, kanbanColumns } from "../../src/domain/kanban";
import { stagePlaces } from "../../src/domain/pickLists";
import type { StatusEntry } from "../../src/domain/types";

const NOW = "2026-09-14T00:00:00.000Z";
const settings = defaultSettings("America/Toronto", NOW);
const app = (id: string, statusId: string, extra: Partial<Parameters<typeof buildApplication>[0]> = {}, updatedAt = NOW) =>
  ({ ...buildApplication({ companyId: "co_1", title: id, countryId: "CA", channelId: "linkedin", statusId, ...extra }, id, NOW), updatedAt });

describe("kanbanColumns", () => {
  it("orders open columns by stage, hides closed groups unless asked, and ranks cards by score then recency", () => {
    const apps = [app("low", "saved", { desire: 1, fit: 1, likelihood: 1 }), app("high", "saved", { desire: 5, fit: 5, likelihood: 5 }), app("newer", "saved", {}, "2026-09-15T00:00:00.000Z"), app("older", "saved"), app("won", "accepted"), app("lost", "rejected")];
    const open = kanbanColumns(apps, settings, false);
    expect(open.map((c) => c.status.id)).toEqual(["saved", "preparing", "applied", "screening", "oa", "interviewing", "final", "offer", "negotiating"]);
    expect(open[0].apps.map((a) => a.id)).toEqual(["high", "low", "newer", "older"]);
    const all = kanbanColumns(apps, settings, true);
    expect(all.map((c) => c.status.id).slice(-4)).toEqual(["accepted", "rejected", "withdrawn", "ghosted"]);
    expect(all.find((c) => c.status.id === "rejected")!.apps.map((a) => a.id)).toEqual(["lost"]);
  });

  it("puts the most recent card first by the moment and not by its text", () => {
    const cards = [app("seoul", "saved", {}, "2026-09-15T09:00:00+09:00"), app("same", "saved", {}, "2026-09-15T00:00:00.000Z"), app("newest", "saved", {}, "2026-09-15T04:00:00.000Z")];
    expect(kanbanColumns(cards, settings, false)[0].apps.map((a) => a.id)).toEqual(["newest", "seoul", "same"]);
  });

  it("puts stages whose ranks are texts, or are missing, in the order that Settings offers", () => {
    const statuses = [1, "soon", "2", undefined].map((stageRank, i) => ({ id: `s${i}`, label: `Stage ${i}`, group: "open", stageRank }) as StatusEntry);
    const columns = kanbanColumns([], { ...settings, pickLists: { ...settings.pickLists, statuses } }, false).map((c) => c.status.id);
    expect(columns).toEqual(["s1", "s3", "s0", "s2"]);
    expect(columns.map((id) => `after:${id}`)).toEqual(stagePlaces(statuses).map((place) => place.value).filter((value) => value.startsWith("after:")));
  });

  it("has every stage in one order, that of the columns", () => {
    const list = Object.freeze([...settings.pickLists.statuses].reverse().map((s) => ({ ...s, archived: s.id === "oa" }))) as StatusEntry[];
    const set = { pickLists: { ...settings.pickLists, statuses: list } };
    expect(boardOrder(set).map((s) => s.id)).toEqual(["saved", "preparing", "applied", "screening", "oa", "interviewing", "final", "offer", "negotiating", "accepted", "ghosted", "withdrawn", "rejected"]);
    expect(kanbanColumns(list.map((s) => app(s.id, s.id)), { ...settings, ...set }, true).map((c) => c.status)).toEqual(boardOrder(set));
  });

  it("leaves the lost stages in the order of Settings, whatever ranks they kept from the open ones", () => {
    const lost = (rank: unknown) => ({ pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((s) => (s.id === "screening" ? { ...s, group: "lost", stageRank: rank } : s)) as StatusEntry[] } });
    for (const rank of [4, "4", 0, -1]) expect([rank, boardOrder(lost(rank)).map((s) => s.id).slice(-5)]).toEqual([rank, ["accepted", "screening", "rejected", "withdrawn", "ghosted"]]);
  });

  it.each<[string, [string, string | undefined, number][], string[]]>([
    ["an open and a won one", [["won", "won", 10], ["x", undefined, 20], ["open", "open", 30]], ["open", "won", "x"]],
    ["a lost and two open ones", [["lost", "lost", 0], ["x", "done", 0], ["open-3", "open", 3], ["open-1", "open", 1]], ["open-1", "open-3", "lost", "x"]],
    ["others of its kind", [["b", "constructor", 2], ["a", "", 1], ["lost", "lost", 0]], ["lost", "a", "b"]],
  ])("puts a stage without a known group behind the others, and leaves their order alone: %s", (_, list, order) => {
    const statuses = list.map(([id, group, stageRank]) => ({ id, label: id, group, stageRank })) as StatusEntry[];
    for (const way of [statuses, [...statuses].reverse()]) expect(boardOrder({ pickLists: { ...settings.pickLists, statuses: way } }).map((s) => s.id)).toEqual(order);
  });

  it("has one more column, the last, for the jobs whose stage is gone, and only while there are any", () => {
    const jobs = [app("trial", "trial-day"), app("here", "saved"), app("other", "phone-call", { desire: 5, fit: 5, likelihood: 5 }), ...[undefined, null, 5, { id: "saved" }].map((statusId, i) => ({ ...app(`odd-${i}`, "saved", {}, `2026-09-1${i}T00:00:00.000Z`), statusId: statusId as unknown as string }))];
    for (const includeClosed of [false, true]) {
      const columns = kanbanColumns(jobs, settings, includeClosed), last = columns.at(-1)!;
      expect([last.status.label, last.apps.map((a) => a.id)]).toEqual(["Unknown status", ["other", "trial", "odd-3", "odd-2", "odd-1", "odd-0"]]);
      expect(columns.flatMap((c) => c.apps)).toHaveLength(jobs.length);
      expect(kanbanColumns([jobs[1]], settings, includeClosed)).toHaveLength(columns.length - 1);
    }
  });

  it("keeps an archived status column only while an application still sits in it", () => {
    const s = { ...settings, pickLists: { ...settings.pickLists, statuses: settings.pickLists.statuses.map((st) => (st.id === "oa" ? { ...st, archived: true } : st)) } };
    expect(kanbanColumns([], s, false).some((c) => c.status.id === "oa")).toBe(false);
    expect(kanbanColumns([app("x", "oa")], s, false).some((c) => c.status.id === "oa")).toBe(true);
  });

  it("are called by their labels, and from the second one with the same label on by their ids too", () => {
    const list = [["first", "Interview"], ["offer", "Offer"], ["own6", "Interview"], ["own7", "Interview"], ["own8", "interview"]].map(([id, label]) => ({ id, label }));
    expect(columnNames(list)).toEqual(["Interview", "Offer", "Interview (own6)", "Interview (own7)", "interview"]);
  });

  it("have a name each, also where a label is the name of another one", () => {
    const names = (...list: [id: string, label: string][]) => columnNames(list.map(([id, label]) => ({ id, label })));
    expect(names(["a", "Call"], ["b", "Call (c)"], ["c", "Call"])).toEqual(["Call", "Call (c)", "Call (c) (c)"]);
    expect(names(["a", "Call"], ["c", "Call"], ["b", "Call (c)"])).toEqual(["Call", "Call (c)", "Call (c) (b)"]);
  });
});
