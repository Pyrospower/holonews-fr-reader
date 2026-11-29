import { describe, expect, test } from "bun:test";

import { issueIdFromPath, pickRandomIssue } from "./randomIssue";

describe("pickRandomIssue", () => {
  const ids = ["a", "b", "c"];

  test("picks according to the random number", () => {
    expect(pickRandomIssue(ids, null, () => 0)).toBe("a");
    expect(pickRandomIssue(ids, null, () => 0.5)).toBe("b");
    expect(pickRandomIssue(ids, null, () => 0.9999)).toBe("c");
  });

  test("never picks the excluded issue when there is another", () => {
    for (const value of [0, 0.3, 0.6, 0.9999]) {
      expect(pickRandomIssue(ids, "b", () => value)).not.toBe("b");
    }
    expect(pickRandomIssue(["a"], "a", () => 0.5)).toBe("a");
  });

  test("survives an empty list and a random number of 1", () => {
    expect(pickRandomIssue([], null)).toBeNull();
    expect(pickRandomIssue(ids, null, () => 1)).toBe("c");
  });
});

describe("issueIdFromPath", () => {
  test("reads the id of a reader path", () => {
    expect(issueIdFromPath("/issues/holonews_fr_2410_-_3010")).toBe(
      "holonews_fr_2410_-_3010",
    );
    expect(issueIdFromPath("/issues/a/")).toBe("a");
  });

  test("ignores other paths", () => {
    for (const path of [
      "/",
      "/issues",
      "/issues/",
      "/talents/a",
      "/issues/a/b",
    ]) {
      expect(issueIdFromPath(path)).toBeNull();
    }
  });
});
