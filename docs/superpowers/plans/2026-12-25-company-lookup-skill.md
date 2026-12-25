# Company Lookup Skill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code plugin whose `company-lookup` skill answers sponsorship questions from the live public dataset.

**Architecture:** `lib.mjs` holds pure search and summary functions. `data.mjs` downloads and saves files. `lookup.mjs` parses arguments and prints JSON. `SKILL.md` tells Claude which command to run and how to word the answer.

**Tech Stack:** Node 18+ plain ES modules with no packages, Vitest, the existing zod schemas for sample checks.

**Spec:** [company lookup skill design](../specs/2026-12-25-company-lookup-skill-design.md)

## Global Constraints

- No packages, build step, tracking or writes outside the temporary folder.
- Base URL: `https://hjun-escape.github.io/job-hunt-hq/data/v1/`. Saved copies last 24 hours.
- `find` returns up to 10 matches. `company` takes 1 to 5 ids and never adds employers together.
- Headlines are `filings` (LCA, PERM) and `positions` (LMIA). Worker counts are labelled as positions on filings.
- Every result carries `builtAt`, the years covered, relevant caveats copied from `meta.json`, and source URLs.
- Samples are cut from public files and contain no FEINs of unprofiled employers and no personal data.
- No em dashes in docs. Nothing is pushed without the maintainer's yes.

## Review Focus

- An id such as `../meta` or a full URL: rejected before any request (Task 2).
- A name in Hangul or with accents (`비바리퍼블리카`, `Société`): found, not reduced to nothing (Task 1).
- Role rows that add up to less than the total, because up to 2 filings are left out of the breakdown: shown as "at least" (Task 1).
- Two sessions saving the same file at once, or a half-written copy: no broken JSON is ever read (Task 2).
- A brand-new or tiny employer whose latest year is `tooFew` or missing: reported as such, not as zero (Task 1).

---

### Task 1: Search and summaries

**Files:**
- Create: `plugin/skills/company-lookup/scripts/lib.mjs`
- Create: `tests/plugin/samples/` (`index.json`, `meta.json`, `databricks.json`, `cohere.json`, `citadel.json`, `swe-us.json`, `swe-ca.json`), cut from the live files
- Test: `tests/plugin/lib.test.ts`

**Interfaces, produced:**
- `normalize(name: string): string`: same rules as `normalizeName` in `pipeline/normalize/names.ts`
- `search(entries, query, limit = 10): { id, name, also, countries, headline, match: "domain" | "exact" | "prefix" | "contains" }[]`
- `resolveTerm(labels, aliases, text): { id, label }[]`, plus exported `ROLE_ALIASES` and `PLACE_ALIASES`
- `summarize(file, meta, { role?, place? }): Summary`, where `Summary = { id, name, legalNames, programs: { lca?, perm?, lmia? }, trends, profile?, caveats }`. Each program is `{ latestComplete, partial?, history: { year, headline?, tooFew? }[] }`; `latestComplete` is `{ year, headline, tooFew?, positionsOnFilings?, pay?, topRoles, topPlaces, filtered? }`
- `rank(reverseFile, meta, placeId): { year, place, capped, employers: { id, name, n }[], note? }`

- [ ] **Step 1: Cut the samples and validate them.** Test: `index.json` entries parse with `IndexEntry`, `meta.json` with `Meta`, the profile samples with `CompanyFile`, `citadel.json` values with `EmployerFile`, the ranked samples with `ReverseFile`. Keep the real values below; drop unrelated index rows and places.
- [ ] **Step 2: Write the failing tests.**

```ts
expect(normalize("Databricks, Inc.")).toBe(normalizeName("Databricks, Inc."));
expect(search(index, "stripe.com")[0]).toMatchObject({ id: "stripe.com", match: "domain" });
expect(search(index, "tiktok").map((m) => m.id)).toEqual(expect.arrayContaining(["us-484e870aad", "us-12701b7055"]));
expect(search(index, "비바리퍼블리카")[0].id).toBe("toss.im");
expect(search(index, "citadel").length).toBeGreaterThanOrEqual(3);
expect(search(index, "jpmorgan")[0].id).toBe("us-a8660c0c0d");
expect(search(index, "zzqx")).toEqual([]);

const lca = summarize(databricks, meta, {}).programs.lca.latestComplete;
expect(lca).toMatchObject({ year: 2026, headline: 650, pay: { median: 164000 } });
expect(lca.positionsOnFilings.newHires).toBe(3934);
expect(summarize(databricks, meta, { role: "software-engineer" }).programs.lca.latestComplete.filtered)
  .toMatchObject({ atLeast: 337 });
expect(summarize(cohere, meta, {}).programs.lmia).toMatchObject({
  latestComplete: { year: 2025, headline: 8 }, partial: { year: 2026, headline: 4, through: 2 },
});

expect(rank(sweUs, meta, "cbsa:35620").employers[0]).toEqual({ id: "amazon.com", name: "Amazon", n: 617 });
expect(rank(sweCa, meta, "CA-QC").note).toMatch(/not a total/);
expect(resolveTerm(meta.places, PLACE_ALIASES, "bay area").map((t) => t.id)).toEqual(["cbsa:41860", "cbsa:41940"]);
expect(resolveTerm(meta.roles, ROLE_ALIASES, "backend")[0].id).toBe("software-engineer");
```

  Also test: a `tooFew` year gives `tooFew: true` and no headline; `rank` with a place that has no entry gives an empty list; `capped` is true at 50 entries; ties in `search` go to the larger headline.
- [ ] **Step 3: Run** `npx vitest run tests/plugin/lib.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement `lib.mjs`.** `filtered` sums matching rows into `atLeast` and lists them with their own pay. Never combine medians. `rank` adds the note for any region id (`US-xx`, `CA-xx`, `US`, `CA`).
- [ ] **Step 5: Run** the same command. Expected: PASS.
- [ ] **Step 6: Commit** `feat(plugin): search and summarise the company dataset`.

### Task 2: Download and saved copies

**Files:**
- Create: `plugin/skills/company-lookup/scripts/data.mjs`
- Test: `tests/plugin/data.test.ts`

**Interfaces, produced:**
- `pathFor(id: string): string`: `companies/<domain>.json`, or `employers/us/6c9.json` for `us-6c9c431df6`. Throws `BadId` otherwise.
- `createStore({ baseUrl, dir, fetch, now }): { get(path): Promise<{ data, url, savedAt, stale }>, index(): Promise<{ entries, savedAt, stale }> }`. Throws `Unavailable` when offline with no copy, `NotFound` on 404.
- `defaultDir(): string`: a per-user folder under the system temporary folder, created with mode 0700. If it belongs to another user, saving is skipped.

- [ ] **Step 1: Write the failing tests** with an injected `fetch` and clock: a second `get` within 24 hours makes no request; after 24 hours it requests again; a failed request returns the old copy with `stale: true`; no copy throws `Unavailable`; a 404 throws `NotFound`; a broken saved file is ignored and downloaded again; `index()` joins the 27 files `0` and `A` to `Z`; `pathFor` rejects `../meta`, `https://x.com/a`, `us-123` and an empty string.
- [ ] **Step 2: Run** `npx vitest run tests/plugin/data.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `data.mjs`.** Write to a uniquely named file and rename it into place. Time out each request after 20 seconds.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plugin): download dataset files and keep a day-old copy`.

### Task 3: Command line

**Files:**
- Create: `plugin/skills/company-lookup/scripts/lookup.mjs`
- Test: `tests/plugin/lookup.test.ts`

**Interfaces:** consumes Tasks 1 and 2. Commands: `find`, `company`, `who`, `terms`, as in the spec. `JHH_DATA_URL` replaces the base URL for tests.

- [ ] **Step 1: Write the failing tests**, running the script as a child process against a local HTTP server that serves the samples: each command prints one JSON object with `builtAt`, `years`, `caveats` and `sources`; `company` with two ids gives two separate summaries; six ids, an unknown command or a missing value exits 2 with `{ error, usage }`; an unknown role exits 2 with `closest` choices; a `schemaVersion` other than 1 exits 1 with a message to update the plugin; server down with no copy exits 1 with `{ error: "unavailable" }`.
- [ ] **Step 2: Run** `npx vitest run tests/plugin/lookup.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `lookup.mjs`.** Check the Node version first and exit 1 with a clear message below 18.
- [ ] **Step 4: Run** `npx vitest run tests/plugin && npm run typecheck`. Expected: PASS and exit 0.
- [ ] **Step 5: Commit** `feat(plugin): add the lookup command`.

### Task 4: Skill, plugin files and README

**Files:**
- Create: `plugin/skills/company-lookup/SKILL.md`, `plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`
- Modify: `README.md` (new section "Use it from Claude Code" before "Features")
- Test: `tests/plugin/manifest.test.ts`

- [ ] **Step 1: Write the failing test:** both manifests parse; the marketplace and plugin are named `job-hunt-hq` and the source is `./plugin`; `SKILL.md` has `name: company-lookup`, a description that mentions sponsorship, H-1B, LMIA and green card, and calls the script through `${CLAUDE_PLUGIN_ROOT}`; every command it shows exists in `lookup.mjs`.
- [ ] **Step 2: Run** `npx vitest run tests/plugin/manifest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write the files.** `SKILL.md` carries every line of the spec's "Answer rules" and "When things go wrong". The README section has the two install lines, one real answer from a US example, the privacy note and the Node requirement.
- [ ] **Step 4: Run** `npx vitest run tests/plugin`, then `claude plugin validate .` and `claude plugin validate plugin`. Expected: PASS, both valid.
- [ ] **Step 5: Commit** `feat(plugin): add the company-lookup skill and install steps`.

### Task 5: Try it for real

- [ ] **Step 1: Run** `npm test`, `npm run typecheck`, `npm run build` and `npm run dataset:validate`. Expected: all pass.
- [ ] **Step 2: Ask 10 questions** in fresh Claude Code sessions started with `claude --plugin-dir plugin`: Databricks; Citadel; TikTok; Figma against Ramp; Toss; a made-up company; software engineers in the Bay Area; data engineers in Toronto; California as a whole; Stripe's reapply rules in Korean.
- [ ] **Step 3: Check** every number against the live files and every answer against the spec's failure list. Fix the wording in `SKILL.md`, and repeat any question that failed.
- [ ] **Step 4: Scan** the branch for private data and commit any fixes. Stop there: pushing and opening a PR need the maintainer's yes.
