import { act, createEvent, fireEvent } from "@testing-library/react";
import { DateTime } from "luxon";
import { onTestFinished, vi } from "vitest";

type Place = [x: number, y: number];

/** What the clock tells that nobody can set: `performance.now()`, and the time that an event carries. Both go on with the clock of the
 * test, from another day in each, and neither ever goes back. */
let passed = 0, seenAt = 0;
const told = () => {
  const now = Date.now();
  passed += Math.max(0, now - seenAt);
  seenAt = now;
  return passed;
};
/** When an event was made that was not heard at once. */
const madeAt = new WeakMap<Event, number>();
/** One that was made so many ms before the page hears of it. Only in a test that has its time from here. */
export const madeBefore = <E extends Event>(ms: number, event: E): E => {
  madeAt.set(event, performance.now() - ms);
  return event;
};

/** What tells of a pointer. jsdom has no PointerEvent. `made`: when, if the page did not hear of it at once. `pointerId`: only where two
 * are down at once. */
const point = (type: string) => (el: Element, pointerType: string, made?: number, [clientX, clientY]: Place = [NaN, NaN], pointerId?: number) => {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerType, clientX, clientY, pointerId });
  if (made !== undefined) madeAt.set(event, made);
  return fireEvent(el, event);
};
/** It goes down, comes up again, or is taken by the browser for itself, as it does to scroll. */
export const down = point("pointerdown"), lift = point("pointerup"), take = point("pointercancel");
/** `late`: for how long a page that hangs has not heard of it yet. */
const press = (pointerType: string, el: Element, detail: number, [clientX, clientY]: Place, late = 0) => act(async () => {
  const made = late ? performance.now() - late : undefined;
  for (const tell of [down, lift]) tell(el, pointerType, made, [clientX, clientY]);
  for (const make of [createEvent.mouseDown, createEvent.click]) {
    const event = make(el, { detail, clientX, clientY });
    if (made !== undefined) madeAt.set(event, made);
    fireEvent(el, event);
  }
});

/** One click of the mouse, which the browser counts as the `nth` of a row. */
export const click = (el: Element, nth = 1) => press("mouse", el, nth, [0, 0]);
/** One tap of a finger, or of a pen, at that place, which the browser counts as the `nth` of a row. `late`: heard so many ms after it was
 * made. Only in a test that has its clock from here. */
export const tap = (el: Element, at: Place = [0, 0], nth = 1, kind: "touch" | "pen" = "touch", late = 0) => press(kind, el, nth, at, late);
/** The ways in which browsers count quick taps at one place, as measured: 1 1 1 1 in WebKit. In Chromium 1 2 1 2 or 1 2 3 1, by its
 * settings, and 1 1 1 1 where what was tapped has gone. `nth`: the count that comes with the tap of this index. */
export const COUNTINGS = [1, 2, 3].map((upTo) => ({ upTo, nth: (index: number) => (index % upTo) + 1 }));

/** Where a page asks for that time, and what stands there by itself. */
const ASKED = ([[performance, "now"], [Event.prototype, "timeStamp"]] as const).map(([on, name]) => ({ on, name, own: Object.getOwnPropertyDescriptor(on, name) }));
/** Until the test is over, `performance.now()` and the time that an event carries go on with the clock of the test, which starts at
 * `from`. jsdom gives an event the time of day, and Vitest leaves the other one as it is. All that was before is a day ago by then: what
 * came, went, moved or was stopped last, and when, is remembered from test to test. No spy does this: one keeps each event that it was
 * asked about, and with that each page that was left. */
export function ownTime(from: number) {
  passed += 86_400_000;
  seenAt = from;
  Object.defineProperty(performance, "now", { configurable: true, value: told });
  Object.defineProperty(Event.prototype, "timeStamp", { configurable: true, get(this: Event) { return madeAt.get(this) ?? told(); } });
  onTestFinished(() => { for (const { on, name, own } of ASKED) if (own) Object.defineProperty(on, name, own); else Reflect.deleteProperty(on, name); });
}
let days = 0;
/** The same time of a later day, each time another one. For the clock with which a test goes on, and nothing asks for the time before
 * that. */
export function later(when: DateTime): DateTime {
  const then = when.plus({ days: ++days });
  ownTime(then.toMillis());
  return then;
}
/** Sets the clock of the computer back by an hour. The time that nobody can set goes on from where it was. */
export function setBack() {
  told();
  vi.setSystemTime(Date.now() - 3_600_000);
  told();
}
/** Starts a clock that stands still until the test lets time pass, and ends with the test. */
export function ownClock() {
  vi.useFakeTimers({ now: later(DateTime.utc(2026, 12, 25)).toMillis() });
  onTestFinished(() => { vi.useRealTimers(); });
}
