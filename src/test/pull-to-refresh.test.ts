import { describe, it, expect } from "vitest";
import { resist, canStartPull, PULL_THRESHOLD } from "../lib/pullMath";

describe("pull to refresh", () => {
  it("follows the finger with growing resistance and never runs away", () => {
    expect(resist(0)).toBe(0); expect(resist(-30)).toBe(0);
    expect(resist(20)).toBeGreaterThan(15); expect(resist(20)).toBeLessThan(20);
    expect(resist(60)).toBeGreaterThan(resist(20));
    expect(resist(5000)).toBeLessThanOrEqual(110);
  });
  it("is reachable: the threshold sits well inside the maximum pull", () => {
    expect(resist(PULL_THRESHOLD)).toBeGreaterThan(40); expect(resist(PULL_THRESHOLD)).toBeLessThan(110);
    expect(resist(1000)).toBeGreaterThan(resist(PULL_THRESHOLD));
  });
  it("starts only at the very top, with nothing modal open, outside fields and scrolling panels", () => {
    const base = { scrollY: 0, modalOpen: false, targetTag: "DIV", insideScroller: false };
    expect(canStartPull(base)).toBe(true);
    expect(canStartPull({ ...base, scrollY: 40 })).toBe(false);
    expect(canStartPull({ ...base, modalOpen: true })).toBe(false);
    expect(canStartPull({ ...base, insideScroller: true })).toBe(false);
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) expect(canStartPull({ ...base, targetTag: tag })).toBe(false);
  });
});
