/** What a date or number box holds while only part of it is typed, such as "2026-1" or "12e". The
 * browser then gives an empty value, the same as for a box that was cleared; only `badInput` tells the
 * two apart. Saving "none" for it would delete the stored value. */
export const HALF_TYPED = "half-typed";

export const readBox = (box: HTMLInputElement): string => box.value || (box.validity.badInput ? HALF_TYPED : "");

/** What a box holds, to give back to the person. The browser does not tell what was half typed. */
export const boxText = (held: string): string => (held === HALF_TYPED ? "" : held);

/** What the box holds by now, when the field last heard of `draft`. No event tells of a box that goes
 * from empty to half typed or back, so a field looks again before it acts on an empty one. `begun`: a digit
 * was typed in it since it was empty. */
export function lookAgain(box: HTMLInputElement | null, draft: string, begun = false): string {
  if (!box || box.value) return draft;
  return begun ? HALF_TYPED : readBox(box) || (draft === HALF_TYPED ? "" : draft);
}
