// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { countryIn, htmlToText, oneLine, readPost } from "../../helper/read.mjs";
import { visibleText } from "../../helper/visible.mjs";
import places from "../places.json";
import ashby from "./samples/ashby-board.json";
import greenhouse from "./samples/greenhouse-job.json";
import lever from "./samples/lever-job.json";

/** An Ashby job with one place for each country. null is an address that names none. */
function withCountries(...countries: (string | null)[]) {
  const places = countries.map((addressCountry, i) => ({ location: `Place ${i}`, address: { postalAddress: { addressCountry } } }));
  return { ...ashby.jobs[0], ...places[0], secondaryLocations: places.slice(1) };
}

/** What a Lever post with this code and these places gives. */
const leverCountry = (country: unknown, location: string, ...allLocations: string[]) =>
  readPost("lever", { text: "A", country, categories: { location, allLocations } }, "b")?.country;

/** A text as signs that show nothing: one for each of its bytes. */
const hide = (text: string) => [...Buffer.from(text)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");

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
      text: "Before\nafter\nthe picture",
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
    expect(post.place).toMatch(/^c d d .*d$/);
    expect(post.place!.length).toBeLessThanOrEqual(300);
    const places = { location: "Seoul", secondaryLocations: [{ location: "Busan" }, { location: " Seoul\n" }, { location: "" }] };
    expect(readPost("ashby", { title: "A", ...places }, "b")).toHaveProperty("place", "Seoul; Busan");
  });

  it("cuts a very long text and says so", () => {
    const post = readPost("ashby", { title: "A", descriptionPlain: "x".repeat(60_000) }, "b")!;
    expect(post.text).toHaveLength(50_000);
    expect(post.textCut).toBe(true);
    expect(readPost("ashby", { title: "A", descriptionPlain: "x".repeat(50_001) }, "b")).toHaveProperty("textCut", true);
    expect(readPost("ashby", { title: "A", descriptionPlain: "x".repeat(50_000) }, "b")).not.toHaveProperty("textCut");
  });
});

describe("the country of a board", () => {
  const ashbyCountry = (addressCountry: unknown, location: string, ...secondaryLocations: object[]) =>
    readPost("ashby", { title: "A", location, address: { postalAddress: { addressCountry } }, secondaryLocations }, "b")?.country;

  it("counts only when the words do not speak against it", () => {
    for (const place of ["Remote - US or Canada", "London, UK", "Remote (US, Canada)", "Toronto, Canada"]) {
      expect([place, leverCountry("US", place)]).toEqual([place, undefined]);
      expect([place, ashbyCountry("United States", place)]).toEqual([place, undefined]);
    }
    for (const place of ["New York", "Lebanon, PA", "Peru, Illinois, US", "Jamaica, New York", "Remote", "Atlanta, Georgia"]) {
      expect([place, leverCountry("US", place)]).toEqual([place, "US"]);
      expect([place, ashbyCountry("United States", place)]).toEqual([place, "US"]);
    }
    expect(ashbyCountry("United States", "")).toBe("US");
    expect(leverCountry("US", "")).toBe("US");
  });

  it("lets only a town at the very start have the name of another country", () => {
    const others = ["Canada", "Canada, US", "Canada (Remote)", "Remote - Canada, Ontario", "New York / Lebanon", "HK"];
    for (const place of [...others, "Lebanon, Eastern Canada", "Toronto, Ontario, Canada"]) {
      expect([place, leverCountry("US", place)]).toEqual([place, undefined]);
    }
    // Elsewhere only a whole part speaks.
    for (const place of ["Austin; Lebanon, PA", "Lebanon (PA)", "Jamaica, New Jersey", "San Francisco, China Basin"]) {
      expect([place, leverCountry("US", place)]).toEqual([place, "US"]);
    }
  });

  it("does not count beside a region or another country, however that is written", () => {
    const regions = ["Remote - Europe", "Remote (EMEA)", "Europe", "APAC", "Remote - LATAM", "Remote - Eastern Europe", "EMEA, Dallas"];
    const countries = ["도쿄, 일본", "영국", "유럽", "Deutschland", "GB", "Remote (DE, FR, UK)"];
    for (const place of [...regions, ...countries]) {
      expect([place, leverCountry("US", place)]).toEqual([place, undefined]);
      expect([place, ashbyCountry("United States", place)]).toEqual([place, undefined]);
    }
    for (const list of ["DE, FR, UK", "Remote (DE, UK)", "DE, FR"]) expect([list, leverCountry("GB", list)]).toEqual([list, undefined]);
  });

  it("still counts beside a state, a town or its own country", () => {
    // Two letters may be a state of these two countries, also without a town.
    const inUS = ["Remote (CA, NY)", "CA, US", "TX, US", "애틀랜타, 조지아", "Long Island", "Avenue of the Americas, New York"];
    for (const place of inUS) expect([place, leverCountry("US", place)]).toEqual([place, "US"]);
    expect([leverCountry("CA", "Remote (SK, PE)"), leverCountry("SG", "SG, SG"), leverCountry("IN", "KA, IN")]).toEqual(["CA", "SG", "IN"]);
    expect([leverCountry("ES", "Madrid, España"), leverCountry("JP", "도쿄, 일본")]).toEqual(["ES", "JP"]);
  });

  it("knows the names that two countries share", () => {
    expect(leverCountry("GE", "Tbilisi, Georgia")).toBe("GE");
    expect(leverCountry("CA", "Tbilisi, Georgia")).toBeUndefined();
    expect([leverCountry("CG", "Brazzaville, Congo"), leverCountry("CD", "Kinshasa, Congo")]).toEqual(["CG", "CD"]);
    expect([leverCountry("VG", "Tortola, Virgin Islands"), leverCountry("VI", "Virgin Islands")]).toEqual(["VG", "VI"]);
    expect([leverCountry("HK", "HK"), leverCountry("CN", "HK, China"), leverCountry("US", "Virgin Islands")]).toEqual([
      "HK",
      undefined,
      undefined,
    ]);
  });

  it("is that of the post's own place in Lever's list, wherever it stands", () => {
    expect(leverCountry("GB", "London", "Paris", "London")).toBeUndefined();
    expect(leverCountry("GB", "London", "Leeds, UK", "London")).toBe("GB");
    expect(leverCountry("GB", "Bath", "London", "Leeds, UK")).toBe("GB"); // the place is not in the list: the first one
    expect(leverCountry("GB", "London", "London ", "Leeds, UK", "London")).toBe("GB"); // named twice
    expect(leverCountry("GB", "Bath", "", "London", "Leeds, UK")).toBe("GB");
    expect(leverCountry("GB", "Paris, France", "Leeds, UK", "Paris, France")).toBeUndefined();
  });

  it("may stand in Ashby's address as a code, where it cannot be a state", () => {
    expect(ashbyCountry("CA", "Toronto")).toBe("CA");
    expect(ashbyCountry("kr", "Seoul")).toBe("KR");
    expect(ashbyCountry(" US\n", "Austin, TX")).toBe("US");
    expect(ashbyCountry("UK", "Leeds")).toBe("GB");
    expect(ashbyCountry("Korea, Republic of", "Seoul")).toBe("KR");
    const unclear = ["ZZ", "XK", "HK, China", "Georgia", "DE, UK", "EU, UK", "EU"];
    for (const country of unclear) expect([country, ashbyCountry(country, "Seoul")]).toEqual([country, undefined]);
    expect(ashbyCountry(null, "Seoul, South Korea")).toBeUndefined(); // only the address counts
  });

  it("is not asked of a place in the list that says only how one works", () => {
    expect(leverCountry(null, "Remote", "Remote", "Toronto, Canada", "Hybrid")).toBe("CA");
    expect(ashbyCountry("Canada", "Toronto", { location: "Remote" })).toBe("CA");
    // The board's own country still counts there, even when it is none that we know.
    expect(leverCountry("US", "Remote", "Remote", "Toronto, Canada")).toBeUndefined();
    expect(leverCountry("XK", "Remote", "Remote", "Toronto, Canada")).toBeUndefined();
    expect(ashbyCountry("Canada", "Toronto", { location: "Remote", address: { addressCountry: "USA" } })).toBeUndefined();
    expect(ashbyCountry("Canada", "Toronto", { location: "Remote", address: { addressCountry: "Latin America" } })).toBeUndefined();
    expect(ashbyCountry("Canada", "Toronto", { location: "Vancouver" })).toBeUndefined();
  });
});

describe("countryIn", () => {
  it.each(places)("reads $place like the tracker does", ({ place, country }) => expect(countryIn(place)).toBe(country));

  it.each([
    ["Toronto/New York, USA", undefined],
    ["Seoul/Tokyo, Japan", undefined],
    ["London/Singapore", undefined],
    ["Europe/UK", undefined],
    ["Paris/France", undefined],
    ["Remote/Canada", "CA"],
    ["Canada/Remote", "CA"],
    ["Lyon, France/Paris, France", "FR"],
    ["Toronto and New York, USA", undefined],
    ["Seoul & Tokyo, Japan", undefined],
    ["Dublin + London, UK", undefined],
    ["Lyon, France and Paris, France", "FR"],
    ["Port of Spain, Trinidad and Tobago", "TT"],
    ["Sarajevo, Bosnia & Herzegovina", "BA"],
    ["Seoul, \ub300\ud55c\ubbfc\uad6d", "KR"],
    ["\uc11c\uc6b8, \ud55c\uad6d", "KR"],
    ["Seoul, Korea, Republic of", "KR"],
    ["Amsterdam, The Netherlands", "NL"],
    ["Hanoi, Viet Nam", "VN"],
    ["Yangon, Myanmar", "MM"],
    ["HK, China", undefined],
    ["Hongkong, China", undefined],
    ["London, Britain, Paris, France", undefined],
    ["Benin City, Nigeria", "NG"],
    ["Minna, Niger State, Nigeria", "NG"],
    ["Hohhot, Inner Mongolia, China", "CN"],
    ["Jamaica Plain, Boston, USA", "US"],
    ["New Holland, Pennsylvania, USA", "US"],
    ["New Britain, Connecticut, USA", "US"],
  ])("finds in %j the country %s", (place, code) => expect(countryIn(place)).toBe(code));

  it.each([
    // Each other sign between two places, when one of them names no country.
    ["London; Paris, France", undefined],
    ["London | Paris, France", undefined],
    ["London \u2022 Paris, France", undefined],
    ["London\nParis, France", undefined],
    ["London\u2028Paris, France", undefined],
    ["London\u2029Paris, France", undefined],
    // A country's name is one name, however it writes the "and".
    ["Trinidad & Tobago", "TT"],
    ["Trinidad + Tobago", "TT"],
    ["Trinidad&Tobago", "TT"],
    ["Kingstown, Saint Vincent and the Grenadines", "VC"],
    ["Port of Spain, Trinidad and Tobago and Toronto, Canada", undefined],
    // The words stand between two places only with a space on both sides.
    ["R&D Center, Toronto, Canada", "CA"],
    ["Portland, OR, USA", "US"],
    ["Labrador City, Canada", "CA"],
    ["Paris, France\u00a0+\u00a0Lyon, France", "FR"],
    ["Paris, France, or Lyon, France, and Nice, France", "FR"],
    // A place that says only how one works does not count beside another one.
    ["Toronto, Canada | Hybrid", "CA"],
    ["Hybrid and Remote, Canada", "CA"],
    ["Toronto, Canada (Remote/Hybrid)", "CA"],
    ["Remote; Toronto", undefined],
    // The ways to write one name.
    ["The Netherlands", "NL"],
    ["Remote The Netherlands", "NL"],
    ["Abidjan, C\u00f4te d'Ivoire", "CI"],
    ["Abidjan, C\u00f4te d\u2019Ivoire", "CI"],
    ["Seoul, Korea, Republic of Korea", "KR"],
    ["Seoul, Korea, Republic of (Hybrid)", "KR"],
    ["Korea, Republic of Ireland", undefined],
    ["Tbilisi, Georgia and New York, USA", undefined],
    ["\ud55c\uad6d, USA", undefined],
  ])("reads the signs and the names in %j", (place, code) => expect(countryIn(place)).toBe(code));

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
    ["Toronto and Vancouver, Canada", undefined],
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

  it.each([
    // Korean names, with each sign that stands within a place.
    ...["일본, 한국", "미국, 캐나다, 한국", "싱가포르, 한국", "베트남, 대한민국", "중국, 대한민국", "일본 - 한국", "미국 (한국)"],
    ...["도쿄, 일본, 서울, 한국", "북한, 한국", "한국, 일본", "한국, Japan", "Japan, 한국", "미국지사, 한국"],
    // Names that Intl writes in another way, or that two countries have.
    ...["호주, 한국", "터키, 독일", "홍콩, 중국", "마카오, 중국", "타이완, 일본", "남아공, 영국", "사우디, 한국", "팔레스타인, 이스라엘"],
    ...["마케도니아, 그리스", "조지아", "콩고", "콩고, 르완다", "조지아, 터키", "잉글랜드, 프랑스", "북아일랜드, 아일랜드"],
    ...["유럽, 영국", "북유럽, 스웨덴", "아시아, 한국", "동남아, 싱가포르", "북미, 미국", "글로벌, 한국", "전 세계, 한국"],
  ])("gives no country for the Korean names in %j", (place) => expect(countryIn(place)).toBeUndefined());

  it.each([
    ["도쿄, 일본", "JP"],
    ["런던, 영국", "GB"],
    ["시드니, 호주", "AU"],
    ["이스탄불, 터키", "TR"],
    ["홍콩", "HK"],
    ["벨파스트, 북아일랜드, 영국", "GB"],
    ["자카르타, 인도네시아", "ID"],
    ["원격 (대한민국)", "KR"],
    // Towns with the name of a country in theirs. 가남 begins with the signs of 가나, Ghana.
    ["경기도 여주시 가남읍, 한국", "KR"],
    ["경기도 부천시 중동, 한국", "KR"],
    ["요코하마, 가나가와, 일본", "JP"],
    ["가나자와, 일본", "JP"],
    ["뉴어크, 뉴저지, 미국", "US"],
    ["앨버커키, 뉴멕시코, 미국", "US"],
    ["롱아일랜드, 미국", "US"],
    ["프로비던스, 로드아일랜드, 미국", "US"],
    ["애틀랜타, 조지아, 미국", "US"],
  ])("finds the country in the Korean place %j", (place, code) => expect(countryIn(place)).toBe(code));

  it.each([
    ...["Remote (EU, UK)", "Remote - Europe, UK", "Europe, UK", "EMEA, UK", "Remote (DACH, UK)", "North America, Europe, UK"],
    ...["Remote - EU, US", "Remote (EMEA, US)", "Remote (LATAM, US)", "Global, US", "Worldwide, USA", "Remote - Eastern Europe, Portugal"],
    ...["EU/UK", "Europe and the UK", "APAC - Singapore", "EMEA - Germany", "Nordics, Sweden", "Remote in Europe, France", "UK (Europe)"],
    ...["European Union, Ireland", "Americas, Canada", "Latin America, Mexico", "Asia Pacific, Japan", "Middle East, Israel", "Africa, Kenya"],
  ])("gives no country beside the region in %j", (place) => expect(countryIn(place)).toBeUndefined());

  it.each([
    // Short names and codes.
    ...["GB, US", "Remote (DE, FR, UK)", "DE, UK", "DE, U.K.", "CAN, USA", "KSA, UAE", "ROK, Japan", "PRC, Taiwan", "DRC, Rwanda", "CA, US"],
    ...["Macedonia, Greece", "Paris, France / DE, UK"],
    // What a country calls itself, also in its second language.
    ...["España, Portugal", "Belgique, France", "Brasil, Argentina", "Deutschland, Austria", "Italia, Malta", "Österreich, Germany"],
    ...["Schweiz, Austria", "Suisse, France", "Polska, Germany", "Sverige, Finland", "Éire, UK", "日本, Taiwan", "香港, China"],
    ...["Россия, Belarus", "Ελλάδα, Cyprus", "États-Unis, Canada", "Estados Unidos, México"],
  ])("counts the first name in %j against the second one", (place) => expect(countryIn(place)).toBeUndefined());

  it("lets each further name of the list count against another country", () => {
    const short = ["CAN", "DPRK", "DRC", "GB", "HK", "KSA", "PRC", "ROK", "Macedonia"];
    const own = ["Belgien", "Belgique", "Suisse", "Svizzera", "Algérie", "Éire", "Maroc", "Srbija", "Tunisie", "États-Unis", "Estados Unidos"];
    const others = ["中國", "香港", "澳門", "澳门", "台湾", "조지아", "콩고", "버진아일랜드", "마케도니아"];
    const regions = [
      ...["EU", "EEA", "European Union", "Europe", "EMEA", "DACH", "Nordics", "Scandinavia", "Benelux", "Baltics", "Africa", "Middle East"],
      ...["MENA", "Asia", "APAC", "JAPAC", "ASEAN", "ANZ", "Oceania", "Americas", "North America", "Latin America", "South America"],
      ...["Central America", "LATAM", "AMER", "Caribbean", "Worldwide", "Global"],
      ...["유럽", "아프리카", "아시아", "아태", "동남아", "라틴아메리카", "북미", "중남미", "글로벌", "전세계", "전 세계"],
    ];
    const all = [...short, ...own, ...others, ...regions];
    expect(all.filter((name) => countryIn(name) || countryIn(`${name}, Japan`))).toEqual([]);
    expect(all.filter((name) => leverCountry("JP", `Remote - ${name}`))).toEqual([]);
    expect(regions.filter((name) => leverCountry("JP", `Tokyo (${name} team)`))).toEqual([]);
  });

  it("takes no own name of a country for an answer", () => {
    for (const name of ["Deutschland", "España", "日本", "GB", "CAN", "Macedonia"]) expect([name, countryIn(name)]).toEqual([name, undefined]);
  });

  it.each([
    // Beside a town, or where only one part is the code of a country, two letters may be a state.
    ["Dover, DE, US", "US"],
    ["San Francisco, CA, US", "US"],
    ["TX, US", "US"],
    ["Remote, CA, USA", "US"],
    // Towns and streets with one of these words.
    ["Cần Thơ, Vietnam", "VN"],
    ["Long Island, New York, USA", "US"],
    ["Bonifacio Global City, Taguig, Philippines", "PH"],
    ["Avenue of the Americas, New York, USA", "US"],
    ["Saint-Maurice, France", "FR"],
    ["Saint-Martin-d'Hères, France", "FR"],
    ["Níjar, Spain", "ES"],
    ["Cape Town, South Africa", "ZA"],
    ["Kralendijk, Caribbean Netherlands", "BQ"],
    ["Mérida, México", "MX"],
  ])("still finds the country beside the words of %j", (place, code) => expect(countryIn(place)).toBe(code));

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

    it("reads Intl's own name of each, also when it holds one of our signs, but not Georgia", () => {
      expect(taken.filter((code) => countryIn(names.of(code)) !== code)).toEqual(["GE"]);
      expect(taken.filter((code) => countryIn(`The ${names.of(code)!.replace(" & ", " and ")}`) !== code)).toEqual(["GE"]);
    });

    it("takes each code in an Ashby address, in capitals or not", () => {
      const at = (addressCountry: string) => readPost("ashby", { title: "A", address: { addressCountry } }, "b")!.country;
      expect(taken.filter((code) => at(code) !== code || at(code.toLowerCase()) !== code)).toEqual([]);
    });

    it("lets each of them count against another country", () => {
      const beside = (code: string) => (code === "CA" ? "Japan" : "Canada");
      expect(taken.filter((code) => countryIn(`${names.of(code)}, ${beside(code)}`))).toEqual([]);
      expect(taken.filter((code) => countryIn(`Remote in ${names.of(code)}, ${beside(code)}`))).toEqual([]);
    });

    it("reads each Korean name, but not that of Georgia, and lets each count against another country", () => {
      const korean = new Intl.DisplayNames("ko", { type: "region" });
      expect(taken.filter((code) => countryIn(korean.of(code)) !== code)).toEqual(["GE"]);
      const beside = (code: string) => (code === "KR" ? "일본" : "한국");
      expect(taken.filter((code) => countryIn(`${korean.of(code)}, ${beside(code)}`))).toEqual([]);
    });

    it("lets what a country calls itself count against another one", () => {
      const own = (code: string) => {
        const language = new Intl.Locale(`und-${code}`).maximize().baseName;
        return new Intl.DisplayNames([language, "en"], { type: "region" }).of(code)!;
      };
      const beside = (code: string) => (code === "CA" ? "Japan" : "Canada");
      // Iceland's is the word "island", and the three others are towns.
      expect(taken.filter((code) => countryIn(`${own(code)}, ${beside(code)}`))).toEqual(["IS", "MF", "MU", "NE"]);
    });

    it("lets the names of ISO count that Intl writes in another way, and older or shorter ones", () => {
      const more = [
        ...["Bonaire", "Bosnia", "Burma", "Cabo Verde", "Congo", "C\u00f4te d'Ivoire", "East Timor", "French Southern Territories"],
        ...["Holy See", "Ivory Coast", "Kosovo", "Lao People's Democratic Republic", "Macao", "Myanmar", "Palestine", "Pitcairn"],
        ...["Russian Federation", "Saint Vincent and the Grenadines", "Slovak Republic", "Swaziland", "Syrian Arab Republic"],
        ...["Virgin Islands", "St. Vincent"],
      ];
      expect(more.filter((name) => countryIn(`${name}, Canada`))).toEqual([]);
    });
  });

  it("knows every name of the list, and none that is only a word of the program", () => {
    const names = {
      US: ["USA", "US", "U.S.", "United States of America", "United States"],
      GB: ["UK", "U.K.", "Great Britain", "Britain", "England", "Scotland", "Wales", "Northern Ireland", "United Kingdom"],
      KR: ["Korea", "Republic of Korea", "South Korea", "\ub300\ud55c\ubbfc\uad6d", "\ud55c\uad6d", "남한"],
      CZ: ["Czech Republic", "Czechia"],
      TR: ["Turkey"],
      AE: ["UAE", "United Arab Emirates"],
      HK: ["Hong Kong", "Hongkong"],
      MO: ["Macau", "Macao"],
      VN: ["Vietnam", "Viet Nam"],
      NL: ["Holland", "Netherlands"],
      MM: ["Myanmar", "Burma"],
      CV: ["Cabo Verde"],
      CI: ["Ivory Coast"],
      TL: ["East Timor"],
      RU: ["Russian Federation"],
      BA: ["Bosnia"],
      AU: ["호주"],
      PS: ["팔레스타인"],
      SA: ["사우디"],
      TW: ["타이완"],
      ZA: ["남아공"],
    };
    const korean = {
      GB: ["잉글랜드", "스코틀랜드", "웨일스", "북아일랜드"],
      HK: ["홍콩"],
      MO: ["마카오"],
      TR: ["터키"],
    };
    for (const [code, all] of Object.entries(korean)) expect(all.filter((name) => countryIn(name) !== code)).toEqual([]);
    for (const [code, all] of Object.entries(names)) for (const name of all) expect([name, countryIn(name)]).toEqual([name, code]);
    for (const word of ["constructor", "__proto__", "ZZ", "European Union"]) expect(countryIn(word)).toBeUndefined();
    // Two countries share the name, or it is a part of a country or a code.
    for (const name of ["Congo", "Virgin Islands", "Georgia", "HK", "Kosovo", "Bonaire", "St. Vincent"]) {
      expect([name, countryIn(name)]).toEqual([name, undefined]);
    }
  });

  describe("on another Node", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    it("takes English names for a language that is not there, and not those of the Mac's own language", async () => {
      const Real = Intl.DisplayNames;
      vi.spyOn(Intl, "DisplayNames").mockImplementation(
        (locales, options) => new Real([locales].flat().includes("en") ? "en" : "es", options),
      );
      vi.resetModules();
      const small = await import("../../helper/read.mjs");
      expect(small.countryIn("Granada, Spain")).toBe("ES"); // Granada is Grenada in Spanish.
      expect(small.countryIn("Deutschland, Austria")).toBe("AT"); // It does not know the other languages.
    });

    it("does not take a code for a name when it stands for one that is missing", async () => {
      const Real = Intl.DisplayNames;
      vi.spyOn(Intl, "DisplayNames").mockImplementation((locales, options) => {
        const real = new Real(locales, options);
        const of = (code: string) => (code !== "CA" ? real.of(code) : options.fallback === "none" ? undefined : code);
        return { of, resolvedOptions: () => real.resolvedOptions() };
      });
      vi.resetModules();
      const old = await import("../../helper/read.mjs");
      expect(old.countryIn("Toronto, CA")).toBeUndefined();
      expect(old.countryIn("Seoul, South Korea")).toBe("KR");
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

  const inPlaces = [" ", ",", ";", " - ", " or ", " and ", " & ", "/", " / ", "UK,", "UK;", "UK ", "u.", "south ", "\u0344", "(", "a "];
  it.each([...inPlaces, "de,", "eu,", "가나", "남", "日"])(
    "is quick with a title and a place of 300,000 characters of %j",
    (piece) => {
      const text = `${piece.repeat(300_000 / piece.length)}x`;
      const started = performance.now();
      readPost("greenhouse", { title: text, company_name: text, location: { name: text }, application_deadline: text }, "b");
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  it("is quick with a place of a million characters", () => {
    const name = " / Paris, France".repeat(1_000_000 / 16);
    const started = performance.now();
    expect(readPost("greenhouse", { title: "A", location: { name } }, "b")).toHaveProperty("country", "FR");
    expect(readPost("lever", { text: "A", country: "FR", categories: { location: name } }, "b")).toHaveProperty("country", "FR");
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("is quick with many places beside a long field", () => {
    const long = "x".repeat(1_000_000);
    const allLocations = Array.from({ length: 20_000 }, (_, i) => `Town ${i}, Canada`);
    const started = performance.now();
    const post = readPost("lever", { text: "A", country: long, categories: { location: long, allLocations } }, "b");
    expect(post).toHaveProperty("country", "CA");
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("lets no hidden sentence through, sent as it is or as a number", () => {
    const fields = { title: `A${hide("one")}`, location: `Seoul${hide("two")}`, descriptionPlain: `b${hide("three")}\u200b` };
    expect(readPost("ashby", fields, "b")).toMatchObject({ title: "A", place: "Seoul", text: "b" });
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
      { title: `${"x".repeat(297)}👩`, board: "b", text: `${"x".repeat(49_997)}👩`, textCut: true },
      { title: `${"x".repeat(299)}❤`, board: "b", text: `e${marks}` },
    ]);
    expect(htmlToText(`e${`${marks}<b></b>`.repeat(3)}`)).toBe(`e${marks}`);
  });

  it("takes a run of millions of marks in every field", () => {
    // visibleText alone gives up on so many.
    const x = `e${"\u0301".repeat(4_500_000)} f`;
    const short = `e${"\u0301".repeat(30)} f`;
    const post = readPost("greenhouse", { title: x, company_name: x, location: { name: x }, content: x }, "b");
    expect(post).toEqual({ title: short, company: short, board: "b", place: short, text: short });
    expect(readPost("ashby", { title: "A", descriptionPlain: x }, "b")).toEqual({ title: "A", board: "b", text: short });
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

  it("puts one space for signs that only some programs show", () => {
    const x = "x\u0000\u0007\u001b\u007f\u009f\u3164\ue000y";
    const post = readPost("greenhouse", { title: x, company_name: x, location: { name: x }, content: x }, "b");
    expect(post).toEqual({ title: "x y", company: "x y", board: "b", place: "x y", text: "x y" });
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
