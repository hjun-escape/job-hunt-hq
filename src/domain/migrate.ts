import { SCHEMA_VERSION } from "./defaults";
import { rankOf } from "./status";
import type { Settings } from "./types";

export interface Migration {
  to: number;
  /** Gets the settings as they are stored, so a part can be missing or odd. Those that do not say their version can have
   * the new form already, and what has it must stay as it is. */
  apply: (settings: Settings) => Settings;
}

/** The version of stored settings, also where an import wrote it as a text. Settings that say none count as the oldest, so
 * every migration runs on them: one that is left out would leave what it moves where no page looks for it. */
export const versionOf = ({ schemaVersion }: { schemaVersion?: unknown }): number => rankOf(schemaVersion);

/** Add one entry per schema bump, ascending by `to`. */
export const MIGRATIONS: Migration[] = [];

export function migrateSettings(settings: Settings, migrations: Migration[] = MIGRATIONS, target: number = SCHEMA_VERSION): Settings {
  for (let i = 1; i < migrations.length; i++) {
    if (migrations[i].to <= migrations[i - 1].to) throw new Error("Migrations must be sorted ascending by 'to'.");
  }
  let current = settings;
  for (const m of migrations) {
    if (m.to > versionOf(current) && m.to <= target) current = { ...m.apply(current), schemaVersion: m.to };
  }
  return current;
}
