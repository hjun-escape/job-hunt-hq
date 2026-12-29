import { isRow } from "./profile";
import { textOf } from "./stage";
import { rankOf } from "./status";
import type { Application, AssetDoc, StoredFile } from "./types";

export function assetsOfKind(assets: AssetDoc[], kindIds: string[]): AssetDoc[] {
  return assets.filter((a) => kindIds.includes(a.kindId));
}

export function assetUsage(assetId: string, apps: Application[]) {
  return {
    asResume: apps.filter((a) => a.resumeAssetId === assetId),
    asCoverLetter: apps.filter((a) => a.coverLetterAssetId === assetId),
  };
}

export function isAssetReferenced(assetId: string, apps: Application[]): boolean {
  const u = assetUsage(assetId, apps);
  return u.asResume.length + u.asCoverLetter.length > 0;
}

/** The file of an asset, as its type promises it. An import can write anything there, such as the name alone: without an
 * `assetId`, nothing of the file is in the storage. A size of 0 is not known: an empty file is never stored. */
export function fileOf({ file }: AssetDoc): StoredFile | undefined {
  if (!file) return undefined;
  const { assetId, fileName, sizeBytes, contentType, uploadedAt }: Partial<StoredFile> = isRow(file) ? file : { fileName: file };
  return { assetId: textOf(assetId), fileName: textOf(fileName) || "file", sizeBytes: rankOf(sizeBytes), contentType: textOf(contentType), uploadedAt: uploadedAt ?? "" };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace(/\.0$/, "")} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
}
