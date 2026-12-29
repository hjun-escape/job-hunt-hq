/** What someone typed, for a message to give back to them. */
export interface GivenBack {
  /** What the person knows the field by. A box for something new needs none. */
  label?: string;
  text: string;
  /** What to say in place of the reason why it failed. "": nothing, since the box itself says it, or a later save of it does. */
  message?: string;
  /** A newer choice in the same control has followed, so this one has failed for nobody. */
  isFollowed?: true;
}

/** The text that a box hands over to be saved. When that fails with a message, `giveBack` says whether the message has to hold
 * the text, since no box does any more. `why`: what the save failed with. */
export interface HandedOver {
  giveBack(why: unknown): GivenBack | undefined;
}

let now: HandedOver | null = null;

/** Runs `save` for this text. Whoever saves asks `handedOver` at once, before it waits for anything. */
export function handOver<R>(text: HandedOver | null, save: () => R): R {
  const before = now;
  now = text;
  try {
    return save();
  } finally {
    now = before;
  }
}

export const handedOver = (): HandedOver | null => now;

/** What is said when a box lets go of a text, because somebody else has changed the same and the person has not seen that. */
export const overtaken = (label: string, text: string): string => `"${label}" changed elsewhere while you were typing. ${text ? `Not saved: "${text}".` : "Your change was not saved."}`;

/** `message` with the text in it, unless it says that already. */
export function withText(message: string, { label, text }: GivenBack): string {
  return !text || message.includes(`"${text}"`) ? message : `${message} What you typed${label ? ` in "${label}"` : ""}: "${text}".`;
}
