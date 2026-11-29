import { describe, expect, test } from "bun:test";

import { canPreload, pagesToPreload } from "./preload";

describe("canPreload", () => {
  test("preloads on unknown and normal connections", () => {
    expect(canPreload(undefined)).toBe(true);
    expect(canPreload({})).toBe(true);
    expect(canPreload({ effectiveType: "4g", saveData: false })).toBe(true);
    expect(canPreload({ effectiveType: "3g" })).toBe(true);
  });

  test("not when saving data or on very slow connections", () => {
    expect(canPreload({ saveData: true, effectiveType: "4g" })).toBe(false);
    expect(canPreload({ effectiveType: "2g" })).toBe(false);
    expect(canPreload({ effectiveType: "slow-2g" })).toBe(false);
  });
});

describe("pagesToPreload", () => {
  test("next page first, then the previous one, within the issue", () => {
    expect(pagesToPreload(5, 20)).toEqual([6, 4]);
    expect(pagesToPreload(1, 20)).toEqual([2]);
    expect(pagesToPreload(20, 20)).toEqual([19]);
    expect(pagesToPreload(1, 1)).toEqual([]);
  });
});
