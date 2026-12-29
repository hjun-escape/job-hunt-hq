import { describe, it, expect } from "vitest";
import { buildApplication, buildAsset } from "../../src/domain/factories";
import { assetUsage, assetsOfKind, fileOf, formatBytes, isAssetReferenced } from "../../src/domain/assets";

const NOW = "2026-09-11T00:00:00.000Z";
const apps = [
  buildApplication({ companyId: "co", title: "A", countryId: "CA", channelId: "linkedin", statusId: "saved", resumeAssetId: "as_1", coverLetterAssetId: "as_2" }, "app_1", NOW),
  buildApplication({ companyId: "co", title: "B", countryId: "CA", channelId: "linkedin", statusId: "saved", resumeAssetId: "as_1" }, "app_2", NOW),
];
const assets = [buildAsset({ kindId: "resume", name: "R" }, "as_1", NOW), buildAsset({ kindId: "cover-letter", name: "C" }, "as_2", NOW), buildAsset({ kindId: "cv", name: "V" }, "as_3", NOW)];

describe("the file of an asset, whatever is stored for it", () => {
  const NOTHING = { assetId: "", fileName: "file", sizeBytes: 0, contentType: "", uploadedAt: "" };
  it.each<[unknown, object | undefined]>([
    [undefined, undefined], [null, undefined], ["", undefined],
    [{ assetId: "f1", fileName: "Loaf.pdf", sizeBytes: 20, contentType: "application/pdf", uploadedAt: "2026-09-11" }, { assetId: "f1", fileName: "Loaf.pdf", sizeBytes: 20, contentType: "application/pdf", uploadedAt: "2026-09-11" }],
    ["Loaf.pdf", { ...NOTHING, fileName: "Loaf.pdf" }],
    [{ fileName: "Loaf.pdf", sizeBytes: "big" }, { ...NOTHING, fileName: "Loaf.pdf" }],
    [{ assetId: 7, fileName: null }, { ...NOTHING, assetId: "7" }],
  ])("reads %j", (file, read) => {
    expect(fileOf({ file } as never)).toEqual(read);
  });
});

describe("assets domain", () => {
  it("filters by kinds", () => {
    expect(assetsOfKind(assets, ["resume", "cv"]).map((a) => a.id)).toEqual(["as_1", "as_3"]);
  });
  it("reports usage and references", () => {
    expect(assetUsage("as_1", apps).asResume.map((a) => a.id)).toEqual(["app_1", "app_2"]);
    expect(assetUsage("as_2", apps).asCoverLetter.map((a) => a.id)).toEqual(["app_1"]);
    expect(isAssetReferenced("as_3", apps)).toBe(false);
  });
  it("formats bytes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
});
