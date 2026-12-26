// @vitest-environment node
import { describe, expect, it } from "vitest";
import { htmlToText, oneLine, readPost } from "../../helper/read.mjs";
import { visibleText } from "../../helper/visible.mjs";
import ashbyBoard from "./samples/ashby-board.json";
import greenhousePost from "./samples/greenhouse-job.json";
import leverPost from "./samples/lever-job.json";

/** A Lever post with this country, its own place and the list of its places. */
const lever = (country: unknown, location: unknown, ...allLocations: unknown[]) =>
  readPost("lever", { text: "A", country, categories: { location, allLocations } }, "b");

/** An Ashby post with these places, each with the country of its address. */
const ashby = (...at: [unknown, unknown][]) => {
  const [first, ...more] = at.map(([location, addressCountry]) => ({ location, address: { postalAddress: { addressCountry } } }));
  return readPost("ashby", { title: "A", ...first, secondaryLocations: more }, "b");
};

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
    expect(ashby([` New\n\tYork${hidden}`, `United\u2028States ${hidden}`], ["Oslo", hidden])).toMatchObject(read);
    expect(lever(`United \r\n States${hidden}`, `New\u00a0York${hidden}`, `${hidden}Oslo`, hidden)).toMatchObject(read);

    const long = "x".repeat(400);
    const cut = { places: [long.slice(0, 300), long.slice(0, 100)], countries: [long.slice(0, 100), long.slice(0, 100)] };
    expect(ashby([long, long], ["", long])).toMatchObject(cut);
    expect(lever(long, long, long)).toMatchObject({ places: [long.slice(0, 300)], countries: [long.slice(0, 100)] });
  });

  it("ends a place and a country before an emoji that would be cut", () => {
    const place = `${"x".repeat(299)}\u{1f600}`;
    const country = `${"y".repeat(99)}\u{1f600}`;
    const read = { places: ["x".repeat(299)], countries: ["y".repeat(99)] };
    expect(ashby([place, country])).toMatchObject(read);
    expect(lever(country, place)).toMatchObject(read);
    expect(readPost("greenhouse", { title: "A", location: { name: place } }, "b")).toHaveProperty("places", read.places);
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
  it.each(["<", "&", "[data:image/", "<script>", "<li>", " ", "\u00a0", "&nbsp;", "\n "])(
    "is quick with a million characters of %j",
    (piece) => {
      const text = `${piece.repeat(1_000_000 / piece.length)}x`;
      const started = performance.now();
      htmlToText(text);
      readPost("ashby", { title: "A", descriptionPlain: text }, "b");
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  // A pattern or a search that starts again for each of these would go over the rest of the text each time.
  const markup = ["<a ", '<a ">"', "<a b=' ", "<!--", "--!", '="', "= \"' ", "a =", "<script></style>", "= ", "&#1", "&a", "</p>"];
  const unseen = ["\u200b", "👩\u200d", "👩&#x200D;", "&#8203;", "<b>\u200b", "<p>\u200b</p>"];
  it.each([...markup, ...unseen, "\r", "[data:image/]", "\n[data:image/]\n"])(
    "is quick with a million characters of %j as well",
    (piece) => {
      const text = `${piece.repeat(1_000_000 / piece.length)}x`;
      const started = performance.now();
      htmlToText(text);
      htmlToText(`<a ${text}`);
      htmlToText(`<!--${text}`);
      readPost("ashby", { title: "A", descriptionPlain: text }, "b");
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  it.each([" ", ",", "\u0344", "a ", "\u200b", "2026-12-28T02:45:00Z"])("is quick with lines of 300,000 characters of %j", (piece) => {
    const text = `${piece.repeat(300_000 / piece.length)}x`;
    const started = performance.now();
    readPost("greenhouse", { title: text, company_name: text, location: { name: text }, application_deadline: text }, "b");
    lever(text, text, text);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it.each(["a", null, { location: "a" }])("is quick with five million places of %j", (place) => {
    const list = Array(5_000_000).fill(place);
    const started = performance.now();
    readPost("lever", { text: "A", categories: { allLocations: list } }, "b");
    readPost("ashby", { title: "A", secondaryLocations: list }, "b");
    expect(performance.now() - started).toBeLessThan(1_000);
  });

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
    // visibleText alone gives up on so many.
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
    const text = (descriptionPlain: string) => readPost("ashby", { title: "A", descriptionPlain }, "b")!.text;
    expect(text("\n\n a\tb \r\n\r\n \n\u00a0\r\nc\rd\n\n")).toBe("a\tb\n\nc\nd");
    expect(text("<b> &amp; 1 < 2")).toBe("<b> &amp; 1 < 2");
  });

  it("takes out each pasted picture and nothing around it", () => {
    const text = (descriptionPlain: string) => readPost("ashby", { title: "A", descriptionPlain }, "b")!.text;
    const picture = "[data:image/png;base64,iVBORw0KGgo=]";
    expect(text(`a\n${picture}\n${picture}\nb [1] c`)).toBe("a\nb [1] c");
    expect(text(`a\n\n${picture}b`)).toBe("a\nb");
    expect(text(`a\n${picture}b`)).toBe("a\nb"); // two lines never become one word
    expect(text("a[data:image/]b")).toBe("ab");
    expect(text(`${picture}a [data:image/ b`)).toBe("a [data:image/ b"); // no picture without its data
    expect(htmlToText(`<p>a</p>${picture}`)).toBe("a");
  });

  it("loses no text to a picture without its end", () => {
    const text = (descriptionPlain: string) => readPost("ashby", { title: "A", descriptionPlain }, "b")!.text;
    expect(text("a\n[data:image/png;base64,AAA=\n\nRequirements\n- 5 years [must]\nmore")).toBe(
      "a\n\nRequirements\n- 5 years [must]\nmore",
    );
    expect(text("a [data:image/png;base64,AAA= b [1] c")).toBe("a  b [1] c");
    expect(text("a\n[data:image/png;base64,AAA=")).toBe("a"); // the end of the text is the end of a line
  });
});
