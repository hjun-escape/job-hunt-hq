import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { makeZoned } from "../../src/domain/dates";
import { ToastProvider } from "../../src/ui/Toast";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";
import type { ZonedInstant } from "../../src/domain/types";
import { browserBox } from "./browserBox";

describe("ZonedTimeField", () => {
  it("commits a UTC instant with the chosen zone and clears", () => {
    const onCommit = vi.fn();
    const { rerender } = render(<ZonedTimeField label="Scheduled" value={undefined} homeTz="America/Toronto" onCommit={onCommit} />);
    fireEvent.change(screen.getByLabelText("Scheduled timezone"), { target: { value: "Asia/Seoul" } });
    fireEvent.change(screen.getByLabelText("Scheduled date and time"), { target: { value: "2026-10-01T14:00" } });
    expect(onCommit).toHaveBeenLastCalledWith({ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" });
    rerender(<ZonedTimeField label="Scheduled" value={{ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" }} homeTz="America/Toronto" onCommit={onCommit} />);
    expect((screen.getByLabelText("Scheduled date and time") as HTMLInputElement).value).toBe("2026-10-01T14:00");
    expect(screen.getByText(/01:00/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onCommit).toHaveBeenLastCalledWith(undefined);
  });

  it("keeps a newer time and zone when an earlier save lands, and when the last save fails", async () => {
    const sent: { value: ZonedInstant | undefined; finish: (ok: boolean) => void }[] = [];
    const onCommit = (value: ZonedInstant | undefined) => new Promise<boolean>((finish) => { sent.push({ value, finish }); });
    const field = (value: ZonedInstant | undefined) => <ZonedTimeField label="Scheduled" value={value} homeTz="America/Toronto" onCommit={onCommit} />;
    const { rerender } = render(field(undefined));
    const time = screen.getByLabelText("Scheduled date and time") as HTMLInputElement;
    const zone = screen.getByLabelText("Scheduled timezone") as HTMLSelectElement;
    fireEvent.change(time, { target: { value: "2026-10-01T14:00" } });
    fireEvent.change(time, { target: { value: "2026-10-01T15:00" } });
    fireEvent.change(zone, { target: { value: "Asia/Seoul" } });
    await act(async () => { rerender(field(sent[0].value)); sent[0].finish(true); });
    expect([time.value, zone.value]).toEqual(["2026-10-01T15:00", "Asia/Seoul"]);
    await act(async () => { rerender(field(sent[1].value)); sent[1].finish(true); sent[2].finish(false); });
    expect([time.value, zone.value]).toEqual(["2026-10-01T15:00", "Asia/Seoul"]);
    fireEvent.blur(time);
    expect(sent.map((s) => s.value?.tz)).toEqual(["America/Toronto", "America/Toronto", "Asia/Seoul", "Asia/Seoul"]);
  });

  it("shows a time set elsewhere after only a zone was chosen, and again when a clear fails", async () => {
    let finish: (ok: boolean) => void = () => {};
    const onCommit = vi.fn((_value: ZonedInstant | undefined) => new Promise<boolean>((resolve) => { finish = resolve; }));
    const field = (value: ZonedInstant | undefined) => <ZonedTimeField label="Scheduled" value={value} homeTz="America/Toronto" onCommit={onCommit} />;
    const { rerender } = render(field(undefined));
    const shown = () => ["Scheduled date and time", "Scheduled timezone"].map((label) => (screen.getByLabelText(label) as HTMLInputElement).value);
    const pick = (value: string) => fireEvent.change(screen.getByLabelText("Scheduled timezone"), { target: { value } });
    pick("America/Vancouver");
    rerender(field({ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" }));
    expect(shown()).toEqual(["2026-10-01T14:00", "Asia/Seoul"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    pick("America/Vancouver");
    await act(async () => finish(false));
    expect(shown()).toEqual(["2026-10-01T14:00", "Asia/Seoul"]);
    expect(onCommit.mock.calls).toEqual([[undefined]]);
  });

  it("keeps the zone when the time is cleared by hand and typed again", async () => {
    let finish: (ok: boolean) => void = () => {};
    const onCommit = vi.fn((_value: ZonedInstant | undefined) => new Promise<boolean>((resolve) => { finish = resolve; }));
    const field = (value: ZonedInstant | undefined) => <ZonedTimeField label="Scheduled" value={value} homeTz="America/Toronto" onCommit={onCommit} />;
    const { rerender } = render(field({ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" }));
    fireEvent.change(screen.getByLabelText("Scheduled date and time"), { target: { value: "" } });
    await act(async () => { rerender(field(undefined)); finish(true); });
    expect((screen.getByLabelText("Scheduled timezone") as HTMLSelectElement).value).toBe("Asia/Seoul");
    fireEvent.change(screen.getByLabelText("Scheduled date and time"), { target: { value: "2026-10-01T09:00" } });
    expect(onCommit).toHaveBeenLastCalledWith({ at: "2026-10-01T00:00:00.000Z", tz: "Asia/Seoul" });
  });

  it("waits for the whole year before it saves", () => {
    const onCommit = vi.fn();
    render(<ZonedTimeField label="Scheduled" value={{ at: "2025-10-01T05:00:00.000Z", tz: "Asia/Seoul" }} homeTz="America/Toronto" onCommit={onCommit} />);
    const time = screen.getByLabelText("Scheduled date and time") as HTMLInputElement;
    expect(time.max).toBe("9999-12-31T23:59");
    for (const value of ["0202-10-01T14:00", "20261-10-01T14:00"]) {
      fireEvent.change(time, { target: { value } });
      expect(time.value).toBe(value);
    }
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.change(time, { target: { value: "2026-10-01T14:00" } });
    expect(onCommit.mock.calls).toEqual([[{ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" }]]);
  });

  it("follows the home time zone when there is no time, also after the time is removed elsewhere", () => {
    const field = (value: ZonedInstant | undefined, homeTz: string) => <ZonedTimeField label="Scheduled" value={value} homeTz={homeTz} onCommit={() => {}} />;
    const { rerender } = render(field({ at: "2026-10-01T05:00:00.000Z", tz: "Asia/Seoul" }, "America/Toronto"));
    const zone = screen.getByLabelText("Scheduled timezone") as HTMLSelectElement;
    rerender(field(undefined, "America/Toronto"));
    expect(zone.value).toBe("America/Toronto");
    rerender(field(undefined, "America/Vancouver"));
    expect(zone.value).toBe("America/Vancouver");
  });
});

/** An import can leave out the time. A box that asks for one cannot show a day alone. */
describe("ZonedTimeField with a round that is stored as a day alone", () => {
  const TORONTO = "America/Toronto", VANCOUVER = "America/Vancouver";
  const DAY = { at: "2026-12-25", tz: TORONTO }, LINE = "2026-12-25 (Fri), no time given", FINISH = "Not saved yet. Type the full date and year.";
  const zone = () => screen.getByLabelText("Scheduled timezone") as HTMLSelectElement;
  const zoneName = () => zone().selectedOptions[0]?.textContent;
  const pick = (value: string) => fireEvent.change(zone(), { target: { value } });
  const line = () => document.querySelector(".field-hint")?.textContent;
  const note = () => document.querySelector(".field-note")?.textContent;

  function mount(start: unknown, homeTz = TORONTO) {
    const sent: { value: ZonedInstant | undefined; finish: (ok: boolean) => void }[] = [];
    const save = (value: ZonedInstant | undefined) => new Promise<boolean>((finish) => { sent.push({ value, finish }); });
    const page = (value: unknown, there = true) => <ToastProvider>{there ? <ZonedTimeField label="Scheduled" value={value as ZonedInstant} homeTz={homeTz} onCommit={save} /> : null}</ToastProvider>;
    const { rerender, unmount } = render(page(start));
    const box = browserBox(screen.getByLabelText("Scheduled date and time") as HTMLInputElement);
    return {
      ...box, unmount,
      store: (value: unknown) => rerender(page(value)),
      leave: () => act(async () => { rerender(page(start, false)); }),
      land: (n: number) => act(async () => { rerender(page(sent[n].value)); sent[n].finish(true); }),
      fail: (n: number) => act(async () => { sent[n].finish(false); }),
      sent: () => sent.map((s) => s.value),
      shows: () => [box.shown(), zone().value, line(), note()],
    };
  }

  it.each([TORONTO, "Asia/Seoul", "UTC"])("shows an empty box and the day below it, and stores nothing by being opened and left, at home in %s", async (homeTz) => {
    for (const at of ["2026-12-25", "20261225"]) for (const [tz, shown] of [[TORONTO, TORONTO], ["Asia/Seoul", "Asia/Seoul"], ["KST", `KST (read as ${homeTz})`], [undefined, homeTz]]) {
      const f = mount(Object.freeze({ at, tz }), homeTz);
      for (const one of [f.input, zone()]) { fireEvent.focus(one); fireEvent.blur(one); }
      fireEvent.keyDown(f.input, { key: "Enter" });
      f.store({ at, tz });
      await f.blur();
      expect([f.shown(), zoneName(), line(), note()]).toEqual(["", shown, LINE, undefined]);
      await f.leave();
      expect([f.sent(), screen.getByRole("status").textContent]).toEqual([[], ""]);
      f.unmount();
    }
  });

  it("keeps the day, and stays without a time, in another zone that is picked", async () => {
    const f = mount(DAY);
    pick(VANCOUVER);
    expect(f.sent()).toEqual([{ at: "2026-12-25", tz: VANCOUVER }]);
    await f.land(0);
    expect(f.shows()).toEqual(["", VANCOUVER, LINE, undefined]);
    pick("Asia/Seoul");
    pick(TORONTO);
    await f.fail(1);
    await f.fail(2);
    // Not stored, and so still there to be saved.
    expect(f.shows()).toEqual(["", TORONTO, LINE, "Not saved yet."]);
    await f.blur();
    expect(f.sent().slice(1)).toEqual([{ at: "2026-12-25", tz: "Asia/Seoul" }, DAY, DAY]);
    await f.land(3);
    expect(f.shows()).toEqual(["", TORONTO, LINE, undefined]);
  });

  it("stores a whole date with a time as for every other round, which then can be emptied by hand", async () => {
    const f = mount(DAY);
    pick(VANCOUVER);
    f.whole("2026-12-28T10:00");
    expect(f.sent()).toEqual([{ at: "2026-12-25", tz: VANCOUVER }, makeZoned("2026-12-28T10:00", VANCOUVER)]);
    await f.land(0);
    await f.land(1);
    expect(f.shown()).toBe("2026-12-28T10:00");
    expect(line()).toMatch(/^2026-12-28 \(Mon\) \d\d:00 .* there$/);
    f.empty();
    expect(f.sent().slice(2)).toEqual([undefined]);
    await f.land(2);
    expect([f.shown(), line()]).toEqual(["", ""]);
  });

  it("stores nothing of half a date and says so, with the day still there, also once that half is removed by hand", async () => {
    const f = mount(DAY);
    f.half("2027-");
    await f.blur();
    f.store({ ...DAY }); // anything else that makes the page render again
    expect(f.shows()).toEqual(["2027-", TORONTO, LINE, FINISH]);
    f.empty();
    await f.blur();
    expect(f.shows()).toEqual(["", TORONTO, LINE, undefined]);
    f.half("2027-");
    await f.leave();
    expect([f.sent(), screen.getByRole("status").textContent]).toEqual([[], 'What you typed in "Scheduled" was not saved.']);
  });

  it("keeps the day, too, when half a date is removed after a zone was picked, or a whole one after its save failed", async () => {
    const f = mount(DAY);
    f.half("2027-");
    pick(VANCOUVER);
    expect(f.sent()).toEqual([]);
    f.empty();
    await f.blur();
    expect(f.sent()).toEqual([{ at: "2026-12-25", tz: VANCOUVER }]);
    await f.land(0);
    f.whole("2026-12-28T10:00");
    await f.fail(1);
    expect(f.shows()).toEqual(["2026-12-28T10:00", VANCOUVER, LINE, "Not saved yet."]);
    f.empty();
    await f.blur();
    expect([f.sent().length, f.shows()]).toEqual([2, ["", VANCOUVER, LINE, undefined]]);
  });

  it("does not bring the day back once a time is stored in its place, also when that landed while the box was half empty", async () => {
    const f = mount({ at: "2026-12-25" });
    f.whole("2026-12-28T10:00");
    f.half("2026-12-");
    await f.land(0);
    f.empty();
    await f.blur();
    expect(f.sent()).toEqual([makeZoned("2026-12-28T10:00", TORONTO), undefined]);
    await f.land(1);
    expect(f.shows()).toEqual(["", TORONTO, "", undefined]);
    pick(VANCOUVER);
    await f.leave();
    expect([f.sent().length, screen.getByRole("status").textContent]).toEqual([2, ""]);
  });

  it("brings the day back while it is still what is stored", async () => {
    const f = mount({ at: "2026-12-25" });
    f.whole("2026-12-28T10:00");
    await f.fail(0);
    pick(VANCOUVER);
    f.empty();
    expect(f.sent().at(-1)).toEqual({ at: "2026-12-25", tz: VANCOUVER });
  });

  it("says nothing of a change elsewhere when a save reports a failure although what it saved is stored", async () => {
    const f = mount({ at: "2026-12-25" }), TIME = makeZoned("2026-12-28T10:00", TORONTO);
    const says = () => screen.getByRole("status").textContent;
    f.whole("2026-12-28T10:00");
    f.store(TIME);
    await f.fail(0);
    await f.blur(); // sends it once more, as every field does
    expect([f.shown(), f.sent(), says()]).toEqual(["2026-12-28T10:00", [TIME, TIME], ""]);
    await f.land(1);
    f.empty();
    f.store(undefined);
    await f.fail(2);
    await f.blur();
    expect([f.shown(), f.sent().slice(2), says()]).toEqual(["", [undefined, undefined], ""]);
  });

  it("sends a time that has landed no second time when it is typed once more", async () => {
    const f = mount({ at: "2026-12-25" });
    f.whole("2026-12-28T10:00");
    f.half("2026-12-");
    await f.land(0);
    f.whole("2026-12-28T10:00");
    await f.blur();
    expect([f.sent().length, f.shown(), note()]).toEqual([1, "2026-12-28T10:00", undefined]);
  });

  it.each([["is left", () => {}], ["gets another zone", () => pick(VANCOUVER)]])("does not bring the day back over a time that landed meanwhile, when the empty box %s after its save failed", async (_, then) => {
    const f = mount({ at: "2026-12-25" });
    f.whole("2026-12-28T10:00");
    f.empty();
    expect(f.sent()[1]).toEqual({ at: "2026-12-25", tz: TORONTO });
    await f.land(0);
    await f.fail(1);
    then();
    await f.blur();
    expect(f.sent().slice(2)).toEqual([undefined]);
  });

  it("removes the day with Clear, and a zone picked right after that does not bring it back", async () => {
    const f = mount(DAY);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    pick(VANCOUVER);
    await f.blur();
    expect(f.sent()).toEqual([undefined]);
    await f.fail(0);
    expect(f.shows()).toEqual(["", TORONTO, LINE, undefined]);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await f.land(1);
    expect([f.shows(), f.sent(), screen.queryByRole("button", { name: "Clear" })]).toEqual([["", TORONTO, "", undefined], [undefined, undefined], null]);
  });

  it("shows another day that is stored meanwhile, and saves no zone over it that was picked for the first", async () => {
    const f = mount(DAY);
    f.store({ at: "2026-12-28", tz: "Asia/Seoul" });
    expect(f.shows()).toEqual(["", "Asia/Seoul", "2026-12-28 (Mon), no time given", undefined]);
    pick(VANCOUVER);
    f.store({ at: "2026-12-29", tz: "Asia/Seoul" });
    await f.fail(0);
    await f.blur();
    expect(f.sent()).toEqual([{ at: "2026-12-28", tz: VANCOUVER }]);
    expect(f.shows()).toEqual(["", "Asia/Seoul", "2026-12-29 (Tue), no time given", undefined]);
  });

  it("goes back to the day that is stored by now, not to none and not to the one before, when a time is typed and removed while another day comes in", async () => {
    const f = mount({ at: "2026-12-25", tz: TORONTO });
    f.whole("2026-12-28T10:00");
    f.store({ at: "2026-12-26", tz: TORONTO });
    f.empty();
    expect(f.sent()).toEqual([makeZoned("2026-12-28T10:00", TORONTO), { at: "2026-12-26", tz: TORONTO }]);
    await f.land(0);
    await f.land(1);
    expect([f.shows(), f.sent().length]).toEqual([["", TORONTO, "2026-12-26 (Sat), no time given", undefined], 2]);
  });

  it("stores the home zone in place of one that nobody knows, once it is picked and not before", async () => {
    const f = mount({ at: "2026-12-25", tz: "KST" });
    f.half("2027-");
    await f.blur();
    f.empty();
    await f.blur();
    expect([f.sent(), zoneName()]).toEqual([[], `KST (read as ${TORONTO})`]);
    pick(TORONTO);
    expect(f.sent()).toEqual([DAY]);
    await f.land(0);
    expect([f.shows(), [...zone().options].filter((option) => option.textContent?.startsWith("KST")).length]).toEqual([["", TORONTO, LINE, undefined], 0]);
  });

  it("says nothing of a change elsewhere when the zone that nobody knew is stored as the home zone with a time", async () => {
    const f = mount({ at: "2026-12-25", tz: "KST" }), TIME = makeZoned("2026-12-28T10:00", TORONTO);
    f.whole("2026-12-28T10:00");
    f.store(TIME);
    await f.fail(0);
    await f.blur();
    expect([f.shown(), zoneName(), f.sent(), screen.getByRole("status").textContent]).toEqual(["2026-12-28T10:00", TORONTO, [TIME, TIME], ""]);
  });

  it("forgets a day that is removed elsewhere, so that a zone picked after that does not bring it back", async () => {
    const f = mount({ at: "2026-12-25", tz: "Asia/Seoul" });
    f.store(undefined);
    expect(f.shows()).toEqual(["", TORONTO, "", undefined]);
    pick(VANCOUVER);
    await f.blur();
    expect(f.sent()).toEqual([]);
  });

  describe("although a time stands in it", () => {
    const MARKED = ["2026-12-30T00:00:00", "2026-12-29T15:00:00Z", "2026-12-30T00:00:00+09:00", "2026-12-30T14:59:59.999Z"].map((at) => ({ at, tz: "Asia/Seoul", dateOnly: true }));
    const WEDNESDAY = "2026-12-30 (Wed), no time given";

    it.each(MARKED)("shows an empty box and the day below it, and stores nothing by being opened and left: $at", async (stored) => {
      for (const homeTz of [TORONTO, "Asia/Seoul"]) {
        const f = mount(Object.freeze(stored), homeTz);
        for (const one of [f.input, zone()]) { fireEvent.focus(one); fireEvent.blur(one); }
        fireEvent.keyDown(f.input, { key: "Enter" });
        await f.blur();
        expect(f.shows()).toEqual(["", "Asia/Seoul", WEDNESDAY, undefined]);
        await f.leave();
        expect([f.sent(), screen.getByRole("status").textContent]).toEqual([[], ""]);
        f.unmount();
      }
    });

    it.each(MARKED)("keeps the day in another zone that is picked, and gives it no time there: $at", async (stored) => {
      const f = mount(stored);
      pick(VANCOUVER);
      expect(f.sent()).toEqual([{ at: "2026-12-30", tz: VANCOUVER }]);
      await f.land(0);
      expect(f.shows()).toEqual(["", VANCOUVER, WEDNESDAY, undefined]);
      await f.blur();
      expect(f.sent()).toHaveLength(1);
    });

    it("gets a time once somebody types one, and loses the day with Clear", async () => {
      const f = mount(MARKED[0]);
      f.whole("2026-12-30T10:00");
      expect(f.sent()).toEqual([makeZoned("2026-12-30T10:00", "Asia/Seoul")]);
      await f.land(0);
      expect(f.shown()).toBe("2026-12-30T10:00");
      expect(line()).not.toContain("no time given");
      f.store(MARKED[0]);
      fireEvent.click(screen.getByRole("button", { name: "Clear" }));
      expect(f.sent().slice(1)).toEqual([undefined]);
    });

    it("shows the time where the mark says that it is one", () => {
      const f = mount({ at: "2026-12-30T00:00:00", tz: "Asia/Seoul", dateOnly: false });
      expect([f.shown(), line()]).toEqual(["2026-12-30T00:00", expect.stringMatching(/^2026-12-29 \(Tue\) 10:00 .* there$/)]);
    });
  });

  it("takes what nobody can read for no day, as before", async () => {
    for (const value of ["2026-12-25", ["2026-12-25"], 20261225, { at: 20261225, tz: TORONTO }, { at: "12/25/2026", tz: TORONTO }, { at: "2026-12", tz: TORONTO }, { at: "12/25/2026", tz: TORONTO, dateOnly: true }, { tz: TORONTO }, null]) {
      const f = mount(value);
      expect(f.shown()).toBe("");
      expect(line()).not.toContain("no time given");
      pick(VANCOUVER);
      await f.blur();
      expect([value, f.sent()]).toEqual([value, []]);
      f.unmount();
    }
  });

  it("shows midnight as the time that it is", () => {
    const f = mount({ at: "2026-12-25T05:00:00.000Z", tz: TORONTO });
    expect(f.shown()).toBe("2026-12-25T00:00");
    expect(line()).toMatch(/^2026-12-25 \(Fri\) 00:00/);
  });
});
