import { describe, it, expect, afterEach } from "vitest";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { fireEvent } from "@testing-library/react";
import { NumberField, TextArea, TextField } from "../../src/ui/fields";

// `render` of the testing library only comes back once the effects of a new field have run. A browser shows
// the field before that, so these tests draw as the app does, and get the box as soon as it is on the page.

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const host = document.createElement("div");
let root: Root | null = null;
afterEach(async () => {
  root?.unmount();
  await late();
  host.remove();
  env.IS_REACT_ACT_ENVIRONMENT = true;
});

function draw(field: ReactNode): Promise<HTMLInputElement> {
  env.IS_REACT_ACT_ENVIRONMENT = false;
  document.body.append(host);
  const box = new Promise<HTMLInputElement>((found) => {
    const watcher = new MutationObserver(() => {
      const input = host.querySelector<HTMLInputElement>("input, textarea");
      if (input) { watcher.disconnect(); found(input); }
    });
    watcher.observe(host, { childList: true, subtree: true });
  });
  root = createRoot(host);
  root.render(field);
  return box;
}
/** Long enough for all that React still has to do. */
const late = () => new Promise((done) => { setTimeout(done, 50); });

type Save = (value: unknown) => void;
const kinds: [string, (save: Save) => ReactNode, string, unknown][] = [
  ["NumberField", (save) => <NumberField label="Team" value={7} onCommit={save} />, "10", 10],
  ["TextField", (save) => <TextField label="Team" value="old" onCommit={save} />, "new", "new"],
  ["TextArea", (save) => <TextArea label="Team" value="old" onCommit={save} />, "new", "new"],
];

describe.each(kinds)("%s", (_name, field, typed, stored) => {
  it.each(["the moment the box appears", "a little later"])("keeps and saves what is typed %s", async (when) => {
    const saved: unknown[] = [];
    const box = await draw(field((value) => { saved.push(value); }));
    if (when === "a little later") await late();
    fireEvent.change(box, { target: { value: typed } });
    await late();
    expect(box.value).toBe(typed);
    fireEvent.blur(box);
    expect(saved).toEqual([stored]);
  });
});
