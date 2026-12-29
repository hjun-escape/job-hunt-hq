import { describe, it, expect } from "vitest";
import { buildBackup, leftOutOf, leftOutSays, missingIn, planRestore, unionPickLists, validateBackup, type Backup, type RestoreMode, type RestoreStep } from "../../src/domain/backup";
import { SCHEMA_VERSION, defaultPickLists, defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildAnswer, buildApplication, buildAsset, buildCompany, buildContact, buildInterview, buildPrep } from "../../src/domain/factories";
import type { Application, PickLists, Profile, RecordSets, Settings } from "../../src/domain/types";
import { wholeProfile, wholeSettings } from "../../src/domain/whole";

const NOW = "2026-09-14T00:00:00.000Z";
const empty = (): RecordSets => ({ applications: {}, companies: {}, contacts: {}, assets: {}, answers: {}, interviews: {}, prep: {} });
/** The settings that a restore of these steps leaves behind where `stored` are in the storage: a step that says so is joined with
 * their lists as it is written. */
const settingsAfter = ([step]: RestoreStep[], stored: Settings): Settings => {
  if (step.kind !== "settings") throw new Error("expected a settings step first");
  return step.join ? { ...step.settings, pickLists: unionPickLists(step.settings.pickLists, stored.pickLists) } : step.settings;
};
const state = () => ({
  settings: defaultSettings("America/Toronto", NOW), profile: defaultProfile(NOW),
  ...empty(),
  companies: { co_1: buildCompany({ name: "Shopify" }, "co_1", NOW) },
  applications: { app_1: buildApplication({ companyId: "co_1", title: "SWE", countryId: "CA", channelId: "linkedin", statusId: "applied", maxStageRank: 3 }, "app_1", NOW) },
});

describe("backup", () => {
  it("builds a backup envelope with every collection and no file bytes", () => {
    const b = buildBackup(state(), NOW);
    expect(b).toMatchObject({ app: "job-hunt-hq", schemaVersion: SCHEMA_VERSION, exportedAt: NOW });
    expect(b.applications.map((a) => a.id)).toEqual(["app_1"]);
    expect(b.companies).toHaveLength(1);
    expect(b.prep).toEqual([]);
    expect(JSON.stringify(b)).not.toContain("_blobs");
  });

  it("round-trips through validation", () => {
    const b = buildBackup(state(), NOW);
    const v = validateBackup(JSON.parse(JSON.stringify(b)));
    expect(v.ok).toBe(true);
  });

  it.each(["", " "])("takes its own file back where the stored home time zone is %j", (homeTz) => {
    const now = { ...state(), settings: wholeSettings({ ...state().settings, homeTz }, defaultSettings("Asia/Seoul", NOW)) };
    const file = validateBackup(JSON.parse(JSON.stringify(buildBackup(now, NOW))));
    if (!file.ok) throw new Error(file.problems.join(" "));
    expect(file.backup.settings.homeTz).toBe("Asia/Seoul");
  });

  it("takes its own file back where the stored profile has no amounts and a text in place of its permits, and restores one that has texts in place of its rows", () => {
    const stored = wholeProfile({ ...defaultProfile(NOW), name: "Noor Haddad", salaryExpectations: null, workAuth: "Citizen" }, defaultProfile(NOW));
    const file = validateBackup(JSON.parse(JSON.stringify(buildBackup({ ...state(), profile: stored }, NOW))));
    if (!file.ok) throw new Error(file.problems.join(" "));
    const odd = { ...file.backup, profile: { ...file.backup.profile, email: null, workAuth: { CA: "Citizen" } } as unknown as Profile };
    const profiles = [file.backup, odd].map((backup) => planRestore(backup, state(), "merge", { now: NOW }).find((step) => step.kind === "profile"));
    expect(profiles).toEqual([stored, wholeProfile(odd.profile, defaultProfile(NOW))].map((profile) => ({ kind: "profile", profile })));
    expect(profiles[1]?.kind === "profile" && [profiles[1].profile.email, profiles[1].profile.workAuth]).toEqual(["", { CA: { status: "", needsSponsorship: null, formSentence: "", notes: "Citizen" } }]);
  });

  it("rejects a newer schema and malformed collections with readable problems", () => {
    const b = buildBackup(state(), NOW) as unknown as Record<string, unknown>;
    const bad = { ...b, schemaVersion: SCHEMA_VERSION + 1, contacts: "nope", applications: [(b.applications as object[])[0], { title: "no id" }] };
    const v = validateBackup(bad);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.problems).toEqual(expect.arrayContaining([
      expect.stringMatching(/schemaVersion 2 is newer/),
      expect.stringMatching(/contacts must be an array/),
      expect.stringMatching(/applications\[1\].*id/),
    ]));
    expect(validateBackup("not an object")).toMatchObject({ ok: false });
    expect(validateBackup({ ...b, app: "other" })).toMatchObject({ ok: false, problems: [expect.stringMatching(/job-hunt-hq/)] });
  });

  it.each(["merge", "replace"] as const)("takes its own file back, %s, where records name entries that are gone from the lists", (mode) => {
    const now = state(), gone = "trial-day";
    const records = {
      ...now,
      applications: { app_1: { ...now.applications.app_1, statusId: gone, channelId: gone, countryId: gone } },
      contacts: { ct_1: buildContact({ name: "Noor Haddad", relationshipId: gone }, "ct_1", NOW) },
      assets: { as_1: buildAsset({ kindId: gone, name: "Resume" }, "as_1", NOW) },
      answers: { an_1: buildAnswer({ kindId: gone, title: "Why us" }, "an_1", NOW) },
      interviews: { iv_1: buildInterview({ applicationId: "app_1", roundTypeId: gone }, "iv_1", NOW) },
      prep: { pr_1: buildPrep({ kindId: gone, title: "Two loaves" }, "pr_1", NOW) },
    };
    const file = validateBackup(JSON.parse(JSON.stringify(buildBackup(records, NOW))));
    if (!file.ok) throw new Error(file.problems.join(" "));
    const { settings, profile: _profile, ...lists } = records;
    const steps = planRestore(file.backup, records, mode), written: Record<string, Record<string, unknown>> = empty() as never;
    for (const step of steps) if (step.kind === "write") written[step.collection][step.doc.id] = step.doc;
    expect(written).toEqual(lists);
    expect(steps[0]).toMatchObject({ kind: "settings", settings: { pickLists: settings.pickLists } });
  });

  it.each<[string, (usual: PickLists["statuses"]) => unknown]>([
    ["one is only a name", (usual) => [...usual, "Paused"]], ["a name stands in place of the list", () => "Applied"], ["another name stands in place of the list", () => "Paused"], ["one row stands in place of the list", () => ({ id: "paused", label: "Paused", group: "Lost" })], ["all are only names", () => ["Saved", "Applied", "Trial day", "Rejected"]],
    ["one has a label and no group", (usual) => [{ label: "Paused" }, ...usual]], ["one has a label, a group and no rank", (usual) => [...usual, { label: "Paused", group: "open" }]],
    ["one has an id and no group", (usual) => [...usual, { id: "paused", label: "Paused" }]], ["one has an id, a group and no rank", (usual) => [...usual, { id: "paused", label: "Paused", group: "open" }]],
    ["one has words in place of its group and its rank", (usual) => [...usual, { id: "paused", label: "Paused", group: "paused", stageRank: "3rd" }]], ["all have a rank written as text", (usual) => usual.map((s) => ({ ...s, stageRank: String(s.stageRank) }))],
  ])("takes its own file back where of the stages in its settings %s", (_, statuses) => {
    const now = state(), usual = now.settings;
    const settings = wholeSettings({ ...usual, pickLists: { ...usual.pickLists, statuses: statuses(usual.pickLists.statuses) as never } }, usual);
    const file = validateBackup(JSON.parse(JSON.stringify(buildBackup({ ...now, settings }, NOW))));
    if (!file.ok) throw new Error(file.problems.join(" "));
    const [step] = planRestore(file.backup, now, "replace");
    expect(step).toMatchObject({ kind: "settings", settings: { pickLists: settings.pickLists } });
  });

  it("reads the stages of any other file by the same rules as those of the storage, in both ways to restore it", () => {
    const b = buildBackup(state(), NOW), { pickLists } = b.settings, usual = pickLists.statuses;
    const odd = [
      { id: "s1", label: "S1" }, { id: "s2", label: "S2", group: "open" }, { id: "s3", label: "S3", stageRank: 6.5 }, { id: "s4", label: "S4", group: " ", stageRank: "7.5" }, { id: "s5", label: "S5", group: "Lost", stageRank: null },
      { id: "s6", label: "S6", group: "paused", stageRank: "3rd" }, { id: "s7", label: "S7", group: "won", stageRank: " 12 " }, { id: "ghosted-2", label: "Ghosted", group: 5, stageRank: {} },
    ];
    const file = validateBackup(JSON.parse(JSON.stringify({ ...b, settings: { ...b.settings, pickLists: { ...pickLists, statuses: [...usual, ...odd] } } })));
    if (!file.ok) throw new Error(file.problems.join(" "));
    for (const mode of ["merge", "replace"] as const) {
      const [step] = planRestore(file.backup, state(), mode);
      if (step.kind !== "settings") throw new Error("The settings come first.");
      expect(step.settings.pickLists.statuses.slice(usual.length).map(({ id, group, stageRank }) => [id, group, stageRank])).toEqual([
        ["s1", "open", 9.5], ["s2", "open", 9.75], ["s3", "open", 6.5], ["s4", "open", 7.5], ["s5", "lost", 0], ["s6", "open", 3.5], ["s7", "won", 12], ["ghosted-2", "lost", 0],
      ]);
      expect({ ...step.settings, pickLists: { ...step.settings.pickLists, statuses: usual } }).toEqual({ ...b.settings, updatedAt: expect.any(String) });
    }
  });

  it("keeps what a stage says of the jobs that get further, in both ways to restore it, and takes no other word for it", () => {
    const now = state(), usual = now.settings.pickLists.statuses, said: Record<string, unknown> = { screening: "some", oa: "every", ghosted: "some" };
    const file = (more: Record<string, unknown>) => {
      const statuses = usual.map((s) => (s.id in more ? { ...s, through: more[s.id] } : s)) as PickLists["statuses"];
      const read = validateBackup(JSON.parse(JSON.stringify(buildBackup({ ...now, settings: { ...now.settings, pickLists: { ...now.settings.pickLists, statuses } } }, NOW))));
      if (!read.ok) throw new Error(read.problems.join(" "));
      return read.backup;
    };
    const kept = (more: Record<string, unknown>, mode: RestoreMode) => settingsAfter(planRestore(file(more), now, mode), now.settings).pickLists.statuses.flatMap((s) => ("through" in s ? [[s.id, s.through]] : []));
    for (const mode of ["merge", "replace"] as const) {
      expect(kept(said, mode)).toEqual([["screening", "some"], ["oa", "every"], ["ghosted", "some"]]);
      expect(kept({ screening: "always", oa: true, final: "every" }, mode)).toEqual([["final", "every"]]);
    }
  });

  it("plans a merge as settings, profile, then upserts in dependency order", () => {
    const b = buildBackup(state(), NOW);
    const steps = planRestore(b, empty(), "merge");
    expect(steps.map((s) => s.kind)).toEqual(["settings", "profile", "write", "write"]);
    expect(steps.slice(2).map((s) => (s.kind === "write" ? `${s.collection}/${s.doc.id}` : ""))).toEqual(["companies/co_1", "applications/app_1"]);
  });

  it("plans a replace as deletes of every current document the backup lacks, before the writes", () => {
    const b = buildBackup(state(), NOW);
    const current = { ...empty(), companies: { co_9: buildCompany({ name: "Gone" }, "co_9", NOW), co_1: buildCompany({ name: "Kept" }, "co_1", NOW) } };
    const steps = planRestore(b, current, "replace");
    expect(steps.map((s) => (s.kind === "delete" ? `delete ${s.collection}/${s.id}` : s.kind))).toEqual(["settings", "profile", "delete companies/co_9", "write", "write"]);
  });

  it("migrates an older backup's settings forward while planning", () => {
    const b = buildBackup(state(), NOW);
    const older = { ...b, schemaVersion: 0, settings: { ...b.settings, schemaVersion: 0 } };
    const bump = [{ to: SCHEMA_VERSION, apply: (s: typeof b.settings) => ({ ...s, followUpCadenceDays: 9 }) }];
    const steps = planRestore(older as typeof b, empty(), "merge", { migrations: bump });
    expect(steps[0]).toMatchObject({ kind: "settings", settings: { schemaVersion: SCHEMA_VERSION, followUpCadenceDays: 9 } });
    expect(planRestore(b, empty(), "merge")[0]).toMatchObject({ kind: "settings", settings: { followUpCadenceDays: 7 } });
  });

  it("merge keeps a current-only status entry and takes everything else from the backup", () => {
    const b = buildBackup(state(), NOW);
    const currentSettings: Settings = {
      ...defaultSettings("America/Toronto", NOW),
      followUpCadenceDays: 30,
      pickLists: {
        ...defaultPickLists(),
        statuses: [...defaultPickLists().statuses, { id: "phone-screen", label: "Phone screen", group: "open", stageRank: 3 }],
      },
    };
    const current = { ...empty(), settings: currentSettings, profile: defaultProfile(NOW) };
    const after = settingsAfter(planRestore(b, current, "merge"), currentSettings);
    const ids = after.pickLists.statuses.map((s) => s.id);
    expect(ids).toContain("phone-screen");
    expect(ids).toEqual(expect.arrayContaining(b.settings.pickLists.statuses.map((s) => s.id)));
    expect(after.followUpCadenceDays).toBe(b.settings.followUpCadenceDays);
  });

  it.each<[string, RestoreMode, string[] | undefined, boolean]>([
    ["a merge", "merge", undefined, true], ["a merge of a file that leaves something out", "merge", ["profile"], true],
    ["a file that leaves something out, in a replace", "replace", ["answers"], true], ["a file with everything, in a replace", "replace", undefined, false],
    ["a file that leaves out nothing it knows of, in a replace", "replace", ["letters"], false],
  ])("says of %s whether its lists are to be joined, and holds only those of the file, since the storage can hold others by then", (_, mode, leftOut, join) => {
    const here = defaultSettings("Asia/Seoul", NOW), b = { ...buildBackup(state(), NOW), leftOut };
    here.pickLists.channels.push({ id: "job-fair", label: "Job fair" });
    for (const settings of [here, null, undefined]) {
      expect(planRestore(b, { ...empty(), settings }, mode, { now: NOW })[0]).toEqual({ kind: "settings", settings: b.settings, join });
    }
  });

  it("replace does not union", () => {
    const b = buildBackup(state(), NOW);
    const currentSettings: Settings = {
      ...defaultSettings("America/Toronto", NOW),
      pickLists: {
        ...defaultPickLists(),
        statuses: [...defaultPickLists().statuses, { id: "phone-screen", label: "Phone screen", group: "open", stageRank: 3 }],
      },
    };
    const current = { ...empty(), settings: currentSettings, profile: defaultProfile(NOW) };
    const steps = planRestore(b, current, "replace");
    const settingsStep = steps[0];
    if (settingsStep.kind !== "settings") throw new Error("expected a settings step first");
    expect(settingsStep.settings.pickLists.statuses.map((s) => s.id)).not.toContain("phone-screen");
  });

  it("rejects settings.pickLists missing every list, a stage without an id or a label, and an empty profile", () => {
    const b = buildBackup(state(), NOW) as unknown as Record<string, unknown>;

    const missingLists = validateBackup({ ...b, settings: { pickLists: {} } });
    expect(missingLists.ok).toBe(false);
    if (missingLists.ok) return;
    for (const name of Object.keys(defaultPickLists())) {
      expect(missingLists.problems).toEqual(expect.arrayContaining([`settings.pickLists.${name} is missing or not a list.`]));
    }

    for (const entry of [{ id: "s1", group: "open", stageRank: 3 }, { label: "S1", group: "open", stageRank: 3 }, "S1", null]) {
      expect(validateBackup({ ...b, settings: { ...(b.settings as Settings), pickLists: { ...defaultPickLists(), statuses: [entry] } } })).toEqual({ ok: false, problems: ["settings.pickLists.statuses[0] needs id and label."] });
    }

    const emptyProfile = validateBackup({ ...b, profile: {} });
    expect(emptyProfile.ok).toBe(false);
    if (emptyProfile.ok) return;
    for (const field of ["phones", "addresses", "links", "education", "employment", "salaryExpectations", "workAuth"]) {
      expect(emptyProfile.problems).toEqual(expect.arrayContaining([`profile.${field} is missing.`]));
    }
  });

  it("normalizes a structurally incomplete document through its factory while planning a restore", () => {
    const b = buildBackup(state(), NOW);
    const incomplete = { ...b.applications[0] } as Record<string, unknown>;
    delete incomplete.tags;
    delete incomplete.answerIds;
    delete incomplete.activity;
    const backup = { ...b, applications: [incomplete] } as unknown as typeof b;
    const steps = planRestore(backup, empty(), "merge");
    const write = steps.find((s) => s.kind === "write" && s.collection === "applications");
    if (write?.kind !== "write") throw new Error("expected a write step for the application");
    const doc = write.doc as unknown as Application;
    expect(doc.tags).toEqual([]);
    expect(doc.answerIds).toEqual([]);
    expect(doc.activity).toEqual([]);
    expect(doc.title).toBe(b.applications[0].title);
    expect(doc.createdAt).toBe(b.applications[0].createdAt);
  });
  it("merge tolerates current settings that lack a list the backup carries", () => {
    const b = buildBackup(state(), NOW);
    const current = { ...empty(), settings: { ...defaultSettings("America/Toronto", NOW), pickLists: { ...defaultPickLists(), extraList: undefined } } };
    delete (current.settings.pickLists as Record<string, unknown>).prepKinds;
    expect(() => planRestore(b, current as unknown as Parameters<typeof planRestore>[1], "merge")).not.toThrow();
  });

  it("names a missing settings object precisely and skips derivative problems", () => {
    const b = buildBackup(state(), NOW) as unknown as Record<string, unknown>;
    const noSettings = validateBackup({ ...b, settings: undefined });
    expect(noSettings.ok).toBe(false);
    if (noSettings.ok) return;
    expect(noSettings.problems).toContain("settings is missing.");
    expect(noSettings.problems.some((p) => p.includes("references"))).toBe(false);
    const noLists = validateBackup({ ...b, settings: { homeTz: "UTC" } });
    if (noLists.ok) return;
    expect(noLists.problems).toContain("settings.pickLists is missing.");
    expect(noLists.problems.some((p) => p.includes("is missing or not a list"))).toBe(false);
  });

  it("rejects document ids outside the store's path grammar", () => {
    const b = buildBackup(state(), NOW);
    const bad = { ...b, companies: [{ ...b.companies[0], id: "co/evil" }, { ...b.companies[0], id: ".." }] };
    const v = validateBackup(bad);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.problems).toEqual(expect.arrayContaining([expect.stringMatching(/companies\[0\] has an invalid id "co\/evil"/), expect.stringMatching(/companies\[1\] has an invalid id "\.\."/)]));
  });

  it("rejects mistyped settings scalars and normalizes them away when planning", () => {
    const b = buildBackup(state(), NOW);
    const bad = { ...b, settings: { ...b.settings, priorityWeights: null, followUpCadenceDays: "7", fxRates: "x" } };
    const v = validateBackup(bad);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.problems).toEqual(expect.arrayContaining([
      "settings.priorityWeights is missing or has the wrong type.",
      "settings.followUpCadenceDays is missing or has the wrong type.",
      "settings.fxRates is missing or has the wrong type.",
    ]));
    const step = planRestore(bad as unknown as typeof b, empty(), "replace")[0];
    expect(step.kind).toBe("settings");
    if (step.kind !== "settings") return;
    expect(step.settings.priorityWeights).toEqual({ desire: 0.4, fit: 0.35, likelihood: 0.25 });
    expect(step.settings.followUpCadenceDays).toBe(7);
    expect(step.settings.fxRates).toEqual({});
  });

  it("rejects a mistyped settings.schemaVersion and falls back to the top-level value when planning", () => {
    const b = buildBackup(state(), NOW);
    const bad = { ...b, settings: { ...b.settings, schemaVersion: "1" } };
    const v = validateBackup(bad);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.problems).toContain("settings.schemaVersion has the wrong type.");
    const step = planRestore(bad as unknown as typeof b, empty(), "merge")[0];
    expect(step.kind).toBe("settings");
    if (step.kind !== "settings") return;
    expect(step.settings.schemaVersion).toBe(b.schemaVersion);
  });

  it("rejects fxRates entries that are not finite numbers", () => {
    const b = buildBackup(state(), NOW);
    const bad = { ...b, settings: { ...b.settings, fxRates: { USD: NaN } } };
    const v = validateBackup(bad);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.problems).toContain("settings.fxRates is missing or has the wrong type.");
  });

  it.each(["merge", "replace"] as const)("keeps the mark for an unknown day of applying and the waiting mark, %s", (mode) => {
    const now = state();
    const applications = { app_1: { ...now.applications.app_1, nextAction: "Wait for a reply", nextActionWaiting: true, appliedDayUnknown: true as const } };
    const file = validateBackup(JSON.parse(JSON.stringify(buildBackup({ ...now, applications }, NOW))));
    if (!file.ok) throw new Error(file.problems.join(" "));
    const write = planRestore(file.backup, now, mode).find((s) => s.kind === "write" && s.collection === "applications");
    expect(write).toMatchObject({ doc: { id: "app_1", nextActionWaiting: true, appliedDayUnknown: true } });
  });
});

describe("the backup of somebody who does not get everything", () => {
  const PARTS = ["contacts", "assets", "answers", "profile"] as const;
  const MODES = ["merge", "replace"] as const;
  const byViewer = () => buildBackup({ ...state(), canEdit: false }, NOW);
  /** The owner's tracker, which has all that a viewer never gets, and one company more. */
  const owner = () => ({
    ...empty(), settings: defaultSettings("America/Toronto", NOW), profile: { ...defaultProfile(NOW), name: "Noor Haddad" },
    companies: { co_9: buildCompany({ name: "Oakline" }, "co_9", NOW) },
    contacts: { ct_1: buildContact({ name: "Noor Haddad", relationshipId: "recruiter" }, "ct_1", NOW) },
    assets: { as_1: buildAsset({ kindId: "resume", name: "Backend resume" }, "as_1", NOW) },
    answers: { an_1: buildAnswer({ kindId: "answer", title: "Why us", body: "Because." }, "an_1", NOW) },
  });
  /** What the same person would hold of the four, had they got them. */
  const filled = () => ({
    profile: { ...defaultProfile(NOW), name: "Noor H." },
    contacts: { ct_1: buildContact({ name: "Noor H.", relationshipId: "recruiter" }, "ct_1", NOW), ct_2: buildContact({ name: "Sable Media desk", relationshipId: "peer" }, "ct_2", NOW) },
    assets: { as_2: buildAsset({ kindId: "resume", name: "Data resume" }, "as_2", NOW) },
    answers: { an_2: buildAnswer({ kindId: "answer", title: "Why now", body: "Because." }, "an_2", NOW) },
  });
  const nameOf = (s: RestoreStep) => (s.kind === "delete" ? `delete ${s.collection}/${s.id}` : s.kind === "write" ? `write ${s.collection}/${s.doc.id}` : s.kind);
  const plan = (backup: Backup, mode: RestoreMode) => planRestore(backup, owner(), mode, { now: NOW }).map(nameOf);

  it("says what is not in it, and is the same in all else", () => {
    const { leftOut, ...rest } = byViewer();
    expect(leftOut).toEqual(["contacts", "assets", "answers", "profile"]);
    expect(rest).toEqual(buildBackup(state(), NOW));
    expect(validateBackup(JSON.parse(JSON.stringify(byViewer())))).toEqual({ ok: true, backup: byViewer() });
  });

  it("names only what is really missing, and a restore into an empty tracker brings the rest back", () => {
    const { contacts, profile } = filled();
    const backup = buildBackup({ ...state(), contacts, profile, canEdit: false }, NOW);
    expect(backup.leftOut).toEqual(["assets", "answers"]);
    expect(backup.contacts).toEqual(Object.values(contacts));
    expect(backup.profile).toEqual(profile);
    const read = validateBackup(JSON.parse(JSON.stringify(backup)));
    if (!read.ok) throw new Error(read.problems.join(" "));
    for (const mode of MODES) {
      const steps = planRestore(read.backup, empty(), mode, { now: NOW });
      expect(steps.map(nameOf), mode).toEqual(["settings", "profile", "write companies/co_1", "write contacts/ct_1", "write contacts/ct_2", "write applications/app_1"]);
      expect(steps, mode).toContainEqual({ kind: "profile", profile });
      expect(steps, mode).toContainEqual({ kind: "write", collection: "contacts", doc: contacts.ct_1 });
    }
  });

  it.each(PARTS)("does not name %s when only that is there", (part) => {
    const holds = { ...state(), [part]: filled()[part], canEdit: false };
    const others = PARTS.filter((other) => other !== part);
    expect(buildBackup(holds, NOW).leftOut).toEqual(others);
    expect(missingIn(holds)).toEqual(others);
  });

  it("names nothing when all four are there, and is then the backup of an editor", () => {
    const backup = buildBackup({ ...state(), ...filled(), canEdit: false }, NOW);
    expect(backup).not.toHaveProperty("leftOut");
    expect(backup).toEqual(buildBackup({ ...state(), ...filled() }, NOW));
  });

  it("takes a profile for blank whenever it was saved and in whatever order its fields come, and no other", () => {
    const named = (profile: Profile) => buildBackup({ ...state(), profile, canEdit: false }, NOW).leftOut?.includes("profile");
    const blank = defaultProfile("2026-12-01T10:00:00.000Z");
    const turned = Object.fromEntries(Object.entries({ ...blank, workAuth: Object.fromEntries(Object.entries(blank.workAuth).reverse()) }).reverse()) as unknown as Profile;
    expect([blank, turned, { ...blank, noticePeriod: undefined }].map(named)).toEqual([true, true, true]);
    const written: Profile[] = [
      { ...blank, sensitiveNote: "In the safe." }, { ...blank, noticePeriod: "Two weeks" }, { ...blank, selfId: { pronouns: "they" } },
      { ...blank, phones: [{ label: "", value: "" }] }, { ...blank, salaryExpectations: { CA: { currency: "CAD" } } },
      { ...blank, workAuth: { ...blank.workAuth, CA: { ...blank.workAuth.CA, needsSponsorship: false } } },
    ];
    expect(written.map(named)).toEqual(written.map(() => false));
  });

  it("is not that of an editor, whose file names nothing", () => {
    expect(buildBackup({ ...state(), canEdit: true }, NOW)).not.toHaveProperty("leftOut");
    expect(buildBackup(state(), NOW)).not.toHaveProperty("leftOut");
    expect([missingIn({ ...state(), canEdit: true }), missingIn(state())]).toEqual([[], []]);
  });

  it("leaves the owner's profile, contacts, assets and answers alone in a merge and in a replace", () => {
    expect(plan(byViewer(), "merge")).toEqual(["settings", "write companies/co_1", "write applications/app_1"]);
    expect(plan(byViewer(), "replace")).toEqual(["settings", "delete companies/co_9", "write companies/co_1", "write applications/app_1"]);
    // The same file without the word about it is that of somebody who had none.
    const { leftOut: _, ...whole } = byViewer();
    expect(plan(whole, "replace")).toEqual(["settings", "profile", "delete companies/co_9", "delete contacts/ct_1", "delete assets/as_1", "delete answers/an_1", "write companies/co_1", "write applications/app_1"]);
  });

  it.each(MODES)("leaves alone what it names, also where the file holds it anyway, in a %s", (mode) => {
    const whole = buildBackup({ ...state(), ...filled() }, NOW);
    const about = (part: string) => (step: string) => step === part || step.includes(` ${part}/`);
    for (const part of PARTS) {
      expect(plan(whole, mode).some(about(part)), part).toBe(true);
      expect(plan({ ...whole, leftOut: [part] }, mode), part).toEqual(plan(whole, mode).filter((step) => !about(part)(step)));
    }
    expect(plan({ ...whole, leftOut: [...PARTS] }, mode)).toEqual(plan(byViewer(), mode));
  });

  it("keeps the entries of both pick lists in a replace, so that no record it leaves alone names one that is gone", () => {
    const more = (lists: PickLists, name: keyof PickLists, id: string) => ({ ...lists, [name]: [...lists[name], { id, label: id }] });
    const file = state();
    file.settings.pickLists = more(file.settings.pickLists, "channels", "newsletter");
    const here = owner();
    here.settings.pickLists = ([["contactRelationships", "mentor"], ["assetKinds", "case-study"], ["answerKinds", "pitch"], ["countries", "NL"]] as const)
      .reduce((lists, [name, id]) => more(lists, name, id), here.settings.pickLists);
    here.contacts.ct_1.relationshipId = "mentor";
    here.assets.as_1.kindId = "case-study";
    here.answers.an_1.kindId = "pitch";
    here.profile.addresses = [{ countryId: "NL", lines: "Utrecht" }];
    const restored = (backup: Backup, mode: RestoreMode) => settingsAfter(planRestore(backup, here, mode, { now: NOW }), here.settings);
    const ids = (settings: Settings, name: keyof PickLists) => settings.pickLists[name].map((e) => e.id);

    const partial = buildBackup({ ...file, canEdit: false }, NOW);
    const after = restored(partial, "replace");
    expect(ids(after, "contactRelationships")).toContain("mentor");
    expect(ids(after, "assetKinds")).toContain("case-study");
    expect(ids(after, "answerKinds")).toContain("pitch");
    expect(ids(after, "countries")).toContain("NL");
    expect(ids(after, "channels")).toContain("newsletter");
    const whole = buildBackup(file, NOW);
    for (const part of PARTS) expect(restored({ ...whole, leftOut: [part] }, "replace"), part).toEqual(restored(whole, "merge"));
    // A file that leaves nothing out brings its own lists, as before.
    expect(restored(whole, "replace").pickLists).toEqual(file.settings.pickLists);
  });

  it("brings the label and the order of its own entries in a replace, as in a merge", () => {
    const file = state();
    file.settings.pickLists.channels = [{ id: "newsletter", label: "Newsletter" }, { id: "linkedin", label: "LinkedIn jobs" }];
    const here = owner();
    here.settings.pickLists.channels = [{ id: "linkedin", label: "LinkedIn" }, { id: "fair", label: "Job fair" }, { id: "newsletter", label: "Weekly letter" }];
    for (const leftOut of [[...PARTS], ...PARTS.map((part) => [part])]) {
      for (const mode of MODES) {
        const after = settingsAfter(planRestore({ ...buildBackup(file, NOW), leftOut }, here, mode, { now: NOW }), here.settings);
        expect(after.pickLists.channels, `${leftOut} ${mode}`).toEqual([{ id: "newsletter", label: "Newsletter" }, { id: "linkedin", label: "LinkedIn jobs" }, { id: "fair", label: "Job fair" }]);
      }
    }
  });

  it("changes nothing with what it does not know", () => {
    const whole = buildBackup({ ...state(), ...filled() }, NOW);
    whole.settings.pickLists.channels.push({ id: "newsletter", label: "Newsletter" });
    const odd = ["letters", "settings", "companies", "applications", "toString", "Contacts", "", 0, 7, null, ["contacts"], { contacts: true }] as unknown as string[];
    const steps = (leftOut: string[] | undefined, mode: RestoreMode) => {
      const read = validateBackup(JSON.parse(JSON.stringify({ ...whole, leftOut })));
      if (!read.ok) throw new Error(read.problems.join(" "));
      return planRestore(read.backup, owner(), mode, { now: NOW });
    };
    for (const mode of MODES) {
      expect(steps(odd, mode), mode).toEqual(steps(undefined, mode));
      expect(steps([], mode), mode).toEqual(steps(undefined, mode));
      expect(steps([...odd, "contacts"], mode), mode).toEqual(steps(["contacts"], mode));
    }
    expect(leftOutSays({ ...whole, leftOut: odd })).toBeNull();
  });

  it("is refused when it does not say it with a list", () => {
    expect(validateBackup({ ...byViewer(), leftOut: "profile" })).toEqual({ ok: false, problems: ["leftOut must be an array."] });
  });

  it("tells each part once and in one order", () => {
    expect(leftOutOf({ ...byViewer(), leftOut: ["profile", "answers", "letters", "contacts", "answers"] })).toEqual(["contacts", "answers", "profile"]);
    expect(leftOutOf(buildBackup(state(), NOW))).toEqual([]);
  });

  it.each([
    [["contacts", "assets", "answers", "profile"], "Contacts, assets, answers and the profile are not in this file, so a restore leaves yours as they are."],
    [["contacts", "assets", "answers"], "Contacts, assets and answers are not in this file, so a restore leaves yours as they are."],
    [["assets", "answers"], "Assets and answers are not in this file, so a restore leaves yours as they are."],
    [["answers", "profile"], "Answers and the profile are not in this file, so a restore leaves yours as they are."],
    [["contacts"], "Contacts are not in this file, so a restore leaves yours as they are."],
    [["profile"], "The profile is not in this file, so a restore leaves yours as it is."],
    [[], null],
  ])("says of %j what a restore leaves alone", (leftOut, says) => {
    expect(leftOutSays({ ...buildBackup(state(), NOW), leftOut })).toBe(says);
  });
});
