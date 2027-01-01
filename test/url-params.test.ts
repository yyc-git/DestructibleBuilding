import { buildingGridSpecAt } from "../src/core/gridCity";
import { LAYOUT_SEED } from "../src/core/layoutConstants";
import {
  DISTRICTS,
  STYLE_CELL,
  STYLE_CELLS_SIDE,
  cityStyleOf,
  styleCellOf,
  styleForWorld,
  type District,
} from "../src/core/style";
import { buildParamsUrl, initialFocusFor, parseSeed, parseStyle } from "../src/core/urlParams";
import { REGION_CELLS_SIDE, WORLD_SIZE, worldColOfX, worldRowOfZ } from "../src/core/worldCoords";

describe("urlParams: ?style=&seed= 纯规则", () => {
  test("parseSeed: 正数取整；空/非正/非有限返回 null", () => {
    expect(parseSeed(null)).toBeNull();
    expect(parseSeed("")).toBeNull();
    expect(parseSeed("   ")).toBeNull();
    expect(parseSeed("0")).toBeNull();
    expect(parseSeed("-1")).toBeNull();
    expect(parseSeed("abc")).toBeNull();
    expect(parseSeed("Infinity")).toBeNull();
    expect(parseSeed("NaN")).toBeNull();
    expect(parseSeed("7")).toBe(7);
    expect(parseSeed("42.9")).toBe(42);
    expect(parseSeed(" 12 ")).toBe(12);
  });

  test("parseStyle: 仅合法 district，否则 null", () => {
    for (const d of DISTRICTS) expect(parseStyle(d)).toBe(d);
    expect(parseStyle(null)).toBeNull();
    expect(parseStyle("")).toBeNull();
    expect(parseStyle("BAY")).toBeNull();
    expect(parseStyle("unknown")).toBeNull();
  });

  test("initialFocusFor: style=null 保持 (0,0)；默认风格且中心有楼也保持 (0,0)", () => {
    expect(initialFocusFor(LAYOUT_SEED, null)).toEqual({ x: 0, z: 0 });
    const defaultStyle = styleForWorld(LAYOUT_SEED, 0, 0);
    expect(initialFocusFor(LAYOUT_SEED, defaultStyle)).toEqual({ x: 0, z: 0 });
  });

  test("initialFocusFor: 对任意 seed×district 都落在有楼且风格匹配的格（确定性）", () => {
    const seeds = [LAYOUT_SEED, 1, 42, 777];
    for (const seed of seeds) {
      for (const district of DISTRICTS as readonly District[]) {
        const focus = initialFocusFor(seed, district);
        expect(Number.isFinite(focus.x)).toBe(true);
        expect(Number.isFinite(focus.z)).toBe(true);
        expect(initialFocusFor(seed, district)).toEqual(focus);
        const col = worldColOfX(focus.x);
        const row = worldRowOfZ(focus.z);
        const spec = buildingGridSpecAt(seed, col, row);
        expect(spec).not.toBeNull();
        expect(spec!.district).toBe(district);
        expect(styleForWorld(seed, focus.x, focus.z)).toBe(district);
      }
    }
  });

  test("F3: 风格格几何从 style.ts 常量派生，并锁定 seed=7/sakura 焦点（LOD 源对照）", () => {
    expect(STYLE_CELLS_SIDE).toBe(REGION_CELLS_SIDE);
    expect(STYLE_CELLS_SIDE).toBe(WORLD_SIZE / STYLE_CELL);
    expect(styleCellOf(0, 0)).toEqual({ cx: STYLE_CELLS_SIDE / 2, cz: STYLE_CELLS_SIDE / 2 });
    expect(styleCellOf(-49152, -49152)).toEqual({ cx: 0, cz: 0 });
    expect(styleCellOf(49151.9, 49151.9)).toEqual({ cx: STYLE_CELLS_SIDE - 1, cz: STYLE_CELLS_SIDE - 1 });
    const focus = initialFocusFor(7, "sakura");
    expect(focus).toEqual({ x: -3056, z: -9200 });
    const cell = styleCellOf(focus.x, focus.z);
    expect(cell).toEqual({ cx: 7, cz: 6 });
    expect(cityStyleOf(7, cell.cx, cell.cz)).toBe("sakura");
    expect(styleForWorld(7, focus.x, focus.z)).toBe("sakura");
  });

  test("buildParamsUrl: 写入合法 style/seed，保留 shot/lowfx 等其它参数", () => {
    const base = "http://127.0.0.1:7105/index.html?shot=1&lowfx=1";
    const url = new URL(buildParamsUrl(base, { style: "sakura", seed: "7.9" }));
    expect(url.searchParams.get("shot")).toBe("1");
    expect(url.searchParams.get("lowfx")).toBe("1");
    expect(url.searchParams.get("style")).toBe("sakura");
    expect(url.searchParams.get("seed")).toBe("7");

    const keep = new URL(buildParamsUrl("http://x/?style=neon&seed=5", { style: "bogus", seed: "0" }));
    expect(keep.searchParams.get("style")).toBe("neon");
    expect(keep.searchParams.get("seed")).toBe("5");

    const noSeed = new URL(buildParamsUrl("http://x/?style=neon&seed=5", { style: "bay", seed: "abc" }));
    expect(noSeed.searchParams.get("style")).toBe("bay");
    expect(noSeed.searchParams.get("seed")).toBe("5");
  });
});
