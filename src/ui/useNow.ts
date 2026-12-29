import { useMemo, useSyncExternalStore } from "react";
import { DateTime } from "luxon";

const MINUTE = 60_000;
const minuteNow = (): number => Math.floor(Date.now() / MINUTE);

/** Asks for the time at each full minute, and when the window comes back: no timer runs while the computer sleeps, and in
 * a window that nobody sees it can be late. */
function onNewMinute(changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => { timer = setTimeout(wake, MINUTE - (Date.now() % MINUTE)); };
  const wake = () => {
    clearTimeout(timer);
    wait();
    changed();
  };
  wait();
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
  };
}

/** The start of the current minute, in a page that stays open. All who ask within one minute get the same time. */
export function useNow(): DateTime {
  const minute = useSyncExternalStore(onNewMinute, minuteNow);
  return useMemo(() => DateTime.fromMillis(minute * MINUTE, { zone: "utc" }), [minute]);
}
