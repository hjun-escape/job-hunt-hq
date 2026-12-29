/** What was to get the focus while something still lay over the page. The last thing to go from there gives it back. */
let owed: HTMLElement | null = null;

/** Whether a record or a question lies over it. */
export const isBelow = (el: Element) => el.closest("[inert]") !== null;
/** Whether nothing on the page has the focus. In Safari a press on a link or a button gives it to `page`, which is around it. */
const hasNone = (page: Element) => [null, document.body, page].includes(document.activeElement as HTMLElement | null);

/** The heading of a page, which says where one is. */
const HEADING = "h1, h2";
/** The heading of `part`, or else `part` itself. It can take the focus, but Tab does not stop there. */
export function titleOf(part: HTMLElement, which = HEADING): HTMLElement {
  const title = part.querySelector<HTMLElement>(which) ?? part;
  title.tabIndex = -1;
  return title;
}

/** Gives the focus back to what had it before a record or a question came, `before`. When that takes none, the record that is
 * still open gets it, or else the page: with the focus nowhere, a keyboard or a screen reader would start again at the top. When it
 * has left the page, the heading gets it in place of the page. */
export function giveFocusBack(before: Element | null) {
  const page = document.getElementById("main");
  // A record that is gone can still say that it was out of reach. A press in Safari gives the focus to the page around what is
  // pressed, which says nothing.
  const back = before instanceof HTMLElement && before.isConnected && before !== page ? before : null;
  if (back && isBelow(back)) owed = back;
  const isCovered = !!page && isBelow(page), hasLeft = [before, owed].some((el) => el?.isConnected === false);
  const instead = isCovered ? [...document.querySelectorAll<HTMLElement>(".drawer")].slice(-1) : [owed, page && hasLeft ? titleOf(page) : page];
  for (const el of [back, ...instead]) {
    // A browser gives no focus to anything inert.
    if (!el || isBelow(el)) continue;
    // Something else can have it by now: when a question goes together with its record, both of them give it back.
    if (el !== back && document.activeElement !== null && document.activeElement !== document.body) break;
    // The page is longer than the window, and stays where the person has scrolled to. So it does for its heading and for a record,
    // which Tab does not stop at either.
    el.focus({ preventScroll: el !== back && el.tabIndex < 0 });
  }
  if (!isCovered) owed = null;
}

/** Gives the focus to `had`, which had it when the person was on this page last, or in the record that is open on it. Where that has left
 * its list, `had` is the next one there, or with none left the heading above the list. Where there is no `had`, or it takes none, the
 * heading of the page gets it, unless something still has it that did not go with the last page. After a link that heading gets it in
 * any case: a record that went with the last page can have given it back to a button that is on every page. While a record lies over
 * the page, the last thing to go from there gives it to `opener`, which had opened it or is the next one there, or else to the heading. */
export function focusPage(page: HTMLElement, isByLink: boolean, had?: HTMLElement, opener?: HTMLElement) {
  const heading = titleOf(page);
  had?.focus({ preventScroll: true });
  if (isBelow(page)) {
    if (isByLink || !owed?.isConnected) owed = opener ?? heading;
  } else if (isByLink || hasNone(page)) heading.focus({ preventScroll: true });
}

/** Once a record was closed on its page. What opened it has the focus again by now, if it still stands there. Else `next` gets it, which
 * is where Back would lead. The page stays where the person has scrolled to. */
export function goOnAfterRecord(page: HTMLElement, next: HTMLElement | undefined) {
  if (hasNone(page) || document.activeElement === page.querySelector(HEADING)) next?.focus({ preventScroll: true });
}

/** Once the page shows something else, such as the board in place of the table. Its heading gets the focus if what had it has gone. */
export function goOnInView(page: HTMLElement) {
  if ([null, document.body].includes(document.activeElement as HTMLElement | null)) titleOf(page).focus({ preventScroll: true });
}
