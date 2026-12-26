import { act, fireEvent } from "@testing-library/react";

/** A screen that can be opened. A drawer is looked at without the page below it. */
export interface Stop { name: string; open: () => Promise<void>; inDrawer?: boolean }

/** Lets every answer that needs no real time arrive, and shows it. */
export const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

/** Waits for what waits itself, such as a text that is stored once the typing has stopped, and checks once more. */
export async function aSecondLater(check: (what: string) => void): Promise<void> {
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 1000); }); });
  check("a second after the last step");
}

/** What a person can do to an element, and the name in the code of what listens to it. */
const WAYS: [how: string, on: string, go: (el: Element) => void][] = [
  ["pointer down", "onPointerDown", (el) => fireEvent.pointerDown(el)],
  ["mouse down", "onMouseDown", (el) => fireEvent.mouseDown(el)],
  ["pressed", "onClick", (el) => fireEvent.click(el)],
  ["pressed twice", "onDoubleClick", (el) => fireEvent.doubleClick(el)],
  ...["Enter", "Space", "Delete", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]
    .map((key): typeof WAYS[number] => [key, "onKeyDown", (el) => fireEvent.keyDown(el, { key: key === "Space" ? " " : key })]),
  ["typed in and left", "contenteditable", (el) => { fireEvent.input(el, { target: { textContent: "Tidewater" } }); fireEvent.blur(el); }],
];
const LISTENERS = ["onPointerDown", "onMouseDown", "onClick", "onDoubleClick", "onKeyDown"];

/** Everything on the page, each with what it was given in the code, such as `onClick`. React keeps that on the element,
 * under a name of its own. */
function everything(): { el: HTMLElement; props: Record<string, unknown> }[] {
  const all = [document.body, ...document.body.querySelectorAll<HTMLElement>("*")];
  let name: string | undefined;
  for (const el of all) if ((name = Object.keys(el).find((key) => key.startsWith("__reactProps$")))) break;
  if (!name) throw new Error("No element has a key that starts with __reactProps$. React must call it something else now, and without it this walk sees nothing.");
  return all.map((el) => ({ el, props: (el as unknown as Record<string, Record<string, unknown>>)[name] ?? {} }));
}
/** What listens to an element itself, as it is written. A function that is written in its place is another one each time
 * the screen is drawn, and still does the same. */
const written = (props: Record<string, unknown>) => LISTENERS.filter((on) => props[on]).map((on) => `${on}=${String(props[on])}`).join(" ");

interface Target {
  el: Element;
  /** What it hears: the names in the code. */
  hears: string[];
  /** All that listens to it, itself and around it, as it is written. */
  heard: string;
}
/** Everything on the screen that is worth a try: what listens itself, and what stands inside something that listens and
 * so hears of it too. */
function targets(): Target[] {
  const NOTHING = { hears: [] as string[], heard: "" };
  const inside = new Map<Element | null, typeof NOTHING>();
  return everything().map(({ el, props }) => {
    const own = LISTENERS.filter((on) => props[on] || (on === "onClick" && el.matches("a[href]")));
    const around = inside.get(el.parentElement) ?? NOTHING;
    // A browser tells nobody of a press on a control that is switched off, or on what is in it.
    const isOff = el.matches("button:disabled, input:disabled, select:disabled, textarea:disabled");
    const heard = own.length ? `${around.heard} ${written(props)}` : around.heard;
    inside.set(el, isOff ? NOTHING : { hears: [...around.hears, ...own], heard });
    if (isOff) return { el, ...NOTHING };
    // Where nothing has the focus a key goes to the page itself, and there the whole window can listen.
    if (el === document.body) return { el, hears: LISTENERS, heard };
    const canWrite = el.matches("[contenteditable]");
    // With any tabindex a press gives it the focus, also where Tab passes over it.
    const hasFocus = el.tabIndex >= 0 || el.hasAttribute("tabindex") || canWrite;
    return { el, hears: [...own, ...around.hears.filter((on) => on !== "onKeyDown" || hasFocus), ...(canWrite ? ["contenteditable"] : [])], heard };
  }).filter(({ hears }) => hears.length);
}

/** Does it and waits for what comes of it. A link changes the address at once, and the app hears of that only later. */
async function use(el: Element, go: (el: Element) => void): Promise<void> {
  const from = window.location.hash;
  const arrived = new Promise<unknown>((resolve) => { window.addEventListener("hashchange", resolve, { once: true }); });
  go(el);
  await settle();
  if (window.location.hash === from) return;
  await act(async () => { await arrived; });
  await settle();
}

/** Without the ids, which React counts up each time something is shown. */
const plain = (html: string) => html.replace(/ (id|for|list|aria-(controls|labelledby|describedby))="[^"]*"/g, "");
/** The screen with its address, to compare it with another one. */
export const snapshot = () => window.location.hash + plain(document.body.innerHTML);
/** The same with all that listens, which cannot be seen. */
const whole = () => snapshot() + everything().map(({ props }) => written(props)).join("\n");
/** The words and attributes of the element itself, without what is in it, and what listens to it. */
const stateOf = ({ el, hears, heard }: Target) => [
  ...[...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent),
  plain((el.cloneNode(false) as Element).outerHTML), hears, heard,
].join("\n");
/** What an element and all in it looks like, its exact place on the screen, and what listens to it. */
function looks({ el, heard }: Target): string {
  const place: number[] = [];
  for (let at = el; at.parentElement; at = at.parentElement) place.push([...at.parentElement.children].indexOf(at));
  return `${place} ${plain(el.outerHTML)} ${heard}`;
}
const nameOf = (el: Element) => `${el.tagName.toLowerCase()} ${(el.getAttribute("aria-label") ?? ((el as HTMLInputElement).labels?.[0] ?? el).textContent ?? "").slice(0, 80)}`;

/** Does to everything on the screen what is in `WAYS`, whatever it is called and however it looks, and then to whatever
 * that brings up or changes. After each step it calls `check` with the way that led there. Returns the kinds of elements
 * that it tried.
 *
 * It does not try what else a page can listen to, so a change that hangs on one of these passes unnoticed:
 * onMouseUp, onPointerUp, onKeyUp, onFocus, onDrop, onPaste, onContextMenu, a handler whose name ends in Capture, what
 * `addEventListener` was told on one element, and the keys that are not in `WAYS`, such as letters, digits, Escape, Home
 * and End, or any key with Shift, Ctrl, Alt or Cmd. Nor does it do the same thing twice where the first time changed
 * neither what is on the screen nor what listens there. */
export async function pressEverything(stops: Stop[], check: (what: string) => void): Promise<string[]> {
  const kinds = new Set<string>();
  /** The numbers of the targets that a stop walks: of a drawer only what is in it, and the ground around it. */
  const shownBy = ({ inDrawer }: Stop, all: Target[]) => {
    const root = inDrawer ? document.querySelector('[role="dialog"]')!.parentElement! : document.body;
    return all.flatMap(({ el }, n) => (el === document.body || root.contains(el) ? [n] : []));
  };
  /** What had its turn already, or will have it because a stop walks it. */
  const known = new Set<string>();
  for (const stop of stops) {
    await stop.open();
    const all = targets();
    for (const n of shownBy(stop, all)) known.add(looks(all[n]));
  }

  /** Tries the targets with these numbers. `reach` brings the screen up again as it is now. */
  const walk = async (name: string, reach: () => Promise<void>, these: number[], deep = 0) => {
    const look = () => { const all = targets(); return { all, states: new Map(all.map((one) => [one.el, stateOf(one)])), screen: whole() }; };
    let before = look();
    const names = new Map(these.map((i) => [i, nameOf(before.all[i].el)]));
    let isUsed = false;
    for (const i of these) {
      for (const [how, on, go] of WAYS) {
        if (isUsed) {
          await reach();
          before = look();
          isUsed = false;
          if (!before.all[i] || nameOf(before.all[i].el) !== names.get(i)) throw new Error(`${name}: ${names.get(i)} is not there when the screen is opened again`);
        }
        const { el, hears } = before.all[i];
        if (!hears.includes(on)) continue;
        kinds.add(el.tagName);
        const what = `${name}: ${names.get(i)}, ${how}`;
        await use(el, go);
        check(what);
        if (whole() === before.screen) continue;
        isUsed = true;
        const now = targets();
        const fresh = now.flatMap((one, n) => (before.states.get(one.el) === stateOf(one) || known.has(looks(one)) ? [] : [n]));
        if (!fresh.length) continue;
        if (deep === 3) throw new Error(`${what}: something new comes up after every press. Make it a stop of its own.`);
        for (const n of fresh) known.add(looks(now[n]));
        await walk(what, async () => { await reach(); await use(targets()[i].el, go); }, fresh, deep + 1);
      }
    }
  };
  for (const stop of stops) {
    await stop.open();
    await walk(stop.name, stop.open, shownBy(stop, targets()));
  }
  return [...kinds];
}
