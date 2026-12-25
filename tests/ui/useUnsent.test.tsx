import { describe, it, expect } from "vitest";
import { fireEvent } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { createUnsent, isEnter, UnsentContext, useUnsent } from "../../src/ui/useUnsent";

function Box({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText, send] = useUnsent("note", "");
  return <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (isEnter(e) && text) send(onAdd); }} />;
}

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
