import { describe, it, expect, vi } from "vitest";
import { StrictMode, type ReactNode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { completeYear, makeDeadline, makeZoned } from "../../src/domain/dates";
import type { Deadline, ZonedInstant } from "../../src/domain/types";
import { DeadlineField } from "../../src/features/applications/DeadlineField";
import { DateField, NumberField, TextArea, TextField } from "../../src/ui/fields";
import { ToastContext } from "../../src/ui/Toast";
import { DraftPlace } from "../../src/ui/useUnsent";
import { ZonedTimeField } from "../../src/ui/ZonedTimeField";
import { browserBox } from "./browserBox";

// Hundreds of mounts of the full list would take most of the time.
const ZONES = vi.hoisted(() => ["America/Toronto", "Asia/Seoul", "America/Vancouver"]);
vi.mock("../../src/ui/timeZones", () => ({ allTimeZones: () => ZONES }));

const HOME = ZONES[0];
const LABEL = "F";
type Save = (value: unknown) => Promise<boolean>;
/** What a person makes of a field: `half` when `text` is only part of a date or number. */
interface Made { text: string; half: boolean; zone?: string; dateOnly?: boolean }
interface Kind {
  start: unknown;
  field: (value: unknown, save: Save) => ReactNode;
  /** The value to store for a finished one. */
  means: (made: Made) => unknown;
  /** Something to type, `n` making it another one. */
  text: (n: number, dateOnly?: boolean) => string;
  /** What can be half typed; nothing for plain text. */
  parts?: string[];
  /** Saves on every change and not only on leaving the box. */
  atOnce?: boolean;
  /** What storage keeps of a value. */
  tidy?: (value: unknown) => unknown;
}
const two = (n: number) => String(n).padStart(2, "0");
const someDay = (n: number) => (n % 7 ? `${["2026", "2027", "0027", "0002", "0202"][n % 5]}-${two(1 + (n % 12))}-${two(1 + (n % 28))}` : "");
const someTime = (n: number) => someDay(n) && `${someDay(n)}T1${n % 10}:00`;
const words = { start: "start", means: (made: Made) => made.text, text: (n: number) => (n % 7 ? `text ${n}${n % 3 ? "" : " "}` : ""), tidy: (value: unknown) => (value as string).trim() };
const dates = { parts: ["2026-", "2026-1"], atOnce: true };
const kinds: Record<string, Kind> = {
  TextField: { ...words, field: (value, save) => <TextField label={LABEL} value={value as string} onCommit={save} /> },
  TextArea: { ...words, field: (value, save) => <TextArea label={LABEL} value={value as string} onCommit={save} /> },
  NumberField: {
    start: 1, parts: ["-", "12e"], text: (n) => (n % 7 ? `${n}${n % 3 ? "" : ".0"}` : ""),
    means: (made) => (made.text ? Number(made.text) : null),
    field: (value, save) => <NumberField label={LABEL} value={value as number | null} onCommit={save} />,
  },
  DateField: {
    ...dates, start: "2026-01-01", text: someDay, means: (made) => completeYear(made.text),
    field: (value, save) => <DateField label={LABEL} value={value as string} onCommit={save} />,
  },
  DeadlineField: {
    ...dates, start: makeDeadline("2026-01-01", "Asia/Seoul", true), text: (n, dateOnly) => (dateOnly ? someDay(n) : someTime(n)),
    means: (made) => (made.text ? makeDeadline(completeYear(made.text), made.zone as string, made.dateOnly as boolean) : undefined),
    field: (value, save) => <DeadlineField value={value as Deadline | undefined} homeTz={HOME} onCommit={save} />,
  },
  ZonedTimeField: {
    ...dates, start: makeZoned("2026-01-01T10:00", "Asia/Seoul"), text: someTime,
    means: (made) => (made.text ? makeZoned(completeYear(made.text), made.zone as string) : undefined),
    field: (value, save) => <ZonedTimeField label={LABEL} value={value as ZonedInstant | undefined} homeTz={HOME} onCommit={save} />,
  },
};

function random(seed: number) {
  let n = seed;
  return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32; };
}
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

let plays = 0;

/** One person, two records and a slow storage that answers in turn, sometimes with a failure, while
 * others change the records too. After every step, what the person typed is on its way to the record it
 * was typed in, or still on screen, or a message has said that it was not saved and gives it back. It is not saved over
 * what others have stored and the person has not seen. `byKeys`: zones are picked with the keys, at times by way of the others, and
 * that ends as typing in a box does, with Enter or as the focus goes. */
async function play(kind: Kind, seed: number, byKeys = false) {
  const dice = random(seed);
  const pick = <T,>(list: T[]): T => list[Math.floor(dice() * list.length)];
  const log: string[] = [];
  const fail = (why: string) => { throw new Error(`seed ${seed}: ${why}\n${log.join("\n")}`); };

  const store: Record<string, unknown> = { a: kind.start, b: kind.start };
  const queue: { record: string; value: unknown; byButton: boolean; finish: (ok: boolean) => void }[] = [];
  const waiting = (record: string | null) => queue.filter((one) => one.record === record);
  let clearing = false;
  const save = (record: string): Save => (value) => new Promise((finish) => { queue.push({ record, value, byButton: clearing, finish }); });
  const messages: string[] = [];
  const givenBack: (string | undefined)[] = []; // what can be copied from each of them
  const toast = { show: (message: string, _kind?: string, text?: string) => { messages.push(message); givenBack.push(text); }, copy: async () => {} };

  const place = `play ${++plays}`; // so that saves left over from a failed play reach no other
  let at: string | null = "a";
  const page = () => {
    const field = <ToastContext.Provider value={toast}><DraftPlace value={`${place}/${at}`}>{at && <div key={at}>{kind.field(store[at], save(at))}</div>}</DraftPlace></ToastContext.Provider>;
    return seed % 2 ? <StrictMode>{field}</StrictMode> : field;
  };
  const { container, rerender } = render(page());
  const show = () => rerender(page());
  const find = <T extends Element>(selector: string) => container.querySelector<T>(selector);
  const input = () => find<HTMLInputElement>("input:not([type=checkbox]), textarea") as HTMLInputElement;
  const newBox = () => (at && kind.parts ? browserBox(input()) : null);
  let box = newBox();
  const look = (): Made => {
    const text = box ? box.shown() : input().value;
    return { text, half: text !== input().value, zone: find<HTMLSelectElement>("select")?.value, dateOnly: find<HTMLInputElement>("[type=checkbox]")?.checked };
  };
  const says = () => !!container.textContent?.includes("Not saved yet.");

  let mine = look(); // what the person last made of the field, or found in it
  let unsent = false; // that is typed and not on its way, or its save has failed
  /** What the field last showed as stored or saved. Typing that again is no change. */
  let known: unknown = store.a;
  /** In place of that where nobody can tell: what stands there on arriving may be a save of theirs that shows before it lands, and
   * that can still fail. The same typed again is then sent once more. */
  const untold = { untold: true };
  let erased = false; // that is what was there before they typed, so nothing of it can be lost
  /** What the person has seen of each record, sent to it, or found there after a save since they last saw what is stored. */
  const seen: Record<string, unknown[]> = { a: [kind.start], b: [kind.start] };
  /** The same from before that, back to the last change of somebody else. Whether one of these is there again as late news, or
   * because somebody has put it back, only the storage can tell, and a field by itself has none to ask. So it saves over them. */
  const older: Record<string, unknown[]> = { a: [], b: [] };
  const has = (values: unknown[], value: unknown) => values.some((one) => same(one, value));
  const last = () => { const newest = waiting(at).pop(); return newest ? newest.value : known; };
  const unfinished = (made: Made) => made.half || (!!kind.atOnce && /^0/.test(completeYear(made.text)));
  const means = (made: Made, value: unknown) => !unfinished(made) && same(kind.means(made), value);
  /** `made` would go over something they have not seen. While a save of theirs is on its way, nobody can tell. */
  const goesOver = (made: Made) => waiting(at).length === 0 && !means(made, store[at as string]) && !has([...seen[at as string], ...older[at as string]], store[at as string]);

  const check = () => {
    if (!at) return;
    const now = look(), isWaiting = waiting(at).length > 0, isNews = !has([...seen[at], ...older[at]], store[at]);
    if (erased && !same(now, mine)) unsent = false;
    if (!isWaiting && isNews) older[at] = [];
    if (unsent || isWaiting) { if (!same(now, mine)) fail(`shows ${JSON.stringify(now)} and not ${JSON.stringify(mine)}`); }
    else if (same(kind.means(now), store[at])) {
      if (!isNews) older[at].push(...seen[at]);
      [mine, known, seen[at]] = [now, store[at], [store[at]]];
    } else fail(`shows ${JSON.stringify(now)} and not what is stored, ${JSON.stringify(store[at])}`);
    if (says() && !unsent) fail("says it is not saved, which it is or is about to be");
  };
  /** The person does something that makes `made` of the field. `done`: they leave the box with it. */
  const person = async (what: string, made: Made, done: boolean, run: () => void) => {
    const [record, before, stands, sentBefore, saidBefore] = [at as string, mine, last(), queue.length, messages.length];
    const typed = unsent || !same(made, before);
    // "Date only" first saves what is typed, and then goes over just that.
    const over = what !== "Clear" && typed && !unfinished(made) && goesOver(made) && !means(made, stands) && !(what === "Date only" && unsent && means(before, store[record]));
    erased = false;
    log.push(`${record}: ${what}`);
    await act(async () => { run(); await settle(); });
    const sent = queue.slice(sentBefore);
    for (const one of sent) seen[record].push(one.value);
    if (sent.some((one) => one.record !== record)) fail("saved into another record");
    if (unfinished(made) && sent.length > 0) fail(`saved ${JSON.stringify(sent[0].value)} for an unfinished one`);
    // "Date only" first tries again what had failed.
    if (sent.slice(0, -1).some((one) => !same(one.value, kind.means(before)))) fail("saved something else first");
    if (sent.length > 0 && !same(sent[sent.length - 1].value, kind.means(made))) fail(`saved ${JSON.stringify(sent[sent.length - 1].value)} for ${JSON.stringify(made)}`);
    if (sent.length > 0 && what !== "Clear" && same(sent[0].value, stands)) fail("saved what was there already");
    if (over) {
      // It waits until they are done, and then gives way to what is stored.
      if (sent.length > 0) fail(`saved over ${JSON.stringify(store[record])}, which they have not seen`);
      const said = messages.slice(saidBefore);
      if (said.length !== Number(done) || !said.every((message) => message.includes("changed elsewhere while you were typing"))) fail(`said ${JSON.stringify(said)}`);
      unsent = !done;
      mine = done && at === record ? look() : made;
      return;
    }
    if (sent.length > 0) unsent = false;
    // A two-digit year may still be on its way to four, so it waits until they leave the box.
    else if (typed && !unfinished(made) && (done || (kind.atOnce && !made.text.startsWith("00")))) {
      if (!same(kind.means(made), stands)) fail(`did not save ${JSON.stringify(made)}`);
      unsent = false;
    } else unsent = typed;
    mine = done ? { ...made, text: completeYear(made.text) } : made;
    if (at === record) { if (done && unsent && !says()) fail("does not say that it is not saved"); }
    else if ((messages.length > saidBefore) !== unsent) fail(unsent ? "left without a word" : `said without need: ${messages[messages.length - 1]}`);
    else if (unsent) {
      const storedZone = (store[record] as { tz: string } | undefined)?.tz ?? HOME, zone = mine.text && mine.zone && mine.zone !== storedZone ? `, ${mine.zone}` : "";
      const text = made.half ? "" : kind.atOnce ? mine.text.replace("T", " ") + zone : mine.text;
      const [message, copy] = [messages[messages.length - 1], givenBack[givenBack.length - 1]];
      if ((copy ?? "") !== text || message.includes(`: "${text}"`) !== (text !== "")) fail(`gave back ${JSON.stringify(copy)} and not ${JSON.stringify(text)}: ${message}`);
    }
  };
  const go = async (to: string | null) => {
    const move = () => { at = to; show(); };
    if (at) await person(`go to ${to}`, mine, true, move);
    else await act(async () => move());
    unsent = false;
    box = newBox();
    if (!at) return;
    const is = store[at], newest = waiting(at).pop();
    [mine, known] = [look(), waiting(at).some((one) => same(one.value, is)) ? untold : is];
    if (newest && !same(kind.means(mine), newest.value)) fail("came back to older text than was sent");
  };
  const land = async (ok: boolean) => {
    const one = queue[0];
    const newest = waiting(at).pop() === one;
    log.push(`${one.record}: ${JSON.stringify(one.value)} ${ok ? "lands" : "fails"}`);
    if (ok) {
      store[one.record] = kind.tidy ? kind.tidy(one.value) : one.value;
      seen[one.record].push(store[one.record]); // also as the text was tidied
    }
    // The stored value reaches the page first, sometimes well before the answer does.
    await act(async () => { show(); if (dice() < 0.5) await settle(); });
    queue.shift();
    await act(async () => { one.finish(ok); await settle(); });
    if (one.record !== at) return;
    if (ok) known = one.value;
    else if (newest && !one.byButton) unsent = true;
  };

  for (let step = 1; step <= 40; step++) {
    const roll = dice();
    if (!at || roll < 0.08) await go(pick(["a", "b", null].filter((to) => to !== at)));
    else if (roll < 0.28 && queue.length > 0) await land(dice() < 0.65);
    else if (roll < 0.35) {
      const record = pick(["a", "b"]);
      const text = kind.text(5 * step + 1, true);
      store[record] = kind.means({ text, half: false, zone: pick(ZONES), dateOnly: true });
      log.push(`${record}: ${JSON.stringify(store[record])} from elsewhere`);
      await act(async () => { show(); await settle(); });
    } else if (roll < 0.5 && kind.parts) {
      const part = pick(kind.parts);
      await person(`half "${part}"`, { ...mine, text: part, half: true }, false, () => box?.half(part));
    } else if (roll < 0.68) {
      const text = kind.text(step + Math.floor(dice() * 40), mine.dateOnly);
      const made = { ...mine, text, half: false };
      if (box && text === input().value) {
        // No event, as with a half-typed date that is erased: nothing can be saved before they leave the box.
        log.push(`${at}: "${text}", unnoticed`);
        box.whole(text);
        [mine, unsent, erased] = [made, unsent || mine.half, same(kind.means(made), last())];
      } else await person(`type "${text}"`, made, false, () => { if (box) box.whole(text); else fireEvent.change(input(), { target: { value: text } }); });
    } else if (roll < 0.71 && box && kind.atOnce) {
      log.push(`${at}: another window`);
      const before = queue.length;
      await box.leaveWindow();
      if (queue.length > before) fail("saved as the window was left");
    } else if (roll < 0.85) await person("blur", mine, true, () => { fireEvent.blur(input()); });
    else if (roll < 0.9) { if (!find("textarea")) await person("Enter", mine, true, () => { fireEvent.keyDown(input(), { key: "Enter" }); }); }
    else {
      const [select, only] = [find<HTMLSelectElement>("select"), find("[type=checkbox]")];
      const clear = [...container.querySelectorAll("button")].find((button) => button.style.visibility === "visible");
      const which = pick([select, only, clear].filter((one) => !!one));
      if (which && which === select) {
        const zone = pick(ZONES.filter((other) => other !== mine.zone));
        const passed = byKeys && step % 2 ? ZONES.filter((other) => other !== mine.zone && other !== zone) : [];
        await person(`zone ${zone}`, { ...mine, zone }, byKeys, () => {
          if (byKeys) fireEvent.keyDown(select, { key: "ArrowDown" });
          for (const value of [...passed, zone]) fireEvent.change(select, { target: { value } });
          if (byKeys && step % 3) fireEvent.keyDown(select, { key: "Enter" });
          else if (byKeys) fireEvent.blur(select);
        });
      } else if (which && which === only) {
        const text = completeYear(mine.text);
        const stays = unfinished(mine) || (unsent && goesOver(mine) && !means(mine, last())); // that is finished first
        const made = stays ? mine : { ...mine, dateOnly: !mine.dateOnly, text: mine.dateOnly ? text && `${text}T23:59` : text.slice(0, 10) };
        await person("Date only", made, stays, () => { fireEvent.click(only); });
      } else if (which) {
        clearing = true;
        await person("Clear", { ...mine, text: "", half: false, zone: HOME, dateOnly: mine.dateOnly === undefined ? undefined : true }, false, () => { fireEvent.click(which); });
        clearing = false;
      }
    }
    check();
  }
  await go(at === "a" ? "b" : "a");
  while (queue.length > 0) await land(true);
  check();
  // Nothing is left behind that would show over what is stored later.
  for (const record of ["a", "b"]) {
    if (at === record) await go(null);
    store[record] = kind.start;
    await go(record);
    check();
  }
  cleanup();
}

describe("random typing, saving, failing and leaving", () => {
  it.each(Object.keys(kinds))("%s never loses typing without a word", async (name) => {
    for (let seed = 1; seed <= 50; seed++) await play(kinds[name], seed * 7919 + name.length);
  });

  it.each(["DeadlineField", "ZonedTimeField"])("nor does %s when its zone is picked with the keys", async (name) => {
    for (let seed = 1; seed <= 50; seed++) await play(kinds[name], seed * 7919 + name.length, true);
  });

  it.each([
    ["DeadlineField", 726032], ["TextField", 1891319], ["ZonedTimeField", 1543567],
    ["TextField", 2011435], ["NumberField", 2383630], ["TextArea", 2470736],
  ])("nor does it in a play that once went wrong: %s, seed %i", async (name, seed) => {
    await play(kinds[name], seed);
  });
});
