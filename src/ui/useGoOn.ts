import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { giveFocusBack } from "./giveFocusBack";

/** What can have the focus in an entry of a list. */
const CONTROLS = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";

interface Next {
  /** What finds the entry around the button, such as "li". The one that stands in its place then gets the focus. */
  entry?: string;
  /** What gets it where no entry follows, or a selector of it: the box that adds one. */
  add?: Element | null | string;
}

/** The one that the selector finds nearest to `el`. */
function nearest(el: Element, selector: string): Element | null {
  for (let around = el.parentElement; around; around = around.parentElement) {
    const found = around.querySelector(selector);
    if (found) return found;
  }
  return null;
}

/** For a button that takes itself away with its entry, hides itself or switches itself off, such as Remove. Call what this gives with
 * the press. Once the button is gone the focus goes on in the same list, or else with what is over the page or the page itself. With
 * the focus nowhere, a keyboard or a screen reader would start again at the top. Only for a press without a pointer: on a phone, a box
 * that gets the focus brings the keyboard up. The one who calls this has to be drawn again as the entry goes, and to stay. */
export function useGoOn(): (e: MouseEvent<HTMLButtonElement>, next?: Next) => void {
  const pressed = useRef<{ button: HTMLButtonElement; goOn: () => void }>(undefined);
  useLayoutEffect(() => {
    if (!pressed.current) return;
    const { button, goOn } = pressed.current, focused = document.activeElement;
    const isGone = !button.isConnected || button.disabled || button.style.visibility === "hidden";
    if (!isGone && focused === button) return; // the save is on its way, or was refused
    pressed.current = undefined;
    if (isGone && [button, document.body, null].includes(focused as HTMLElement | null)) goOn();
  });
  return ({ detail, currentTarget: button }, { entry, add } = {}) => {
    if (detail > 0 || document.activeElement !== button) return;
    const own = entry ? button.closest(entry) : null, list = own?.parentElement, place = own && list ? [...list.children].indexOf(own) : -1;
    const box = typeof add === "string" ? nearest(button, add) : add;
    pressed.current = {
      button,
      goOn: () => {
        const following = list?.isConnected ? list.children[place] : undefined;
        const control = following?.matches(CONTROLS) ? following : following?.querySelector(CONTROLS) ?? box;
        if (control instanceof HTMLElement && control.isConnected) control.focus();
        else giveFocusBack(button);
      },
    };
  };
}
