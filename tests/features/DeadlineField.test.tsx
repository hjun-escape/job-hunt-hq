import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DeadlineField } from "../../src/features/applications/DeadlineField";
import type { Deadline } from "../../src/domain/types";

describe("DeadlineField", () => {
  it("keeps the user's zone choice when the parent re-renders with an equal deadline object", () => {
    const onCommit = vi.fn();
    const v = { at: "2026-10-01T14:59:59.999Z", tz: "Asia/Seoul", dateOnly: true };
    const { rerender } = render(<DeadlineField value={v} homeTz="America/Toronto" onCommit={onCommit} />);
    fireEvent.change(screen.getByLabelText("Deadline timezone"), { target: { value: "America/Vancouver" } });
    expect(onCommit).toHaveBeenCalledTimes(1);
    // The parent echoes the same deadline as a fresh object (any unrelated save does this).
    rerender(<DeadlineField value={{ ...v }} homeTz="America/Toronto" onCommit={onCommit} />);
    expect((screen.getByLabelText("Deadline timezone") as HTMLSelectElement).value).toBe("America/Vancouver");
  });
  it("waits for the whole year before it saves", () => {
    const onCommit = vi.fn();
    render(<DeadlineField value={{ at: "2025-10-01T14:59:59.999Z", tz: "Asia/Seoul", dateOnly: true }} homeTz="America/Toronto" onCommit={onCommit} />);
    const date = screen.getByLabelText("Deadline date") as HTMLInputElement;
    expect(date.max).toBe("9999-12-31");
    for (const value of ["0202-10-01", "20261-10-01"]) {
      fireEvent.change(date, { target: { value } });
      expect(date.value).toBe(value);
    }
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: "2026-10-01" } });
    expect(onCommit.mock.calls).toEqual([[{ at: "2026-10-01T14:59:59.999Z", tz: "Asia/Seoul", dateOnly: true }]]);
    fireEvent.click(screen.getByLabelText("Date only"));
    expect((screen.getByLabelText("Deadline date and time") as HTMLInputElement).max).toBe("9999-12-31T23:59");
  });
  it("respects disabled", () => {
    render(<DeadlineField value={undefined} homeTz="America/Toronto" onCommit={() => {}} disabled />);
    expect((screen.getByLabelText("Deadline date") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("DeadlineField while a save is on its way", () => {
  const sep = (day: number): Deadline => ({ at: `2026-09-${day}T14:59:59.999Z`, tz: "Asia/Seoul", dateOnly: true });

  function mount(start: Deadline | undefined) {
    const sent: { value: Deadline | undefined; finish: (ok: boolean) => void }[] = [];
    const onCommit = (value: Deadline | undefined) => new Promise<boolean>((finish) => { sent.push({ value, finish }); });
    const { rerender } = render(<DeadlineField value={start} homeTz="America/Toronto" onCommit={onCommit} />);
    const store = (value: Deadline | undefined) => rerender(<DeadlineField value={value} homeTz="America/Toronto" onCommit={onCommit} />);
    return {
      sent, store,
      date: () => screen.getByLabelText(/^Deadline date/) as HTMLInputElement,
      zone: () => screen.getByLabelText("Deadline timezone") as HTMLSelectElement,
      only: () => screen.getByLabelText("Date only") as HTMLInputElement,
      land: (n: number) => act(async () => { store(sent[n].value); sent[n].finish(true); }),
      fail: (n: number) => act(async () => { sent[n].finish(false); }),
    };
  }

  it("keeps a newer date, zone and time of day when an earlier save lands", async () => {
    const f = mount(sep(20));
    fireEvent.change(f.date(), { target: { value: "2026-09-21" } });
    fireEvent.change(f.date(), { target: { value: "2026-09-22" } });
    fireEvent.change(f.zone(), { target: { value: "America/Vancouver" } });
    fireEvent.click(f.only());
    expect(f.sent).toHaveLength(4);
    await f.land(0);
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["2026-09-22T23:59", "America/Vancouver", false]);
    await f.land(1);
    await f.land(2);
    await f.land(3);
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["2026-09-22T23:59", "America/Vancouver", false]);
    expect(f.sent[3].value).toEqual({ at: "2026-09-23T06:59:00.000Z", tz: "America/Vancouver", dateOnly: false });
  });

  it("uses the zone and time of day chosen before there is a date", () => {
    const f = mount(undefined);
    fireEvent.change(f.zone(), { target: { value: "America/Vancouver" } });
    fireEvent.click(f.only());
    f.store(undefined); // anything else that makes the page render again
    expect(f.sent).toEqual([]);
    fireEvent.change(f.date(), { target: { value: "2026-09-25T10:00" } });
    expect(f.sent.map((s) => s.value)).toEqual([{ at: "2026-09-25T17:00:00.000Z", tz: "America/Vancouver", dateOnly: false }]);
  });

  it("shows a deadline set elsewhere after only a zone or \"Date only\" was chosen", () => {
    const f = mount(undefined);
    fireEvent.change(f.zone(), { target: { value: "America/Vancouver" } });
    fireEvent.click(f.only());
    fireEvent.blur(f.date());
    expect(screen.queryByText(/Not saved/)).toBeNull();
    f.store(sep(20));
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["2026-09-20", "Asia/Seoul", true]);
    fireEvent.change(f.zone(), { target: { value: "America/Vancouver" } });
    expect(f.sent.map((s) => s.value)).toEqual([{ at: "2026-09-21T06:59:59.999Z", tz: "America/Vancouver", dateOnly: true }]);
  });

  it("brings the deadline back when a clear fails, also when a zone was chosen meanwhile", async () => {
    const f = mount(sep(20));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.change(f.zone(), { target: { value: "America/Vancouver" } });
    await f.fail(0);
    expect([f.date().value, f.zone().value]).toEqual(["2026-09-20", "Asia/Seoul"]);
    expect(f.sent).toHaveLength(1);
  });

  it("clears a date that was typed a moment ago and has not landed yet", async () => {
    const f = mount(undefined);
    fireEvent.change(f.date(), { target: { value: "2026-09-25" } });
    fireEvent.change(f.date(), { target: { value: "" } });
    expect(f.sent.map((s) => s.value?.dateOnly)).toEqual([true, undefined]);
    await f.land(0);
    expect(f.date().value).toBe("");
    await f.land(1);
    expect(f.date().value).toBe("");
  });

  it("keeps the zone and time of day when the date is cleared by hand and typed again", async () => {
    const f = mount({ at: "2026-09-20T05:00:00.000Z", tz: "Asia/Seoul", dateOnly: false });
    fireEvent.change(f.date(), { target: { value: "" } });
    await f.land(0);
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["", "Asia/Seoul", false]);
    fireEvent.change(f.date(), { target: { value: "2026-09-21T14:00" } });
    expect(f.sent.map((s) => s.value)).toEqual([undefined, { at: "2026-09-21T05:00:00.000Z", tz: "Asia/Seoul", dateOnly: false }]);
  });

  it("Clear empties the field at once, and a failed clear brings the deadline back", async () => {
    const f = mount(sep(20));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(f.sent.map((s) => s.value)).toEqual([undefined]);
    expect(f.date().value).toBe("");
    await f.fail(0);
    expect([f.date().value, f.zone().value]).toEqual(["2026-09-20", "Asia/Seoul"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await f.land(1);
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["", "America/Toronto", true]);
  });

  it("keeps a date, a zone and \"Date only\" whose save failed, and tries again on blur", async () => {
    const f = mount(sep(20));
    fireEvent.change(f.date(), { target: { value: "2026-09-22" } });
    const failAll = async () => { for (const n of f.sent.keys()) await f.fail(n); };
    await failAll();
    fireEvent.change(f.zone(), { target: { value: "America/Vancouver" } });
    await failAll();
    fireEvent.click(f.only());
    await failAll();
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["2026-09-22T23:59", "America/Vancouver", false]);
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    fireEvent.blur(f.date());
    expect(f.sent[f.sent.length - 1].value).toEqual({ at: "2026-09-23T06:59:00.000Z", tz: "America/Vancouver", dateOnly: false });
    expect(screen.queryByText("Not saved yet.")).toBeNull();
  });

  it("follows the home time zone while there is no deadline", () => {
    const field = (homeTz: string) => <DeadlineField value={undefined} homeTz={homeTz} onCommit={() => {}} />;
    const { rerender } = render(field("America/Toronto"));
    rerender(field("Asia/Seoul"));
    expect((screen.getByLabelText("Deadline timezone") as HTMLSelectElement).value).toBe("Asia/Seoul");
  });

  it("goes back to an empty field in the home time zone when the deadline is removed elsewhere", () => {
    const f = mount({ at: "2026-09-20T05:00:00.000Z", tz: "Asia/Seoul", dateOnly: false });
    f.store(undefined);
    expect([f.date().value, f.zone().value, f.only().checked]).toEqual(["", "America/Toronto", true]);
  });
});
