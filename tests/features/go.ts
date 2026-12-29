import { act } from "@testing-library/react";

/** Goes to an address and ends once the page has heard of it, which on a busy machine can be later than the next timer. No news
 * comes of an address that is that one already, as the browser writes it: it makes "%20" of a space. News of another address would
 * end this too soon, so a test that has set one by hand has to wait for the news of that one itself before it calls this. */
export const go = (hash: string): Promise<void> => act(async () => {
  const before = window.location.hash;
  window.location.hash = hash;
  if (window.location.hash === before) return;
  // The news comes in a later task, so nothing is missed.
  await new Promise((resolve) => { window.addEventListener("hashchange", resolve, { once: true }); });
});
