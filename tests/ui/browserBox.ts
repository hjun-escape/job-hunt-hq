import { act, fireEvent } from "@testing-library/react";

const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value") as Required<PropertyDescriptor>;

/** jsdom has no half-typed state, so this gives a date or number box the one a browser has. While only
 * part of a date is typed, `value` is empty and `validity.badInput` is true. There is an `input` event
 * only when `value` changes, so none from empty to half typed and none back. The half-typed part is gone
 * once the page writes a value or gives the box another type. Checked against Chrome 159. */
export function browserBox(input: HTMLInputElement) {
  const written = Object.getOwnPropertyDescriptor(input, "value") as Required<PropertyDescriptor>; // React's own
  let part = { text: "", type: input.type };
  const half = () => (part.type === input.type ? part.text : "");
  Object.defineProperty(input, "validity", { configurable: true, get: () => ({ badInput: half() !== "" }) });
  Object.defineProperty(input, "value", {
    configurable: true,
    get: () => written.get.call(input) as string,
    set: (value: string) => { part = { text: "", type: input.type }; written.set.call(input, value); },
  });
  const typed = (value: string, text: string) => {
    const changed = input.value !== value;
    native.set.call(input, value);
    part = { text, type: input.type };
    if (changed) fireEvent.input(input);
  };
  return {
    input,
    /** Types part of a date or number, such as "2026-1". */
    half: (text: string) => typed("", text),
    /** Types a whole one. */
    whole: (value: string) => typed(value, ""),
    /** Removes every part by hand. */
    empty: () => typed("", ""),
    /** What the person sees. */
    shown: () => half() || input.value,
    blur: () => act(async () => { fireEvent.blur(input); }),
  };
}
