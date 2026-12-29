import { afterEach, beforeEach, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { useRoute } from "../../src/app/router";
import { go } from "./go";

/** A page that shows its address. */
const Page = () => <main>{useRoute().path}</main>;
const shown = () => document.querySelector("main")?.textContent;

/** Holds the news of an address back for 50 ms, as a busy machine does. */
const late = (event: HashChangeEvent) => {
  if (!event.isTrusted) return; // the one that comes later
  event.stopImmediatePropagation();
  setTimeout(() => window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: event.oldURL, newURL: event.newURL })), 50);
};
beforeEach(() => window.addEventListener("hashchange", late));
afterEach(() => window.removeEventListener("hashchange", late));

it("goes to an address and waits until the page shows it, however late the page hears of it", async () => {
  render(<Page />);
  for (const page of ["/prep", "/applications/app_1", "/prep"]) {
    await go(`#${page}`);
    expect(shown()).toBe(page);
  }
});

// The browser writes a space and a letter of another script in its own way.
it.each(["#/prep", "#/answers?q=two words", "#/answers?q=이력서"])("does not wait for an address that is that one already: %s", async (hash) => {
  render(<Page />);
  await go(hash);
  await go(hash);
  expect(shown()).toBe(hash.slice(1).split("?")[0]);
});
