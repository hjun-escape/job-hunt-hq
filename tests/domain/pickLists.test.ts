import { describe, it, expect } from "vitest";
import { appliedOn, reachedApplied } from "../../src/domain/appliedOn";
import { addEntry, addStage, groupsInUse, moveEntry, moveToGroup, referencedPickIds, removeEntry, resetPickLists, slugId, stagePlaces, updateEntry, type StagePlace } from "../../src/domain/pickLists";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { defaultPickLists, defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { openStages } from "../../src/domain/funnel";
import { kanbanColumns } from "../../src/domain/kanban";
import { emptyState } from "../../src/store/store";
import { highestRank, stageRules } from "../../src/domain/stage";
import { stageCounts } from "../../src/domain/stageCounts";
import { applyStatusChange } from "../../src/domain/status";
import type { Application, PickEntry, PickLists, StatusEntry } from "../../src/domain/types";

const NOW = "2026-09-11T00:00:00.000Z";
const list: PickEntry[] = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }];

describe("slugId", () => {
  it("slugs ascii, keeps Korean letters, and de-duplicates", () => {
    expect(slugId("Hacker News", [])).toBe("hacker-news");
    expect(slugId("  Cold   Email! ", [])).toBe("cold-email");
    expect(slugId("잡플래닛", [])).toBe("잡플래닛");
    expect(slugId("A", list)).toBe("a-2");
    expect(slugId("!!!", [])).toBe("item");
  });
});

describe("list reducers", () => {
  it("addEntry appends and rejects duplicates or blank labels", () => {
    expect(addEntry(list, { id: "d", label: "D" }).map((e) => e.id)).toEqual(["a", "b", "c", "d"]);
    expect(() => addEntry(list, { id: "a", label: "Again" })).toThrow(/duplicate/i);
    expect(() => addEntry(list, { id: "e", label: "  " })).toThrow(/label/i);
  });
  it("updateEntry patches one entry without mutating", () => {
    const out = updateEntry(list, "b", { label: "Bee", color: "blue" });
    expect(out[1]).toEqual({ id: "b", label: "Bee", color: "blue" });
    expect(list[1].label).toBe("B");
  });
  it("moveEntry swaps neighbours and ignores out-of-range moves", () => {
    expect(moveEntry(list, 0, 1).map((e) => e.id)).toEqual(["b", "a", "c"]);
    expect(moveEntry(list, 0, -1)).toBe(list);
    expect(moveEntry(list, 2, 1)).toBe(list);
  });
  it("removeEntry drops by id", () => {
    expect(removeEntry(list, "b").map((e) => e.id)).toEqual(["a", "c"]);
  });
});

/** Stages as the store hands them out. */
const frozen = (stages: unknown[]) => Object.freeze(stages.map((s) => Object.freeze(s))) as unknown as StatusEntry[];

describe("a place for a new stage", () => {
  const list = frozen(defaultPickLists().statuses), asked = { id: "asked", label: "Referral asked", color: "gray" as const };
  const placed = (place: StagePlace, from = list) => { const next = addStage(from, asked, place), at = next.findIndex((s) => s?.id === "asked"); return [next[at].group, next[at].stageRank, next[at - 1]?.id]; };
  /** Open stages s0, s1 and so on, with these ranks as they are stored. */
  const ranked = (...ranks: unknown[]) => frozen(ranks.map((stageRank, i) => ({ id: `s${i}`, label: `Stage ${i}`, group: "open", stageRank })));
  const closed = frozen(list.filter((s) => s.group !== "open"));
  const labels = (from: unknown) => stagePlaces(from as StatusEntry[]).map((p) => p.label);

  it.each<[StagePlace, unknown[]]>([
    ["first", ["open", 0.5, undefined]], ["after:preparing", ["open", 2.5, "preparing"]], ["after:negotiating", ["open", 9.5, "negotiating"]],
    ["won", ["won", 10, "ghosted"]], ["lost", ["lost", 0, "ghosted"]],
  ])("%s", (place, expected) => expect(placed(place)).toEqual(expected));

  it("moves no other stage, and finds room again and again", () => {
    expect(addStage(list, asked, "after:applied").filter((s) => s.id !== "asked")).toEqual(list);
    const twice = addStage(list, { ...asked, id: "asked-2" }, "after:preparing");
    expect(placed("after:preparing", twice)).toEqual(["open", 2.25, "preparing"]);
  });

  it("offers the places in the order of the stages", () => {
    expect(labels(list)).toEqual(["Before Saved", "After Saved", "After Preparing", "After Applied", "After Screening", "After Online assessment", "After Interviewing", "After Final round", "After Offer", "After Negotiating", "Closed, with the job", "Closed, without the job"]);
    expect(labels(ranked(3, "1", 2))).toEqual(["Before Stage 1", "After Stage 1", "After Stage 2", "After Stage 0", "Closed, with the job", "Closed, without the job"]);
  });

  it.each<[string, unknown[], StagePlace, unknown[]]>([
    ["ranks that are texts", ["1", "2", "3"], "after:s1", [2.5, "s1"]],
    ["a rank that is no number", ["soon", 2], "after:s0", [1, "s0"]],
    ["a next rank that is no number", [-1, "soon", 2], "after:s0", [-0.5, "s0"]],
    ["two stages of the same rank", [1, 2, 2, 3], "after:s1", [2, "s1"]],
    ["the last two of the same rank", [1, 2, 2], "after:s1", [2, "s1"]],
    ["the second of two stages of the same rank", [1, 2, 2, 3], "after:s2", [2.5, "s2"]],
    ["the last of two stages of the same rank", [1, 2, 2], "after:s2", [3, "s2"]],
    ["stages that are not in order", [3, 1, 2], "after:s1", [1.5, "s1"]],
    ["the lowest further down the list", [3, 1, 2], "first", [0.5, "s0"]],
    ["the lowest at 0", [0, 1], "first", [-1, undefined]],
    ["the lowest below 0", [-2, 1], "first", [-3, undefined]],
    ["the middle at 0, which is no rank", [-1, 1], "after:s0", [0.5, "s0"]],
    ["the last one at -1", [-1], "after:s0", [1, "s0"]],
    ["no won stage yet", [5, 1], "won", [6, "s1"]],
    ["no won stage yet and the last one at -1", [-1], "won", [1, "s0"]],
  ])("copes with %s", (_name, ranks, place, expected) => expect(placed(place, ranked(...ranks)).slice(1)).toEqual(expected));

  it("stands on the board right behind the stage it was put after, also when the next one has the same rank", () => {
    const stages = frozen([["a", 1], ["b", 3], ["applied", 3], ["d", 4]].map(([id, stageRank]) => ({ id, label: id, group: "open", stageRank })));
    expect(placed("after:b", stages)).toEqual(["open", 3, "b"]);
    const settings = defaultSettings("America/Toronto", NOW);
    const board = kanbanColumns([], { ...settings, pickLists: { ...settings.pickLists, statuses: addStage(stages, asked, "after:b") } }, false);
    expect(board.map((column) => column.status.id)).toEqual(["a", "b", "asked", "applied", "d"]);
  });

  it.each(["Coffee chat", "Stage 1 again", "Zoom call"])("stands between two stages of the same rank, stored as texts, whatever its name is: %s", (label) => {
    const stages = addStage(ranked("1", "2", "2"), { ...asked, id: slugId(label, []), label }, "after:s1");
    expect([stages.length, stages[2].label, stages[2].stageRank]).toEqual([4, label, 2]);
    const settings = defaultSettings("America/Toronto", NOW);
    const board = kanbanColumns([], { ...settings, pickLists: { ...settings.pickLists, statuses: stages } }, false);
    expect(board.map((column) => column.status.label)).toEqual(["Stage 0", "Stage 1", label, "Stage 2"]);
    expect(labels(stages).slice(1, 5)).toEqual(["After Stage 0", "After Stage 1", `After ${label}`, "After Stage 2"]);
  });

  it("goes between two stages also when the next one is archived, and can come after that one", () => {
    const archived = frozen(list.map((s) => (s.id === "applied" ? { ...s, archived: true } : s)));
    expect([placed("after:preparing", archived), placed("after:applied", archived)]).toEqual([["open", 2.5, "preparing"], ["open", 3.5, "applied"]]);
    expect(labels(archived)).toEqual(labels(list));
  });

  it("names a stage by its id when it has no label, and by its number when that is its label", () => {
    const odd = frozen([undefined, 5, "  ", null].map((label, i) => ({ id: `s${i}`, label, group: "open", stageRank: i + 1 })));
    expect(labels(odd).slice(0, 5)).toEqual(["Before s0", "After s0", "After 5", "After s2", "After s3"]);
    expect(placed("after:s1", odd)).toEqual(["open", 2.5, "s1"]);
  });

  it("takes the highest of several won stages, and stays before a lost one with a rank", () => {
    const more = frozen([...list, { id: "started", label: "Started", group: "won", stageRank: 12 }, { id: "stale", label: "Stale", group: "lost", stageRank: 2.2 }]);
    expect([placed("won", more), placed("after:preparing", more)]).toEqual([["won", 12, "stale"], ["open", 2.1, "preparing"]]);
  });

  it.each<[string, unknown, unknown[], StagePlace, number]>([
    ["the next higher rank", 2.5, [2, 3], "after:s0", 2.25], ["the next higher rank as a text", "2.5", [2, 3], "after:s0", 2.25], ["the highest rank of all", 9, [1, 2], "after:s1", 5.5],
    ["the next lower rank", 1.5, [2, 3], "first", 1.75], ["a rank in a list without an open or a won one", 1, [], "first", 0.5],
    ["the rank 0, which is none", 0, [-1, 2], "after:s0", 0.5], ["the rank 0 as a text", "0", [-1, 2], "after:s0", 0.5], ["a rank that is no number", "soon", [-1, 2], "after:s0", 0.5],
  ])("beside a lost stage that has %s", (_name, stageRank, ranks, place, expected) => {
    expect(placed(place, frozen([...ranked(...ranks), { id: "stale", label: "Stale", group: "lost", stageRank }]))[1]).toBe(expected);
  });

  it("goes right before the won ones where every other stage is lost", () => {
    expect(placed("first", frozen(list.map((s) => (s.group === "open" ? { ...s, group: "lost" } : s))))).toEqual(["open", 9.5, "negotiating"]);
  });

  it("has places in a list without open stages, before the won ones", () => {
    expect(labels(closed)).toEqual(["First open stage", "Closed, with the job", "Closed, without the job"]);
    expect([placed("first", closed), placed("won", closed), placed("lost", closed)]).toEqual([["open", 5, undefined], ["won", 10, "ghosted"], ["lost", 0, "ghosted"]]);
    expect([placed("first", []), placed("won", []), placed("lost", [])]).toEqual([["open", 1, undefined], ["won", 1, undefined], ["lost", 0, undefined]]);
  });

  it("copes with a list that is missing, a text or holds something else", () => {
    expect([undefined, null, "saved", [null, 5]].map(labels)).toEqual(Array(4).fill(labels([])));
    expect([undefined, null, "saved"].map((from) => addStage(from as never, asked, "first"))).toEqual(Array(3).fill([{ ...asked, group: "open", stageRank: 1 }]));
    expect(placed("after:saved", frozen([null, ...list]))).toEqual(["open", 1.5, "saved"]);
  });

  it("refuses a stage that is not there or not open, a taken id and an empty label", () => {
    expect(() => placed("after:phoned")).toThrow(/phoned/);
    expect(() => placed("after:ghosted")).toThrow(/ghosted/);
    expect(() => addStage(list, { ...asked, id: "saved" }, "first")).toThrow(/duplicate/i);
    expect(() => addStage(list, { ...asked, label: " " }, "first")).toThrow(/label/i);
  });
});

/** The same numbers in every run, so that a run that fails can be looked at. */
function numbers(seed: number) {
  const below = (n: number) => { seed = (seed * 1664525 + 1013904223) % 2 ** 32; return Math.floor((seed / 2 ** 32) * n); };
  return { below, pick: <T,>(from: readonly T[]): T => from[below(from.length)] };
}

describe("a stage that goes to another group", () => {
  const list = frozen(defaultPickLists().statuses), stale = { id: "stale", label: "Stale", group: "lost", stageRank: 2.2 };
  const moved = (id: string, group: StatusEntry["group"], from = list) => { const s = moveToGroup(from, id, group).find((e) => e?.id === id); return [s?.group, s?.stageRank]; };
  /** The stages after one of them went through these groups. */
  const trip = (from: StatusEntry[], id: string, ...groups: StatusEntry["group"][]) => groups.reduce((stages, group) => frozen(moveToGroup(stages, id, group)), from);

  it.each<[string, StatusEntry["group"], unknown[]]>([
    ["ghosted", "open", ["open", 9.5]], ["ghosted", "won", ["won", 10]],
  ])("%s to %s gets the rank that a new one gets there, since it has none", (id, group, expected) => expect(moved(id, group)).toEqual(expected));

  it.each<[string, StatusEntry["group"], unknown[]]>([
    ["applied", "won", ["won", 3]], ["negotiating", "won", ["won", 9]], ["accepted", "open", ["open", 10]], ["stale", "lost", ["lost", 2.2]],
    ["preparing", "lost", ["lost", 2]], ["accepted", "lost", ["lost", 10]], ["stale", "open", ["open", 2.2]], ["stale", "won", ["won", 2.2]],
  ])("%s to %s keeps its rank", (id, group, expected) => expect(moved(id, group, frozen([...list, stale]))).toEqual(expected));

  it("leaves the list as it was when it goes from open to won and back, or the other way, whatever rank is stored", () => {
    for (const stages of [list, frozen(list.map((s) => ({ ...s, stageRank: `${s.stageRank}` }))), frozen(list.map(({ stageRank: _stageRank, ...s }) => s))]) {
      for (const { id, group } of stages) if (group !== "lost") expect([id, trip(stages, id, group === "open" ? "won" : "open", group)]).toEqual([id, stages]);
    }
  });

  it("never gives Applied another rank, since every job is measured by it", () => {
    expect((["open", "won", "lost"] as const).map((group) => moved("applied", group))).toEqual([["open", 3], ["won", 3], ["lost", 3]]);
    for (const group of ["won", "lost"] as const) expect(moveToGroup(frozen(moveToGroup(list, "applied", group)), "applied", "open")).toEqual(list);
  });

  /** The stages with one of them, else Applied, among the lost ones, with this rank as it is stored. */
  const stored = (stageRank: unknown, from: unknown[] = list, id = "applied") => frozen((from as StatusEntry[]).map((s) => (s?.id === id ? { ...s, group: "lost", stageRank } : s)));

  it("puts Applied before the stages that follow it by default when it comes back without a rank, so that jobs there count as applied to", () => {
    for (const rank of [0, "0", "soon", undefined]) {
      const stages = moveToGroup(stored(rank), "applied", "open"), settings = defaultSettings("America/Toronto", NOW);
      const set = { ...settings, pickLists: { ...settings.pickLists, statuses: stages } };
      const at = (statusId: string) => reachedApplied(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId }, "app_1", NOW), set);
      expect(["saved", "preparing", "applied", "screening", "offer", "negotiating", "accepted"].map(at)).toEqual([false, false, true, true, true, true, true]);
      expect(kanbanColumns([], set, false).map((column) => column.status.id)).toEqual(list.filter((s) => s.group === "open").map((s) => s.id));
    }
  });

  it("gives every default open stage its usual rank when it leaves the lost ones without one, also by way of the won ones", () => {
    for (const { id, group, stageRank } of list) {
      if (group !== "open") continue;
      const from = stored(0, list, id);
      expect([id, moved(id, "open", from), moved(id, "won", from), trip(from, id, "won", "open")]).toEqual([id, ["open", stageRank], ["won", stageRank], list]);
    }
  });

  it.each<[string, unknown[]]>([
    ["a stage of their own before Screening", [...list, { id: "asked", label: "Referral asked", group: "open", stageRank: 3.5 }]],
    ["ranks that are texts", list.map((s) => ({ ...s, stageRank: `${s.stageRank}` }))],
    ["Screening archived", list.map((s) => (s.id === "screening" ? { ...s, archived: true } : s))],
    ["Screening set to won", list.map((s) => (s.id === "screening" ? { ...s, group: "won" } : s))],
    ["no open stage at all", list.filter((s) => s.group !== "open" || s.id === "applied")],
    ["entries that are none", [null, 5, ...list]],
  ])("does so also in a list with %s", (_, from) => expect(moved("applied", "open", stored(0, from))).toEqual(["open", 3]));

  it("leaves Applied any rank that it has", () => {
    expect([3, "3", 0.5].map((rank) => moved("applied", "open", stored(rank)))).toEqual([["open", 3], ["open", "3"], ["open", 0.5]]);
    // 0 is a rank too, only not among the lost ones.
    const zero = frozen(list.map((s) => (s.id === "applied" ? { ...s, stageRank: 0 } : s)));
    expect((["open", "won", "lost"] as const).map((group) => moved("applied", group, zero))).toEqual([["open", 0], ["won", 0], ["lost", -1]]);
  });

  it.each([undefined, null, "saved"])("makes an empty list of one that is %j", (none) => {
    for (const group of ["open", "won", "lost"] as const) expect(moveToGroup(none as never, "saved", group)).toEqual([]);
  });

  it("changes nothing else about the stage, no other stage and no place in the list", () => {
    const next = moveToGroup(list, "ghosted", "open");
    expect(next).toEqual(list.map((s) => (s.id === "ghosted" ? { ...s, group: "open", stageRank: 9.5 } : s)));
    expect(moveToGroup(list, "phoned", "open")).toEqual(list);
  });

  it("keeps what it says of the jobs that get further, whichever group or place it goes to", () => {
    const said = list.map((s) => (s.id === "screening" ? { ...s, through: "every" as const } : s)), of = (stages: StatusEntry[]) => stages.find((s) => s.id === "screening")?.through;
    for (const group of ["won", "lost"] as const) expect([of(moveToGroup(said, "screening", group)), moveToGroup(moveToGroup(said, "screening", group), "screening", "open")]).toEqual(["every", said]);
    expect(of(updateEntry(said, "screening", { stageRank: 1.5 }))).toBe("every");
  });

  it("takes the highest of several won stages, and copes with no open one and with an entry that is none", () => {
    const more = frozen([...list, { id: "started", label: "Started", group: "won", stageRank: "12" }]);
    expect(moved("ghosted", "won", more)).toEqual(["won", 12]);
    expect(moved("ghosted", "open", frozen(list.filter((s) => s.group !== "open")))).toEqual(["open", 5]);
    expect(moved("ghosted", "open", frozen([null, 5, ...list]))).toEqual(["open", 9.5]);
    const zero = frozen([null, 5, ...list.map((s) => (s.id === "saved" ? { ...s, stageRank: 0 } : s))]);
    expect(moved("saved", "lost", zero)).toEqual(["lost", -1]);
  });

  describe("and comes back", () => {
    const settings = defaultSettings("America/Toronto", NOW), GROUPS = ["open", "won", "lost"] as const;
    const set = (statuses: StatusEntry[]) => ({ ...settings, pickLists: { ...settings.pickLists, statuses } });
    const own = (id: string) => ({ id, label: id, color: "gray" as const });
    const asked = (from: StatusEntry[]) => frozen(addStage(from, own("asked"), "after:preparing"));
    const call = (from: StatusEntry[]) => frozen(addStage(from, own("call"), "after:applied"));
    const found = (from: StatusEntry[]) => frozen(addStage(from, own("found"), "first"));
    /** With an open stage of one's own as the published version adds it: at the end of the list. */
    const old = (from: StatusEntry[], id: string, stageRank: number) => frozen([...from, { ...own(id), group: "open", stageRank }]);
    /** With a stage pushed up in the list by the arrows, until it stands below that one. */
    const pushed = (from: StatusEntry[], id: string, below: string) => {
      let at = from.findIndex((s) => s.id === id);
      for (; from[at - 1].id !== below; at--) from = moveEntry(from, at, -1);
      return frozen(from);
    };
    /** The default list with these ranks, as typed in Settings. */
    const typed = (ranks: Record<string, unknown>) => frozen(list.map((s) => ({ ...s, stageRank: ranks[s.id] ?? s.stageRank })));
    const openIds = (stages: StatusEntry[]) => stagePlaces(stages).flatMap(({ value }) => (value.startsWith("after:") ? [value.slice(6)] : []));
    /** The stages for which a job there counts as applied to. */
    const sent = (stages: StatusEntry[]) =>
      stages.flatMap((s) => (s && reachedApplied(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: s.id }, "app_1", NOW), set(stages)) ? [s.id] : []));
    /** What a person sees of the stages: the order of the open ones, and what counts as applied to. */
    const seen = (stages: StatusEntry[]) => ({ open: openIds(stages), sent: sent(stages) });
    /** The default list, that list with stages of one's own, and with ranks that were typed. */
    const lists: [string, StatusEntry[]][] = [
      ["the default list", list], ["a stage after Preparing", asked(list)], ["a stage after Applied", call(list)], ["a stage before Saved", found(list)],
      ["all three", found(call(asked(list)))], ["two after the same one", frozen(addStage(call(list), own("call-2"), "after:applied"))],
      ["one behind the last", frozen(addStage(list, own("signed"), "after:negotiating"))], ["another won one", frozen(addStage(list, own("started"), "won"))],
      ["no won one", frozen(list.filter((s) => s.group !== "won"))], ["ranks that are texts", frozen(list.map((s) => ({ ...s, stageRank: `${s.stageRank}` })))],
      ["one that the published version added", old(list, "old", 10)], ["two of those", old(old(list, "old", 10), "old-2", 11)],
      ["one at the end of the list with a typed rank", old(list, "old", 2.5)], ["one of rank 10 pushed up below Preparing", pushed(old(list, "old", 10), "old", "preparing")],
      ["Applied typed behind all", typed({ applied: 11.5 })], ["a rank below 0", typed({ saved: -1 })], ["Negotiating before Offer, as texts", typed({ negotiating: "8", offer: "9.25" })],
      ["the ranks the other way round", typed(Object.fromEntries(openIds(list).map((id, i) => [id, 9 - i])))],
    ];
    /** Every row of up to six moves, each to another group, after which a stage is in this one again. */
    const waysBack = (home: StatusEntry["group"]) => {
      let rows: StatusEntry["group"][][] = [[]];
      return Array.from({ length: 6 }, () => (rows = rows.flatMap((row) => GROUPS.filter((group) => group !== (row.at(-1) ?? home)).map((group) => [...row, group]))))
        .flat().filter((row) => row.at(-1) === home);
    };
    /** The stages with a rank. One of the usual lost ones gets its first one when it leaves them. */
    const ranked = (from: StatusEntry[]) => from.filter((s) => Number(s.stageRank) !== 0);

    it.each(lists)("is the same as before, by any way there and back, and so is every other one: %s", (_, from) => {
      expect(waysBack("open").length).toBe(42);
      for (const { id, group } of ranked(from)) for (const way of waysBack(group)) expect([id, way, trip(from, id, ...way)]).toEqual([id, way, from]);
    });

    it.each(lists)("says the same about its jobs also after one after the other was away: %s", (_, from) => {
      let stages = from;
      for (const { id, group } of ranked(from)) stages = trip(stages, id, ...waysBack(group).flat());
      expect([stages, seen(stages)]).toEqual([from, seen(from)]);
    });

    it.each(lists)("stands beside its neighbour as before, whichever of the two was won or lost and comes back first: %s", (_, from) => {
      openIds(from).slice(1).forEach((second, i) => {
        const first = openIds(from)[i];
        for (const one of ["won", "lost"] as const) for (const other of ["won", "lost"] as const) for (const [a, b] of [[first, second], [second, first]]) {
          const away = trip(trip(from, first, one), second, other);
          expect([one, other, a, b, trip(trip(away, a, "open"), b, "open")]).toEqual([one, other, a, b, from]);
        }
      });
    });

    it("stands on the other side of a stage that was added in its place, each with a rank of its own", () => {
      const ids = openIds(list);
      for (const group of ["lost", "won"] as const) ids.forEach((id, i) => {
        const away = trip(list, id, group), others = ids.filter((other) => other !== id);
        const added = frozen(addStage(away, own("new"), i === 0 ? "first" : `after:${ids[i - 1]}`)), back = trip(added, id, "open");
        expect([group, id, openIds(added)]).toEqual([group, id, [...others.slice(0, i), "new", ...others.slice(i)]]);
        // With the place "first" the new one goes right before the first open stage, and else right behind the one before.
        expect([group, id, openIds(back)]).toEqual([group, id, i === 0 ? [id, "new", ...others] : [...ids.slice(0, i), "new", ...ids.slice(i)]]);
        expect([group, id, new Set(back.filter((s) => s.group !== "lost").map((s) => s.stageRank)).size]).toEqual([group, id, 11]);
        expect(back.filter((s) => s.id !== "new")).toEqual(list);
      });
    });

    it("stays before a won stage that was added while every other won one was lost or gone", () => {
      const away = trip(trip(list, "accepted", "lost"), "negotiating", "lost");
      for (const [from, rank] of [[away, 11], [frozen(away.filter((s) => s.id !== "accepted")), 10]] as const) {
        const added = frozen(addStage(from, own("signed"), "won"));
        expect([added.at(-1)?.id, added.at(-1)?.stageRank, moved("negotiating", "open", added)]).toEqual(["signed", rank, ["open", 9]]);
      }
    });

    it("as Applied, takes no job along that is at a stage added after Preparing meanwhile", () => {
      const added = frozen(addStage(trip(list, "applied", "lost"), own("asked"), "after:preparing"));
      expect([sent(added), sent(trip(added, "applied", "open"))].map((ids) => ids.includes("asked"))).toEqual([false, false]);
    });

    it("changes no answer about a job while Applied, typed behind all, is won", () => {
      const from = typed({ applied: 11.5 }), there = trip(from, "applied", "won");
      expect([sent(from), sent(there), moved("applied", "won", from), trip(there, "applied", "open")]).toEqual([["applied", "accepted"], ["applied", "accepted"], ["won", 11.5], from]);
    });

    it("stands on its side of Applied also while that one is won or lost", () => {
      for (const group of ["won", "lost"] as const) for (const from of [list, found(call(asked(list)))]) for (const id of openIds(from)) {
        if (id === "applied") continue;
        const there = moveToGroup(from, "applied", group);
        expect([group, id, sent(trip(there, id, "lost", "open"))]).toEqual([group, id, sent(there)]);
        expect([group, id, trip(trip(there, id, "lost", "open"), "applied", "open")]).toEqual([group, id, from]);
      }
    });

    it("goes behind the last open one where it was never among them, also by way of the won ones", () => {
      const from = frozen(addStage(list, own("no-answer"), "lost"));
      for (const id of ["rejected", "no-answer"]) {
        expect([id, moved(id, "open", from), moved(id, "won", from), openIds(trip(from, id, "won", "open")).slice(-2)]).toEqual([id, ["open", 9.5], ["won", 10], ["negotiating", id]]);
      }
      expect(openIds(trip(trip(from, "rejected", "open"), "no-answer", "open")).slice(-3)).toEqual(["negotiating", "rejected", "no-answer"]);
      expect(openIds(trip(trip(from, "ghosted", "open"), "withdrawn", "open")).slice(-3)).toEqual(["negotiating", "ghosted", "withdrawn"]);
      expect(openIds(trip(old(old(list, "old", 10), "old-2", 11), "rejected", "open")).slice(-3)).toEqual(["old", "old-2", "rejected"]);
    });

    describe("from the lost ones, where 0 is no rank, with a typed", () => {
      const away: StatusEntry["group"][][] = [["lost", "open"], ["lost", "won", "open"], ["won", "lost", "open"], ["lost", "open", "lost", "open"]];

      it.each<[string, StatusEntry[], string[]]>([
        ["0", typed({ saved: 0 }), ["saved"]], ["0 as a text", typed({ saved: "0" }), ["saved"]], ["rank that is no number", typed({ saved: "soon" }), ["saved"]],
        ["0 for Applied", typed({ applied: 0 }), ["applied"]], ["rank below 0", typed({ saved: -2, preparing: -1.5 }), ["saved", "preparing"]],
        ["0 between two others", typed({ saved: -0.5, preparing: 0, applied: 0.5 }), ["preparing"]], ["0 behind Applied", typed({ applied: -3, screening: 0 }), ["screening", "applied"]],
        ["0 for two stages, one of them a text", typed({ saved: "0", preparing: 0 }), ["saved", "preparing"]], ["0 for Applied and one behind it", typed({ applied: 0, screening: 0 }), ["applied", "screening"]],
        ["0 at the end of the list, behind the lost ones", old(list, "old", 0), ["old"]], ["0 for two at the end of the list", old(old(list, "old", 0), "old-2", 0), ["old", "old-2"]],
      ])("%s, it stands where it stood, and says the same about its jobs", (_, from, ids) => {
        for (const id of ids) for (const way of away) expect([id, way, seen(trip(from, id, ...way))]).toEqual([id, way, seen(from)]);
        for (const id of ids) expect([id, Number(moved(id, "lost", from)[1])]).not.toEqual([id, 0]);
      });

      it("0, as many jobs as before got that far, also where it stands behind the lost ones in the list, which have no rank", () => {
        const jobs = ["saved", "rejected", "applied"].map((statusId) => buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId }, statusId, NOW));
        const reached = (stages: StatusEntry[], id: string) => stageCounts(jobs, openStages(set(stages)), set(stages)).find((s) => s.id === id)?.got;
        for (const [id, from] of [["saved", typed({ saved: 0 })], ["old", old(list, "old", 0)], ["old", old(old(list, "old", 0), "old-2", 0)]] as const) {
          expect([id, reached(from, id), moved(id, "lost", from)]).toEqual([id, 2, ["lost", -1]]);
          for (const way of away) expect([id, way, reached(trip(from, id, ...way), id)]).toEqual([id, way, 2]);
        }
      });

      /** The first open stages with their ranks, and how many of three jobs reached them that were rejected before they got anywhere. */
      const first = (count: number, stages: StatusEntry[]) => {
        const jobs = ["a", "b", "c"].map((id) => buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "rejected" }, id, NOW));
        const open = openStages(set(stages));
        return stageCounts(jobs, open, set(stages)).slice(0, count).map((s, i) => [s.id, open[i].stageRank, s.got]);
      };
      const spotted = frozen(addStage(trip(frozen([{ ...own("found"), group: "open", stageRank: 0 }, ...list]), "found", "lost"), own("spotted"), "first"));

      it("0, a stage added in its place meanwhile does not get that rank", () => {
        expect(first(3, trip(spotted, "found", "open"))).toEqual([["found", -1, 0], ["spotted", 0.5, 0], ["saved", 1, 0]]);
      });

      it("0, no job that got nowhere counts at a stage below 0 that was added meanwhile, nor at the one that comes back", () => {
        const noticed = frozen(addStage(spotted, own("noticed"), "first"));
        expect(first(3, noticed)).toEqual([["noticed", -0.25, 0], ["spotted", 0.5, 0], ["saved", 1, 0]]);
        expect(first(4, trip(noticed, "found", "open"))).toEqual([["found", -1, 0], ["noticed", -0.25, 0], ["spotted", 0.5, 0], ["saved", 1, 0]]);
      });

      it("0, it stands on its side of a neighbour that is lost too", () => {
        for (const [from, one, other] of [[typed({ saved: -0.5, preparing: 0 }), "saved", "preparing"], [typed({ saved: 0, preparing: 0.5 }), "saved", "preparing"], [old(old(list, "old", 0), "old-2", 0), "old", "old-2"]] as const) for (const [a, b] of [[one, other], [other, one]]) {
          const both = trip(trip(from, a, "lost"), b, "lost");
          for (const [c, d] of [[a, b], [b, a]]) expect([a, c, seen(trip(trip(both, c, "open"), d, "open"))]).toEqual([a, c, seen(from)]);
        }
      });

      it("0, it keeps its order with another one of its group, also behind one of the other group with that rank", () => {
        const won = { ...own("signed"), group: "won", stageRank: 0 };
        const from = frozen([won, ...typed({ saved: 0, preparing: 0 })]);
        for (const id of ["saved", "preparing"]) for (const way of away.filter(([first]) => first === "lost")) expect([id, way, seen(trip(from, id, ...way))]).toEqual([id, way, seen(from)]);
        const closed = frozen([...typed({ saved: 0, accepted: 0 }), won]);
        const order = (stages: StatusEntry[]) => stages.filter((s) => s.group === "won").sort((a, b) => a.stageRank - b.stageRank).map((s) => s.id);
        for (const id of ["accepted", "signed"]) expect([id, order(trip(closed, id, "lost", "won"))]).toEqual([id, ["accepted", "signed"]]);
      });

      it("0 beside Applied with the same, it changes no answer, whichever of the two goes and wherever they stand in the list", () => {
        const from = typed({ saved: 0, applied: 0, screening: 0 });
        expect(sent(from)).toEqual(list.filter((s) => s.group !== "lost").map((s) => s.id));
        for (const id of ["saved", "applied", "screening"]) for (const way of away) expect([id, way, sent(trip(from, id, ...way))]).toEqual([id, way, sent(from)]);
        // Applied is the measure also while it is lost itself.
        const gone = stored(0, old(list, "old", 0));
        expect(sent(gone)).toContain("old");
        for (const way of away) expect([way, sent(trip(gone, "old", ...way))]).toEqual([way, sent(gone)]);
      });
    });

    it("changes no answer about 400 jobs at stages that are in use, whichever stage that is not in use goes where", () => {
      const { below, pick } = numbers(11), all = [...lists.map(([, from]) => from), typed({ applied: 0, preparing: -1 }), typed({ saved: 0, applied: 0, screening: 0 })];
      let yes = 0, no = 0, moves = 0;
      for (let run = 0; run < 400; run++) {
        const from = pick(all), used = [pick(from), ...from.filter(() => below(3) === 0)], free = from.filter((s) => !used.includes(s));
        let job = buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: pick(used).id, maxStageRank: pick([0, 0, below(24) / 2]) }, "app_1", "2026-12-01T15:00:00.000Z");
        for (let day = 2 + below(5), n = below(5); n > 0; n--, day += below(4)) job = applyStatusChange(job, pick(used), `2026-12-${String(day).padStart(2, "0")}T15:00:00.000Z`);
        const answers = (stages: StatusEntry[]) => [appliedOn(job, set(stages)), reachedApplied(job, set(stages)), highestRank(job, stageRules(set(stages)))];
        const before = answers(from);
        const after = free.flatMap(({ id }) => [["open"], ["won"], ["lost"], [pick(GROUPS), pick(GROUPS), pick(GROUPS)]].map((way) => ({ id, way, says: answers(trip(from, id, ...way as StatusEntry["group"][])) })));
        expect([run, after]).toEqual([run, after.map((one) => ({ ...one, says: before }))]);
        moves += after.length;
        if (before[1]) yes++; else no++;
      }
      expect([yes > 80, no > 80, moves > 4000]).toEqual([true, true, true]);
    });
  });
});

describe("the groups of a stage in use", () => {
  const list = frozen(defaultPickLists().statuses);
  const groups = (id: string, from = list) => groupsInUse(from.find((s) => s?.id === id) as StatusEntry, from);
  const changed = (id: string, patch: object) => frozen(list.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  it("are those that leave open neither whether its jobs were applied to nor whether they are lost", () => {
    expect(list.map((s) => `${s.id}: ${groups(s.id)}`)).toEqual([
      "saved: open", "preparing: open", ...["applied", "screening", "oa", "interviewing", "final", "offer", "negotiating", "accepted"].map((id) => `${id}: open,won`),
      "rejected: lost", "withdrawn: lost", "ghosted: lost",
    ]);
  });

  it("go by the rank that Applied has, and by none where it was deleted", () => {
    expect([groups("saved", changed("saved", { group: "won" })), groups("preparing", changed("preparing", { stageRank: "3" })), groups("oa", changed("applied", { stageRank: 6 }))]).toEqual([["won"], ["open", "won"], ["open"]]);
    expect(groups("saved", frozen(list.filter((s) => s.id !== "applied")))).toEqual(["open", "won"]);
    // A group that nobody knows counts as open, so that it can be put right.
    expect([groups("saved", changed("saved", { group: undefined })), groups("oa", changed("oa", { group: "done" })), groups("oa", frozen([null, ...list]))]).toEqual([["open"], ["open", "won"], ["open", "won"]]);
  });
});

describe("the groups of Applied in use", () => {
  const list = frozen(defaultPickLists().statuses);
  const groups = (id: string, patches: Record<string, object>) => {
    const from = frozen(list.map((s) => ({ ...s, ...patches[s.id] })));
    return groupsInUse(from.find((s) => s.id === id) as StatusEntry, from);
  };

  it("hold open when it is lost, since every job is measured by it, whatever rank it has", () => {
    for (const stageRank of [3, 0, 12, "3", undefined]) expect([stageRank, groups("applied", { applied: { group: "lost", stageRank } })]).toEqual([stageRank, ["open", "lost"]]);
  });

  it("do not hold lost when it is not, and no other lost stage gets another group", () => {
    expect(["open", "won", undefined].map((group) => groups("applied", { applied: { group } }))).toEqual(Array(3).fill(["open", "won"]));
    for (const applied of [{}, { group: "lost" }]) for (const id of list.map((s) => s.id).filter((one) => one !== "applied")) expect([id, groups(id, { applied, [id]: { group: "lost" } })]).toEqual([id, ["lost"]]);
  });
});

describe("the groups of a stage that a job is at since it is a won one", () => {
  const list = frozen(defaultPickLists().statuses);
  const groups = (id: string, from: StatusEntry[]) => groupsInUse(from.find((s) => s.id === id) as StatusEntry, from);

  it("are those in which it says the same with the rank that it has", () => {
    const won = (id: string) => (["lost", "won"] as const).reduce((stages, group) => frozen(moveToGroup(stages, id, group)), list);
    // Back among the open ones, Preparing stands before Applied: its jobs would no longer count as applied to.
    expect(["saved", "preparing", "applied", "screening", "negotiating"].map((id) => groups(id, won(id)))).toEqual([["won"], ["won"], ["open", "won"], ["open", "won"], ["open", "won"]]);
  });

  it("are open again for one of rank 10 that the published version added, and open gives it its rank back", () => {
    const from = frozen([...list, { id: "panel", label: "Panel interview", color: "gray", group: "open", stageRank: 10 }]), won = frozen(moveToGroup(from, "panel", "won"));
    expect([groups("panel", from), groups("panel", won), moveToGroup(won, "panel", "open")]).toEqual([["open", "won"], ["open", "won"], from]);
  });
});

describe("the lists after a reset", () => {
  const usual = defaultPickLists(), stagesOf = (lists: PickLists) => lists.statuses.map((s) => [s.id, s.group, s.stageRank]);
  const move = (day: string, from: string, to: string) => ({ at: `2026-12-${day}T15:00:00.000Z`, type: "status" as const, from, to });
  const job = (id: string, statusId: string, extra: Partial<Application> = {}) => buildApplication({ companyId: "co_1", title: id, countryId: "CA", channelId: "linkedin", statusId, ...extra }, id, "2026-12-01T15:00:00.000Z");
  const tracker = (...apps: Application[]) => ({ ...emptyState(), applications: Object.fromEntries(apps.map((a) => [a.id, a])) });
  /** The lists with these stages, reset with these jobs. */
  const reset = (statuses: unknown[], ...apps: Application[]) => resetPickLists(Object.freeze({ ...usual, statuses: frozen(statuses) }), tracker(...apps));
  const found = { id: "found", label: "Found", color: "amber", group: "open", stageRank: 0.5, archived: true }, call = { id: "phone-call", label: "Phone call", group: "open", stageRank: 3.5 };

  it("are the usual ones where no record uses another entry", () => {
    const own = { ...usual, channels: [{ id: "fair", label: "Fair" }], statuses: [call, found, { ...usual.statuses[0], label: "Mine", stageRank: 7 }] as StatusEntry[] };
    expect([resetPickLists(own, tracker(job("a", "applied"))), resetPickLists(usual, tracker())]).toEqual([usual, usual]);
  });

  it("keep each entry of one's own that a record uses, as it is", () => {
    const own = { ...usual, channels: [{ id: "fair", label: "Fair", archived: true }, { id: "club", label: "Club" }, { ...usual.channels[1], label: "Mine" }], levels: [{ id: "guild", label: "Guild" }] };
    const lists = resetPickLists(own, tracker(job("a", "applied", { channelId: "fair", levelId: "guild" }), job("b", "applied", { channelId: "gone" })));
    expect(lists).toEqual({ ...usual, channels: [...usual.channels, own.channels[0]], levels: [...usual.levels, own.levels[0]] });
  });

  it("keep of what the stages say about the jobs that get further only that of one's own in use", () => {
    const lists = reset([...usual.statuses.map((s) => ({ ...s, through: "some" })), { ...call, through: "every" }], job("a", "phone-call"), job("b", "screening"));
    expect(lists.statuses.flatMap((s) => (s.through ? [[s.id, s.through]] : []))).toEqual([["phone-call", "every"]]);
  });

  it("keep the stages that a job or only its activity names, so that every job stays on the board with its day of applying", () => {
    const jobs = [job("a", "found"), job("b", "phone-call", { activity: [move("10", "saved", "applied"), move("14", "applied", "phone-call")] }), job("c", "rejected", { activity: [move("12", "saved", "phone-call"), move("20", "phone-call", "rejected")] })];
    const old = [found, ...usual.statuses, call], lists = reset(old, ...jobs), after = { ...defaultSettings("America/Toronto", NOW), pickLists: lists };
    expect(stagesOf(lists).slice(0, 6)).toEqual([["found", "open", 0.5], ["saved", "open", 1], ["preparing", "open", 2], ["applied", "open", 3], ["phone-call", "open", 3.5], ["screening", "open", 4]]);
    expect(lists.statuses.filter((s) => ["found", "phone-call"].includes(s.id))).toEqual([found, call]);
    expect(kanbanColumns(jobs, after, true).flatMap((c) => c.apps.map((a) => [a.id, c.status.id]))).toEqual([["a", "found"], ["b", "phone-call"], ["c", "rejected"]]);
    expect(jobs.map((a) => appliedOn(a, after))).toEqual([null, { day: "2026-12-10", about: false }, { day: "2026-12-12", about: true }]);
  });

  it.each<[string, unknown[], string[], unknown[]]>([
    ["with other numbers in the same order", [{ ...found, stageRank: 10 }, ...usual.statuses.map((s) => ({ ...s, stageRank: s.stageRank * 20 })), { ...call, stageRank: 65 }], ["found", "phone-call"], [["found", 0.5], ["phone-call", 3.5]]],
    ["with two between the same stages", [...usual.statuses.map((s) => ({ ...s, stageRank: s.stageRank * 20 })), { ...call, stageRank: 65 }, { ...found, stageRank: 70 }], ["found", "phone-call"], [["phone-call", 3.5], ["found", 3.75]]],
    ["from which Applied was deleted", [...usual.statuses.filter((s) => s.id !== "applied"), found, call], ["found", "phone-call"], [["found", 0.5], ["phone-call", 3.5]]],
    ["with a stage before Applied that follows one which is after it by default", [...usual.statuses.map((s) => (s.id === "screening" ? { ...s, stageRank: 2.5 } : s)), { ...call, stageRank: 2.7 }], ["phone-call"], [["phone-call", 2.7]]],
    ["with one after Applied before which only stages stand that are before it by default", [...usual.statuses.map((s) => (s.id === "preparing" ? { ...s, stageRank: 3.2 } : s)), { ...call, stageRank: 3.4 }], ["phone-call"], [["phone-call", 3.4]]],
    ["with the rank of Applied", [{ ...call, stageRank: 3 }, ...usual.statuses], ["phone-call"], [["phone-call", 3.5]]],
    ["with a won one", [...usual.statuses, { ...call, group: "won", stageRank: 1 }, { ...found, group: "won", stageRank: 12 }], ["phone-call", "found"], [["phone-call", 3.5], ["found", 12]]],
    ["whose ranks are texts, or none", [{ ...found, stageRank: "0.5" }, ...usual.statuses.map((s) => ({ ...s, stageRank: String(s.stageRank) })), { ...call, stageRank: "soon" }], ["found", "phone-call"], [["phone-call", 0], ["found", 0.5]]],
  ])("give a stage in use its place among the usual ones: a list %s", (_, old, used, expected) => {
    const lists = reset(old, ...used.map((id) => job(id, id)));
    const own = lists.statuses.filter((s) => used.includes(s.id));
    expect(own.map((s) => [s.id, Number(s.stageRank) || 0])).toEqual(expected);
    expect(lists.statuses.filter((s) => !used.includes(s.id))).toEqual(usual.statuses);
  });

  it("leave a stage in use on its side: lost, applied to, or not yet", () => {
    const old = [...usual.statuses.map((s) => ({ ...s, ...({ saved: { group: "won" }, preparing: { group: "lost" }, ghosted: { group: "open", stageRank: 9.5 }, screening: { stageRank: 1.5 }, offer: { group: "won", label: "Mine" } } as Record<string, object>)[s.id] })), { id: "no-answer", label: "No answer", group: "lost", stageRank: 10 }];
    const ids = ["saved", "preparing", "ghosted", "screening", "offer", "no-answer"];
    const inUse = reset(old, ...ids.map((id) => job(id, id)));
    expect(stagesOf(inUse).filter(([id]) => ids.includes(id as string))).toEqual([["preparing", "lost", 2], ["screening", "open", 1.5], ["saved", "won", 4], ["offer", "open", 8], ["ghosted", "open", 9.5], ["no-answer", "lost", 10]]);
    expect(reset(old)).toEqual(usual);
    // A number stored for a job at a lost stage with a rank still says nothing about it.
    expect(highestRank(job("a", "no-answer", { maxStageRank: 10, activity: [move("10", "applied", "no-answer")] }), stageRules({ ...defaultSettings("America/Toronto", NOW), pickLists: inUse }))).toBe(3);
  });

  it("keep the rank of a default lost stage in use, by which the number stored for a job without moves says nothing", () => {
    const old = usual.statuses.map((s) => (s.id === "rejected" ? { ...s, stageRank: 5 } : s)), one = job("a", "rejected", { maxStageRank: 5 });
    const under = (statuses: StatusEntry[]) => appliedOn(one, { ...defaultSettings("America/Toronto", NOW), pickLists: { ...usual, statuses } });
    // With the usual rank of Rejected, that 5 would be the rank of a stage after Applied.
    expect([under(old), under(reset(old, one).statuses), under(usual.statuses)]).toEqual([null, null, { day: "2026-12-01", about: true }]);
  });

  describe("open a lost Applied", () => {
    const lost = (stageRank: unknown = 3) => usual.statuses.map((s) => (s.id === "applied" ? { ...s, group: "lost", stageRank, archived: true } : s));
    it.each<[string, Application, unknown]>([
      ["at Saved with an applied date", job("a", "saved", { appliedAt: "2026-12-20" }), { day: "2026-12-20", about: false }],
      ["at Applied", job("a", "applied"), { day: "2026-12-01", about: true }],
      ["at Screening whose activity names Applied", job("a", "screening", { activity: [move("10", "saved", "applied"), move("12", "applied", "screening")] }), { day: "2026-12-10", about: false }],
    ])("for a job %s, which then counts as applied to and stands in the funnel", (_, one, day) => {
      // Without a rank it gets its usual one, and Saved stays before it.
      for (const rank of [3, 0, undefined]) {
        const lists = reset(lost(rank), one), after = { ...defaultSettings("America/Toronto", NOW), pickLists: lists };
        expect(lists).toEqual(usual);
        expect(appliedOn(one, after)).toEqual(day);
        expect(stageCounts([one], openStages(after), after).find((s) => s.id === "applied")?.got).toBe(1);
      }
    });

    it("and no other lost stage that is in use", () => {
      const old = lost().map((s) => (["preparing", "screening"].includes(s.id) ? { ...s, group: "lost" } : s));
      const jobs = [job("a", "preparing", { appliedAt: "2026-12-20" }), job("b", "screening"), job("c", "applied")];
      expect(stagesOf(reset(old, ...jobs)).slice(0, 5)).toEqual([["saved", "open", 1], ["preparing", "lost", 2], ["applied", "open", 3], ["screening", "lost", 4], ["oa", "open", 5]]);
    });
  });

  it("open a lost Applied, and leave the others on the side of it where they stood", () => {
    const old = [...usual.statuses.map((s) => (s.id === "applied" ? { ...s, group: "lost" } : s)), call];
    expect(stagesOf(reset(old, job("a", "applied"), job("b", "phone-call"))).slice(1, 5)).toEqual([["preparing", "open", 2], ["applied", "open", 3], ["phone-call", "open", 3.5], ["screening", "open", 4]]);
    // Its rank is the usual one again, as those of the others are, and a stage before it stays before it.
    const asked = { id: "asked", label: "Referral asked", group: "open", stageRank: 50 };
    const other = [...usual.statuses.map((s) => ({ ...s, group: s.id === "applied" ? "lost" : s.group, stageRank: s.stageRank * 20 })), asked];
    const jobs = [job("a", "applied"), job("b", "asked"), job("c", "rejected", { activity: [move("10", "saved", "screening"), move("12", "screening", "rejected")] })];
    const lists = reset(other, ...jobs), on = (statuses: unknown) => jobs.map((one) => appliedOn(one, { ...defaultSettings("America/Toronto", NOW), pickLists: { ...usual, statuses: statuses as StatusEntry[] } }));
    expect(stagesOf(lists).slice(1, 5)).toEqual([["preparing", "open", 2], ["asked", "open", 2.5], ["applied", "open", 3], ["screening", "open", 4]]);
    // Only the job at Applied itself gets another answer.
    const sent = { day: "2026-12-10", about: true };
    expect([on(other), on(lists.statuses)]).toEqual([[null, null, sent], [{ day: "2026-12-01", about: true }, null, sent]]);
  });

  it("cope with lists that are missing, a text or hold something else", () => {
    const at = tracker(job("a", "phone-call", { channelId: "fair" }));
    for (const broken of [undefined, "none", null]) expect(resetPickLists({ statuses: broken, channels: broken } as never, at)).toEqual(usual);
    const odd = resetPickLists({ ...usual, statuses: [null, 5, { id: "phone-call" }] as never, channels: [null, { id: "fair" }] as never }, at);
    expect(odd.statuses.filter((s) => s.id === "phone-call")).toEqual([{ id: "phone-call", stageRank: 0 }]);
    expect(odd.channels.at(-1)).toEqual({ id: "fair" });
  });

  it("change no answer about the day of applying, whatever stages a person made and used, once a lost Applied is open again", () => {
    const { below, pick } = numbers(5);
    const settings = defaultSettings("America/Toronto", NOW);
    let sent = 0, own = 0;
    for (let run = 0; run < 400; run++) {
      let stages = usual.statuses;
      for (let n = below(6); n > 0; n--) {
        const change = below(3), id = pick(stages).id;
        if (change === 0) stages = addStage(stages, { id: `own-${n}`, label: `Own ${n}`, color: "gray" }, pick(stagePlaces(stages)).value);
        else if (change === 1) stages = moveToGroup(stages, id, pick(["open", "won", "lost"]));
        else stages = updateEntry(stages, id, { stageRank: below(24) / 2 });
      }
      if (below(3) === 0) stages = stages.filter((s) => s.id === "applied" || below(6) > 0);
      if (below(4) === 0) stages = moveToGroup(stages, "applied", "lost");
      let one = job("a", pick(stages.filter((s) => s.group !== "lost" || s.id === "applied")).id);
      for (let day = 2 + below(5), n = below(5); n > 0; n--, day += below(4)) one = applyStatusChange(one, pick(stages), `2026-12-${String(day).padStart(2, "0")}T15:00:00.000Z`);
      const back = stages.some((s) => s.id === "applied" && s.group === "lost") ? moveToGroup(stages, "applied", "open") : stages;
      const before = appliedOn(one, { ...settings, pickLists: { ...usual, statuses: back } });
      const lists = resetPickLists({ ...usual, statuses: stages }, tracker(one));
      expect([run, stages.map((s) => [s.id, s.group, s.stageRank]), appliedOn(one, { ...settings, pickLists: lists })]).toEqual([run, stages.map((s) => [s.id, s.group, s.stageRank]), before]);
      if (before) sent++;
      if (lists.statuses.length > usual.statuses.length) own++;
    }
    expect([sent > 100, own > 50]).toEqual([true, true]);
  });
});

describe("referencedPickIds", () => {
  it("collects ids used by records for statuses, channels and countries", () => {
    const state = emptyState();
    state.applications.app_1 = buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied" }, "app_1", NOW);
    state.companies.co_1 = buildCompany({ name: "x", sponsorship: { KR: { policy: "yes" } } }, "co_1", NOW);
    expect([...referencedPickIds(state, "statuses")]).toEqual(["applied"]);
    expect([...referencedPickIds(state, "channels")]).toEqual(["linkedin"]);
    expect([...referencedPickIds(state, "countries")].sort()).toEqual(["CA", "KR"]);
    expect(referencedPickIds(state, "roundTypes").size).toBe(0);
  });

  it("counts a stage that only a change of stage in the activity names, whatever else the activity holds", () => {
    const used = (activity: unknown) => {
      const app = buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "applied", activity: activity as never }, "app_1", NOW);
      return [...referencedPickIds({ ...emptyState(), applications: { app_1: app } }, "statuses")].sort();
    };
    expect(used([{ at: NOW, type: "status", from: "saved", to: "phoned" }, { at: NOW, type: "status", from: "screening", to: "applied" }])).toEqual(["applied", "phoned", "saved", "screening"]);
    expect([used([{ at: NOW, type: "status", from: "phoned" }]), used([{ type: "status", to: "phoned" }])]).toEqual(Array(2).fill(["applied", "phoned"]));
    expect(used([{ at: NOW, type: "note", from: "saved", to: "phoned", text: "screening" }])).toEqual(["applied"]);
    expect([undefined, null, "phoned", [null, "phoned", { type: "status", from: null, to: 5 }]].map(used)).toEqual(Array(4).fill(["applied"]));
  });

  it("counts Applied for a job with an applied date that can be read, also when nothing names that stage", () => {
    const used = (appliedAt: unknown, extra: object = {}) => {
      const app = Object.freeze(buildApplication({ companyId: "co_1", title: "x", countryId: "CA", channelId: "linkedin", statusId: "saved", appliedAt, ...extra } as never, "app_1", NOW));
      return [...referencedPickIds({ ...emptyState(), applications: { app_1: app } }, "statuses")].sort();
    };
    expect(["2026-12-20", "20261220", "2026-12-20T14:00:00.000Z"].map((date) => used(date))).toEqual(Array(3).fill(["applied", "saved"]));
    expect(["12/20/2026", "", "2026-12", 20261220, null, undefined, { at: "2026-12-20" }].map((date) => used(date))).toEqual(Array(7).fill(["saved"]));
    // That somebody applied on a day nobody knows is no date.
    expect(used(undefined, { appliedDayUnknown: true })).toEqual(["saved"]);
    expect(used("2026-12-20", { statusId: "rejected" })).toEqual(["applied", "rejected"]);
  });

  it("counts countries the profile points at as referenced", () => {
    const profile = { ...defaultProfile("2026-09-14T00:00:00.000Z"), addresses: [{ countryId: "KR", lines: "Seoul" }], salaryExpectations: { US: { currency: "USD" } }, workAuth: { CA: { status: "PR", needsSponsorship: false, formSentence: "" } } };
    const ids = referencedPickIds({ applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {}, profile }, "countries");
    expect([...ids].sort()).toEqual(["CA", "KR", "US"]);
  });

  it.each([[undefined], [null], ["KR"], [["KR"]]])("reads a company and a profile that hold %j in place of their countries", (odd) => {
    const company = { ...buildCompany({ name: "Fernway" }, "co_1", NOW), sponsorship: odd as never }, sound = buildCompany({ name: "Oakline", sponsorship: { US: { policy: "yes" } } }, "co_2", NOW);
    const profile = { ...defaultProfile(NOW), addresses: odd as never, salaryExpectations: odd as never, workAuth: odd as never };
    const records = { ...emptyState(), companies: { co_1: company, co_2: sound }, profile };
    expect([...referencedPickIds(records, "countries")]).toEqual(["US"]);
    const lists = defaultPickLists(), kept = { id: "TW", label: "Taiwan" };
    expect(resetPickLists({ ...lists, countries: [kept] }, records)).toEqual(lists);
    expect(resetPickLists({ ...lists, countries: [kept] }, { ...records, profile: { ...profile, addresses: [{ countryId: "TW", lines: "Taipei" }] } }).countries.at(-1)).toEqual(kept);
  });
});
