import { describe, expect, test } from "bun:test";

import {
  breadcrumbList,
  canonicalPath,
  issueDescription,
  issueTalents,
  joinNames,
  serializeJsonLd,
  talentDescription,
} from "./seo";

describe("serializeJsonLd", () => {
  test("cannot close the script element", () => {
    const json = serializeJsonLd({
      name: "</script><script>alert(1)</script>",
    });
    expect(json).not.toContain("<");
    expect(json).not.toContain(">");
    expect(JSON.parse(json)).toEqual({
      name: "</script><script>alert(1)</script>",
    });
  });

  test("escapes ampersands and line separators", () => {
    const value = "A & B C ";
    const json = serializeJsonLd({ value });
    expect(json).not.toContain("&");
    expect(json).not.toContain(" ");
    expect(JSON.parse(json)).toEqual({ value });
  });
});

describe("canonicalPath", () => {
  test("drops the trailing slash", () => {
    expect(canonicalPath("/issues/abc/")).toBe("/issues/abc");
    expect(canonicalPath("/issues/abc")).toBe("/issues/abc");
    expect(canonicalPath("/")).toBe("/");
    expect(canonicalPath("")).toBe("/");
  });
});

describe("joinNames", () => {
  test("joins with commas and « et »", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A et B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B et C");
  });
});

describe("issueTalents", () => {
  const pekora = { slug: "pekora", name: "Usada Pekora" };
  const marine = { slug: "marine", name: "Houshou Marine" };
  const suisei = { slug: "suisei", name: "Hoshimachi Suisei" };

  test("orders by number of pages, then by first mention", () => {
    const talents = issueTalents({
      10: [suisei],
      2: [marine, pekora],
      3: [pekora],
    });
    expect(talents.map((talent) => talent.slug)).toEqual([
      "pekora",
      "marine",
      "suisei",
    ]);
  });

  test("handles an issue without talents", () => {
    expect(issueTalents({})).toEqual([]);
  });
});

describe("issueDescription", () => {
  const date = new Date("2022-10-27T11:51:46Z");

  test("lists up to four talents", () => {
    expect(
      issueDescription({ date, pageCount: 13, talentNames: ["A", "B"] }),
    ).toBe(
      "Numéro d'HoloNews traduit en français, publié le 27 octobre 2022 : 13 pages à lire en ligne, avec A et B.",
    );
    expect(
      issueDescription({
        date,
        pageCount: 13,
        talentNames: ["A", "B", "C", "D", "E", "F"],
      }),
    ).toEndWith("avec A, B, C, D et 2 autres.");
  });

  test("without talents", () => {
    expect(issueDescription({ date, pageCount: 1, talentNames: [] })).toBe(
      "Numéro d'HoloNews traduit en français, publié le 27 octobre 2022 : 1 page à lire en ligne.",
    );
  });
});

describe("talentDescription", () => {
  test("gives the numbers of pages and issues", () => {
    expect(
      talentDescription({
        name: "Usada Pekora",
        branch: "hololive",
        unit: "3e génération",
        pageCount: 12,
        issueCount: 1,
      }),
    ).toBe(
      "Les pages des numéros d'HoloNews traduits en français qui mentionnent Usada Pekora (hololive, 3e génération) : 12 pages dans 1 numéro.",
    );
  });
});

describe("breadcrumbList", () => {
  test("builds absolute URLs", () => {
    const list = breadcrumbList(new URL("https://example.com"), [
      ["Accueil", "/"],
      ["Talents", "/talents"],
    ]);
    expect(list.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "Accueil",
        item: "https://example.com/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Talents",
        item: "https://example.com/talents",
      },
    ]);
  });
});
