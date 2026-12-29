import { tagsOf } from "./stage";
import { rankOf } from "./status";
import type { PrepItem } from "./types";

export interface PrepFilter {
  text: string;
  kindId: string;
  pattern: string;
  difficulty: string;
}

export function filterPrep(items: PrepItem[], f: PrepFilter): PrepItem[] {
  const needle = f.text.trim().toLowerCase();
  return items.filter((p) => {
    if (f.kindId && p.kindId !== f.kindId) return false;
    if (f.pattern && !tagsOf(p.patterns).includes(f.pattern)) return false;
    if (f.difficulty && p.difficulty !== f.difficulty) return false;
    if (needle && !`${p.title} ${tagsOf(p.patterns).join(" ")} ${tagsOf(p.companyTags).join(" ")}`.toLowerCase().includes(needle)) return false;
    return true;
  });
}

export function allPatterns(items: PrepItem[]): string[] {
  return [...new Set(items.flatMap((p) => tagsOf(p.patterns)))].sort((a, b) => a.localeCompare(b));
}

/** How often an item was tried. An import can leave the number out, or write something else there. */
export const attemptsOf = (item: PrepItem): number => rankOf(item.attempts);

export function logAttempt(item: PrepItem, today: string): Pick<PrepItem, "attempts" | "lastAttemptedAt"> {
  return { attempts: attemptsOf(item) + 1, lastAttemptedAt: today };
}
