import { describe, it, expect } from "vitest";
import { defaultSettings, SCHEMA_VERSION } from "../../src/domain/defaults";
import { migrateSettings, type Migration } from "../../src/domain/migrate";
import type { Settings } from "../../src/domain/types";

const NOW = "2026-09-11T00:00:00.000Z";

describe("migrateSettings", () => {
  it("is a no-op at the current version", () => {
    const s = defaultSettings("UTC", NOW);
    expect(migrateSettings(s)).toBe(s);
  });
  it("applies pending migrations in order and stamps the version", () => {
    const s = { ...defaultSettings("UTC", NOW), schemaVersion: 1 };
    const log: number[] = [];
    const migrations: Migration[] = [
      { to: 2, apply: (x) => { log.push(2); return { ...x, followUpCadenceDays: 10 }; } },
      { to: 3, apply: (x) => { log.push(3); return { ...x, displayCurrency: "USD" }; } },
    ];
    const out = migrateSettings(s, migrations, 3);
    expect(log).toEqual([2, 3]);
    expect(out.schemaVersion).toBe(3);
    expect(out.followUpCadenceDays).toBe(10);
    expect(out.displayCurrency).toBe("USD");
  });
  it("skips migrations at or below the stored version", () => {
    const s = { ...defaultSettings("UTC", NOW), schemaVersion: 2 };
    const migrations: Migration[] = [{ to: 2, apply: () => { throw new Error("must not run"); } }];
    expect(migrateSettings(s, migrations, 2).schemaVersion).toBe(2);
  });
  it.each<[unknown, number[]]>([
    [undefined, [1, 2, 3]], [null, [1, 2, 3]], ["", [1, 2, 3]], ["first", [1, 2, 3]], [{}, [1, 2, 3]], [[2], [1, 2, 3]], [true, [1, 2, 3]], ["1", [2, 3]], [" 2 ", [3]], ["3", []], ["4", []], [4, []],
  ])("runs on settings whose version is %j those to %j: the ones that say none count as the oldest", (schemaVersion, runs) => {
    const s = { ...defaultSettings("UTC", NOW), schemaVersion } as Settings, ran: number[] = [];
    const out = migrateSettings(s, [1, 2, 3].map((to) => ({ to, apply: (x) => { ran.push(to); return x; } })), 3);
    expect(ran).toEqual(runs);
    if (runs.length) expect(out).toEqual({ ...s, schemaVersion: 3 });
    else expect(out).toBe(s);
  });
  it("SCHEMA_VERSION is 1 for this plan", () => {
    expect(SCHEMA_VERSION).toBe(1);
  });
  it("refuses an unordered migration list", () => {
    const s = defaultSettings("UTC", "2026-09-14T00:00:00.000Z");
    expect(() => migrateSettings({ ...s, schemaVersion: 0 }, [{ to: 2, apply: (x) => x }, { to: 1, apply: (x) => x }], 2)).toThrow(/ascending/);
  });
});
