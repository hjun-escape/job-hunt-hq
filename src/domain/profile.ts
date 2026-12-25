import type { Profile, SelfId } from "./types";

export type ProfileSection = "identity" | "education" | "employment" | "links" | "selfId";

/** The voluntary self-identification questions, in the order the page and the copied text show them. */
export const SELF_ID_FIELDS: { key: keyof SelfId; label: string }[] = [
  { key: "gender", label: "Gender" },
  { key: "pronouns", label: "Pronouns" },
  { key: "orientation", label: "Sexual orientation" },
  { key: "ethnicity", label: "Race or ethnicity" },
  { key: "veteran", label: "Veteran status" },
  { key: "disability", label: "Disability" },
];

/** Whether this entry of a profile list is a row. One written by hand or by a tool can be anything. */
export const isRow = (entry: unknown): entry is object => typeof entry === "object" && entry !== null && !Array.isArray(entry);

/** Plain-text rendering of a profile section for pasting into application forms. */
export function profileSectionText(p: Profile, section: ProfileSection): string {
  switch (section) {
    case "identity":
      return [p.name, p.email, ...p.phones.filter(isRow).map((ph) => `${ph.label}: ${ph.value}`)].filter((s) => s.trim()).join("\n");
    case "education":
      return p.education.filter(isRow).map((e) => `${e.school} — ${e.degree}, ${e.field} (${e.start} – ${e.end})${e.gpa ? `, GPA ${e.gpa}` : ""}`).join("\n");
    case "employment":
      return p.employment.filter(isRow).map((j) => `${j.company} — ${j.title} (${j.start} – ${j.end || "present"})${j.summary ? `\n${j.summary}` : ""}`).join("\n\n");
    case "links":
      return p.links.filter(isRow).map((l) => `${l.label}: ${l.url}`).join("\n");
    case "selfId":
      return SELF_ID_FIELDS.filter((f) => p.selfId?.[f.key]).map((f) => `${f.label}: ${p.selfId?.[f.key]}`).join("\n");
  }
}

/** Default currency for a country's salary expectations. */
export const COUNTRY_CURRENCY: Record<string, string> = { CA: "CAD", US: "USD", KR: "KRW" };
