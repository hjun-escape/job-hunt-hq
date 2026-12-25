import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { DeadlineField } from "../../src/features/applications/DeadlineField";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";

const HOME = "America/Vancouver";
const BROWSER = "Asia/Tokyo";
afterEach(() => { vi.restoreAllMocks(); });
const inBrowserZone = () => {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) { return { ...real.call(this), timeZone: BROWSER }; });
};

/** Records written outside the app can name a zone that does not exist, or one its own list lacks. */
describe.each([
  // stored zone, home zone, the zone to use
  ["KST", HOME, HOME],
  ["KST", "Home", BROWSER],
  [undefined, HOME, HOME],
  [{ name: "Asia/Seoul" }, HOME, HOME],
  ["PST", HOME, "PST"],
  ["UTC+9", HOME, "UTC+9"],
  ["Asia/Seoul", "Home", "Asia/Seoul"],
] as [string, string, string][])("a zone stored as %o with the home zone %s", (tz, homeTz, used) => {
  it("is shown as the one in use, and a typed deadline or time is saved in it", () => {
    inBrowserZone();
    const [onDeadline, onTime] = [vi.fn(), vi.fn()];
    render(<>
      <DeadlineField value={{ at: "2026-12-20T20:00:00.000Z", tz, dateOnly: true }} homeTz={homeTz} onCommit={onDeadline} />
      <ZonedTimeField label="Scheduled" value={{ at: "2026-12-20T20:00:00.000Z", tz }} homeTz={homeTz} onCommit={onTime} />
    </>);
    for (const label of ["Deadline timezone", "Scheduled timezone"]) expect((screen.getByLabelText(label) as HTMLSelectElement).value).toBe(used);
    const [date, time] = ["Deadline date", "Scheduled date and time"].map((label) => screen.getByLabelText(label) as HTMLInputElement);
    expect(date.value).toMatch(/^2026-12-2[01]$/);
    expect(time.value).toMatch(/^2026-12-2[01]T/);
    expect(document.body.textContent).not.toContain("2026-12-20T20:00:00.000Z");
    fireEvent.change(date, { target: { value: "2026-12-31" } });
    fireEvent.change(time, { target: { value: "2026-12-30T10:00" } });
    expect(onDeadline.mock.lastCall![0]).toMatchObject({ tz: used, dateOnly: true });
    expect(onTime.mock.lastCall![0]).toMatchObject({ tz: used });
    cleanup();
    render(<DeadlineField value={onDeadline.mock.lastCall![0]} homeTz={homeTz} onCommit={onDeadline} />);
    expect((screen.getByLabelText("Deadline date") as HTMLInputElement).value).toBe("2026-12-31");
  });
});

describe("an unknown home zone", () => {
  it("is the browser's zone in an empty field and in Settings, where another can be picked", async () => {
    inBrowserZone();
    const onCommit = vi.fn();
    render(<DeadlineField value={undefined} homeTz="KST" onCommit={onCommit} />);
    fireEvent.change(screen.getByLabelText("Deadline date"), { target: { value: "2026-12-31" } });
    expect(onCommit.mock.calls).toEqual([[{ at: "2026-12-31T14:59:59.999Z", tz: BROWSER, dateOnly: true }]]);
    cleanup();

    const db = createFakeDb();
    const now = "2026-12-01T00:00:00.000Z";
    await db.doc("settings/main").set(defaultSettings("KST", now) as unknown as Record<string, unknown>);
    await db.doc("profile/main").set(defaultProfile(now) as unknown as Record<string, unknown>);
    window.location.hash = "#/settings";
    render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db) }} />);
    const home = (await screen.findByLabelText("Home timezone")) as HTMLSelectElement;
    expect(home.value).toBe(BROWSER);
    await act(async () => { fireEvent.change(home, { target: { value: "Asia/Seoul" } }); });
    await waitFor(() => expect(home.value).toBe("Asia/Seoul"));
  });
});
