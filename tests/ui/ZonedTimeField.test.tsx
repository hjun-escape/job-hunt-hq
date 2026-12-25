import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";
import type { ZonedInstant } from "../../src/domain/types";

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
