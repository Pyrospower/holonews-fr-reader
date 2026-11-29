import { describe, expect, test } from "bun:test";

import {
  DEFAULT_TEXT_SIZE,
  MAX_PROGRESS_ENTRIES,
  pageForKey,
  pageShareUrl,
  parsePageParam,
  parseProgress,
  parseReadingMode,
  parseTextSize,
  progressLabel,
  readPreference,
  recordProgress,
  resumablePage,
  TEXT_SIZES,
  writePreference,
  type ReadingProgress,
} from "./reader";

describe("parsePageParam", () => {
  test("accepts a page of the issue", () => {
    expect(parsePageParam("1", 20)).toBe(1);
    expect(parsePageParam("7", 20)).toBe(7);
    expect(parsePageParam("20", 20)).toBe(20);
    expect(parsePageParam("07", 20)).toBe(7);
  });

  test("rejects missing, malformed and out-of-range values", () => {
    for (const value of [
      null,
      "",
      "abc",
      "0",
      "21",
      "999",
      "-1",
      "2.5",
      "1e1",
      " 3",
    ]) {
      expect(parsePageParam(value, 20)).toBeNull();
    }
  });
});

describe("parseReadingMode", () => {
  test("keeps a known mode and falls back to original", () => {
    expect(parseReadingMode("mixed")).toBe("mixed");
    expect(parseReadingMode("text")).toBe("text");
    expect(parseReadingMode(null)).toBe("original");
    expect(parseReadingMode("Texte")).toBe("original");
  });
});

describe("parseTextSize", () => {
  test("keeps a valid index and falls back to the default", () => {
    expect(parseTextSize("0")).toBe(0);
    expect(parseTextSize(String(TEXT_SIZES.length - 1))).toBe(
      TEXT_SIZES.length - 1,
    );
    expect(parseTextSize(String(TEXT_SIZES.length))).toBe(DEFAULT_TEXT_SIZE);
    expect(parseTextSize("-1")).toBe(DEFAULT_TEXT_SIZE);
    expect(parseTextSize(null)).toBe(DEFAULT_TEXT_SIZE);
  });
});

describe("preferences storage", () => {
  const throwing = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };

  test("reads and writes through the storage", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
    };
    writePreference("key", "text", storage);
    expect(readPreference("key", storage)).toBe("text");
  });

  test("survives a missing or throwing storage", () => {
    expect(readPreference("key", null)).toBeNull();
    expect(readPreference("key", throwing)).toBeNull();
    expect(() => writePreference("key", "text", throwing)).not.toThrow();
    expect(() => writePreference("key", "text", null)).not.toThrow();
  });
});

describe("parseProgress", () => {
  test("reads the stored progress", () => {
    expect(
      parseProgress('{"a":{"page":7,"at":10},"b":{"page":1,"at":20}}'),
    ).toEqual({ a: { page: 7, at: 10 }, b: { page: 1, at: 20 } });
  });

  test("drops malformed storage and entries", () => {
    for (const value of [null, "", "not json", "[]", "null", "3", '"a"']) {
      expect(parseProgress(value)).toEqual({});
    }
    expect(
      parseProgress(
        JSON.stringify({
          zero: { page: 0, at: 1 },
          float: { page: 2.5, at: 1 },
          text: { page: "3", at: 1 },
          none: null,
          number: 4,
          noDate: { page: 4 },
        }),
      ),
    ).toEqual({ noDate: { page: 4, at: 0 } });
  });
});

describe("recordProgress", () => {
  test("records the page without changing the input", () => {
    const progress: ReadingProgress = { a: { page: 3, at: 1 } };
    const next = recordProgress(progress, "b", 5, 2);
    expect(next).toEqual({ a: { page: 3, at: 1 }, b: { page: 5, at: 2 } });
    expect(progress).toEqual({ a: { page: 3, at: 1 } });
    expect(recordProgress(next, "a", 9, 3)["a"]).toEqual({ page: 9, at: 3 });
  });

  test("keeps only the most recently read issues", () => {
    let progress: ReadingProgress = {};
    for (let i = 0; i < MAX_PROGRESS_ENTRIES + 5; i++) {
      progress = recordProgress(progress, `issue-${i}`, 2, i);
    }
    expect(Object.keys(progress)).toHaveLength(MAX_PROGRESS_ENTRIES);
    expect(progress["issue-0"]).toBeUndefined();
    expect(progress[`issue-${MAX_PROGRESS_ENTRIES + 4}`]).toBeDefined();
  });
});

describe("resumablePage", () => {
  const progress: ReadingProgress = {
    started: { page: 7, at: 1 },
    first: { page: 1, at: 1 },
    shrunk: { page: 30, at: 1 },
  };

  test("offers a page past the first one", () => {
    expect(resumablePage(progress, "started", 20)).toBe(7);
  });

  test("offers nothing for unknown, first-page or out-of-range progress", () => {
    expect(resumablePage(progress, "unknown", 20)).toBeNull();
    expect(resumablePage(progress, "first", 20)).toBeNull();
    expect(resumablePage(progress, "shrunk", 20)).toBeNull();
  });
});

describe("progressLabel", () => {
  test("describes a started or finished issue", () => {
    expect(progressLabel(7, 20)).toBe("Page 7 sur 20");
    expect(progressLabel(20, 20)).toBe("Lu jusqu'à la dernière page");
  });

  test("says nothing for an issue not started", () => {
    expect(progressLabel(undefined, 20)).toBeNull();
    expect(progressLabel(1, 20)).toBeNull();
    expect(progressLabel(21, 20)).toBeNull();
  });
});

describe("pageShareUrl", () => {
  test("keeps the page and drops the search and the hash", () => {
    expect(
      pageShareUrl("https://example.com/issues/a?page=2&q=pekora#top", 5),
    ).toBe("https://example.com/issues/a?page=5");
  });

  test("adds the page when missing and keeps other parameters", () => {
    expect(pageShareUrl("https://example.com/issues/a?ref=x", 1)).toBe(
      "https://example.com/issues/a?ref=x&page=1",
    );
  });
});

describe("pageForKey", () => {
  test("maps the navigation keys", () => {
    expect(pageForKey("ArrowLeft", 5, 20)).toBe(4);
    expect(pageForKey("ArrowRight", 5, 20)).toBe(6);
    expect(pageForKey("Home", 5, 20)).toBe(1);
    expect(pageForKey("End", 5, 20)).toBe(20);
  });

  test("stays within the issue", () => {
    expect(pageForKey("ArrowLeft", 1, 20)).toBe(1);
    expect(pageForKey("ArrowRight", 20, 20)).toBe(20);
  });

  test("ignores other keys", () => {
    for (const key of ["a", "PageDown", " ", "Enter", "ArrowUp"]) {
      expect(pageForKey(key, 5, 20)).toBeNull();
    }
  });
});
