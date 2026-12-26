import { describe, it, expect } from "vitest";
import { visibleText } from "../../helper/visible.mjs";
import { buildDraftPrompt, buildRequirementsPrompt, classifySampleError, cutNote, describeSampleError, parseRequirements, profileSummary, sampleErrorOf, MAX_JD_CHARS } from "../../src/capabilities/ai";
import { defaultProfile } from "../../src/domain/defaults";

describe("ai prompts", () => {
  it("assembles the draft prompt from question, role, JD, ticked sources, profile summary, language and length", () => {
    const p = buildDraftPrompt({
      question: "Why Shopify?", company: "Shopify", role: "Backend Engineer", jobDescription: "We build commerce.", language: "ko", length: "short",
      sources: [{ title: "STAR: outage", body: "Situation…" }], profileSummary: "Backend at Kakao (2021–2024).",
    });
    expect(p).toContain("Why Shopify?");
    expect(p).toContain("Backend Engineer at Shopify");
    expect(p).toContain("We build commerce.");
    expect(p).toContain("STAR: outage");
    expect(p).toContain("Backend at Kakao");
    expect(p).toMatch(/Korean/);
    expect(p).toMatch(/about 120 words/);
    expect(p.indexOf("Why Shopify?")).toBeGreaterThan(p.indexOf("You are helping"));
  });

  it("truncates a long job description and marks the cut", () => {
    const p = buildDraftPrompt({ question: "q", company: "c", role: "r", jobDescription: "x".repeat(MAX_JD_CHARS + 500), sources: [], language: "en", length: "medium" });
    expect(p).toContain("[truncated]");
    expect(p.length).toBeLessThan(MAX_JD_CHARS + 2000);
  });

  it("says so for each job description that is cut, and for no other", () => {
    for (const [length, note] of [[0, undefined], [6_000, undefined], [6_001, "Claude reads the first 6,000 characters of the job description."]] as const) {
      const post = "x".repeat(length);
      expect(cutNote(post)).toBe(note);
      expect(buildRequirementsPrompt(post).includes("[truncated]")).toBe(!!note);
    }
  });

  it("gives signs that nobody can see no share of the room that a text has", () => {
    const unseen = "\u200b".repeat(MAX_JD_CHARS + 1), post = `We need Go${unseen} and Kubernetes. Seoul only.`;
    const draft = buildDraftPrompt({ question: "q", company: "c", role: "r", jobDescription: post, sources: [{ title: "Outage", body: `The checkout${unseen} went down.` }], language: "en", length: "medium" });
    for (const p of [draft, buildRequirementsPrompt(post)]) {
      expect(p).toContain("We need Go and Kubernetes. Seoul only.");
      expect(p).not.toContain("[truncated]");
    }
    expect(draft).toContain("The checkout went down.");
  });

  it("leaves out a job description and a summary that show nothing", () => {
    const p = buildDraftPrompt({ question: "q", company: "c", role: "r", jobDescription: "\u200b \u200b", sources: [], profileSummary: "\u200b", language: "en", length: "medium" });
    expect(p).toMatch(/Question: q$/);
  });

  it("holds nothing that nobody can see, wherever it came from", () => {
    const p = buildDraftPrompt({ question: "Why\u200b?", company: "Sable\u200b Media", role: "Backend\u200b Engineer", jobDescription: "Go\u200b.", sources: [{ title: "Out\u200bage", body: "Down\u200b." }], profileSummary: "Paid\u200b.", language: "en", length: "medium" });
    expect(visibleText(p)).toBe(p);
  });

  it("leaves nothing to take out later when the cut falls inside an emoji", () => {
    const emoji = "👩🏽\u200d💻";
    for (let kept = 0; kept <= emoji.length; kept++) {
      const post = `${"x".repeat(MAX_JD_CHARS - kept)}${emoji} and more`;
      for (const p of [buildDraftPrompt({ question: "q", company: "c", role: "r", jobDescription: post, sources: [], language: "en", length: "medium" }), buildRequirementsPrompt(post)]) {
        expect(p).toContain("\n[truncated]");
        expect(visibleText(p), `${kept} of ${emoji.length} kept`).toBe(p);
      }
    }
  });

  it("asks for strict JSON in the requirements prompt and parses tolerant shapes", () => {
    expect(buildRequirementsPrompt("Need Go and gRPC")).toMatch(/only a JSON object/);
    expect(parseRequirements({ must: ["Go", 3, " gRPC "], nice: "not a list" })).toEqual({ must: ["Go", "gRPC"], nice: [] });
    expect(parseRequirements({ must: [] })).toEqual({ must: [], nice: [] });
    expect(parseRequirements("nope")).toBeNull();
  });

  it("summarizes the profile from employment and links only", () => {
    const profile = { ...defaultProfile("2026-09-14T00:00:00.000Z"), email: "secret@example.com", sensitiveNote: "passport in the drawer",
      selfId: { ethnicity: "ethnicity-answer", disability: "disability-answer" },
      employment: [{ company: "Kakao", title: "Backend Engineer", start: "2021-03", end: "2024-06", summary: "Payments platform." }],
      links: [{ label: "GitHub", url: "https://github.com/x" }] };
    const s = profileSummary(profile);
    expect(s).toContain("Backend Engineer at Kakao (2021-03–2024-06): Payments platform.");
    expect(s).toContain("GitHub: https://github.com/x");
    expect(s).not.toContain("secret@example.com");
    expect(s).not.toContain("passport");
    expect(s).not.toContain("ethnicity-answer");
    expect(s).not.toContain("disability-answer");
  });

  it("classifies error codes per spec §6 and normalizes unknown shapes", () => {
    expect(classifySampleError("not_granted")).toBe("hidden");
    expect(classifySampleError("sampling_disabled")).toBe("hidden");
    expect(classifySampleError("queue_overflow")).toBe("hidden");
    expect(classifySampleError("rate_limited")).toBe("retry_later");
    expect(classifySampleError("cancelled")).toBe("quiet");
    expect(classifySampleError("refused")).toBe("message");
    expect(classifySampleError("whatever")).toBe("message");
    expect(describeSampleError("refused")).toMatch(/declined/i);
    expect(describeSampleError("empty_completion")).toMatch(/nothing/i);
    expect(sampleErrorOf({ code: "refused", message: "m" })).toEqual({ code: "refused", message: "m" });
    expect(sampleErrorOf(new Error("x"))).toMatchObject({ code: "upstream_error" });
  });
});
