import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DateTime } from "luxon";
import { makeDeadline } from "../../src/domain/dates";
import { defaultSettings } from "../../src/domain/defaults";
import { buildApplication } from "../../src/domain/factories";
import { tasksOf } from "../../src/domain/tasks";
import { DeadlineField } from "../../src/features/applications/DeadlineField";
import type { Deadline } from "../../src/domain/types";
import { ToastProvider } from "../../src/ui/Toast";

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

/** An import can leave out the time, and say that there is one. Or it does not say whether there is one. */
describe("DeadlineField with a deadline from an import", () => {
  const CREATED = "2026-12-01T12:00:00.000Z";
  const box = () => screen.getByLabelText(/^Deadline date/) as HTMLInputElement;
  const shown = () => [box().type, box().value, (screen.getByLabelText("Deadline timezone") as HTMLSelectElement).value, (screen.getByLabelText("Date only") as HTMLInputElement).checked];
  const hint = () => document.querySelector(".field-hint")?.textContent;
  function mount(value: Deadline, homeTz = "America/Toronto") {
    const onCommit = vi.fn();
    const field = () => <DeadlineField value={Object.freeze({ ...value })} homeTz={homeTz} onCommit={onCommit} />;
    const { rerender, unmount } = render(field());
    return { onCommit, again: () => rerender(field()), unmount };
  }

  it.each(["America/Toronto", "Asia/Seoul", "UTC"])("shows that day with \"Date only\" ticked and writes nothing by it, at home in %s", (homeTz) => {
    for (const at of ["2026-12-25", "20261225"]) for (const kind of [{ dateOnly: false }, { dateOnly: true }, {}]) {
      const { onCommit, again, unmount } = mount({ at, tz: "America/Toronto", ...kind } as Deadline, homeTz);
      expect([...shown(), hint()]).toEqual(["date", "2026-12-25", "America/Toronto", true, "2026-12-25 (Fri)"]);
      fireEvent.focus(box());
      again();
      fireEvent.blur(box());
      unmount();
      expect(onCommit).not.toHaveBeenCalled();
    }
  });

  it("stores the end of that day in another zone that is picked, so that it is not overdue on that day", () => {
    const { onCommit } = mount({ at: "2026-12-25", tz: "America/Toronto", dateOnly: false });
    fireEvent.change(screen.getByLabelText("Deadline timezone"), { target: { value: "America/Vancouver" } });
    const deadline = makeDeadline("2026-12-25", "America/Vancouver", true);
    expect(onCommit.mock.calls).toEqual([[deadline]]);
    const job = buildApplication({ companyId: "co_1", title: "Data Engineer", countryId: "CA", channelId: "linkedin", statusId: "saved", deadline: onCommit.mock.calls[0][0] }, "app_1", CREATED);
    const late = (local: string) => tasksOf({ applications: { app_1: job }, companies: {}, contacts: {}, interviews: {} }, defaultSettings("America/Vancouver", CREATED), DateTime.fromISO(local, { zone: "America/Vancouver" })).filter((t) => t.over).length;
    expect(["2026-12-24T23:30", "2026-12-25T00:30", "2026-12-25T09:00", "2026-12-25T23:30", "2026-12-26T00:00"].map(late)).toEqual([0, 0, 0, 0, 1]);
  });

  it("gets a time only when somebody asks for one", () => {
    const { onCommit } = mount({ at: "2026-12-25", tz: "Asia/Seoul", dateOnly: false });
    fireEvent.click(screen.getByLabelText("Date only"));
    expect(onCommit.mock.calls).toEqual([[{ at: "2026-12-25T14:59:00.000Z", tz: "Asia/Seoul", dateOnly: false }]]);
  });

  it("goes by the home zone where its own does not exist", () => {
    const { onCommit } = mount({ at: "2026-12-25", tz: "KST", dateOnly: false }, "Asia/Seoul");
    expect(shown()).toEqual(["date", "2026-12-25", "KST", true]);
    expect((screen.getByLabelText("Deadline timezone") as HTMLSelectElement).selectedOptions[0]?.textContent).toBe("KST (read as Asia/Seoul)");
    fireEvent.change(box(), { target: { value: "2026-12-26" } });
    expect(onCommit.mock.calls).toEqual([[makeDeadline("2026-12-26", "Asia/Seoul", true)]]);
  });

  describe.each([["is left out", {}], ["holds nothing", { dateOnly: null }]])("where \"Date only\" %s", (_, kind) => {
    it.each(["2026-12-30T02:00:00", "2026-12-29T17:00:00Z", "2026-12-30T02:00:00+09:00"])("shows the time of %s, as the lists do, and keeps it in another zone", (at) => {
      const { onCommit, again } = mount({ at, tz: "Asia/Seoul", ...kind } as unknown as Deadline);
      expect([...shown(), hint()]).toEqual(["datetime-local", "2026-12-30T02:00", "Asia/Seoul", false, "2026-12-29 (Tue) 12:00 EST · source 2026-12-30 (Wed) 02:00 GMT+9"]);
      fireEvent.focus(box());
      again();
      fireEvent.blur(box());
      expect(onCommit).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText("Deadline timezone"), { target: { value: "Europe/London" } });
      expect(onCommit.mock.calls).toEqual([[{ at: "2026-12-30T02:00:00.000Z", tz: "Europe/London", dateOnly: false }]]);
    });

    it.each(["Tuesday", "2026-13-30T02:00:00", "", null])("asks for a day alone where no time can be read in %j", (at) => {
      const { onCommit } = mount({ at, tz: "Asia/Seoul", ...kind } as unknown as Deadline);
      expect(shown()).toEqual(["date", "", "Asia/Seoul", true]);
      fireEvent.change(box(), { target: { value: "2026-12-30" } });
      expect(onCommit.mock.calls).toEqual([[makeDeadline("2026-12-30", "Asia/Seoul", true)]]);
    });
  });

  it("leaves one with a time as it is", () => {
    const { onCommit, again, unmount } = mount({ at: "2026-12-25T05:00:00.000Z", tz: "America/Toronto", dateOnly: false });
    // Midnight in Toronto, which is a time like any other.
    expect(shown()).toEqual(["datetime-local", "2026-12-25T00:00", "America/Toronto", false]);
    again();
    fireEvent.blur(box());
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Deadline timezone"), { target: { value: "Asia/Seoul" } });
    expect(onCommit.mock.calls).toEqual([[{ at: "2026-12-24T15:00:00.000Z", tz: "Asia/Seoul", dateOnly: false }]]);
    unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});

describe("DeadlineField while a save is on its way", () => {
  const sep = (day: number): Deadline => ({ at: `2026-09-${day}T14:59:59.999Z`, tz: "Asia/Seoul", dateOnly: true });

  function mount(start: Deadline | undefined) {
    const sent: { value: Deadline | undefined; finish: (ok: boolean) => void }[] = [];
    const onCommit = (value: Deadline | undefined) => new Promise<boolean>((finish) => { sent.push({ value, finish }); });
    const page = (value: Deadline | undefined) => <ToastProvider><DeadlineField value={value} homeTz="America/Toronto" onCommit={onCommit} /></ToastProvider>;
    const { rerender } = render(page(start));
    const store = (value: Deadline | undefined) => rerender(page(value));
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

  it("does not speak of a change elsewhere when somebody else has stored the very deadline that is typed, also where no zone was picked", async () => {
    const f = mount(sep(20));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await f.land(0);
    expect(f.zone().value).toBe("America/Toronto");
    fireEvent.change(f.date(), { target: { value: "0202-09-22" } }); // on its way to 2026
    const theirs = { at: "2026-09-23T03:59:59.999Z", tz: "America/Toronto", dateOnly: true };
    f.store(theirs);
    fireEvent.change(f.date(), { target: { value: "2026-09-22" } });
    fireEvent.blur(f.date());
    expect([f.date().value, f.zone().value, screen.getByRole("status").textContent]).toEqual(["2026-09-22", "America/Toronto", ""]);
    expect(f.sent.map((s) => s.value)).toEqual([undefined, theirs]);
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
