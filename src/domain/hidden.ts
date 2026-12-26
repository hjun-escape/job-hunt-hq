import type { CollectionName, PickEntry } from "./types";

/** The server keeps contacts, assets, answers and the profile from a viewer without a word: to the page they look
 * missing. Only the ids that an application or a round holds show that there is something. */
export const HIDDEN = "Hidden from you";
/** The lists of which a viewer gets nothing. A test compares them with the rules in capabilities.json. */
export const HIDDEN_LISTS: CollectionName[] = ["contacts", "assets", "answers"];
export const CONTACTS_HIDDEN = "Contacts are hidden from you.";

/** The choices of a field, and for a viewer one more for each chosen record that they do not get. For an editor a
 * record that is missing was deleted. */
export function withHidden(options: PickEntry[], chosen: (string | undefined)[], canEdit: boolean): PickEntry[] {
  if (canEdit) return options;
  const hidden = chosen.filter((id): id is string => !!id && !options.some((o) => o.id === id));
  return [...options, ...hidden.map((id) => ({ id, label: HIDDEN }))];
}
