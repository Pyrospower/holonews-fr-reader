import { describe, expect, test } from "bun:test";

import {
  combineByOrigin,
  combineTranscriptions,
  DOUBLE_PAGE_MIN_WIDTH,
  effectiveLayout,
  layoutPageForKey,
  MISSING_TRANSCRIPTION_TEXT,
  mostVisiblePage,
  pagesLabel,
  pagesToPreloadInLayout,
  parsePageLayout,
  scrollCompensation,
  shownPages,
  spreadOf,
  spreads,
  spreadStart,
  stepPage,
  visiblePages,
} from "./pageLayout";
import type { PageTranscription } from "./transcriptions";

describe("parsePageLayout", () => {
  test("keeps a known layout and falls back to single", () => {
    expect(parsePageLayout("double")).toBe("double");
    expect(parsePageLayout("scroll")).toBe("scroll");
    expect(parsePageLayout("single")).toBe("single");
    expect(parsePageLayout(null)).toBe("single");
    expect(parsePageLayout("Double")).toBe("single");
  });
});

describe("effectiveLayout", () => {
  test("double page falls back to single page on narrow screens", () => {
    expect(effectiveLayout("double", DOUBLE_PAGE_MIN_WIDTH)).toBe("double");
    expect(effectiveLayout("double", 1440)).toBe("double");
    expect(effectiveLayout("double", DOUBLE_PAGE_MIN_WIDTH - 1)).toBe("single");
    expect(effectiveLayout("double", 390)).toBe("single");
  });

  test("other layouts work at any width", () => {
    expect(effectiveLayout("scroll", 390)).toBe("scroll");
    expect(effectiveLayout("single", 1440)).toBe("single");
  });
});

describe("spreads", () => {
  test("the cover stands alone, then pages pair up", () => {
    expect(spreadStart(1)).toBe(1);
    expect(spreadStart(2)).toBe(2);
    expect(spreadStart(3)).toBe(2);
    expect(spreadStart(4)).toBe(4);
    expect(spreadStart(5)).toBe(4);
    expect(spreadOf(1, 20)).toEqual([1]);
    expect(spreadOf(5, 20)).toEqual([4, 5]);
    expect(spreadOf(4, 20)).toEqual([4, 5]);
  });

  test("an even page count ends on a page alone", () => {
    expect(spreads(6)).toEqual([[1], [2, 3], [4, 5], [6]]);
    expect(spreadOf(6, 6)).toEqual([6]);
  });

  test("an odd page count ends on a pair", () => {
    expect(spreads(7)).toEqual([[1], [2, 3], [4, 5], [6, 7]]);
    expect(spreadOf(7, 7)).toEqual([6, 7]);
  });

  test("tiny issues", () => {
    expect(spreads(1)).toEqual([[1]]);
    expect(spreads(2)).toEqual([[1], [2]]);
    expect(spreads(0)).toEqual([]);
  });

  test("shown pages depend on the layout", () => {
    expect(shownPages(5, 20, "double")).toEqual([4, 5]);
    expect(shownPages(5, 20, "single")).toEqual([5]);
    expect(shownPages(5, 20, "scroll")).toEqual([5]);
  });
});

describe("stepPage", () => {
  test("one page at a time outside double page", () => {
    expect(stepPage(5, 1, 20, "single")).toBe(6);
    expect(stepPage(5, -1, 20, "scroll")).toBe(4);
    expect(stepPage(1, -1, 20, "single")).toBeNull();
    expect(stepPage(20, 1, 20, "scroll")).toBeNull();
  });

  test("by spread in double page, to the first page of the spread", () => {
    expect(stepPage(1, 1, 20, "double")).toBe(2);
    expect(stepPage(2, 1, 20, "double")).toBe(4);
    expect(stepPage(3, 1, 20, "double")).toBe(4);
    expect(stepPage(5, -1, 20, "double")).toBe(2);
    expect(stepPage(3, -1, 20, "double")).toBe(1);
    expect(stepPage(1, -1, 20, "double")).toBeNull();
    expect(stepPage(18, 1, 20, "double")).toBe(20);
    expect(stepPage(20, 1, 20, "double")).toBeNull();
    expect(stepPage(20, -1, 20, "double")).toBe(18);
    expect(stepPage(7, 1, 7, "double")).toBeNull();
  });
});

describe("layoutPageForKey", () => {
  test("arrows, Home and End follow the layout", () => {
    expect(layoutPageForKey("ArrowRight", 2, 20, "double")).toBe(4);
    expect(layoutPageForKey("ArrowLeft", 4, 20, "double")).toBe(2);
    expect(layoutPageForKey("ArrowRight", 2, 20, "single")).toBe(3);
    expect(layoutPageForKey("Home", 9, 20, "double")).toBe(1);
    expect(layoutPageForKey("End", 1, 20, "double")).toBe(20);
    expect(layoutPageForKey("End", 1, 21, "double")).toBe(20);
    expect(layoutPageForKey("End", 1, 21, "scroll")).toBe(21);
  });

  test("stays at the ends and ignores other keys", () => {
    expect(layoutPageForKey("ArrowLeft", 1, 20, "double")).toBe(1);
    expect(layoutPageForKey("ArrowRight", 20, 20, "scroll")).toBe(20);
    expect(layoutPageForKey("ArrowUp", 3, 20, "scroll")).toBeNull();
    expect(layoutPageForKey("a", 3, 20, "single")).toBeNull();
  });
});

describe("pagesLabel", () => {
  test("one page or a spread", () => {
    expect(pagesLabel([3], 20)).toBe("Page 3 sur 20");
    expect(pagesLabel([4, 5], 20)).toBe("Pages 4–5 sur 20");
  });
});

describe("pagesToPreloadInLayout", () => {
  test("neighbouring pages in single page", () => {
    expect(pagesToPreloadInLayout(5, 20, "single")).toEqual([6, 4]);
    expect(pagesToPreloadInLayout(1, 20, "single")).toEqual([2]);
  });

  test("neighbouring spreads in double page, next one first", () => {
    expect(pagesToPreloadInLayout(4, 20, "double")).toEqual([6, 7, 2, 3]);
    expect(pagesToPreloadInLayout(1, 20, "double")).toEqual([2, 3]);
    expect(pagesToPreloadInLayout(20, 20, "double")).toEqual([18, 19]);
  });

  test("nothing in the continuous scroll", () => {
    expect(pagesToPreloadInLayout(4, 20, "scroll")).toEqual([]);
  });
});

describe("mostVisiblePage", () => {
  const extents = [
    { page: 1, top: -900, bottom: -10 },
    { page: 2, top: -10, bottom: 300 },
    { page: 3, top: 300, bottom: 1200 },
  ];

  test("the page taking the most room in the visible area", () => {
    // Visible area from 80 (under the header) to 800
    expect(mostVisiblePage(extents, 80, 800)).toBe(3);
    expect(mostVisiblePage(extents, 0, 500)).toBe(2);
  });

  test("the earliest page on a tie", () => {
    expect(mostVisiblePage(extents, 100, 500)).toBe(2);
  });

  test("null when nothing is visible", () => {
    expect(mostVisiblePage(extents, 2000, 2500)).toBeNull();
    expect(mostVisiblePage([], 0, 500)).toBeNull();
  });

  test("visible pages", () => {
    expect(visiblePages(extents, 80, 800)).toEqual([2, 3]);
    expect(visiblePages(extents, -100, 800)).toEqual([1, 2, 3]);
  });
});

describe("scrollCompensation", () => {
  test("sums the changes of the pages above the anchor", () => {
    expect(
      scrollCompensation(
        [
          { page: 1, delta: 40 },
          { page: 3, delta: -12 },
          { page: 5, delta: 100 },
          { page: 6, delta: 7 },
        ],
        5,
      ),
    ).toBe(28);
    expect(scrollCompensation([{ page: 2, delta: 50 }], 1)).toBe(0);
    expect(scrollCompensation([], 3)).toBe(0);
  });
});

describe("combineTranscriptions", () => {
  const page = (
    texts: string[],
    status: PageTranscription["status"] = "corrected",
    lang = "fr",
  ): PageTranscription => ({
    status,
    lang,
    blocks: texts.map((text) => ({ type: "paragraph", text })),
  });

  test("a single page is returned as is", () => {
    const transcription = page(["a", "b"]);
    const combined = combineTranscriptions([{ page: 3, transcription }]);
    expect(combined.transcription).toBe(transcription);
    expect(combined.origins).toEqual([
      { page: 3, block: 0 },
      { page: 3, block: 1 },
    ]);
    expect(
      combineTranscriptions([{ page: 3, transcription: undefined }]),
    ).toEqual({ transcription: undefined, origins: [] });
  });

  test("two pages one after the other, each with a heading", () => {
    const combined = combineTranscriptions([
      { page: 4, transcription: page(["a"], "corrected", "en") },
      { page: 5, transcription: page(["b", "c"], "auto") },
    ]);
    expect(combined.transcription?.blocks.map((block) => block.text)).toEqual([
      "Page 4",
      "a",
      "Page 5",
      "b",
      "c",
    ]);
    expect(combined.transcription?.blocks[0]?.type).toBe("heading");
    expect(combined.transcription?.status).toBe("auto");
    expect(combined.transcription?.lang).toBe("en");
    expect(combined.origins).toEqual([
      null,
      { page: 4, block: 0 },
      null,
      { page: 5, block: 0 },
      { page: 5, block: 1 },
    ]);
  });

  test("a page without a transcription says so", () => {
    const combined = combineTranscriptions([
      { page: 4, transcription: page([], "unavailable") },
      { page: 5, transcription: page(["b"]) },
    ]);
    expect(combined.transcription?.blocks.map((block) => block.text)).toEqual([
      "Page 4",
      MISSING_TRANSCRIPTION_TEXT,
      "Page 5",
      "b",
    ]);
    expect(combined.transcription?.status).toBe("corrected");
    expect(combined.origins).toEqual([null, null, null, { page: 5, block: 0 }]);
  });

  test("nothing readable on either page", () => {
    expect(
      combineTranscriptions([
        { page: 4, transcription: undefined },
        { page: 5, transcription: undefined },
      ]).transcription,
    ).toBeUndefined();
    expect(
      combineTranscriptions([
        { page: 4, transcription: undefined },
        { page: 5, transcription: page(["x"], "unavailable") },
      ]).transcription,
    ).toEqual({ status: "unavailable", blocks: [], lang: "fr" });
  });

  test("per-block values follow the combined blocks", () => {
    const origins = [null, { page: 4, block: 0 }, null, { page: 5, block: 1 }];
    const values: Record<number, string[]> = { 4: ["x"], 5: ["y", "z"] };
    expect(
      combineByOrigin(origins, (page, block) => values[page]?.[block], "-"),
    ).toEqual(["-", "x", "-", "z"]);
  });
});
