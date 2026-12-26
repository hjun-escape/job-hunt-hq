import { useEffect, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aSecondLater, pressEverything } from "./pressEverything";

/** What must not happen. */
const write = vi.fn();
afterEach(() => { write.mockClear(); });

/** Walks over a page with this on it. Returns what wrote, in the order in which it was tried. */
async function found(screen: ReactNode) {
  const names: string[] = [];
  const open = async () => { cleanup(); render(<>{screen}</>); };
  await pressEverything([{ name: "page", open }], (what) => { for (const _ of write.mock.calls.splice(0)) names.push(what); });
  return names;
}

const onKey = (key: string) => (e: KeyboardEvent) => { if (e.key === key) write(); };
/** Writes only for something inside the element that listens. */
const onTarget = (inside: string) => (e: MouseEvent | KeyboardEvent) => { if ((e.target as Element).closest(inside)) write(); };

/** Shows more once it is pressed. */
function Opens({ by = "div", children }: { by?: "div" | "button"; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const By = by;
  return <><By onClick={() => setOpen(true)}>More</By>{open ? children : null}</>;
}
/** Asks in its own place before it writes. */
function Asks() {
  const [sure, setSure] = useState(false);
  return <span onClick={() => (sure ? write() : setSure(true))}>{sure ? "Sure?" : "Reject"}</span>;
}
/** Is told apart from before only by what `armed` gives it once it was pressed. */
function Arms({ armed }: { armed: HTMLAttributes<HTMLElement> }) {
  const [isArmed, arm] = useState(false);
  return <span {...(isArmed ? armed : { onClick: () => arm(true) })}>Clear notes</span>;
}
/** A list with a record that opens in a drawer over it, and what else stands on the page while it is open. */
function List({ below }: { below: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p onClick={() => setOpen(true)}>Fernway</p>
      {open ? <><section>{below}</section><div><aside role="dialog" onClick={(e) => e.stopPropagation()}>Notes</aside></div></> : null}
    </>
  );
}
/** Two things that take each other's place for ever. */
function Turns() {
  const [open, setOpen] = useState(false);
  return open ? <p onClick={() => setOpen(false)}>Less</p> : <div onClick={() => setOpen(true)}>More</div>;
}
/** Is something new after every press. */
function Counts() {
  const [n, setN] = useState(0);
  return <span onClick={() => setN(n + 1)}>{n}</span>;
}
/** A key that works wherever the focus is. */
function Shortcut() {
  useEffect(() => {
    const listen = (e: globalThis.KeyboardEvent) => { if (e.key === "Delete") write(); };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
  return <p onClick={() => {}}>One</p>;
}

describe("a walk over everything that can be pressed", () => {
  it.each(["Enter", "Delete", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])("finds a card that writes on %s", async (key) => {
    expect(await found(<article tabIndex={0} onKeyDown={onKey(key)}>One</article>)).toEqual([`page: article One, ${key}`]);
  });

  it("finds a key that the whole window listens to", async () => {
    expect(await found(<Shortcut />)).toEqual(["page: body One, Delete"]);
  });

  it("finds a parent that writes for something inside it", async () => {
    expect(await found(<div onClick={onTarget("p")}><h3>Title</h3><p>One <b>two</b></p></div>)).toEqual(["page: p One two, pressed", "page: b two, pressed"]);
    expect(await found(<ul onMouseDown={onTarget("li")}><li>One</li></ul>)).toEqual(["page: li One, mouse down"]);
  });

  it("finds a parent that writes on a key in something that can have the focus", async () => {
    const inside = <><p>One</p><label htmlFor="skill">Skill</label><input id="skill" readOnly value="Go" /><button type="button">Edit</button></>;
    expect(await found(<div onKeyDown={(e) => { if (e.key === "Delete" && e.target !== e.currentTarget) write(); }}>{inside}</div>)).toEqual(["page: input Skill, Delete", "page: button Edit, Delete"]);
  });

  it("finds what comes up by a press, and what comes up by that", async () => {
    const mistake = <span onClick={write}>Tidy up</span>;
    expect(await found(<Opens>{mistake}</Opens>)).toEqual(["page: div More, pressed: span Tidy up, pressed"]);
    expect(await found(<Opens by="button">{mistake}</Opens>)).toEqual(["page: button More, pressed: span Tidy up, pressed"]);
    expect(await found(<Opens><Opens>{mistake}</Opens></Opens>)).toEqual(["page: div More, pressed: div More, pressed: span Tidy up, pressed"]);
    expect(await found(<Opens><ul onKeyDown={onKey("Delete")}><li>One</li></ul></Opens>)).toEqual(["page: div More, pressed: ul One, Delete"]);
  });

  it("finds what comes up behind a link", async () => {
    function Page() {
      const [hash, setHash] = useState("");
      useEffect(() => {
        const listen = () => setHash(window.location.hash);
        window.addEventListener("hashchange", listen);
        return () => window.removeEventListener("hashchange", listen);
      }, []);
      return hash === "#/one" ? <span onClick={write}>Tidy up</span> : <a href="#/one">One</a>;
    }
    window.location.hash = "";
    const names: string[] = [];
    const open = async () => { cleanup(); window.history.replaceState(null, "", "#/"); render(<Page />); };
    await pressEverything([{ name: "page", open }], (what) => { for (const _ of write.mock.calls.splice(0)) names.push(what); });
    expect(names).toEqual(["page: a One, pressed: span Tidy up, pressed"]);
  });

  it("finds what asks first, in the same place", async () => {
    expect(await found(<Asks />)).toEqual(["page: span Reject, pressed: span Sure?, pressed"]);
  });

  it("finds what asks first and looks or listens differently then, with the same words in the same place", async () => {
    const twice = ["page: span Clear notes, pressed: span Clear notes, pressed"];
    expect(await found(<Arms armed={{ className: "armed", onClick: () => write() }} />)).toEqual(twice);
    expect(await found(<Arms armed={{ onClick: () => write() }} />)).toEqual(twice);
    expect(await found(<Arms armed={{ onDoubleClick: () => write() }} />)).toEqual(["page: span Clear notes, pressed: span Clear notes, pressed twice"]);
  });

  it("finds a key in something that only a press gives the focus to", async () => {
    const line = <div onKeyDown={(e) => { if (e.key === "Delete" && e.target !== e.currentTarget) write(); }}><p tabIndex={-1}>One</p><b>Two</b></div>;
    expect(await found(line)).toEqual(["page: p One, Delete"]);
  });

  it("finds what stands below an open drawer, which the stop for the drawer leaves out", async () => {
    const names: string[] = [];
    const open = async () => { cleanup(); render(<List below={<b onClick={write}>Rename</b>} />); };
    const openDrawer = async () => { await open(); fireEvent.click(screen.getByText("Fernway")); };
    await pressEverything([{ name: "list", open }, { name: "drawer", open: openDrawer, inDrawer: true }], (what) => { for (const _ of write.mock.calls.splice(0)) names.push(what); });
    expect(names).toEqual(["list: p Fernway, pressed: b Rename, pressed"]);
  });

  it("finds a write that waits, a second after the last step", async () => {
    const waits = <span onClick={() => { setTimeout(write, 400); }}>Tidy up</span>;
    expect(await found(waits)).toEqual([]);
    const names: string[] = [];
    await aSecondLater((what) => { for (const _ of write.mock.calls.splice(0)) names.push(what); });
    expect(names).toEqual(["a second after the last step"]);
  });

  it("finds nothing where nothing writes, and comes to an end", async () => {
    expect(await found(<><Turns /><a href="#/">Home</a></>)).toEqual([]);
    await expect(found(<Counts />)).rejects.toThrow("something new comes up after every press");
  });

  it("leaves alone what is switched off, as a browser does", async () => {
    const off = <><button type="button" disabled onClick={write}>Delete <b>it</b></button><input disabled aria-label="Name" onKeyDown={write} /></>;
    expect(await found(<div onClick={onTarget("button")} onKeyDown={onTarget("input")}>{off}</div>)).toEqual([]);
  });
});
