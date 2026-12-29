import { describe, it, expect, afterEach } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { App } from "../../src/app/App";
import { createFakeDb } from "../../src/capabilities/fakeDb";
import { absentCapabilities } from "../../src/capabilities/types";
import { browserTimeZone, defaultProfile, defaultSettings } from "../../src/domain/defaults";
import { buildApplication, buildCompany } from "../../src/domain/factories";
import { updateEntry } from "../../src/domain/pickLists";
import type { Application, Company, PickLists, Profile, Settings } from "../../src/domain/types";
import { Repository, RepoError } from "../../src/store/repository";
import { createStore } from "../../src/store/store";
import { startSync } from "../../src/store/sync";
import { createUnsent, UnsentContext } from "../../src/ui/useUnsent";
import { deafDb } from "../store/deafDb";

// Two people at one tracker, who take turns. One has a page of the app, the other works without a page, as Claude does. Each
// hears of the other late, or not at all. Whatever is typed or stored, no word may go without a message. A word that was there
// before and is put back counts as a new one.

const NOW = "2026-09-11T00:00:00.000Z";
/** With and without the name of what was not saved. */
const REFUSED = /This was changed elsewhere in the meantime(\. Nothing was saved)?, and you now see what is stored\.$/;
const GONE = "This row was changed or removed elsewhere, so nothing was removed.";
const LISTS = ["companies", "applications", "contacts", "assets", "answers", "interviews", "prep"];
const RECORDS: Record<string, object> = {
  "settings/main": defaultSettings(browserTimeZone(), NOW),
  "profile/main": { ...defaultProfile(NOW), phones: ["CA", "KR", "US"].map((label, i) => ({ label, value: `${i + 1}` })) },
  "companies/co_1": buildCompany({ name: "Fernway", techStack: ["1"] }, "co_1", NOW),
  "applications/app_1": buildApplication({ companyId: "co_1", title: "Baker", countryId: "CA", channelId: "linkedin", statusId: "applied", tags: ["1", "2"] }, "app_1", NOW),
};

type Words = string[];
/** One thing that both can change. */
interface Spot {
  /** What the person at the page knows it by. */
  box: string;
  /** All that stands there: one word or none, or a list. */
  read: (doc: never) => Words;
  /** Puts a word there without a page. For a list: in place of the one at `at`, or behind them all. */
  put?: (repo: Repository, word: string, at?: string) => Promise<unknown>;
  /** Chosen from these instead of typed. */
  choices?: string[];
  kind?: "tags" | "rows";
}
const one = (value: unknown): Words => (value === undefined || value === null || value === "" ? [] : [String(value)]);
const job = (box: string, field: "city" | "team" | "title"): Spot => ({ box, read: (doc: Application) => one(doc[field]), put: (repo, word) => repo.update("applications", "app_1", { [field]: word }) });
const pay = (box: string, field: "min" | "max"): Spot => ({
  box, read: (doc: Application) => one(doc.comp?.[field]),
  put: (repo, word) => repo.modify("applications", "app_1", (cur) => ({ comp: Object.assign({ currency: "CAD", period: "year" as const }, cur.comp, { [field]: Number(word) }) })),
});
const company = (box: string, field: "hq" | "industry" | "interviewProcess"): Spot => ({ box, read: (doc: Company) => one(doc[field]), put: (repo, word) => repo.update("companies", "co_1", { [field]: word }) });
const stage = (id: string, box: string, field: "label" | "color", choices?: string[]): Spot => {
  const entry = (lists: PickLists) => lists.statuses.find((other) => other.id === id);
  return {
    box, choices, read: (doc: Settings) => one(entry(doc.pickLists)?.[field]),
    put: (repo, word) => repo.modifySettings(({ pickLists }) => ({ pickLists: { ...pickLists, statuses: updateEntry(pickLists.statuses, id, { [field]: word }) } })),
  };
};
const PAGES: [name: string, hash: string, path: string, spots: Spot[]][] = [
  ["a job", "#/applications/app_1", "applications/app_1", [
    job("City", "city"), job("Team", "team"), job("Title", "title"), pay("Min", "min"), pay("Max", "max"),
    { box: "Application status", choices: ["applied", "screening", "oa", "interviewing", "final"], read: (doc: Application) => one(doc.statusId), put: (repo, word) => repo.changeStatus("app_1", word) },
    { box: "Tags", kind: "tags", read: (doc: Application) => doc.tags, put: (repo, word, at) => repo.modify("applications", "app_1", ({ tags }) => ({ tags: at ? tags.filter((tag) => tag !== at) : [...tags, word] })) },
  ]],
  ["a company", "#/companies/co_1", "companies/co_1", [
    company("HQ", "hq"), company("Industry", "industry"), company("Interview process", "interviewProcess"),
    { box: "Tech stack", kind: "tags", read: (doc: Company) => doc.techStack, put: (repo, word, at) => repo.modify("companies", "co_1", ({ techStack }) => ({ techStack: at ? techStack.filter((tag) => tag !== at) : [...techStack, word] })) },
  ]],
  ["Settings", "#/settings", "settings/main", [
    { box: "Follow-up cadence (days)", read: (doc: Settings) => one(doc.followUpCadenceDays), put: (repo, word) => repo.modifySettings(() => ({ followUpCadenceDays: Number(word) })) },
    { box: "Desire weight", read: (doc: Settings) => one(doc.priorityWeights.desire), put: (repo, word) => repo.modifySettings((cur) => ({ priorityWeights: { ...cur.priorityWeights, desire: Number(word) } })) },
    { box: "Fit weight", read: (doc: Settings) => one(doc.priorityWeights.fit), put: (repo, word) => repo.modifySettings((cur) => ({ priorityWeights: { ...cur.priorityWeights, fit: Number(word) } })) },
    stage("offer", "Label offer", "label"), stage("final", "Label final", "label"), stage("offer", "Color offer", "color", ["gray", "blue", "green", "amber", "red", "purple"]),
  ]],
  ["Profile", "#/profile", "profile/main", [
    { box: "Full name", read: (doc: Profile) => one(doc.name), put: (repo, word) => repo.modifyProfile(() => ({ name: word })) },
    { box: "Notice period", read: (doc: Profile) => one(doc.noticePeriod), put: (repo, word) => repo.modifyProfile(() => ({ noticePeriod: word })) },
    { box: "Canada work status", read: (doc: Profile) => one(doc.workAuth.CA?.status), put: (repo, word) => repo.modifyProfile(({ workAuth }) => ({ workAuth: { ...workAuth, CA: { ...(workAuth.CA ?? { needsSponsorship: null, formSentence: "" }), status: word } } })) },
    {
      box: "Phone numbers", kind: "rows", read: (doc: Profile) => doc.phones.map(({ value }) => value).filter(Boolean),
      put: (repo, word, at) => repo.modifyProfile(({ phones }) => {
        if (at && !phones.some(({ value }) => value === at)) throw new RepoError("gone", "It is gone.");
        return { phones: at ? phones.map((row) => (row.value === at ? { ...row, value: word } : row)) : [...phones, { label: "UK", value: word }] };
      }),
    },
  ]],
];

function random(seed: number) {
  let n = seed;
  return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32; };
}
/** Every word that is typed is another one. */
let last = 100;
const word = () => `${++last}`;
const nameOf = (box: HTMLInputElement) => box.getAttribute("aria-label") ?? (box.labels?.[0]?.querySelector(".field-label") ?? box.labels?.[0])?.textContent;
const inFront = () => document.querySelector<HTMLElement>("[role=dialog]") ?? document.body;
const boxes = () => [...inFront().querySelectorAll<HTMLInputElement>("input, select, textarea")];

/** `byKeys`: choices are made with the keys, which pass others on the way and wait at the last one. `over`: from then on it goes no
 * further than to the next thing that it waits for, and its sync stops. */
async function play(seed: number, [, hash, path, spots]: (typeof PAGES)[number], byKeys: boolean, over: AbortSignal) {
  const dice = random(seed * 7919), pick = <T,>(list: readonly T[]): T => list[Math.floor(dice() * list.length)];
  const log: string[] = [];
  /** What went wrong first. A fault inside a save is the repository's to report, so it is looked at after each step as well. */
  let wrong: Error | undefined;
  const fail = (why: string): never => { throw (wrong ??= new Error(`seed ${seed}: ${why}\n${log.join("\n")}`)); };

  const isOver = new Promise<never>((_, stop) => { over.addEventListener("abort", () => stop(over.reason)); });
  isOver.catch(() => {}); // it may be waiting for something else then
  /** For what may never come. */
  const until = <T,>(work: Promise<T>) => Promise.race([isOver, work]);
  /** This always comes, and is waited for in any case: what React has begun here must not reach into the next play. */
  const settle = async () => { await act(() => new Promise<void>((done) => { setTimeout(done, 0); })); over.throwIfAborted(); };

  const real = createFakeDb(), heard = path.startsWith("settings") || path.startsWith("profile") ? path : path.split("/")[0];
  real._load(structuredClone(RECORDS) as Record<string, Record<string, unknown>>);
  const stored = () => structuredClone(real._dump()[path]) as never;
  /** What each of the two has been shown, has ever put somewhere, and puts there in this turn, by place. `eyes`: what they have had
   * before their eyes in this turn. `last`: the word of theirs that was stored last. `again`: a word that they have seen there
   * since, and that was stored again with a change of theirs beside it. */
  const some = () => new Map(spots.map(({ box }) => [box, new Set<string>()]));
  const person = () => ({ shown: some(), mine: some(), turn: some(), eyes: some(), last: new Map<string, string>(), again: new Map<string, string>(), news: [] as object[] });
  const people = { page: person(), other: person() };
  /** What each box of the page knows: all that was in it since the last text that was new to it. `strange`: boxes that got news of a
   * text that is new to them while somebody typed in them, in this turn. They do not go over that, whatever is stored by now. */
  const inBox = some(), strange = new Set<string>();
  const open = (who: "page" | "other") => {
    const deaf = deafDb(real, ["settings/main", "profile/main", ...LISTS]);
    const doc = (at: string) => {
      const ref = deaf.db.doc(at);
      return { ...ref, set: async (body: Record<string, unknown>) => {
        const [was, is] = [stored(), body as never], { shown, mine, turn, eyes, last, again } = people[who];
        for (const { box, read, kind } of spots) {
          const [before, after] = [read(was), read(is)];
          for (const gone of before.filter((text) => !after.includes(text))) {
            if (!shown.get(box)!.has(gone) && !mine.get(box)!.has(gone)) fail(`the ${who} went over "${gone}" in ${box}, which was never shown there`);
            if (!kind && !eyes.get(box)!.has(gone) && ![last, again].some((words) => words.get(box) === gone)) fail(`the ${who} went over "${gone}" in ${box}, which was not there when they looked`);
          }
          if (after[0] !== before[0]) { last.set(box, after[0]); again.delete(box); }
          else if (eyes.get(box)!.has(after[0])) again.set(box, after[0]);
          for (const put of after.filter((text) => !before.includes(text))) if (!turn.get(box)!.has(put)) fail(`the ${who} put "${put}" back in ${box}`);
        }
        await ref.set(body);
        for (const { news } of Object.values(people)) news.push(stored());
      } };
    };
    return { ...deaf, db: { ...deaf.db, doc } as unknown as DB };
  };
  const [page, other] = [open("page"), open("other")];
  for (const { hear } of [page, other]) for (const at of ["settings/main", "profile/main", ...LISTS]) await hear(at);
  const store = createStore(), sync = startSync(other.db, store, { homeTz: browserTimeZone(), now: () => NOW });
  over.addEventListener("abort", () => sync.stop());
  await until(sync.ready);
  const repo = new Repository(other.db, store, () => NOW);
  window.location.hash = hash;
  const app = <App capabilities={{ ...absentCapabilities(), db: Promise.resolve(page.db), user: Promise.resolve({ canEdit: async () => true }) }} />;
  render(<UnsentContext value={createUnsent()}>{app}</UnsentContext>);
  const isHere = () => boxes().some((box) => nameOf(box) === (spots[0].box));
  await waitFor(() => expect(isHere()).toBe(true), { timeout: 10_000 });
  await settle();

  const seenToasts = new WeakSet<Element>(), said: string[] = [];
  const boxOf = (name: string) => boxes().find((box) => nameOf(box) === name) ?? fail(`no "${name}" on the page`);
  const onPage = ({ box, kind }: Spot): Words => {
    if (kind === "tags") return [...boxOf(box).closest(".tags")!.querySelectorAll(".chip")].map((chip) => chip.firstChild!.textContent!);
    if (kind === "rows") return boxes().filter((one) => new RegExp(`^${box} \\d+ Number$`).test(nameOf(one) ?? "")).map((one) => one.value).filter(Boolean);
    return one(boxOf(box).value);
  };
  const withOther = (spot: Spot): Words => {
    const { settings, profile, applications, companies } = store.getState();
    return spot.read((path === "settings/main" ? settings : path === "profile/main" ? profile : { ...applications, ...companies }[path.split("/")[1]]) as never);
  };
  /** Takes note of all that each of them has before their eyes, and of new messages. `typing`: the box that has unsaved words in it. */
  const look = (typing?: string) => {
    const sees = (who: "page" | "other", box: string, words: Words) => { for (const text of words) for (const all of [people[who].shown, people[who].eyes]) all.get(box)!.add(text); };
    if (isHere()) for (const spot of spots) if (spot.box !== typing) {
      const words = onPage(spot), known = inBox.get(spot.box)!, [text = ""] = words;
      sees("page", spot.box, words);
      if (!known.has(text)) known.clear();
      known.add(text);
    }
    for (const spot of spots) sees("other", spot.box, withOther(spot));
    for (const toast of document.querySelectorAll(".toast")) if (!seenToasts.has(toast)) { seenToasts.add(toast); said.push(toast.querySelector("p")!.textContent!); }
  };
  const notices = () => [...document.querySelectorAll("[role=alert] span")].map((notice) => notice.textContent!);
  const tellsOf = (text: string) => [...said, ...notices()].filter((message) => message.includes(`"${text}"`)).length;

  /** The next news for one of them, or a later one when some never came. */
  const hear = async (who: "page" | "other", typing?: string) => {
    const { news } = people[who];
    if (news.length === 0) return;
    news.splice(0, dice() < 0.7 ? 0 : Math.floor(dice() * news.length));
    log.push(`the ${who} hears ${JSON.stringify(spots.map((spot) => spot.read(news[0] as never)))}`);
    for (const { box, read } of spots) if (box === typing) {
      const [text = ""] = read(news[0] as never);
      if (!inBox.get(box)!.has(text)) { strange.add(box); inBox.get(box)!.clear(); }
    }
    await act(async () => { ({ page, other })[who].late(heard, news.shift()!); });
    await settle();
    look(typing);
  };
  const begin = (who: "page" | "other") => {
    for (const words of [...people[who].turn.values(), ...people[who].eyes.values()]) words.clear();
    if (who === "page") strange.clear();
  };
  const puts = (who: "page" | "other", { box }: Spot, text: string) => { for (const words of [people[who].mine, people[who].turn]) words.get(box)!.add(text); };

  /** Words that the page has had in this box, and that do not stand there now. */
  const olds = ({ box, read, kind, choices }: Spot) => (kind || choices ? [] : [...inBox.get(box)!].filter((text) => text !== "" && text !== read(stored())[0]));
  /** The other one, who has heard of everything, puts one back in the box in which the person is typing. The page hears of it, or not yet. */
  const putBack = async (spot: Spot) => {
    for (let asked = -1; asked !== page.asked.length;) { asked = page.asked.length; await settle(); } // the page is through
    while (people.other.news.length > 0) await hear("other", spot.box);
    if (olds(spot).length === 0) return;
    begin("other");
    look(spot.box);
    const text = pick(olds(spot));
    puts("other", spot, text);
    log.push(`the other puts ${text} back in ${spot.box}`);
    await until(spot.put!(repo, text));
    while (people.page.news.length > 0 && dice() < 0.9) await hear("page", spot.box);
  };

  /** The person at the page changes one to three things, and does not always wait for the storage. */
  const atPage = async () => {
    begin("page");
    look();
    const typed: { spot: Spot; text: string; was: Words; alone: boolean }[] = [], before = said.length, count = 1 + Math.floor(dice() * 3);
    let quiet = 0; // changes that a message without a text speaks of
    /** Lists out of which the person took something again. */
    const thinned = new Set<Spot>();
    for (let i = 0; i < count; i++) {
      look();
      const spot = pick(spots), { box, kind, choices } = spot, was = onPage(spot);
      let at = box;
      if (kind === "tags" && was.length > 0 && dice() < 0.5) {
        quiet++;
        thinned.add(spot);
        if (dice() < 0.5) { log.push(`Backspace in ${box}`); fireEvent.keyDown(boxOf(box), { key: "Backspace" }); }
        else { const text = pick(was); log.push(`remove ${text} from ${box}`); fireEvent.click(document.querySelector(`[aria-label="Remove ${text}"]`)!); }
        if (dice() < 0.5) await settle();
        continue;
      }
      if (kind === "rows") {
        const rows = boxes().filter((one) => new RegExp(`^${box} \\d+ Number$`).test(nameOf(one) ?? ""));
        if (rows.length === 0) continue;
        const row = nameOf(pick(rows))!;
        if (dice() < 0.2) { quiet++; thinned.add(spot); log.push(`remove ${row}`); fireEvent.click(document.querySelector(`[aria-label="Remove ${row.replace(" Number", "")}"]`)!); continue; }
        at = row;
      }
      const text = choices ? pick(choices.filter((choice) => choice !== was[0])) : word();
      puts("page", spot, text);
      typed.push({ spot, text, was, alone: count === 1 });
      log.push(`${choices ? "choose" : "type"} ${text} in ${at}`);
      if (choices && byKeys) for (let steps = Math.floor(dice() * 3); steps > 0; steps--) {
        const passed = pick(choices);
        log.push(`by way of ${passed}`);
        fireEvent.keyDown(boxOf(at), { key: "ArrowDown" });
        fireEvent.change(boxOf(at), { target: { value: passed } });
        if (dice() < 0.4) await hear("page", box);
      }
      if (choices && byKeys) fireEvent.keyDown(boxOf(at), { key: "ArrowDown" });
      fireEvent.change(boxOf(at), { target: { value: text } });
      if (choices && byKeys) {
        if (dice() < 0.5) await hear("page", box);
        if (dice() < 0.5) fireEvent.keyDown(boxOf(at), { key: "Enter" });
        else fireEvent.blur(boxOf(at));
      }
      if (choices) quiet++;
      else {
        // While they are typing, news comes in, or somebody puts back what was there before.
        if (kind !== "rows" && dice() < 0.2) await hear("page", box);
        if (olds(spot).length > 0 && dice() < 0.3) await putBack(spot);
        if (kind === "tags") fireEvent.keyDown(boxOf(at), { key: "Enter" });
        else if (kind !== "rows" && dice() < 0.1) {
          log.push("and go to another page and back");
          act(() => { window.location.hash = "#/answers"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
          await settle();
          act(() => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
          await waitFor(() => expect(isHere()).toBe(true));
          await settle();
        }
        else fireEvent.blur(boxOf(at));
      }
      inBox.get(box)!.add(text);
      if (dice() < 0.5) { await settle(); look(); }
      if (dice() < 0.2) await hear("page");
    }
    await settle();
    await settle();
    look();
    if (wrong) throw wrong;
    const plain = said.slice(before).filter((message) => REFUSED.test(message) || message === GONE).length;
    let lostChoice = false;
    typed.forEach(({ spot, text, was, alone }, i) => {
      if (thinned.has(spot) || typed.slice(i + 1).some((later) => later.spot === spot && spot.kind === undefined)) return; // they changed it again
      const there = spot.read(stored()), is = there.includes(text);
      if (spot.choices) lostChoice ||= !is;
      else if (spot.kind === "rows" ? !is && tellsOf(text) === 0 && !typed.some((later) => later.spot === spot && later.text !== text) : tellsOf(text) !== (is ? 0 : 1)) fail(`"${text}" for ${spot.box} is ${is ? "" : "not "}stored, and ${tellsOf(text)} messages have it: ${JSON.stringify(said)} ${JSON.stringify(notices())}`);
      if (is || spot.kind || strange.has(spot.box)) return;
      const { last, again } = people.page;
      if (there[0] === last.get(spot.box) && !again.has(spot.box) && !spot.choices) fail(`"${text}" for ${spot.box} was refused for the person's own "${there}"`);
      if (alone && JSON.stringify(was) === JSON.stringify(there)) fail(`"${text}" for ${spot.box} was refused although the page showed "${there}"`);
    });
    if (lostChoice && plain === 0) fail(`a choice was not saved, and nobody said so: ${JSON.stringify(typed.map(({ text }) => text))}`);
    if (plain > quiet) fail(`${plain} messages for ${quiet} changes: ${JSON.stringify(said.slice(before))}`);
    if (document.body.textContent!.includes("Not saved yet.")) fail("a text still waits in its box");
  };

  /** The other one does one or two things, the second at times before the first is through. Some of it puts an old word back. */
  const elsewhere = async () => {
    begin("other");
    look();
    const works = Array.from({ length: 1 + Math.floor(dice() * 2) }, () => {
      const spot = pick(spots), was = withOther(spot), before = olds(spot).filter((text) => text !== was[0]);
      const text = before.length > 0 && dice() < 0.3 ? pick(before) : spot.choices ? pick(spot.choices.filter((choice) => choice !== was[0])) : word();
      const at = spot.kind && was.length > 0 && dice() < 0.6 ? pick(was) : undefined;
      return { spot, text, at, was };
    });
    const work = async ({ spot, text, at, was }: (typeof works)[number]) => {
      puts("other", spot, text);
      const refused = await until(spot.put!(repo, text, at).then(() => null, (e: RepoError) => e.code));
      log.push(`the other puts ${text} in ${spot.box}${at ? `, for ${at}` : ""}: ${refused ?? "saved"}`);
      const there = spot.read(stored());
      if (refused === null && !(spot.kind === "tags" && at) && !there.includes(text) && works.length === 1) fail(`"${text}" is not stored`);
      if (wrong) throw wrong;
      if (refused !== null && refused !== "changed_elsewhere" && refused !== "gone") fail(`"${text}" was refused as ${refused}`);
      if (refused === "changed_elsewhere" && JSON.stringify(was) === JSON.stringify(there)) fail(`"${text}" was refused although "${there}" was shown`);
    };
    if (dice() < 0.5) await Promise.all(works.map(work));
    else for (const one of works) { look(); await work({ ...one, was: withOther(one.spot) }); }
    look();
  };

  look();
  for (let i = 0; i < 16; i++) {
    const roll = dice();
    if (roll < 0.35) await atPage();
    else if (roll < 0.65) await elsewhere();
    else await hear(roll < 0.85 ? "page" : "other");
    if (wrong) throw wrong;
  }
  // In the end both have heard of everything.
  for (const who of ["page", "other"] as const) { people[who].news.splice(0, Math.max(0, people[who].news.length - 1)); await hear(who); }
  for (const spot of spots) {
    const is = spot.read(stored());
    if (JSON.stringify(onPage(spot)) !== JSON.stringify(is) || JSON.stringify(withOther(spot)) !== JSON.stringify(is)) fail(`${spot.box} is ${is}, the page has ${onPage(spot)} and the other ${withOther(spot)}`);
  }
  return { refused: said.length, log };
}

/** What they do, on which page, from which seeds, and whether the choices are made with the keys. */
const PLAYS: [does: string, page: (typeof PAGES)[number], seeds: number[], byKeys: boolean][] = [
  ...PAGES.map((page): (typeof PLAYS)[number] => [`lose no word without a message in ${page[0]}`, page, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], false]),
  // In 118 and 138, old news that had the same as the choice once made it go without a word.
  ...PAGES.filter(([, , , spots]) => spots.some(({ choices }) => choices)).map((page): (typeof PLAYS)[number] => [`nor where the choices are made with the keys, and store none that is only passed, in ${page[0]}`, page, [101, 102, 103, 104, 105, 106, 118, 138], true]),
];

describe("two people who take turns, and hear of each other late or not at all", () => {
  /** The play that runs, or ran last. It has come to its end when `end` is there. */
  let over = new AbortController(), end: Promise<unknown> = Promise.resolve();
  // When the time of a test is up, vitest goes on to the next one, and what the test was at goes on too. So a play is ended here, and
  // only then does its page go, as after every test.
  afterEach(async () => { over.abort(); await end; });

  describe.each(PLAYS)("%s", (_, page, seeds, byKeys) => {
    /** How many there were in each play that has come to its end. */
    const messages: number[] = [];
    it.each(seeds)(`${page[0]}, seed %i`, async (seed) => {
      over = new AbortController();
      const played = play(seed, page, byKeys, over.signal);
      end = played.catch(() => {});
      messages.push((await played).refused);
    }, 60_000);

    it("have met, so that there were messages", ({ skip }) => {
      if (messages.length < seeds.length) skip(); // a play was left out, or failed
      expect(messages.reduce((all, some) => all + some)).toBeGreaterThan(0);
    });
  });
});
