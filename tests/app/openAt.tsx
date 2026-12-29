import { act, fireEvent, render, screen } from "@testing-library/react";
import type { DateTime } from "luxon";
import { vi } from "vitest";
import { App } from "../../src/app/App";
import { createFakeDb, type FakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities, type DbLike, type DownloadsLike } from "../../src/capabilities/types";
import { defaultProfile } from "../../src/domain/defaults";
import type { Application, AssetDoc, Contact, Interview, Settings } from "../../src/domain/types";
import { PROFILE_PATH, SETTINGS_PATH } from "../../src/store/sync";
import { records, settings as usual } from "../domain/made";
import { ownTime } from "../ui/clicks";

/** The whole app at a moment that the test chooses, with made-up records from `tests/domain/made.ts`. Time stands still
 * until the test lets it pass. A test file that uses this ends each test with `media(); vi.useRealTimers();`. */

interface Seed {
  /** Each brings its company along. */
  apps?: Application[];
  interviews?: Interview[];
  contacts?: Contact[];
  assets?: AssetDoc[];
  settings?: Settings;
  /** False for somebody who may only look. What is stored stays the same: unlike the platform, this holds nothing back. */
  canEdit?: boolean;
  /** Where the app opens, such as "#/applications". */
  hash?: string;
  /** What the app gets for its storage, given the real fake one, such as a slow one. Null for none. */
  db?: (real: FakeDb) => unknown;
  /** What saves a file. Null where nothing can be saved, as when it is not given. */
  downloads?: DownloadsLike | null;
}

/** Opens the app and gives the storage behind it, to look at what was stored.
 *
 * Text that was typed and is on its way to a storage that holds writes back is kept by the name of the job, also after the
 * test. So a test lets every held write land, or uses the name of a job that no other test of its file has. */
export async function openAt(when: DateTime, seed: Seed = {}): Promise<FakeDb> {
  const { apps = [], interviews = [], contacts = [], assets = [], settings = usual, canEdit = true, hash = "#/", db = (real) => real, downloads = null } = seed;
  vi.useRealTimers(); // a clock that is a made-up one already would keep its own time
  vi.useFakeTimers({ now: when.toMillis() });
  ownTime(when.toMillis());
  const real = createFakeDb();
  const put = (path: string, body: object) => real.doc(path).set(body as Record<string, unknown>);
  await put(SETTINGS_PATH, settings);
  // Without a profile the app writes one before it is ready, and a storage that holds each write back never lets it.
  await put(PROFILE_PATH, defaultProfile(settings.updatedAt));
  const lists = { ...records(apps, interviews, contacts), assets: Object.fromEntries(assets.map((asset) => [asset.id, asset])) };
  for (const [name, list] of Object.entries(lists)) for (const [id, record] of Object.entries(list)) await put(`${name}/${id}`, record);
  window.location.hash = hash;
  render(<App capabilities={{ ...absentCapabilities(), db: Promise.resolve(db(real) as DbLike | null), downloads: Promise.resolve(downloads), user: Promise.resolve({ canEdit: async () => canEdit }) }} />);
  await pass(0);
  return real;
}

/** Lets this much time pass, and shows all that comes of it. With 0 it lets every answer arrive that needs no time. */
export async function pass(ms: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

/** Goes to an address, such as "#/companies", as one does that is typed. A browser tells of the entry of the history and then of the
 * address, and jsdom does so a moment later. */
export async function go(hash: string): Promise<void> {
  act(() => { window.location.hash = hash; });
  await pass(1);
}

/** Goes this many entries of the history back, or on with a positive number, as the buttons of the browser do. That scrolls to a place
 * of its own before the next page is drawn, only as far down as the last one is long. This one ends at 7. A browser tells nothing of the
 * address where that stays the same. */
export async function travel(by: number): Promise<void> {
  const from = window.location.hash, scroll = () => { document.documentElement.scrollTop = 7; };
  window.addEventListener("popstate", () => { if (window.location.hash === from) setTimeout(scroll); }, { capture: true, once: true });
  window.addEventListener("hashchange", scroll, { capture: true, once: true });
  act(() => window.history.go(by));
  await pass(5); // a few turns, one after the other
  window.removeEventListener("hashchange", scroll, true);
}

/** Enter on a link or a row: it has the focus, and a browser makes a click of the key. jsdom follows a link only a moment later. */
export async function enterOn(el: HTMLElement): Promise<void> {
  act(() => el.focus());
  fireEvent.keyDown(el, { key: "Enter" });
  fireEvent.click(el, { detail: 0 });
  await pass(1);
}

/** Presses the button of that name. */
export async function press(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass(0);
}

/** The part of the page under that heading. */
export const region = (name: string): HTMLElement => screen.getByRole("region", { name });
/** The words of each entry in the lists of that part. */
export const rowsOf = (name: string): (string | null)[] => Array.from(region(name).querySelectorAll("li"), (row) => row.textContent);

/** What the app was given for each query it asked about, and the queries that hold now. */
const asked = new Map<string, MediaQueryList>();
let holding: string[] = [];
// jsdom has none. It is there from the start, so that a page which is open already hears of the first change too.
window.matchMedia = (query) => {
  const list = asked.get(query) ?? Object.defineProperties(new EventTarget(), {
    media: { value: query },
    matches: { get: () => holding.includes(query) },
  }) as MediaQueryList;
  asked.set(query, list);
  return list;
};
/** Makes these media queries hold and no others, such as "(max-width: 720px)". They are compared as they are written.
 * Whoever listens to one that changes by it hears "change" with what holds now, as in a browser. */
export function media(...matching: string[]): void {
  const changed = [...asked.values()].filter((list) => list.matches !== matching.includes(list.media));
  holding = matching;
  act(() => { for (const list of changed) list.dispatchEvent(Object.assign(new Event("change"), { matches: list.matches, media: list.media })); });
}
