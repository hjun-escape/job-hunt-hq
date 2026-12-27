// @ts-check
// Builds the helper for the Claude app: npm run helper:build
// It needs no bundler, because the helper has no packages. It copies the files together and packs them into one.

import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const ROOT = new URL("../", import.meta.url);
/** The company lookup is the plugin's own code. */
const LOOKUP = "plugin/skills/company-lookup/scripts/";

/** Where each file of the helper comes from, by its name in the helper. */
function sources() {
  const own = readdirSync(new URL("helper/", ROOT)).filter((name) => name.endsWith(".mjs"));
  return new Map([
    ["LICENSE", "LICENSE"],
    ...["manifest.json", "README.md", ...own].map((name) => /** @type {const} */ ([name, `helper/${name}`])),
    ...["data.mjs", "lib.mjs", "lookup.mjs"].map((name) => /** @type {const} */ ([`company/${name}`, LOOKUP + name])),
  ]);
}

/** The version in the manifest. It names the file, and a helper knows no other form of a version. */
function versionToBuild() {
  const { version } = JSON.parse(readFileSync(new URL("helper/manifest.json", ROOT), "utf8"));
  if (typeof version === "string" && /^\d+\.\d+\.\d+$/.test(version)) return version;
  throw new Error(`The version in helper/manifest.json must be three numbers, such as 1.2.0. It is ${JSON.stringify(version)}.`);
}

/**
 * Writes the helper as a folder and as the file to install. The same sources give the same bytes, so that anyone can
 * check a released file against this repository. It writes nothing when the version has another form.
 * @param {string} outDir
 * @returns {Promise<{ folder: string, file: string, version: string }>}
 */
export async function buildHelper(outDir) {
  const version = versionToBuild();
  const folder = join(outDir, "helper");
  rmSync(folder, { recursive: true, force: true }); // A file that is gone from the sources would stay.
  const zip = new JSZip();
  for (const [name, source] of [...sources()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const content = readFileSync(new URL(source, ROOT));
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
    // The earliest date that a zip file can hold.
    zip.file(name, content, { date: new Date(Date.UTC(1980, 0, 1)), createFolders: false, unixPermissions: 0o644 });
  }

  const file = join(outDir, `job-hunt-hq-helper-${version}.mcpb`);
  const compression = /** @type {const} */ ({ compression: "DEFLATE", compressionOptions: { level: 9 } });
  writeFileSync(file, await zip.generateAsync({ type: "nodebuffer", platform: "UNIX", ...compression }));
  return { folder, file, version };
}

// Only when this file is the program that was started, and not when a test imports it.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { file } = await buildHelper(fileURLToPath(new URL("dist", ROOT)));
  console.log(`Built ${relative(process.cwd(), file)}`);
}
