import { describe, it, expect } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { createUnsent, isEnter, UnsentContext, useUnsent } from "../../src/ui/useUnsent";

function Box({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText, send] = useUnsent("note", "");
  return <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (isEnter(e) && text) send(onAdd); }} />;
}

describe("what was typed for something that is deleted or replaced", () => {
  const text = (value: string, at: number) => ({ value, waiting: [], at });

  it("is forgotten where that is done, and kept where it is not", async () => {
    const unsent = createUnsent();
    const names = ["/a note", "/ab note", "/b note"];
    for (const name of names) unsent.write(name, text("old", unsent.now()));
    let finish: (count: number) => void = () => {};
    unsent.erase(["/a", "/b"], new Promise((resolve) => { finish = resolve; }));
    unsent.write("/a tag", text("typed since", unsent.now()));
    const again: string[] = [];
    const waits = [...names, "/a tag"].map((name) => unsent.waits(name, unsent.read(name)!.at, () => again.push(name)));
    expect(waits).toEqual([true, false, true, false]);
    await act(async () => finish(1));
    expect([...names, "/a tag"].map((name) => unsent.read(name)?.value)).toEqual([undefined, "old", "old", "typed since"]);
    expect(again).toEqual(["/a note", "/b note"]);
  });
});

describe("useUnsent", () => {
  it("shows and sends what is typed the moment the box appears", async () => {
    const added: string[] = [];
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const shown = await new Promise<string>((resolve) => {
      // Runs right after React has put the box on the page, and before the box's effects have run.
      new MutationObserver((_, observer) => {
        const input = host.querySelector("input");
        if (!input) return;
        observer.disconnect();
        fireEvent.change(input, { target: { value: "first" } });
        const value = input.value;
        fireEvent.keyDown(input, { key: "Enter" });
        resolve(value);
      }).observe(host, { childList: true });
      root.render(<UnsentContext value={createUnsent()}><Box onAdd={(text) => { added.push(text); }} /></UnsentContext>);
    });
    expect(shown).toBe("first");
    expect(added).toEqual(["first"]);
    root.unmount();
    host.remove();
  });
});
