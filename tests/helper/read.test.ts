// @vitest-environment node
import { describe, expect, it } from "vitest";
import { countryIn, htmlToText, readPost } from "../../helper/read.mjs";
import ashby from "./samples/ashby-board.json";
import greenhouse from "./samples/greenhouse-job.json";
import lever from "./samples/lever-job.json";

/** An Ashby job with one place for each country. null is an address that names none. */
function withCountries(...countries: (string | null)[]) {
  const places = countries.map((addressCountry, i) => ({ location: `Place ${i}`, address: { postalAddress: { addressCountry } } }));
  return { ...ashby.jobs[0], ...places[0], secondaryLocations: places.slice(1) };
}

describe("readPost", () => {
  it("reads a Greenhouse post", () => {
    expect(readPost("greenhouse", greenhouse, "cloverlegal")).toEqual({
      title: "Data Analyst",
      company: "Clover Legal",
      board: "cloverlegal",
      place: "Seoul, South Korea",
      country: "KR",
      closesAt: "2026-12-28T02:45:00-05:00",
      text: "About us\n\nWe read contracts & forms.\n\n- SQL\n- Clear writing",
    });
  });

  it("reads an Ashby post: every place, one country, no pasted picture, no company", () => {
    expect(readPost("ashby", ashby.jobs[0], "sablemedia")).toEqual({
      title: "Product Manager",
      board: "sablemedia",
      place: "Toronto; Remote, Canada",
      country: "CA",
      text: "Before\nafter\u2028the picture",
    });
  });

  it("reads a Lever post with its requirements", () => {
    expect(readPost("lever", lever, "OakLine")).toEqual({
      title: "Platform Engineer",
      board: "OakLine",
      place: "Berlin",
      country: "DE",
      text: "The team.\n\nWhat you bring\n- Go\n- Patience\n\nBenefits.",
    });
  });

  it("gives no country when places differ or one is unknown", () => {
    expect(readPost("ashby", withCountries("Canada", "USA"), "b")).not.toHaveProperty("country");
    expect(readPost("ashby", withCountries("Canada", null), "b")).not.toHaveProperty("country");
    expect(readPost("ashby", withCountries("United States", "USA"), "b")).toHaveProperty("country", "US");
    const at = (country: string | null, ...allLocations: string[]) =>
      readPost("lever", { ...lever, country, categories: { allLocations } }, "b");
    expect(at("US", "New York", "London")).not.toHaveProperty("country");
    expect(at("FR", "Paris", "Lyon, France")).toHaveProperty("country", "FR");
    expect(at(null, "Lyon, France")).toHaveProperty("country", "FR");
  });

  it("gives the board's name back as it came", () => {
    expect(readPost("ashby", ashby.jobs[0], "100%25 Oakline")).toHaveProperty("board", "100%25 Oakline");
  });

  it("reads Greenhouse's HTML as escaped once and not twice", () => {
    const content = "&lt;p&gt;a &amp;amp;lt;b&amp;amp;gt; &amp;lt;i&amp;gt;&lt;/p&gt;";
    expect(readPost("greenhouse", { title: "A", content }, "b")).toHaveProperty("text", "a &lt;b&gt; <i>");
  });

  it("takes a country code only when it is one", () => {
    const from = (country: unknown) => readPost("lever", { ...lever, country }, "b");
    expect(from("GE")).toHaveProperty("country", "GE");
    expect(from("de")).toHaveProperty("country", "DE");
    for (const country of ["XX", "Germany", "", 5, null]) expect(from(country)).not.toHaveProperty("country");
  });

  it("takes Lever's own place when it lists none", () => {
    const at = (categories: unknown) => readPost("lever", { ...lever, country: null, categories }, "b");
    for (const allLocations of [undefined, null, [], [" "], "Paris"]) {
      expect(at({ location: "Lyon, France", allLocations })).toMatchObject({ place: "Lyon, France", country: "FR" });
    }
    expect(at(null)).not.toHaveProperty("place");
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
      text: "",
    });
    const wrong = [null, 5, "x", [], {}, [null], [5], [[]]];
    for (const it of wrong) {
      const ashbyJob = { title: "A", location: it, address: it, secondaryLocations: it, descriptionPlain: { it } };
      expect(readPost("ashby", ashbyJob, "b")).toMatchObject({ title: "A", text: "" });
      expect(readPost("ashby", { title: "A", secondaryLocations: [{ location: "Seoul", address: { postalAddress: it } }] }, "b")).toEqual(
        { title: "A", board: "b", place: "Seoul", text: "" },
      );
      expect(readPost("lever", { text: "A", categories: it, lists: it, country: it }, "b")).toEqual({ title: "A", board: "b", text: "" });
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

  it("names a place once and keeps title, company and place to one line of 300 characters", () => {
    const long = `${"x".repeat(299)}\u{1f600}`;
    const location = { name: `c\t\u00a0${"d ".repeat(300)}` };
    const post = readPost("greenhouse", { title: long, company_name: "b".repeat(400), location }, "b")!;
    expect(post.title).toBe("x".repeat(299)); // not half of a sign
    expect(post.company).toBe("b".repeat(300));
    expect(post.place).toMatch(/^c d d .*d$/);
    expect(post.place!.length).toBeLessThanOrEqual(300);
    const places = { location: "Seoul", secondaryLocations: [{ location: "Busan" }, { location: " Seoul\n" }, { location: "" }] };
    expect(readPost("ashby", { title: "A", ...places }, "b")).toHaveProperty("place", "Seoul; Busan");
  });

  it("cuts a very long text and says so", () => {
    const post = readPost("ashby", { title: "A", descriptionPlain: "x".repeat(60_000) }, "b")!;
    expect(post.text).toHaveLength(50_000);
    expect(post.textCut).toBe(true);
    expect(readPost("ashby", { title: "A", descriptionPlain: "x".repeat(50_000) }, "b")).not.toHaveProperty("textCut");
  });
});

describe("countryIn", () => {
  it.each([
    ["Seoul, South Korea", "KR"],
    ["Remote - USA", "US"],
    ["Toronto, Canada (Hybrid)", "CA"],
    ["UK", "GB"],
    ["Georgia, United States", "US"],
    ["Paris, France; Lyon, France", "FR"],
    ["Austin, TX", undefined],
    ["Toronto, CA", undefined],
    ["Sydney, New South Wales", undefined],
    ["South Jordan, UT", undefined],
    ["Lebanon, PA", undefined],
    ["Georgia", undefined],
    ["London", undefined],
    ["Remote", undefined],
    ["Europe", undefined],
    ["", undefined],
    ["Seoul, South Korea or Tokyo, Japan", undefined],
    ["Seoul, South Korea / Tokyo, Japan", undefined],
    ["New York, US, Canada, Remote", undefined],
    ["Remote (United States, Canada)", undefined],
    ["Singapore, Hong Kong", undefined],
  ])("finds the country in %j", (place, code) => expect(countryIn(place)).toBe(code));

  it.each([
    // Words about the way of working say nothing about the country, wherever they stand.
    ["Remote Canada", "CA"],
    ["Hybrid | on-site OFFICE", undefined],
    ["Seoul Office, SOUTH KOREA (On-site)", "KR"],
    ["Canada Office", "CA"],
    ["Onsite - Canada", "CA"],
    ["Canada (Onsite)", "CA"],
    ["Toronto, Canada [Hybrid]", "CA"],
    // Two names of one country are no contradiction.
    ["London, England, United Kingdom", "GB"],
    ["Singapore, Singapore", "SG"],
    // Each sign between two places.
    ["Paris, France | Lyon, France \u2022 Nice, France\nLille, France;", "FR"],
    ["Paris, France | Lyon", undefined],
    ["Paris, France | Berlin, Germany", undefined],
    ["Paris, France \u2022 Berlin, Germany", undefined],
    ["Paris, France\nBerlin, Germany", undefined],
    ["Paris, France\u2028Berlin, Germany", undefined],
    ["Paris, France OR Berlin, Germany", undefined],
    // Two places in one, joined by a word or a sign: no country rather than the last one.
    ["London, UK and Paris, France", undefined],
    ["London, UK & Paris, France", undefined],
    ["London, UK + Paris, France", undefined],
    ["London, UK \u2013 Paris, France", undefined],
    ["Remote \u2013 USA", "US"],
    ["Toronto and Vancouver, Canada", "CA"],
    ["Paris and France", undefined],
    // Names that hold such a sign themselves.
    ["Port of Spain, Trinidad & Tobago", "TT"],
    ["Newark, New Jersey, USA", "US"],
    // Signs nobody can see do not hide a name.
    ["Toronto, Can\u202eada", "CA"],
  ])("finds the country in %j as well", (place, code) => expect(countryIn(place)).toBe(code));

  it.each([
    // Whatever stands between the names of two countries, or beside them.
    "Americas: US, Canada",
    "US only, Canada",
    "US-East, Canada",
    "Remote in US, Canada",
    "London UK / Paris, France",
    "London, UK \u00b7 Paris, France",
    "London, UK \u2192 Paris, France",
    "London, UK-Paris, France",
    "London, UK&Paris, France",
    "London, U.K.Paris, France",
    "Paris, France und Berlin, Germany",
    "Seoul, South Korea \ubc0f Tokyo, Japan",
    "Seoul, South Korea\uc640 Tokyo, Japan",
    "London, UK\u00a0or\u00a0Paris, France",
    "Mexico City, Toronto, Canada",
    // Names that are no answer, and other ways to write one.
    "Tbilisi, Georgia / Yerevan, Armenia",
    "Tbilisi, Georgia, Armenia",
    "Amsterdam, The Netherlands / Berlin, Germany",
    "Amsterdam, The Netherlands, Berlin, Germany",
    "U.S.A. / Canada",
    "U.S.A, Canada",
    "Hanoi, Viet Nam / Singapore",
    "Hanoi, Viet Nam, Singapore",
    "Bosnia and Herzegovina, Croatia",
    "Trinidad and Tobago, Canada",
    "Saint Lucia, Canada",
    "Ciudad de M\u00e9xico, Canada",
    "T\u00dcRK\u0130YE, Germany",
    // They have their own rules for visas.
    "Hong Kong SAR, China",
    "Macau SAR, China",
    // A sign between two places, and one of them names no country.
    "London / Singapore",
    "London \u00b7 Paris, France",
    "London \u2192 Paris, France",
    "London\u00a0/\u00a0Paris, France",
    "London\u00a0or\u00a0Paris, France",
  ])("gives no country for the two places in %j", (place) => expect(countryIn(place)).toBeUndefined());

  it.each([
    ["Paris, France \u00b7 Lyon, France", "FR"],
    ["Paris, France \u2192 Lyon, France", "FR"],
    ["Paris, France / Lyon, France", "FR"],
    ["Toronto, Canada / Remote", "CA"],
    ["Remote / Canada", "CA"],
    ["Remote / Hybrid", undefined],
    ["Remote\u00a0-\u00a0USA", "US"],
    // Places with the name of a country that lies elsewhere.
    ["Albuquerque, New Mexico, USA", "US"],
    ["Jersey City, New Jersey, USA", "US"],
    ["Boston, New England, USA", "US"],
    ["Panama City, Florida, USA", "US"],
    ["South Jordan, Utah, USA", "US"],
    ["West Jordan, Utah, USA", "US"],
    ["Atlanta, Georgia, USA", "US"],
    ["Sydney, New South Wales, Australia", "AU"],
    ["Fort-de-France, Martinique", "MQ"],
    ["Mexico City, Mexico", "MX"],
    // The longest name counts, and only as a word of its own.
    ["Belfast, Northern Ireland, UK", "GB"],
    ["Port Moresby, Papua New Guinea", "PG"],
    ["Vilnius, Lithuania", "LT"],
    ["Indianapolis, USA", "US"],
  ])("still finds the country in %j", (place, code) => expect(countryIn(place)).toBe(code));

  describe("with the list of ISO 3166-1", () => {
    const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    const taken = letters
      .flatMap((a) => letters.map((b) => a + b))
      .filter((country) => readPost("lever", { ...lever, country }, "b")!.country === country);
    const names = new Intl.DisplayNames("en", { type: "region" });

    it("holds all 249 codes and no other that Intl has a name for", () => {
      expect(taken).toHaveLength(249);
      expect(taken.filter((code) => names.of(code) === code)).toEqual([]);
      const others = "AC AN BU CP CQ CS DD DG DY EA EU EZ FX HV IC NH QO RH SU TA TP UK UN VD XA XB XK YD YU ZR ZZ".split(" ");
      expect(taken.filter((code) => others.includes(code))).toEqual([]);
    });

    it("reads Intl's own name of each, but for those that our signs take apart and for Georgia", () => {
      // Which names hold a sign depends on the Node: St. Helena has a comma since ICU 79. So no list of codes here.
      const signs = /[,/()[\]]|\s[-\u2013\u2014]\s/;
      expect(taken.filter((code) => !signs.test(names.of(code)!) && countryIn(names.of(code)) !== code)).toEqual(["GE"]);
    });

    it("lets each of them count against another country", () => {
      const beside = (code: string) => (code === "CA" ? "Japan" : "Canada");
      expect(taken.filter((code) => countryIn(`${names.of(code)}, ${beside(code)}`))).toEqual([]);
      expect(taken.filter((code) => countryIn(`Remote in ${names.of(code)}, ${beside(code)}`))).toEqual([]);
    });

    it("lets the names of ISO count that Intl writes in another way, and older or shorter ones", () => {
      const more = [
        ...["Bonaire", "Bosnia", "Burma", "Cabo Verde", "Congo", "C\u00f4te d'Ivoire", "East Timor", "French Southern Territories"],
        ...["Holy See", "Ivory Coast", "Kosovo", "Lao People's Democratic Republic", "Macao", "Myanmar", "Palestine", "Pitcairn"],
        ...["Russian Federation", "Saint Vincent and the Grenadines", "Slovak Republic", "Swaziland", "Syrian Arab Republic"],
        "Virgin Islands",
      ];
      expect(more.filter((name) => countryIn(`${name}, Canada`))).toEqual([]);
    });
  });

  it("knows every name of the list, and none that is only a word of the program", () => {
    const names = {
      US: ["USA", "US", "U.S.", "United States of America", "United States"],
      GB: ["UK", "U.K.", "Great Britain", "England", "Scotland", "Wales", "Northern Ireland", "United Kingdom"],
      KR: ["Korea", "Republic of Korea", "South Korea"],
      CZ: ["Czech Republic", "Czechia"],
      TR: ["Turkey"],
      AE: ["UAE", "United Arab Emirates"],
      HK: ["Hong Kong"],
      MO: ["Macau"],
      VN: ["Vietnam"],
      NL: ["Holland", "Netherlands"],
    };
    for (const [code, all] of Object.entries(names)) for (const name of all) expect([name, countryIn(name)]).toEqual([name, code]);
    for (const word of ["constructor", "__proto__", "ZZ", "European Union"]) expect(countryIn(word)).toBeUndefined();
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
  it.each(["<a ", '<a ">"', "<a b=' ", "<!--", "<script></style>", "= ", "&#1", "&a", "</p>", "\r", "[data:image/]", "\n[data:image/]\n"])(
    "is quick with a million characters of %j as well",
    (piece) => {
      const text = `${piece.repeat(1_000_000 / piece.length)}x`;
      const started = performance.now();
      htmlToText(text);
      htmlToText(`<a ${text}`);
      readPost("ashby", { title: "A", descriptionPlain: text }, "b");
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  it.each([" ", ",", ";", " - ", " or ", " & ", " / ", "UK,", "UK;", "UK ", "u.", "south ", "\u0344", "(", "a "])(
    "is quick with a title and a place of 300,000 characters of %j",
    (piece) => {
      const text = `${piece.repeat(300_000 / piece.length)}x`;
      const started = performance.now();
      readPost("greenhouse", { title: text, company_name: text, location: { name: text }, application_deadline: text }, "b");
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  it("leaves out letters nobody can see, and is not stopped by a number that is no letter", () => {
    expect(htmlToText("a&#x110000;b&#0;c&#xE0041;d&#x202E;e")).toBe("a&#x110000;bcde");
    expect(readPost("ashby", { title: "A\u{E0041}", descriptionPlain: "b\u202Ec" }, "b")).toMatchObject({ title: "A", text: "bc" });
    expect(readPost("greenhouse", { title: "A", company_name: "B\u{E0041}\nC" }, "b")).toHaveProperty("company", "B C");
  });

  it("leaves them out of every field of every board", () => {
    const hidden = "\u0000\u0007\u001b\u007f\u009f\u202a\u202e\u2066\u2069\u{e0000}\u{e007f}";
    const x = `x${hidden}y`;
    const posts = [
      readPost("greenhouse", { title: x, company_name: x, location: { name: x }, content: x }, "b"),
      readPost("ashby", { title: x, location: x, secondaryLocations: [{ location: `${x}z` }], descriptionPlain: x }, "b"),
      readPost(
        "lever",
        { text: x, categories: { location: x }, descriptionPlain: x, lists: [{ text: x, content: x }], additionalPlain: x },
        "b",
      ),
    ];
    expect(posts).toEqual([
      { title: "xy", company: "xy", board: "b", place: "xy", text: "xy" },
      { title: "xy", board: "b", place: "xy; xyz", text: "xy" },
      { title: "xy", board: "b", place: "xy", text: "xy\n\nxy\nxy\n\nxy" },
    ]);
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
    expect(text(`${picture}a [data:image/ b`)).toBe("a [data:image/ b"); // no picture without its end
    expect(htmlToText(`<p>a</p>${picture}`)).toBe("a");
  });
});
