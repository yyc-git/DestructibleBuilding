// bug-files: demos/v3-1-1-demo/src/core/style.ts, demos/v3-1-1-demo/src/core/gridCity.ts, demos/v3-1-1-demo/src/core/worldData.ts
// test-change: arch v2 A - window-style 改写保留（去 window/proc 依赖）：style 世界格统一/确定性/族分布 12-22-16/整栋选样/世界坐标对齐
import {
  DISTRICTS,
  BUILDING_IDS,
  STYLE_CELL,
  styleCellOf,
  cityStyleOf,
  styleForWorld,
  styleFamilyOfBuildingId,
  familyBuildingIds,
  STYLE_FAMILY_PREFIX,
  pickWholeBuildingForStyle,
  wholeBuildingAssetPath,
} from "../src/core/style";
import { REGION_CELL, WORLD_HALF, worldColOfX, worldXOfCol, worldRowOfZ, worldZOfRow } from "../src/core/worldCoords";
import { LAYOUT_SEED, isRetailKind, isTraditionalKind, legalKindsForDistrict } from "../src/core/layout";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { entitiesInRect, getWorldData, iterateRect, resetWorldData, worldColOfCell, worldRowOfCell } from "../src/core/worldData";
import { generateRegionMap, insideFootprint } from "../src/core/regionGenLayer";

const SEED = LAYOUT_SEED;

function cityCells(count: number): Array<{ col: number; row: number }> {
  const city = generateRegionMap(SEED).find((s) => s.kind === "city");
  if (!city) throw new Error("no city");
  const colMin = Math.max(0, Math.floor((city.minX + WORLD_HALF) / 32));
  const rowMin = Math.max(0, Math.floor((city.minZ + WORLD_HALF) / 32));
  const out: Array<{ col: number; row: number }> = [];
  for (let row = rowMin; row < 3072 && out.length < count; row += 1) {
    for (let col = colMin; col < 3072 && out.length < count; col += 1) {
      const x = worldXOfCol(col);
      const z = worldZOfRow(row);
      if (insideFootprint(city, x, z) && buildingGridSpecAt(SEED, col, row)) out.push({ col, row });
    }
  }
  return out;
}

describe("每座 L3 城市风格 6,144m 格内统一且跨级保持（arch v2 A 改写）", () => {
  test("同一 6,144m 格内 50 采样全部相等且两级一致（L3/L4 共用世界风格格）", () => {
    expect(STYLE_CELL).toBe(REGION_CELL);
    expect(STYLE_CELL).toBe(6144);
    const cell = styleCellOf(0, 0);
    expect(cell).toEqual({ cx: 8, cz: 8 });
    const style = styleForWorld(SEED, 0, 0);
    expect(DISTRICTS).toContain(style);
    const baseX = -49152 + 8 * STYLE_CELL;
    const baseZ = -49152 + 8 * STYLE_CELL;
    for (let i = 0; i < 50; i += 1) {
      const x = baseX + (i * 97) % STYLE_CELL;
      const z = baseZ + (i * 193) % STYLE_CELL;
      expect(styleForWorld(SEED, x, z)).toBe(style);
    }
    expect(styleCellOf(-49152, -49152)).toEqual({ cx: 0, cz: 0 });
    expect(styleCellOf(49151.9, 49151.9)).toEqual({ cx: 15, cz: 15 });
    expect(styleCellOf(49152, 49152)).toEqual({ cx: 15, cz: 15 });
  });

  test("确定性：16×16 合法且跨格可出现不同风格", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(cityStyleOf(SEED, 8, 8)).toBe(cityStyleOf(SEED, 8, 8));
    }
    const seenAll = new Set<string>();
    for (let cx = 0; cx < 16; cx += 1) {
      for (let cz = 0; cz < 16; cz += 1) {
        const s = cityStyleOf(SEED, cx, cz);
        expect(DISTRICTS).toContain(s);
        seenAll.add(s);
      }
    }
    expect(seenAll.size).toBeGreaterThanOrEqual(2);
    let maxDistinct = 0;
    for (let seed = 1; seed <= 8; seed += 1) {
      const distinct = new Set<string>();
      for (let k = 0; k < 16; k += 1) distinct.add(cityStyleOf(seed, k * 3, k * 5));
      maxDistinct = Math.max(maxDistinct, distinct.size);
    }
    expect(maxDistinct).toBeGreaterThanOrEqual(2);
    let crossCellDiff = false;
    const s0 = cityStyleOf(SEED, 8, 8);
    for (let cx = 0; cx < 16 && !crossCellDiff; cx += 1) {
      for (let cz = 0; cz < 16; cz += 1) {
        if (cityStyleOf(SEED, cx, cz) !== s0) {
          crossCellDiff = true;
          break;
        }
      }
    }
    expect(crossCellDiff).toBe(true);
  });

  test("grid 建筑 district 由 styleForWorld 决定（同格同值、属合法 kind）", () => {
    const cells = cityCells(24);
    expect(cells.length).toBe(24);
    for (const c of cells) {
      const spec = buildingGridSpecAt(SEED, c.col, c.row);
      expect(spec).not.toBeNull();
      if (!spec) continue;
      expect(spec.district).toBe(styleForWorld(SEED, spec.x, spec.z));
      expect(DISTRICTS).toContain(spec.district);
      expect(legalKindsForDistrict(spec.district)).toContain(spec.kind);
      expect(spec.retail).toBe(spec.district !== "neon" && isRetailKind(spec.kind));
      expect(spec.traditional).toBe(spec.district !== "neon" && isTraditionalKind(spec.kind));
    }
  });

  test("整栋风格族覆盖 50 个 id（12/22/16，与 v2 资产目录一致）：L3→L4 同族、确定性 id", () => {
    expect(BUILDING_IDS.length).toBe(50);
    const bay = familyBuildingIds("bay");
    const sakura = familyBuildingIds("sakura");
    const neon = familyBuildingIds("neon");
    expect(bay.length).toBe(12);
    expect(sakura.length).toBe(22);
    expect(neon.length).toBe(16);
    expect(bay.length + sakura.length + neon.length).toBe(50);
    for (const id of BUILDING_IDS) {
      const family = styleFamilyOfBuildingId(id);
      expect(family).not.toBeNull();
      expect(BUILDING_IDS.filter((x) => styleFamilyOfBuildingId(x) === family)).toEqual(
        family === "bay" ? bay : family === "sakura" ? sakura : neon,
      );
      expect(id.startsWith(STYLE_FAMILY_PREFIX[family as "bay" | "sakura" | "neon"])).toBe(true);
      const path = wholeBuildingAssetPath(id);
      expect(path.endsWith(".glb")).toBe(true);
      expect(path).toContain(id);
    }
    const srcDistrict = styleForWorld(SEED, 1000, 1000);
    const cell = styleCellOf(1000, 1000);
    const cellKey = `${cell.cx},${cell.cz}`;
    const sourceId = "building_0_1_1_1";
    const pickL4 = pickWholeBuildingForStyle(SEED, cellKey, sourceId, srcDistrict);
    expect(pickL4.styleFamily).toBe(srcDistrict);
    expect(styleFamilyOfBuildingId(pickL4.buildingId)).toBe(srcDistrict);
    expect(pickL4.assetPath).toBe(wholeBuildingAssetPath(pickL4.buildingId));
    expect(pickL4.assetPath.endsWith(".glb")).toBe(true);
    const pickAgain = pickWholeBuildingForStyle(SEED, cellKey, sourceId, srcDistrict);
    expect(pickAgain.buildingId).toBe(pickL4.buildingId);
    expect(pickAgain.assetPath).toBe(pickL4.assetPath);
    expect(pickAgain.styleFamily).toBe(srcDistrict);
    const otherPicks = [1, 2, 3, 4].map(
      (k) => pickWholeBuildingForStyle(SEED, `${cell.cx + k},${cell.cz}`, sourceId, srcDistrict).buildingId,
    );
    expect(otherPicks.some((id) => id !== pickL4.buildingId)).toBe(true);
  });

  test("世界原点对齐：~0km 实体非空、格心/反解一致、风格格对齐、跨多块遍历不抛", () => {
    expect(worldXOfCol(0)).toBe(-WORLD_HALF + 16);
    expect(worldXOfCol(3071)).toBe(WORLD_HALF - 16);
    expect(worldZOfRow(0)).toBe(-WORLD_HALF + 16);
    expect(worldColOfX(-WORLD_HALF)).toBe(0);
    expect(worldColOfX(WORLD_HALF - 1)).toBe(3071);
    expect(worldColOfX(worldXOfCol(1536))).toBe(1536);
    expect(worldRowOfZ(worldZOfRow(1536))).toBe(1536);
    expect(worldColOfCell(1, 0)).toBe(32);
    expect(worldRowOfCell(1, 5)).toBe(37);
    resetWorldData();
    const data = getWorldData(SEED);
    const sample = entitiesInRect(data, { minX: 100, minZ: 100, maxX: 600, maxZ: 600 });
    expect(sample.length).toBeGreaterThan(0);
    const style = styleForWorld(SEED, 350, 350);
    for (const e of sample) {
      expect(styleForWorld(SEED, e.x, e.z)).toBe(style);
      expect(e.type).toBe("building");
      expect(e.key).toMatch(/^b:\d+,\d+$/);
    }
    const bigRect = { minX: -4096, minZ: -4096, maxX: 4096, maxZ: 4096 };
    const visited: string[] = [];
    expect(() =>
      iterateRect(data, bigRect, ["building"], (entity) => {
        visited.push(entity.key);
      }),
    ).not.toThrow();
    const expected = entitiesInRect(data, bigRect, ["building"]);
    expect(visited.length).toBeGreaterThan(1);
    expect(visited.length).toBe(expected.length);
    expect(new Set(visited).size).toBe(expected.length);
  });
});
