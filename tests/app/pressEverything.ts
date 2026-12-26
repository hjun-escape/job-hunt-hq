import { act, fireEvent } from "@testing-library/react";

/** A screen that can be opened. A drawer is looked at without the page below it. */
export interface Stop { name: string; open: () => Promise<void>; inDrawer?: boolean }

/** Lets every answer that needs no real time arrive, and shows it. */
export const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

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

/** What an element was given in the code, such as `onClick`. React keeps it on the element, under a name of its own. */
const propsOf = (el: Element): Record<string, unknown> | undefined => {
  const name = Object.keys(el).find((key) => key.startsWith("__reactProps$"));
  return name ? (el as unknown as Record<string, Record<string, unknown>>)[name] : undefined;
};

interface Target { el: Element; hears: string[] }
/** Everything on the screen that is worth a try: what listens itself, and what stands inside something that listens and
 * so hears of it too. */
function targets(): Target[] {
  const inside = new Map<Element | null, string[]>();
  const all = [document.body, ...document.body.querySelectorAll<HTMLElement>("*")];
  if (!all.some(propsOf)) throw new Error("No element has a key that starts with __reactProps$. React must call it something else now, and without it this walk sees nothing.");
  return all.map((el) => {
    const props = propsOf(el);
    const own = LISTENERS.filter((on) => props?.[on] || (on === "onClick" && el.matches("a[href]")));
    const around = inside.get(el.parentElement) ?? [];
    // A browser tells nobody of a press on a control that is switched off, or on what is in it.
    const isOff = el.matches("button:disabled, input:disabled, select:disabled, textarea:disabled");
    inside.set(el, isOff ? [] : [...around, ...own]);
    if (isOff) return { el, hears: [] };
    // Where nothing has the focus a key goes to the page itself, and there the whole window can listen.
    if (el === document.body) return { el, hears: LISTENERS };
    const canWrite = el.matches("[contenteditable]");
    const hasFocus = el.tabIndex >= 0 || canWrite;
    return { el, hears: [...own, ...around.filter((on) => on !== "onKeyDown" || hasFocus), ...(canWrite ? ["contenteditable"] : [])] };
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
const ownText = (el: Element) => [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join("");
/** What an element looks like, and its exact place on the screen. */
function looks(el: Element): string {
  const place: number[] = [];
  for (let at = el; at.parentElement; at = at.parentElement) place.push([...at.parentElement.children].indexOf(at));
  return `${place} ${plain(el.outerHTML)}`;
}
const nameOf = (el: Element) => `${el.tagName.toLowerCase()} ${(el.getAttribute("aria-label") ?? ((el as HTMLInputElement).labels?.[0] ?? el).textContent ?? "").slice(0, 80)}`;

/** Does to everything what a person could do to it with the mouse or with a key, whatever it is called and however it
 * looks, and then to whatever that brings up. After each step it calls `check` with the way that led there.
 * Returns the kinds of elements that it tried. */
export async function pressEverything(stops: Stop[], check: (what: string) => void): Promise<string[]> {
  const kinds = new Set<string>();
  /** What had its turn already, or will have it because a stop shows it by itself. */
  const known = new Set<string>();
  for (const stop of stops) {
    await stop.open();
    for (const { el } of targets()) known.add(looks(el));
  }

  /** Tries the targets with these numbers. `reach` brings the screen up again as it is now. */
  const walk = async (name: string, reach: () => Promise<void>, these: number[], deep = 0) => {
    const look = () => { const all = targets(); return { all, texts: new Map(all.map(({ el }) => [el, ownText(el)])), html: snapshot() }; };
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
        if (snapshot() === before.html) continue;
        isUsed = true;
        const now = targets().map((one) => one.el);
        const fresh = now.flatMap((one, n) => (before.texts.get(one) === ownText(one) || known.has(looks(one)) ? [] : [n]));
        if (!fresh.length) continue;
        if (deep === 3) throw new Error(`${what}: something new comes up after every press. Make it a stop of its own.`);
        for (const n of fresh) known.add(looks(now[n]));
        await walk(what, async () => { await reach(); await use(targets()[i].el, go); }, fresh, deep + 1);
      }
    }
  };
  for (const stop of stops) {
    await stop.open();
    const root = stop.inDrawer ? document.querySelector('[role="dialog"]')!.parentElement! : document.body;
    await walk(stop.name, stop.open, targets().flatMap(({ el }, n) => (el === document.body || root.contains(el) ? [n] : [])));
  }
  return [...kinds];
}
