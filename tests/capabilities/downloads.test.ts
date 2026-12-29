import { describe, it, expect } from "vitest";
import { createFakeDownloads, describeDownloadsError, saveFile } from "../../src/capabilities/downloads";

describe("downloads helper", () => {
  it("saves text through the capability and reports success", async () => {
    const fake = createFakeDownloads();
    expect(await saveFile(fake, "a.csv", "x,y")).toBe(true);
    expect(fake.saved).toEqual([{ filename: "a.csv", data: "x,y", raw: "x,y" }]);
  });

  it("hands a file over as it is", async () => {
    const fake = createFakeDownloads(), picture = new Blob(["a picture"], { type: "image/png" });
    expect(await saveFile(fake, "a.png", picture)).toBe(true);
    expect(fake.saved.map(({ filename, raw }) => [filename, raw === picture])).toEqual([["a.png", true]]);
  });

  it("treats a decline as a quiet false and maps other codes to viewer copy", async () => {
    expect(await saveFile(createFakeDownloads({ fail: { code: "declined", message: "" } }), "a.json", "{}")).toBe(false);
    await expect(saveFile(createFakeDownloads({ fail: { code: "rejected_extension", message: "" } }), "a.exe", "")).rejects.toThrow(/cannot be saved/);
    expect(describeDownloadsError({ code: "rate_limited", message: "" })).toMatch(/already open/);
    expect(describeDownloadsError({ code: "declined", message: "" })).toBeNull();
    expect(describeDownloadsError({ code: "weird", message: "" })).toMatch(/Could not save/);
  });
});
