import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { useCloseBeside } from "../ui/useCloseBeside";
import { useMedia } from "../ui/useMedia";
import type { NAV } from "./routes";

/** The pages that this person may see, in their order. On a phone it is a bar with the first few, and the others open above
 * it with "More". On anything wider all of them stand in a column and the button is not there. `current` is the key of the
 * page that is shown. */
export function Menu({ items, current }: { items: typeof NAV; current: string }) {
  // Four do not fit on the narrowest phones.
  const room = useMedia("(max-width: 374px)") ? 3 : 4;
  const [inBar, setInBar] = useState(room);
  const others = items.slice(inBar);
  const isUnderMore = others.some((n) => n.key === current);
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const rest = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const close = () => {
    // What has the focus there goes out of sight, and then nothing would have it.
    if (rest.current?.contains(document.activeElement)) more.current?.focus();
    setOpen(false);
  };
  const press = (e: MouseEvent) => {
    if (open) return close();
    // At once, because a browser gives no focus to what is not on the screen yet.
    flushSync(() => setOpen(true));
    // Without a pointer, so from the keyboard or by a screen reader. The list stands before the button in the document, and Tab
    // would go away from it.
    if (e.detail === 0) rest.current?.querySelector("a")?.focus();
  };
  // The list closes while its links still stand where they were: one that goes over to the bar is a new one there, and the old
  // one takes the focus along with it.
  useLayoutEffect(() => {
    if (room === inBar) return;
    if (open) close();
    setInBar(room);
  }, [room]);
  useCloseBeside(open, nav, close);
  const link = (n: (typeof NAV)[number]) => (
    // A press on the page that is open already changes no address, so the link closes the list itself.
    <a key={n.key} href={`#${n.to}`} className={n.key === current ? "nav-item active" : "nav-item"} aria-current={n.key === current ? "page" : undefined} onClick={open ? close : undefined}>
      {n.label}
    </a>
  );
  return (
    <nav ref={nav} className="nav" aria-label="Main">
      <div className="brand">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 2h2.2v16H3zM6.8 3H18l-3.4 4L18 11H6.8z" /></svg>
        <span>Job Hunt HQ</span>
      </div>
      {items.slice(0, inBar).map(link)}
      <div ref={rest} id="nav-rest" className={open ? "nav-rest open" : "nav-rest"}>{others.map(link)}</div>
      <button ref={more} type="button" className={isUnderMore ? "nav-item nav-more active" : "nav-item nav-more"} aria-current={isUnderMore || undefined} aria-expanded={open} aria-controls="nav-rest" onClick={press}>More</button>
    </nav>
  );
}
