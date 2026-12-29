import { act, cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFakeDownloads } from "../../src/capabilities/downloads";
import { flowOf } from "../../src/domain/flow";
import { layoutFlow, shapeOf, type FlowLayout } from "../../src/domain/flowLayout";
import { drawFlow, flowPicture, lookOf, pictureSize, type Look } from "../../src/features/applications/flowPicture";
import { canvas } from "../app/canvas";
import { media, openAt, pass, press } from "../app/openAt";
import { anyJobs, app, at, now, settings, stages, went } from "../domain/made";

const look: Look = { token: (name) => name, font: "sans-serif" };
const apps = [app("Oakline"), app("Fernway", "applied"), went("Noru Bank", ["applied", "rejected"]), went("Pinegate", ["applied", "screening", "rejected"])];
const button = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Save as picture" });
/** It says that it is off, and is no `disabled` one, from which a browser takes the focus. */
const isOff = () => { expect(button()!.disabled).toBe(false); return button()!.getAttribute("aria-disabled") === "true"; };
/** The message there is, and its kind. */
const message = () => Array.from(document.querySelectorAll(".toast"), (el) => [el.className, el.textContent]);
let sheet: ReturnType<typeof canvas>;
beforeEach(() => { sheet = canvas(); });
afterEach(() => { cleanup(); media(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("saves the flow as a picture of stages and numbers, and of nothing else", async () => {
  const downloads = createFakeDownloads();
  await openAt(at("2026-12-25T21:30"), { hash: "#/applications?view=flow", apps, downloads }); // the 26th in UTC
  await press("Save as picture");
  expect(isOff()).toBe(true);
  await pass(50);
  expect(downloads.saved.map(({ filename, raw }) => [filename, raw])).toEqual([["job-flow-2026-12-25.png", sheet.file]]);
  expect(sheet.drawn.flatMap(({ text }) => text ?? [])).toEqual(["Added", "4", "Applied", "3", "Screening", "1", "Not applied yet", "1", "Waiting for a reply", "1", "Rejected", "2", "Job Hunt HQ"]);
  expect([isOff(), message()]).toEqual([false, [["toast toast-success", "Saved job-flow-2026-12-25.png."]]]);
});
it("has both boxes of a stage that a job came to after a further one, each with the label of the stage", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps: [went("Oakline", ["applied", "oa", "screening"]), went("Fernway", ["applied", "screening"]), went("Tidewater", ["applied", "screening"])], downloads: createFakeDownloads() });
  await press("Save as picture"); await pass(50);
  const words = sheet.drawn.filter(({ what }) => what === "text"), left = (at: number) => words[at].x;
  expect(words.map(({ text }) => text)).toEqual(["Added", "3", "Applied", "3", "Screening", "1", "Online assessment", "1", "Screening", "2", "Job Hunt HQ"]);
  expect([left(8) < left(6), left(6) < left(4)]).toEqual([true, true]); // the call after the test stands right of it
});
it("has the channels with how it started, and the longest usual name of them on two lines, above its number", async () => {
  const recruiter = { channelId: "recruiter-inbound" };
  await openAt(now, { hash: "#/applications?view=flow", apps: [went("Sable Media", ["saved", "screening"], recruiter), app("Oakline", "applied"), app("Fernway", "applied")], downloads: createFakeDownloads() });
  await press("How it started"); await press("Save as picture"); await pass(50);
  const words = sheet.drawn.filter(({ what }) => what === "text"), [first] = words;
  expect(words.map(({ text }) => text)).toEqual(["Recruiter reached", "out", "1", "Company site", "2", "Screening", "1", "Waiting for a reply", "2", "Job Hunt HQ"]);
  expect(words.slice(0, 5).map(({ x, y }) => [x - first.x, y - first.y])).toEqual([[0, 0], [0, 15], [0, 33], [0, 52], [0, 70]]); // the next box begins below all of it
});
it("draws the same picture whichever box is chosen", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads: createFakeDownloads() });
  await press("Save as picture"); await pass(50);
  const first = sheet.drawn; sheet = canvas();
  await press("Rejected (2 jobs)"); await press("Save as picture"); await pass(50);
  expect(sheet.drawn).toEqual(first);
});
it("says why there is no picture, and nothing when the person said no", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads: createFakeDownloads({ fail: { code: "declined", message: "" } }) });
  await press("Save as picture"); await pass(50);
  expect([message(), isOff()]).toEqual([[], false]);
  sheet.file = null;
  await press("Save as picture"); await pass(50);
  expect([message(), isOff()]).toEqual([[["toast toast-error", "The picture could not be made in this browser."]], false]); cleanup();
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads: createFakeDownloads({ fail: { code: "rate_limited", message: "" } }) });
  sheet.file = new Blob(["a picture"]);
  await press("Save as picture"); await pass(50);
  expect(message()).toEqual([["toast toast-error", "A download prompt is already open. Answer it, then try again."]]);
});
it("has no button where nothing can be saved, or where there is no flow", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps });
  expect(button()).toBeNull(); cleanup();
  await openAt(now, { hash: "#/applications?view=flow", apps: [app("Oakline")], downloads: createFakeDownloads() });
  expect(button()).toBeTruthy();
  await press("Applied");
  expect(button()).toBeNull();
});
it("draws what the page shows, with the same start, and stays switched off until that picture is there", async () => {
  const downloads = createFakeDownloads();
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads });
  await press("Applied"); await press("Save as picture");
  await press("Every job"); // the picture that is on its way is the one of before
  expect(isOff()).toBe(true);
  await pass(50);
  expect(sheet.drawn.flatMap(({ text }) => text ?? []).slice(0, 2)).toEqual(["Applied", "3"]);
  expect([downloads.saved.length, isOff()]).toEqual([1, false]);
});
it("keeps the focus while a picture is on its way, and takes no other press until it is there", async () => {
  const downloads = createFakeDownloads(), saved = () => downloads.saved.length;
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads });
  act(() => { button()!.focus(); button()!.click(); button()!.click(); }); // both before the page can show that it is off
  await press("Save as picture");
  expect([isOff(), document.activeElement, saved()]).toEqual([true, button(), 0]);
  await pass(50);
  expect([isOff(), document.activeElement, saved()]).toEqual([false, button(), 1]);
  await press("Save as picture"); await pass(50);
  expect([saved(), sheet.drawn.filter(({ text }) => text === "Job Hunt HQ").length]).toEqual([2, 2]);
});
it("can be made again after one that failed", async () => {
  const downloads = createFakeDownloads();
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads });
  sheet.file = null;
  await press("Save as picture"); await pass(50);
  sheet.file = new Blob(["a picture"]);
  await press("Save as picture"); await pass(50);
  expect(downloads.saved.length).toBe(1);
});
it("has the font of the page itself, and its letters on the lines that it has for them", async () => {
  document.documentElement.style.fontFamily = "Courier"; document.body.style.fontFamily = "Georgia, serif";
  try {
    await openAt(now, { hash: "#/applications?view=flow", apps, downloads: createFakeDownloads() });
    await press("Save as picture"); await pass(50);
  } finally { for (const el of [document.documentElement, document.body]) el.removeAttribute("style"); }
  const words = sheet.drawn.filter(({ what }) => what === "text");
  expect(words.length).toBe(13);
  for (const { text, font, baseline } of words) expect([text, font, baseline]).toEqual([text, `${/^\d+$/.test(text!) ? "600 " : ""}13px Georgia, serif`, "alphabetic"]);
});
it("stands in the row of the start and is no part of that choice", async () => {
  await openAt(now, { hash: "#/applications?view=flow", apps, downloads: createFakeDownloads() });
  expect(button()!.closest(".flow-start")?.contains(screen.getByRole("group", { name: "Start with" }))).toBe(true);
  expect(button()!.closest('[role="group"]')).toBeNull();
});
it("takes the colours of the page, and keeps every name within the picture", () => {
  const long = stages((list) => list.map((s) => (s.id === "applied" || s.id === "rejected" ? { ...s, label: `A name${"👩‍🔬".repeat(4)}` } : s)));
  const layout = layoutFlow(flowOf(apps, long, "all")!), { width, height, scale } = pictureSize(layout);
  drawFlow(sheet.to, layout, look);
  const [page, ...rest] = sheet.drawn;
  expect(page).toMatchObject({ what: "bar", color: "--bg", x: 0, y: 0, right: width });
  for (const { x, y, right, what } of rest) if (what === "bar" || what === "text") expect([x >= 24, right <= width - 24, y >= 24, y <= height - 24]).toEqual([true, true, true, true]);
  for (const { what, alpha } of sheet.drawn) expect(alpha).toBe(what === "bar" || what === "text" ? 1 : 0.2);
  const [, , , notYet] = rest.filter(({ what }) => what === "bar"); // after Added, Applied and Screening
  expect(rest.find(({ text }) => text === "Not applied yet")!.x).toBeGreaterThan(notYet.right);
  expect(rest.filter(({ what }) => what === "bar").at(-1)!.color).toBe("--chip-red-text");
  const [bands, edges] = ["band", "edge"].map((one) => rest.filter(({ what }) => what === one).map(({ color }) => color));
  expect(bands).toContain("--chip-amber-text");
  expect(edges).toEqual(bands); // or a steep band is a hair line
  const name = rest.findIndex(({ text }) => text === "A");
  expect(rest[name + 1].text).toBe(`name${"👩‍🔬".repeat(2)}…`); // there is room for half of the third
  expect(width * scale).toBeGreaterThanOrEqual(1600);
});
it("gives a name that is too long for its place a second line, cuts what does not fit there either, and leaves one that fits as it is", () => {
  // The place is 116 wide, which is 19 signs and a bit.
  const called = (label: string) => {
    drawFlow((sheet = canvas()).to, layoutFlow(flowOf([app("Fernway", "applied")], stages((list) => list.map((s) => (s.id === "applied" ? { ...s, label } : s))), "applied")!), look);
    const words = sheet.drawn.filter(({ what }) => what === "text"), lines = words.slice(0, words.findIndex(({ text }) => text === "1")), number = words[lines.length];
    for (const { x, right } of lines) expect([right - x <= 116, x], label).toEqual([true, lines[0].x]);
    expect([...lines, number].map(({ y }) => y - lines[0].y)).toEqual(lines.length === 1 ? [0, 18] : [0, 15, 33]);
    return lines.map(({ text }) => text);
  };
  expect(called("Talk with the whole")).toEqual(["Talk with the whole"]);
  expect(called("Talk with the whole team")).toEqual(["Talk with the whole", "team"]);
  expect(called("Talk with the wholes")).toEqual(["Talk with the", "wholes"]); // no word is broken that has room in the second line
  expect(called("Talk with the whole team of the office")).toEqual(["Talk with the whole", "team of the office"]);
  expect(called("Talk with the whole team of the offices")).toEqual(["Talk with the whole", "team of the offices"]);
  expect(called("Talk with the whole team of the new office")).toEqual(["Talk with the whole", "team of the new of…"]);
  expect(called("Talk with whole  words")).toEqual(["Talk with whole", "words"]);
  // Where the page breaks one, as Chromium and WebKit do it: behind a hyphen, and beside a Hangul or a Han sign.
  expect(called("Phone-screen with-the team")).toEqual(["Phone-screen with-", "the team"]);
  expect(called("Video call/on-site-interviews")).toEqual(["Video call/on-site-", "interviews"]);
  expect(called("Round of talks 2026-12")).toEqual(["Round of talks", "2026-12"]); // the hyphen itself has no room there
  expect(called("Hiring managers/team lead")).toEqual(["Hiring", "managers/team lead"]); // not behind a slash between Latin letters
  expect(called("채용팀전화면접일정조율단계별로진행되는면접")).toEqual(["채용팀전화면접일정조율단계별로진행되는", "면접"]);
  expect(called("채용팀 전화면접일정조율단계별로 진행되는면접")).toEqual(["채용팀 전화면접일정조율단계별로 진행", "되는면접"]);
  expect(called("書類選考 通過後面接日程調整中及最終面接予定")).toEqual(["書類選考 通過後面接日程調整中及最終面", "接予定"]);
  expect(called("Coffee chat call 1/면접 일정")).toEqual(["Coffee chat call 1/", "면접 일정"]);
  // But not behind a bracket that opens, nor before one that closes or a comma.
  expect(called("Talk at the place (면접 일정)")).toEqual(["Talk at the place", "(면접 일정)"]);
  expect(called("Talk of the t (전화면접) 일정")).toEqual(["Talk of the t (전화면", "접) 일정"]);
  expect(called("Talk of the te 전화면접, 일정")).toEqual(["Talk of the te 전화면", "접, 일정"]);
  const syllable = "각".normalize("NFD"); // as the name of a file on a Mac has it: three signs, and one letter
  expect(called(syllable.repeat(8))).toEqual([syllable.repeat(6), syllable.repeat(2)]);
  expect(called("AI면접/인적성검사/실무진면접/임원면접")).toEqual(["AI면접/인적성검사/실무진면접/임원", "면접"]);
  for (let length = 1; length < 60; length += 1) {
    const lines = called("w".repeat(length));
    expect(lines).toEqual([["w".repeat(Math.min(length, 19))], length <= 19 ? [] : length <= 38 ? ["w".repeat(length - 19)] : [`${"w".repeat(18)}…`]].flat());
  }
});
it("writes a name in the direction of its first letter, so that an Arabic or a Hebrew one that is cut ends on the left", () => {
  const arabic = ["المقابلة الأولى مع", "مدير التوظيف"], hebrew = ["ראיון ראשון עם מנהל", "הגיוס"];
  for (const [label, lines, direction] of [
    [arabic.join(" "), arabic, "rtl"], [hebrew.join(" "), hebrew, "rtl"], ["2. ראיון Zoom", ["2. ראיון Zoom"], "rtl"],
    [[...arabic, ...arabic].join(" "), [arabic[0], `${[arabic[1], arabic[0]].join(" ").slice(0, 18)}…`], "rtl"], // also the line that begins with other letters
    ["Talk, ראיון", ["Talk, ראיון"], "ltr"], ["Talk with everybody ראיון", ["Talk with everybody", "ראיון"], "ltr"], ["ראיון עם כל הצוות של Tidewater", ["ראיון עם כל הצוות", "של Tidewater"], "rtl"],
    ["٢ Talk", ["٢ Talk"], "ltr"], ["면접", ["면접"], "ltr"], ["3", ["3"], "ltr"],
  ] as [string, string[], string][]) {
    const own = stages((list) => list.map((s) => (s.id === "applied" ? { ...s, label } : s))), edges: unknown[] = [];
    const { to, drawn } = (sheet = canvas());
    to.strokeText = (words) => edges.push([words, to.direction]);
    drawFlow(to, layoutFlow(flowOf(apps, own, "all")!), look);
    const words = drawn.flatMap((one) => (one.text === undefined ? [] : [[one.text, one.direction]]));
    expect(words.slice(1, 4 + lines.length)).toEqual([["4", "ltr"], ...lines.map((line) => [line, direction]), ["3", "ltr"], ["Screening", "ltr"]]);
    expect([edges, words.at(-1)]).toEqual([words.slice(0, -1), ["Job Hunt HQ", "ltr"]]); // the edge of a word lies right around it
  }
});
it("keeps the line around a band off that band, and cuts off nothing else", () => {
  const layout = layoutFlow(flowOf(apps, settings, "all")!), { width, height } = pictureSize(layout), shapes = layout.bands.map((band) => shapeOf(band, 144));
  drawFlow(sheet.to, layout, look);
  const [bands, edges] = ["band", "edge"].map((one) => sheet.drawn.filter(({ what }) => what === one));
  for (const those of [bands, edges]) expect(those.map(({ shape, rects }) => [shape, rects])).toEqual(shapes.map((shape) => [shape, []]));
  // By "evenodd" that leaves all of the rectangle but the band.
  expect(edges.map(({ clips }) => clips)).toMatchObject(shapes.map((shape) => [{ shape, rects: [expect.any(Array)], rule: "evenodd" }]));
  for (const { clips: [{ x, y, rects: [[left, top, wide, tall]] }] } of edges) {
    expect([x + left <= 0, y + top <= 0, x + left + wide >= width, y + top + tall >= height]).toEqual([true, true, true, true]); // the whole picture
  }
  expect(sheet.drawn.filter(({ what, clips }) => what !== "edge" && clips.length)).toEqual([]);
});
it("draws the lines of the bands before any word, and gives every word an edge in the colour of the page before the word itself", () => {
  const layout = layoutFlow(flowOf(apps, settings, "all")!), order: unknown[] = [];
  const to = sheet.to, { fillText } = to;
  to.stroke = () => order.push(["line", to.lineWidth]);
  to.strokeText = (text) => order.push(["edge", text, to.strokeStyle, to.lineWidth, to.lineJoin, to.font]);
  to.fillText = (text, x, y) => { order.push(["word", text, to.fillStyle, to.font]); fillText(text, x, y); };
  drawFlow(to, layout, look);
  expect(order.slice(0, layout.bands.length)).toEqual(layout.bands.map(() => ["line", 1])); // all of them lie under the words
  expect(order.slice(layout.bands.length)).toEqual([...layout.boxes.flatMap(({ label, apps: { length } }) => [
    ["edge", label, "--bg", 4, "round", "13px sans-serif"], ["word", label, "--text", "13px sans-serif"],
    ["edge", `${length}`, "--bg", 4, "round", "600 13px sans-serif"], ["word", `${length}`, "--text", "600 13px sans-serif"],
  ]), ["word", "Job Hunt HQ", "--text-muted", "13px sans-serif"]]);
  const { width, height } = pictureSize(layout), sign = sheet.drawn.at(-1)!;
  expect([sign.right, sign.y]).toEqual([width - 24, height - 24]); // the lower right corner
});
it("has every box and every band where the layout has them, within the edge", () => {
  const layout = layoutFlow(flowOf(apps, settings, "all")!), shapes: string[] = [];
  vi.stubGlobal("Path2D", class { constructor(shape: string) { shapes.push(shape); } rect() {} });
  const bar = vi.spyOn(sheet.to, "fillRect"), moved = vi.spyOn(sheet.to, "translate");
  drawFlow(sheet.to, layout, look);
  expect(moved.mock.calls).toEqual([[24, 24]]);
  expect(bar.mock.calls.slice(1)).toEqual(layout.boxes.map(({ column, top, height }) => [column * 144, top, 10, height]));
  expect(new Set(shapes)).toEqual(new Set(layout.bands.map((band) => shapeOf(band, 144))));
  const names = sheet.drawn.filter(({ what }) => what === "text").slice(0, -1);
  expect(names.map(({ x, y }) => [x, y])).toEqual(layout.boxes.flatMap(({ column, top }) => [13, 31].map((line) => [24 + column * 144 + 14, 24 + top + line]))); // 4 beside the bar, as on the page
});
it("has one size for the same stages, in whole dots, at least 1,600 of them wide", async () => {
  const wide = (columns: number, height = 300.4): FlowLayout => ({ columns, height, boxes: [], bands: [] });
  expect(pictureSize(wide(4))).toEqual({ width: 610, height: 375, scale: expect.any(Number) });
  for (let columns = 2; columns < 20; columns += 1) {
    const { width, height, scale } = pictureSize(wide(columns));
    expect([width - columns * 144, Number.isInteger(height), Number.isInteger(scale), width * scale >= 1600, scale >= 2]).toEqual([34, true, true, true, true]);
  }
  expect(pictureSize(wide(12)).scale).toBe(2);
  const layout = layoutFlow(flowOf(anyJobs(7, 90, ["saved", "applied", "screening", "rejected"]), settings, "all")!), { width, height, scale } = pictureSize(layout);
  const file = flowPicture(layout, look);
  await expect(file).resolves.toBe(sheet.file);
  const { contexts: [drawnOn], calls: [[, type]] } = vi.mocked(HTMLCanvasElement.prototype.toBlob).mock;
  expect([(drawnOn as HTMLCanvasElement).width, (drawnOn as HTMLCanvasElement).height, type]).toEqual([width * scale, height * scale, "image/png"]);
  expect(sheet.to.scale).toHaveBeenCalledWith(scale, scale);
});
it("reads the colours and the font where it is told to", () => {
  const root = document.createElement("div");
  root.style.setProperty("--bg", "#141413");
  root.style.fontFamily = "Georgia, serif";
  document.body.append(root);
  const { token, font } = lookOf(root);
  root.remove();
  expect([token("--bg"), font]).toEqual(["#141413", "Georgia, serif"]);
});
it("says that there is no picture where the browser has no canvas, or cannot do what it takes", async () => {
  const layout = layoutFlow(flowOf(apps, settings, "all")!), none = "The picture could not be made in this browser.";
  vi.stubGlobal("Path2D", undefined);
  await expect(flowPicture(layout, look)).rejects.toThrow(new Error(none));
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(() => null);
  await expect(flowPicture(layout, look)).rejects.toThrow(new Error(none));
});
