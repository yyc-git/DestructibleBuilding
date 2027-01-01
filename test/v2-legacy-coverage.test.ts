// bug-files: demos/v3-1-1-demo/src/core/levels.ts, demos/v3-1-1-demo/src/core/rubbleLimit.ts
// test-change: C1-E-fix1 必改1 - 补 fastMove / setRubbleLimit 旧覆盖的替代单测（新 API 等价断言）；B2 M1-B L3 walkSpeed 64
import { FAST_MOVE_MULTIPLIER, effectiveWalkSpeedOf, specOf } from "../src/core/levels";
import {
  DEFAULT_RUBBLE_INTENSITY,
  DEFAULT_RUBBLE_LIMIT,
  normalizeRubbleIntensity,
  normalizeRubbleLimit,
  perHostRubbleLimit,
} from "../src/core/rubbleLimit";

describe("arch v2 E fix1：fastMove / setRubbleLimit 旧覆盖替代", () => {
  test("fastMove ×10：L3 64→640、L4 384→3840，关闭回到基础 walkSpeed", () => {
    expect(FAST_MOVE_MULTIPLIER).toBe(10);
    expect(specOf(3).walkSpeed).toBe(64);
    expect(specOf(4).walkSpeed).toBe(384);
    expect(effectiveWalkSpeedOf(3, false)).toBe(64);
    expect(effectiveWalkSpeedOf(3, true)).toBe(640);
    expect(effectiveWalkSpeedOf(4, false)).toBe(384);
    expect(effectiveWalkSpeedOf(4, true)).toBe(3840);
  });

  test("setRubbleLimit：默认 600/0.5；非法 limit 保持原值，合法值更新", () => {
    expect(DEFAULT_RUBBLE_LIMIT).toBe(600);
    expect(DEFAULT_RUBBLE_INTENSITY).toBe(0.5);
    expect(normalizeRubbleLimit(50, DEFAULT_RUBBLE_LIMIT)).toBe(50);
    expect(normalizeRubbleLimit(1200, DEFAULT_RUBBLE_LIMIT)).toBe(1200);
    for (const bad of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(normalizeRubbleLimit(bad, DEFAULT_RUBBLE_LIMIT)).toBe(DEFAULT_RUBBLE_LIMIT);
    }
    expect(normalizeRubbleIntensity(0, DEFAULT_RUBBLE_INTENSITY)).toBe(0);
    expect(normalizeRubbleIntensity(0.8, DEFAULT_RUBBLE_INTENSITY)).toBe(0.8);
    expect(normalizeRubbleIntensity(Number.NaN, DEFAULT_RUBBLE_INTENSITY)).toBe(DEFAULT_RUBBLE_INTENSITY);
    expect(normalizeRubbleIntensity(Number.POSITIVE_INFINITY, DEFAULT_RUBBLE_INTENSITY)).toBe(
      DEFAULT_RUBBLE_INTENSITY,
    );
  });

  test("setRubbleLimit 均摊：per host = max(1, ceil(limit / hostCount))", () => {
    expect(perHostRubbleLimit(600, 0)).toBe(600);
    expect(perHostRubbleLimit(600, 1)).toBe(600);
    expect(perHostRubbleLimit(50, 1)).toBe(50);
    expect(perHostRubbleLimit(600, 2)).toBe(300);
    expect(perHostRubbleLimit(600, 4)).toBe(150);
    expect(perHostRubbleLimit(601, 4)).toBe(151);
    expect(perHostRubbleLimit(1, 4)).toBe(1);
    expect(perHostRubbleLimit(10, 40)).toBe(1);
  });
});
