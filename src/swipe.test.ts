import { describe, expect, test } from "bun:test";

import { startsOnScreenEdge, SWIPE, swipeDirection } from "./swipe";

describe("swipeDirection", () => {
  test("a quick horizontal gesture changes page", () => {
    expect(swipeDirection({ dx: -120, dy: 10, duration: 200 })).toBe("next");
    expect(swipeDirection({ dx: 120, dy: -10, duration: 200 })).toBe(
      "previous",
    );
  });

  test("short, vertical, diagonal or slow gestures do not", () => {
    expect(
      swipeDirection({ dx: SWIPE.minDistance - 1, dy: 0, duration: 100 }),
    ).toBeNull();
    expect(swipeDirection({ dx: 20, dy: 300, duration: 200 })).toBeNull();
    expect(swipeDirection({ dx: 100, dy: 80, duration: 200 })).toBeNull();
    expect(
      swipeDirection({ dx: -200, dy: 0, duration: SWIPE.maxDuration + 1 }),
    ).toBeNull();
  });
});

describe("startsOnScreenEdge", () => {
  test("detects the system gesture areas", () => {
    expect(startsOnScreenEdge(5, 390)).toBe(true);
    expect(startsOnScreenEdge(385, 390)).toBe(true);
    expect(startsOnScreenEdge(195, 390)).toBe(false);
  });
});
