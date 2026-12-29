import { afterEach, describe, it, expect, vi } from "vitest";
import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { RepoError } from "../../src/store/repository";
import { ToastProvider } from "../../src/ui/Toast";
import { naming, namingChoice, useChoices, useChosen } from "../../src/ui/useChosen";
import type { CommitOutcome } from "../../src/ui/useDraft";
import { NothingSaved, useSaver } from "../../src/ui/useSaver";

/** A save whose end the test decides: it landed, it was refused with a message, or it broke. */
type End = "lands" | "is refused" | "breaks";
const ENDS: End[] = ["lands", "is refused", "breaks"];
function save() {
  let done!: (ok: boolean) => void, fail!: (why: Error) => void;
  const outcome = new Promise<boolean>((yes, no) => { done = yes; fail = no; });
  return { outcome, end: (how: End) => act(async () => { if (how === "breaks") fail(new Error("Storage is full.")); else done(how === "lands"); }) };
}

/** A control on a page that shows `stored`. */
function control(stored: string, strict = false) {
  const { result, rerender, unmount } = renderHook(({ value }) => useChosen(value), { initialProps: { value: stored }, wrapper: strict ? StrictMode : undefined });
  return {
    shown: () => result.current.shown,
    choose: (next: string, outcome: CommitOutcome) => act(() => result.current.choose(next, outcome)),
    store: (value: string) => rerender({ value }),
    unmount,
  };
}

afterEach(() => { vi.restoreAllMocks(); });

describe.each([["", false], [" in strict mode", true]])("useChosen%s", (_, strict) => {
  it("shows a choice at once, and still when its save has landed", async () => {
    const box = control("saved", strict), saving = save();
    expect(box.shown()).toBe("saved");
    box.choose("applied", saving.outcome);
    expect(box.shown()).toBe("applied");
    box.store("applied");
    expect(box.shown()).toBe("applied");
    await saving.end("lands");
    expect(box.shown()).toBe("applied");
  });

  it.each<End>(["is refused", "breaks"])("shows what is stored when the save %s", async (how) => {
    const box = control("saved", strict), saving = save();
    box.choose("applied", saving.outcome);
    await saving.end(how);
    expect(box.shown()).toBe("saved");
  });

  it("shows what the storage made of the choice once the save has ended", async () => {
    const box = control("saved", strict), saving = save();
    box.choose("applied", saving.outcome);
    box.store("screening");
    expect(box.shown()).toBe("applied");
    await saving.end("lands");
    expect(box.shown()).toBe("screening");
  });

  it.each(ENDS.flatMap((first) => ENDS.map((second) => [first, second] as const)))("shows the second of two quick choices until its own save has ended, when the first one %s before that and the second one %s", async (first, second) => {
    const box = control("saved", strict), one = save(), two = save();
    box.choose("applied", one.outcome);
    box.choose("screening", two.outcome);
    if (first === "lands") box.store("applied");
    await one.end(first);
    expect(box.shown()).toBe("screening");
    if (second === "lands") box.store("screening");
    await two.end(second);
    expect(box.shown()).toBe(second === "lands" ? "screening" : first === "lands" ? "applied" : "saved");
  });

  it.each(ENDS)("shows what is stored once the second save has ended, also when the first one %s later", async (first) => {
    const box = control("saved", strict), one = save(), two = save();
    box.choose("applied", one.outcome);
    box.choose("screening", two.outcome);
    box.store("screening");
    await two.end("lands");
    expect(box.shown()).toBe("screening");
    box.store("offer");
    expect(box.shown()).toBe("offer");
    await one.end(first);
    expect(box.shown()).toBe("offer");
  });

  it("tells two saves of the same choice apart", async () => {
    const box = control("saved", strict), one = save(), two = save();
    box.choose("applied", one.outcome);
    box.choose("applied", two.outcome);
    await one.end("is refused");
    expect(box.shown()).toBe("applied");
    await two.end("is refused");
    expect(box.shown()).toBe("saved");
  });

  it("shows news from elsewhere when nothing is on its way", async () => {
    const box = control("saved", strict), saving = save();
    box.store("applied");
    expect(box.shown()).toBe("applied");
    box.choose("screening", saving.outcome);
    await saving.end("is refused");
    box.store("offer");
    expect(box.shown()).toBe("offer");
  });

  it.each<[string, CommitOutcome]>([["nothing", undefined], ["true", true], ["false", false]])("shows what is stored next when the save gives back %s and no promise", (_what, outcome) => {
    const box = control("saved", strict);
    box.choose("applied", outcome);
    expect(box.shown()).toBe("saved");
    box.store("applied");
    expect(box.shown()).toBe("applied");
  });

  it("lets go of an earlier choice when the next one has no promise", async () => {
    const box = control("saved", strict), saving = save();
    box.choose("applied", saving.outcome);
    box.choose("screening", undefined);
    expect(box.shown()).toBe("saved");
    await saving.end("lands");
    expect(box.shown()).toBe("saved");
  });

  it.each(ENDS)("leaves no warning when the page is left before the save %s", async (how) => {
    const warned = [vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
    const box = control("saved", strict), saving = save();
    box.choose("applied", saving.outcome);
    box.unmount();
    await saving.end(how);
    expect(warned.flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it("can hold a choice that is nothing, no or a function", () => {
    const pick = () => "a", { result } = renderHook(() => useChosen<unknown>("stored"), { wrapper: strict ? StrictMode : undefined });
    for (const next of [undefined, null, false, "", 0, pick]) {
      act(() => result.current.choose(next, save().outcome));
      expect(result.current.shown).toBe(next);
    }
  });
});

describe("useChoices", () => {
  it("keeps the choices for several things apart, whichever save ends first", async () => {
    const { result } = renderHook(() => useChoices<string>());
    const shown = () => ["job 1", "job 2", "__proto__"].map((name) => result.current.shown(name, "saved")), one = save(), two = save();
    act(() => result.current.choose("job 1", "applied", one.outcome));
    act(() => result.current.choose("job 2", "screening", two.outcome));
    expect(shown()).toEqual(["applied", "screening", "saved"]);
    await two.end("is refused");
    expect(shown()).toEqual(["applied", "saved", "saved"]);
    await one.end("lands");
    expect(shown()).toEqual(["saved", "saved", "saved"]);
  });
});

describe("the message about a choice that was not saved", () => {
  const CHANGED = new RepoError("changed_elsewhere", "Changed elsewhere, and nothing was saved.", { reason: "Changed elsewhere." });
  const GONE = new RepoError("not_found", "This was deleted, so the change was not saved.", { reason: "This was deleted." });
  // New ones each time: nothing is said twice of the same one.
  const full = () => new RepoError("quota_exceeded", "Storage is full. Delete some records."), unread = () => new RepoError("not_ready", "It could not be read, so nothing was changed. Try again.", { reason: "It could not be read. Try again." });
  /** A page with two controls whose saves fail as the test says. */
  function page() {
    const { result, unmount } = renderHook(() => ({ choices: useChoices<string>(), ...useSaver() }), { wrapper: ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider> });
    return {
      unmount,
      /** Chooses something in this control, and gives back what ends the save of it. */
      choose(name: string, next = "x") {
        let end!: (why?: unknown) => void;
        const saved = new Promise<void>((done, fail) => { end = (why) => (why === undefined ? done() : fail(why === "nothing" ? undefined : why)); });
        act(() => result.current.choices.choose(name, next, namingChoice(name, () => result.current.run(() => saved))));
        return (why?: unknown) => act(async () => { end(why); });
      },
      said: () => [...document.querySelectorAll(".toast p")].map((message) => message.textContent),
      run: (undone: string, why: unknown, atOnce = false) => act(async () => { await naming(undone, () => result.current.run(() => { if (atOnce) throw why; return Promise.reject(why); })); }),
    };
  }

  it.each<[string, unknown, string]>([
    ["a refusal whose message says that nothing was saved", new RepoError("not_found", "This was deleted, so the change was not saved.", { reason: "This was deleted." }), "Level was not saved. This was deleted."],
    ["one whose message does not", new RepoError("invalid", "Unknown status x."), "Level was not saved. Unknown status x."],
    ["any other error", new Error("Storage is full."), "Level was not saved. Storage is full."], ["something that is no error", "nothing", "Level was not saved."],
    ["one that says by itself what was not saved", new NothingSaved('"Offer" was not deleted: jobs use it.'), '"Offer" was not deleted: jobs use it.'],
  ])("says once that it was not, after %s", async (_, why, message) => {
    const { choose, said } = page();
    await choose("Level")(why);
    expect(said()).toEqual([message]);
  });

  it("can say it in other words, and says nothing where the page itself does", async () => {
    const { run, said } = page();
    await run("Baker was not moved.", new Error("Storage is full."));
    await run("Baker was not moved.", new NothingSaved());
    // Also when the save fails before it has given anything back.
    await run("Miller was not moved.", new Error("Reload the page."), true);
    expect(said()).toEqual(["Baker was not moved. Storage is full.", "Miller was not moved. Reload the page."]);
  });

  it("has the name of the control only for its last choice, whichever save ends first", async () => {
    const { choose, said } = page(), full = new Error("Storage is full."), broken = new Error("Reload the page.");
    const [one, other, two] = [choose("Level"), choose("Country"), choose("Level")];
    await two(broken);
    await one(full);
    await other(full);
    expect(said()).toEqual(["Level was not saved. Reload the page.", "Country was not saved. Storage is full."]);
    // A save that has ended is no earlier choice.
    const three = choose("Level");
    await three(full);
    choose("Level");
    expect(said().at(-1)).toBe("Level was not saved. Storage is full.");
  });

  it("comes once for two choices in the same control that go over one change by somebody else", async () => {
    const { choose, said } = page(), [one, two] = [choose("Level"), choose("Level")];
    await one(CHANGED);
    expect(said()).toEqual([]);
    await two(CHANGED);
    expect(said()).toEqual(["Level was not saved. Changed elsewhere."]);
  });

  const REASONS: [string, unknown][] = [
    ["could not be read", unread()], ["found the storage full", full()], ["was refused because of somebody else", CHANGED], ["found its record gone", GONE],
    ["found nothing left to do", new NothingSaved('"Offer" was not archived: it is gone.')], ["broke", new Error("Reload the page.")], ["failed with something that is no error", "nothing"],
  ];
  // What is said comes with the newer one. Where that is saved, all is well.
  it.each(REASONS)("does not come for a choice that %s, where a newer one has followed", async (_, why) => {
    const { choose, said } = page(), [one, two] = [choose("Level"), choose("Level")];
    await one(why);
    expect(said()).toEqual([]);
    await two();
    expect(said()).toEqual([]);
  });

  it.each<[string, () => unknown, string]>([["the same", full, "Storage is full. Delete some records."], ["another", unread, "It could not be read. Try again."]])("is one with the reason of the last choice where earlier ones could not be read or found the storage full, and it fails for %s", async (_, why, reason) => {
    const { choose, said } = page(), [one, two, three] = [choose("Level"), choose("Level"), choose("Level")];
    await one(unread());
    await two(full());
    await three(why());
    expect(said()).toEqual([`Level was not saved. ${reason}`]);
  });

  it("says only that the record was deleted, where that is why the last choice fails, and nothing of what somebody else had changed in it", async () => {
    const { choose, said } = page(), [one, two] = [choose("Level"), choose("Level")];
    await one(CHANGED);
    await two(GONE);
    expect(said()).toEqual(["Level was not saved. This was deleted."]);
  });

  it("says both reasons, each once, when the last choice fails for another one than a change by somebody else before it", async () => {
    const { choose, said } = page(), [one, other, two, three] = [choose("Level"), choose("Country"), choose("Level"), choose("Level")];
    await one(CHANGED);
    await other(full());
    await two(full());
    await three(full());
    expect(said()).toEqual(["Country was not saved. Storage is full. Delete some records.", "Level was not saved. Changed elsewhere. Storage is full. Delete some records."]);
  });

  it.each<[string, unknown]>([["was saved", undefined], ["failed", new Error("Reload the page.")]])("does not come back to that change once the last choice %s", async (_, why) => {
    const { choose, said } = page(), [one, two] = [choose("Level"), choose("Level")];
    await one(CHANGED);
    await two(why);
    await choose("Level")(new Error("Storage is full."));
    expect(said().at(-1)).toBe("Level was not saved. Storage is full.");
  });

  it("says both also where a choice in between was saved", async () => {
    const { choose, said } = page(), [one, two, three] = [choose("Level"), choose("Level"), choose("Level")];
    await one(CHANGED);
    await two();
    await three(new Error("Storage is full."));
    expect(said()).toEqual(["Level was not saved. Changed elsewhere. Storage is full."]);
  });
});
