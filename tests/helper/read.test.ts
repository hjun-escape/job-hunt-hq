// @vitest-environment node
// @ts-expect-error It brings no types.
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";
import { htmlToText, oneLine, readList, readPost } from "../../helper/read.mjs";
import { visibleText } from "../../helper/visible.mjs";
import { expectProportion } from "./proportion";
import ashbyBoard from "./samples/ashby-board.json";
import greenhousePost from "./samples/greenhouse-job.json";
import leverPost from "./samples/lever-job.json";

/** How often the helper has looked for what nobody can see. That takes a while also for a short line. */
const looks = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../helper/visible.mjs", async (original) => {
  const real = await original<typeof import("../../helper/visible.mjs")>();
  const visibleText = (text: string) => {
    looks.count++;
    return real.visibleText(text);
  };
  return { ...real, visibleText };
});

/** A Lever post with this country, its own place and the list of its places. */
const lever = (country: unknown, location: unknown, ...allLocations: unknown[]) =>
  readPost("lever", { text: "A", country, categories: { location, allLocations } }, "b");

/** An Ashby post with these places, each with the country of its address. */
const ashby = (...at: [unknown, unknown][]) => {
  const [first, ...more] = at.map(([location, addressCountry]) => ({ location, address: { postalAddress: { addressCountry } } }));
  return readPost("ashby", { title: "A", ...first, secondaryLocations: more }, "b");
};

/** What a page never draws. The end of all but `template` is found without a look at the tags inside. */
const RAW = ["script", "style", "title", "iframe", "noscript", "noembed", "noframes"];
const { document } = new JSDOM("").window;

/** The words that a page made of this HTML shows, without the spaces and line breaks between them. */
function shown(html: string) {
  document.body.innerHTML = html;
  for (const hidden of document.body.querySelectorAll(["template", ...RAW].join())) hidden.remove();
  return withoutSpaces(visibleText(document.body.textContent));
}
const withoutSpaces = (text: string) => text.replace(/\s+/g, "");

/** A text as signs that show nothing: one for each of its bytes. */
const hide = (text: string) => [...Buffer.from(text)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");

describe("readPost", () => {
  it("reads a Greenhouse post", () => {
    expect(readPost("greenhouse", greenhousePost, "cloverlegal")).toEqual({
      title: "Data Analyst",
      company: "Clover Legal",
      board: "cloverlegal",
      places: ["Seoul, South Korea"],
      countries: [null],
      closesAt: "2026-12-28T02:45:00-05:00",
      text: "About us\n\nWe read contracts & forms.\n\n- SQL\n- Clear writing",
    });
  });

  it("reads an Ashby post: every place once, no pasted picture, no company", () => {
    expect(readPost("ashby", ashbyBoard.jobs[0], "sablemedia")).toEqual({
      title: "Product Manager",
      board: "sablemedia",
      places: ["Toronto", "Remote, Canada"],
      countries: ["Canada", "Canada"],
      text: "Before\nafter\nthe picture",
    });
  });

  it("reads a Lever post with its requirements", () => {
    expect(readPost("lever", leverPost, "OakLine")).toEqual({
      title: "Platform Engineer",
      board: "OakLine",
      places: ["Berlin", "Lyon, France"],
      countries: ["DE", null],
      text: "The team.\n\nWhat you bring\n- Go\n- Patience\n\nBenefits.",
    });
  });

  it("gives the board's name back as it came", () => {
    expect(readPost("ashby", ashbyBoard.jobs[0], "100%25 Oakline")).toHaveProperty("board", "100%25 Oakline");
  });

  it("reads Greenhouse's HTML as escaped once and not twice", () => {
    const content = "&lt;p&gt;a &amp;amp;lt;b&amp;amp;gt; &amp;lt;i&amp;gt;&lt;/p&gt;";
    expect(readPost("greenhouse", { title: "A", content }, "b")).toHaveProperty("text", "a &lt;b&gt; <i>");
  });

  it("takes Lever's own place when it lists none", () => {
    const at = (categories: unknown) => readPost("lever", { ...leverPost, country: null, categories }, "b");
    for (const allLocations of [undefined, null, [], [" "], "Paris"]) {
      expect(at({ location: "Lyon, France", allLocations })).toMatchObject({ places: ["Lyon, France"], countries: [null] });
    }
    expect(at(null)).toMatchObject({ places: [], countries: [] });
  });

  it("takes each part of a Lever post that is there", () => {
    const text = (parts: object) => readPost("lever", { text: "A", ...parts }, "b")!.text;
    expect(text({})).toBe("");
    expect(text({ additionalPlain: "End." })).toBe("End.");
    expect(text({ lists: [{ text: "Tasks" }, { content: "<li>Go</li>" }, {}, null, { text: "Pay &\nplace", content: "Fair" }] })).toBe(
      "Tasks\n\n- Go\n\nPay & place\nFair",
    );
  });

  it("is no post without a title", () => {
    for (const data of [null, [], "x", {}, { title: "  " }, { title: 5 }]) expect(readPost("greenhouse", data, "b")).toBeNull();
    expect(readPost("greenhouse", { title: "\u202e\u{e0041}" }, "b")).toBeNull();
    expect(readPost("lever", { title: "A" }, "b")).toBeNull();
    expect(readPost("ashby", undefined, "b")).toBeNull();
  });

  it("survives fields of the wrong kind", () => {
    expect(readPost("greenhouse", { title: " A\n b ", location: 5, content: {}, application_deadline: "soon" }, "b")).toEqual({
      title: "A b",
      board: "b",
      places: [],
      countries: [],
      text: "",
    });
    const wrong = [null, 5, "x", [], {}, [null], [5], [[]]];
    for (const it of wrong) {
      const ashbyJob = { title: "A", location: it, address: it, secondaryLocations: it, descriptionPlain: { it } };
      expect(readPost("ashby", ashbyJob, "b")).toMatchObject({ title: "A", text: "" });
      expect(readPost("ashby", { title: "A", secondaryLocations: [{ location: "Seoul", address: { postalAddress: it } }] }, "b")).toEqual(
        { title: "A", board: "b", places: ["Seoul"], countries: [null], text: "" },
      );
      expect(readPost("lever", { text: "A", categories: it, lists: it, country: [it] }, "b")).toEqual(
        { title: "A", board: "b", places: [], countries: [], text: "" },
      );
    }
  });

  it("keeps a closing date only when it says the day, the time and the offset", () => {
    const closing = (application_deadline: unknown) => readPost("greenhouse", { title: "A", application_deadline }, "b");
    for (const date of ["2026-12-28T02:45:00Z", "2026-12-28T02:45:00.000+05:30"]) expect(closing(date)).toHaveProperty("closesAt", date);
    const others = ["", "2026-12-28", "2026-12-28T02:45:00", "2026-13-28T02:45:00Z", "2026-12-28T02:45:00Z, or later"];
    for (const date of [null, 1798443900000, ...others]) {
      expect(closing(date)).not.toHaveProperty("closesAt");
    }
  });

  it.each(["2026-02-30T10:00:00Z", "2026-02-29T10:00:00Z", "2026-11-31T23:59:59-05:00"])("%s is no closing date", (day) =>
    expect(readPost("greenhouse", { title: "A", application_deadline: day }, "b")).not.toHaveProperty("closesAt"),
  );

  it.each(["2028-02-29T10:00:00Z", "2026-12-31T23:59:59-05:00"])("%s is a closing date", (day) =>
    expect(readPost("greenhouse", { title: "A", application_deadline: day }, "b")).toHaveProperty("closesAt", day),
  );

  it("names a place once and keeps title, company and place to one line of 300 characters", () => {
    const long = `${"x".repeat(299)}\u{1f600}`;
    const location = { name: `c\t\u00a0${"d ".repeat(300)}` };
    const post = readPost("greenhouse", { title: long, company_name: "b".repeat(400), location }, "b")!;
    expect(post.title).toBe("x".repeat(299)); // not half of a sign
    expect(post.company).toBe("b".repeat(300));
    expect(post.places).toEqual([expect.stringMatching(/^c d d .*d$/)]);
    expect(post.places[0].length).toBeLessThanOrEqual(300);
    const places = { location: "Seoul", secondaryLocations: [{ location: "Busan" }, { location: " Seoul\n" }, { location: "" }] };
    expect(readPost("ashby", { title: "A", ...places }, "b")).toHaveProperty("places", ["Seoul", "Busan"]);
  });

  it("cuts a very long text and says so", () => {
    const post = readPost("ashby", { title: "A", descriptionPlain: "x".repeat(60_000) }, "b")!;
    expect(post.text).toHaveLength(50_000);
    expect(post.textCut).toBe(true);
    expect(readPost("ashby", { title: "A", descriptionPlain: "x".repeat(50_001) }, "b")).toHaveProperty("textCut", true);
    expect(readPost("ashby", { title: "A", descriptionPlain: "x".repeat(50_000) }, "b")).not.toHaveProperty("textCut");
  });
});

describe("the places of a post", () => {
  it("gives Lever's country to the post's own place, which stands first", () => {
    expect(lever("DE", "Berlin", "Lyon, France", "Berlin")).toMatchObject({ places: ["Berlin", "Lyon, France"], countries: ["DE", null] });
    expect(lever("US", "Toronto, Canada", "New York")).toMatchObject({ places: ["Toronto, Canada", "New York"], countries: ["US", null] });
    expect(lever("US", undefined, "Austin", "Boston")).toMatchObject({ places: ["Austin", "Boston"], countries: ["US", null] });
    expect(lever(null, "Lyon, France")).toMatchObject({ places: ["Lyon, France"], countries: [null] });
  });

  it("knows Lever's own place in the list, however it is spaced and however often it stands there", () => {
    expect(lever("GB", " London", "Leeds", "London ", "Lon\u200bdon", "Leeds")).toMatchObject({
      places: ["London", "Leeds"], countries: ["GB", null],
    });
    expect(lever("GB", " ", "", 5, "Leeds", "London", "Leeds")).toMatchObject({ places: ["Leeds", "London"], countries: ["GB", null] });
  });

  it("gives each place on Ashby the country of its own address", () => {
    expect(ashby(["Toronto", "Canada"], ["Remote", "USA"], ["Remote", "Canada"], ["Remote", "USA"]))
      .toMatchObject({ places: ["Toronto", "Remote", "Remote"], countries: ["Canada", "USA", "Canada"] });
    expect(ashby(["", "Canada"], ["Oslo", null])).toMatchObject({ places: ["Canada", "Oslo"], countries: ["Canada", null] });
  });

  it("reads a country that stands directly under Ashby's address", () => {
    const at = (address: unknown) =>
      readPost("ashby", { title: "A", location: "Toronto", address, secondaryLocations: [{ location: "Oslo", address }] }, "b");
    const read = { places: ["Toronto", "Oslo"], countries: ["Canada", "Canada"] };
    for (const postalAddress of [undefined, null, "x", {}, { addressCountry: " " }, { addressCountry: 5 }]) {
      expect(at({ postalAddress, addressCountry: "Canada" })).toMatchObject(read);
    }
    expect(at({ postalAddress: { addressCountry: "Canada" }, addressCountry: "USA" })).toMatchObject(read);
  });

  it("gives Greenhouse's one line as it stands", () => {
    expect(readPost("greenhouse", { title: "A", content: "", location: { name: "Toronto / New York, USA" } }, "b"))
      .toMatchObject({ places: ["Toronto / New York, USA"], countries: [null] });
    expect(readPost("greenhouse", { title: "A", content: "" }, "b")).toMatchObject({ places: [], countries: [] });
  });

  it("changes no word of a board, also where place and country contradict each other or say little", () => {
    const words = ["us", "Korea, Republic of", "EU", "ZZ", "DE, UK", "대한민국", "Anywhere", "constructor"];
    for (const word of words) {
      expect(ashby(["Oslo", word])).toMatchObject({ places: ["Oslo"], countries: [word] });
      expect(lever(word, "Oslo")).toMatchObject({ places: ["Oslo"], countries: [word] });
      expect(lever(null, word)).toMatchObject({ places: [word], countries: [null] });
    }
  });

  it("names a post's place by its country when the board says nothing else", () => {
    expect(lever("US", "")).toMatchObject({ places: ["US"], countries: ["US"] });
    expect(ashby([null, "Canada"], ["", "USA"], [undefined, null])).toMatchObject({ places: ["Canada", "USA"], countries: ["Canada", "USA"] });
  });

  it("gives a place and a country as one line, of 300 and of 100 characters at most", () => {
    const hidden = `\u202e${hide("one")}\u200b`;
    const read = { places: ["New York", "Oslo"], countries: ["United States", null] };
    expect(ashby([` New \tYork${hidden}\n`, `United\u2028States ${hidden}`], ["Oslo", hidden])).toMatchObject(read);
    expect(lever(`United \r\n States${hidden}`, `New\u00a0York${hidden}`, `${hidden}Oslo`, hidden)).toMatchObject(read);

    const long = "x".repeat(400);
    const cut = { places: [long.slice(0, 300), long.slice(0, 100)], countries: [long.slice(0, 100), long.slice(0, 100)] };
    expect(ashby([long, long], ["", long])).toMatchObject(cut);
    expect(lever(long, long, long)).toMatchObject({ places: [long.slice(0, 300)], countries: [long.slice(0, 100)] });
  });

  /** A place with this name, as each service gives it. */
  const named = (name: string) => [
    readPost("greenhouse", { title: "A", location: { name } }, "b"), ashby([name, null]), ashby(["Oslo", null], [name, null]), lever(null, name), lever(null, "Oslo", name),
  ];

  it.each([
    ["London\nParis, France", "London; Paris, France"],
    ["London\r\nParis\u2028Oslo", "London; Paris; Oslo"],
    [" London \n \u200b\n\n Paris\n", "London; Paris"],
    ["\nNew\tYork\n", "New York"],
    // What parts them already is not said twice.
    ["London,\nParis;\nOslo, Norway", "London; Paris; Oslo, Norway"],
    ["London\n,\nParis", "London; Paris"],
    ["Oslo ,\nParis", "Oslo; Paris"],
    // A sign that parts nothing stays as the board wrote it.
    ["Oslo,", "Oslo,"],
  ])("puts a sign for a line break between two places: %j", (name, place) => {
    for (const post of named(name)) expect(post!.places.at(-1)).toBe(place);
    expect(readList("greenhouse", { jobs: [{ id: 1, title: "A", location: { name } }] })!.jobs[0]).toHaveProperty("places", [place]);
  });

  it("puts a space for a line break everywhere else, also where the place has the same words", () => {
    const words = "South\nKorea";
    expect(readPost("greenhouse", { title: words, company_name: words, location: { name: words } }, "b")).toMatchObject({
      title: "South Korea", company: "South Korea", places: ["South; Korea"],
    });
    const at = { location: words, address: { postalAddress: { addressCountry: words } } };
    const read = { title: "South Korea", places: ["South; Korea", "South Korea"], countries: ["South Korea", "South Korea"] };
    expect(readList("ashby", { jobs: [{ id: "0a1b2c3d-4e5f-4a6b-8c7d-000000000001", title: words, ...at, secondaryLocations: [{ ...at, location: "" }] }] })!.jobs[0])
      .toMatchObject(read);
  });

  it("ends a place and a country before an emoji that would be cut", () => {
    const place = `${"x".repeat(299)}\u{1f600}`;
    const country = `${"y".repeat(99)}\u{1f600}`;
    const read = { places: ["x".repeat(299)], countries: ["y".repeat(99)] };
    expect(ashby([place, country])).toMatchObject(read);
    expect(lever(country, place)).toMatchObject(read);
    expect(readPost("greenhouse", { title: "A", location: { name: place } }, "b")).toHaveProperty("places", read.places);
  });

  it.each([
    ["a flag", "\u{1f1eb}\u{1f1f7}"], ["a family", "👨\u200d👩\u200d👧\u200d👦"],
    ["a couple, each with a tone of skin", "👩\u{1f3fd}\u200d❤\ufe0f\u200d👨\u{1f3ff}"], ["a keycap", "1\ufe0f\u20e3"], ["a tone of skin", "👍\u{1f3fd}"],
    ["a letter with marks", "e\u0301\u0302\u0303"], ["a Korean letter in parts", "\u1112\u1161\u11ab"],
  ])("ends a place that is cut before %s", (_, sign) => {
    for (let before = 301 - sign.length; before < 300; before++) {
      const start = "x".repeat(before);
      for (const post of named(`${start}${sign} and more`)) expect(post!.places.at(-1)).toBe(start);
    }
    // What just fits stays.
    const fits = `${"x".repeat(300 - sign.length)}${sign}`;
    for (const post of named(`${fits} and more`)) expect(post!.places.at(-1)).toBe(fits);
  });

  it("cuts no flag in two, however many stand in a row, and does not lose a place to a sign without end", () => {
    for (const start of ["", "x", "xy", "xyz"]) {
      const [place] = named(`${start}${"\u{1f1eb}\u{1f1f7}".repeat(100)}`)[0]!.places;
      expect(place).toBe(`${start}${"\u{1f1eb}\u{1f1f7}".repeat(start ? 74 : 75)}`);
    }
    expect(named(`${"👩\u200d".repeat(200)}👩`)[0]!.places[0].length).toBeGreaterThan(290);
  });

  it("says that a place was cut, and only then", () => {
    const towns = (letters: number) => `${"x".repeat(letters - 1)}y`;
    for (const post of named(towns(301))) expect(post).toHaveProperty("placesCut", true);
    for (const post of [...named(towns(300)), ...named(` \n${towns(300)}${" \u200b".repeat(300)}`)]) expect(post).not.toHaveProperty("placesCut");
    // Without a name a place goes by its country, of which there are 100 characters.
    expect(ashby(["", towns(101)])).toHaveProperty("placesCut", true);
    expect(lever(towns(101), "")).toHaveProperty("placesCut", true);
    expect(ashby(["", towns(100)])).not.toHaveProperty("placesCut");
    // Nothing else that is cut counts.
    expect(readPost("greenhouse", { title: towns(301), company_name: towns(301), content: "x".repeat(50_001) }, "b")).not.toHaveProperty("placesCut");
  });

  it("says that a place was cut, also when another one already has the same 300 characters", () => {
    const [short, long] = ["x".repeat(300), "x".repeat(301)];
    for (const [one, other] of [[short, long], [long, short], [long, `${long}y`]]) {
      const read = { places: [short], placesCut: true };
      expect(ashby([one, null], [other, null])).toMatchObject(read);
      expect(lever(null, one, other)).toMatchObject(read);
      expect(lever(null, "", one, other)).toMatchObject(read);
    }
    expect(lever(null, short, short, ` ${short}\n`)).not.toHaveProperty("placesCut");
    // A country that is cut beside the name of a place loses no place.
    const country = "x".repeat(101);
    for (const post of [ashby(["Oslo", country], ["Oslo", `${country}y`]), lever(country, "Oslo", "Oslo")]) {
      expect(post!.places).toEqual(["Oslo"]);
      expect(post).not.toHaveProperty("placesCut");
    }
  });

  it("says that places were left out, and only then", () => {
    const towns = (count: number) => Array.from({ length: count }, (_, i) => `Town ${i}`);
    const both = (names: unknown[]) => [lever(null, ...(names as [unknown])), lever(null, "", ...names), ashby(...names.map((name): [unknown, null] => [name, null]))];
    const nothing = ["Town 3", " Town\t3\n", "To\u200bwn 3", "", " \u200b", null, 5];
    for (const post of [...both(towns(50)), ...both([...towns(50), ...nothing]), ...both([...nothing, ...towns(50)]), ...both([]), ...both(["Oslo"])]) {
      expect(post).not.toHaveProperty("placesCut");
    }
    for (const post of [...both(towns(51)), ...both([...towns(50), ...nothing, "Oslo"])]) {
      expect(post).toMatchObject({ places: towns(50), placesCut: true });
    }
  });

  it("reads a list of places up to its 1,000th entry, and says when another place stands behind that", () => {
    const many = (count: number, ...more: unknown[]) => [...Array(count).fill("Oslo"), ...more];
    const at = (location: unknown) => ({ location, address: { postalAddress: { addressCountry: "Norway" } } });
    const both = (names: unknown[]) => [
      lever("Norway", "Oslo", ...names), readPost("ashby", { title: "A", ...at("Oslo"), secondaryLocations: names.map(at) }, "b"),
    ];
    for (const post of both(many(999, "Bergen"))) {
      expect(post).toMatchObject({ places: ["Oslo", "Bergen"] });
      expect(post).not.toHaveProperty("placesCut");
    }
    for (const post of both(many(1_000, "Bergen"))) expect(post).toMatchObject({ places: ["Oslo"], placesCut: true });
    for (const post of both(many(1_000, "Oslo", " Oslo\n", "Os\u200blo", ...many(5_000), "Bergen"))) {
      expect(post).toMatchObject({ places: ["Oslo"], placesCut: true });
    }
    // Nothing is lost when no other place stands there.
    for (const post of both(many(1_000, "Oslo", " Oslo\n", "Os\u200blo", ...many(5_000)))) {
      expect(post).toMatchObject({ places: ["Oslo"], countries: ["Norway"] });
      expect(post).not.toHaveProperty("placesCut");
    }
    for (const nothing of ["", " \u200b", null, 5, {}]) {
      expect(lever("Norway", "Oslo", ...many(1_000, nothing))).not.toHaveProperty("placesCut");
      expect(lever("Norway", "", ...Array(2_000).fill(nothing))).toMatchObject({ places: ["Norway"], countries: ["Norway"] });
      expect(lever("Norway", "", ...Array(2_000).fill(nothing))).not.toHaveProperty("placesCut");
    }
    // On Ashby another country makes another place.
    const abroad = { ...at("Oslo"), address: { postalAddress: { addressCountry: "Sweden" } } };
    expect(readPost("ashby", { title: "A", ...at("Oslo"), secondaryLocations: [...many(1_000).map(at), abroad] }, "b")).toHaveProperty("placesCut", true);
  });

  it("keeps a place on Ashby twice when only one of them has a country", () => {
    const read = { places: ["Toronto", "Toronto"], countries: ["Canada", null] };
    expect(ashby(["Toronto", "Canada"], ["Toronto", null], ["Toronto", "Canada"])).toMatchObject(read);
  });

  it("hears nothing in a value of the wrong kind", () => {
    for (const wrong of [null, undefined, 5, true, [], {}, ["Oslo"], { name: "Oslo" }]) {
      expect(ashby(["Seoul", wrong], [wrong, wrong])).toMatchObject({ places: ["Seoul"], countries: [null] });
      expect(lever(wrong, "Seoul", wrong)).toMatchObject({ places: ["Seoul"], countries: [null] });
      expect(lever(wrong, wrong, wrong)).toMatchObject({ places: [], countries: [] });
      expect(readPost("greenhouse", { title: "A", location: wrong && { name: wrong } }, "b")).toMatchObject({ places: [], countries: [] });
    }
  });

  it("gives 50 places at most, and counts neither one that stands twice nor an empty one", () => {
    const towns = Array.from({ length: 60 }, (_, i) => `Town ${i}`);
    const around = [...Array(200).fill("Oslo"), ...Array(200).fill(""), ...towns];
    const places = ["Oslo", ...towns.slice(0, 49)];
    expect(lever("NO", "Oslo", ...around)).toMatchObject({ places, countries: ["NO", ...Array(49).fill(null)] });
    expect(ashby(...around.map((town): [string, string | null] => [town, town && "Norway"]))).toMatchObject({
      places, countries: Array(50).fill("Norway"),
    });
  });
});

/** The id of the nth job on Ashby or Lever. */
const uuid = (n: number) => `0a1b2c3d-4e5f-4a6b-8c7d-${String(n).padStart(12, "0")}`;

describe("readList", () => {
  const OLD = "2026-11-02T09:00:00-05:00";
  const NEW = "2026-12-20T09:00:00-05:00";
  const NOW = Date.parse(NEW);
  const CLOSES = "2027-01-15T23:59:00-05:00";
  const [ashbyJob] = ashbyBoard.jobs;

  /** A list of that service. Greenhouse says how many jobs there are. */
  const answer = (site: "ashby" | "greenhouse" | "lever", jobs: unknown[], total: unknown = jobs.length) =>
    site === "lever" ? jobs : { jobs, ...(site === "greenhouse" && { meta: { total } }) };
  const greenhouse = (...jobs: object[]) =>
    readList("greenhouse", answer("greenhouse", jobs.map((job, i) => ({ id: i + 1, title: `Job ${i + 1}`, ...job }))))!;

  it("reads a list without the posts' texts", () => {
    expect(readList("greenhouse", { meta: { total: 3 }, jobs: [
      { id: 1, title: " Data\u202E Analyst ", company_name: "Clover Legal", location: { name: "Austin, TX" }, first_published: OLD, updated_at: NEW, absolute_url: "https://cloverlegal.example/jobs?gh_jid=1" },
      { id: 2, title: "Counsel", location: { name: "Seoul, South Korea" }, first_published: NEW, application_deadline: CLOSES, absolute_url: "https://job-boards.greenhouse.io/cloverlegal/jobs/2" },
    ] })).toEqual({ count: 2, complete: false, company: "Clover Legal", jobs: [
      { id: "2", title: "Counsel", places: ["Seoul, South Korea"], countries: [null], postedAt: NEW, closesAt: CLOSES },
      { id: "1", title: "Data Analyst", places: ["Austin, TX"], countries: [null], postedAt: OLD, ownPage: "https://cloverlegal.example/jobs?gh_jid=1" },
    ] });
  });

  it("reads a list of Ashby and one of Lever", () => {
    expect(readList("ashby", ashbyBoard)).toEqual({ count: 1, complete: true, jobs: [{
      id: ashbyJob.id, title: "Product Manager", places: ["Toronto", "Remote, Canada"], countries: ["Canada", "Canada"],
      postedAt: "2026-12-01T09:00:00.000+00:00",
    }] });
    expect(readList("lever", [leverPost])).toEqual({ count: 1, complete: true, jobs: [{
      id: leverPost.id, title: "Platform Engineer", places: ["Berlin", "Lyon, France"], countries: ["DE", null],
      postedAt: "2026-12-01T09:00:00.000Z",
    }] });
  });

  it("gives each place with what the board says of it", () => {
    expect(readList("lever", [{ ...leverPost, country: "DE", categories: { location: "Berlin", allLocations: ["Berlin", "Lyon, France", "London"] } }])!.jobs[0])
      .toMatchObject({ places: ["Berlin", "Lyon, France", "London"], countries: ["DE", null, null] });
  });

  it("says of a job what its post says", () => {
    for (const [site, job] of [["ashby", ashbyJob], ["greenhouse", greenhousePost], ["lever", leverPost]] as const) {
      const { board, text, company, ...post } = readPost(site, job, "b")!;
      const list = readList(site, answer(site, [job]))!;
      expect(list.jobs[0]).toMatchObject(post);
      expect(list.company).toBe(company);
    }
  });

  it("says that places of a job were cut or left out, and only then, as its post does", () => {
    const towns = (count: number) => Array.from({ length: count }, (_, i) => `Town ${i}`);
    const lines = (letters: number) => `${"x".repeat(letters - 1)}y`;
    const greenhouseAt = (name: string) => ({ id: 1, title: "A", location: { name } });
    const ashbyAt = (names: string[]) => ({ id: uuid(1), title: "A", location: names[0], secondaryLocations: names.slice(1).map((location) => ({ location })) });
    const leverAt = (names: string[]) => ({ id: uuid(1), text: "A", categories: { location: names[0], allLocations: names } });
    for (const [site, cut, whole] of [
      ["greenhouse", greenhouseAt(`${lines(670)}; Oslo, Norway`), greenhouseAt(lines(300))],
      ["ashby", ashbyAt([...towns(61), "Oslo"]), ashbyAt(towns(50))],
      ["lever", leverAt([...towns(61), "Oslo"]), leverAt(towns(50))],
    ] as const) {
      expect(readPost(site, cut, "b")).toHaveProperty("placesCut", true);
      // Every job stands in the list, so the list itself is whole.
      expect(readList(site, answer(site, [cut]))).toMatchObject({ complete: true, jobs: [{ placesCut: true }] });
      expect(readPost(site, whole, "b")).not.toHaveProperty("placesCut");
      expect(readList(site, answer(site, [whole]))!.jobs[0]).not.toHaveProperty("placesCut");
    }
    // One job says nothing of the next.
    expect(greenhouse({ location: { name: lines(301) } }, { location: { name: "Oslo" } }).jobs.map((job) => job.placesCut)).toEqual([true, undefined]);
  });

  it("does not look at the text of a post", () => {
    const fields = ["content", "descriptionPlain", "descriptionHtml", "description", "lists", "additional", "additionalPlain"];
    const silent = (job: object) => Object.defineProperties({ ...job }, Object.fromEntries(fields.map((name) => [name, {
      get() {
        throw new Error(`${name} was read`);
      },
    }])));
    for (const [site, job] of [["ashby", ashbyJob], ["greenhouse", greenhousePost], ["lever", leverPost]] as const) {
      expect(readList(site, answer(site, [silent(job)]))).toHaveProperty("jobs.length", 1);
    }
  });

  it("takes the day a job came out, and never the one of its last edit", () => {
    const { jobs } = greenhouse({ updated_at: NEW }, { first_published: OLD, updated_at: NEW });
    expect(jobs.map(({ id, postedAt }) => [id, postedAt])).toEqual([["2", OLD], ["1", undefined]]);
  });

  it("puts the newest first by the time itself, and what has no time last, in the order of the board", () => {
    const times = [undefined, "2026-12-20T09:00:00+09:00", "2026-12-20T01:00:00Z", "soon", "2026-12-20T01:00:00+00:00", "1969-01-01T00:00:00Z"];
    expect(greenhouse(...times.map((first_published) => ({ first_published }))).jobs.map(({ id }) => id)).toEqual(["3", "5", "2", "6", "1", "4"]);
  });

  it("leaves out a time that cannot be read, and keeps its job", () => {
    const bad = [null, 5, "", "soon", "2026-12-20", "2026-02-30T10:00:00Z", {}, [NEW]];
    expect(greenhouse(...bad.map((first_published) => ({ first_published, application_deadline: first_published })))).toEqual({
      count: 8, complete: true, jobs: bad.map((_, i) => ({ id: `${i + 1}`, title: `Job ${i + 1}`, places: [], countries: [] })),
    });
    for (const publishedAt of bad) {
      expect(readList("ashby", { jobs: [{ id: uuid(1), title: "A", publishedAt }] })!.jobs).toEqual([{ id: uuid(1), title: "A", places: [], countries: [] }]);
    }
    for (const createdAt of [null, "1796115600000", NEW, NaN, Infinity, 1e300, -1e300, 8.64e15, {}, [5]]) {
      expect(readList("lever", [{ id: uuid(1), text: "A", createdAt }])!.jobs).toEqual([{ id: uuid(1), title: "A", places: [], countries: [] }]);
    }
  });

  it("does not count what Ashby does not list", () => {
    const job = (n: number, isListed?: unknown) => ({ id: uuid(n), title: "A", isListed });
    expect(readList("ashby", { jobs: [job(1, false), job(2, true), job(3), job(4, null), job(5, "false"), job(6, 0)] })).toMatchObject({
      count: 5, complete: true, jobs: [2, 3, 4, 5, 6].map((n) => ({ id: uuid(n) })),
    });
    expect(readList("ashby", { jobs: [job(1, false)] })).toEqual({ count: 0, complete: true, jobs: [] });
  });

  // A job that is left out may be one that the person has saved. On a list that calls itself whole it would look closed.
  it.each([
    ["ashby", { id: uuid(2) }], ["ashby", { id: uuid(2), title: " \u200b" }], ["ashby", { title: "A" }], ["ashby", { id: "posting_1", title: "A" }],
    ["ashby", null], ["ashby", 5], ["ashby", []], ["lever", { id: uuid(2), title: "A" }], ["lever", { id: 5, text: "A" }],
    ["greenhouse", { id: uuid(2), title: "A" }], ["greenhouse", { id: 0, title: "A" }], ["greenhouse", { id: 2 }], ["greenhouse", "x"],
  ] as const)("%s, %j: counts, is left out, and the list is not whole", (site, odd) => {
    const good = { id: site === "greenhouse" ? 1 : uuid(1), title: "Counsel", text: "Counsel" };
    expect(readList(site, answer(site, [odd, good]))).toEqual({
      count: 2, complete: false, jobs: [{ id: `${good.id}`, title: "Counsel", places: [], countries: [] }],
    });
  });

  it("gives a job once that stands there twice. Only on Greenhouse is the list then not whole", () => {
    // The total of Greenhouse counts it twice, so another job is missing.
    const twice = [{ id: 1, title: "Old", first_published: OLD }, { id: " 1 ", title: "New", first_published: NEW }];
    for (const total of [1, 2]) {
      expect(readList("greenhouse", answer("greenhouse", twice, total))).toMatchObject({ count: 2, complete: false, jobs: [{ id: "1", title: "New" }] });
    }
    const capitals = [{ id: uuid(1), title: "A", text: "A" }, { id: uuid(1).toUpperCase(), title: "B", text: "B" }];
    for (const site of ["ashby", "lever"] as const) {
      expect(readList(site, answer(site, capitals))).toMatchObject({ count: 2, complete: true, jobs: [{ id: uuid(1), title: "A" }] });
      expect(readList(site, answer(site, [...capitals, { id: uuid(2) }]))).toMatchObject({ count: 3, complete: false, jobs: { length: 1 } });
    }
  });

  it("believes a Greenhouse list only when it says how long it is", () => {
    const at = (total: unknown) => readList("greenhouse", { jobs: [{ id: 1, title: "A" }], meta: { total } })!.complete;
    expect([1, 2, 0, "1", null, undefined].map(at)).toEqual([true, false, false, false, false, false]);
    for (const meta of [undefined, null, 5, "x", []]) expect(readList("greenhouse", { jobs: [{ id: 1, title: "A" }], meta })).toHaveProperty("complete", false);
  });

  it("takes the first name that a Greenhouse job gives for the company", () => {
    expect(greenhouse({ company_name: 5 }, { company_name: "\u200b" }, { company_name: " Clover\nLegal " }, { company_name: "Fernway" })).toHaveProperty("company", "Clover Legal");
    expect(greenhouse({})).not.toHaveProperty("company");
    expect(readList("ashby", { jobs: [{ id: uuid(1), title: "A", company_name: "Fernway" }] })).not.toHaveProperty("company");
  });

  const page = (absolute_url: unknown) => greenhouse({ absolute_url }).jobs[0].ownPage;
  it.each([
    "https://cloverlegal.example/jobs?gh_jid=1", "http://cloverlegal.example/1", "https://notgreenhouse.io/1", "https://greenhouse.io.example/1",
    `https://cloverlegal.example/${"a".repeat(1_972)}`,
  ])("keeps the company's own page %j", (address) => expect(page(address)).toBe(address));

  it.each([
    "https://boards.greenhouse.io/cloverlegal/jobs/1", "https://job-boards.eu.greenhouse.io/cloverlegal/jobs/1", "https://Greenhouse.IO/1",
    "https://boards.greenhouse.io./cloverlegal/jobs/1", "https://boards.greenhouse.io:443/1", "https://x@boards.greenhouse.io/1",
    "https:\\\\boards.greenhouse.io\\1", "https://boards.gr\teenhouse.io/1",
    "javascript:alert(1)", "data:text/html,x", "ftp://cloverlegal.example/1", "//cloverlegal.example/1", "cloverlegal.example", "https://", "", null, 5, {},
    ["https://cloverlegal.example/1"], `https://cloverlegal.example/${"a".repeat(1_973)}`, `https://cloverlegal.example/${"\u{1f600}".repeat(200)}`,
    `https://cloverlegal.example/${"../".repeat(700)}`,
  ])("takes no page from %j", (address) => expect(page(address)).toBeUndefined());

  it("writes a page as browsers do, so that it hides nothing", () => {
    expect(page(` https://cloverlegal.example/서울\u202e${hide("one")}`)).toMatch(/^https:\/\/cloverlegal\.example\/%EC%84%9C%EC%9A%B8[!-~]*$/);
  });

  it("is null for what is no list of that service", () => {
    for (const data of [null, undefined, 5, "x", {}, { jobs: {} }, { jobs: null }, { error: "x" }]) {
      for (const site of ["ashby", "greenhouse", "lever"] as const) expect(readList(site, data)).toBeNull();
    }
    expect(readList("ashby", [ashbyJob])).toBeNull();
    expect(readList("lever", { jobs: [leverPost] })).toBeNull();
  });

  it("survives fields of the wrong kind", () => {
    for (const it of [null, 5, "x", [], {}, [null], [[]], { name: {} }]) {
      const job = {
        location: it, address: it, secondaryLocations: it, categories: it, country: { it }, company_name: { it }, publishedAt: it,
        first_published: it, application_deadline: it, createdAt: { it }, absolute_url: it, content: it, lists: it,
      };
      for (const site of ["ashby", "greenhouse", "lever"] as const) {
        const id = site === "greenhouse" ? 1 : uuid(1);
        expect(readList(site, answer(site, [{ ...job, id, title: "A", text: "A" }]))).toMatchObject({ count: 1, complete: true, jobs: [{ id: `${id}`, title: "A" }] });
        expect(readList(site, answer(site, [{ ...job, id: it, title: it, text: it }]))).toMatchObject({ count: 1, complete: false, jobs: [] });
      }
    }
  });

  it("gives a title and a place as one line of 300 characters, without what nobody can see", () => {
    const hidden = `\u202e${hide("one")}`;
    expect(greenhouse({ title: ` Data\n${hidden}\u2028 Analyst${hidden}`, location: { name: `Seoul${hidden}\r\nKorea` } }).jobs[0])
      .toMatchObject({ title: "Data Analyst", places: ["Seoul; Korea"] });
    const long = `${"x".repeat(299)}\u{1f600}`;
    expect(greenhouse({ title: long, location: { name: long } }).jobs[0]).toMatchObject({ title: "x".repeat(299), places: ["x".repeat(299)] });
  });

  it("reads 50,000 jobs of a list without end, and does not call it whole", () => {
    const jobs = Array.from({ length: 50_001 }, (_, i) => ({ id: i + 1, title: `Job ${i + 1}` }));
    const list = readList("greenhouse", answer("greenhouse", jobs))!;
    expect([list.count, list.complete, list.jobs.length]).toEqual([50_001, false, 50_000]);
    const whole = readList("greenhouse", answer("greenhouse", jobs.slice(1)))!;
    expect([whole.count, whole.complete, whole.jobs.length]).toEqual([50_000, true, 50_000]);
  });

  it("keeps the newest of a list that is cut, wherever they stand, and leaves out first what has no date", () => {
    const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString();
    // The oldest first, as a board can give them. The first two say no day.
    const jobs = Array.from({ length: 50_003 }, (_, n) => ({ id: uuid(n), title: "A", publishedAt: n < 2 ? undefined : at(n) }));
    const list = readList("ashby", { jobs })!;
    expect([list.count, list.complete, list.jobs.length]).toEqual([50_003, false, 50_000]);
    expect([list.jobs[0], list.jobs.at(-1)]).toMatchObject([{ id: uuid(50_002), postedAt: at(50_002) }, { id: uuid(3), postedAt: at(3) }]);
    const few = readList("ashby", { jobs: [...jobs.slice(0, 2), ...Array(50_000).fill({}), ...jobs.slice(2, 5)] })!;
    expect(few.jobs.map(({ id }) => id)).toEqual([4, 3, 2, 0, 1].map(uuid));
  });

  it("cuts a country shorter than a place, also where both are the same words", () => {
    const words = "x".repeat(200);
    const at = { location: words, address: { postalAddress: { addressCountry: words } } };
    const read = { title: words, places: [words], countries: [words.slice(0, 100)] };
    expect(readList("ashby", { jobs: [1, 2].map((n) => ({ id: uuid(n), title: words, ...at })) })!.jobs).toMatchObject([read, read]);
  });

  it("reads a list up to 100,000 different lines, the newest jobs first, and does not call it whole", () => {
    /** The nth job has this many places that no other job has. */
    const jobs = (count: number, places: number) => Array.from({ length: count }, (_, n) => ({
      id: uuid(n), text: `Job ${n}`, createdAt: n, categories: { allLocations: Array.from({ length: places }, (_, i) => `Town ${n}, ${i}`) },
    }));
    const list = readList("lever", jobs(3_000, 49))!;
    expect([list.count, list.complete, list.jobs[0].title]).toEqual([3_000, false, "Job 2999"]);
    expect(list.jobs.length).toBeGreaterThanOrEqual(2_000);
    expect(list.jobs.length).toBeLessThan(2_010);
    expect(list.jobs.at(-1)!.places).toHaveLength(49);
    expect(readList("lever", jobs(50_000, 1))).toMatchObject({ count: 50_000, complete: true });
  });

  const times = <T,>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));
  const onLever = (n: number, places: string[]) => ({ id: uuid(n), text: "A", categories: { location: places[0], allLocations: places } });
  const onAshby = (n: number, places: unknown[]) => ({ id: uuid(n), title: "A", location: "A", secondaryLocations: places });
  const inKorea = (location: string) => ({ location, address: { postalAddress: { addressCountry: "한국" } } });
  const hidden = "\u200b".repeat(290);

  // The helper answers nobody meanwhile. A list of 5 MB should take less than 0.2 seconds on a computer that is not busy.
  // Two kinds take longer, and that is accepted, because no real board has them: places with very many line breaks (0.3
  // seconds) and with very many flags (0.5 seconds).
  // The number behind some of them is how many different lines such a list has: each is looked at once.
  it.each<[string, "ashby" | "greenhouse" | "lever", (n: number) => unknown, number?]>([
    ["jobs with nothing in them", "greenhouse", () => ({})],
    ["nulls", "greenhouse", () => null],
    ["short titles", "greenhouse", (n) => ({ id: n, title: "a" })],
    ["dates", "greenhouse", (n) => ({ id: n, title: "a", first_published: NEW, application_deadline: NEW })],
    ["dates in no order", "ashby", (n) => ({ publishedAt: new Date((n * 7_919_000_000) % NOW).toISOString() })],
    ["hidden signs", "greenhouse", (n) => ({ id: n, title: `${hidden}a${n}`, company_name: hidden, location: { name: `${hidden}b${n}` } })],
    ["pages", "greenhouse", (n) => ({ id: n, title: "a", absolute_url: `https://cloverlegal.example/${"\u{1f600}".repeat(400)}` })],
    ["places that are cut", "greenhouse", (n) => ({ id: n, title: "a", location: { name: `${n}${"x".repeat(290)}${"\u{1f1eb}\u{1f1f7}".repeat(5)}` } })],
    ["places with 90 line breaks", "greenhouse", (n) => ({ id: n, title: "a", location: { name: `${n}${"\na".repeat(90)}` } })],
    ["Lever jobs, each with 1,000 times the same place", "lever", (n) => onLever(n, times(1_000, () => "a")), 2],
    ["Lever jobs, all with the same 50 places", "lever", (n) => onLever(n, times(50, (i) => `p${i}`)), 51],
    ["Lever jobs, all with the same 1,000 places", "lever", (n) => onLever(n, times(1_000, (i) => `p${i}`)), 1_001],
    ["Lever jobs, each with 50 places of its own", "lever", (n) => onLever(n, times(50, (i) => `서울${n * 50 + i}`))],
    ["Ashby jobs, all with the same 50 places", "ashby", (n) => onAshby(n, times(50, (i) => inKorea(`서울${i}`))), 52],
    ["Ashby jobs, each with 1,000 places without a name", "ashby", (n) => onAshby(n, times(1_000, () => 0)), 1],
  ])("reads megabytes of %s in proportion", (_, site, job, lines) => {
    const rows: string[] = [];
    const ends: number[] = [];
    for (let bytes = 0; bytes < 5_000_000; ends.push(bytes)) {
      rows.push(JSON.stringify(job(rows.length + 1)));
      bytes += Buffer.byteLength(rows.at(-1)!) + 1;
    }
    /** Read anew for each run, so that no text in it is known from the one before. */
    const list = (megabytes: number) => {
      const count = ends.findIndex((bytes) => bytes >= megabytes * 1_000_000) + 1;
      return answer(site, JSON.parse(`[${rows.slice(0, count)}]`), count);
    };
    expectProportion((megabytes) => {
      const data = list(megabytes);
      return () => readList(site, data);
    });
    if (lines === undefined) return;
    const data = list(5);
    const before = looks.count;
    readList(site, data);
    expect(looks.count - before).toBeLessThanOrEqual(lines);
  });
});

describe("htmlToText", () => {
  it("drops what is not text", () => {
    expect(htmlToText("<p>a<br>b</p><script>x</script><style>y</style><ul><li>c&nbsp;d</li></ul>&#39;&#x41;&unknown;")).toBe(
      "a\nb\n\n- c d\n\n'A&unknown;",
    );
    expect(htmlToText("a<!-- b > c --><!-->d<SCRIPT type='x'>if (1</2) '<b>'</SCRIPT >e")).toBe("ade");
    const again = () => htmlToText("<script>x</script>a<style>y</style>b");
    expect([again(), again()]).toEqual(["ab", "ab"]);
    expect(htmlToText(`<p class="[&>*]:mt-2" title = 'a "> b'>a<img alt=">">b</p>`)).toBe("ab");
  });

  it("reads HTML as a browser does", () => {
    expect(htmlToText("a<!-- x --!>b")).toBe("ab");
    expect(htmlToText('<p>a</p><a href=x?t="1>link</a><p>rest</p>')).toBe("a\n\nlink\n\nrest");
    expect(htmlToText("<p>$90&#150;110k, don&#146;t &#x80;5 &#129;x</p>")).toBe("$90\u2013110k, don\u2019t \u20ac5 x");
  });

  it("ends a comment where a browser ends it", () => {
    for (const comment of ["<!-->", "<!--->", "<!---->", "<!----!>", "<!-- a --->", "<!-- a > b <!--!>", "<!-- a --!-->"]) {
      expect([comment, htmlToText(`x${comment}y`)]).toEqual([comment, "xy"]);
    }
    for (const start of ["<!--!>", "<!---!>", "<!-- --! >"]) expect([start, htmlToText(`x${start}a-->y`)]).toEqual([start, "xy"]);
  });

  it.each([
    // Behind the = of an attribute a quote opens a value, and a > in it is no end.
    [`<b title="x>y">z`, "z"],
    [`<b title = 'x>y'>z`, "z"],
    [`<b a="1"title="x>y">z`, "z"],
    [`<b/title="x>y">z`, "z"],
    [`</b title="x>y">z`, "z"],
    [`<B TITLE="x>y">z`, "z"],
    [`<b a=1 title="x>y">z`, "z"],
    [`<b =a="x>y">z`, "z"],
    // Anywhere else it is a sign like any other.
    [`<b "x>y">z`, `y">z`],
    [`<b a"x>y">z`, `y">z`],
    [`<b ="x>y">z`, `y">z`],
    [`<b a/="x>y">z`, `y">z`],
    [`<b a=1"x>y">z`, `y">z`],
    [`<b a=b="x>y">z`, `y">z`],
    [`<b a="1""x>y">z`, `y">z`],
    [`<b a=>y">z`, `y">z`],
    // These have no attributes.
    [`<?x a=">y">z`, `y">z`],
    [`<!x a=">y">z`, `y">z`],
    [`</ a=">y">z`, `y">z`],
  ])("finds the end of the tag in %s", (html, text) => expect(htmlToText(html)).toBe(text));

  it("reads the numbers 128 to 159 as Windows-1252, and leaves out the five without a sign", () => {
    const numbers = Array.from({ length: 32 }, (_, i) => 128 + i);
    const signs =
      "\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d" +
      "\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178";
    expect(htmlToText(numbers.map((number) => `&#${number};`).join(""))).toBe(signs);
    expect(htmlToText(numbers.map((number) => `&#x${number.toString(16)};`).join(""))).toBe(signs);
    expect(htmlToText("a&#127;&#160;&#161;")).toBe("a \u00a1");
  });

  it("keeps a sign that starts no tag", () => {
    expect(htmlToText("1 < 2 <3 a<b>c</b> > d <")).toBe("1 < 2 <3 ac > d <");
  });

  it("shows what a browser shows when a tag, a comment or a script never ends", () => {
    for (const rest of ["<b", "<b title='>c", "<!-- c", "<script>c", "<style>c</script>"]) {
      expect([htmlToText(`<p>a</p>${rest}`), htmlToText(`a${rest}`), htmlToText(rest)]).toEqual(["a", "a", ""]);
    }
  });

  it("reads each sign once", () => {
    expect(htmlToText("&amp;lt;b&amp;gt; &lt;i&gt; &amp;amp;")).toBe("&lt;b&gt; <i> &amp;");
    expect(htmlToText("&quot;&apos;&ndash;&mdash;&lsquo;&rsquo;&ldquo;&rdquo;&bull;&middot;&hellip;&trade;&reg;&copy;&euro;&pound;")).toBe(
      "\"'\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u00b7\u2026\u2122\u00ae\u00a9\u20ac\u00a3",
    );
    const unknown = "&#xD83D;&#99999999999;&constructor;&#;&;& a";
    expect(htmlToText(`&#128512;&#X41;${unknown}`)).toBe(`\u{1f600}A${unknown}`);
  });

  it.each([
    ["don&#39t &#8226 SQL", "don't \u2022 SQL"],
    ["&#x41 &#X42&#67D &#x2022Go", "A BCD \u2022Go"],
    ["$90&#150 110k", "$90\u2013 110k"],
    ["Go&#xe0053&#xe0061&#xe0079 &#8203&#8203;SQL", "Go SQL"],
    ["R&ampD, a &lt b &gt c, &quotyes&quot", `R&D, a < b > c, "yes"`],
    ["&copyright 5&times2 &notit; &frac12day &eacutet&eacute", "\u00a9right 5\u00d72 \u00acit; \u00bdday \u00e9t\u00e9"],
    ["&amplt;b&ampgt; &amp#39;", "&lt;b&gt; &#39;"],
    ["a&nbspb&nbsp;&nbspc", "a b c"],
  ])("reads the signs in %j with or without a semicolon, as a browser does", (html, text) => {
    expect(htmlToText(html)).toBe(text);
    expect(shown(html)).toBe(withoutSpaces(text));
  });

  it("reads the names of more signs, with their semicolon", () => {
    const names = {
      ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", minus: "\u2212", le: "\u2264", ge: "\u2265", rarr: "\u2192", larr: "\u2190", check: "\u2713",
      bdquo: "\u201e", sbquo: "\u201a", oelig: "\u0153", OElig: "\u0152", scaron: "\u0161", Scaron: "\u0160", infin: "\u221e",
    };
    for (const [name, sign] of Object.entries(names)) {
      const html = `a&${name};b &${name}b`;
      expect([name, htmlToText(html)]).toEqual([name, `a${sign}b &${name}b`]);
      expect([name, shown(html)]).toEqual([name, withoutSpaces(`a${sign}b &${name}b`)]);
    }
  });

  it("reads six names in capitals too, with or without a semicolon", () => {
    for (const [name, sign] of Object.entries({ AMP: "&", LT: "<", GT: ">", QUOT: '"', COPY: "\u00a9", REG: "\u00ae" })) {
      for (const html of [`a&${name};b`, `a&${name}b`]) {
        expect([html, htmlToText(html)]).toEqual([html, `a${sign}b`]);
        expect([html, shown(html)]).toEqual([html, `a${sign}b`]);
      }
    }
    // No other name has two forms.
    const others = "&Amp; &NBSP; &POUND; &TRADE; &NDASH; &Rarr; &LE; &Le;";
    expect(htmlToText(others)).toBe(others);
  });

  it("knows the names of all signs from 160 to 255", () => {
    const names =
      "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para " +
      "middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute " +
      "Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml " +
      "Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth " +
      "ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
    for (const [i, name] of names.split(" ").entries()) {
      const text = visibleText(`a${String.fromCharCode(160 + i)}b`).replace("\u00a0", " ");
      for (const html of [`a&${name};b`, `a&${name}b`]) {
        expect([html, htmlToText(html)]).toEqual([html, text]);
        expect([html, shown(html)]).toEqual([html, withoutSpaces(text)]);
      }
    }
    expect(names.split(" ")).toHaveLength(96);
  });

  it("reads the names of signs that show nothing, and keeps them only where they are at work", () => {
    expect(htmlToText("Soft&shy;ware Soft&shyware x&zwnj;y&zwj;z&lrm;&rlm;")).toBe("Software Software xyz");
    expect(htmlToText("&#x1F469;&zwj;&#x1F4BB; \u0645\u06cc&zwnj;\u062e\u0648\u0627\u0647\u0645")).toBe(
      "\u{1f469}\u200d\u{1f4bb} \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645",
    );
  });

  it("leaves every other name as it is written, also one that begins like one of these", () => {
    // Without a semicolon these eleven are no names for a browser either.
    const open = "&ndash &mdash &lsquo &rsquo &bull &hellip &trade &euro &apos &zwj &lrm";
    expect([htmlToText(open), shown(open)]).toEqual([open, withoutSpaces(open)]);
    const others = "&notin; &gtrsim; &ltimes; &centerdot; &copysr; &timesbar; &parallel; &divideontimes; &unknown; &Nbsp;";
    expect(htmlToText(others)).toBe(others);
    expect(htmlToText("&notin &notinx;")).toBe("\u00acin \u00acinx;");
  });

  it.each(["template", ...RAW])("drops what stands in a %s, which no page draws", (tag) => {
    const inside = `x &amp; <b title="a>b">y</b><p>z</p><br><li>q`;
    expect(htmlToText(`a<${tag}>${inside}</${tag}>b`)).toBe("ab");
    expect(htmlToText(`<p>a</p><${tag.toUpperCase()} class="c">${inside}</${tag} ><p>Requirements</p>`)).toBe("a\n\nRequirements");
    expect(htmlToText(`<li><${tag}>${inside}</${tag}>a</li>`)).toBe("- a");
    expect(htmlToText(`a</${tag}>b`)).toBe("ab");
    // As in a browser, one that never ends hides all that follows.
    expect(htmlToText(`a<${tag}>${inside}`)).toBe("a");
    // The page of jsdom runs no scripts, so for that one alone a noscript holds tags like any other.
    if (tag !== "noscript") expect(shown(`a<${tag}>${inside}</${tag}>b`)).toBe("ab");
  });

  it("ends a template where a browser ends it", () => {
    for (const [html, text] of [
      ["a<template>b<template>c</template>d</template>e", "ae"],
      ["a<template><!-- </template> -->b</template>c", "ac"],
      [`a<template><b title="</template>">b</b></template>c`, "ac"],
      ["a<template><script></template></script>b</template>c", "ac"],
      ["a</template>b<template>c</template></template>d", "abd"],
      ["a<template/>b</template>c", "ac"],
      ["a<templates>b</templates>c", "abc"],
    ]) {
      expect([html, htmlToText(html)]).toEqual([html, text]);
      expect([html, shown(html)]).toEqual([html, text]);
    }
  });

  it("ends a title only at its own end", () => {
    const html = "a<title>b<b>c</b></titles></title\u00a0><!-- </title>d";
    expect(htmlToText(html)).toBe("ad");
    expect(shown(html)).toBe("ad");
  });

  it("leaves out the text of these tags and of no others", () => {
    // Every other name that HTML has or had, but those without an inside, or whose inside a browser takes out or moves.
    const others =
      "a abbr acronym address applet article aside audio b bdi bdo big blink blockquote button canvas center cite code data " +
      "datalist dd del details dfn dialog dir div dl dt em fieldset figcaption figure font footer form h1 h2 h3 h4 h5 h6 header " +
      "hgroup i ins kbd label legend li main map mark marquee menu meter multicol nav nobr object ol output p picture pre " +
      "progress q rb rp rt rtc ruby s samp search section slot small spacer span strike strong sub summary sup table textarea time tt u " +
      "ul var video xmp";
    for (const tag of others.split(" ")) expect([tag, withoutSpaces(htmlToText(`a<${tag}>b</${tag}>c`)).replace("-", "")]).toEqual([tag, "abc"]);
    for (const tag of ["template", ...RAW]) expect([tag, htmlToText(`a<${tag}>b</${tag}>c`)]).toEqual([tag, "ac"]);
  });

  const DRAWINGS = ["svg", "math"];
  /** Every kind of thing that a page never draws, within both kinds of drawings. */
  const inDrawings = ["template", ...RAW].flatMap((tag) => DRAWINGS.map((drawing) => [drawing, tag]));
  /** Reads these as given here, and finds the same words as a browser. */
  const reads = (rows: string[][]) => {
    for (const [html, text] of rows) {
      expect([html, htmlToText(html)]).toEqual([html, text]);
      expect([html, shown(html)]).toEqual([html, withoutSpaces(text)]);
    }
  };

  it.each(inDrawings)("lets a tag end itself within %s, and nowhere else: %s", (drawing, tag) => {
    reads([
      [`<${drawing}><${tag}/></${drawing}>Requirements`, "Requirements"],
      [`<${drawing} class="a"><${drawing}></${drawing}><${tag} /><path d="M0"/></${drawing}>Requirements`, "Requirements"],
      [`<${drawing}><${drawing}/><${tag}/></${drawing}>Requirements`, "Requirements"],
      [`<${drawing}><${drawing}/></${drawing}><p>Requirements</p>`, "Requirements"],
      [`<${drawing}><${tag}>a</${tag}></${drawing}>Requirements`, "Requirements"],
      [`<${drawing}></${drawing}></${drawing}><${drawing}><${tag}/></${drawing}>Requirements`, "Requirements"],
      // The end of the drawing would also end the tag. So only words before that end show that the tag has ended itself.
      [`<${drawing}><${tag}/><g>a</g></${drawing}>Requirements`, "aRequirements"],
    ]);
    // The page of jsdom runs no scripts, so there a noscript holds tags like any other.
    if (tag === "noscript") return;
    reads([
      [`<${drawing}/><${tag}/>a</${tag}>Requirements`, "Requirements"],
      [`<${drawing}><${drawing}/></${drawing}><${tag}/>a</${tag}>Requirements`, "Requirements"],
      [`a<${tag}/>Requirements`, "a"],
    ]);
  });

  it.each(inDrawings)("ends in %s what is not drawn where a browser ends it: %s", (drawing, tag) => {
    reads([
      [`<${drawing}><${tag}>a</${drawing}>Requirements`, "Requirements"],
      [`<${drawing}><${tag}>a</${drawing}><p>b</p><${tag}>c</${tag}>Requirements`, "b\n\nRequirements"],
      [`<${drawing}><g><${tag}>a<b2>b</b2></g2></${tag}><text>c</text></g></${drawing}>Requirements`, "cRequirements"],
      // The end of a drawing within it is not its own end.
      [`<${drawing}><${tag}>a<${drawing}>b</${drawing}>c</${tag}>d</${drawing}>e`, "de"],
      [`<${drawing}><${tag}>a<${drawing}/>b</${tag}>d</${drawing}>e`, "de"],
      [`<${drawing}><${tag}>a<${drawing}><${tag}>b</${drawing}>c</${tag}>d</${drawing}>e`, "de"],
      [`<${drawing}><${tag}>a<${drawing}>b</${tag}>c</${drawing}>d`, "cd"],
      // A comment and the value of an attribute end nothing.
      [`<${drawing}><${tag}><!-- </${drawing}> --><g a="</${tag}>">b</g></${tag}></${drawing}>c`, "c"],
      [`<${drawing}><${tag}>a`, ""],
    ]);
  });

  it("ends a drawing at a tag that never stands in one", () => {
    // All of them, in the words of the HTML standard. A `font` ends one only with some attributes, and is left out.
    const ends =
      "b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p " +
      "pre ruby s small span strong strike sub sup table tt u ul var";
    for (const [drawing, tag] of inDrawings) {
      for (const name of ends.split(" ")) {
        // Within the title of an svg a page stands again. There nothing but the title ends.
        const isPage = drawing === "svg" && tag === "title";
        const html = `<${drawing}><${tag}>a<${name}>b`;
        expect([html, htmlToText(html).replace("- ", "")]).toEqual([html, isPage ? "" : "b"]);
        expect([html, shown(html)]).toEqual([html, isPage ? "" : "b"]);
        // Behind it no tag ends itself any more.
        if (tag === "noscript" || isPage) continue;
        const behind = `<${drawing}><g><${name}>b<${tag}/>c</${tag}>d`;
        const words = tag === "template" || name !== "table" ? "bd" : shown(behind);
        expect([behind, withoutSpaces(htmlToText(behind)).replace("-", "")]).toEqual([behind, words]);
        expect([behind, shown(behind)]).toEqual([behind, words]);
      }
    }
    reads([
      ["<svg><title>a<br>b<p>c</p></title></svg>Requirements", "Requirements"],
      ["<svg><style>a<br>Requirements", "Requirements"],
      ["<svg><style>a<br/>Requirements", "Requirements"],
      ["<svg><style>a<section>b</section></style></svg>Requirements", "Requirements"],
      ["<svg><foreignObject><p>a</p></foreignObject><title/></svg>Requirements", "a\n\nRequirements"],
      // A drawing within another is a part of that one.
      ["<svg><math><title>a<br>b</title></math></svg>Requirements", "Requirements"],
      ["<math><svg><title>a<br>Requirements", "Requirements"],
    ]);
  });

  it("ends no drawing at any other tag", () => {
    const others =
      "a abbr address article aside audio button canvas caption cite data del details dfn dialog fieldset figcaption figure font " +
      "footer form g header hgroup ins kbd label legend main map mark nav object option output path q rp rt samp search section " +
      "select summary tbody td template text textarea th time tr video";
    for (const [drawing, tag] of inDrawings) {
      for (const name of others.split(" ")) reads([[`<${drawing}><${tag}>a<${name}>b</${name}></${tag}>c</${drawing}>d`, "cd"]]);
    }
  });

  it("follows the pieces of page within a drawing, and the two end tags that end it", () => {
    reads([
      ["<svg><svg><p>a<title/>b</title>c", "ac"],
      ["<svg><desc>a<title/>b</title>c</desc></svg>d", "acd"],
      ["<math><mi>a<style/>b</style>c</mi></math>d", "acd"],
      ...["p", "br"].flatMap((name) => [
        [`<svg><title/>a</${name}>b<title/>c</title>d`, name === "p" ? "a\n\nbd" : "a\nbd"],
        [`<svg><template>a</${name}>b</template>c`, "bc"],
        [`<svg><title>a</${name}>b</title><title/>c</svg>d`, "cd"],
      ]),
    ]);
  });

  it("ends a template at its own end, also when a drawing within it has none", () => {
    reads([
      // The end of what stands around it is not its own, also in a drawing.
      ["<svg><foreignObject><template>a</svg>b</template>c", "c"],
      ["<svg><foreignObject><template>a</foreignObject>b<svg></svg>c</template>d</foreignObject></svg>e", "de"],
      ["<math><mi><template><svg><title>a</math>b</template>c</mi></math>d", "cd"],
      ["<svg><g><foreignObject><template>a</g>b</template>c</foreignObject></g></svg>d", "cd"],
      ["<math><mi><template><svg><title>a</mi>b</template>c</mi></math>d", "cd"],
      ["<template><section>a</section><svg><foreignObject><template>b</svg></template>c</template>d", "d"],
      ["<template><svg>a</template>b", "b"],
      ["<template><svg><title>a</template>b<title/>c</title>d", "bd"],
      ["<template><svg><template>a</template>b</svg>c</template>d", "d"],
      ["<template><svg><template>a</svg>c</template>d", "d"],
    ]);
  });

  it("ends a drawing with the block that it stands in, so that a template behind it hides all it holds", () => {
    const behind = "<template><p>hidden words</p></template>Requirements";
    const blocks =
      "address article aside blockquote center details dir div dl fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup " +
      "listing main menu nav ol pre section summary table ul";
    for (const name of blocks.split(" ")) {
      for (const drawing of ["<svg><path/>", "<svg><g>", "<math><mi>a</mi>", "<b><svg>", "<svg><math>"]) {
        // What stands in a table, but not in a cell, a browser moves before it.
        if (name === "table" && drawing !== "<svg><path/>") continue;
        const html = `<div><${name}>${drawing}</${name}>${behind}</div>`;
        expect([html, withoutSpaces(htmlToText(html))]).toEqual([html, shown(html)]);
        expect(shown(html)).toMatch(/^a?Requirements$/);
      }
    }
    reads([
      ["<section><svg><path/></section><template><p>hidden words</p></template>Requirements", "Requirements"],
      [`<dl><dt><svg></dt><dd>a<dt><svg></dl>${behind}`, "a\nRequirements"],
      [`<table><tr><td><svg></table>${behind}`, "Requirements"],
      [`<table><tr><td><div>a</div></td></tr></table><section><svg></section>${behind}`, "a\n\nRequirements"],
      [`<p><b><svg></p>${behind}`, "Requirements"],
    ]);
    // A point of a list ends with a tag of its own and without one.
    for (const list of ["<ul><li><svg></li><li>a</li></ul>", "<ul><li>a<li><svg></ul>", "<ol><li><h2>a</h2></li><li><svg></li></ol>"]) {
      expect([list, htmlToText(`${list}${behind}`)]).toEqual([list, "- a\n\nRequirements"]);
      expect([list, shown(`${list}${behind}`)]).toEqual([list, "aRequirements"]);
    }
  });

  it("ends no drawing where a browser does not", () => {
    // The drawing is still open, so its own template ends itself, and one that does not hides nothing behind a paragraph.
    const open = "<template/>a<template><p>b</p>";
    reads([
      `<div><svg></section>${open}`,
      `<section></section><svg></section>${open}`,
      `<section><svg><section></section>${open}`,
      `<section><svg><foreignObject></section></foreignObject>${open}`,
      `<div><table><tr><td><svg></div>${open}`,
      `<div><table><tr><td><div></td><td><svg></div>${open}`,
      `<button><div><button><svg></div>${open}`,
      `<dialog><div></dialog><svg></div>${open}`,
      `<select><div></select><svg></div>${open}`,
      `<dl><dt><div><dt><svg></div>${open}`,
      `<h1><h2></h2><svg></h1>${open}`,
    ].map((html) => [html, "a\n\nb"]));
    reads([
      // The end of a part of the page is not that of a part of the drawing with the same name.
      ["<svg><g><foreignObject><g>a</g><title/>b", "a"],
      // Here it cannot be seen which of the two it is. Then what follows is shown.
      ["<svg><g><title></g><template/></svg>a", "a"],
    ]);
  });

  it("ends a drawing and a hidden part of it at their own ends, also when a piece of page in them has none", () => {
    reads([
      ["<math><template><mi></math>b", "b"],
      ["<svg><style><desc></style>b", "b"],
    ]);
  });

  it("parts the attributes of a tag only where a browser does", () => {
    expect(htmlToText(`<b title=\u00a0">x</b><p>Requirements</p>`)).toBe("x\n\nRequirements");
    for (const gap of [" ", "\t", "\n", "\f", "\r"]) {
      expect(htmlToText(`<b${gap}title${gap}=${gap}">"${gap}>a<script>b</script${gap}>c`)).toBe("ac");
    }
    // Every other gap is a sign like any other.
    for (const sign of ["\v", "\u0085", "\u00a0", "\u1680", "\u2003", "\u2028", "\u3000", "\ufeff"]) {
      for (const html of [
        `<b title=${sign}">x</b><p>Requirements</p>`, `<b${sign}title=">">x`, `<b title${sign}=">">x`, `<b a=1${sign}title=">">x`,
        `<b "a"${sign}title=">">x`, `<p${sign}>x`, `<b>x</b${sign}title=">">y`, `<style>a</style${sign}>b</style>c`,
      ]) {
        const read = JSON.stringify(html);
        expect([read, withoutSpaces(htmlToText(html))]).toEqual([read, shown(html)]);
      }
    }
  });

  it("puts the lines where the page has them", () => {
    expect(htmlToText("<h2>a</h2>b\n  c<div>d</div><table><tr><td>e</td></tr><tr><td>f</td></tr></table>")).toBe("a\n\nb c\n\nd\n\ne\nf");
    expect(htmlToText("a<br><br><br><br>b<p>&nbsp;</p>\n<p></p><p>c</p>")).toBe("a\n\nb\n\nc");
    expect(htmlToText("a <b> b</b> <i>c</i>")).toBe("a b c");
  });

  it("never makes one word of two cells", () => {
    expect(htmlToText("<table><tr><th>Salary</th><td>$120,000</td></tr></table>")).toBe("Salary\n$120,000");
    expect(htmlToText("<tr><td>Salary</td><td>$120,000</td></tr>")).toBe("Salary\n$120,000");
  });

  it.each([
    ["\n\n", "p h1 h2 h3 h4 h5 h6 ul ol div"],
    [
      "\n",
      "address article aside blockquote caption center dd details dl dt fieldset figcaption figure footer form header " +
        "hr legend main nav pre section summary table tbody td tfoot th thead tr",
    ],
  ])("puts %j before and after each block", (lineBreak, tags) => {
    for (const tag of tags.split(" ")) {
      expect([tag, htmlToText(`a<${tag}>b`), htmlToText(`b</${tag}>c`)]).toEqual([tag, `a${lineBreak}b`, `b${lineBreak}c`]);
    }
  });

  it("keeps a point on the line of its text", () => {
    expect(htmlToText("<ul>\n<li>\n<p>a</p>\n</li>\n<li><div><b>b</b></div></li></ul>")).toBe("- a\n\n- b");
    expect(htmlToText("<ol><li></li><li>a<ul><li>b</li></ul></li><li></ol>c")).toBe("- a\n\n- b\n\nc");
    expect(htmlToText("<li></li>c")).toBe("c");
  });
});

describe("the text of a stranger", () => {
  const text = (descriptionPlain: string) => readPost("ashby", { title: "A", descriptionPlain }, "b")!.text;

  // Each of these is read in five ways. The five texts together have 1 or 5 MB, and a post of 5 MB should take less than
  // a second on a computer that is not busy. A pattern or a search that starts again for each piece would go over the
  // rest of the text each time.
  const plain = ["<", "&", "[data:image/", "<script>", "<li>", " ", "\u00a0", "&nbsp;", "\n "];
  const markup = [
    "<a ", '<a ">"', "<a b=' ", "<!--", "--!", '="', "= \"' ", "a =", "<script></style>", "= ", "&#1", "&a", "</p>", "&amp", "&noti",
    "<template>", "<template></template>", "<title>", "<title></title>", "<title></iframe>",
    // Words on lines of their own, as in every post. Without them hardly anything is written.
    "<p>a</p>",
    // Here everything stands in everything, and the last one ends nothing.
    "<svg></math>", "<svg><title>", "<svg><g><p>", "<math><style></svg>",
    "<svg><g>", "<li><svg></li>", "<div><svg></ul>", "<svg><foreignObject><template></svg>",
  ];
  const unseen = ["\u200b", "👩\u200d", "👩&#x200D;", "&#8203;", "<b>\u200b", "<p>\u200b</p>", "&shy"];
  const pictures = ["[data:image/]", "\n[data:image/]\n", "[data:image/a", "[data:image/a\n", "[data:image/;base64,a\na\n", "a\n"];
  it.each([...plain, ...markup, ...unseen, "\r", ...pictures])("reads megabytes of %j in proportion", (piece) =>
    expectProportion((megabytes) => {
      const text = `${piece.repeat((megabytes * 200_000) / piece.length)}x`;
      return () => {
        htmlToText(text);
        htmlToText(`<a ${text}`);
        htmlToText(`<!--${text}`);
        readPost("ashby", { title: "A", descriptionPlain: text }, "b");
        readPost("ashby", { title: "A", descriptionPlain: `[data:image/png;base64,${text}` }, "b");
      };
    }),
  );

  it.each([" ", ",", "\u0344", "a ", "\u200b", "2026-12-28T02:45:00Z", "a\n"])("reads long lines of %j in proportion", (piece) =>
    expectProportion((megabytes) => {
      const text = `${piece.repeat((megabytes * 60_000) / piece.length)}x`;
      return () => {
        readPost("greenhouse", { title: text, company_name: text, location: { name: text }, application_deadline: text }, "b");
        lever(text, text, text);
      };
    }),
  );

  it.each(["a", null, { location: "a" }])("reads millions of places of %j in proportion", (place) =>
    expectProportion((millions) => {
      const list = Array(millions * 1_000_000).fill(place);
      return () => {
        readPost("lever", { text: "A", categories: { allLocations: list } }, "b");
        readPost("ashby", { title: "A", secondaryLocations: list }, "b");
      };
    }),
  );

  it("lets no hidden sentence through, sent as it is or as a number", () => {
    const fields = { title: `A${hide("one")}`, location: `Seoul${hide("two")}`, descriptionPlain: `b${hide("three")}\u200b` };
    expect(readPost("ashby", fields, "b")).toMatchObject({ title: "A", places: ["Seoul"], text: "b" });
    expect(htmlToText("a&#8203;b&#xFE01;&#917760;c&#65039;")).toBe("abc");
    expect(oneLine(` A${hide("one")}\u200b\n B `)).toBe("A B");
  });

  it("keeps an emoji built of several signs", () => {
    expect(htmlToText("<p>Team &#x1F469;&#x200D;&#x1F4BB; &#x2764;&#xFE0F;</p>")).toBe("Team 👩‍💻 ❤️");
    // A tag within the line does not end it either.
    expect(htmlToText("<p>Team &#x1F469;<b>&#x200D;</b>&#x1F4BB; &#x2764;<b>&#xFE0F;</b></p>")).toBe("Team 👩‍💻 ❤️");
    expect(readPost("ashby", { title: "👩‍💻 A", descriptionPlain: "❤️ b" }, "b")).toMatchObject({ title: "👩‍💻 A", text: "❤️ b" });
  });

  it("makes no line and no point of signs that show nothing", () => {
    expect(htmlToText(`<p>a</p><p>${hide("one")}</p><ul><li>&#8203;</li><li>b</li></ul>`)).toBe("a\n\n- b");
  });

  it("leaves nothing hidden where a post is cut or a picture is taken out", () => {
    const marks = "\u0301".repeat(30);
    const posts = [
      { title: `${"x".repeat(297)}👩‍💻`, descriptionPlain: `${"x".repeat(49_997)}👩‍💻` },
      { title: `${"x".repeat(299)}❤️`, descriptionPlain: `e${`${marks}[data:image/]`.repeat(3)}` },
    ].map((job) => readPost("ashby", job, "b"));
    expect(posts).toEqual([
      { title: `${"x".repeat(297)}👩`, board: "b", places: [], countries: [], text: `${"x".repeat(49_997)}👩`, textCut: true },
      { title: `${"x".repeat(299)}❤`, board: "b", places: [], countries: [], text: `e${marks}` },
    ]);
    expect(htmlToText(`e${`${marks}<b></b>`.repeat(3)}`)).toBe(`e${marks}`);
  });

  it("takes a run of millions of marks in every field", () => {
    const x = `e${"\u0301".repeat(4_500_000)} f`;
    const short = `e${"\u0301".repeat(30)} f`;
    const post = readPost("greenhouse", { title: x, company_name: x, location: { name: x }, content: x }, "b");
    expect(post).toEqual({ title: short, company: short, board: "b", places: [short], countries: [null], text: short });
    expect(readPost("ashby", { title: "A", descriptionPlain: x }, "b")).toEqual(
      { title: "A", board: "b", places: [], countries: [], text: short },
    );
    expect(oneLine(x)).toBe(short);
  }, 30_000);

  it("reads a text of millions of signs like a short one", () => {
    // Eleven signs, so that a cut after each million would fall within an emoji.
    // The texts are too long to be shown when they differ.
    expect(oneLine("👩‍💻 ❤️,\r\n".repeat(300_000)) === "👩‍💻 ❤️, ".repeat(300_000).trim()).toBe(true);
    const oneWord = oneLine("👩‍💻".repeat(600_000));
    expect(oneWord === visibleText(oneWord)).toBe(true);
  }, 30_000);

  it("leaves out letters nobody can see, and is not stopped by a number that is no letter", () => {
    expect(htmlToText("a&#x110000;b&#0;c&#xE0041;d&#x202E;e")).toBe("a&#x110000;b cde");
    expect(readPost("ashby", { title: "A\u{E0041}", descriptionPlain: "b\u202Ec" }, "b")).toMatchObject({ title: "A", text: "bc" });
    expect(readPost("greenhouse", { title: "A", company_name: "B\u{E0041}\nC" }, "b")).toHaveProperty("company", "B C");
  });

  it("leaves them out of every field of every board", () => {
    const hidden = `\u00ad\u200b\u202a\u202e\u2066\u2069\ufeff\u{e0000}\u{e007f}${hide("one")}`;
    const x = `x${hidden}y`;
    const posts = [
      readPost("greenhouse", { title: x, company_name: x, location: { name: x }, content: x }, "b"),
      readPost(
        "ashby",
        { title: x, location: x, address: { addressCountry: x }, secondaryLocations: [{ location: `${x}z` }], descriptionPlain: x },
        "b",
      ),
      readPost(
        "lever",
        { text: x, country: x, categories: { location: x }, descriptionPlain: x, lists: [{ text: x, content: x }], additionalPlain: x },
        "b",
      ),
    ];
    expect(posts).toEqual([
      { title: "xy", company: "xy", board: "b", places: ["xy"], countries: [null], text: "xy" },
      { title: "xy", board: "b", places: ["xy", "xyz"], countries: ["xy", null], text: "xy" },
      { title: "xy", board: "b", places: ["xy"], countries: ["xy"], text: "xy\n\nxy\nxy\n\nxy" },
    ]);
  });

  it("puts one space for signs that only some programs show", () => {
    const x = "x\u0000\u0007\u001b\u007f\u009f\u3164\ue000y";
    const post = readPost("greenhouse", { title: x, company_name: x, location: { name: x }, content: x }, "b");
    expect(post).toEqual({ title: "x y", company: "x y", board: "b", places: ["x y"], countries: [null], text: "x y" });
  });

  it("does not let two halves become a letter nobody can see", () => {
    const text = "a\udb40\u202e\udc41b";
    expect(readPost("ashby", { title: text, descriptionPlain: text }, "b")).toMatchObject({ title: "ab", text: "ab" });
    expect(htmlToText("a\udb40<b></b>\udc41b")).toBe("ab");
  });

  it("keeps the lines and tabs of a plain text, with one empty line at most", () => {
    expect(text("\n\n a\tb \r\n\r\n \n\u00a0\r\nc\rd\n\n")).toBe("a\tb\n\nc\nd");
    expect(text("<b> &amp; 1 < 2")).toBe("<b> &amp; 1 < 2");
  });

  it("takes out each pasted picture and nothing around it", () => {
    const picture = "[data:image/png;base64,iVBORw0KGgo=]";
    expect(text(`a\n${picture}\n${picture}\nb [1] c`)).toBe("a\nb [1] c");
    expect(text(`a\n\n${picture}b`)).toBe("a\nb");
    expect(text(`a\n${picture}b`)).toBe("a\nb"); // two lines never become one word
    expect(text("a[data:image/]b")).toBe("ab");
    expect(text(`${picture}a [data:image/ b`)).toBe("a [data:image/ b"); // no picture without its data
    expect(htmlToText(`<p>a</p>${picture}`)).toBe("a");
  });

  it("takes a picture whole whose data runs over many lines", () => {
    const line = "iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAYAAACNbyblAAAAHElEQVQI12P4+/w38GIAXDIBKE0D";
    const picture = `[data:image/png;base64,${`${line}\n`.repeat(1_000)}AA+/8=]`;
    expect(text(`a\n${picture}\nRequirements\n- Go`)).toBe("a\nRequirements\n- Go");
    expect(text(`a\r\n${picture.replaceAll("\n", " \r\n")} Requirements`)).toBe("a\nRequirements");
    expect(htmlToText(`<p>a</p><p>${picture.replaceAll("\n", "<br>\n")}</p><p>Requirements</p>`)).toBe("a\n\nRequirements");
    expect(text("[data:image/png;base64,AAAA\nBB\n]Requirements")).toBe("Requirements");
  });

  it("ends a picture before a line that holds anything else than data", () => {
    const start = "a [data:image/png;base64,AAAA";
    for (const rest of ["\n\nBBBB]", "\nGo and SQL]", "\n- Go]", "\nGo, SQL]", "\nGo\n5 years [must]", "\nGo\nSQL", "\nRequirements", "\nLevel= senior"]) {
      expect(text(start + rest)).toBe(`a${rest}`);
    }
  });

  it("ends a picture without its ] at the first other sign", () => {
    for (const rest of ["\u2022 Go", ",Go", "-Go", "(Go)", "\uc11c\uc6b8", "[must]", "&", "%"]) {
      expect(text(`a [data:image/png;base64,AAA=${rest}`)).toBe(`a ${rest}`);
    }
    // A line of data is longer than any word, or ends in =. The words behind it stay.
    const data = `${"A".repeat(76)}\n`.repeat(1_000);
    expect(text(`a\n[data:image/png;base64,${data}BBB=\nRequirements\n- Go`)).toBe("a\nRequirements\n- Go");
    expect(text(`a\n[data:image/png;base64,${data}\nRequirements`)).toBe("a\n\nRequirements");
    // Data in another form has other signs. It ends at the first space.
    expect(text("a [data:image/svg+xml,%3Csvg%20a='1'%3E Go")).toBe("a  Go");
  });

  it("takes no line for data that a word of the post stands before", () => {
    const start = "a [data:image/png;base64,AAAA";
    expect(text(`${start}\nRequirements\nBBBB=\nmore`)).toBe("a\nRequirements\nBBBB=\nmore");
    expect(text(`${start}\n${"B".repeat(76)}\nRequirements\nBBBB=\nmore`)).toBe("a\nRequirements\nBBBB=\nmore");
  });

  it("takes a line of 40 letters behind a picture for data, and one of 39 for words", () => {
    const start = "a [data:image/png;base64,AAAA";
    expect(text(`${start}\n${"B".repeat(40)}\nmore`)).toBe("a\nmore");
    expect(text(`${start}\n${"B".repeat(39)}\nmore`)).toBe(`a\n${"B".repeat(39)}\nmore`);
  });

  it("ends a picture at another sign on its first line, also when a ] stands on the next", () => {
    for (const rest of ["(\nBBBB]", "\u2022 Go\nBBBB] b", ".\n]"]) {
      expect(text(`a [data:image/png;base64,AAAA${rest}`)).toBe(`a ${rest}`);
    }
  });

  it("leaves one line break where a line held nothing but pictures", () => {
    const picture = "[data:image/png;base64,iVBORw0KGgo=]";
    expect(htmlToText(`<p>a<br> <b>${picture}</b><br>b</p>`)).toBe("a\nb");
    expect(htmlToText(`<p>a<br>\n<b>${picture}</b> <br>\nb</p>`)).toBe("a\nb");
    expect(text(`a\n ${picture}\t\nb`)).toBe("a\nb");
    expect(text(`a\n${picture}${picture} ${picture}\nb`)).toBe("a\nb");
    expect(text(`a\n${picture} b\n${picture}`)).toBe("a\nb");
  });

  it("loses no text to a picture without its end", () => {
    expect(text("a\n[data:image/png;base64,AAA=\n\nRequirements\n- 5 years [must]\nmore")).toBe(
      "a\n\nRequirements\n- 5 years [must]\nmore",
    );
    expect(text("a [data:image/png;base64,AAA= b [1] c")).toBe("a  b [1] c");
    expect(text("a\n[data:image/png;base64,AAA=")).toBe("a"); // the end of the text is the end of a line
  });
});
