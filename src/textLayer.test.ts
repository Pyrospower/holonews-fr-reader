import { describe, expect, test } from "bun:test";

import {
  DEFAULT_TEXT_LAYER,
  fitText,
  parseTextLayer,
  selectedText,
  TEXT_FIT,
  wrappedLines,
} from "./textLayer";

describe("wrappedLines", () => {
  test("counts one line for text that fits", () => {
    expect(wrappedLines("Bonjour", 100, 10)).toBe(1);
    expect(wrappedLines("", 100, 10)).toBe(1);
  });

  test("wraps at spaces", () => {
    // 10 characters per line
    expect(wrappedLines("aaaa bbbb cccc", 100, 10)).toBe(2);
    expect(wrappedLines("aaaa bbbbb", 100, 10)).toBe(1);
    expect(wrappedLines("aaaa bbbbbb", 100, 10)).toBe(2);
  });

  test("starts a new line at each line break", () => {
    expect(wrappedLines("a\nb\nc", 100, 10)).toBe(3);
    expect(wrappedLines("a\n\nc", 100, 10)).toBe(3);
    expect(wrappedLines("aaaa bbbb cccc\nd", 100, 10)).toBe(3);
  });

  test("breaks a word longer than a line", () => {
    expect(wrappedLines("a".repeat(25), 100, 10)).toBe(3);
    expect(wrappedLines(`bb ${"a".repeat(25)} cc`, 100, 10)).toBe(4);
  });

  test("puts at least one character on a line", () => {
    expect(wrappedLines("abc", 5, 10)).toBe(3);
  });
});

describe("fitText", () => {
  const options = { charWidth: 0.5, lineHeight: 1 };

  test("fills the height of a one-line box", () => {
    // A 100 × 20 box holds "Titre" at 20 px (5 × 10 px wide)
    expect(fitText("Titre", 100, 20, options)).toEqual({
      fontSize: 20,
      lineHeight: 20,
      lines: 1,
    });
  });

  test("shrinks a line that is too long for the height", () => {
    // 20 characters at 20 px would be 200 px wide. On two lines, the font
    // could not exceed 10 px either: one line of 10 px, spread over the box.
    const fit = fitText("a".repeat(9) + " " + "b".repeat(10), 100, 20, options);
    expect(fit?.lines).toBe(1);
    expect(fit?.fontSize).toBeCloseTo(10, 5);
    expect(fit?.lineHeight).toBe(20);
  });

  test("wraps a long text over several lines", () => {
    // 8 words of 4 letters in a 100 × 40 box. On 2 lines of 19 characters,
    // the font could not exceed 10.5 px; on 3 lines of 14 characters, it
    // reaches 40 / 3 px (15 characters per line).
    const fit = fitText(Array(8).fill("aaaa").join(" "), 100, 40, options);
    expect(fit?.lines).toBe(3);
    expect(fit?.lineHeight).toBeCloseTo(40 / 3);
    expect(fit?.fontSize).toBeCloseTo(40 / 3, 5);
  });

  test("gives one line per line break at least", () => {
    const fit = fitText("Nom\nÂge\nVille", 100, 30, options);
    expect(fit?.lines).toBe(3);
    expect(fit?.lineHeight).toBe(10);
    expect(fit?.fontSize).toBeCloseTo(10, 5);
  });

  test("fits a paragraph so that it neither overflows nor leaves the box", () => {
    const text =
      "COVER Corp. a mis à jour ses directives sur les œuvres dérivées concernant le détournement des streams de talents et d'autres contenus.";
    const fit = fitText(text, 600, 60);
    expect(fit).not.toBeNull();
    if (!fit) return;
    // The lines fill the height exactly
    expect(fit.lines * fit.lineHeight).toBeCloseTo(60);
    // The font is not taller than its line
    expect(fit.fontSize * TEXT_FIT.lineHeight).toBeLessThanOrEqual(
      fit.lineHeight + 1e-9,
    );
    // The estimated text fits in the width
    expect(
      wrappedLines(text, 600, fit.fontSize * TEXT_FIT.charWidth),
    ).toBeLessThanOrEqual(fit.lines);
    // A slightly larger font would not fit
    const larger = fit.fontSize * 1.01;
    expect(
      wrappedLines(text, 600, larger * TEXT_FIT.charWidth) *
        larger *
        TEXT_FIT.lineHeight,
    ).toBeGreaterThan(60);
  });

  test("grows the font with the box", () => {
    const small = fitText("Un texte de quelques mots", 200, 20);
    const large = fitText("Un texte de quelques mots", 400, 40);
    expect(large?.fontSize).toBeCloseTo((small?.fontSize ?? 0) * 2);
  });

  test("returns null for an empty box or text", () => {
    expect(fitText("Texte", 0, 10)).toBeNull();
    expect(fitText("Texte", 10, 0)).toBeNull();
    expect(fitText("Texte", Number.NaN, 10)).toBeNull();
    expect(fitText("  \n ", 10, 10)).toBeNull();
  });
});

describe("selectedText", () => {
  const texts = ["Titre", "Premier paragraphe.", "Ligne 1\nLigne 2"];

  test("gives the selected part of a single block", () => {
    expect(
      selectedText(texts, { block: 1, offset: 8 }, { block: 1, offset: 18 }),
    ).toBe("paragraphe");
  });

  test("separates the blocks with blank lines, in reading order", () => {
    expect(
      selectedText(texts, { block: 0, offset: 0 }, { block: 2, offset: 15 }),
    ).toBe("Titre\n\nPremier paragraphe.\n\nLigne 1\nLigne 2");
  });

  test("accepts the points in either order", () => {
    expect(
      selectedText(texts, { block: 2, offset: 7 }, { block: 1, offset: 8 }),
    ).toBe("paragraphe.\n\nLigne 1");
  });

  test("leaves out blocks with nothing selected", () => {
    expect(
      selectedText(texts, { block: 0, offset: 5 }, { block: 2, offset: 0 }),
    ).toBe("Premier paragraphe.");
  });

  test("ignores points outside the blocks", () => {
    expect(
      selectedText(texts, { block: 1, offset: 8 }, { block: 7, offset: 3 }),
    ).toBe("paragraphe.\n\nLigne 1\nLigne 2");
    expect(
      selectedText(texts, { block: 0, offset: -2 }, { block: 0, offset: 99 }),
    ).toBe("Titre");
  });
});

describe("parseTextLayer", () => {
  test("reads the stored preference", () => {
    expect(parseTextLayer("on")).toBe(true);
    expect(parseTextLayer("off")).toBe(false);
  });

  test("falls back to the default", () => {
    expect(parseTextLayer(null)).toBe(DEFAULT_TEXT_LAYER);
    expect(parseTextLayer("yes")).toBe(DEFAULT_TEXT_LAYER);
  });
});
