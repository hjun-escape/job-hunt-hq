import { act, cleanup, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FakeDb } from "../../src/capabilities/fakeDb";
import { browserTimeZone } from "../../src/domain/defaults";
import { PROFILE_PATH, SETTINGS_PATH } from "../../src/store/sync";
import { useNow } from "../../src/ui/useNow";
import { app, at, now, settings, TZ } from "../domain/made";
import { go, media, openAt, pass } from "./openAt";

afterEach(() => { media(); vi.useRealTimers(); });

const title = () => document.querySelector(".title")?.textContent;
const headings = () => screen.queryAllByRole("heading", { level: 1 }).map((h) => h.textContent);

it("follows the clock, midnight at home, and a window that comes back", async () => {
  await openAt(at("2026-12-25T23:58"), { apps: [app("Fernway")] });
  expect(title()).toBe("TodayFri, Dec 25, 23:58 in Toronto");
  await pass(60_000);
  expect(title()).toBe("TodayFri, Dec 25, 23:59 in Toronto");
  await pass(60_000);
  expect(title()).toBe("TodaySat, Dec 26, 00:00 in Toronto");
  vi.setSystemTime(at("2026-12-27T08:00").toMillis());
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(title()).toBe("TodaySun, Dec 27, 08:00 in Toronto");
});

it("is the only h1, and only on the dashboard", async () => {
  await openAt(now, { apps: [app("Fernway")] });
  expect(headings()).toEqual(["Today"]);
  await go("#/companies");
  expect(title()).toBeUndefined();
  expect(headings()).toEqual(["Companies"]);
  await go("#/");
  expect(headings()).toEqual(["Today"]);
});

it.each([
  ["Asia/Seoul", "Fri, Dec 25, 23:00 in Seoul"],
  ["Pacific/Auckland", "Sat, Dec 26, 03:00 in Auckland"],
  ["America/Argentina/Buenos_Aires", "Fri, Dec 25, 11:00 in Buenos Aires"],
])("says the day and the time at home in %s", async (homeTz, words) => {
  await openAt(now, { settings: { ...settings, homeTz } });
  expect(title()).toBe(`Today${words}`);
});

it("goes by the zone of the browser when the home zone does not exist", async () => {
  await openAt(now, { settings: { ...settings, homeTz: browserTimeZone() } });
  const here = title();
  expect(here).toMatch(/^Today\w{3}, Dec 2\d, \d\d:\d\d in ./);
  cleanup();
  await openAt(now, { settings: { ...settings, homeTz: "KST" } });
  expect(title()).toBe(here);
});

it("waits for the settings, which name the zone, and for nothing else", async () => {
  /** A storage that never answers for this one document. */
  const silent = (path: string) => (real: FakeDb) => ({ ...real, doc: (asked: string) => (asked === path ? { ...real.doc(asked), onSnapshot: () => () => {} } : real.doc(asked)) });
  await openAt(now, { db: silent(SETTINGS_PATH) });
  expect([headings(), document.querySelector(".boot")?.textContent]).toEqual([[], "Connecting to storage…"]);
  cleanup();
  await openAt(now, { db: silent(PROFILE_PATH) });
  expect([headings(), document.querySelector(".boot")?.textContent]).toEqual([["Today"], "Connecting to storage…"]);
});

describe("the clock behind it", () => {
  /** The clock of a page that is opened at that time at home. `reads` is what it says. */
  const openedAt = (local: string) => {
    vi.useFakeTimers({ now: at(local).toMillis() });
    const page = renderHook(useNow);
    return { ...page, reads: () => page.result.current.setZone(TZ).toFormat("yyyy-MM-dd HH:mm:ss.SSS") };
  };

  it("is the start of the minute, and the very same until the next one", async () => {
    const { result, rerender, reads } = openedAt("2026-12-25T09:00:40");
    const first = result.current;
    expect(reads()).toBe("2026-12-25 09:00:00.000");
    await pass(19_999);
    rerender();
    expect(result.current).toBe(first);
    await pass(1);
    expect(reads()).toBe("2026-12-25 09:01:00.000");
  });

  it.each([
    ["has the focus again", () => window, "focus"],
    ["is seen again", () => document, "visibilitychange"],
  ])("is right at once when its window %s, and goes on with the full minutes from there", async (_what, target, type) => {
    const { reads } = openedAt("2026-12-25T09:00");
    vi.setSystemTime(at("2026-12-27T08:00:30").toMillis()); // the computer slept, and no timer woke
    act(() => { target().dispatchEvent(new Event(type)); });
    expect(reads()).toBe("2026-12-27 08:00:00.000");
    expect(vi.getTimerCount()).toBe(1); // in place of the old one, or each return would leave one more
    await pass(29_999);
    expect(reads()).toBe("2026-12-27 08:00:00.000");
    await pass(1);
    expect(reads()).toBe("2026-12-27 08:01:00.000");
  });

  it("asks once more when it wakes before the minute is full", async () => {
    const { reads } = openedAt("2026-12-25T09:00");
    vi.setSystemTime(at("2026-12-25T08:59:59.950").toMillis()); // the computer put its clock right
    await pass(60_000);
    expect(reads()).toBe("2026-12-25 09:00:00.000");
    await pass(50);
    expect(reads()).toBe("2026-12-25 09:01:00.000");
  });

  it("leaves nothing behind when the page is closed", () => {
    const { unmount } = openedAt("2026-12-25T09:00");
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    // Whoever still listened would set the timer again.
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
  });
});
