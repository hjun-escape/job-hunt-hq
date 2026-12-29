import { afterEach, describe, it, expect, vi } from "vitest";
import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DateField, NumberField, TextField } from "../../src/ui/fields";
import { ToastProvider } from "../../src/ui/Toast";
import { NothingSaved, useSaver } from "../../src/ui/useSaver";
import { createUnsent, DraftPlace, UnsentContext, useUnsentHere } from "../../src/ui/useUnsent";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";
import { RepoError } from "../../src/store/repository";

const AWAY = "Storage is temporarily unavailable. Try again.", GONE = "This is no longer in the storage, or you may no longer see it, so the change was not saved.";
const away = () => new Error(AWAY), gone = () => new RepoError("not_found", GONE);

let records = 0;
/** A record with a field and a box for a new note, as a drawer shows them. Its saves end when the test says so. */
function record({ strict = false, stored = "old" } = {}) {
  const writes: { text: string; end: (fault?: Error) => Promise<void> }[] = [], unsent = createUnsent(), place = `/record_${records++}`;
  const write = (text: string) => new Promise<void>((done, not) => {
    writes.push({ text, end: (fault) => act(async () => { if (fault) not(fault); else done(); }) });
  });
  function Drawer({ place, value }: { place: string | null; value: string }) {
    const { run } = useSaver(); // the page has the saver, and stays
    return <DraftPlace value={place}>{place === null ? null : <Fields value={value} run={run} />}</DraftPlace>;
  }
  function Fields({ value, run }: { value: string; run: ReturnType<typeof useSaver>["run"] }) {
    const [note, setNote, send] = useUnsentHere("note", "");
    const [source, setSource, sendSource] = useUnsentHere("source", { label: "", url: "" });
    return (
      <>
        <TextField label="Team" value={value} onCommit={(text) => run(() => write(text))} />
        <NumberField label="Days" value={7} onCommit={(n) => run(() => write(String(n)))} />
        <DateField label="Start" value="" onCommit={(day) => run(() => write(day))} />
        <ZonedTimeField label="Call" value={undefined} homeTz="America/Toronto" onCommit={(time) => run(() => write(time?.at ?? ""))} />
        <input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => send((text) => run(() => write(text)))} />
        <input aria-label="Source" value={source.url} onChange={(e) => setSource({ label: "Careers", url: e.target.value })} onBlur={() => sendSource(({ url }) => run(() => write(url)))} />
      </>
    );
  }
  const at = (place: string | null, value = stored) => {
    const page = <ToastProvider><UnsentContext value={unsent}><Drawer place={place} value={value} /></UnsentContext></ToastProvider>;
    return strict ? <StrictMode>{page}</StrictMode> : page;
  };
  const { rerender } = render(at(place));
  const box = (label = "Team") => screen.getByLabelText<HTMLInputElement>(label);
  return {
    writes, unsent, box, place,
    type: (text: string, label?: string) => { fireEvent.change(box(label), { target: { value: text } }); },
    blur: (label?: string) => { fireEvent.blur(box(label)); },
    leave: () => rerender(at(null)),
    back: () => rerender(at(place)),
    shows: (value: string) => rerender(at(place, value)),
  };
}
/** What each message says, and whether it has a button to copy the text. */
const said = () => [...document.querySelectorAll(".toast")].map((toast) => [toast.querySelector("p")?.textContent, toast.textContent?.includes("Copy")]);

afterEach(() => { vi.useRealTimers(); });

describe.each([["", false], [" in strict mode", true]])("a save that fails%s", (_, strict) => {
  it("says what was typed, for them to copy, when its field has left the screen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = record({ strict });
    r.type("ten minutes of typing");
    r.leave(); // this ends the typing
    expect(r.writes.map(({ text }) => text)).toEqual(["ten minutes of typing"]);
    await r.writes[0].end(away());
    const message = [`${AWAY} What you typed in "Team": "ten minutes of typing".`, true];
    expect(said()).toEqual([message]);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(said()).toEqual([message]);
  });

  it("says it of a field that was left before that as well, and of a number", async () => {
    const r = record({ strict });
    r.type("Search");
    r.blur();
    r.type("21", "Days");
    r.blur("Days");
    r.leave();
    for (const { end } of r.writes) await end(away());
    expect(said()).toEqual([[`${AWAY} What you typed in "Team": "Search".`, true], [`${AWAY} What you typed in "Days": "21".`, true]]);
  });

  it.each([
    ["when its page is left", away, (why: string, what: string) => `${why} What you typed in ${what}.`],
    ["when somebody else has changed the same", () => new RepoError("changed_elsewhere", "Changed."), (_: string, what: string) => `${what.replace(": ", " changed elsewhere while you were typing. Not saved: ")}.`],
  ])("says a date as the text that it is, and not as the parts that its field holds, %s", async (_, fault, message) => {
    const r = record({ strict });
    r.type("2026-10-02", "Start");
    r.type("2026-10-02T14:30", "Call date and time");
    r.leave();
    expect(r.writes.map(({ text }) => text)).toEqual(["2026-10-02", "2026-10-02T18:30:00.000Z"]);
    for (const { end } of r.writes) await end(fault());
    expect(said()).toEqual([[message(AWAY, '"Start": "2026-10-02"'), true], [message(AWAY, '"Call": "2026-10-02 14:30"'), true]]);
  });

  it("says only why when the text is still in its box, also when that was away in the meantime", async () => {
    const r = record({ strict });
    for (const inBetween of [() => {}, () => { r.leave(); r.back(); }]) {
      r.type("Search");
      r.blur();
      inBetween();
      await r.writes[r.writes.length - 1].end(away());
      expect([r.box().value, said().slice(-1)]).toEqual(["Search", [[AWAY, false]]]);
    }
  });

  it("says it once, with the last text, when a newer one of the same field was on its way too", async () => {
    const r = record({ strict });
    r.type("Search");
    r.blur();
    r.type("Search and ads");
    r.leave();
    await r.writes[0].end(away());
    expect(said()).toEqual([[AWAY, false]]);
    await r.writes[1].end(away());
    expect(said()).toEqual([[AWAY, false], [`${AWAY} What you typed in "Team": "Search and ads".`, true]]);
  });

  it("does not say it of a text that a field sent again after it came back", async () => {
    const r = record({ strict });
    r.type("Search");
    r.leave();
    r.back();
    r.type("Search and ads");
    r.leave();
    await r.writes[0].end(away());
    await r.writes[1].end();
    expect(said()).toEqual([[AWAY, false]]);
  });

  it("is not needed for late news of what stood in a box before its own save, also when that was away in the meantime", async () => {
    const r = record({ strict });
    r.type("one");
    r.leave(); // this ends the typing
    await r.writes[0].end();
    r.shows("one");
    r.type("two");
    r.shows("old");
    r.blur();
    expect([r.writes.map(({ text }) => text), said()]).toEqual([["one", "two"], []]);
    await r.writes[1].end();
    r.leave();
    r.shows("from Claude");
    r.type("three");
    r.shows("two"); // since they have seen another change, somebody has put it back
    r.blur();
    expect([r.writes.length, said()]).toEqual([2, [['"Team" changed elsewhere while you were typing. Not saved: "three".', true]]]);
  });

  it("says only why when the box was emptied, and nothing at all when the page says it itself", async () => {
    const r = record({ strict });
    r.type("");
    r.leave();
    await r.writes[0].end(away());
    expect(said()).toEqual([[AWAY, false]]);
    r.back();
    r.type("Search");
    r.leave();
    await r.writes[1].end(new NothingSaved());
    expect(said()).toEqual([[AWAY, false]]);
  });

  it("does not say the text twice", async () => {
    const r = record({ strict }), own = '"Search" was not saved: its entry has been removed from the list.';
    r.type("Search");
    r.leave();
    await r.writes[0].end(new NothingSaved(own));
    expect(said()).toEqual([[own, true]]);
  });

  it("says only why when the record was deleted here on purpose in the meantime", async () => {
    const r = record({ strict });
    r.type("Search");
    r.leave();
    await act(async () => { r.unsent.erase([r.place], Promise.resolve(1)); });
    await r.writes[0].end(away());
    expect(said()).toEqual([[AWAY, false]]);
  });

  it("says what was typed when the record is gone, also while its field is still there, which shows what is stored then", async () => {
    const r = record({ strict });
    r.type("Search");
    r.blur();
    await r.writes[0].end(gone());
    const message = [`${GONE} What you typed in "Team": "Search".`, true];
    expect([r.box().value, said(), screen.queryByText("Not saved yet.")]).toEqual(["old", [message], null]);
    r.leave();
    expect([said(), r.writes.length]).toEqual([[message], 1]);
  });

  it("says only why when the record is gone and something newer is in the box, which then has its own message", async () => {
    const r = record({ strict });
    r.type("Search");
    r.blur();
    r.type("Search and ads");
    await r.writes[0].end(gone());
    expect([r.box().value, said()]).toEqual(["Search and ads", [[GONE, false]]]);
    r.leave();
    await r.writes[1].end(gone());
    expect(said()).toEqual([[GONE, false], [`${GONE} What you typed in "Team": "Search and ads".`, true]]);
  });

  it("says what was typed in a box for something new that has left the screen, and has it in the box again when that is back", async () => {
    const r = record({ strict });
    r.type("Called back", "Note");
    r.blur("Note");
    r.leave();
    await r.writes[0].end(away());
    expect(said()).toEqual([[`${AWAY} What you typed: "Called back".`, true]]);
    r.back();
    expect(r.box("Note").value).toBe("Called back");
    // The box that is there when it fails need not be the one it was sent from.
    r.blur("Note");
    r.leave();
    r.back();
    await r.writes[1].end(away());
    expect([r.box("Note").value, said().slice(1)]).toEqual(["Called back", [[AWAY, false]]]);
  });

  it("says what was typed in a box for something new when the record is gone, and else leaves it to the box", async () => {
    const r = record({ strict });
    r.type("Called back", "Note");
    r.blur("Note");
    await r.writes[0].end(away());
    expect([r.box("Note").value, said()]).toEqual(["Called back", [[AWAY, false]]]);
    r.blur("Note");
    await r.writes[1].end(gone());
    r.type("https://fernway.example/jobs", "Source");
    r.blur("Source");
    await r.writes[2].end(gone());
    expect(said().slice(1)).toEqual([[`${GONE} What you typed: "Called back".`, true], [`${GONE} What you typed: "Careers https://fernway.example/jobs".`, true]]);
  });

  it("says nothing of a text for a save that something else asked for", async () => {
    const r = record({ strict });
    r.type("Search");
    r.leave();
    let run: ReturnType<typeof useSaver>["run"] = async () => true;
    function Other() { run = useSaver().run; return null; }
    render(<ToastProvider><Other /></ToastProvider>);
    await act(async () => { await run(async () => { throw gone(); }); });
    expect(said()).toEqual([[GONE, false]]);
  });
});
