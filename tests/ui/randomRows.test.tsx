import { describe, it, expect } from "vitest";
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { defaultProfile, defaultSettings } from "../../src/domain/defaults";
import type { Profile } from "../../src/domain/types";
import { Repository } from "../../src/store/repository";
import { createStore, useStoreState, type Store } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { RowsEditor } from "../../src/ui/RowsEditor";
import { ToastContext } from "../../src/ui/Toast";
import { useSaver } from "../../src/ui/useSaver";
import { createUnsent, DraftPlace, UnsentContext } from "../../src/ui/useUnsent";
import { heldDb } from "../store/gatedDb";

const NOW = "2026-09-11T00:00:00.000Z";
const REFUSED = "That change was rejected as invalid.";
const GONE = "This row was changed or removed elsewhere, so nothing was removed.";
const COLUMNS = ["company", "title", "summary"] as const;
type Column = (typeof COLUMNS)[number];
type Cells = Record<Column, string>;
/** A row as the page knows it: the same one for as long as its `id` is the same, whatever is in it. */
interface Row { id: number; cells: Cells }
/** The rows a list on screen shows, or showed last. It is another list each time the page is opened. */
interface List { rows: Row[] }
type Edit = { edit: number; column: Column; text: string; name: string; list: List };
type Change = Edit | { remove: number } | { add: Row };

const asJob = (row: Row) => ({ ...row.cells, start: "" });
const blank = () => ({ company: "", title: "", start: "", summary: "" });
const content = (row: Row) => JSON.stringify(row.cells);

function Page({ store, repo }: { store: Store; repo: Repository }) {
  const profile = useStoreState(store).profile as Profile;
  const { run } = useSaver();
  return (
    <RowsEditor label="Job" rows={profile.employment} columns={COLUMNS.map((key) => ({ key, label: key }))} blank={blank}
      onChange={(fn) => run(() => repo.modifyProfile((cur) => ({ employment: fn(cur.employment) })))} />
  );
}

function random(seed: number) {
  let n = seed;
  return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32; };
}
let plays = 0;

/** One person at a list of rows, a slow storage that answers their saves in turn, sometimes with a
 * failure, and others who change the list too. `rows`, `saves`, `typing` and `lost` say what should be stored,
 * on its way, only typed, and not saved since its row has gone; after every step the storage, the screen and
 * the messages have to agree. */
async function play(seed: number) {
  const dice = random(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(dice() * list.length)];
  const log: string[] = [];
  const atOnce = seed % 4 < 2; // the page sees its own saves before they have landed
  let words = 0;
  const word = () => `text ${++words}`;
  let ids = 0;
  const row = (cells: Partial<Cells> = {}): Row => ({ id: ++ids, cells: { company: "", title: "", summary: "", ...cells } });

  let rows: Row[] = [row({ company: word(), title: word() }), row({ company: word() }), row()];
  const saves: Change[] = [];
  let running: { before: Row[]; after: Row[] } | null = null;
  const typing = new Map<string, string>();
  const lost = new Map<string, string>();
  const said: string[] = [];
  /** The rows that this page has removed, and those it has added without the storage having them yet, or ever. */
  const own = new Set<number>();
  let open = true;
  let list: List = { rows };

  const db = createFakeDb();
  const write = (path: string, doc: object) => db.doc(path).set(doc as Record<string, unknown>);
  await write("settings/main", defaultSettings("UTC", NOW));
  await write("profile/main", { ...defaultProfile(NOW), employment: rows.map(asJob) });
  const slow = heldDb(db, atOnce);
  const store = createStore();
  const sync = startSync(slow.db, store, { homeTz: "UTC", now: () => NOW });
  await sync.ready;
  const repo = new Repository(slow.db, store, () => NOW);
  const messages: string[] = [];
  const toast = { show: (message: string) => { messages.push(message); }, copy: async () => {} };
  const place = `rows play ${++plays}`;
  const unsent = createUnsent();
  const page = () => {
    const tree = <UnsentContext value={unsent}><ToastContext.Provider value={toast}><DraftPlace value={place}>{open && <Page store={store} repo={repo} />}</DraftPlace></ToastContext.Provider></UnsentContext>;
    return seed % 2 ? <StrictMode>{tree}</StrictMode> : tree;
  };
  const { container, rerender } = render(page());
  const line = (at: number) => container.querySelectorAll(".rows-row")[at];
  const box = (at: number, column: Column) => line(at).querySelectorAll("input")[COLUMNS.indexOf(column)];
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

  const cell = (id: number, column: Column) => `${id} ${column}`;
  /** They are done with a cell, or it leaves the screen. */
  const leave = (id: number, column: Column) => {
    const text = typing.get(cell(id, column));
    typing.delete(cell(id, column));
    if (text !== undefined) saves.push({ edit: id, column, text, name: `Job ${rows.findIndex((one) => one.id === id) + 1} ${column}`, list });
  };
  const lose = (change: Edit) => { lost.set(cell(change.edit, change.column), `This list changed elsewhere while you were typing. Not saved: "${change.text}" (${change.name}).`); };
  const setRows = (next: Row[]) => {
    const gone = open ? rows.filter((one) => !next.some((other) => other.id === one.id)) : [];
    for (const one of gone) for (const column of COLUMNS) leave(one.id, column);
    rows = next;
    if (open) list.rows = rows;
  };
  const begin = () => {
    while (!running && saves.length > 0) {
      const change = saves[0];
      let after: Row[];
      if ("add" in change) after = [...rows, change.add];
      else if ("remove" in change) {
        after = rows.filter((one) => one.id !== change.remove);
        if (after.length === rows.length) { if (!own.has(change.remove)) said.push(GONE); saves.shift(); continue; }
      }
      else if (rows.some((one) => one.id === change.edit)) after = rows.map((one) => (one.id === change.edit ? { ...one, cells: { ...one.cells, [change.column]: change.text } } : one));
      else { lose(change); saves.shift(); continue; }
      running = { before: rows, after };
      if (atOnce) setRows(after);
    }
  };
  const end = (ok: boolean) => {
    const change = saves.shift() as Change;
    const { before, after } = running as NonNullable<typeof running>;
    running = null;
    if (ok) {
      if ("remove" in change) own.add(change.remove);
      else if ("add" in change) own.delete(change.add.id);
      return setRows(after);
    }
    if (atOnce && rows === after) setRows(before);
    if (!("edit" in change)) return void said.push(REFUSED);
    const { edit, column, text, name } = change;
    // What was refused is lost when its row has left the screen. Else it is in its box again if there is one by now, and in the
    // message if there is none, unless they have typed something newer. That is before the next save, which reads first: when it
    // removes this row, the text goes with it then.
    const isShown = change.list.rows.some((one) => one.id === edit), hasBox = open && rows.some((one) => one.id === edit);
    const hasNewer = typing.has(cell(edit, column)) || saves.some((other) => "edit" in other && other.edit === edit && other.column === column);
    said.push(isShown && !hasBox && !hasNewer ? `${REFUSED} What you typed in "${name}": "${text}".` : REFUSED);
    if (!isShown) lose(change);
    if (hasBox && !hasNewer) typing.set(cell(edit, column), text);
  };

  const step = async (what: string, model: () => void, run: () => unknown) => {
    log.push(what);
    await act(async () => { await run(); await settle(); });
    model();
    begin();
    const fail = (why: string, is: unknown, should: unknown) => { throw new Error(`seed ${seed}: ${why}: ${JSON.stringify(is)}, not ${JSON.stringify(should)}\n${log.join("\n")}`); };
    const stored = ((await db.doc("profile/main").get()).data() as unknown as Profile).employment;
    const should = rows.map(asJob);
    if (JSON.stringify(stored.map((job) => Object.entries(job).sort())) !== JSON.stringify(should.map((job) => Object.entries(job).sort()))) fail("stored", stored, should);
    if (JSON.stringify(messages) !== JSON.stringify(said)) fail("said", messages, said);
    if (!open) return;
    const newest = (one: Row, column: Column) => typing.get(cell(one.id, column))
      ?? saves.reduce((text, save) => ("edit" in save && save.edit === one.id && save.column === column ? save.text : text), one.cells[column]);
    const shows = [...container.querySelectorAll(".rows-row")].map((_, i) => COLUMNS.map((column) => box(i, column).value));
    const wants = rows.map((one) => COLUMNS.map((column) => newest(one, column)));
    if (JSON.stringify(shows) !== JSON.stringify(wants)) fail("on screen", shows, wants);
    const notices = [...container.querySelectorAll("[role=alert] span")].map((notice) => notice.textContent);
    if (JSON.stringify(notices) !== JSON.stringify([...lost.values()])) fail("not saved", notices, [...lost.values()]);
  };
  const land = (ok: boolean) => step(`${JSON.stringify(saves[0])} ${ok ? "lands" : "fails"}`, () => end(ok), () => slow.release(ok));
  const show = (to: boolean) => step(to ? "open the page" : "leave the page", () => { if (!to) for (const one of rows) for (const column of COLUMNS) leave(one.id, column); open = to; if (to) list = { rows }; }, () => { open = to; rerender(page()); open = !to; });

  /** Another tab or Claude changes the list. A row with a changed cell is a new one. */
  const elsewhere = () => {
    if (new Set(rows.map(content)).size < rows.length) return null;
    const how = pick(["add", "remove", "move", "tidy", "tidy", "replace"] as const);
    const put = (list: Row[], at: number, one: Row) => [...list.slice(0, at), one, ...list.slice(at)];
    if (how === "add") return put(rows, Math.floor(dice() * (rows.length + 1)), row({ company: pick(rows)?.cells.company || word(), title: word(), summary: word() }));
    if (rows.length === 0) return null;
    const at = Math.floor(dice() * rows.length);
    const [one, others] = [rows[at], rows.filter((_, i) => i !== at)];
    if (how === "remove") return others;
    const other = Math.floor(dice() * (others.length + 1));
    if (how === "move") return put(others, other, one);
    if (how === "replace") return other === at ? null : put(others, other, row({ ...one.cells, summary: word() }));
    const tidied = row({ ...one.cells, [pick(COLUMNS)]: word() });
    const next = put(others, at, tidied);
    return dice() < 0.5 ? put(next, other, row({ company: word(), title: word() })) : next;
  };

  for (let i = 0; i < 40; i++) {
    const roll = dice();
    if (!open) { if (roll < 0.5) { await show(true); continue; } }
    else if (roll < 0.05) { await show(false); continue; }
    if (roll < 0.3) { if (saves.length > 0) await land(dice() < 0.7); continue; }
    if (roll < 0.4) {
      const next = elsewhere();
      if (next) await step(`${JSON.stringify(next)} from elsewhere`, () => setRows(next), async () => write("profile/main", { ...(await db.doc("profile/main").get()).data(), employment: next.map(asJob) }));
      continue;
    }
    if (!open) continue;
    if (roll < 0.43 && lost.size > 0) {
      const at = Math.floor(dice() * lost.size);
      await step(`dismiss ${at + 1}`, () => lost.delete([...lost.keys()][at]), () => fireEvent.click(container.querySelectorAll("[role=alert]")[at].querySelectorAll("button")[1]));
      continue;
    }
    const at = Math.floor(dice() * rows.length);
    const [one, column] = [rows[at], pick(COLUMNS)];
    if (roll < 0.47 || !one) await step("add", () => { const add = row(); own.add(add.id); saves.push({ add }); }, () => fireEvent.click(container.querySelector(".rows > .btn") as Element));
    else if (roll < 0.55) {
      // A second press on a row that is on its way out is the same one.
      const isGoing = saves.some((other) => "remove" in other && other.remove === one.id);
      await step(`remove ${one.id}`, () => { if (!isGoing) saves.push({ remove: one.id }); }, () => fireEvent.click(line(at).querySelector("button") as Element));
    }
    else {
      const text = word();
      await step(`type "${text}" in ${column} of ${one.id}`, () => typing.set(cell(one.id, column), text), () => fireEvent.change(box(at, column), { target: { value: text } }));
      if (dice() < 0.6) {
        const there = rows.findIndex((other) => other.id === one.id);
        await step("and leave the box", () => leave(one.id, column), () => fireEvent.blur(box(there, column)));
      }
    }
  }
  if (open) await show(false);
  while (saves.length > 0) await land(true);
  await show(true);
  expect(typing.size).toBe(0);
  cleanup();
  sync.stop(); // the next play starts with rows that nobody has sent
}

describe("random typing, adding, removing, saving, failing and changes from elsewhere", () => {
  it("keeps every text in its own row, or says that it was not saved", async () => {
    for (let seed = 1; seed <= 40; seed++) await play(seed * 7919);
  }, 60_000);
});
